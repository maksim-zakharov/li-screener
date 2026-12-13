//! Локальный MetaTrader hub через `rust-metatrader-connector`.

use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use parking_lot::Mutex;
use rust_metatrader_connector::{Endpoint, Mt5Client, Mt5Config};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба.
#[derive(Clone)]
pub struct MetatraderHub {
    inner: Arc<Mutex<HubInner>>,
}

struct HubInner {
    client: Option<Arc<Mt5Client>>,
    broker: Option<String>,
    login: Option<u64>,
}

impl MetatraderHub {
    fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(HubInner {
                client: None,
                broker: None,
                login: None,
            })),
        }
    }
}

/// Base URL (`http://127.0.0.1:port/metatrader`).
pub fn metatrader_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/metatrader"))
    }
}

/// Статус для UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    /// Hub слушает.
    pub ready: bool,
    /// Успешный login.
    pub logged_in: bool,
    /// Пресет брокера.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub broker: Option<String>,
    /// Логин счёта.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login: Option<u64>,
    /// Число символов в каталоге.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbols: Option<usize>,
    /// Ошибка.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    /// Метка для UI (опционально), hub её не интерпретирует.
    #[serde(default)]
    broker: Option<String>,
    /// WSS URL терминала.
    ws_url: String,
    /// Origin для handshake.
    origin: String,
    login: u64,
    password: String,
}

#[derive(Debug, Deserialize)]
struct CandlesQuery {
    symbol: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    tf: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SymbolQuery {
    symbol: Option<String>,
}

fn build_router(hub: MetatraderHub) -> Router {
    Router::new()
        .route("/metatrader/health", get(health))
        .route("/metatrader/login", post(login))
        .route("/metatrader/logout", post(logout))
        .route("/metatrader/symbols", get(symbols))
        .route("/metatrader/symbol", get(symbol_detail))
        .route("/metatrader/tickers", get(tickers))
        .route("/metatrader/candles", get(candles))
        .with_state(hub)
}

/// Запуск хаба на `127.0.0.1:0`.
pub async fn start_metatrader_hub() -> Result<String, String> {
    let hub = MetatraderHub::new();
    let app = build_router(hub).layer(
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any),
    );
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("metatrader bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("metatrader addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}/metatrader");
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            warn!("metatrader hub stopped: {e}");
        }
    });
    Ok(base)
}

async fn health(State(hub): State<MetatraderHub>) -> Json<AuthStatus> {
    let (client, broker, login) = {
        let st = hub.inner.lock();
        (st.client.clone(), st.broker.clone(), st.login)
    };
    if let Some(client) = client {
        let symbols = client.symbols().await.ok().map(|s| s.len());
        Json(AuthStatus {
            ready: true,
            logged_in: true,
            broker,
            login,
            symbols,
            error: None,
        })
    } else {
        Json(AuthStatus {
            ready: true,
            logged_in: false,
            broker,
            login,
            symbols: None,
            error: None,
        })
    }
}

async fn login(
    State(hub): State<MetatraderHub>,
    Json(body): Json<LoginBody>,
) -> impl IntoResponse {
    if body.ws_url.trim().is_empty() || body.origin.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "message": "Нужны wsUrl и origin" })),
        )
            .into_response();
    }
    if body.login == 0 || body.password.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "message": "Нужны login и password" })),
        )
            .into_response();
    }

    // Закрыть предыдущий клиент
    let prev = {
        let mut st = hub.inner.lock();
        st.client.take()
    };
    if let Some(prev) = prev {
        prev.close().await;
    }

    let broker_label = body
        .broker
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let cfg = Mt5Config::new(
        Endpoint::new(body.ws_url.trim(), body.origin.trim()),
        body.login,
        body.password.clone(),
    );
    let client = Arc::new(Mt5Client::new(cfg));
    if let Err(e) = client.connect().await {
        return (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response();
    }
    let symbols = client.symbols().await.map(|s| s.len()).ok();
    {
        let mut st = hub.inner.lock();
        st.client = Some(client);
        st.broker = broker_label.clone();
        st.login = Some(body.login);
    }
    Json(AuthStatus {
        ready: true,
        logged_in: true,
        broker: broker_label,
        login: Some(body.login),
        symbols,
        error: None,
    })
    .into_response()
}

async fn logout(State(hub): State<MetatraderHub>) -> Json<AuthStatus> {
    let prev = {
        let mut st = hub.inner.lock();
        let prev = st.client.take();
        st.broker = None;
        st.login = None;
        prev
    };
    if let Some(prev) = prev {
        prev.close().await;
    }
    Json(AuthStatus {
        ready: true,
        logged_in: false,
        broker: None,
        login: None,
        symbols: None,
        error: None,
    })
}

fn client_or_err(hub: &MetatraderHub) -> Result<Arc<Mt5Client>, (StatusCode, String)> {
    hub.inner
        .lock()
        .client
        .clone()
        .ok_or((StatusCode::UNAUTHORIZED, "Сначала войдите в MetaTrader".into()))
}

async fn symbols(State(hub): State<MetatraderHub>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    match client.symbols().await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn symbol_detail(
    State(hub): State<MetatraderHub>,
    Query(q): Query<SymbolQuery>,
) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbol = q.symbol.unwrap_or_default();
    if symbol.trim().is_empty() {
        return Json(serde_json::json!({})).into_response();
    }
    match client.lookup_symbol(&symbol) {
        Some(info) => Json(info).into_response(),
        None => Json(serde_json::json!({})).into_response(),
    }
}

async fn tickers(State(hub): State<MetatraderHub>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    match client.tickers().await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn candles(
    State(hub): State<MetatraderHub>,
    Query(q): Query<CandlesQuery>,
) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbol = q.symbol.unwrap_or_default();
    if symbol.trim().is_empty() {
        return Json(serde_json::json!([])).into_response();
    }
    let to = q.to.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0)
    });
    let from = q.from.unwrap_or(to.saturating_sub(24 * 3600));
    let tf = q.tf.unwrap_or_else(|| "15m".into());
    match client.get_candles(&symbol, from, to, &tf).await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}
