//! Локальный BybitFX hub через `rust-bybitfx-connector`.

use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpListener;
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

use rust_bybitfx_connector::{
    plan_from_tf, BybitFxClient, BybitFxConfig, Candle, Instrument, LiveCandle, Quote, SwapDetail,
};

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба.
#[derive(Clone)]
pub struct BybitFxHub {
    client: Arc<BybitFxClient>,
}

impl BybitFxHub {
    fn new(client: BybitFxClient) -> Self {
        Self {
            client: Arc::new(client),
        }
    }
}

/// Base URL (`http://127.0.0.1:port/bybitfx`).
pub fn bybitfx_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/bybitfx"))
    }
}

fn build_router(hub: BybitFxHub) -> Router {
    Router::new()
        .route("/bybitfx/health", get(health))
        .route("/bybitfx/symbols", get(symbols))
        .route("/bybitfx/symbol", get(symbol_detail))
        .route("/bybitfx/tickers", get(tickers))
        .route("/bybitfx/quotes", get(quotes))
        .route("/bybitfx/candles", get(candles))
        .route("/bybitfx/ws", get(ws_handler))
        .with_state(hub)
}

/// Запуск хаба на `127.0.0.1:0`.
pub async fn start_bybitfx_hub() -> Result<String, String> {
    let client = BybitFxClient::new(BybitFxConfig::default()).map_err(|e| e.to_string())?;
    client.ensure_started();
    let hub = BybitFxHub::new(client);
    let app = build_router(hub).layer(
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any),
    );
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("bybitfx bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("bybitfx addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}/bybitfx");
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            warn!("bybitfx hub stopped: {e}");
        }
    });
    Ok(base)
}

async fn health(State(hub): State<BybitFxHub>) -> Json<serde_json::Value> {
    hub.client.ensure_started();
    let symbols = hub.client.instruments().await.ok().map(|s| s.len());
    Json(json!({
        "ready": true,
        "ws": hub.client.ws_connected(),
        "symbols": symbols,
    }))
}

async fn symbols(State(hub): State<BybitFxHub>) -> impl IntoResponse {
    match hub.client.instruments().await {
        Ok(list) => Json(list.into_iter().map(instrument_json).collect::<Vec<_>>()).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "message": err.to_string() })),
        )
            .into_response(),
    }
}

async fn tickers(State(hub): State<BybitFxHub>) -> impl IntoResponse {
    match hub.client.tickers().await {
        Ok(rows) => Json(
            rows.into_iter()
                .map(|(inst, quote)| ticker_json(&inst, &quote))
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "message": err.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct SymbolQuery {
    symbol: Option<String>,
}

async fn symbol_detail(
    State(hub): State<BybitFxHub>,
    Query(q): Query<SymbolQuery>,
) -> impl IntoResponse {
    let raw = q.symbol.unwrap_or_default();
    if raw.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "Нужен symbol" })),
        )
            .into_response();
    }
    let resolved = match hub.client.resolve_symbol(&raw).await {
        Ok(s) => s,
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "message": err.to_string() })),
            )
                .into_response();
        }
    };
    let inst = hub
        .client
        .instruments()
        .await
        .ok()
        .and_then(|list| list.into_iter().find(|i| i.symbol == resolved));
    match hub.client.swap(&resolved).await {
        Ok(swap) => Json(symbol_json(inst.as_ref(), swap.as_ref(), &resolved)).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "message": err.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct QuotesQuery {
    symbols: Option<String>,
}

async fn quotes(State(hub): State<BybitFxHub>, Query(q): Query<QuotesQuery>) -> impl IntoResponse {
    let symbols: Vec<String> = q
        .symbols
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    match hub.client.quotes(&symbols).await {
        Ok(rows) => Json(rows.into_iter().map(quote_json).collect::<Vec<_>>()).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "message": err.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct CandlesQuery {
    symbol: Option<String>,
    tf: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
}

async fn candles(
    State(hub): State<BybitFxHub>,
    Query(q): Query<CandlesQuery>,
) -> impl IntoResponse {
    let symbol = q.symbol.unwrap_or_default();
    if symbol.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "Нужен symbol" })),
        )
            .into_response();
    }
    let tf = q.tf.unwrap_or_else(|| "15m".into());
    let from = q.from.unwrap_or(0);
    let to = q.to.unwrap_or(0);
    match hub.client.candles(&symbol, &tf, from, to).await {
        Ok(rows) => Json(rows.into_iter().map(candle_json).collect::<Vec<_>>()).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "message": err.to_string() })),
        )
            .into_response(),
    }
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<BybitFxHub>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, hub))
}

async fn handle_socket(socket: WebSocket, hub: BybitFxHub) {
    hub.client.ensure_started();
    let (mut sink, mut stream) = socket.split();
    let mut quotes = hub.client.subscribe_quote_bus();
    let mut candles = hub.client.subscribe_candle_bus();
    let mut quote_filter: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut candle_filter: std::collections::HashSet<String> = std::collections::HashSet::new();

    loop {
        tokio::select! {
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                            handle_client_op(&hub, &value, &mut quote_filter, &mut candle_filter).await;
                            let _ = sink.send(Message::Text(json!({"type":"subscribed"}).to_string().into())).await;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Err(_)) => break,
                    _ => {}
                }
            }
            quote = quotes.recv() => {
                match quote {
                    Ok(q) => {
                        if quote_filter.is_empty() || quote_filter.contains(&q.symbol) {
                            let body = quote_json(q).to_string();
                            if sink.send(Message::Text(body.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                    Err(_) => break,
                }
            }
            candle = candles.recv() => {
                match candle {
                    Ok(c) => {
                        let key = format!("{}|{}", c.symbol, c.tf);
                        if candle_filter.contains(&key) {
                            let body = live_candle_json(c).to_string();
                            if sink.send(Message::Text(body.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                    Err(_) => break,
                }
            }
        }
    }
}

async fn handle_client_op(
    hub: &BybitFxHub,
    value: &serde_json::Value,
    quote_filter: &mut std::collections::HashSet<String>,
    candle_filter: &mut std::collections::HashSet<String>,
) {
    let op = value.get("op").and_then(|v| v.as_str()).unwrap_or("");
    match op {
        "subscribe_quotes" => {
            for symbol in json_symbols(value) {
                if let Ok(resolved) = hub.client.resolve_symbol(&symbol).await {
                    hub.client.subscribe_quotes_symbol(&resolved);
                    quote_filter.insert(resolved);
                }
            }
        }
        "unsubscribe_quotes" => {
            for symbol in json_symbols(value) {
                if let Ok(resolved) = hub.client.resolve_symbol(&symbol).await {
                    hub.client.unsubscribe_quotes_symbol(&resolved);
                    quote_filter.remove(&resolved);
                }
            }
        }
        "subscribe_candles" => {
            let symbol = value.get("symbol").and_then(|v| v.as_str()).unwrap_or("");
            let tf = value.get("tf").and_then(|v| v.as_str()).unwrap_or("15m");
            if let Ok(resolved) = hub.client.subscribe_candles_symbol(symbol, tf).await {
                if let Some(plan) = plan_from_tf(tf) {
                    candle_filter.insert(format!("{resolved}|{}", plan.tf_key));
                }
            }
        }
        "unsubscribe_candles" => {
            let symbol = value.get("symbol").and_then(|v| v.as_str()).unwrap_or("");
            let tf = value.get("tf").and_then(|v| v.as_str()).unwrap_or("15m");
            hub.client.unsubscribe_candles_symbol(symbol, tf).await;
            if let (Ok(resolved), Some(plan)) =
                (hub.client.resolve_symbol(symbol).await, plan_from_tf(tf))
            {
                candle_filter.remove(&format!("{resolved}|{}", plan.tf_key));
            }
        }
        _ => {}
    }
}

fn json_symbols(value: &serde_json::Value) -> Vec<String> {
    value
        .get("symbols")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

fn instrument_json(inst: Instrument) -> serde_json::Value {
    json!({
        "symbol": inst.symbol,
        "underlying": inst.underlying,
        "name": inst.name,
        "group": inst.group,
        "symbolType": inst.symbol_type,
        "enable": inst.enable,
        "status": inst.status,
        "contractSize": inst.contract_size,
        "minLots": inst.min_lots,
        "maxLots": inst.max_lots,
        "stepLots": inst.step_lots,
        "leverage": inst.leverage,
        "tickSize": inst.tick_size,
        "digits": inst.digits,
        "currency": inst.currency,
        "priceCurrency": inst.price_currency,
        "profitCurrency": inst.profit_currency,
    })
}

fn ticker_json(inst: &Instrument, quote: &Quote) -> serde_json::Value {
    json!({
        "symbol": inst.symbol,
        "name": inst.name,
        "group": inst.group,
        "symbolType": inst.symbol_type,
        "status": inst.status,
        "bid": quote.bid,
        "ask": quote.ask,
        "last": quote.last,
        "prevClose": quote.prev_close,
        "tsMs": quote.ts_ms,
    })
}

fn quote_json(quote: Quote) -> serde_json::Value {
    json!({
        "type": "quote",
        "symbol": quote.symbol,
        "bid": quote.bid,
        "ask": quote.ask,
        "last": quote.last,
        "prevClose": quote.prev_close,
        "tsMs": quote.ts_ms,
    })
}

fn candle_json(candle: Candle) -> serde_json::Value {
    json!({
        "time": candle.time,
        "open": candle.open,
        "high": candle.high,
        "low": candle.low,
        "close": candle.close,
        "volume": candle.volume,
    })
}

fn live_candle_json(candle: LiveCandle) -> serde_json::Value {
    json!({
        "type": "candle",
        "symbol": candle.symbol,
        "tf": candle.tf,
        "time": candle.time,
        "open": candle.open,
        "high": candle.high,
        "low": candle.low,
        "close": candle.close,
        "volume": candle.volume,
        "confirm": candle.confirm,
    })
}

fn symbol_json(
    inst: Option<&Instrument>,
    swap: Option<&SwapDetail>,
    symbol: &str,
) -> serde_json::Value {
    json!({
        "symbol": symbol,
        "name": inst.map(|i| i.name.clone()),
        "group": inst.map(|i| i.group.clone()),
        "symbolType": inst.map(|i| i.symbol_type.clone()),
        "digits": inst.map(|i| i.digits),
        "tickSize": inst.map(|i| i.tick_size),
        "contractSize": inst.map(|i| i.contract_size),
        "leverage": inst.map(|i| i.leverage),
        "currency": inst.map(|i| i.currency.clone()),
        "priceCurrency": inst.map(|i| i.price_currency.clone()),
        "profitCurrency": inst.map(|i| i.profit_currency.clone()),
        "swapLong": swap.map(|s| s.swap_long),
        "swapShort": swap.map(|s| s.swap_short),
        "swapLongUsdPerLot": swap.map(|s| s.swap_long),
        "swapShortUsdPerLot": swap.map(|s| s.swap_short),
        "swap3Days": swap.map(|s| s.swap_3_days.clone()),
        "swapType": swap.map(|s| s.swap_type.clone()),
        "swapMode": swap.map(|s| s.swap_type.clone()),
    })
}
