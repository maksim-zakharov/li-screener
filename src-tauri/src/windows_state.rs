//! Сохранение и восстановление окон Tauri: главное окно и TWAP-оверлеи.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

const STATE_FILE: &str = "window-layout-v1.json";
const MAIN_LABEL: &str = "main";
const TWAP_LABEL_PREFIX: &str = "scalp-twap-";
const MAIN_MIN_W: u32 = 1000;
const MAIN_MIN_H: u32 = 640;
const MAIN_DEFAULT_W: u32 = 1440;
const MAIN_DEFAULT_H: u32 = 920;
const TWAP_MIN_W: u32 = 260;
const TWAP_MIN_H: u32 = 160;
const TWAP_DEFAULT_W: u32 = 320;
const TWAP_DEFAULT_H: u32 = 360;

/// true после ExitRequested — Destroyed не должен вычищать TWAP из layout.
static APP_SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowLayout {
    /** Label окна Tauri */
    pub label: String,
    /** HashRouter-путь, например `/scalp` или `/scalp-twap?symbol=SI-3.27` */
    pub path: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WindowsStateFile {
    pub windows: Vec<WindowLayout>,
}

pub struct WindowsState {
    inner: Mutex<WindowsStateFile>,
    path: PathBuf,
}

impl WindowsState {
    pub fn load(app: &AppHandle) -> Self {
        APP_SHUTTING_DOWN.store(false, Ordering::SeqCst);
        let path = state_file_path(app);
        let inner = read_state_file(&path).unwrap_or_default();
        eprintln!(
            "Layout окон: {} запис(ей) из {}",
            inner.windows.len(),
            path.display()
        );
        Self {
            inner: Mutex::new(inner),
            path,
        }
    }

    fn save_locked(&self, state: &WindowsStateFile) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        match serde_json::to_string_pretty(state) {
            Ok(json) => {
                if let Err(err) = fs::write(&self.path, json) {
                    eprintln!("Не удалось сохранить layout окон: {err}");
                }
            }
            Err(err) => eprintln!("Сериализация layout окон: {err}"),
        }
    }

    pub fn snapshot(&self) -> WindowsStateFile {
        self.inner.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn upsert(&self, layout: WindowLayout) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if let Some(existing) = guard.windows.iter_mut().find(|w| w.label == layout.label) {
            *existing = layout;
        } else {
            guard.windows.push(layout);
        }
        self.save_locked(&guard);
    }

    /// Обновляет геометрию; path не трогает — его пишет report_window_route.
    pub fn upsert_geometry(&self, layout: WindowLayout) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if let Some(existing) = guard.windows.iter_mut().find(|w| w.label == layout.label) {
            existing.x = layout.x;
            existing.y = layout.y;
            existing.width = layout.width;
            existing.height = layout.height;
            existing.maximized = layout.maximized;
        } else {
            guard.windows.push(layout);
        }
        self.save_locked(&guard);
    }

    pub fn remove(&self, label: &str) {
        if APP_SHUTTING_DOWN.load(Ordering::SeqCst) {
            return;
        }
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        guard.windows.retain(|w| w.label != label);
        self.save_locked(&guard);
    }

    pub fn update_path(&self, label: &str, path: &str) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        let next_path = normalize_spa_path(path);
        if let Some(window) = guard.windows.iter_mut().find(|w| w.label == label) {
            window.path = next_path;
            self.save_locked(&guard);
            return;
        }
        let (width, height) = default_size_for_label(label);
        guard.windows.push(WindowLayout {
            label: label.to_string(),
            path: next_path,
            x: 80,
            y: 80,
            width,
            height,
            maximized: false,
        });
        self.save_locked(&guard);
    }
}

fn state_file_path(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(STATE_FILE)
}

fn read_state_file(path: &PathBuf) -> Option<WindowsStateFile> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn is_twap_label(label: &str) -> bool {
    label.starts_with(TWAP_LABEL_PREFIX)
}

fn default_size_for_label(label: &str) -> (u32, u32) {
    if is_twap_label(label) {
        (TWAP_DEFAULT_W, TWAP_DEFAULT_H)
    } else {
        (MAIN_DEFAULT_W, MAIN_DEFAULT_H)
    }
}

fn min_size_for_label(label: &str) -> (u32, u32) {
    if is_twap_label(label) {
        (TWAP_MIN_W, TWAP_MIN_H)
    } else {
        (MAIN_MIN_W, MAIN_MIN_H)
    }
}

pub fn normalize_spa_path(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_string();
    }
    if let Some(fragment) = trimmed.split('#').nth(1) {
        return normalize_spa_path(fragment);
    }
    if let Ok(url) = url::Url::parse(trimmed) {
        if let Some(fragment) = url.fragment() {
            return normalize_spa_path(fragment);
        }
        let mut out = url.path().to_string();
        if let Some(query) = url.query() {
            out.push('?');
            out.push_str(query);
        }
        return if out.is_empty() { "/".into() } else { out };
    }
    if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    }
}

fn capture_spa_path(window: &WebviewWindow) -> String {
    let Ok(url) = window.url() else {
        return "/".into();
    };
    if let Some(fragment) = url.fragment() {
        let fragment = fragment.trim();
        if !fragment.is_empty() {
            return normalize_spa_path(fragment);
        }
    }
    let mut out = url.path().to_string();
    if let Some(query) = url.query() {
        out.push('?');
        out.push_str(query);
    }
    if out.is_empty() || out == "/index.html" {
        "/".into()
    } else {
        normalize_spa_path(&out)
    }
}

fn capture_layout(window: &WebviewWindow) -> Option<WindowLayout> {
    let label = window.label().to_string();
    let position = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    let maximized = window.is_maximized().unwrap_or(false);
    let (min_w, min_h) = min_size_for_label(&label);
    Some(WindowLayout {
        label,
        path: capture_spa_path(window),
        x: position.x,
        y: position.y,
        width: size.width.max(min_w),
        height: size.height.max(min_h),
        maximized,
    })
}

pub fn persist_window(app: &AppHandle, label: &str) {
    let Some(state) = app.try_state::<WindowsState>() else {
        return;
    };
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    if let Some(layout) = capture_layout(&window) {
        state.upsert_geometry(layout);
    }
}

pub fn persist_all(app: &AppHandle) {
    let Some(state) = app.try_state::<WindowsState>() else {
        return;
    };
    for (label, window) in app.webview_windows() {
        if let Some(layout) = capture_layout(&window) {
            state.upsert_geometry(layout);
        } else {
            eprintln!("Не удалось снять layout окна {label}");
        }
    }
}

fn apply_geometry(window: &WebviewWindow, layout: &WindowLayout) {
    let _ = window.set_position(PhysicalPosition::new(layout.x, layout.y));
    let _ = window.set_size(PhysicalSize::new(layout.width, layout.height));
    if layout.maximized {
        let _ = window.maximize();
    }
}

fn spa_webview_url(app: &AppHandle, spa_path: &str) -> Result<WebviewUrl, String> {
    let hash = normalize_spa_path(spa_path);
    if let Some(dev_url) = app.config().build.dev_url.as_ref() {
        let origin = dev_url.as_str().trim_end_matches('/');
        let full = format!("{origin}/index.html#{hash}");
        let parsed = full.parse().map_err(|e: url::ParseError| e.to_string())?;
        return Ok(WebviewUrl::External(parsed));
    }
    Ok(WebviewUrl::App(format!("index.html#{hash}").into()))
}

fn spa_navigate_url(window: &WebviewWindow, spa_path: &str) -> Result<url::Url, String> {
    let mut url = window.url().map_err(|e| e.to_string())?;
    url.set_fragment(Some(&normalize_spa_path(spa_path)));
    Ok(url)
}

fn overlay_title(path: &str) -> String {
    let normalized = normalize_spa_path(path);
    if let Some(query) = normalized.split('?').nth(1) {
        for part in query.split('&') {
            let mut kv = part.splitn(2, '=');
            if kv.next() == Some("symbol") {
                if let Some(symbol) = kv.next() {
                    return format!("TWAP {symbol}");
                }
            }
        }
    }
    "TWAP".into()
}

/// Восстанавливает главное окно и открытые TWAP-оверлеи.
pub fn restore_windows(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<WindowsState>();
    let snapshot = state.snapshot();
    if snapshot.windows.is_empty() {
        return Ok(());
    }

    eprintln!("Восстановление {} окон(а)", snapshot.windows.len());

    for layout in snapshot.windows {
        if layout.label == MAIN_LABEL {
            let Some(main) = app.get_webview_window(MAIN_LABEL) else {
                return Err("окно main не найдено".into());
            };
            apply_geometry(&main, &layout);
            if layout.path != "/" {
                let url = spa_navigate_url(&main, &layout.path)?;
                main.navigate(url).map_err(|e| e.to_string())?;
            }
            state.upsert(layout);
            continue;
        }

        if !is_twap_label(&layout.label) {
            continue;
        }
        if app.get_webview_window(&layout.label).is_some() {
            continue;
        }
        if !normalize_spa_path(&layout.path).starts_with("/scalp-twap") {
            eprintln!(
                "Пропуск TWAP-окна {}: нет пути overlay ({})",
                layout.label, layout.path
            );
            continue;
        }

        let url = spa_webview_url(app, &layout.path)?;
        let builder = WebviewWindowBuilder::new(app, &layout.label, url)
            .title(overlay_title(&layout.path))
            .inner_size(
                layout.width.max(TWAP_MIN_W) as f64,
                layout.height.max(TWAP_MIN_H) as f64,
            )
            .min_inner_size(TWAP_MIN_W as f64, TWAP_MIN_H as f64)
            .resizable(true)
            .decorations(false)
            .always_on_top(true)
            .focused(true)
            .visible(true);

        match builder.build() {
            Ok(win) => {
                apply_geometry(&win, &layout);
                let _ = win.set_always_on_top(true);
                state.upsert(layout);
            }
            Err(err) => eprintln!("Не удалось восстановить окно {}: {err}", layout.label),
        }
    }

    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportRouteArgs {
    pub path: String,
}

#[tauri::command]
pub fn report_window_route(
    app: AppHandle,
    window: WebviewWindow,
    args: ReportRouteArgs,
) -> Result<(), String> {
    let path = normalize_spa_path(&args.path);
    let label = window.label().to_string();
    if let Some(state) = app.try_state::<WindowsState>() {
        state.update_path(&label, &path);
    }
    persist_window(&app, &label);
    Ok(())
}

#[tauri::command]
pub fn persist_window_layout(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    persist_window(&app, window.label());
    Ok(())
}

pub fn attach_window_event_persistence(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::WindowEvent { label, event, .. } => match event {
            WindowEvent::Moved(_)
            | WindowEvent::Resized(_)
            | WindowEvent::ScaleFactorChanged { .. }
            | WindowEvent::Focused(true) => {
                if !APP_SHUTTING_DOWN.load(Ordering::SeqCst) {
                    persist_window(app, label);
                }
            }
            WindowEvent::CloseRequested { .. } => {
                persist_window(app, label);
                if label == MAIN_LABEL {
                    APP_SHUTTING_DOWN.store(true, Ordering::SeqCst);
                    persist_all(app);
                }
            }
            WindowEvent::Destroyed => {
                if label != MAIN_LABEL {
                    if let Some(state) = app.try_state::<WindowsState>() {
                        state.remove(label);
                    }
                }
            }
            _ => {}
        },
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
            APP_SHUTTING_DOWN.store(true, Ordering::SeqCst);
            persist_all(app);
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::normalize_spa_path;

    #[test]
    fn нормализует_hash_router_путь() {
        assert_eq!(normalize_spa_path("/scalp"), "/scalp");
        assert_eq!(
            normalize_spa_path("/index.html#/scalp-twap?symbol=SI-3.27"),
            "/scalp-twap?symbol=SI-3.27"
        );
        assert_eq!(
            normalize_spa_path("http://127.0.0.1:5173/index.html#/scalp"),
            "/scalp"
        );
        assert_eq!(normalize_spa_path(""), "/");
    }
}
