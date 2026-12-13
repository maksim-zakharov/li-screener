//! Локальный MetaTrader hub через `rust-metatrader-connector`.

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
    bus: broadcast::Sender<Quote>,
}

struct HubInner {
    client: Option<Arc<Mt5Client>>,
    broker: Option<String>,
    login: Option<u64>,
    /// Символы с активным forwarder → bus (чтобы не плодить подписки).
    quote_forwarders: HashSet<String>,
}

impl MetatraderHub {
    fn new() -> Self {
        let (bus, _) = broadcast::channel(512);
        Self {
            inner: Arc::new(Mutex::new(HubInner {
                client: None,
                broker: None,
                login: None,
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

#[derive(Debug, Deserialize)]
struct QuotesQuery {
    symbols: Option<String>,
}

/// DTO котировки для фронта (как у cTrader hub).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteDto {
    symbol: String,
    bid: Option<f64>,
    ask: Option<f64>,
    last: Option<f64>,
    ts_ms: i64,
}

impl From<&Quote> for QuoteDto {
    fn from(q: &Quote) -> Self {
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

    let prev = {
        let mut st = hub.inner.lock();
        st.quote_forwarders.clear();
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
        st.quote_forwarders.clear();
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
        st.quote_forwarders.clear();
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

async fn account(State(hub): State<MetatraderHub>) -> impl IntoResponse {
    let client = match client_or_err(&hub) {
        Ok(c) => c,
        Err((code, msg)) => {
            return (code, Json(serde_json::json!({ "message": msg }))).into_response();
        }
    };
    let broker = hub.inner.lock().broker.clone();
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

/// Подписка на тики символа + forward в bus (один раз на символ).
async fn ensure_quote_forward(
    hub: &MetatraderHub,
    client: &Mt5Client,
    symbol: &str,
) -> Result<(), String> {
    let key = bare_symbol(symbol);
    if key.is_empty() {
        return Err("пустой символ".into());
    }
    {
        let st = hub.inner.lock();
        if st.quote_forwarders.contains(&key) {
            return Ok(());
        }
    }
    let mut rx = client
        .subscribe_quotes(&key)
        .await
        .map_err(|e| e.to_string())?;
    {
        let mut st = hub.inner.lock();
        st.quote_forwarders.insert(key.clone());
    }
    let bus = hub.bus.clone();
    tokio::spawn(async move {
        while let Some(q) = rx.recv().await {
            let _ = bus.send(q);
        }
    });
    Ok(())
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
    let symbol = bare_symbol(&q.symbol.unwrap_or_default());
    if symbol.is_empty() {
        return Json(serde_json::json!({})).into_response();
    }
    // Свопы как у cTrader hub: same camelCase поля для UI.
    match client.get_symbol_swap(&symbol).await {
        Ok(swap) => Json(serde_json::json!({
            "symbol": swap.symbol,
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
        }))
        .into_response(),
        Err(e) => {
            // fallback: базовый каталог без свопов
            if let Some(info) = client.lookup_symbol(&symbol) {
                Json(serde_json::json!({
                    "symbol": info.symbol,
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

async fn quotes(
    State(hub): State<MetatraderHub>,
    Query(q): Query<QuotesQuery>,
) -> impl IntoResponse {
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
    for sym in &symbols {
        if let Err(e) = ensure_quote_forward(&hub, client.as_ref(), sym).await {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "message": e })),
            )
                .into_response();
        }
    }
    // ждём тики после subscribe (на выходных тиков может не быть)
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
        if let Some(q) = snap.get(sym) {
            out.push(QuoteDto::from(q));
            continue;
        }
        // fallback: last close из истории (когда тиков нет)
        match client.get_candles(sym, from, to, "15m").await {
            Ok(bars) => {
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
    let mut quote_syms: HashSet<String> = HashSet::new();

    loop {
        tokio::select! {
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let parsed: Result<WsIn, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(WsIn::SubscribeQuotes { symbols }) => {
                                let client = match client_or_err(&hub) {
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
                                for raw in symbols {
                                    let sym = bare_symbol(&raw);
                                    if sym.is_empty() {
                                        continue;
                                    }
                                    match ensure_quote_forward(&hub, client.as_ref(), &sym).await {
                                        Ok(()) => {
                                            quote_syms.insert(sym.clone());
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Subscribed {
                                                    channel: "quotes".into(),
                                                    symbol: sym.clone(),
                                                })
                                                .unwrap_or_default()
                                                .into(),
                                            )).await;
                                            // сразу отдать snapshot, если уже есть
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
