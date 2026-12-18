//! Локальный hub ленты «Сделки»: день alltrades + WS + агрегация 200 мс.
//! Фронт (Tauri) подключается к `/alor-trades/ws`.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU16, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::{connect_async, tungstenite::client::IntoClientRequest};
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

const ALOR_MD_BASE: &str = "https://api.alor.ru";
const ALOR_OAUTH: &str = "https://oauth.alor.ru";
const ALOR_WS_URL: &str = "wss://api.alor.ru/ws";
const AGGREGATE_MS: i64 = 200;
const DAY_CHUNK_MS: i64 = 30 * 60 * 1000;
const PAGE_TAKE: usize = 1000;
const MAX_PAGES: usize = 250;
const MSK_OFFSET_MS: i64 = 3 * 3600 * 1000;

static API_PORT: AtomicU16 = AtomicU16::new(0);
static GUID_SEQ: AtomicU64 = AtomicU64::new(1);

/// Base URL `http://127.0.0.1:port/alor-trades`.
pub fn alor_trades_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/alor-trades"))
    }
}

#[derive(Clone)]
struct Hub {
    inner: Arc<HubInner>,
}

struct HubInner {
    auth: Mutex<AuthState>,
    /** Тикер → комната */
    rooms: Mutex<HashMap<String, Arc<TapeRoom>>>,
    http: reqwest::Client,
    /** Команды к Alor WS writer */
    alor_cmd_tx: Mutex<Option<mpsc::UnboundedSender<AlorCmd>>>,
}

#[derive(Default)]
struct AuthState {
    refresh: Option<String>,
    access: Option<String>,
    access_exp: Option<Instant>,
}

struct TapeRoom {
    symbol: String,
    state: Mutex<RoomState>,
    bus: broadcast::Sender<RoomEvent>,
}

struct RoomState {
    rows: Vec<AggregatedTradeRow>,
    seen_ids: HashSet<String>,
    seed_ready: bool,
    ws_buffer: Vec<RawPrint>,
    pending: Vec<RawPrint>,
    loading: bool,
    live: bool,
    error: Option<String>,
    listeners: usize,
    abort: Option<oneshot::Sender<()>>,
    alor_guid: Option<String>,
    flush_started: bool,
}

#[derive(Clone)]
enum RoomEvent {
    Status {
        loading: bool,
        live: bool,
        error: Option<String>,
    },
    Snapshot(Vec<AggregatedTradeRow>),
    Upsert(Vec<AggregatedTradeRow>),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AggregatedTradeRow {
    key: String,
    bucket_ms: i64,
    first_time_ms: i64,
    last_time_ms: i64,
    side: String,
    qty: f64,
    min_price: f64,
    max_price: f64,
    count: u32,
}

#[derive(Clone)]
struct RawPrint {
    time_ms: i64,
    price: f64,
    qty: f64,
    side: String,
    id: Option<String>,
}

enum AlorCmd {
    Subscribe { guid: String, symbol: String },
    Unsubscribe { guid: String },
    SetToken { access: String },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum ClientIn {
    #[serde(rename = "ping")]
    Ping,
    #[serde(rename = "setAuth")]
    SetAuth {
        #[serde(rename = "refreshToken")]
        refresh_token: String,
        #[serde(rename = "accessToken")]
        access_token: Option<String>,
    },
    #[serde(rename = "clearAuth")]
    ClearAuth,
    #[serde(rename = "subscribeTape")]
    SubscribeTape {
        #[serde(rename = "subId")]
        sub_id: String,
        symbol: String,
    },
    #[serde(rename = "unsubscribeTape")]
    UnsubscribeTape {
        #[serde(rename = "subId")]
        sub_id: String,
    },
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn new_guid() -> String {
    let n = GUID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("li-trades-{:x}-{:x}", now_ms() as u64, n)
}

fn moscow_day_start_ms(now: i64) -> i64 {
    let msk_now = now + MSK_OFFSET_MS;
    let day = msk_now.div_euclid(86_400_000);
    day * 86_400_000 - MSK_OFFSET_MS
}

fn split_day_chunks(day_start: i64, now: i64) -> Vec<(i64, i64)> {
    let start = day_start.min(now);
    let end = day_start.max(now);
    let mut chunks = Vec::new();
    let mut to = end;
    while to > start {
        let from = (to - DAY_CHUNK_MS).max(start);
        chunks.push((from, to));
        if from <= start {
            break;
        }
        to = from;
    }
    chunks
}

fn trade_key(time_ms: i64, side: &str) -> (String, i64) {
    let bucket = time_ms.div_euclid(AGGREGATE_MS) * AGGREGATE_MS;
    (format!("{bucket}|{side}"), bucket)
}

fn merge_prints(
    rows: &mut Vec<AggregatedTradeRow>,
    incoming: &[RawPrint],
) -> Vec<AggregatedTradeRow> {
    let mut map: HashMap<String, AggregatedTradeRow> =
        rows.iter().cloned().map(|r| (r.key.clone(), r)).collect();
    let mut changed_keys = HashSet::new();
    for trade in incoming {
        if !(trade.time_ms > 0 && trade.price > 0.0 && trade.qty > 0.0) {
            continue;
        }
        if trade.side != "buy" && trade.side != "sell" {
            continue;
        }
        let (key, bucket_ms) = trade_key(trade.time_ms, &trade.side);
        match map.get_mut(&key) {
            Some(existing) => {
                existing.qty += trade.qty;
                existing.count += 1;
                existing.first_time_ms = existing.first_time_ms.min(trade.time_ms);
                existing.last_time_ms = existing.last_time_ms.max(trade.time_ms);
                existing.min_price = existing.min_price.min(trade.price);
                existing.max_price = existing.max_price.max(trade.price);
                changed_keys.insert(key);
            }
            None => {
                map.insert(
                    key.clone(),
                    AggregatedTradeRow {
                        key: key.clone(),
                        bucket_ms,
                        first_time_ms: trade.time_ms,
                        last_time_ms: trade.time_ms,
                        side: trade.side.clone(),
                        qty: trade.qty,
                        min_price: trade.price,
                        max_price: trade.price,
                        count: 1,
                    },
                );
                changed_keys.insert(key);
            }
        }
    }
    let mut sorted: Vec<_> = map.into_values().collect();
    sorted.sort_by(|a, b| {
        b.last_time_ms
            .cmp(&a.last_time_ms)
            .then_with(|| b.bucket_ms.cmp(&a.bucket_ms))
            .then_with(|| a.side.cmp(&b.side))
    });
    let changed: Vec<_> = sorted
        .iter()
        .filter(|r| changed_keys.contains(&r.key))
        .cloned()
        .collect();
    *rows = sorted;
    changed
}

fn quote_large_ids(text: &str) -> String {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r#""id"\s*:\s*(\d{16,})"#).expect("id regex"));
    re.replace_all(text, r#""id":"$1""#).into_owned()
}

fn parse_trade_value(v: &Value, force_existing: bool) -> Option<(RawPrint, bool)> {
    let obj = if let Some(data) = v.get("data") {
        data.as_object()?
    } else {
        v.as_object()?
    };
    let price = obj
        .get("price")
        .or_else(|| obj.get("px"))
        .and_then(|x| x.as_f64())
        .filter(|p| *p > 0.0)?;
    let qty = obj
        .get("qty")
        .or_else(|| obj.get("q"))
        .and_then(|x| x.as_f64())
        .filter(|q| *q > 0.0)?;
    let side_raw = obj
        .get("side")
        .or_else(|| obj.get("s"))
        .and_then(|x| x.as_str())
        .unwrap_or("buy");
    let side = if side_raw.eq_ignore_ascii_case("sell") {
        "sell"
    } else {
        "buy"
    };
    let mut time_ms = obj
        .get("timestamp")
        .or_else(|| obj.get("t"))
        .and_then(|x| x.as_i64())
        .unwrap_or(0);
    if time_ms > 0 && time_ms < 1_000_000_000_000 {
        time_ms *= 1000;
    }
    if time_ms <= 0 {
        if let Some(t) = obj.get("time").and_then(|x| x.as_str()) {
            if let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(t) {
                time_ms = parsed.timestamp_millis();
            }
        }
    }
    if time_ms <= 0 {
        time_ms = now_ms();
    }
    let existing = force_existing
        || obj
            .get("existing")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        || obj.get("h").and_then(|x| x.as_bool()).unwrap_or(false);
    let id = obj.get("id").and_then(|x| match x {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    });
    Some((
        RawPrint {
            time_ms,
            price,
            qty,
            side: side.to_string(),
            id,
        },
        existing,
    ))
}

impl Hub {
    fn new(http: reqwest::Client) -> Self {
        Self {
            inner: Arc::new(HubInner {
                auth: Mutex::new(AuthState::default()),
                rooms: Mutex::new(HashMap::new()),
                http,
                alor_cmd_tx: Mutex::new(None),
            }),
        }
    }

    fn set_auth(&self, refresh: String, access: Option<String>) {
        let mut auth = self.inner.auth.lock();
        auth.refresh = Some(refresh);
        if let Some(a) = access.filter(|s| !s.trim().is_empty()) {
            auth.access = Some(a);
            auth.access_exp = None;
        }
    }

    fn clear_auth(&self) {
        *self.inner.auth.lock() = AuthState::default();
    }

    async fn ensure_access(&self, force: bool) -> Result<String, String> {
        {
            let auth = self.inner.auth.lock();
            if !force {
                if let (Some(access), Some(exp)) = (&auth.access, auth.access_exp) {
                    if Instant::now() + Duration::from_secs(60) < exp {
                        return Ok(access.clone());
                    }
                } else if let Some(access) = &auth.access {
                    if !force {
                        return Ok(access.clone());
                    }
                }
            }
        }
        let refresh = self
            .inner
            .auth
            .lock()
            .refresh
            .clone()
            .ok_or_else(|| "Нет Alor refresh token".to_string())?;
        let url = format!(
            "{ALOR_OAUTH}/refresh?token={}",
            urlencoding_encode(&refresh)
        );
        let resp = self
            .inner
            .http
            .post(&url)
            .send()
            .await
            .map_err(|e| format!("Alor OAuth: {e}"))?;
        let status = resp.status();
        let body = resp
            .text()
            .await
            .map_err(|e| format!("Alor OAuth body: {e}"))?;
        if !status.is_success() {
            return Err(format!(
                "Alor OAuth HTTP {}: {}",
                status.as_u16(),
                &body[..body.len().min(200)]
            ));
        }
        let parsed: Value =
            serde_json::from_str(&body).map_err(|e| format!("Alor OAuth json: {e}"))?;
        let access = parsed
            .get("AccessToken")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Alor OAuth не вернул AccessToken".to_string())?
            .to_string();
        let exp = jwt_exp_instant(&access);
        {
            let mut auth = self.inner.auth.lock();
            auth.access = Some(access.clone());
            auth.access_exp = exp;
        }
        if let Some(tx) = self.inner.alor_cmd_tx.lock().as_ref() {
            let _ = tx.send(AlorCmd::SetToken {
                access: access.clone(),
            });
        }
        Ok(access)
    }

    async fn fetch_alltrades_chunk(
        &self,
        symbol: &str,
        from_sec: i64,
        to_sec: i64,
    ) -> Result<Vec<RawPrint>, String> {
        let token = self.ensure_access(false).await?;
        let mut offset = 0usize;
        let mut out = Vec::new();
        for _ in 0..MAX_PAGES {
            let url = format!(
                "{ALOR_MD_BASE}/md/v2/Securities/MOEX/{}/alltrades?format=Slim&take={PAGE_TAKE}&offset={offset}&descending=true&includeVirtualTrades=false&from={from_sec}&to={to_sec}",
                urlencoding_encode(symbol)
            );
            let resp = self
                .inner
                .http
                .get(&url)
                .header("Authorization", format!("Bearer {token}"))
                .header("Accept", "application/json")
                .send()
                .await
                .map_err(|e| format!("alltrades: {e}"))?;
            let status = resp.status();
            let text = resp
                .text()
                .await
                .map_err(|e| format!("alltrades body: {e}"))?;
            if !status.is_success() {
                return Err(format!("Alor alltrades HTTP {}", status.as_u16()));
            }
            let safe = quote_large_ids(&text);
            let parsed: Value =
                serde_json::from_str(&safe).map_err(|e| format!("alltrades json: {e}"))?;
            let list = parsed.as_array().cloned().unwrap_or_default();
            if list.is_empty() {
                break;
            }
            let n = list.len();
            for item in list {
                if let Some((print, _)) = parse_trade_value(&item, true) {
                    out.push(print);
                }
            }
            if n < PAGE_TAKE {
                break;
            }
            offset += n;
        }
        Ok(out)
    }

    fn get_or_create_room(&self, symbol: &str) -> Arc<TapeRoom> {
        let mut rooms = self.inner.rooms.lock();
        if let Some(room) = rooms.get(symbol) {
            return room.clone();
        }
        let (bus, _) = broadcast::channel(64);
        let room = Arc::new(TapeRoom {
            symbol: symbol.to_string(),
            state: Mutex::new(RoomState {
                rows: Vec::new(),
                seen_ids: HashSet::new(),
                seed_ready: false,
                ws_buffer: Vec::new(),
                pending: Vec::new(),
                loading: false,
                live: false,
                error: None,
                listeners: 0,
                abort: None,
                alor_guid: None,
                flush_started: false,
            }),
            bus,
        });
        rooms.insert(symbol.to_string(), room.clone());
        room
    }

    fn emit_status(room: &TapeRoom) {
        let st = room.state.lock();
        let _ = room.bus.send(RoomEvent::Status {
            loading: st.loading,
            live: st.live,
            error: st.error.clone(),
        });
    }

    fn ingest_rest(room: &TapeRoom, mut prints: Vec<RawPrint>) {
        let mut st = room.state.lock();
        let mut accepted = Vec::new();
        for p in prints.drain(..) {
            if let Some(id) = &p.id {
                if !st.seen_ids.insert(id.clone()) {
                    continue;
                }
            }
            accepted.push(p);
        }
        // REST descending → хронологический порядок
        accepted.reverse();
        merge_prints(&mut st.rows, &accepted);
        let snap = st.rows.clone();
        drop(st);
        let _ = room.bus.send(RoomEvent::Snapshot(snap));
    }

    fn enqueue_live(room: &TapeRoom, mut print: RawPrint, existing: bool) {
        if !existing {
            print.time_ms = now_ms();
        }
        let mut st = room.state.lock();
        if let Some(id) = &print.id {
            if !st.seen_ids.insert(id.clone()) {
                return;
            }
        }
        if !st.seed_ready {
            st.ws_buffer.push(print);
            return;
        }
        st.pending.push(print);
    }

    fn flush_pending(room: &TapeRoom) {
        let mut st = room.state.lock();
        if st.pending.is_empty() {
            return;
        }
        let batch = std::mem::take(&mut st.pending);
        let changed = merge_prints(&mut st.rows, &batch);
        drop(st);
        if !changed.is_empty() {
            let _ = room.bus.send(RoomEvent::Upsert(changed));
        }
    }

    fn flush_ws_buffer(room: &TapeRoom) {
        let mut st = room.state.lock();
        if st.ws_buffer.is_empty() {
            return;
        }
        let buffered = std::mem::take(&mut st.ws_buffer);
        merge_prints(&mut st.rows, &buffered);
        let snap = st.rows.clone();
        drop(st);
        let _ = room.bus.send(RoomEvent::Snapshot(snap));
    }

    fn start_room_tasks(self: &Hub, room: Arc<TapeRoom>) {
        {
            let mut st = room.state.lock();
            if st.abort.is_some() {
                return;
            }
            let (tx, _rx) = oneshot::channel::<()>();
            st.abort = Some(tx);
            st.loading = true;
            st.error = None;
            st.live = false;
            if !st.flush_started {
                st.flush_started = true;
                let room_flush = room.clone();
                tokio::spawn(async move {
                    let mut tick =
                        tokio::time::interval(Duration::from_millis(AGGREGATE_MS as u64));
                    loop {
                        tick.tick().await;
                        let listeners = room_flush.state.lock().listeners;
                        if listeners == 0 && room_flush.state.lock().abort.is_none() {
                            break;
                        }
                        Hub::flush_pending(&room_flush);
                    }
                });
            }
        }
        Hub::emit_status(&room);

        let hub = self.clone();
        let room_hist = room.clone();
        tokio::spawn(async move {
            let symbol = room_hist.symbol.clone();
            let result = hub.load_day(&room_hist).await;
            let aborted = room_hist.state.lock().abort.is_none();
            if aborted {
                return;
            }
            let mut st = room_hist.state.lock();
            st.loading = false;
            if let Err(err) = result {
                st.error = Some(err);
            }
            if !st.seed_ready {
                st.seed_ready = true;
                drop(st);
                Hub::flush_ws_buffer(&room_hist);
            } else {
                drop(st);
            }
            Hub::emit_status(&room_hist);
            let _ = symbol;
        });

        let hub_ws = self.clone();
        let room_ws = room.clone();
        tokio::spawn(async move {
            if let Err(err) = hub_ws.subscribe_alor_ws(&room_ws).await {
                let mut st = room_ws.state.lock();
                st.live = false;
                st.error = Some(err);
                drop(st);
                Hub::emit_status(&room_ws);
            }
        });
    }

    async fn load_day(&self, room: &TapeRoom) -> Result<(), String> {
        let now = now_ms();
        let day_start = moscow_day_start_ms(now);
        let chunks = split_day_chunks(day_start, now);
        for (from_ms, to_ms) in chunks {
            if room.state.lock().abort.is_none() {
                return Ok(());
            }
            let raw = self
                .fetch_alltrades_chunk(
                    &room.symbol,
                    from_ms.div_euclid(1000),
                    (to_ms + 999).div_euclid(1000),
                )
                .await?;
            if room.state.lock().abort.is_none() {
                return Ok(());
            }
            Hub::ingest_rest(room, raw);
            let mut st = room.state.lock();
            if !st.seed_ready {
                st.seed_ready = true;
                drop(st);
                Hub::flush_ws_buffer(room);
            }
        }
        Ok(())
    }

    async fn subscribe_alor_ws(&self, room: &TapeRoom) -> Result<(), String> {
        let _ = self.ensure_access(false).await?;
        self.ensure_alor_ws_loop();
        let guid = new_guid();
        {
            let mut st = room.state.lock();
            st.alor_guid = Some(guid.clone());
            st.live = true;
        }
        Hub::emit_status(room);
        let tx = self
            .inner
            .alor_cmd_tx
            .lock()
            .clone()
            .ok_or_else(|| "Alor WS не готов".to_string())?;
        tx.send(AlorCmd::Subscribe {
            guid,
            symbol: room.symbol.clone(),
        })
        .map_err(|_| "Alor WS cmd closed".to_string())?;
        Ok(())
    }

    fn ensure_alor_ws_loop(&self) {
        {
            let tx = self.inner.alor_cmd_tx.lock();
            if tx.is_some() {
                return;
            }
        }
        let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<AlorCmd>();
        *self.inner.alor_cmd_tx.lock() = Some(cmd_tx);
        let hub = self.clone();
        tokio::spawn(async move {
            loop {
                if let Err(err) = hub.run_alor_ws_session(&mut cmd_rx).await {
                    warn!("Alor trades WS: {err}");
                }
                {
                    let auth = hub.inner.auth.lock();
                    if auth.refresh.is_none() {
                        *hub.inner.alor_cmd_tx.lock() = None;
                        break;
                    }
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
                // пересоздаём канал если writer умер — слушатели переподпишутся через rooms
                let (new_tx, new_rx) = mpsc::unbounded_channel();
                *hub.inner.alor_cmd_tx.lock() = Some(new_tx);
                cmd_rx = new_rx;
                // resubscribe active rooms
                let rooms: Vec<Arc<TapeRoom>> = hub.inner.rooms.lock().values().cloned().collect();
                for room in rooms {
                    let listeners = room.state.lock().listeners;
                    if listeners == 0 {
                        continue;
                    }
                    let guid = new_guid();
                    room.state.lock().alor_guid = Some(guid.clone());
                    if let Some(tx) = hub.inner.alor_cmd_tx.lock().as_ref() {
                        let _ = tx.send(AlorCmd::Subscribe {
                            guid,
                            symbol: room.symbol.clone(),
                        });
                    }
                }
            }
        });
    }

    async fn run_alor_ws_session(
        &self,
        cmd_rx: &mut mpsc::UnboundedReceiver<AlorCmd>,
    ) -> Result<(), String> {
        let token = self.ensure_access(false).await?;
        let mut req = ALOR_WS_URL
            .into_client_request()
            .map_err(|e| format!("ws request: {e}"))?;
        req.headers_mut().insert(
            axum::http::header::AUTHORIZATION,
            format!("Bearer {token}")
                .parse()
                .map_err(|e| format!("auth header: {e}"))?,
        );
        let (ws, _) = connect_async(req)
            .await
            .map_err(|e| format!("Alor WS connect: {e}"))?;
        let (mut sink, mut stream) = ws.split();
        let mut access = token;
        let mut guid_to_symbol: HashMap<String, String> = HashMap::new();

        loop {
            tokio::select! {
                cmd = cmd_rx.recv() => {
                    match cmd {
                        None => break,
                        Some(AlorCmd::SetToken { access: next }) => {
                            access = next;
                        }
                        Some(AlorCmd::Subscribe { guid, symbol }) => {
                            guid_to_symbol.insert(guid.clone(), symbol.clone());
                            let body = json!({
                                "opcode": "AllTradesGetAndSubscribe",
                                "exchange": "MOEX",
                                "code": symbol,
                                "includeVirtualTrades": false,
                                "format": "Slim",
                                "frequency": 25,
                                "guid": guid,
                                "token": access,
                            });
                            sink.send(tokio_tungstenite::tungstenite::Message::Text(body.to_string().into()))
                                .await
                                .map_err(|e| format!("ws send: {e}"))?;
                        }
                        Some(AlorCmd::Unsubscribe { guid }) => {
                            guid_to_symbol.remove(&guid);
                            let body = json!({
                                "opcode": "unsubscribe",
                                "guid": guid,
                                "token": access,
                            });
                            let _ = sink.send(tokio_tungstenite::tungstenite::Message::Text(body.to_string().into())).await;
                        }
                    }
                }
                msg = stream.next() => {
                    match msg {
                        None => return Err("Alor WS closed".into()),
                        Some(Err(e)) => return Err(format!("Alor WS read: {e}")),
                        Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) => {
                            self.dispatch_alor_frame(&text, &guid_to_symbol);
                        }
                        Some(Ok(tokio_tungstenite::tungstenite::Message::Ping(p))) => {
                            let _ = sink.send(tokio_tungstenite::tungstenite::Message::Pong(p)).await;
                        }
                        Some(Ok(tokio_tungstenite::tungstenite::Message::Close(_))) => {
                            return Err("Alor WS close frame".into());
                        }
                        _ => {}
                    }
                }
            }
        }
        Ok(())
    }

    fn dispatch_alor_frame(&self, text: &str, guid_to_symbol: &HashMap<String, String>) {
        let safe = quote_large_ids(text);
        let Ok(v) = serde_json::from_str::<Value>(&safe) else {
            return;
        };
        let guid = v
            .get("guid")
            .or_else(|| v.get("requestGuid"))
            .and_then(|x| x.as_str())
            .unwrap_or("");
        if guid.is_empty() {
            return;
        }
        if v.get("httpCode").and_then(|x| x.as_i64()).unwrap_or(0) != 0 {
            return;
        }
        let Some(symbol) = guid_to_symbol.get(guid).cloned() else {
            return;
        };
        let Some(data) = v.get("data") else {
            return;
        };
        let Some((print, existing)) = parse_trade_value(data, false) else {
            return;
        };
        let rooms = self.inner.rooms.lock();
        let Some(room) = rooms.get(&symbol).cloned() else {
            return;
        };
        drop(rooms);
        Hub::enqueue_live(&room, print, existing);
    }

    fn release_room(&self, symbol: &str) {
        let mut rooms = self.inner.rooms.lock();
        let Some(room) = rooms.get(symbol).cloned() else {
            return;
        };
        let mut st = room.state.lock();
        if st.listeners > 0 {
            return;
        }
        if let Some(tx) = st.abort.take() {
            let _ = tx.send(());
        }
        let guid = st.alor_guid.take();
        st.live = false;
        drop(st);
        rooms.remove(symbol);
        drop(rooms);
        if let Some(guid) = guid {
            if let Some(tx) = self.inner.alor_cmd_tx.lock().as_ref() {
                let _ = tx.send(AlorCmd::Unsubscribe { guid });
            }
        }
    }
}

fn jwt_exp_instant(token: &str) -> Option<Instant> {
    let parts: Vec<_> = token.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let payload = parts[1];
    let padded = match payload.len() % 4 {
        2 => format!("{payload}=="),
        3 => format!("{payload}="),
        _ => payload.to_string(),
    };
    let decoded = base64url_decode(&padded)?;
    let v: Value = serde_json::from_slice(&decoded).ok()?;
    let exp = v.get("exp")?.as_i64()?;
    let now = now_ms() / 1000;
    if exp <= now {
        return Some(Instant::now());
    }
    Some(Instant::now() + Duration::from_secs((exp - now) as u64))
}

fn base64url_decode(s: &str) -> Option<Vec<u8>> {
    let mut b64 = s.replace('-', "+").replace('_', "/");
    while b64.len() % 4 != 0 {
        b64.push('=');
    }
    // minimal decoder without crate: use a tiny impl via std is hard —
    // use serde_json trick? Prefer manual alphabet.
    decode_standard_base64(&b64)
}

fn decode_standard_base64(input: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u8> {
        match c {
            b'A'..=b'Z' => Some(c - b'A'),
            b'a'..=b'z' => Some(c - b'a' + 26),
            b'0'..=b'9' => Some(c - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut i = 0;
    while i + 3 < bytes.len() {
        if bytes[i] == b'=' {
            break;
        }
        let a = val(bytes[i])?;
        let b = val(bytes[i + 1])?;
        let c = if bytes[i + 2] == b'=' {
            0
        } else {
            val(bytes[i + 2])?
        };
        let d = if bytes[i + 3] == b'=' {
            0
        } else {
            val(bytes[i + 3])?
        };
        out.push((a << 2) | (b >> 4));
        if bytes[i + 2] != b'=' {
            out.push((b << 4) | (c >> 2));
        }
        if bytes[i + 3] != b'=' {
            out.push((c << 6) | d);
        }
        i += 4;
    }
    Some(out)
}

fn urlencoding_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

async fn health(State(hub): State<Hub>) -> impl IntoResponse {
    let ready = hub.inner.auth.lock().refresh.is_some();
    Json(json!({ "ready": true, "auth": ready }))
}

async fn ws_handler(ws: WebSocketUpgrade, State(hub): State<Hub>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| client_ws(socket, hub))
}

async fn client_ws(socket: WebSocket, hub: Hub) {
    let (mut sink, mut stream) = socket.split();
    let _ = sink
        .send(Message::Text(json!({ "type": "ready" }).to_string().into()))
        .await;

    // subId → symbol
    let mut subs: HashMap<String, String> = HashMap::new();
    // symbol → broadcast receiver task cancel via drop of oneshot? use join handles
    let mut room_tasks: HashMap<String, oneshot::Sender<()>> = HashMap::new();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();

    loop {
        tokio::select! {
            out = out_rx.recv() => {
                match out {
                    Some(text) => {
                        if sink.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    None => break,
                }
            }
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let parsed: Result<ClientIn, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(ClientIn::Ping) => {
                                let _ = out_tx.send(json!({ "type": "ready" }).to_string());
                            }
                            Ok(ClientIn::SetAuth { refresh_token, access_token }) => {
                                hub.set_auth(refresh_token, access_token);
                                match hub.ensure_access(false).await {
                                    Ok(access) => {
                                        let _ = out_tx.send(json!({
                                            "type": "authUpdated",
                                            "accessToken": access
                                        }).to_string());
                                    }
                                    Err(err) => {
                                        let _ = out_tx.send(json!({
                                            "type": "authError",
                                            "message": err
                                        }).to_string());
                                    }
                                }
                            }
                            Ok(ClientIn::ClearAuth) => {
                                hub.clear_auth();
                            }
                            Ok(ClientIn::SubscribeTape { sub_id, symbol }) => {
                                let symbol = symbol.trim().to_string();
                                if symbol.is_empty() {
                                    let _ = out_tx.send(json!({
                                        "type": "error",
                                        "subId": sub_id,
                                        "message": "Пустой тикер"
                                    }).to_string());
                                    continue;
                                }
                                if hub.inner.auth.lock().refresh.is_none() {
                                    let _ = out_tx.send(json!({
                                        "type": "tapeStatus",
                                        "subId": sub_id,
                                        "loading": false,
                                        "live": false,
                                        "error": "Нужен Alor refresh token в Настройках"
                                    }).to_string());
                                    continue;
                                }
                                if let Some(prev) = subs.insert(sub_id.clone(), symbol.clone()) {
                                    if prev != symbol {
                                        detach_sub(&hub, &prev, &mut room_tasks, &subs);
                                    }
                                }
                                let room = hub.get_or_create_room(&symbol);
                                {
                                    let mut st = room.state.lock();
                                    st.listeners += 1;
                                    let _ = out_tx.send(json!({
                                        "type": "tapeStatus",
                                        "subId": sub_id,
                                        "loading": st.loading,
                                        "live": st.live,
                                        "error": st.error,
                                    }).to_string());
                                    if st.seed_ready || !st.rows.is_empty() {
                                        let _ = out_tx.send(json!({
                                            "type": "tapeSnapshot",
                                            "subId": sub_id,
                                            "rows": st.rows,
                                        }).to_string());
                                    }
                                }
                                if !room_tasks.contains_key(&symbol) {
                                    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
                                    room_tasks.insert(symbol.clone(), cancel_tx);
                                    let mut rx = room.bus.subscribe();
                                    let out = out_tx.clone();
                                    let sub_map = Arc::new(Mutex::new(subs.clone()));
                                    // keep sub_map updated — simpler: filter by current symbol match via closure capturing sub_id list refreshed
                                    let hub_ref = hub.clone();
                                    let sym = symbol.clone();
                                    tokio::spawn(async move {
                                        loop {
                                            tokio::select! {
                                                _ = &mut cancel_rx => break,
                                                ev = rx.recv() => {
                                                    match ev {
                                                        Ok(RoomEvent::Status { loading, live, error }) => {
                                                            // fanout to all subs of this symbol — client filters by reading its own map
                                                            // We send with symbol tag; bridge maps via subId on FE.
                                                            // Here we need subIds — re-read from a shared map is hard.
                                                            // Send generic event with symbol; FE bridge remaps.
                                                            let _ = out.send(json!({
                                                                "type": "tapeStatusBySymbol",
                                                                "symbol": sym,
                                                                "loading": loading,
                                                                "live": live,
                                                                "error": error,
                                                            }).to_string());
                                                            let _ = hub_ref;
                                                            let _ = sub_map;
                                                        }
                                                        Ok(RoomEvent::Snapshot(rows)) => {
                                                            let _ = out.send(json!({
                                                                "type": "tapeSnapshotBySymbol",
                                                                "symbol": sym,
                                                                "rows": rows,
                                                            }).to_string());
                                                        }
                                                        Ok(RoomEvent::Upsert(rows)) => {
                                                            let _ = out.send(json!({
                                                                "type": "tapeUpsertBySymbol",
                                                                "symbol": sym,
                                                                "rows": rows,
                                                            }).to_string());
                                                        }
                                                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                                                        Err(_) => break,
                                                    }
                                                }
                                            }
                                        }
                                    });
                                }
                                hub.start_room_tasks(room);
                            }
                            Ok(ClientIn::UnsubscribeTape { sub_id }) => {
                                if let Some(symbol) = subs.remove(&sub_id) {
                                    {
                                        if let Some(room) = hub.inner.rooms.lock().get(&symbol).cloned() {
                                            let mut st = room.state.lock();
                                            st.listeners = st.listeners.saturating_sub(1);
                                        }
                                    }
                                    let still = subs.values().any(|s| s == &symbol);
                                    if !still {
                                        if let Some(tx) = room_tasks.remove(&symbol) {
                                            let _ = tx.send(());
                                        }
                                        hub.release_room(&symbol);
                                    }
                                }
                            }
                            Err(e) => {
                                let _ = out_tx.send(json!({
                                    "type": "error",
                                    "message": e.to_string()
                                }).to_string());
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
        }
    }

    // cleanup
    let symbols: HashSet<String> = subs.values().cloned().collect();
    for symbol in symbols {
        if let Some(room) = hub.inner.rooms.lock().get(&symbol).cloned() {
            let count = subs.values().filter(|s| **s == symbol).count();
            let mut st = room.state.lock();
            st.listeners = st.listeners.saturating_sub(count);
        }
        if let Some(tx) = room_tasks.remove(&symbol) {
            let _ = tx.send(());
        }
        hub.release_room(&symbol);
    }
}

fn detach_sub(
    hub: &Hub,
    symbol: &str,
    room_tasks: &mut HashMap<String, oneshot::Sender<()>>,
    subs: &HashMap<String, String>,
) {
    if let Some(room) = hub.inner.rooms.lock().get(symbol).cloned() {
        let mut st = room.state.lock();
        st.listeners = st.listeners.saturating_sub(1);
    }
    let still = subs.values().any(|s| s == symbol);
    if !still {
        if let Some(tx) = room_tasks.remove(symbol) {
            let _ = tx.send(());
        }
        hub.release_room(symbol);
    }
}

/**
 * Стартует локальный HTTP/WS hub ленты сделок.
 */
pub async fn start_alor_trades_hub() -> Result<String, String> {
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP-клиент: {e}"))?;
    let hub = Hub::new(http);
    let app = Router::new()
        .route("/alor-trades/health", get(health))
        .route("/alor-trades/ws", get(ws_handler))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(hub);

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("local_addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}/alor-trades");
    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            warn!("alor-trades hub stopped: {err}");
        }
    });
    Ok(base)
}
