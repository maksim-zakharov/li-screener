//! Локальный MetaTrader hub через `rust-metatrader-connector`.
//! Несколько брокеров одновременно: сессии keyed by broker id.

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
use rust_metatrader_connector::{Endpoint, Mt5Client, Mt5Config, Quote};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба.
#[derive(Clone)]
pub struct MetatraderHub {
    inner: Arc<Mutex<HubInner>>,
    /// Котировки с UI-символом `ALFAFX:XAUUSD`.
    bus: broadcast::Sender<QuoteDto>,
}

struct BrokerSession {
    client: Arc<Mt5Client>,
    login: u64,
}

struct HubInner {
    /// broker id → сессия.
    sessions: HashMap<String, BrokerSession>,
    /// Ключ forwarder: `broker:SYMBOL`.
    quote_forwarders: HashSet<String>,
}

impl MetatraderHub {
    fn new() -> Self {
        let (bus, _) = broadcast::channel(512);
        Self {
            inner: Arc::new(Mutex::new(HubInner {
                sessions: HashMap::new(),
                quote_forwarders: HashSet::new(),
            })),
            bus,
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

/// Одна активная сессия брокера.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    /// Пресет брокера.
    pub broker: String,
    /// Логин счёта.
    pub login: u64,
    /// Число символов в каталоге.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbols: Option<usize>,
}

/// Статус для UI (несколько сессий).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    /// Hub слушает.
    pub ready: bool,
    /// Хотя бы одна сессия.
    pub logged_in: bool,
    /// Активные сессии.
    pub sessions: Vec<SessionStatus>,
    /// Ошибка.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    /// Id пресета (`alfaforex` / `bcsforex` / `gerchik`).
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
#[serde(rename_all = "camelCase")]
struct LogoutBody {
    /// Если задан — выйти только из этого брокера; иначе из всех.
    #[serde(default)]
    broker: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CandlesQuery {
    symbol: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    tf: Option<String>,
    broker: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SymbolQuery {
    symbol: Option<String>,
    broker: Option<String>,
}

#[derive(Debug, Deserialize)]
struct QuotesQuery {
    symbols: Option<String>,
    broker: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AccountQuery {
    broker: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BrokerQuery {
    broker: Option<String>,
}

/// DTO котировки для фронта (symbol = UI `ALFAFX:XAUUSD`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteDto {
    symbol: String,
    bid: Option<f64>,
    ask: Option<f64>,
    last: Option<f64>,
    ts_ms: i64,
}

impl QuoteDto {
    fn from_quote(q: &Quote, ui_symbol: String) -> Self {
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
            symbol: ui_symbol,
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
    SubscribeQuotes {
        symbols: Vec<String>,
        #[serde(default)]
        broker: Option<String>,
    },
    #[serde(rename = "unsubscribe_quotes")]
    UnsubscribeQuotes {
        symbols: Vec<String>,
        #[serde(default)]
        broker: Option<String>,
    },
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

fn normalize_broker(raw: &str) -> String {
    let t = raw.trim().to_ascii_lowercase();
    match t.as_str() {
        "alfa" | "alfaforex" | "alfafx" => "alfaforex".into(),
        "bcs" | "bcsforex" | "bcsfx" => "bcsforex".into(),
        "gerchik" | "gerchikco" | "gch" => "gerchik".into(),
        other => other.to_string(),
    }
}

fn ticker_prefix(broker: &str) -> &'static str {
    match normalize_broker(broker).as_str() {
        "bcsforex" => "BCSFX",
        "gerchik" => "GERCHIK",
        _ => "ALFAFX",
    }
}

fn ui_symbol(broker: &str, bare: &str) -> String {
    format!("{}:{}", ticker_prefix(broker), bare.to_ascii_uppercase())
}

/// `(broker, bare)` из `ALFAFX:XAUUSD` или bare + fallback broker.
fn resolve_symbol(raw: &str, fallback_broker: Option<&str>) -> Result<(String, String), String> {
    let t = raw.trim();
    if t.is_empty() {
        return Err("пустой символ".into());
    }
    if let Some((prefix, rest)) = t.split_once(':') {
        let bare = rest.trim().to_ascii_uppercase();
        if bare.is_empty() {
            return Err("пустой символ".into());
        }
        let broker = match prefix.trim().to_ascii_uppercase().as_str() {
            "ALFAFX" | "ALFAFOREX" => "alfaforex".into(),
            "BCSFX" | "BCSFOREX" => "bcsforex".into(),
            "GERCHIK" => "gerchik".into(),
            other => normalize_broker(other),
        };
        return Ok((broker, bare));
    }
    let broker = fallback_broker
        .map(normalize_broker)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Нужен broker или префикс тикера (ALFAFX:…)".to_string())?;
    Ok((broker, t.to_ascii_uppercase()))
}

fn bare_symbol(raw: &str) -> String {
    let t = raw.trim();
    if let Some((_, rest)) = t.split_once(':') {
        rest.trim().to_ascii_uppercase()
    } else {
        t.to_ascii_uppercase()
    }
}

fn build_router(hub: MetatraderHub) -> Router {
    Router::new()
        .route("/metatrader/health", get(health))
        .route("/metatrader/login", post(login))
        .route("/metatrader/logout", post(logout))
        .route("/metatrader/account", get(account))
        .route("/metatrader/symbols", get(symbols))
        .route("/metatrader/symbol", get(symbol_detail))
        .route("/metatrader/tickers", get(tickers))
        .route("/metatrader/quotes", get(quotes))
        .route("/metatrader/candles", get(candles))
        .route("/metatrader/ws", get(ws_handler))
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

async fn collect_sessions(hub: &MetatraderHub) -> Vec<SessionStatus> {
    let pairs: Vec<(String, Arc<Mt5Client>, u64)> = {
        let st = hub.inner.lock();
        st.sessions
            .iter()
            .map(|(b, s)| (b.clone(), s.client.clone(), s.login))
            .collect()
    };
    let mut out = Vec::with_capacity(pairs.len());
    for (broker, client, login) in pairs {
        let symbols = client.symbols().await.ok().map(|s| s.len());
        out.push(SessionStatus {
            broker,
            login,
            symbols,
        });
    }
    out.sort_by(|a, b| a.broker.cmp(&b.broker));
    out
}

fn auth_from_sessions(sessions: Vec<SessionStatus>) -> AuthStatus {
    let logged_in = !sessions.is_empty();
    AuthStatus {
        ready: true,
        logged_in,
        sessions,
        error: None,
    }
}

async fn health(State(hub): State<MetatraderHub>) -> Json<AuthStatus> {
    Json(auth_from_sessions(collect_sessions(&hub).await))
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
    let broker = body
        .broker
        .as_deref()
        .map(normalize_broker)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "alfaforex".into());

    // Заменить только эту сессию; остальные не трогаем.
    let prev = {
        let mut st = hub.inner.lock();
        let prev = st.sessions.remove(&broker);
        st.quote_forwarders
            .retain(|k| !k.starts_with(&format!("{broker}:")));
        prev
    };
    if let Some(prev) = prev {
        prev.client.close().await;
    }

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
        st.sessions.insert(
            broker.clone(),
            BrokerSession {
                client,
                login: body.login,
            },
        );
    }

    let mut status = auth_from_sessions(collect_sessions(&hub).await);
    // Подсветить только что вошедшую сессию в error=None; UI смотрит sessions.
    if let Some(sess) = status.sessions.iter_mut().find(|s| s.broker == broker) {
        sess.symbols = symbols.or(sess.symbols);
    }
    Json(status).into_response()
}

async fn logout(
    State(hub): State<MetatraderHub>,
    body: Option<Json<LogoutBody>>,
) -> impl IntoResponse {
    let only = body
        .and_then(|Json(b)| b.broker)
        .map(|s| normalize_broker(&s))
        .filter(|s| !s.is_empty());

    let removed = {
        let mut st = hub.inner.lock();
        if let Some(broker) = only {
            st.quote_forwarders
                .retain(|k| !k.starts_with(&format!("{broker}:")));
            st.sessions.remove(&broker).into_iter().collect::<Vec<_>>()
        } else {
            st.quote_forwarders.clear();
            st.sessions.drain().map(|(_, s)| s).collect::<Vec<_>>()
        }
    };
    for sess in removed {
        sess.client.close().await;
    }
    Json(auth_from_sessions(collect_sessions(&hub).await)).into_response()
}

fn client_for_broker(
    hub: &MetatraderHub,
    broker: &str,
) -> Result<Arc<Mt5Client>, (StatusCode, String)> {
    let key = normalize_broker(broker);
    hub.inner
        .lock()
        .sessions
        .get(&key)
        .map(|s| s.client.clone())
        .ok_or((
            StatusCode::UNAUTHORIZED,
            format!("Сначала войдите в MetaTrader ({key})"),
        ))
}

fn require_broker(q: Option<&str>) -> Result<String, (StatusCode, String)> {
    q.map(normalize_broker)
        .filter(|s| !s.is_empty())
        .ok_or((
            StatusCode::BAD_REQUEST,
            "Нужен query broker=alfaforex|bcsforex|gerchik".into(),
        ))
}

async fn account(
    State(hub): State<MetatraderHub>,
    Query(q): Query<AccountQuery>,
) -> impl IntoResponse {
    let broker = match require_broker(q.broker.as_deref()) {
        Ok(b) => b,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    match client.account().await {
        Ok(acc) => Json(serde_json::json!({
            "login": acc.login,
            "balance": acc.balance,
            "equity": acc.equity,
            "currency": acc.currency,
            "server": acc.server,
            "leverage": acc.leverage,
            "broker": broker,
        }))
        .into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

/// Подписка на тики + forward в bus с UI-символом.
async fn ensure_quote_forward(
    hub: &MetatraderHub,
    broker: &str,
    client: &Mt5Client,
    bare: &str,
) -> Result<(), String> {
    let broker = normalize_broker(broker);
    let bare = bare.to_ascii_uppercase();
    if bare.is_empty() {
        return Err("пустой символ".into());
    }
    let fwd_key = format!("{broker}:{bare}");
    {
        let st = hub.inner.lock();
        if st.quote_forwarders.contains(&fwd_key) {
            return Ok(());
        }
    }
    let mut rx = client
        .subscribe_quotes(&bare)
        .await
        .map_err(|e| e.to_string())?;
    {
        let mut st = hub.inner.lock();
        st.quote_forwarders.insert(fwd_key);
    }
    let bus = hub.bus.clone();
    let ui = ui_symbol(&broker, &bare);
    tokio::spawn(async move {
        while let Some(q) = rx.recv().await {
            let _ = bus.send(QuoteDto::from_quote(&q, ui.clone()));
        }
    });
    Ok(())
}

async fn symbols(
    State(hub): State<MetatraderHub>,
    Query(q): Query<BrokerQuery>,
) -> impl IntoResponse {
    let broker = match require_broker(q.broker.as_deref()) {
        Ok(b) => b,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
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
    let (broker, symbol) = match resolve_broker_symbol(q.broker.as_deref(), q.symbol.as_deref()) {
        Ok(v) => v,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    if symbol.is_empty() {
        return Json(serde_json::json!({})).into_response();
    }
    match client.get_symbol_swap(&symbol).await {
        Ok(swap) => Json(serde_json::json!({
            "symbol": ui_symbol(&broker, &swap.symbol),
            "swapLongUsdPerLot": swap.swap_long_per_lot,
            "swapShortUsdPerLot": swap.swap_short_per_lot,
            "swapLongRaw": swap.swap_long_raw,
            "swapShortRaw": swap.swap_short_raw,
            "swapMode": swap.swap_mode,
            "calculationType": format!("mode{}", swap.swap_mode),
            "currency": swap.currency,
            "point": swap.point,
            "contractSize": swap.contract_size,
            "digits": swap.digits,
            "broker": broker,
        }))
        .into_response(),
        Err(e) => {
            if let Some(info) = client.lookup_symbol(&symbol) {
                Json(serde_json::json!({
                    "symbol": ui_symbol(&broker, &info.symbol),
                    "broker": broker,
                    "message": e.to_string(),
                }))
                .into_response()
            } else {
                (
                    StatusCode::BAD_GATEWAY,
                    Json(serde_json::json!({ "message": e.to_string() })),
                )
                    .into_response()
            }
        }
    }
}

fn resolve_broker_symbol(
    broker: Option<&str>,
    symbol: Option<&str>,
) -> Result<(String, String), (StatusCode, String)> {
    let raw = symbol.unwrap_or("").trim();
    if raw.is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Нужен symbol".into()));
    }
    resolve_symbol(raw, broker).map_err(|msg| (StatusCode::BAD_REQUEST, msg))
}

async fn tickers(
    State(hub): State<MetatraderHub>,
    Query(q): Query<BrokerQuery>,
) -> impl IntoResponse {
    let broker = match require_broker(q.broker.as_deref()) {
        Ok(b) => b,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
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

async fn quotes(
    State(hub): State<MetatraderHub>,
    Query(q): Query<QuotesQuery>,
) -> impl IntoResponse {
    let broker = match require_broker(q.broker.as_deref()) {
        Ok(b) => b,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let symbols: Vec<String> = q
        .symbols
        .unwrap_or_default()
        .split(',')
        .map(|s| bare_symbol(s))
        .filter(|s| !s.is_empty())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if symbols.is_empty() {
        return Json(Vec::<QuoteDto>::new()).into_response();
    }
    for sym in &symbols {
        if let Err(e) = ensure_quote_forward(&hub, &broker, client.as_ref(), sym).await {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "message": e })),
            )
                .into_response();
        }
    }
    let mut snap: HashMap<String, Quote> = HashMap::new();
    for _ in 0..6 {
        tokio::time::sleep(Duration::from_millis(400)).await;
        snap = client
            .snapshot_quotes()
            .into_iter()
            .map(|q| (q.symbol.to_ascii_uppercase(), q))
            .collect();
        if symbols.iter().all(|s| snap.contains_key(s)) {
            break;
        }
    }
    let mut out = Vec::new();
    let to = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let from = to.saturating_sub(10 * 24 * 3600);
    for sym in &symbols {
        let ui = ui_symbol(&broker, sym);
        if let Some(q) = snap.get(sym) {
            out.push(QuoteDto::from_quote(q, ui));
            continue;
        }
        match client.get_candles(sym, from, to, "15m").await {
            Ok(bars) => {
                if let Some(bar) = bars.last() {
                    out.push(QuoteDto {
                        symbol: ui,
                        bid: None,
                        ask: None,
                        last: Some(bar.close),
                        ts_ms: bar.time.saturating_mul(1000),
                    });
                }
            }
            Err(e) => {
                warn!("metatrader quotes seed candles {sym}: {e}");
            }
        }
    }
    Json(out).into_response()
}

async fn candles(
    State(hub): State<MetatraderHub>,
    Query(q): Query<CandlesQuery>,
) -> impl IntoResponse {
    let (broker, symbol) = match resolve_broker_symbol(q.broker.as_deref(), q.symbol.as_deref()) {
        Ok(v) => v,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let client = match client_for_broker(&hub, &broker) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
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
    match client.get_candles(&symbol, from, to, &tf).await {
        Ok(list) => Json(list).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "message": e.to_string() })),
        )
            .into_response(),
    }
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<MetatraderHub>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| client_ws(socket, hub))
}

async fn client_ws(socket: WebSocket, hub: MetatraderHub) {
    let (mut sink, mut stream) = socket.split();
    let mut bus_rx = hub.bus.subscribe();
    // UI-символы `ALFAFX:XAUUSD`.
    let mut quote_syms: HashSet<String> = HashSet::new();

    loop {
        tokio::select! {
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let parsed: Result<WsIn, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(WsIn::SubscribeQuotes { symbols, broker }) => {
                                for raw in symbols {
                                    let (br, bare) = match resolve_symbol(
                                        &raw,
                                        broker.as_deref(),
                                    ) {
                                        Ok(v) => v,
                                        Err(e) => {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Error { message: e })
                                                    .unwrap_or_default()
                                                    .into(),
                                            )).await;
                                            continue;
                                        }
                                    };
                                    let client = match client_for_broker(&hub, &br) {
                                        Ok(c) => c,
                                        Err((_, msg)) => {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Error { message: msg })
                                                    .unwrap_or_default()
                                                    .into(),
                                            )).await;
                                            continue;
                                        }
                                    };
                                    let ui = ui_symbol(&br, &bare);
                                    match ensure_quote_forward(&hub, &br, client.as_ref(), &bare).await {
                                        Ok(()) => {
                                            quote_syms.insert(ui.clone());
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Subscribed {
                                                    channel: "quotes".into(),
                                                    symbol: ui.clone(),
                                                })
                                                .unwrap_or_default()
                                                .into(),
                                            )).await;
                                            if let Some(q) = client
                                                .snapshot_quotes()
                                                .into_iter()
                                                .find(|q| q.symbol.eq_ignore_ascii_case(&bare))
                                            {
                                                let _ = sink.send(Message::Text(
                                                    serde_json::to_string(&WsOut::Quote(
                                                        QuoteDto::from_quote(&q, ui),
                                                    ))
                                                    .unwrap_or_default()
                                                    .into(),
                                                )).await;
                                            }
                                        }
                                        Err(e) => {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Error { message: e })
                                                    .unwrap_or_default()
                                                    .into(),
                                            )).await;
                                        }
                                    }
                                }
                            }
                            Ok(WsIn::UnsubscribeQuotes { symbols, broker }) => {
                                for raw in symbols {
                                    if let Ok((br, bare)) =
                                        resolve_symbol(&raw, broker.as_deref())
                                    {
                                        quote_syms.remove(&ui_symbol(&br, &bare));
                                    } else {
                                        quote_syms.remove(&raw.trim().to_ascii_uppercase());
                                    }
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
                                serde_json::to_string(&WsOut::Quote(q))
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
