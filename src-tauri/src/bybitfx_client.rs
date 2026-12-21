//! Клиент Bybit TradFi CFD: REST `api2.bybit.com/fapi/copymt5` и WS `ws2.bybit.com/realtime_web`.
//! Не Bybit V5 perps и не MetaTrader Web Terminal.

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use flate2::read::GzDecoder;
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, ORIGIN, REFERER, USER_AGENT};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{broadcast, Notify};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tracing::warn;

/// REST Bybit CFD (без Akamai на www).
pub const REST_BASE: &str = "https://api2.bybit.com";
/// WS сайта Bybit.
pub const WS_URL: &str = "wss://ws2.bybit.com/realtime_web";
const REST_PREFIX: &str = "/fapi/copymt5";
const USER_AGENT_VALUE: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const TICKERS_ALL_TOPIC: &str = "mt5.tickers.all";
const INSTRUMENTS_TTL: Duration = Duration::from_secs(5 * 60);
const SWAP_TTL: Duration = Duration::from_secs(30 * 60);
const KLINE_PAGE: usize = 500;
const KLINE_MAX_PAGES: usize = 40;
const WS_MAX_ARGS: usize = 10;
const WEEK_ANCHOR_SEC: i64 = 4 * 86400;

/// Инструмент каталога CFD.
#[derive(Debug, Clone)]
pub struct Instrument {
    pub symbol: String,
    pub underlying: String,
    pub name: String,
    pub group: String,
    pub symbol_type: String,
    pub enable: i32,
    pub status: String,
    pub contract_size: f64,
    pub min_lots: f64,
    pub max_lots: f64,
    pub step_lots: f64,
    pub leverage: f64,
    pub tick_size: f64,
    pub digits: i32,
    pub currency: String,
    pub price_currency: String,
    pub profit_currency: String,
    pub bid: f64,
    pub ask: f64,
    pub prev_close: f64,
    #[allow(dead_code)]
    pub high: f64,
    #[allow(dead_code)]
    pub low: f64,
}

/// Свеча (время — unix seconds).
#[derive(Debug, Clone, PartialEq)]
pub struct Candle {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

/// Live-свеча с ТФ.
#[derive(Debug, Clone)]
pub struct LiveCandle {
    pub symbol: String,
    pub tf: String,
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
    pub confirm: bool,
}

/// Котировка CFD. Last = mid bid/ask.
#[derive(Debug, Clone)]
pub struct Quote {
    pub symbol: String,
    pub bid: Option<f64>,
    pub ask: Option<f64>,
    pub last: Option<f64>,
    pub prev_close: Option<f64>,
    pub ts_ms: i64,
}

/// Своп.
#[derive(Debug, Clone)]
pub struct SwapDetail {
    #[allow(dead_code)]
    pub symbol: String,
    pub swap_long: f64,
    pub swap_short: f64,
    pub swap_3_days: String,
    pub swap_type: String,
}

/// План получения свечей.
#[derive(Debug, Clone)]
pub struct KlinePlan {
    pub tf_key: String,
    pub interval: String,
    pub period_sec: i64,
    pub aggregate: bool,
}

#[derive(Clone)]
struct TickerState {
    bid: f64,
    ask: f64,
    prev_close: f64,
    high: f64,
    low: f64,
    ts_ms: i64,
}

struct CandleAgg {
    #[allow(dead_code)]
    period_sec: i64,
    parts: HashMap<i64, LiveCandle>,
}

struct ClientInner {
    http: reqwest::Client,
    instruments_at: Mutex<Option<Instant>>,
    instruments: Mutex<Vec<Instrument>>,
    instruments_by: Mutex<HashMap<String, Instrument>>,
    swaps: Mutex<HashMap<String, (Instant, SwapDetail)>>,
    tickers: Mutex<HashMap<String, TickerState>>,
    refs: Mutex<HashMap<String, usize>>,
    quote_subs: Mutex<HashSet<String>>,
    candle_subs: Mutex<HashMap<String, KlinePlan>>,
    candle_aggs: Mutex<HashMap<String, CandleAgg>>,
    quote_tx: broadcast::Sender<Quote>,
    candle_tx: broadcast::Sender<LiveCandle>,
    ws_up: Mutex<bool>,
    started: Mutex<bool>,
    flush: Notify,
}

/// Публичный клиент BybitFX.
#[derive(Clone)]
pub struct BybitFxClient {
    inner: Arc<ClientInner>,
}

impl BybitFxClient {
    /// Новый клиент (WS стартует лениво).
    pub fn new() -> Result<Self, String> {
        let mut headers = HeaderMap::new();
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_static(USER_AGENT_VALUE));
        headers.insert(ORIGIN, HeaderValue::from_static("https://www.bybit.com"));
        headers.insert(
            REFERER,
            HeaderValue::from_static("https://www.bybit.com/trade/tradfi/"),
        );
        headers.insert("platform", HeaderValue::from_static("pc"));
        let http = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(Duration::from_secs(12))
            .build()
            .map_err(|e| format!("BybitFX HTTP: {e}"))?;
        let (quote_tx, _) = broadcast::channel(1024);
        let (candle_tx, _) = broadcast::channel(1024);
        Ok(Self {
            inner: Arc::new(ClientInner {
                http,
                instruments_at: Mutex::new(None),
                instruments: Mutex::new(Vec::new()),
                instruments_by: Mutex::new(HashMap::new()),
                swaps: Mutex::new(HashMap::new()),
                tickers: Mutex::new(HashMap::new()),
                refs: Mutex::new(HashMap::new()),
                quote_subs: Mutex::new(HashSet::new()),
                candle_subs: Mutex::new(HashMap::new()),
                candle_aggs: Mutex::new(HashMap::new()),
                quote_tx,
                candle_tx,
                ws_up: Mutex::new(false),
                started: Mutex::new(false),
                flush: Notify::new(),
            }),
        })
    }

    /// Подписка на котировки (broadcast).
    pub fn subscribe_quote_bus(&self) -> broadcast::Receiver<Quote> {
        self.inner.quote_tx.subscribe()
    }

    /// Подписка на свечи (broadcast).
    pub fn subscribe_candle_bus(&self) -> broadcast::Receiver<LiveCandle> {
        self.inner.candle_tx.subscribe()
    }

    /// WS upstream подключён.
    pub fn ws_connected(&self) -> bool {
        *self.inner.ws_up.lock()
    }

    /// Запуск фонового WS + warmup tickers.all.
    pub fn ensure_started(&self) {
        {
            let mut started = self.inner.started.lock();
            if *started {
                return;
            }
            *started = true;
        }
        let client = self.clone();
        tokio::spawn(async move {
            client.ws_loop().await;
        });
        let _ = self.add_topic(TICKERS_ALL_TOPIC);
    }

    /// Каталог (кэш 5 мин).
    pub async fn instruments(&self) -> Result<Vec<Instrument>, String> {
        {
            let at = self.inner.instruments_at.lock();
            if let Some(ts) = *at {
                if ts.elapsed() < INSTRUMENTS_TTL {
                    let list = self.inner.instruments.lock().clone();
                    if !list.is_empty() {
                        return Ok(list);
                    }
                }
            }
        }
        let list = self.fetch_instruments().await?;
        let mut by = HashMap::new();
        for item in &list {
            by.insert(item.symbol.clone(), item.clone());
            by.insert(item.symbol.to_ascii_uppercase(), item.clone());
        }
        *self.inner.instruments.lock() = list.clone();
        *self.inner.instruments_by.lock() = by;
        *self.inner.instruments_at.lock() = Some(Instant::now());
        Ok(list)
    }

    /// Резолв UI/bare тикера в имя каталога.
    pub async fn resolve_symbol(&self, raw: &str) -> Result<String, String> {
        let list = self.instruments().await.unwrap_or_default();
        let by = self.inner.instruments_by.lock().clone();
        let resolved = resolve_symbol(raw, &by, &list);
        if resolved.is_empty() {
            return Err("Пустой символ BybitFX".into());
        }
        Ok(resolved)
    }

    /// Каталог + live/snapshot котировки.
    pub async fn tickers(&self) -> Result<Vec<(Instrument, Quote)>, String> {
        self.ensure_started();
        let list = self.instruments().await?;
        let live = self.inner.tickers.lock().clone();
        let mut out = Vec::with_capacity(list.len());
        for inst in list {
            let quote = if let Some(st) = live.get(&inst.symbol) {
                quote_from_state(&inst.symbol, st)
            } else {
                quote_from_instrument(&inst)
            };
            out.push((inst, quote));
        }
        Ok(out)
    }

    /// Снимок котировок по символам.
    pub async fn quotes(&self, symbols: &[String]) -> Result<Vec<Quote>, String> {
        self.ensure_started();
        let mut out = Vec::new();
        for raw in symbols {
            let symbol = self.resolve_symbol(raw).await?;
            self.subscribe_quotes_symbol(&symbol);
            let live = self.inner.tickers.lock().get(&symbol).cloned();
            if let Some(st) = live {
                out.push(quote_from_state(&symbol, &st));
                continue;
            }
            if let Some(inst) = self.lookup_instrument(&symbol) {
                out.push(quote_from_instrument(&inst));
            }
        }
        Ok(out)
    }

    /// Своп; None если Bybit не знает символ.
    pub async fn swap(&self, raw: &str) -> Result<Option<SwapDetail>, String> {
        let symbol = self.resolve_symbol(raw).await?;
        {
            let cache = self.inner.swaps.lock();
            if let Some((at, detail)) = cache.get(&symbol) {
                if at.elapsed() < SWAP_TTL {
                    return Ok(Some(detail.clone()));
                }
            }
        }
        let url = format!(
            "{REST_BASE}{REST_PREFIX}/public/v1/gdfx/symbol/get-swap-detail?symbol={}",
            urlencoding_lite(&symbol)
        );
        let value = self.get_json(&url).await?;
        let ret = value.get("retCode").and_then(|v| v.as_i64()).unwrap_or(-1);
        if ret != 0 {
            return Ok(None);
        }
        let result = value.get("result").cloned().unwrap_or(Value::Null);
        let detail = SwapDetail {
            symbol: symbol.clone(),
            swap_long: parse_json_f64(result.get("swapLong")),
            swap_short: parse_json_f64(result.get("swapShort")),
            swap_3_days: result
                .get("swap3Days")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            swap_type: result
                .get("swapType")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
        };
        self.inner
            .swaps
            .lock()
            .insert(symbol, (Instant::now(), detail.clone()));
        Ok(Some(detail))
    }

    /// История свечей [from_sec, to_sec].
    pub async fn candles(
        &self,
        raw: &str,
        tf: &str,
        from_sec: i64,
        to_sec: i64,
    ) -> Result<Vec<Candle>, String> {
        let symbol = self.resolve_symbol(raw).await?;
        let plan = plan_from_tf(tf).ok_or_else(|| format!("Неподдерживаемый ТФ BybitFX: {tf}"))?;
        let mut rows = self
            .kline_native(&symbol, &plan.interval, from_sec, to_sec)
            .await?;
        if plan.aggregate {
            rows = aggregate_candles(&rows, plan.period_sec);
            if from_sec > 0 {
                rows.retain(|c| c.time >= from_sec);
            }
            if to_sec > 0 {
                rows.retain(|c| c.time <= to_sec);
            }
        }
        Ok(rows)
    }

    /// Подписка UI на котировку символа.
    pub fn subscribe_quotes_symbol(&self, symbol: &str) {
        self.ensure_started();
        self.inner.quote_subs.lock().insert(symbol.to_string());
        let _ = self.add_topic(TICKERS_ALL_TOPIC);
    }

    /// Отписка UI от котировки.
    pub fn unsubscribe_quotes_symbol(&self, symbol: &str) {
        self.inner.quote_subs.lock().remove(symbol);
    }

    /// Подписка UI на live-свечи.
    pub async fn subscribe_candles_symbol(&self, raw: &str, tf: &str) -> Result<String, String> {
        self.ensure_started();
        let symbol = self.resolve_symbol(raw).await?;
        let plan = plan_from_tf(tf).ok_or_else(|| format!("Неподдерживаемый ТФ BybitFX: {tf}"))?;
        let key = format!("{symbol}|{}", plan.tf_key);
        self.inner
            .candle_subs
            .lock()
            .insert(key.clone(), plan.clone());
        let topic = format!("mt5.kline.{}.{}", plan.interval, symbol);
        self.add_topic(&topic)?;
        if plan.aggregate {
            self.seed_aggregated(&symbol, &plan).await;
        }
        Ok(symbol)
    }

    /// Отписка UI от live-свечей.
    pub async fn unsubscribe_candles_symbol(&self, raw: &str, tf: &str) {
        let symbol = match self.resolve_symbol(raw).await {
            Ok(s) => s,
            Err(_) => return,
        };
        let Some(plan) = plan_from_tf(tf) else {
            return;
        };
        let key = format!("{symbol}|{}", plan.tf_key);
        self.inner.candle_subs.lock().remove(&key);
        self.inner.candle_aggs.lock().remove(&key);
        let still = self
            .inner
            .candle_subs
            .lock()
            .values()
            .any(|p| p.interval == plan.interval);
        if !still {
            let topic = format!("mt5.kline.{}.{}", plan.interval, symbol);
            self.release_topic(&topic);
        }
    }

    fn lookup_instrument(&self, symbol: &str) -> Option<Instrument> {
        self.inner.instruments_by.lock().get(symbol).cloned()
    }

    fn add_topic(&self, topic: &str) -> Result<(), String> {
        {
            let mut refs = self.inner.refs.lock();
            *refs.entry(topic.to_string()).or_insert(0) += 1;
        }
        self.inner.flush.notify_waiters();
        Ok(())
    }

    fn release_topic(&self, topic: &str) {
        let mut refs = self.inner.refs.lock();
        if let Some(n) = refs.get_mut(topic) {
            *n = n.saturating_sub(1);
            if *n == 0 && topic != TICKERS_ALL_TOPIC {
                refs.remove(topic);
            }
        }
        drop(refs);
        self.inner.flush.notify_waiters();
    }

    async fn fetch_instruments(&self) -> Result<Vec<Instrument>, String> {
        let url = format!("{REST_BASE}{REST_PREFIX}/public/v1/gdfx/symbol/list?language=en-US");
        let value = self.get_json(&url).await?;
        parse_symbol_list(&value)
    }

    async fn get_json(&self, url: &str) -> Result<Value, String> {
        let resp = self
            .inner
            .http
            .get(url)
            .send()
            .await
            .map_err(|e| format!("BybitFX HTTP {url}: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("BybitFX body: {e}"))?;
        if !status.is_success() {
            let snippet = String::from_utf8_lossy(&body);
            return Err(format!(
                "BybitFX HTTP {status}: {}",
                snippet.chars().take(200).collect::<String>()
            ));
        }
        serde_json::from_slice(&body).map_err(|e| format!("BybitFX JSON: {e}"))
    }

    async fn kline_native(
        &self,
        symbol: &str,
        interval: &str,
        from_sec: i64,
        mut to_sec: i64,
    ) -> Result<Vec<Candle>, String> {
        if to_sec <= 0 {
            to_sec = now_sec();
        }
        let step = interval_seconds(interval);
        if step <= 0 {
            return Err(format!("kline: неизвестный interval {interval}"));
        }
        let from_sec = clamp_kline_from(from_sec, to_sec, step, interval);
        let mut by_sec: HashMap<i64, Candle> = HashMap::new();
        let mut end_ms = to_sec * 1000;
        for _ in 0..KLINE_MAX_PAGES {
            let url = format!(
                "{REST_BASE}{REST_PREFIX}/kline?symbol={}&interval={interval}&limit={KLINE_PAGE}&to={end_ms}&timeStamp={}",
                urlencoding_lite(symbol),
                now_ms()
            );
            let value = self.get_json(&url).await?;
            let ret = value
                .get("ret_code")
                .and_then(|v| v.as_i64())
                .or_else(|| value.get("retCode").and_then(|v| v.as_i64()))
                .unwrap_or(-1);
            if ret != 0 {
                let msg = value
                    .get("ret_msg")
                    .or_else(|| value.get("retMsg"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                return Err(format!("kline {symbol} {interval}: ret={ret} {msg}"));
            }
            let rows = value
                .pointer("/result/list")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if rows.is_empty() {
                break;
            }
            let mut oldest = i64::MAX;
            for row in &rows {
                if let Some(candle) = parse_kline_row(row) {
                    if candle.time > to_sec {
                        continue;
                    }
                    oldest = oldest.min(candle.time);
                    by_sec.insert(candle.time, candle);
                }
            }
            if from_sec <= 0 || oldest == i64::MAX || oldest <= from_sec || rows.len() < KLINE_PAGE
            {
                break;
            }
            end_ms = (oldest - 1) * 1000;
        }
        let mut out: Vec<Candle> = by_sec
            .into_values()
            .filter(|c| from_sec <= 0 || c.time >= from_sec)
            .collect();
        out.sort_by_key(|c| c.time);
        Ok(out)
    }

    async fn seed_aggregated(&self, symbol: &str, plan: &KlinePlan) {
        let now = now_sec();
        let bucket = bucket_start(now, plan.period_sec);
        if let Ok(rows) = self.kline_native(symbol, "60", bucket, now).await {
            let key = format!("{symbol}|{}", plan.tf_key);
            let mut aggs = self.inner.candle_aggs.lock();
            let agg = aggs.entry(key).or_insert_with(|| CandleAgg {
                period_sec: plan.period_sec,
                parts: HashMap::new(),
            });
            for row in rows {
                agg.parts.insert(
                    row.time,
                    LiveCandle {
                        symbol: symbol.to_string(),
                        tf: plan.tf_key.clone(),
                        time: row.time,
                        open: row.open,
                        high: row.high,
                        low: row.low,
                        close: row.close,
                        volume: 0.0,
                        confirm: true,
                    },
                );
            }
            if let Some(live) = fold_agg(symbol, plan, agg, false) {
                let _ = self.inner.candle_tx.send(live);
            }
        }
    }

    async fn ws_loop(self) {
        loop {
            if let Err(err) = self.ws_session().await {
                warn!("BybitFX WS: {err}");
            }
            *self.inner.ws_up.lock() = false;
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    }

    async fn ws_session(&self) -> Result<(), String> {
        let url = format!("{WS_URL}?v=1&timestamp={}", now_ms());
        let mut req = url
            .into_client_request()
            .map_err(|e| format!("BybitFX WS request: {e}"))?;
        req.headers_mut()
            .insert(ORIGIN, HeaderValue::from_static("https://www.bybit.com"));
        req.headers_mut()
            .insert(USER_AGENT, HeaderValue::from_static(USER_AGENT_VALUE));
        let (ws, _) = tokio_tungstenite::connect_async(req)
            .await
            .map_err(|e| format!("BybitFX WS connect: {e}"))?;
        *self.inner.ws_up.lock() = true;
        let (mut sink, mut stream) = ws.split();
        let mut sent: HashSet<String> = HashSet::new();
        self.sync_upstream(&mut sink, &mut sent).await?;
        let mut ping = tokio::time::interval(Duration::from_secs(15));
        ping.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                _ = ping.tick() => {
                    let body = json!({"op":"ping","args":[now_ms()]}).to_string();
                    sink.send(Message::Text(body.into()))
                        .await
                        .map_err(|e| format!("BybitFX ping: {e}"))?;
                }
                _ = self.inner.flush.notified() => {
                    self.sync_upstream(&mut sink, &mut sent).await?;
                }
                msg = stream.next() => {
                    match msg {
                        Some(Ok(Message::Binary(bin))) => {
                            let decoded = decode_ws_frame(&bin)?;
                            self.handle_ws_payload(&decoded);
                        }
                        Some(Ok(Message::Text(text))) => {
                            self.handle_ws_payload(text.as_bytes());
                        }
                        Some(Ok(Message::Ping(p))) => {
                            let _ = sink.send(Message::Pong(p)).await;
                        }
                        Some(Ok(Message::Close(_))) | None => {
                            return Err("BybitFX WS closed".into());
                        }
                        Some(Err(e)) => return Err(format!("BybitFX WS read: {e}")),
                        _ => {}
                    }
                }
            }
        }
    }

    async fn sync_upstream<S>(&self, sink: &mut S, sent: &mut HashSet<String>) -> Result<(), String>
    where
        S: SinkExt<Message> + Unpin,
        S::Error: std::fmt::Display,
    {
        let wanted: HashSet<String> = self.inner.refs.lock().keys().cloned().collect();
        let to_sub: Vec<String> = wanted.difference(sent).cloned().collect();
        let to_unsub: Vec<String> = sent.difference(&wanted).cloned().collect();
        for chunk in to_sub.chunks(WS_MAX_ARGS) {
            let body = json!({"op":"subscribe","args": chunk}).to_string();
            sink.send(Message::Text(body.into()))
                .await
                .map_err(|e| format!("BybitFX subscribe: {e}"))?;
            for topic in chunk {
                sent.insert(topic.clone());
            }
        }
        for chunk in to_unsub.chunks(WS_MAX_ARGS) {
            let body = json!({"op":"unsubscribe","args": chunk}).to_string();
            sink.send(Message::Text(body.into()))
                .await
                .map_err(|e| format!("BybitFX unsubscribe: {e}"))?;
            for topic in chunk {
                sent.remove(topic);
            }
        }
        Ok(())
    }

    fn handle_ws_payload(&self, data: &[u8]) {
        let parsed = parse_ws_message(data);
        if parsed.is_control {
            return;
        }
        if !parsed.tickers.is_empty() {
            let quote_subs = self.inner.quote_subs.lock().clone();
            let mut state = self.inner.tickers.lock();
            for row in parsed.tickers {
                if row.s.is_empty() {
                    continue;
                }
                let entry = state.entry(row.s.clone()).or_insert(TickerState {
                    bid: 0.0,
                    ask: 0.0,
                    prev_close: 0.0,
                    high: 0.0,
                    low: 0.0,
                    ts_ms: 0,
                });
                merge_ticker(entry, &row);
                if quote_subs.contains(&row.s) {
                    let _ = self.inner.quote_tx.send(quote_from_state(&row.s, entry));
                }
            }
            return;
        }
        if parsed.candles.is_empty() {
            return;
        }
        let subs = self.inner.candle_subs.lock().clone();
        for candle in parsed.candles {
            for (key, plan) in &subs {
                let (sym, _) = key.split_once('|').unwrap_or((key, ""));
                if !sym.eq_ignore_ascii_case(&candle.symbol) {
                    continue;
                }
                if !plan.aggregate {
                    if candle.tf == plan.tf_key || tf_key_from_interval_period(&candle.tf, plan) {
                        let mut live = candle.clone();
                        live.tf = plan.tf_key.clone();
                        live.symbol = sym.to_string();
                        let _ = self.inner.candle_tx.send(live);
                    }
                    continue;
                }
                let mut aggs = self.inner.candle_aggs.lock();
                let agg = aggs.entry(key.clone()).or_insert_with(|| CandleAgg {
                    period_sec: plan.period_sec,
                    parts: HashMap::new(),
                });
                agg.parts.insert(candle.time, candle.clone());
                if let Some(live) = fold_agg(sym, plan, agg, candle.confirm) {
                    let _ = self.inner.candle_tx.send(live);
                }
            }
        }
    }
}

fn tf_key_from_interval_period(candle_tf: &str, plan: &KlinePlan) -> bool {
    candle_tf == plan.interval || candle_tf == plan.tf_key
}

fn fold_agg(
    symbol: &str,
    plan: &KlinePlan,
    agg: &CandleAgg,
    confirm_hint: bool,
) -> Option<LiveCandle> {
    if agg.parts.is_empty() {
        return None;
    }
    let now_bucket = bucket_start(now_sec(), plan.period_sec);
    let mut parts: Vec<&LiveCandle> = agg
        .parts
        .values()
        .filter(|c| bucket_start(c.time, plan.period_sec) == now_bucket)
        .collect();
    if parts.is_empty() {
        parts = agg.parts.values().collect();
    }
    parts.sort_by_key(|c| c.time);
    let first = parts.first()?;
    let last = parts.last()?;
    let high = parts.iter().map(|c| c.high).fold(f64::MIN, f64::max);
    let low = parts.iter().map(|c| c.low).fold(f64::MAX, f64::min);
    Some(LiveCandle {
        symbol: symbol.to_string(),
        tf: plan.tf_key.clone(),
        time: bucket_start(first.time, plan.period_sec),
        open: first.open,
        high,
        low,
        close: last.close,
        volume: 0.0,
        confirm: confirm_hint && last.confirm,
    })
}

/// Базовый тикер без `+` / `.s`.
pub fn underlying_of(symbol: &str) -> String {
    let mut s = symbol.trim().to_string();
    if let Some(stripped) = s.strip_suffix('+') {
        s = stripped.to_string();
    }
    if let Some(stripped) = s.strip_suffix(".s") {
        s = stripped.to_string();
    }
    s
}

/// Резолв символа по каталогу.
pub fn resolve_symbol(raw: &str, by: &HashMap<String, Instrument>, list: &[Instrument]) -> String {
    let mut t = raw.trim().to_string();
    if let Some((_, rest)) = t.split_once(':') {
        t = rest.trim().to_string();
    }
    if t.is_empty() {
        return String::new();
    }
    if by.is_empty() {
        return t;
    }
    let candidates = [
        t.clone(),
        t.to_ascii_uppercase(),
        format!("{}+", t.to_ascii_uppercase()),
        underlying_of(&t),
        format!("{}+", underlying_of(&t.to_ascii_uppercase())),
    ];
    if let Some(found) = pick_known(by, &candidates) {
        return found;
    }
    let under = underlying_of(&t);
    let mut fallback = String::new();
    for inst in list {
        if !inst.symbol.eq_ignore_ascii_case(&t)
            && !inst.underlying.eq_ignore_ascii_case(&under)
            && !inst.underlying.eq_ignore_ascii_case(&t)
        {
            continue;
        }
        if inst.enable > 0 {
            return inst.symbol.clone();
        }
        if fallback.is_empty() || inst.symbol < fallback {
            fallback = inst.symbol.clone();
        }
    }
    if !fallback.is_empty() {
        return fallback;
    }
    let upper = t.to_ascii_uppercase();
    if let Some(base) = upper.strip_suffix("USDT") {
        let extra = [
            base.to_string(),
            format!("{base}+"),
            format!("{base}USD"),
            format!("{base}USD+"),
        ];
        if let Some(found) = pick_known(by, &extra) {
            return found;
        }
    }
    t
}

fn pick_known(by: &HashMap<String, Instrument>, candidates: &[String]) -> Option<String> {
    let mut first: Option<String> = None;
    for candidate in candidates {
        if candidate.is_empty() {
            continue;
        }
        let inst = by
            .get(candidate)
            .or_else(|| by.get(&candidate.to_ascii_uppercase()));
        let Some(inst) = inst else {
            continue;
        };
        if inst.enable > 0 {
            return Some(inst.symbol.clone());
        }
        if first.is_none() {
            first = Some(inst.symbol.clone());
        }
    }
    first
}

/// План ТФ.
pub fn plan_from_tf(tf: &str) -> Option<KlinePlan> {
    let key = tf_key_from_tf(tf)?;
    let period_sec = seconds_by_key(&key)?;
    if let Some(interval) = native_interval(&key) {
        return Some(KlinePlan {
            tf_key: key,
            interval: interval.to_string(),
            period_sec,
            aggregate: false,
        });
    }
    Some(KlinePlan {
        tf_key: key,
        interval: "60".into(),
        period_sec,
        aggregate: true,
    })
}

/// Канонический ключ ТФ.
pub fn tf_key_from_tf(tf: &str) -> Option<String> {
    let raw = tf.trim();
    if raw.is_empty() {
        return None;
    }
    if raw == "1M" || raw == "M" {
        return None;
    }
    let normalized = raw.to_ascii_lowercase();
    match normalized.as_str() {
        "d" | "1d" | "86400" | "1440" => return Some("1d".into()),
        "w" | "1w" | "604800" => return Some("1w".into()),
        _ => {}
    }
    if let Some(num) = normalized
        .strip_suffix("min")
        .or_else(|| normalized.strip_suffix('m'))
    {
        let key = format!("{num}m");
        if seconds_by_key(&key).is_some() {
            return Some(key);
        }
        return None;
    }
    if let Some(num) = normalized.strip_suffix('h') {
        let key = format!("{num}h");
        if seconds_by_key(&key).is_some() {
            return Some(key);
        }
        return None;
    }
    let value: i64 = normalized.parse().ok()?;
    if value <= 0 {
        return None;
    }
    for key in ["1m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w"] {
        if seconds_by_key(key) == Some(value) {
            return Some(key.into());
        }
    }
    for key in ["1m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w"] {
        if seconds_by_key(key) == Some(value * 60) {
            return Some(key.into());
        }
    }
    None
}

fn seconds_by_key(key: &str) -> Option<i64> {
    Some(match key {
        "1m" => 60,
        "5m" => 300,
        "15m" => 900,
        "30m" => 1800,
        "1h" => 3600,
        "2h" => 7200,
        "4h" => 14400,
        "1d" => 86400,
        "1w" => 604800,
        _ => return None,
    })
}

fn native_interval(key: &str) -> Option<&'static str> {
    Some(match key {
        "1m" => "1",
        "5m" => "5",
        "15m" => "15",
        "30m" => "30",
        "1h" => "60",
        _ => return None,
    })
}

fn interval_seconds(interval: &str) -> i64 {
    match interval {
        "1" => 60,
        "5" => 300,
        "15" => 900,
        "30" => 1800,
        "60" => 3600,
        _ => 0,
    }
}

fn clamp_kline_from(from_sec: i64, to_sec: i64, step: i64, interval: &str) -> i64 {
    if from_sec <= 0 || to_sec <= from_sec || step <= 0 {
        return from_sec;
    }
    let max_bars = match interval {
        "1" => 2500,
        "5" => 3000,
        _ => 4000,
    };
    let earliest = to_sec - max_bars * step;
    if earliest <= from_sec {
        from_sec
    } else {
        earliest
    }
}

/// Начало бакета.
pub fn bucket_start(t: i64, period_sec: i64) -> i64 {
    if period_sec <= 0 {
        return t;
    }
    if period_sec == 604800 {
        let shifted = t - WEEK_ANCHOR_SEC;
        return shifted - shifted.rem_euclid(period_sec) + WEEK_ANCHOR_SEC;
    }
    t - t.rem_euclid(period_sec)
}

/// Агрегация свечей.
pub fn aggregate_candles(rows: &[Candle], period_sec: i64) -> Vec<Candle> {
    if period_sec <= 0 || rows.is_empty() {
        return rows.to_vec();
    }
    let mut sorted = rows.to_vec();
    sorted.sort_by_key(|c| c.time);
    let mut out = Vec::new();
    let mut current: Option<Candle> = None;
    for row in sorted {
        let bucket = bucket_start(row.time, period_sec);
        match current.as_mut() {
            Some(cur) if cur.time == bucket => {
                if row.high > cur.high {
                    cur.high = row.high;
                }
                if row.low < cur.low {
                    cur.low = row.low;
                }
                cur.close = row.close;
            }
            _ => {
                if let Some(done) = current.take() {
                    out.push(done);
                }
                let mut candle = row;
                candle.time = bucket;
                current = Some(candle);
            }
        }
    }
    if let Some(done) = current {
        out.push(done);
    }
    out
}

/// Распаковка gzip-кадра WS.
pub fn decode_ws_frame(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() >= 2 && data[0] == 0x1f && data[1] == 0x8b {
        let mut decoder = GzDecoder::new(data);
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .map_err(|e| format!("BybitFX gzip: {e}"))?;
        return Ok(out);
    }
    Ok(data.to_vec())
}

#[derive(Debug, Default)]
pub struct ParsedWs {
    pub is_control: bool,
    pub tickers: Vec<WsTickerRow>,
    pub candles: Vec<LiveCandle>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct WsTickerRow {
    #[serde(default)]
    pub s: String,
    #[serde(default)]
    pub a: String,
    #[serde(default)]
    pub b: String,
    #[serde(default)]
    pub h: String,
    #[serde(default)]
    pub l: String,
    #[serde(default)]
    pub p: String,
    #[serde(default)]
    pub t: i64,
}

/// Разбор WS JSON.
pub fn parse_ws_message(data: &[u8]) -> ParsedWs {
    let value: Value = match serde_json::from_slice(data) {
        Ok(v) => v,
        Err(_) => {
            return ParsedWs {
                is_control: true,
                ..ParsedWs::default()
            }
        }
    };
    let topic = value.get("topic").and_then(|v| v.as_str()).unwrap_or("");
    if topic.is_empty() {
        return ParsedWs {
            is_control: true,
            ..ParsedWs::default()
        };
    }
    if topic == TICKERS_ALL_TOPIC {
        let mut rows = Vec::new();
        if let Some(arr) = value.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                if let Ok(row) = serde_json::from_value::<WsTickerRow>(item.clone()) {
                    rows.push(row);
                }
            }
        } else if let Some(obj) = value.get("data") {
            if let Ok(row) = serde_json::from_value::<WsTickerRow>(obj.clone()) {
                rows.push(row);
            }
        }
        return ParsedWs {
            is_control: false,
            tickers: rows,
            candles: Vec::new(),
        };
    }
    if let Some(rest) = topic.strip_prefix("mt5.kline.") {
        let (interval, symbol) = rest.split_once('.').unwrap_or((rest, ""));
        let mut candles = Vec::new();
        if let Some(arr) = value.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                let start = item.get("start").and_then(|v| v.as_i64()).unwrap_or(0);
                if start <= 0 {
                    continue;
                }
                let period = item
                    .get("period")
                    .and_then(|v| v.as_str())
                    .unwrap_or(interval);
                let tf = match period {
                    "1" => "1m",
                    "5" => "5m",
                    "15" => "15m",
                    "30" => "30m",
                    "60" => "1h",
                    other => other,
                };
                candles.push(LiveCandle {
                    symbol: symbol.to_string(),
                    tf: tf.to_string(),
                    time: start,
                    open: parse_json_f64(item.get("open")),
                    high: parse_json_f64(item.get("high")),
                    low: parse_json_f64(item.get("low")),
                    close: parse_json_f64(item.get("close")),
                    volume: 0.0,
                    confirm: item
                        .get("confirm")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                });
            }
        }
        return ParsedWs {
            is_control: false,
            tickers: Vec::new(),
            candles,
        };
    }
    ParsedWs {
        is_control: true,
        ..ParsedWs::default()
    }
}

/// Разбор каталога symbol/list.
pub fn parse_symbol_list(value: &Value) -> Result<Vec<Instrument>, String> {
    let ret = value.get("retCode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if ret != 0 {
        let msg = value.get("retMsg").and_then(|v| v.as_str()).unwrap_or("");
        return Err(format!("symbol/list retCode={ret} {msg}"));
    }
    let list = value
        .pointer("/result/list")
        .and_then(|v| v.as_object())
        .ok_or_else(|| "symbol/list: нет result.list".to_string())?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (group, bucket) in list {
        let rows = bucket
            .get("value")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for row in rows {
            let symbol = row
                .get("symbol")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if symbol.is_empty() || !seen.insert(symbol.clone()) {
                continue;
            }
            let group_name = row
                .get("symbolGroup")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(group)
                .to_string();
            let enable = row.get("enable").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            out.push(Instrument {
                underlying: underlying_of(&symbol),
                name: row
                    .get("symbolDesc")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                symbol_type: symbol_type_from_group(&group_name),
                status: if enable > 0 { "Trading" } else { "Disabled" }.into(),
                enable,
                group: group_name,
                contract_size: parse_json_f64(row.get("contractSize")),
                min_lots: parse_json_f64(row.get("minLots")),
                max_lots: parse_json_f64(row.get("maxLots")),
                step_lots: parse_json_f64(row.get("stepLots")),
                leverage: parse_json_f64(row.get("leverage")),
                tick_size: parse_json_f64(row.get("tickSize")),
                digits: row.get("digits").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                currency: row
                    .get("currency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                price_currency: row
                    .get("priceCurrency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                profit_currency: row
                    .get("profitCurrency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                bid: parse_json_f64(row.get("bid")),
                ask: parse_json_f64(row.get("ask")),
                prev_close: parse_json_f64(row.get("closePrice")),
                high: parse_json_f64(row.get("highPrice")),
                low: parse_json_f64(row.get("lowPrice")),
                symbol,
            });
        }
    }
    if out.is_empty() {
        return Err("symbol/list: пустой каталог".into());
    }
    out.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    Ok(out)
}

/// Разбор строки kline.
pub fn parse_kline_row(row: &Value) -> Option<Candle> {
    let arr = row.as_array()?;
    if arr.len() < 5 {
        return None;
    }
    let start_ms = parse_json_i64(arr.first());
    if start_ms <= 0 {
        return None;
    }
    let close = parse_json_f64(arr.get(4));
    if close <= 0.0 {
        return None;
    }
    Some(Candle {
        time: start_ms / 1000,
        open: parse_json_f64(arr.get(1)),
        high: parse_json_f64(arr.get(2)),
        low: parse_json_f64(arr.get(3)),
        close,
        volume: 0.0,
    })
}

fn symbol_type_from_group(group: &str) -> String {
    match group {
        "Stocks" => "stock".into(),
        "Forex" => "forex".into(),
        "Indices" => "index".into(),
        "Metals" => "metal".into(),
        "Commodities" => "commodity".into(),
        other => other.to_ascii_lowercase(),
    }
}

fn merge_ticker(state: &mut TickerState, row: &WsTickerRow) {
    let bid = parse_f64_str(&row.b);
    let ask = parse_f64_str(&row.a);
    let prev = parse_f64_str(&row.p);
    let high = parse_f64_str(&row.h);
    let low = parse_f64_str(&row.l);
    if bid > 0.0 {
        state.bid = bid;
    }
    if ask > 0.0 {
        state.ask = ask;
    }
    if prev > 0.0 {
        state.prev_close = prev;
    }
    if high > 0.0 {
        state.high = high;
    }
    if low > 0.0 {
        state.low = low;
    }
    if row.t > 0 {
        state.ts_ms = row.t;
    }
}

fn quote_from_state(symbol: &str, st: &TickerState) -> Quote {
    Quote {
        symbol: symbol.to_string(),
        bid: (st.bid > 0.0).then_some(st.bid),
        ask: (st.ask > 0.0).then_some(st.ask),
        last: mid(st.bid, st.ask),
        prev_close: (st.prev_close > 0.0).then_some(st.prev_close),
        ts_ms: if st.ts_ms > 0 { st.ts_ms } else { now_ms() },
    }
}

fn quote_from_instrument(inst: &Instrument) -> Quote {
    Quote {
        symbol: inst.symbol.clone(),
        bid: (inst.bid > 0.0).then_some(inst.bid),
        ask: (inst.ask > 0.0).then_some(inst.ask),
        last: mid(inst.bid, inst.ask),
        prev_close: (inst.prev_close > 0.0).then_some(inst.prev_close),
        ts_ms: now_ms(),
    }
}

fn mid(bid: f64, ask: f64) -> Option<f64> {
    if bid > 0.0 && ask > 0.0 {
        Some((bid + ask) / 2.0)
    } else if bid > 0.0 {
        Some(bid)
    } else if ask > 0.0 {
        Some(ask)
    } else {
        None
    }
}

fn parse_json_f64(value: Option<&Value>) -> f64 {
    match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => parse_f64_str(s),
        _ => 0.0,
    }
}

fn parse_json_i64(value: Option<&Value>) -> i64 {
    match value {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(Value::String(s)) => s.parse().unwrap_or_else(|_| parse_f64_str(s) as i64),
        _ => 0,
    }
}

fn parse_f64_str(value: &str) -> f64 {
    value.trim().parse().unwrap_or(0.0)
}

fn urlencoding_lite(value: &str) -> String {
    let mut out = String::new();
    for b in value.bytes() {
        match b {
            // `+` в query string читается как пробел — кодируем.
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn now_sec() -> i64 {
    now_ms() / 1000
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    #[test]
    fn parse_catalog_and_resolve_gold() {
        let json = json!({
            "retCode": 0,
            "result": {
                "list": {
                    "Metals": { "value": [
                        {"symbol":"XAUUSD","enable":0,"bid":"1","ask":"2","symbolDesc":"off"},
                        {"symbol":"XAUUSD+","enable":2,"bid":"2300.1","ask":"2300.3","closePrice":"2290","symbolDesc":"Gold"}
                    ]},
                    "Stocks": { "value": [
                        {"symbol":"TSLA","enable":2,"symbolDesc":"Tesla"}
                    ]}
                }
            }
        });
        let list = parse_symbol_list(&json).unwrap();
        assert!(list.iter().any(|i| i.symbol == "XAUUSD+"));
        let mut by = HashMap::new();
        for item in &list {
            by.insert(item.symbol.clone(), item.clone());
        }
        assert_eq!(resolve_symbol("XAUUSD", &by, &list), "XAUUSD+");
        assert_eq!(resolve_symbol("BYBITFX:TSLA", &by, &list), "TSLA");
        assert_eq!(resolve_symbol("XAUUSDT", &by, &list), "XAUUSD+");
        assert_eq!(urlencoding_lite("XAUUSD+"), "XAUUSD%2B");
    }

    #[test]
    fn parse_kline_ms_to_sec() {
        let row = json!(["1790312400000", "379.08", "379.67", "379.08", "379.51"]);
        let candle = parse_kline_row(&row).unwrap();
        assert_eq!(candle.time, 1_790_312_400);
        assert!((candle.close - 379.51).abs() < 1e-9);
    }

    #[test]
    fn gzip_roundtrip_and_tickers_delta() {
        let payload =
            br#"{"topic":"mt5.tickers.all","type":"delta","data":[{"s":"XAUUSD+","b":"4195.00"}]}"#;
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(payload).unwrap();
        let gz = encoder.finish().unwrap();
        let decoded = decode_ws_frame(&gz).unwrap();
        let parsed = parse_ws_message(&decoded);
        assert_eq!(parsed.tickers.len(), 1);
        assert_eq!(parsed.tickers[0].s, "XAUUSD+");
        let mut state = TickerState {
            bid: 4190.0,
            ask: 4196.0,
            prev_close: 4100.0,
            high: 0.0,
            low: 0.0,
            ts_ms: 0,
        };
        merge_ticker(&mut state, &parsed.tickers[0]);
        assert!((state.bid - 4195.0).abs() < 1e-9);
        assert!((state.ask - 4196.0).abs() < 1e-9);
    }

    #[test]
    fn tf_plan_and_week_bucket() {
        let plan = plan_from_tf("900").unwrap();
        assert_eq!(plan.tf_key, "15m");
        assert!(!plan.aggregate);
        let day = plan_from_tf("D").unwrap();
        assert!(day.aggregate);
        assert_eq!(day.interval, "60");
        assert!(plan_from_tf("1M").is_none());
        // 2026-12-21 10:00 UTC — понедельник недели
        let monday = 1_766_275_200; // не опираемся на календарь: проверяем выравнивание
        let start = bucket_start(monday + 3600, 604800);
        assert_eq!(bucket_start(start, 604800), start);
        assert_eq!((start - WEEK_ANCHOR_SEC).rem_euclid(604800), 0);
    }

    #[test]
    fn aggregate_two_hours() {
        let rows = vec![
            Candle {
                time: 0,
                open: 1.0,
                high: 2.0,
                low: 0.5,
                close: 1.5,
                volume: 0.0,
            },
            Candle {
                time: 3600,
                open: 1.5,
                high: 3.0,
                low: 1.4,
                close: 2.5,
                volume: 0.0,
            },
        ];
        let out = aggregate_candles(&rows, 7200);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].open, 1.0);
        assert_eq!(out[0].high, 3.0);
        assert_eq!(out[0].close, 2.5);
    }
}
