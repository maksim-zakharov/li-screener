//! Сохранение и восстановление окон Tauri: главное окно, TWAP- и лента-оверлеи.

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
const TAPE_LABEL_PREFIX: &str = "scalp-tape-";
const MAIN_MIN_W: u32 = 1000;
const MAIN_MIN_H: u32 = 640;
const MAIN_DEFAULT_W: u32 = 1440;
const MAIN_DEFAULT_H: u32 = 920;
const TWAP_MIN_W: u32 = 160;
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

fn is_tape_label(label: &str) -> bool {
    label.starts_with(TAPE_LABEL_PREFIX)
}

fn is_overlay_label(label: &str) -> bool {
    is_twap_label(label) || is_tape_label(label)
}

fn overlay_spa_prefix_for_label(label: &str) -> Option<&'static str> {
    if is_twap_label(label) {
        Some("/scalp-twap")
    } else if is_tape_label(label) {
        Some("/scalp-tape")
    } else {
        None
    }
}

fn default_size_for_label(label: &str) -> (u32, u32) {
    if is_overlay_label(label) {
        (TWAP_DEFAULT_W, TWAP_DEFAULT_H)
    } else {
        (MAIN_DEFAULT_W, MAIN_DEFAULT_H)
    }
}

fn min_size_for_label(label: &str) -> (u32, u32) {
    if is_overlay_label(label) {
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

/// Windows при сворачивании отдаёт координаты около -32000; такое нельзя восстанавливать.
fn is_offscreen_layout_pos(x: i32, y: i32) -> bool {
    x <= -16_000 || y <= -16_000
}

fn capture_layout(window: &WebviewWindow) -> Option<WindowLayout> {
    let label = window.label().to_string();
    if window.is_minimized().unwrap_or(false) {
        return None;
    }
    let position = window.outer_position().ok()?;
    if is_offscreen_layout_pos(position.x, position.y) {
        return None;
    }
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
    let (x, y) = if is_offscreen_layout_pos(layout.x, layout.y) {
        (80, 80)
    } else {
        (layout.x, layout.y)
    };
    let _ = window.unminimize();
    let _ = window.set_position(PhysicalPosition::new(x, y));
    let _ = window.set_size(PhysicalSize::new(layout.width, layout.height));
    if layout.maximized {
        let _ = window.maximize();
    }
    let _ = window.show();
}

fn is_http_scheme(url: &url::Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "tauri")
}

/// Origin, с которого реально отдаётся SPA: в релизе только tauri.localhost.
fn is_app_origin(url: &url::Url) -> bool {
    if !is_http_scheme(url) {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    if host.eq_ignore_ascii_case("tauri.localhost") {
        return true;
    }
    #[cfg(debug_assertions)]
    {
        return host == "127.0.0.1" || host.eq_ignore_ascii_case("localhost");
    }
    #[cfg(not(debug_assertions))]
    {
        false
    }
}

fn main_app_url(app: &AppHandle) -> Option<url::Url> {
    let main = app.get_webview_window(MAIN_LABEL)?;
    let url = main.url().ok()?;
    if is_app_origin(&url) {
        Some(url)
    } else {
        None
    }
}

async fn wait_for_main_app_origin(app: &AppHandle) {
    for _ in 0..40 {
        if main_app_url(app).is_some() {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

fn apply_spa_hash(url: &mut url::Url, spa_path: &str) {
    let path = url.path();
    if path.is_empty() || path == "/" {
        url.set_path("/index.html");
    }
    url.set_query(None);
    url.set_fragment(Some(&normalize_spa_path(spa_path)));
}

/// Абсолютный URL страницы: origin главного окна + HashRouter.
fn resolve_app_page_url(app: &AppHandle, spa_path: &str) -> Result<url::Url, String> {
    if let Some(mut url) = main_app_url(app) {
        apply_spa_hash(&mut url, spa_path);
        return Ok(url);
    }
    #[cfg(debug_assertions)]
    if let Some(dev_url) = app.config().build.dev_url.as_ref() {
        let origin = dev_url.as_str().trim_end_matches('/');
        let full = format!("{origin}/index.html#{}", normalize_spa_path(spa_path));
        return full.parse().map_err(|e: url::ParseError| e.to_string());
    }
    let full = format!(
        "http://tauri.localhost/index.html#{}",
        normalize_spa_path(spa_path)
    );
    full.parse().map_err(|e: url::ParseError| e.to_string())
}

fn overlay_title(path: &str) -> String {
    let normalized = normalize_spa_path(path);
    let kind = if normalized.starts_with("/scalp-tape") {
        "Лента"
    } else {
        "TWAP"
    };
    if let Some(query) = normalized.split('?').nth(1) {
        for part in query.split('&') {
            let mut kv = part.splitn(2, '=');
            if kv.next() == Some("symbol") {
                if let Some(symbol) = kv.next() {
                    return format!("{kind} {symbol}");
                }
            }
        }
    }
    kind.into()
}

fn saved_layout(app: &AppHandle, label: &str) -> Option<WindowLayout> {
    app.try_state::<WindowsState>()?
        .snapshot()
        .windows
        .into_iter()
        .find(|window| window.label == label)
}

fn build_twap_overlay_window(
    app: &AppHandle,
    label: &str,
    spa_path: &str,
    width: u32,
    height: u32,
) -> Result<WebviewWindow, String> {
    let url = resolve_app_page_url(app, spa_path)?;
    let win = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url.clone()))
        .title(overlay_title(spa_path))
        .inner_size(width.max(TWAP_MIN_W) as f64, height.max(TWAP_MIN_H) as f64)
        .min_inner_size(TWAP_MIN_W as f64, TWAP_MIN_H as f64)
        .resizable(true)
        .decorations(false)
        .always_on_top(true)
        .focused(true)
        .visible(true)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.navigate(url);
    let _ = win.set_always_on_top(true);
    Ok(win)
}

/// Восстанавливает геометрию главного окна. Маршрут поднимает фронт после загрузки.
pub fn restore_windows(app: &AppHandle) -> Result<(), String> {
    let Some(layout) = saved_layout(app, MAIN_LABEL) else {
        return Ok(());
    };
    let Some(main) = app.get_webview_window(MAIN_LABEL) else {
        return Err("окно main не найдено".into());
    };
    apply_geometry(&main, &layout);
    let _ = main.set_focus();
    Ok(())
}

/// Восстанавливает TWAP- и лента-оверлеи после старта, когда у main уже есть URL приложения.
pub async fn restore_twap_overlays(app: &AppHandle) {
    wait_for_main_app_origin(app).await;
    let Some(state) = app.try_state::<WindowsState>() else {
        return;
    };
    for layout in state.snapshot().windows {
        let Some(prefix) = overlay_spa_prefix_for_label(&layout.label) else {
            continue;
        };
        if app.get_webview_window(&layout.label).is_some() {
            continue;
        }
        if !normalize_spa_path(&layout.path).starts_with(prefix) {
            eprintln!(
                "Пропуск overlay-окна {}: нет пути overlay ({})",
                layout.label, layout.path
            );
            continue;
        }
        match build_twap_overlay_window(
            app,
            &layout.label,
            &layout.path,
            layout.width,
            layout.height,
        ) {
            Ok(win) => {
                apply_geometry(&win, &layout);
                state.upsert(layout);
            }
            Err(err) => eprintln!("Не удалось восстановить окно {}: {err}", layout.label),
        }
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
    }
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

#[tauri::command]
pub fn get_saved_main_route(app: AppHandle) -> Option<String> {
    saved_layout(&app, MAIN_LABEL).and_then(|layout| {
        let path = normalize_spa_path(&layout.path);
        if path == "/" {
            None
        } else {
            Some(path)
        }
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTwapOverlayArgs {
    pub symbol: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

/// Важно: `async` — иначе на Windows создание окна из sync-команды даёт пустой about:blank.
#[tauri::command]
pub async fn restore_saved_twap_overlays(app: AppHandle) -> Result<(), String> {
    restore_twap_overlays(&app).await;
    Ok(())
}

/// Важно: `async` — иначе на Windows создание окна из sync-команды даёт пустой about:blank.
#[tauri::command]
pub async fn open_scalp_twap_overlay(
    app: AppHandle,
    args: OpenTwapOverlayArgs,
) -> Result<String, String> {
    let symbol = args.symbol.trim();
    if symbol.is_empty() {
        return Err("Не указан инструмент".into());
    }
    let safe = symbol
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ch == ':' {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    let label = format!(
        "{TWAP_LABEL_PREFIX}{}",
        if safe.is_empty() { "unknown" } else { &safe }
    );
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_focus();
        return Ok(label);
    }

    let spa_path = format!("/scalp-twap?symbol={}", urlencoding_encode(symbol));
    let width = args.width.unwrap_or(TWAP_DEFAULT_W).max(TWAP_MIN_W);
    let height = args.height.unwrap_or(TWAP_DEFAULT_H).max(TWAP_MIN_H);
    wait_for_main_app_origin(&app).await;
    let win = build_twap_overlay_window(&app, &label, &spa_path, width, height)?;
    if let Some(layout) = capture_layout(&win) {
        if let Some(state) = app.try_state::<WindowsState>() {
            state.upsert(WindowLayout {
                path: spa_path,
                ..layout
            });
        }
    }
    Ok(label)
}

/// Важно: `async` — иначе на Windows создание окна из sync-команды даёт пустой about:blank.
#[tauri::command]
pub async fn open_scalp_tape_overlay(
    app: AppHandle,
    args: OpenTwapOverlayArgs,
) -> Result<String, String> {
    let symbol = args.symbol.trim();
    if symbol.is_empty() {
        return Err("Не указан инструмент".into());
    }
    let safe = symbol
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ch == ':' {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    let label = format!(
        "{TAPE_LABEL_PREFIX}{}",
        if safe.is_empty() { "unknown" } else { &safe }
    );
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_focus();
        return Ok(label);
    }

    let spa_path = format!("/scalp-tape?symbol={}", urlencoding_encode(symbol));
    let width = args.width.unwrap_or(TWAP_DEFAULT_W).max(TWAP_MIN_W);
    let height = args.height.unwrap_or(TWAP_DEFAULT_H).max(TWAP_MIN_H);
    wait_for_main_app_origin(&app).await;
    let win = build_twap_overlay_window(&app, &label, &spa_path, width, height)?;
    if let Some(layout) = capture_layout(&win) {
        if let Some(state) = app.try_state::<WindowsState>() {
            state.upsert(WindowLayout {
                path: spa_path,
                ..layout
            });
        }
    }
    Ok(label)
}

fn urlencoding_encode(value: &str) -> String {
    let mut out = String::new();
    for byte in value.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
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
        RunEvent::Ready => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                restore_twap_overlays(&handle).await;
            });
        }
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
            normalize_spa_path("/index.html#/scalp-tape?symbol=SI-3.27"),
            "/scalp-tape?symbol=SI-3.27"
        );
        assert_eq!(
            normalize_spa_path("http://127.0.0.1:5173/index.html#/scalp"),
            "/scalp"
        );
        assert_eq!(normalize_spa_path(""), "/");
    }

    #[test]
    fn собирает_hash_url_поверх_текущего_адреса() {
        let mut url: url::Url = "http://tauri.localhost/".parse().unwrap();
        super::apply_spa_hash(&mut url, "/scalp-twap?symbol=SI-3.27");
        assert_eq!(
            url.as_str(),
            "http://tauri.localhost/index.html#/scalp-twap?symbol=SI-3.27"
        );
    }

    #[test]
    fn координаты_свёрнутого_окна_считаются_заэкранными() {
        assert!(super::is_offscreen_layout_pos(-32000, -32000));
        assert!(super::is_offscreen_layout_pos(-21333, -21333));
        assert!(!super::is_offscreen_layout_pos(80, 80));
        assert!(!super::is_offscreen_layout_pos(-12, 1165));
    }

    #[test]
    fn релизный_origin_только_tauri_localhost() {
        let app: url::Url = "http://tauri.localhost/index.html#/scalp".parse().unwrap();
        let blank: url::Url = "about:blank".parse().unwrap();
        let vite: url::Url = "http://127.0.0.1:5173/index.html".parse().unwrap();
        assert!(super::is_app_origin(&app));
        assert!(!super::is_app_origin(&blank));
        #[cfg(not(debug_assertions))]
        assert!(!super::is_app_origin(&vite));
        #[cfg(debug_assertions)]
        assert!(super::is_app_origin(&vite));
    }
}
