#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod alor_md_hub;
mod alor_trades_hub;
mod bybitfx_hub;
mod cassandra_hub;
mod ctrader_hub;
mod hub_diag;
mod metatrader_hub;
mod replay;
mod vantage_hub;
mod vantage_portal_login;
mod windows_state;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

struct CtraderSessionPath(Mutex<PathBuf>);

const MOEX_OI_PREFIX: &str = "https://apim.moex.com/";
const MOEX_ISS_PREFIX: &str = "https://iss.moex.com/";
const EDGEX_REST_PREFIX: &str = "https://edgex-prod-v2.edgex.exchange/";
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
    let body = response.text().await.map_err(|e| format!("OI-тело: {e}"))?;
    if !status.is_success() {
        let preview: String = body.chars().take(240).collect();
        return Err(format!("OI-сервис HTTP {}: {preview}", status.as_u16()));
    }
    Ok(body)
}

/**
 * Публичный ISS (ГО / объём / SWAPRATE) — без CORS WebView и без stale SW на *.json.
 */
#[tauri::command]
async fn fetch_moex_iss(url: String) -> Result<String, String> {
    if !url.starts_with(MOEX_ISS_PREFIX) {
        return Err("Разрешены только запросы к iss.moex.com".into());
    }
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let response = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("ISS-запрос: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("ISS-тело: {e}"))?;
    if !status.is_success() {
        let preview: String = body.chars().take(240).collect();
        return Err(format!("ISS HTTP {}: {preview}", status.as_u16()));
    }
    Ok(body)
}

/**
 * Публичный REST EdgeX без CORS WebView (браузерный Origin не получает ACAO).
 */
#[tauri::command]
async fn fetch_edgex_public(url: String) -> Result<String, String> {
    if !url.starts_with(EDGEX_REST_PREFIX) {
        return Err("Разрешены только запросы к edgex-prod-v2.edgex.exchange".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let response = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("EdgeX-запрос: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("EdgeX-тело: {e}"))?;
    if !status.is_success() {
        let preview: String = body.chars().take(240).collect();
        return Err(format!("EdgeX HTTP {}: {preview}", status.as_u16()));
    }
    Ok(body)
}

const CBR_KEY_RATE_URL: &str = "https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx";
const NY_FED_PREFIX: &str = "https://markets.newyorkfed.org/";

/**
 * SOAP KeyRateXML ЦБ — ключевая ставка для fair SI/USDRUBF.
 */
#[tauri::command]
async fn fetch_cbr_key_rate(body: String) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let response = client
        .post(CBR_KEY_RATE_URL)
        .header("Content-Type", "text/xml; charset=utf-8")
        .header("SOAPAction", "http://web.cbr.ru/KeyRateXML")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("ЦБ KeyRate: {e}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("ЦБ KeyRate тело: {e}"))?;
    if !status.is_success() {
        let preview: String = text.chars().take(240).collect();
        return Err(format!("ЦБ KeyRate HTTP {}: {preview}", status.as_u16()));
    }
    Ok(text)
}

/**
 * NY Fed rates JSON (EFFR) — ставка USD для fair.
 */
#[tauri::command]
async fn fetch_nyfed_json(url: String) -> Result<String, String> {
    if !url.starts_with(NY_FED_PREFIX) {
        return Err("Разрешены только запросы к markets.newyorkfed.org".into());
    }
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let response = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("NY Fed: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("NY Fed тело: {e}"))?;
    if !status.is_success() {
        let preview: String = body.chars().take(240).collect();
        return Err(format!("NY Fed HTTP {}: {preview}", status.as_u16()));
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

/**
 * Base URL локального cTrader hub (`http://127.0.0.1:port`).
 */
#[tauri::command]
fn get_ctrader_api_base() -> Result<String, String> {
    ctrader_hub::ctrader_api_base().ok_or_else(|| "cTrader hub ещё не запущен".into())
}

/**
 * Base URL локального Cassandra API hub.
 */
#[tauri::command]
fn get_cassandra_api_base() -> Result<String, String> {
    cassandra_hub::cassandra_api_base().ok_or_else(|| "Cassandra hub ещё не запущен".into())
}

/**
 * Base URL локального Cassandra auth hub.
 */
#[tauri::command]
fn get_cassandra_auth_base() -> Result<String, String> {
    cassandra_hub::cassandra_auth_base().ok_or_else(|| "Cassandra hub ещё не запущен".into())
}

/**
 * Base URL локального MetaTrader hub.
 */
#[tauri::command]
fn get_metatrader_api_base() -> Result<String, String> {
    metatrader_hub::metatrader_api_base().ok_or_else(|| "MetaTrader hub ещё не запущен".into())
}

/**
 * Base URL локального Vantage hub.
 */
#[tauri::command]
fn get_vantage_api_base() -> Result<String, String> {
    vantage_hub::vantage_api_base().ok_or_else(|| "Vantage hub ещё не запущен".into())
}

/**
 * Base URL локального BybitFX hub.
 */
#[tauri::command]
fn get_bybitfx_api_base() -> Result<String, String> {
    bybitfx_hub::bybitfx_api_base().ok_or_else(|| "BybitFX hub ещё не запущен".into())
}

/**
 * Base URL локального Alor trades hub (лента «Сделки»).
 */
#[tauri::command]
fn get_alor_trades_api_base() -> Result<String, String> {
    alor_trades_hub::alor_trades_api_base().ok_or_else(|| "Alor trades hub ещё не запущен".into())
}

/**
 * Base URL локального Alor MD REST hub (`/alor-md` → api.alor.ru).
 */
#[tauri::command]
fn get_alor_md_api_base() -> Result<String, String> {
    alor_md_hub::alor_md_api_base().ok_or_else(|| "Alor MD hub ещё не запущен".into())
}

/**
 * Снимок локальных хабов: старт, Rust-probe health, без секретов.
 */
#[tauri::command]
async fn diagnose_tauri_hubs() -> Result<hub_diag::HubsDiag, String> {
    hub_diag::diagnose_hubs().await
}

/**
 * Статус cTrader OAuth / Open API.
 */
#[tauri::command]
async fn ctrader_auth_status(
    state: tauri::State<'_, CtraderSessionPath>,
) -> Result<ctrader_hub::AuthStatus, String> {
    let path = state
        .0
        .lock()
        .map_err(|_| "session path lock".to_string())?
        .clone();
    let base = ctrader_hub::ctrader_api_base();
    if let Some(base) = base {
        let url = format!("{base}/ctrader/health");
        match reqwest::get(&url).await {
            Ok(resp) => {
                let body = resp
                    .text()
                    .await
                    .map_err(|e| format!("ctrader health body: {e}"))?;
                let status: ctrader_hub::AuthStatus =
                    serde_json::from_str(&body).map_err(|e| format!("ctrader health json: {e}"))?;
                return Ok(status);
            }
            Err(e) => {
                return Ok(ctrader_hub::AuthStatus {
                    ready: false,
                    logged_in: path.is_file(),
                    account_id: None,
                    session_path: path.display().to_string(),
                    error: Some(format!("hub unreachable: {e}")),
                });
            }
        }
    }
    Ok(ctrader_hub::AuthStatus {
        ready: false,
        logged_in: path.is_file(),
        account_id: None,
        session_path: path.display().to_string(),
        error: Some("hub не запущен".into()),
    })
}

/**
 * Интерактивный OAuth (браузер) → session file. После этого перезапусти hub connect через health.
 */
#[tauri::command]
async fn ctrader_oauth_login(
    state: tauri::State<'_, CtraderSessionPath>,
) -> Result<ctrader_hub::AuthStatus, String> {
    let path = state
        .0
        .lock()
        .map_err(|_| "session path lock".to_string())?
        .clone();
    ctrader_hub::oauth_login(path).await
}

/**
 * Выход: удалить session file и отключить hub.
 */
#[tauri::command]
async fn ctrader_oauth_logout(
    state: tauri::State<'_, CtraderSessionPath>,
) -> Result<ctrader_hub::AuthStatus, String> {
    let path = state
        .0
        .lock()
        .map_err(|_| "session path lock".to_string())?
        .clone();
    ctrader_hub::oauth_logout(path).await
}

fn main() {
    // rustls 0.23: без process-level CryptoProvider падает ClientConfig::builder().
    // cTrader ставит provider только при TCP; FinRez/WS через tungstenite+rustls может опередить → abort.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    purge_stale_service_workers_once();
    let _ = dotenvy::dotenv();
    tauri::Builder::default()
        .setup(|app| {
            app.manage(windows_state::WindowsState::load(app.handle()));
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("data"));
            let session_path = ctrader_hub::default_session_path(&app_data);
            app.manage(CtraderSessionPath(Mutex::new(session_path.clone())));

            let cache_dir = app_data.join("replay").join("qscalp").join("cache");
            tauri::async_runtime::spawn(async move {
                match replay::start_replay_server(cache_dir).await {
                    Ok(base) => {
                        hub_diag::record_ok("replay");
                        eprintln!("Replay API: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("replay", err.clone());
                        eprintln!("Не удалось стартовать Replay API: {err}");
                    }
                }
            });

            let ctrader_dir = app_data.clone();
            tauri::async_runtime::spawn(async move {
                match ctrader_hub::start_ctrader_hub(ctrader_dir).await {
                    Ok(base) => {
                        hub_diag::record_ok("ctrader");
                        eprintln!("cTrader hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("ctrader", err.clone());
                        eprintln!("Не удалось стартовать cTrader hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match cassandra_hub::start_cassandra_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("cassandra");
                        eprintln!("Cassandra hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("cassandra", err.clone());
                        eprintln!("Не удалось стартовать Cassandra hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match metatrader_hub::start_metatrader_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("metatrader");
                        eprintln!("MetaTrader hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("metatrader", err.clone());
                        eprintln!("Не удалось стартовать MetaTrader hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match vantage_hub::start_vantage_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("vantage");
                        eprintln!("Vantage hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("vantage", err.clone());
                        eprintln!("Не удалось стартовать Vantage hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match bybitfx_hub::start_bybitfx_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("bybitfx");
                        eprintln!("BybitFX hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("bybitfx", err.clone());
                        eprintln!("Не удалось стартовать BybitFX hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match alor_trades_hub::start_alor_trades_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("alor_trades");
                        eprintln!("Alor trades hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("alor_trades", err.clone());
                        eprintln!("Не удалось стартовать Alor trades hub: {err}");
                    }
                }
            });

            tauri::async_runtime::spawn(async move {
                match alor_md_hub::start_alor_md_hub().await {
                    Ok(base) => {
                        hub_diag::record_ok("alor_md");
                        eprintln!("Alor MD hub: {base}");
                    }
                    Err(err) => {
                        hub_diag::record_err("alor_md", err.clone());
                        eprintln!("Не удалось стартовать Alor MD hub: {err}");
                    }
                }
            });
            windows_state::restore_windows(app.handle())
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fetch_moex_oi,
            fetch_moex_iss,
            fetch_edgex_public,
            fetch_cbr_key_rate,
            fetch_nyfed_json,
            get_replay_api_base,
            get_ctrader_api_base,
            get_cassandra_api_base,
            get_cassandra_auth_base,
            get_metatrader_api_base,
            get_vantage_api_base,
            get_bybitfx_api_base,
            get_alor_trades_api_base,
            get_alor_md_api_base,
            diagnose_tauri_hubs,
            vantage_portal_login::vantage_portal_browser_login,
            ctrader_auth_status,
            ctrader_oauth_login,
            ctrader_oauth_logout,
            windows_state::report_window_route,
            windows_state::persist_window_layout,
            windows_state::get_saved_main_route,
            windows_state::open_scalp_twap_overlay,
            windows_state::open_scalp_tape_overlay,
            windows_state::restore_saved_twap_overlays
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            windows_state::attach_window_event_persistence(app_handle, &event);
        });
}
