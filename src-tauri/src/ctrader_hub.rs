//! Локальный cTrader market-data hub (Open API через rust-ctrader-connector).
//! HTTP: `GET /ctrader/candles`, `GET /ctrader/quotes`, `GET /ctrader/health`
//! WS:   `/ctrader/ws` — subscribe_quotes / subscribe_candle.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::Json;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use rust_ctrader_connector::payload::{decode_payload, message_payload, PayloadMessage};
use rust_ctrader_connector::proto::*;
use rust_ctrader_connector::{
    load_session_fresh, run_oauth_login, save_session, Config, OpenApiClient, OAuthLoginOptions,
    ClientEvent, DEFAULT_REDIRECT_URI,
};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, RwLock};
use tower_http::cors::{Any, CorsLayer};

/// Spotware: bid/ask/trendbar low в 1/100000 цены.
const PRICE_SCALE: f64 = 100_000.0;

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Публичный base URL после старта (`http://127.0.0.1:port`).
pub fn ctrader_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}"))
    }
}

/// Статус авторизации для UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub ready: bool,
    /** Есть сохранённая OAuth-сессия (файл) — показывать «Выйти». */
    #[serde(default)]
    pub logged_in: bool,
    pub account_id: Option<i64>,
    pub session_path: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteDto {
    pub symbol: String,
    pub bid: Option<f64>,
    pub ask: Option<f64>,
    pub last: Option<f64>,
    pub ts_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BarDto {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

/// Сводка счёта FXPRO / cTrader (баланс).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryDto {
    /// ctidTraderAccountId.
    pub account_id: i64,
    /// Баланс в валюте депозита.
    pub balance: f64,
    /// Экспонента moneyDigits (для отладки).
    pub money_digits: u32,
}

/// Элемент Symbol Search (TradingView).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolSearchDto {
    pub symbol: String,
    pub description: String,
}

/// Свопы символа для калькулятора (USD / лот / сутки).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolSwapDto {
    pub symbol: String,
    /// Своп на покупку (лонг), USD за 1 лот за сутки
    pub swap_long_usd_per_lot: Option<f64>,
    /// Своп на продажу (шорт), USD за 1 лот за сутки
    pub swap_short_usd_per_lot: Option<f64>,
    /// Сырой swapLong из Open API
    pub swap_long_raw: Option<f64>,
    /// Сырой swapShort из Open API
    pub swap_short_raw: Option<f64>,
    /// `pips` | `percentage`
    pub calculation_type: String,
    /// Всегда USD для UI калькулятора
    pub currency: String,
}

#[derive(Debug, Clone)]
struct SymbolMetaCache {
    pip_position: i32,
    lot_size_cents: i64,
    swap_long: Option<f64>,
    swap_short: Option<f64>,
    /// 0 = pips, 1 = percentage
    swap_calculation_type: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum WsOut {
    #[serde(rename = "quote")]
    Quote(QuoteDto),
    #[serde(rename = "candle")]
    Candle {
        symbol: String,
        tf: String,
        bar: BarDto,
    },
    #[serde(rename = "error")]
    Error { message: String },
    #[serde(rename = "subscribed")]
    Subscribed { channel: String, symbol: String },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum WsIn {
    #[serde(rename = "subscribe_quotes")]
    SubscribeQuotes { symbols: Vec<String> },
    #[serde(rename = "unsubscribe_quotes")]
    UnsubscribeQuotes { symbols: Vec<String> },
    #[serde(rename = "subscribe_candle")]
    SubscribeCandle { symbol: String, tf: String },
    #[serde(rename = "unsubscribe_candle")]
    UnsubscribeCandle { symbol: String, tf: String },
}

#[derive(Debug, Deserialize)]
struct CandlesQuery {
    symbol: String,
    #[serde(default = "default_tf")]
    tf: String,
    from: Option<i64>,
    to: Option<i64>,
}

fn default_tf() -> String {
    "300".into()
}

#[derive(Debug, Deserialize)]
struct QuotesQuery {
    /// CSV символов (`FXPRO:XAUUSD,FXPRO:XAGUSD`).
    symbols: String,
}

#[derive(Clone)]
struct HubState {
    inner: Arc<HubInner>,
}

struct HubInner {
    session_path: PathBuf,
    client: RwLock<Option<OpenApiClient>>,
    account_id: RwLock<Option<i64>>,
    /// UI-символ → broker symbolId
    symbol_ids: RwLock<HashMap<String, i64>>,
    /// symbolId → последний UI-символ
    id_to_ui: RwLock<HashMap<i64, String>>,
    /// digits по symbolId (для цены; fallback PRICE_SCALE)
    digits: RwLock<HashMap<i64, i32>>,
    /// Мета символа (свопы / lotSize) из SymbolById
    symbol_meta: RwLock<HashMap<i64, SymbolMetaCache>>,
    last_quotes: RwLock<HashMap<String, QuoteDto>>,
    spot_refcount: Mutex<HashMap<i64, usize>>,
    trend_refcount: Mutex<HashMap<(i64, i32), usize>>,
    bus: broadcast::Sender<WsOut>,
    last_error: RwLock<Option<String>>,
}

impl HubInner {
    fn new(session_path: PathBuf) -> Self {
        let (bus, _) = broadcast::channel(512);
        Self {
            session_path,
            client: RwLock::new(None),
            account_id: RwLock::new(None),
            symbol_ids: RwLock::new(HashMap::new()),
            id_to_ui: RwLock::new(HashMap::new()),
            digits: RwLock::new(HashMap::new()),
            symbol_meta: RwLock::new(HashMap::new()),
            last_quotes: RwLock::new(HashMap::new()),
            spot_refcount: Mutex::new(HashMap::new()),
            trend_refcount: Mutex::new(HashMap::new()),
            bus,
            last_error: RwLock::new(None),
        }
    }
}

/// Нормализация тикера: `FXPRO:XAUUSD` → кандидаты имён на брокере.
fn symbol_candidates(raw: &str) -> Vec<String> {
    let s = raw.trim();
    let bare = s
        .strip_prefix("FXPRO:")
        .or_else(|| s.strip_prefix("fxpro:"))
        .or_else(|| s.strip_prefix("FOREX:"))
        .unwrap_or(s)
        .trim()
        .to_string();
    let mut out = Vec::new();
    for c in [
        bare.clone(),
        format!("{bare}_xp"),
        bare.replace('/', ""),
        format!("{}_xp", bare.replace('/', "")),
    ] {
        if !out.iter().any(|x| x == &c) {
            out.push(c);
        }
    }
    out
}

fn tf_to_period(tf: &str) -> Option<ProtoOaTrendbarPeriod> {
    let key = tf.trim().to_uppercase();
    match key.as_str() {
        "60" | "1" | "M1" => Some(ProtoOaTrendbarPeriod::M1),
        "120" | "M2" => Some(ProtoOaTrendbarPeriod::M2),
        "180" | "M3" => Some(ProtoOaTrendbarPeriod::M3),
        "240" | "M4" => Some(ProtoOaTrendbarPeriod::M4),
        "300" | "5" | "M5" => Some(ProtoOaTrendbarPeriod::M5),
        "600" | "10" | "M10" => Some(ProtoOaTrendbarPeriod::M10),
        "900" | "15" | "M15" => Some(ProtoOaTrendbarPeriod::M15),
        "1800" | "30" | "M30" => Some(ProtoOaTrendbarPeriod::M30),
        "3600" | "60M" | "H1" | "1H" => Some(ProtoOaTrendbarPeriod::H1),
        "14400" | "H4" | "4H" => Some(ProtoOaTrendbarPeriod::H4),
        "43200" | "H12" | "12H" => Some(ProtoOaTrendbarPeriod::H12),
        "86400" | "D" | "1D" | "D1" => Some(ProtoOaTrendbarPeriod::D1),
        "W" | "1W" | "W1" => Some(ProtoOaTrendbarPeriod::W1),
        "MN" | "1M" | "MN1" => Some(ProtoOaTrendbarPeriod::Mn1),
        _ => key.parse::<i32>().ok().and_then(|sec| match sec {
            60 => Some(ProtoOaTrendbarPeriod::M1),
            300 => Some(ProtoOaTrendbarPeriod::M5),
            900 => Some(ProtoOaTrendbarPeriod::M15),
            1800 => Some(ProtoOaTrendbarPeriod::M30),
            3600 => Some(ProtoOaTrendbarPeriod::H1),
            14400 => Some(ProtoOaTrendbarPeriod::H4),
            86400 => Some(ProtoOaTrendbarPeriod::D1),
            _ => None,
        }),
    }
}

fn period_to_tf_label(period: ProtoOaTrendbarPeriod) -> &'static str {
    match period {
        ProtoOaTrendbarPeriod::M1 => "60",
        ProtoOaTrendbarPeriod::M5 => "300",
        ProtoOaTrendbarPeriod::M15 => "900",
        ProtoOaTrendbarPeriod::M30 => "1800",
        ProtoOaTrendbarPeriod::H1 => "3600",
        ProtoOaTrendbarPeriod::H4 => "14400",
        ProtoOaTrendbarPeriod::D1 => "86400",
        _ => "300",
    }
}

fn decode_scaled_price(raw: u64, digits: Option<i32>) -> f64 {
    let div = digits
        .filter(|d| *d > 0 && *d <= 8)
        .map(|d| 10f64.powi(d))
        .unwrap_or(PRICE_SCALE);
    raw as f64 / div
}

fn strip_fxpro_prefix(symbol: &str) -> String {
    let t = symbol.trim();
    if let Some(rest) = t.strip_prefix("FXPRO:") {
        return rest.trim().to_string();
    }
    if let Some(rest) = t.strip_prefix("fxpro:") {
        return rest.trim().to_string();
    }
    t.to_string()
}

/// Quote-валюта USD (XAUUSD) или base USD (USDCNH).
fn fxpro_quote_is_usd(bare: &str) -> bool {
    let u = bare.to_uppercase();
    u.ends_with("USD") && !u.starts_with("USD")
}

fn fxpro_base_is_usd(bare: &str) -> bool {
    bare.to_uppercase().starts_with("USD")
}

/**
 * Своп Open API → USD за 1 лот за сутки.
 * PIPS: money_quote = swap × (lotSize/100) × 10^(-pipPosition); затем в USD.
 * PERCENTAGE: годовой % → /365 от номинала в USD.
 */
fn swap_to_usd_per_lot(
    bare: &str,
    meta: &SymbolMetaCache,
    last_price: Option<f64>,
    usdcnh: Option<f64>,
) -> (Option<f64>, Option<f64>, String) {
    let lot_units = if meta.lot_size_cents > 0 {
        meta.lot_size_cents as f64 / 100.0
    } else {
        0.0
    };
    let calc_type = if meta.swap_calculation_type == 1 {
        "percentage"
    } else {
        "pips"
    };

    let to_usd = |raw: Option<f64>| -> Option<f64> {
        let swap = raw?;
        if !swap.is_finite() {
            return None;
        }
        if calc_type == "percentage" {
            let price = last_price.filter(|p| *p > 0.0)?;
            if !(lot_units > 0.0) {
                return None;
            }
            // Номинал 1 лота в quote; для *USD quote=USD.
            let mut notional_usd = lot_units * price;
            if !fxpro_quote_is_usd(bare) {
                if fxpro_base_is_usd(bare) {
                    // USDCNH: номинал = lot_units USD
                    notional_usd = lot_units;
                } else if let Some(cnh) = usdcnh.filter(|p| *p > 0.0) {
                    notional_usd = (lot_units * price) / cnh;
                } else {
                    return None;
                }
            }
            return Some(notional_usd * (swap / 100.0) / 365.0);
        }
        if !(lot_units > 0.0) || meta.pip_position < 0 {
            return None;
        }
        let pip_size = 10f64.powi(-meta.pip_position);
        let money_quote = swap * lot_units * pip_size;
        if fxpro_quote_is_usd(bare) {
            return Some(money_quote);
        }
        if fxpro_base_is_usd(bare) {
            let price = last_price.filter(|p| *p > 0.0)?;
            return Some(money_quote / price);
        }
        // EURCNH и т.п.: quote=CNH → USD через USDCNH
        let cnh = usdcnh.filter(|p| *p > 0.0)?;
        Some(money_quote / cnh)
    };

    (
        to_usd(meta.swap_long),
        to_usd(meta.swap_short),
        calc_type.to_string(),
    )
}

fn trendbar_to_dto(bar: &ProtoOaTrendbar, digits: Option<i32>) -> Option<BarDto> {
    let low_raw = bar.low?;
    let scale = digits
        .filter(|d| *d > 0 && *d <= 8)
        .map(|d| 10f64.powi(d))
        .unwrap_or(PRICE_SCALE);
    let low = low_raw as f64 / scale;
    let open = low + bar.delta_open.unwrap_or(0) as f64 / scale;
    let close = low + bar.delta_close.unwrap_or(0) as f64 / scale;
    let high = low + bar.delta_high.unwrap_or(0) as f64 / scale;
    let minutes = bar.utc_timestamp_in_minutes? as i64;
    Some(BarDto {
        time: minutes * 60,
        open,
        high,
        low,
        close,
        volume: bar.volume as f64,
    })
}

/// Client id/secret: сначала вшитые на билде (`build.rs` → `cargo:rustc-env`),
/// иначе runtime env / `.env` (удобно для локальной подмены без пересборки).
fn env_creds() -> Result<(String, String), String> {
    let baked_id = option_env!("CTRADER_CLIENT_ID").unwrap_or("").trim();
    let baked_secret = option_env!("CTRADER_CLIENT_SECRET").unwrap_or("").trim();
    if !baked_id.is_empty() && !baked_secret.is_empty() {
        return Ok((baked_id.to_string(), baked_secret.to_string()));
    }

    let _ = dotenvy::dotenv();
    let id = std::env::var("CTRADER_CLIENT_ID")
        .unwrap_or_default()
        .trim()
        .to_string();
    let secret = std::env::var("CTRADER_CLIENT_SECRET")
        .unwrap_or_default()
        .trim()
        .to_string();
    if id.is_empty() || secret.is_empty() {
        return Err(
            "CTRADER_CLIENT_ID/SECRET не вшиты в билд и не заданы в окружении/.env".into(),
        );
    }
    Ok((id, secret))
}

impl HubState {
    async fn ensure_ready(&self) -> Result<(), String> {
        if self.inner.client.read().await.is_some() && self.inner.account_id.read().await.is_some()
        {
            return Ok(());
        }
        self.connect().await
    }

    async fn connect(&self) -> Result<(), String> {
        let (client_id, client_secret) = env_creds()?;
        let session = load_session_fresh(&self.inner.session_path, &client_id, &client_secret)
            .await
            .map_err(|e| e.to_string())?;

        // Probe на demo, затем host по is_live.
        let probe = OpenApiClient::new({
            let mut c = Config::demo();
            c.auto_reconnect = true;
            c.command_timeout = Duration::from_secs(30);
            c
        });
        probe.open().await.map_err(|e| e.to_string())?;
        probe
            .application_auth(&client_id, &client_secret)
            .await
            .map_err(|e| e.to_string())?;
        let accounts = probe
            .accounts_by_access_token(&session.access_token)
            .await
            .map_err(|e| e.to_string())?;
        probe.close().await;

        let chosen = accounts
            .ctid_trader_account
            .iter()
            .find(|a| {
                std::env::var("CTRADER_ACCOUNT_ID")
                    .ok()
                    .and_then(|s| s.parse::<u64>().ok())
                    .map(|id| a.ctid_trader_account_id == id)
                    .unwrap_or(false)
            })
            .or_else(|| accounts.ctid_trader_account.first())
            .ok_or_else(|| "нет торговых аккаунтов в OAuth-сессии".to_string())?;

        let account_id = chosen.ctid_trader_account_id as i64;
        let is_live = chosen.is_live.unwrap_or(false);
        let mut cfg = if is_live {
            Config::live()
        } else {
            Config::demo()
        };
        cfg.auto_reconnect = true;
        cfg.command_timeout = Duration::from_secs(30);

        let client = OpenApiClient::new(cfg);
        client.open().await.map_err(|e| e.to_string())?;
        client
            .application_auth(&client_id, &client_secret)
            .await
            .map_err(|e| e.to_string())?;
        client
            .account_auth(account_id, &session.access_token)
            .await
            .map_err(|e| e.to_string())?;

        let symbols = client
            .symbols_list(account_id, false)
            .await
            .map_err(|e| e.to_string())?;
        {
            let mut map = self.inner.symbol_ids.write().await;
            let mut id_to_ui = self.inner.id_to_ui.write().await;
            map.clear();
            for s in &symbols.symbol {
                if let Some(name) = &s.symbol_name {
                    map.insert(name.clone(), s.symbol_id);
                    id_to_ui.insert(s.symbol_id, name.clone());
                }
            }
        }

        // digits для первых нужных — подтянем lazy через symbol_by_id при resolve

        *self.inner.client.write().await = Some(client.clone());
        *self.inner.account_id.write().await = Some(account_id);
        *self.inner.last_error.write().await = None;

        let hub = self.clone();
        tokio::spawn(async move {
            hub.event_loop(client).await;
        });

        tracing::info!(account_id, is_live, "cTrader hub подключён");
        Ok(())
    }

    async fn event_loop(&self, client: OpenApiClient) {
        let mut rx = client.subscribe_events();
        loop {
            match rx.recv().await {
                Ok(ClientEvent::Message(msg)) => {
                    if msg.payload_type == rust_ctrader_connector::payload::oa::SPOT_EVENT {
                        if let Ok(ev) =
                            decode_payload::<ProtoOaSpotEvent>(message_payload(&msg))
                        {
                            self.on_spot(ev).await;
                        }
                    }
                }
                Ok(ClientEvent::Close) | Ok(ClientEvent::ReconnectFailed) => {
                    *self.inner.client.write().await = None;
                    break;
                }
                Err(broadcast::error::RecvError::Closed) => break,
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                _ => {}
            }
        }
    }

    async fn on_spot(&self, ev: ProtoOaSpotEvent) {
        let digits = self.inner.digits.read().await.get(&ev.symbol_id).copied();
        let ui = self
            .inner
            .id_to_ui
            .read()
            .await
            .get(&ev.symbol_id)
            .cloned()
            .unwrap_or_else(|| format!("id:{}", ev.symbol_id));

        let bid = ev.bid.map(|v| decode_scaled_price(v, digits));
        let ask = ev.ask.map(|v| decode_scaled_price(v, digits));
        let last = match (bid, ask) {
            (Some(b), Some(a)) => Some((b + a) / 2.0),
            (Some(b), None) => Some(b),
            (None, Some(a)) => Some(a),
            _ => None,
        };
        let ts_ms = chrono::Utc::now().timestamp_millis();
        let quote = QuoteDto {
            symbol: ui.clone(),
            bid,
            ask,
            last,
            ts_ms,
        };
        self.inner
            .last_quotes
            .write()
            .await
            .insert(ui.clone(), quote.clone());
        let _ = self.inner.bus.send(WsOut::Quote(quote));

        // Live trendbars приходят в spot event (repeated trendbar).
        for bar in &ev.trendbar {
            let period = bar
                .period
                .and_then(|p| ProtoOaTrendbarPeriod::try_from(p).ok())
                .unwrap_or(ProtoOaTrendbarPeriod::M5);
            if let Some(dto) = trendbar_to_dto(bar, digits) {
                let _ = self.inner.bus.send(WsOut::Candle {
                    symbol: ui.clone(),
                    tf: period_to_tf_label(period).to_string(),
                    bar: dto,
                });
            }
        }
    }

    async fn resolve_symbol_id(&self, ui_symbol: &str) -> Result<i64, String> {
        self.ensure_ready().await?;
        let candidates = symbol_candidates(ui_symbol);
        {
            let map = self.inner.symbol_ids.read().await;
            for c in &candidates {
                if let Some(id) = map.get(c) {
                    self.inner
                        .id_to_ui
                        .write()
                        .await
                        .insert(*id, ui_symbol.to_string());
                    return Ok(*id);
                }
            }
            // case-insensitive
            for (name, id) in map.iter() {
                for c in &candidates {
                    if name.eq_ignore_ascii_case(c) {
                        self.inner
                            .id_to_ui
                            .write()
                            .await
                            .insert(*id, ui_symbol.to_string());
                        return Ok(*id);
                    }
                }
            }
        }
        Err(format!(
            "символ не найден: {ui_symbol} (пробовали {})",
            candidates.join(", ")
        ))
    }

    async fn ensure_digits(&self, symbol_id: i64) {
        if self.inner.symbol_meta.read().await.contains_key(&symbol_id)
            && self.inner.digits.read().await.contains_key(&symbol_id)
        {
            return;
        }
        let account_id = match *self.inner.account_id.read().await {
            Some(id) => id,
            None => return,
        };
        let client = match self.inner.client.read().await.clone() {
            Some(c) => c,
            None => return,
        };
        if let Ok(res) = client.symbol_by_id(account_id, vec![symbol_id]).await {
            if let Some(sym) = res.symbol.first() {
                self.inner
                    .digits
                    .write()
                    .await
                    .insert(symbol_id, sym.digits);
                let meta = SymbolMetaCache {
                    pip_position: sym.pip_position,
                    lot_size_cents: sym.lot_size.unwrap_or(0),
                    swap_long: sym.swap_long,
                    swap_short: sym.swap_short,
                    swap_calculation_type: sym.swap_calculation_type.unwrap_or(0),
                };
                self.inner.symbol_meta.write().await.insert(symbol_id, meta);
            }
        }
    }

    /// Свопы символа в USD/лот/сутки для калькулятора.
    async fn get_symbol_swap(&self, ui_symbol: &str) -> Result<SymbolSwapDto, String> {
        self.ensure_ready().await?;
        let symbol_id = self.resolve_symbol_id(ui_symbol).await?;
        self.ensure_digits(symbol_id).await;
        let meta = self
            .inner
            .symbol_meta
            .read()
            .await
            .get(&symbol_id)
            .cloned()
            .ok_or_else(|| format!("нет meta для {ui_symbol}"))?;
        let ui = self
            .inner
            .id_to_ui
            .read()
            .await
            .get(&symbol_id)
            .cloned()
            .unwrap_or_else(|| ui_symbol.to_string());
        let quotes = self.inner.last_quotes.read().await;
        let bare = strip_fxpro_prefix(&ui);
        let last_price = quotes.get(&ui).and_then(|q| q.last).or_else(|| {
            quotes.iter().find_map(|(k, q)| {
                if strip_fxpro_prefix(k).eq_ignore_ascii_case(&bare) {
                    q.last
                } else {
                    None
                }
            })
        });
        let usdcnh = quotes.iter().find_map(|(k, q)| {
            if strip_fxpro_prefix(k).eq_ignore_ascii_case("USDCNH") {
                q.last
            } else {
                None
            }
        });
        drop(quotes);
        let (long_usd, short_usd, calc) = swap_to_usd_per_lot(&bare, &meta, last_price, usdcnh);
        Ok(SymbolSwapDto {
            symbol: format!("FXPRO:{bare}"),
            swap_long_usd_per_lot: long_usd,
            swap_short_usd_per_lot: short_usd,
            swap_long_raw: meta.swap_long,
            swap_short_raw: meta.swap_short,
            calculation_type: calc,
            currency: "USD".into(),
        })
    }

    async fn get_candles(
        &self,
        ui_symbol: &str,
        tf: &str,
        from_ms: Option<i64>,
        to_ms: Option<i64>,
    ) -> Result<Vec<BarDto>, String> {
        self.ensure_ready().await?;
        let period = tf_to_period(tf).ok_or_else(|| format!("неизвестный tf={tf}"))?;
        let symbol_id = self.resolve_symbol_id(ui_symbol).await?;
        self.ensure_digits(symbol_id).await;
        let account_id = self
            .inner
            .account_id
            .read()
            .await
            .ok_or_else(|| "нет account_id".to_string())?;
        let client = self
            .inner
            .client
            .read()
            .await
            .clone()
            .ok_or_else(|| "клиент не подключен".to_string())?;

        // from/to: секунды (< 1e12) или миллисекунды.
        let to_raw = to_ms.unwrap_or_else(|| chrono::Utc::now().timestamp());
        let to_ts = if to_raw < 1_000_000_000_000 {
            to_raw * 1000
        } else {
            to_raw
        };
        let from_raw = from_ms.unwrap_or(to_raw - 86_400);
        let from_ts = if from_raw < 1_000_000_000_000 {
            from_raw * 1000
        } else {
            from_raw
        };

        let res = client
            .get_trendbars(ProtoOaGetTrendbarsReq {
                payload_type: Some(ProtoOaGetTrendbarsReq::PAYLOAD_TYPE as i32),
                ctid_trader_account_id: account_id,
                symbol_id,
                period: period as i32,
                from_timestamp: Some(from_ts),
                to_timestamp: Some(to_ts),
                count: Some(5000),
            })
            .await
            .map_err(|e| e.to_string())?;

        let digits = self.inner.digits.read().await.get(&symbol_id).copied();
        let mut bars: Vec<BarDto> = res
            .trendbar
            .iter()
            .filter_map(|b| trendbar_to_dto(b, digits))
            .collect();
        bars.sort_by_key(|b| b.time);
        Ok(bars)
    }

    async fn retain_spots(&self, symbol_ids: &[i64]) -> Result<(), String> {
        self.ensure_ready().await?;
        let account_id = self
            .inner
            .account_id
            .read()
            .await
            .ok_or_else(|| "нет account_id".to_string())?;
        let client = self
            .inner
            .client
            .read()
            .await
            .clone()
            .ok_or_else(|| "клиент не подключен".to_string())?;

        let mut to_sub = Vec::new();
        {
            let mut refs = self.inner.spot_refcount.lock();
            for id in symbol_ids {
                let e = refs.entry(*id).or_insert(0);
                *e += 1;
                if *e == 1 {
                    to_sub.push(*id);
                }
            }
        }
        if to_sub.is_empty() {
            return Ok(());
        }
        for id in &to_sub {
            self.ensure_digits(*id).await;
        }
        client
            .subscribe_spots(ProtoOaSubscribeSpotsReq {
                payload_type: Some(ProtoOaSubscribeSpotsReq::PAYLOAD_TYPE as i32),
                ctid_trader_account_id: account_id,
                symbol_id: to_sub,
                subscribe_to_spot_timestamp: Some(true),
            })
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    async fn release_spots(&self, symbol_ids: &[i64]) -> Result<(), String> {
        let account_id = match *self.inner.account_id.read().await {
            Some(id) => id,
            None => return Ok(()),
        };
        let client = match self.inner.client.read().await.clone() {
            Some(c) => c,
            None => return Ok(()),
        };
        let mut to_unsub = Vec::new();
        {
            let mut refs = self.inner.spot_refcount.lock();
            for id in symbol_ids {
                if let Some(e) = refs.get_mut(id) {
                    *e = e.saturating_sub(1);
                    if *e == 0 {
                        to_unsub.push(*id);
                        refs.remove(id);
                    }
                }
            }
        }
        if to_unsub.is_empty() {
            return Ok(());
        }
        let _ = client
            .unsubscribe_spots(ProtoOaUnsubscribeSpotsReq {
                payload_type: Some(ProtoOaUnsubscribeSpotsReq::PAYLOAD_TYPE as i32),
                ctid_trader_account_id: account_id,
                symbol_id: to_unsub,
            })
            .await;
        Ok(())
    }

    async fn retain_trendbar(&self, symbol_id: i64, period: ProtoOaTrendbarPeriod) -> Result<(), String> {
        self.ensure_ready().await?;
        let account_id = self
            .inner
            .account_id
            .read()
            .await
            .ok_or_else(|| "нет account_id".to_string())?;
        let client = self
            .inner
            .client
            .read()
            .await
            .clone()
            .ok_or_else(|| "клиент не подключен".to_string())?;
        let key = (symbol_id, period as i32);
        let first = {
            let mut refs = self.inner.trend_refcount.lock();
            let e = refs.entry(key).or_insert(0);
            *e += 1;
            *e == 1
        };
        if !first {
            return Ok(());
        }
        // spots нужны для live trendbar в spot event
        self.retain_spots(&[symbol_id]).await?;
        client
            .subscribe_live_trendbar(ProtoOaSubscribeLiveTrendbarReq {
                payload_type: Some(ProtoOaSubscribeLiveTrendbarReq::PAYLOAD_TYPE as i32),
                ctid_trader_account_id: account_id,
                period: period as i32,
                symbol_id,
            })
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    async fn release_trendbar(&self, symbol_id: i64, period: ProtoOaTrendbarPeriod) -> Result<(), String> {
        let account_id = match *self.inner.account_id.read().await {
            Some(id) => id,
            None => return Ok(()),
        };
        let client = match self.inner.client.read().await.clone() {
            Some(c) => c,
            None => return Ok(()),
        };
        let key = (symbol_id, period as i32);
        let last = {
            let mut refs = self.inner.trend_refcount.lock();
            if let Some(e) = refs.get_mut(&key) {
                *e = e.saturating_sub(1);
                if *e == 0 {
                    refs.remove(&key);
                    true
                } else {
                    false
                }
            } else {
                false
            }
        };
        if last {
            let _ = client
                .unsubscribe_live_trendbar(ProtoOaUnsubscribeLiveTrendbarReq {
                    payload_type: Some(ProtoOaUnsubscribeLiveTrendbarReq::PAYLOAD_TYPE as i32),
                    ctid_trader_account_id: account_id,
                    period: period as i32,
                    symbol_id,
                })
                .await;
            let _ = self.release_spots(&[symbol_id]).await;
        }
        Ok(())
    }

    async fn auth_status(&self) -> AuthStatus {
        let ready = self.inner.client.read().await.is_some()
            && self.inner.account_id.read().await.is_some();
        let logged_in = ready || self.inner.session_path.is_file();
        AuthStatus {
            ready,
            logged_in,
            account_id: *self.inner.account_id.read().await,
            session_path: self.inner.session_path.display().to_string(),
            error: self.inner.last_error.read().await.clone(),
        }
    }

    /// Выход: удалить session file и разорвать Open API.
    async fn logout(&self) -> AuthStatus {
        if let Some(client) = self.inner.client.write().await.take() {
            client.close().await;
        }
        *self.inner.account_id.write().await = None;
        self.inner.symbol_ids.write().await.clear();
        self.inner.id_to_ui.write().await.clear();
        self.inner.digits.write().await.clear();
        self.inner.symbol_meta.write().await.clear();
        self.inner.last_quotes.write().await.clear();
        *self.inner.last_error.write().await = None;
        if self.inner.session_path.is_file() {
            let _ = std::fs::remove_file(&self.inner.session_path);
        }
        self.auth_status().await
    }

    /// Баланс аккаунта (ProtoOATraderReq).
    async fn summary(&self) -> Result<SummaryDto, String> {
        self.ensure_ready().await?;
        let client = self
            .inner
            .client
            .read()
            .await
            .clone()
            .ok_or_else(|| "нет клиента".to_string())?;
        let account_id = self
            .inner
            .account_id
            .read()
            .await
            .ok_or_else(|| "нет account_id".to_string())?;
        let res = client
            .trader(account_id)
            .await
            .map_err(|e| e.to_string())?;
        let trader = res.trader;
        let digits = trader.money_digits.unwrap_or(0);
        let scale = 10f64.powi(digits as i32);
        let balance = if scale > 0.0 {
            trader.balance as f64 / scale
        } else {
            trader.balance as f64
        };
        Ok(SummaryDto {
            account_id,
            balance,
            money_digits: digits,
        })
    }

    /// Список символов Open API для TV Symbol Search (`FXPRO:NAME`).
    async fn list_symbols(&self, query: &str) -> Result<Vec<SymbolSearchDto>, String> {
        self.ensure_ready().await?;
        let q = query.trim().to_uppercase();
        let q = q.strip_prefix("FXPRO:").unwrap_or(&q).trim().to_string();
        let map = self.inner.symbol_ids.read().await;
        let mut out: Vec<SymbolSearchDto> = map
            .keys()
            .filter(|name| {
                if q.is_empty() {
                    return true;
                }
                name.to_uppercase().contains(&q)
            })
            .map(|name| SymbolSearchDto {
                symbol: format!("FXPRO:{name}"),
                description: name.clone(),
            })
            .collect();
        out.sort_by(|a, b| a.symbol.cmp(&b.symbol));
        if out.len() > 200 {
            out.truncate(200);
        }
        Ok(out)
    }
}

#[derive(Debug, Deserialize)]
struct SymbolsQuery {
    /// Подстрока поиска (опционально).
    q: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SymbolQuery {
    /// UI-символ (`FXPRO:XAUUSD`).
    symbol: String,
}

async fn symbols(
    State(hub): State<HubState>,
    Query(q): Query<SymbolsQuery>,
) -> Result<Json<Vec<SymbolSearchDto>>, (StatusCode, String)> {
    let query = q.q.unwrap_or_default();
    hub.list_symbols(&query)
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn symbol_swap(
    State(hub): State<HubState>,
    Query(q): Query<SymbolQuery>,
) -> Result<Json<SymbolSwapDto>, (StatusCode, String)> {
    hub.get_symbol_swap(&q.symbol)
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn summary(
    State(hub): State<HubState>,
) -> Result<Json<SummaryDto>, (StatusCode, String)> {
    hub.summary()
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn health(State(hub): State<HubState>) -> impl IntoResponse {
    // Поднимаем сессию только если есть session file (logged_in), иначе не спамим ошибками.
    let status = hub.auth_status().await;
    if !status.ready && status.logged_in {
        let _ = hub.ensure_ready().await;
        return Json(hub.auth_status().await);
    }
    Json(status)
}

async fn logout(State(hub): State<HubState>) -> impl IntoResponse {
    Json(hub.logout().await)
}

async fn candles(
    State(hub): State<HubState>,
    Query(q): Query<CandlesQuery>,
) -> Result<Json<Vec<BarDto>>, (StatusCode, String)> {
    hub.get_candles(&q.symbol, &q.tf, q.from, q.to)
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn quotes(
    State(hub): State<HubState>,
    Query(q): Query<QuotesQuery>,
) -> Result<Json<Vec<QuoteDto>>, (StatusCode, String)> {
    let symbols: Vec<String> = q
        .symbols
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if symbols.is_empty() {
        return Ok(Json(vec![]));
    }
    hub.ensure_ready()
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let mut ids = Vec::new();
    for s in &symbols {
        match hub.resolve_symbol_id(s).await {
            Ok(id) => ids.push(id),
            Err(e) => return Err((StatusCode::BAD_REQUEST, e)),
        }
    }
    hub.retain_spots(&ids)
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    // краткая пауза на первый spot
    tokio::time::sleep(Duration::from_millis(400)).await;
    let cache = hub.inner.last_quotes.read().await;
    let mut out = Vec::new();
    for s in &symbols {
        if let Some(q) = cache.get(s) {
            out.push(q.clone());
        } else {
            // поиск по alias
            for (k, v) in cache.iter() {
                if symbol_candidates(s).iter().any(|c| c.eq_ignore_ascii_case(k)) {
                    let mut q = v.clone();
                    q.symbol = s.clone();
                    out.push(q);
                    break;
                }
            }
        }
    }
    Ok(Json(out))
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<HubState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| client_ws(socket, hub))
}

async fn client_ws(socket: WebSocket, hub: HubState) {
    let (mut sink, mut stream) = socket.split();
    let mut bus_rx = hub.inner.bus.subscribe();
    let mut quote_syms: HashSet<String> = HashSet::new();
    let mut candle_keys: HashSet<(String, String)> = HashSet::new();
    let mut quote_ids: HashMap<String, i64> = HashMap::new();
    let mut candle_ids: HashMap<(String, String), (i64, ProtoOaTrendbarPeriod)> = HashMap::new();

    loop {
        tokio::select! {
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let parsed: Result<WsIn, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(WsIn::SubscribeQuotes { symbols }) => {
                                let mut ids = Vec::new();
                                for s in symbols {
                                    match hub.resolve_symbol_id(&s).await {
                                        Ok(id) => {
                                            quote_ids.insert(s.clone(), id);
                                            quote_syms.insert(s.clone());
                                            ids.push(id);
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Subscribed {
                                                    channel: "quotes".into(),
                                                    symbol: s,
                                                }).unwrap_or_default().into()
                                            )).await;
                                        }
                                        Err(e) => {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Error { message: e }).unwrap_or_default().into()
                                            )).await;
                                        }
                                    }
                                }
                                let _ = hub.retain_spots(&ids).await;
                            }
                            Ok(WsIn::UnsubscribeQuotes { symbols }) => {
                                let mut ids = Vec::new();
                                for s in symbols {
                                    quote_syms.remove(&s);
                                    if let Some(id) = quote_ids.remove(&s) {
                                        ids.push(id);
                                    }
                                }
                                let _ = hub.release_spots(&ids).await;
                            }
                            Ok(WsIn::SubscribeCandle { symbol, tf }) => {
                                let period = match tf_to_period(&tf) {
                                    Some(p) => p,
                                    None => {
                                        let _ = sink.send(Message::Text(
                                            serde_json::to_string(&WsOut::Error {
                                                message: format!("tf={tf}"),
                                            }).unwrap_or_default().into()
                                        )).await;
                                        continue;
                                    }
                                };
                                match hub.resolve_symbol_id(&symbol).await {
                                    Ok(id) => {
                                        candle_keys.insert((symbol.clone(), tf.clone()));
                                        candle_ids.insert((symbol.clone(), tf.clone()), (id, period));
                                        if let Err(e) = hub.retain_trendbar(id, period).await {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Error { message: e }).unwrap_or_default().into()
                                            )).await;
                                        } else {
                                            let _ = sink.send(Message::Text(
                                                serde_json::to_string(&WsOut::Subscribed {
                                                    channel: format!("candle:{tf}"),
                                                    symbol,
                                                }).unwrap_or_default().into()
                                            )).await;
                                        }
                                    }
                                    Err(e) => {
                                        let _ = sink.send(Message::Text(
                                            serde_json::to_string(&WsOut::Error { message: e }).unwrap_or_default().into()
                                        )).await;
                                    }
                                }
                            }
                            Ok(WsIn::UnsubscribeCandle { symbol, tf }) => {
                                candle_keys.remove(&(symbol.clone(), tf.clone()));
                                if let Some((id, period)) = candle_ids.remove(&(symbol, tf)) {
                                    let _ = hub.release_trendbar(id, period).await;
                                }
                            }
                            Err(e) => {
                                let _ = sink.send(Message::Text(
                                    serde_json::to_string(&WsOut::Error {
                                        message: format!("bad json: {e}"),
                                    }).unwrap_or_default().into()
                                )).await;
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(Message::Ping(p))) => {
                        let _ = sink.send(Message::Pong(p)).await;
                    }
                    _ => {}
                }
            }
            evt = bus_rx.recv() => {
                match evt {
                    Ok(WsOut::Quote(q)) => {
                        let wanted = quote_syms.contains(&q.symbol)
                            || quote_syms.iter().any(|s| {
                                symbol_candidates(s).iter().any(|c| c.eq_ignore_ascii_case(&q.symbol))
                                    || symbol_candidates(&q.symbol).iter().any(|c| c.eq_ignore_ascii_case(s))
                            });
                        if wanted {
                            let mut out = q.clone();
                            // отдаём UI-символ из подписки если есть
                            if let Some(ui) = quote_syms.iter().find(|s| {
                                symbol_candidates(s).iter().any(|c| c.eq_ignore_ascii_case(&q.symbol))
                                    || s.as_str() == q.symbol
                            }) {
                                out.symbol = ui.clone();
                            }
                            let _ = sink.send(Message::Text(
                                serde_json::to_string(&WsOut::Quote(out)).unwrap_or_default().into()
                            )).await;
                        }
                    }
                    Ok(WsOut::Candle { symbol, tf, bar }) => {
                        let hit = candle_keys.iter().any(|(s, t)| {
                            (s == &symbol
                                || symbol_candidates(s).iter().any(|c| c.eq_ignore_ascii_case(&symbol)))
                                && (t == &tf || tf_to_period(t) == tf_to_period(&tf))
                        });
                        if hit {
                            let ui = candle_keys
                                .iter()
                                .find(|(s, t)| {
                                    (s == &symbol
                                        || symbol_candidates(s)
                                            .iter()
                                            .any(|c| c.eq_ignore_ascii_case(&symbol)))
                                        && t == &tf
                                })
                                .map(|(s, _)| s.clone())
                                .unwrap_or(symbol);
                            let _ = sink.send(Message::Text(
                                serde_json::to_string(&WsOut::Candle {
                                    symbol: ui,
                                    tf,
                                    bar,
                                }).unwrap_or_default().into()
                            )).await;
                        }
                    }
                    Ok(_) => {}
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    // cleanup
    let ids: Vec<i64> = quote_ids.values().copied().collect();
    let _ = hub.release_spots(&ids).await;
    for (_, (id, period)) in candle_ids {
        let _ = hub.release_trendbar(id, period).await;
    }
}

/// Собирает router хаба (пути `/ctrader/...`).
pub fn build_hub_router(session_path: PathBuf) -> Router {
    if let Some(parent) = session_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let hub = HubState {
        inner: Arc::new(HubInner::new(session_path)),
    };
    let hub_boot = hub.clone();
    tokio::spawn(async move {
        if let Err(e) = hub_boot.connect().await {
            tracing::warn!("cTrader hub: отложенный connect: {e}");
            *hub_boot.inner.last_error.write().await = Some(e);
        }
    });
    Router::new()
        .route("/ctrader/health", get(health))
        .route("/ctrader/summary", get(summary))
        .route("/ctrader/logout", post(logout))
        .route("/ctrader/candles", get(candles))
        .route("/ctrader/quotes", get(quotes))
        .route("/ctrader/symbols", get(symbols))
        .route("/ctrader/symbol", get(symbol_swap))
        .route("/ctrader/ws", get(ws_handler))
        // алиасы для same-origin gateway smartmoney
        .route("/forex/ctrader/candles", get(candles))
        .route("/forex/ctrader/quotes", get(quotes))
        .route("/forex/ctrader/health", get(health))
        .route("/forex/ctrader/summary", get(summary))
        .route("/forex/ctrader/logout", post(logout))
        .route("/forex/ctrader/symbols", get(symbols))
        .route("/forex/ctrader/symbol", get(symbol_swap))
        .route("/ctrader-md/ws", get(ws_handler))
        .with_state(hub)
}

/// Запускает HTTP/WS сервер. `session_dir` — каталог для `ctrader-session.json`.
pub async fn start_ctrader_hub(session_dir: PathBuf) -> Result<String, String> {
    let _ = dotenvy::dotenv();
    let session_path = std::env::var("CTRADER_SESSION_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| session_dir.join("ctrader-session.json"));

    let app = build_hub_router(session_path).layer(
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any),
    );

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("ctrader hub bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("ctrader hub addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}");

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            tracing::warn!("cTrader hub stopped: {e}");
        }
    });

    Ok(base)
}

/// Интерактивный OAuth → session file → reconnect.
pub async fn oauth_login(session_path: PathBuf) -> Result<AuthStatus, String> {
    let (client_id, client_secret) = env_creds()?;
    if let Some(parent) = session_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    // временно CTRADER_SESSION_PATH для save внутри crate helpers
    std::env::set_var("CTRADER_SESSION_PATH", &session_path);
    let opts = OAuthLoginOptions {
        client_id,
        client_secret,
        redirect_uri: std::env::var("CTRADER_REDIRECT_URI")
            .unwrap_or_else(|_| DEFAULT_REDIRECT_URI.to_string()),
        scope: rust_ctrader_connector::OAuthScope::Trading,
        timeout: Duration::from_secs(300),
        open_browser: true,
    };
    let session = run_oauth_login(opts).await.map_err(|e| e.to_string())?;
    save_session(&session_path, &session).map_err(|e| e.to_string())?;
    Ok(AuthStatus {
        ready: false,
        logged_in: session_path.is_file(),
        account_id: None,
        session_path: session_path.display().to_string(),
        error: None,
    })
}

/// Выход из cTrader: disconnect hub + удалить session file.
pub async fn oauth_logout(session_path: PathBuf) -> Result<AuthStatus, String> {
    if let Some(base) = ctrader_api_base() {
        let url = format!("{base}/ctrader/logout");
        match reqwest::Client::new().post(&url).send().await {
            Ok(resp) => {
                if let Ok(body) = resp.text().await {
                    if let Ok(status) = serde_json::from_str::<AuthStatus>(&body) {
                        return Ok(status);
                    }
                }
            }
            Err(e) => tracing::warn!("cTrader logout hub: {e}"),
        }
    }
    if session_path.is_file() {
        std::fs::remove_file(&session_path).map_err(|e| format!("удалить session: {e}"))?;
    }
    Ok(AuthStatus {
        ready: false,
        logged_in: false,
        account_id: None,
        session_path: session_path.display().to_string(),
        error: None,
    })
}

/// Путь к session file по умолчанию.
pub fn default_session_path(app_data: &std::path::Path) -> PathBuf {
    std::env::var("CTRADER_SESSION_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| app_data.join("ctrader-session.json"))
}
