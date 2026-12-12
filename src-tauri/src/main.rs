#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod replay;

use std::path::PathBuf;
use std::time::Duration;
use tauri::Manager;

const MOEX_OI_PREFIX: &str = "https://apim.moex.com/";
const SW_PURGE_MARKER: &str = ".sw-purged-v1";

/**
 * Старый PWA Service Worker в профиле WebView2 продолжает отдавать закэшированный бандл
 * и index.html на URL `*.json` (Content-Type: application/json) → Unexpected token '<'.
 * Чистим до создания webview; localStorage не трогаем.
 */
fn purge_stale_service_workers_once() {
    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return;
    };
    let app_dir = PathBuf::from(local_app_data).join("com.max89701.li-screener");
    let marker = app_dir.join(SW_PURGE_MARKER);
    if marker.exists() {
        return;
    }
    let default_profile = app_dir.join("EBWebView").join("Default");
    let _ = std::fs::remove_dir_all(default_profile.join("Service Worker"));
    let _ = std::fs::remove_dir_all(default_profile.join("Cache"));
    let _ = std::fs::remove_dir_all(default_profile.join("Code Cache"));
    if let Some(parent) = marker.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&marker, b"1");
}

/**
 * Проксирует FUTOI/OI к apim.moex.com из Rust (без CORS и с TLS через системное хранилище).
 * `danger_accept_invalid_certs` — цепочка Минцифры может отсутствовать в пуле.
 */
#[tauri::command]
async fn fetch_moex_oi(url: String, token: String) -> Result<String, String> {
    if !url.starts_with(MOEX_OI_PREFIX) {
        return Err("Разрешены только запросы к apim.moex.com".into());
    }
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let response = client
        .get(&url)
        .header("Authorization", format!("Bearer {token}"))
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("OI-запрос: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("OI-тело: {e}"))?;
    if !status.is_success() {
        let preview: String = body.chars().take(240).collect();
        return Err(format!("OI-сервис HTTP {}: {preview}", status.as_u16()));
    }
    Ok(body)
}

/**
 * Base URL локального qscalp replay API (http://127.0.0.1:port).
 */
#[tauri::command]
fn get_replay_api_base() -> Result<String, String> {
    replay::replay_api_base()
        .map(|s| s.to_string())
        .ok_or_else(|| "Replay API ещё не запущен".into())
}

fn main() {
    purge_stale_service_workers_once();
    tauri::Builder::default()
        .setup(|app| {
            let cache_dir = app
                .path()
                .app_data_dir()
                .map(|p| p.join("replay").join("qscalp").join("cache"))
                .unwrap_or_else(|_| PathBuf::from("data/qscalp/cache"));
            tauri::async_runtime::spawn(async move {
                match replay::start_replay_server(cache_dir).await {
                    Ok(base) => eprintln!("Replay API: {base}"),
                    Err(err) => eprintln!("Не удалось стартовать Replay API: {err}"),
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![fetch_moex_oi, get_replay_api_base])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
