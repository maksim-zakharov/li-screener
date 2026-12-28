//! Локальный Vantage Web Trading hub через `rust-vantage-connector`.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use rust_vantage_connector::{VantageClient, VantageConfig, VantageEndpoint, WsQuote};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба.
#[derive(Clone)]
pub struct VantageHub {
    inner: Arc<Mutex<HubInner>>,
    bus: broadcast::Sender<WsQuote>,
}

struct HubInner {
    client: Option<Arc<VantageClient>>,
    broker: Option<String>,
    email: Option<String>,
}

impl VantageHub {
    fn new() -> Self {
        let (bus, _) = broadcast::channel(512);
        Self {
            inner: Arc::new(Mutex::new(HubInner {
                client: None,
                broker: None,
                email: None,
            })),
            bus,
        }
    }
}

/// Base URL (`http://127.0.0.1:port/vantage`).
pub fn vantage_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/vantage"))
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
    /// Email portal.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    /// Число символов в каталоге.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbols: Option<usize>,
    /// Account id (для persist).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    /// CRM user id.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crm_user_id: Option<String>,
    /// Portal xtoken / userToken.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_token: Option<String>,
    /// Trade-token.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trade_token: Option<String>,
    /// Ошибка.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn session_fields(
    client: &VantageClient,
) -> (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
) {
    let s = client.session();
    (
        non_empty_opt(&s.account_id),
        non_empty_opt(&s.crm_user_id),
        non_empty_opt(&s.user_token),
        non_empty_opt(&s.trade_token),
    )
}

fn non_empty_opt(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    #[serde(default)]
    broker: Option<String>,
    #[serde(default)]
    api_base: Option<String>,
    #[serde(default)]
    ws_public: Option<String>,
    #[serde(default)]
    portal_base: Option<String>,
    #[serde(default)]
    server_id: Option<i32>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    password: Option<String>,
    #[serde(default)]
    account_id: Option<String>,
    #[serde(default)]
    crm_user_id: Option<String>,
    #[serde(default)]
    trade_token: Option<String>,
    #[serde(default)]
    user_token: Option<String>,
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

#[derive(Debug, Deserialize)]
struct QuotesQuery {
    symbols: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteDto {
    symbol: String,
    bid: Option<f64>,
    ask: Option<f64>,
    last: Option<f64>,
    ts_ms: i64,
}

impl From<&WsQuote> for QuoteDto {
    fn from(q: &WsQuote) -> Self {
        let last = if q.price > 0.0 {
            q.price
        } else if q.last_price > 0.0 {
            q.last_price
        } else if q.bid > 0.0 && q.ask > 0.0 {
            (q.bid + q.ask) / 2.0
        } else if q.bid > 0.0 {
            q.bid
        } else {
            q.ask
        };
        Self {
            symbol: q.symbol.clone(),
            bid: (q.bid > 0.0).then_some(q.bid),
            ask: (q.ask > 0.0).then_some(q.ask),
            last: (last > 0.0).then_some(last),
            ts_ms: if q.timestamp > 0 {
                q.timestamp
            } else {
                now_ms()
            },
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum WsIn {
    #[serde(rename = "subscribe_quotes")]
    SubscribeQuotes { symbols: Vec<String> },
    #[serde(rename = "unsubscribe_quotes")]
    UnsubscribeQuotes { symbols: Vec<String> },
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum WsOut {
    #[serde(rename = "quote")]
    Quote(QuoteDto),
    #[serde(rename = "error")]
    Error { message: String },
    #[serde(rename = "subscribed")]
    Subscribed { channel: String, symbol: String },
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn bare_symbol(raw: &str) -> String {
    let t = raw.trim();
    if let Some((_, rest)) = t.split_once(':') {
        rest.trim().to_ascii_uppercase()
    } else {
        t.to_ascii_uppercase()
    }
}

fn build_router(hub: VantageHub) -> Router {
    Router::new()
        .route("/vantage/health", get(health))
        .route("/vantage/login", post(login))
        .route("/vantage/logout", post(logout))
        .route("/vantage/account", get(account))
        .route("/vantage/symbols", get(symbols))
        .route("/vantage/symbol", get(symbol_detail))
        .route("/vantage/tickers", get(tickers))
        .route("/vantage/quotes", get(quotes))
        .route("/vantage/candles", get(candles))
        .route("/vantage/ws", get(ws_handler))
        .with_state(hub)
}

/// Запуск хаба на `127.0.0.1:0`.
pub async fn start_vantage_hub() -> Result<String, String> {
    let hub = VantageHub::new();
    let app = build_router(hub).layer(
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any),
    );
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("vantage bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("vantage addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}/vantage");
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            warn!("vantage hub stopped: {e}");
        }
    });
    Ok(base)
}

fn current_auth_status(hub: &VantageHub) -> AuthStatus {
    let (client, broker, email) = {
        let st = hub.inner.lock();
        (st.client.clone(), st.broker.clone(), st.email.clone())
    };
    if let Some(client) = client {
        let (account_id, crm_user_id, user_token, trade_token) = session_fields(&client);
        AuthStatus {
            ready: true,
            logged_in: true,
            broker,
            email,
            symbols: None,
            account_id,
            crm_user_id,
            user_token,
            trade_token,
            error: None,
        }
    } else {
        AuthStatus {
            ready: true,
            logged_in: false,
            broker,
            email,
            symbols: None,
            account_id: None,
            crm_user_id: None,
            user_token: None,
            trade_token: None,
            error: None,
        }
    }
}

async fn health(State(hub): State<VantageHub>) -> Json<AuthStatus> {
    Json(current_auth_status(&hub))
}

async fn login(State(hub): State<VantageHub>, Json(body): Json<LoginBody>) -> impl IntoResponse {
    let api_base = body
        .api_base
        .as_deref()
        .unwrap_or("https://appv2.nv.maikaihonua.com:18008");
    let ws_public = body
        .ws_public
        .as_deref()
        .unwrap_or("wss://appv2.nv.maikaihonua.com:18008/ws/v2/public");
    let server_id = body.server_id.unwrap_or(401);
    let mut endpoint = VantageEndpoint::new(api_base, ws_public, server_id);
    if let Some(portal) = body
        .portal_base
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        endpoint = endpoint.with_portal_base(portal);
    }

    let mut cfg = VantageConfig::new(endpoint);
    let email = body.email.unwrap_or_default();
    let password = body.password.unwrap_or_default();
    if !email.trim().is_empty() && !password.trim().is_empty() {
        cfg = cfg.with_portal_credentials(email.trim(), password);
    }
    let account_id = body.account_id.unwrap_or_default();
    let crm_user_id = body.crm_user_id.unwrap_or_default();
    let trade_token = body.trade_token.unwrap_or_default();
    if !account_id.trim().is_empty()
        && !crm_user_id.trim().is_empty()
        && !trade_token.trim().is_empty()
    {
        cfg = cfg.with_session(account_id.trim(), crm_user_id.trim(), trade_token.trim());
    }
    if !crm_user_id.trim().is_empty() {
        cfg = cfg.with_crm_user_id(crm_user_id.trim());
    }
    if let Some(user_token) = body
        .user_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        cfg = cfg.with_user_token(user_token);
    }

    if !cfg.has_session() && !cfg.has_portal_credentials() && cfg.user_token.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "message": "Нужны email/password или готовая сессия (account/crm/trade-token)"
            })),
        )
            .into_response();
    }

    // Уже есть живой клиент — не рвём сессию повторным /login после reload страницы.
    {
        let already = {
            let st = hub.inner.lock();
            st.client.clone()
        };
        if let Some(client) = already {
            if client.account_detail().await.is_ok() {
                return Json(current_auth_status(&hub)).into_response();
            }
        }
    }

    let client = match VantageClient::new(cfg) {
        Ok(c) => Arc::new(c),
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "message": e.to_string() })),
            )
                .into_response();
        }
    };

    if let Err(e) = client.login().await {
        return (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response();
    }

    let symbols = client.symbol_list().await.map(|s| s.len()).ok();
    let broker_label = body
        .broker
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let email_label = {
        let s = client.session();
        if !email.trim().is_empty() {
            Some(email.trim().to_string())
        } else if !s.account_id.is_empty() {
            Some(s.account_id)
        } else {
            None
        }
    };
    {
        let mut st = hub.inner.lock();
        st.client = Some(client);
        st.broker = broker_label.clone();
        st.email = email_label.clone();
    }

    // фоновый poll quotes → bus
    spawn_quote_poller(hub.clone());

    let (account_id, crm_user_id, user_token, trade_token) = {
        let st = hub.inner.lock();
        st.client
            .as_ref()
            .map(|c| session_fields(c.as_ref()))
            .unwrap_or((None, None, None, None))
    };

    Json(AuthStatus {
        ready: true,
        logged_in: true,
        broker: broker_label,
        email: email_label,
        symbols,
        account_id,
        crm_user_id,
        user_token,
        trade_token,
        error: None,
    })
    .into_response()
}

fn spawn_quote_poller(hub: VantageHub) {
    tokio::spawn(async move {
        let symbols = [
            "XAUUSD".to_string(),
            "XAGUSD".to_string(),
            "EURUSD".to_string(),
            "USDCNH".to_string(),
        ];
        loop {
            let client = {
                let st = hub.inner.lock();
                st.client.clone()
            };
            let Some(client) = client else {
                break;
            };
            match client
                .fetch_quotes_once(&symbols, Duration::from_secs(2))
                .await
            {
                Ok(quotes) => {
                    for q in quotes {
                        let _ = hub.bus.send(q);
                    }
                }
                Err(e) => warn!("vantage quote poll: {e}"),
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}

async fn logout(State(hub): State<VantageHub>) -> Json<AuthStatus> {
    let prev = {
        let mut st = hub.inner.lock();
        let prev = st.client.take();
        st.broker = None;
        st.email = None;
        prev
    };
    if let Some(prev) = prev {
        let _ = prev.logout().await;
    }
    Json(AuthStatus {
        ready: true,
        logged_in: false,
        broker: None,
        email: None,
        symbols: None,
        account_id: None,
        crm_user_id: None,
        user_token: None,
        trade_token: None,
        error: None,
    })
}

fn client_or_err(hub: &VantageHub) -> Result<Arc<VantageClient>, (StatusCode, String)> {
    hub.inner
        .lock()
        .client
        .clone()
        .ok_or((StatusCode::UNAUTHORIZED, "Сначала войдите в Vantage".into()))
}

async fn account(State(hub): State<VantageHub>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let broker = hub.inner.lock().broker.clone();
    let account_id = {
        let id = client.session().account_id;
        if id.is_empty() {
            None
        } else {
            Some(id)
        }
    };
    match client.account_detail().await {
        Ok(detail) => {
            let parse_f = |s: Option<&String>| -> Option<f64> {
                s.and_then(|v| v.trim().parse::<f64>().ok())
                    .filter(|n| n.is_finite())
            };
            Json(serde_json::json!({
                "accountId": account_id,
                "broker": broker,
                "balance": parse_f(detail.balance.as_ref()),
                "equity": parse_f(detail.equity.as_ref()),
                "marginUsed": parse_f(detail.margin_used.as_ref()),
                "marginFree": parse_f(detail.margin_free.as_ref()),
                "pnl": parse_f(detail.pnl.as_ref()),
                "leverage": detail.leverage,
            }))
            .into_response()
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn symbols(State(hub): State<VantageHub>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    match client.symbol_list().await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn symbol_detail(
    State(hub): State<VantageHub>,
    Query(q): Query<SymbolQuery>,
) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbol = bare_symbol(&q.symbol.unwrap_or_default());
    if symbol.is_empty() {
        return Json(serde_json::json!({})).into_response();
    }
    match client.symbol_detail(&symbol).await {
        Ok(Some(detail)) => {
            let swap_long = detail
                .swap_buy
                .as_deref()
                .and_then(|s| s.parse::<f64>().ok());
            let swap_short = detail
                .swap_sell
                .as_deref()
                .and_then(|s| s.parse::<f64>().ok());
            Json(serde_json::json!({
                "symbol": detail.symbol.unwrap_or(symbol),
                "swapLongUsdPerLot": swap_long,
                "swapShortUsdPerLot": swap_short,
                "swapLongRaw": detail.swap_buy,
                "swapShortRaw": detail.swap_sell,
                "swapMode": detail.swap_mode,
                "swap": detail.swap,
                "marginLock": detail.margin_lock,
            }))
            .into_response()
        }
        Ok(None) => Json(serde_json::json!({ "symbol": symbol })).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn tickers(State(hub): State<VantageHub>) -> impl IntoResponse {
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

async fn quotes(State(hub): State<VantageHub>, Query(q): Query<QuotesQuery>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbols: Vec<String> = q
        .symbols
        .unwrap_or_default()
        .split(',')
        .map(bare_symbol)
        .filter(|s| !s.is_empty())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if symbols.is_empty() {
        return Json(Vec::<QuoteDto>::new()).into_response();
    }

    let mut snap: HashMap<String, WsQuote> = client
        .snapshot_quotes()
        .into_iter()
        .map(|q| (q.symbol.to_ascii_uppercase(), q))
        .collect();
    if !symbols.iter().all(|s| snap.contains_key(s)) {
        if let Ok(fresh) = client
            .fetch_quotes_once(&symbols, Duration::from_secs(2))
            .await
        {
            for q in fresh {
                snap.insert(q.symbol.to_ascii_uppercase(), q);
            }
        }
    }

    let mut out = Vec::new();
    let to = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let from = to.saturating_sub(3 * 24 * 3600);
    for sym in &symbols {
        if let Some(q) = snap.get(sym) {
            out.push(QuoteDto::from(q));
            continue;
        }
        if let Ok(bars) = client.candles(sym, from, to, "15m").await {
            if let Some(bar) = bars.last() {
                out.push(QuoteDto {
                    symbol: sym.clone(),
                    bid: None,
                    ask: None,
                    last: Some(bar.close),
                    ts_ms: bar.time.saturating_mul(1000),
                });
            }
        }
    }
    Json(out).into_response()
}

async fn candles(
    State(hub): State<VantageHub>,
    Query(q): Query<CandlesQuery>,
) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbol = bare_symbol(&q.symbol.unwrap_or_default());
    if symbol.is_empty() {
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
    match client.candles(&symbol, from, to, &tf).await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<VantageHub>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| client_ws(socket, hub))
}

async fn client_ws(socket: WebSocket, hub: VantageHub) {
    let (mut sink, mut stream) = socket.split();
    let mut bus_rx = hub.bus.subscribe();
    let mut quote_syms: HashSet<String> = HashSet::new();

    loop {
        tokio::select! {
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let parsed: Result<WsIn, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(WsIn::SubscribeQuotes { symbols }) => {
                                for raw in symbols {
                                    let sym = bare_symbol(&raw);
                                    if sym.is_empty() {
                                        continue;
                                    }
                                    quote_syms.insert(sym.clone());
                                    let _ = sink.send(Message::Text(
                                        serde_json::to_string(&WsOut::Subscribed {
                                            channel: "quotes".into(),
                                            symbol: sym.clone(),
                                        })
                                        .unwrap_or_default()
                                        .into(),
                                    )).await;
                                    if let Ok(client) = client_or_err(&hub) {
                                        if let Some(q) = client
                                            .snapshot_quotes()
                                            .into_iter()
                                            .find(|q| q.symbol.eq_ignore_ascii_case(&sym))
                                        {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Quote(QuoteDto::from(&q)))
                                                    .unwrap_or_default()
                                                    .into(),
                                            )).await;
                                        }
                                    }
                                }
                            }
                            Ok(WsIn::UnsubscribeQuotes { symbols }) => {
                                for raw in symbols {
                                    quote_syms.remove(&bare_symbol(&raw));
                                }
                            }
                            Err(e) => {
                                let _ = sink.send(Message::Text(
                                    serde_json::to_string(&WsOut::Error {
                                        message: e.to_string(),
                                    })
                                    .unwrap_or_default()
                                    .into(),
                                )).await;
                            }
                        }
                    }
                    Some(Ok(Message::Ping(p))) => {
                        let _ = sink.send(Message::Pong(p)).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
            event = bus_rx.recv() => {
                match event {
                    Ok(q) => {
                        let key = q.symbol.to_ascii_uppercase();
                        if quote_syms.contains(&key) {
                            let _ = sink.send(Message::Text(
                                serde_json::to_string(&WsOut::Quote(QuoteDto::from(&q)))
                                    .unwrap_or_default()
                                    .into(),
                            )).await;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
}
