//! Источник реплея из erinrv.qscalp.ru (без ClickHouse).

use crate::replay::client::Client;
use crate::replay::qsh;
use crate::replay::symbols::{to_alor_name_with_day, to_qscalp_name};
use crate::replay::types::{
    DayAvailability, Event, EventKind, EventStream, EventsResult, OrderbookPayload, SymbolInfo,
    TradePayload,
};
use chrono::{DateTime, Duration, NaiveDate, TimeZone, Utc};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tokio::sync::Mutex;

const DEFAULT_ORDERBOOK_DEPTH: usize = 50;
const DAY_CACHE_LIMIT: usize = 2;

struct DayData {
    trades: Vec<Event>,
    orderbooks: Vec<Event>,
    min_time: DateTime<Utc>,
    max_time: DateTime<Utc>,
    trade_count: u64,
    orderbook_count: u64,
}

/// Store qscalp.
pub struct Store {
    client: Client,
    depth: usize,
    board: String,
    day_cache: Mutex<HashMap<String, Arc<DayData>>>,
    day_order: Mutex<Vec<String>>,
    load_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl Store {
    /// Создаёт store.
    pub fn new(client: Client) -> Self {
        Self {
            client,
            depth: DEFAULT_ORDERBOOK_DEPTH,
            board: "RFUD".into(),
            day_cache: Mutex::new(HashMap::new()),
            day_order: Mutex::new(Vec::new()),
            load_locks: Mutex::new(HashMap::new()),
        }
    }

    /// Список символов.
    /// `day` — YYYY-MM-DD: полный список Deals+Quotes за день; `None` — union всего архива (без капа).
    pub async fn list_symbols(&self, day: Option<&str>) -> Result<Vec<SymbolInfo>, String> {
        if let Some(day) = day.map(str::trim).filter(|d| !d.is_empty()) {
            NaiveDate::parse_from_str(day, "%Y-%m-%d")
                .map_err(|_| "day должен быть YYYY-MM-DD".to_string())?;
            return self.list_symbols_for_day(day).await;
        }
        let days = self.client.list_days().await?;
        if days.is_empty() {
            return Ok(Vec::new());
        }
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for day in days.iter().rev() {
            let part = match self.list_symbols_for_day(day).await {
                Ok(t) => t,
                Err(_) => continue,
            };
            for item in part {
                if !seen.insert(item.symbol.clone()) {
                    continue;
                }
                out.push(item);
            }
        }
        out.sort_by(|a, b| a.symbol.cmp(&b.symbol));
        Ok(out)
    }

    /// Полный список тикеров дня (Deals+Quotes), без капа.
    pub async fn list_symbols_for_day(&self, day: &str) -> Result<Vec<SymbolInfo>, String> {
        let tickers = self.client.tickers_with_deals_and_quotes(day).await?;
        let day_start = NaiveDate::parse_from_str(day, "%Y-%m-%d")
            .ok()
            .and_then(|d| d.and_hms_opt(0, 0, 0))
            .map(|ndt| Utc.from_utc_datetime(&ndt))
            .unwrap_or_else(Utc::now);
        let day_end = day_start + Duration::days(1) - Duration::milliseconds(1);
        let mut out = Vec::with_capacity(tickers.len());
        for qs in tickers {
            let alor = to_alor_name_with_day(&qs, day);
            out.push(SymbolInfo {
                symbol: alor,
                min_time: day_start,
                max_time: day_end,
                trade_count: 0,
                orderbook_count: 0,
            });
        }
        out.sort_by(|a, b| a.symbol.cmp(&b.symbol));
        Ok(out)
    }

    /// Глобальный календарь дней архива.
    pub async fn list_archive_days(&self) -> Result<Vec<DayAvailability>, String> {
        let days = self.client.list_days().await?;
        let mut out = Vec::with_capacity(days.len());
        for day in days {
            let Ok(start) = NaiveDate::parse_from_str(&day, "%Y-%m-%d") else {
                continue;
            };
            let Some(ndt) = start.and_hms_opt(0, 0, 0) else {
                continue;
            };
            let min_time = Utc.from_utc_datetime(&ndt);
            let max_time = min_time + Duration::days(1) - Duration::milliseconds(1);
            out.push(DayAvailability {
                day,
                min_time,
                max_time,
                trade_count: 0,
                orderbook_count: 0,
            });
        }
        Ok(out)
    }

    /// Календарь дней (без точных count).
    pub async fn list_availability(
        &self,
        symbol: &str,
        with_counts: bool,
    ) -> Result<Vec<DayAvailability>, String> {
        let symbol = symbol.trim();
        if symbol.is_empty() {
            return Err("symbol обязателен".into());
        }
        let _ = to_qscalp_name(symbol)?;
        let days = self.client.list_days().await?;
        let mut out = Vec::with_capacity(days.len());
        for day in days {
            let Ok(start) = NaiveDate::parse_from_str(&day, "%Y-%m-%d") else {
                continue;
            };
            let Some(ndt) = start.and_hms_opt(0, 0, 0) else {
                continue;
            };
            let min_time = Utc.from_utc_datetime(&ndt);
            let max_time = min_time + Duration::days(1) - Duration::milliseconds(1);
            let (trade_count, orderbook_count) = if with_counts { (1, 1) } else { (0, 0) };
            out.push(DayAvailability {
                day,
                min_time,
                max_time,
                trade_count,
                orderbook_count,
            });
        }
        Ok(out)
    }

    /// Stats за день (скачает при необходимости).
    pub async fn day_stats(&self, symbol: &str, day: &str) -> Result<DayAvailability, String> {
        let data = self.ensure_day(symbol, day).await?;
        Ok(DayAvailability {
            day: day.to_string(),
            min_time: data.min_time,
            max_time: data.max_time,
            trade_count: data.trade_count,
            orderbook_count: data.orderbook_count,
        })
    }

    /// Timeline [from, to).
    pub async fn query_events(
        &self,
        symbol: &str,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
        limit: usize,
        direction: &str,
        stream: EventStream,
        day: &str,
    ) -> Result<EventsResult, String> {
        let limit = if limit == 0 { 3000 } else { limit };
        if to <= from {
            return Ok(EventsResult {
                events: Vec::new(),
                has_more: false,
                next_cursor: None,
                initial_orderbook: None,
            });
        }
        let day_key = resolve_day_key(day, from, to);
        let data = self.ensure_day(symbol, &day_key).await?;
        let desc = direction.eq_ignore_ascii_case("desc");

        let (trades, orderbooks) = match stream {
            EventStream::Trades => (
                filter_events(&data.trades, from, to, limit + 1, desc),
                Vec::new(),
            ),
            EventStream::Orderbooks => (
                Vec::new(),
                filter_events(&data.orderbooks, from, to, limit + 1, desc),
            ),
            EventStream::All => (
                filter_events(&data.trades, from, to, limit + 1, desc),
                filter_events(&data.orderbooks, from, to, limit + 1, desc),
            ),
        };

        let mut merged = Vec::with_capacity(trades.len() + orderbooks.len());
        merged.extend(trades);
        merged.extend(orderbooks);
        merged.sort_by(|a, b| {
            match a.t.cmp(&b.t) {
                std::cmp::Ordering::Equal if a.kind != b.kind => {
                    if desc {
                        // will re-sort below for desc
                    }
                    if a.kind == EventKind::Orderbook {
                        std::cmp::Ordering::Less
                    } else {
                        std::cmp::Ordering::Greater
                    }
                }
                ord if desc => ord.reverse(),
                ord => ord,
            }
        });
        // Fix equal-time: orderbook before trade
        merged.sort_by(|a, b| {
            match a.t.cmp(&b.t) {
                std::cmp::Ordering::Equal => match (a.kind, b.kind) {
                    (EventKind::Orderbook, EventKind::Trade) => std::cmp::Ordering::Less,
                    (EventKind::Trade, EventKind::Orderbook) => std::cmp::Ordering::Greater,
                    _ => std::cmp::Ordering::Equal,
                },
                ord if desc => ord.reverse(),
                ord => ord,
            }
        });

        let has_more = merged.len() > limit;
        if has_more {
            merged.truncate(limit);
        }
        if desc {
            merged.reverse();
            merged.sort_by(|a, b| match a.t.cmp(&b.t) {
                std::cmp::Ordering::Equal => match (a.kind, b.kind) {
                    (EventKind::Orderbook, EventKind::Trade) => std::cmp::Ordering::Less,
                    (EventKind::Trade, EventKind::Orderbook) => std::cmp::Ordering::Greater,
                    _ => std::cmp::Ordering::Equal,
                },
                ord => ord,
            });
        }

        let initial = if stream != EventStream::Trades {
            let seed = merged.first().map(|e| e.t).unwrap_or(from);
            nearest_orderbook(&data.orderbooks, seed)
        } else {
            None
        };

        let next_cursor = if !merged.is_empty() {
            let t = if desc {
                merged.first().unwrap().t
            } else {
                merged.last().unwrap().t
            };
            Some(t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        } else {
            None
        };

        Ok(EventsResult {
            events: merged,
            has_more,
            next_cursor,
            initial_orderbook: initial,
        })
    }

    /// Кадры стакана вокруг at.
    pub async fn query_orderbook_frames(
        &self,
        symbol: &str,
        at: DateTime<Utc>,
        before: usize,
        after: usize,
        day: &str,
    ) -> Result<EventsResult, String> {
        let day_key = resolve_day_key(day, at, at + Duration::milliseconds(1));
        let data = self.ensure_day(symbol, &day_key).await?;
        let obs = &data.orderbooks;
        if obs.is_empty() {
            return Ok(EventsResult {
                events: Vec::new(),
                has_more: false,
                next_cursor: None,
                initial_orderbook: None,
            });
        }
        let idx = obs.partition_point(|e| e.t < at);
        let mut before_end = idx;
        if before_end < obs.len() && obs[before_end].t <= at {
            before_end += 1;
        }
        let from_idx = before_end.saturating_sub(before);
        let to_idx = (before_end + after).min(obs.len());
        let chunk: Vec<Event> = obs[from_idx..to_idx].to_vec();
        let has_more = to_idx < obs.len() && after > 0;
        let next_cursor = if !chunk.is_empty() && has_more {
            Some(
                chunk
                    .last()
                    .unwrap()
                    .t
                    .to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            )
        } else {
            None
        };
        let initial = chunk.first().cloned();
        Ok(EventsResult {
            events: chunk,
            has_more,
            next_cursor,
            initial_orderbook: initial,
        })
    }

    async fn ensure_day(&self, symbol: &str, day: &str) -> Result<Arc<DayData>, String> {
        let symbol = symbol.trim();
        let day = day.trim();
        if symbol.is_empty() || day.is_empty() {
            return Err("symbol и day обязательны".into());
        }
        let key = format!("{symbol}|{day}");
        {
            let cache = self.day_cache.lock().await;
            if let Some(cached) = cache.get(&key) {
                self.touch(&key).await;
                return Ok(cached.clone());
            }
        }
        let lock = {
            let mut locks = self.load_locks.lock().await;
            locks
                .entry(key.clone())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let _guard = lock.lock().await;
        {
            let cache = self.day_cache.lock().await;
            if let Some(cached) = cache.get(&key) {
                self.touch(&key).await;
                return Ok(cached.clone());
            }
        }
        let data = Arc::new(self.load_day(symbol, day).await?);
        {
            let mut cache = self.day_cache.lock().await;
            let mut order = self.day_order.lock().await;
            cache.insert(key.clone(), data.clone());
            order.push(key);
            while order.len() > DAY_CACHE_LIMIT {
                let evict = order.remove(0);
                cache.remove(&evict);
            }
        }
        Ok(data)
    }

    async fn touch(&self, key: &str) {
        let mut order = self.day_order.lock().await;
        if let Some(i) = order.iter().position(|k| k == key) {
            order.remove(i);
        }
        order.push(key.to_string());
    }

    async fn load_day(&self, symbol: &str, day: &str) -> Result<DayData, String> {
        let mut qscalp_name = to_qscalp_name(symbol)?;
        let cached = self.client.has_local_pair(day, &qscalp_name);
        let (deals_path, quotes_path) =
            match self.client.ensure_downloaded(day, &qscalp_name).await {
                Ok(p) => p,
                Err(err) => {
                    let alt = self.resolve_ticker_from_day(symbol, day).await?;
                    qscalp_name = alt;
                    self.client
                        .ensure_downloaded(day, &qscalp_name)
                        .await
                        .map_err(|_| err)?
                }
            };
        if cached {
            eprintln!(
                "qscalp: локальный кэш {} ({})",
                qscalp_name,
                self.client.cache_dir().display()
            );
        } else {
            eprintln!("qscalp: скачано {qscalp_name} за {day}");
        }

        let (mut deals_reader, deals_header) = qsh::open_file(&deals_path)?;
        let deals = qsh::read_deals(&mut deals_reader, &deals_header)?;
        let (mut quotes_reader, quotes_header) = qsh::open_file(&quotes_path)?;
        let quotes = qsh::read_quotes(&mut quotes_reader, &quotes_header, self.depth)?;

        let mut board = self.board.clone();
        let upper = symbol.to_ascii_uppercase();
        if upper.contains("RUB") || symbol.contains("000") {
            board = "CETS".into();
        }

        let trades: Vec<Event> = deals
            .into_iter()
            .map(|d| Event {
                t: d.time,
                kind: EventKind::Trade,
                symbol: symbol.to_string(),
                trade: Some(TradePayload {
                    trade_id: d.id as u64,
                    price: d.price,
                    qty: d.qty,
                    side: d.side,
                    board: board.clone(),
                }),
                orderbook: None,
            })
            .collect();

        let orderbooks: Vec<Event> = quotes
            .into_iter()
            .map(|q| {
                let bids = q
                    .bids
                    .iter()
                    .map(|l| json!({"price": l.price, "volume": l.volume}))
                    .collect::<Vec<_>>();
                let asks = q
                    .asks
                    .iter()
                    .map(|l| json!({"price": l.price, "volume": l.volume}))
                    .collect::<Vec<_>>();
                Event {
                    t: q.time,
                    kind: EventKind::Orderbook,
                    symbol: symbol.to_string(),
                    trade: None,
                    orderbook: Some(OrderbookPayload {
                        depth: self.depth as u16,
                        bids: json!(bids),
                        asks: json!(asks),
                    }),
                }
            })
            .collect();

        let trade_count = trades.len() as u64;
        let orderbook_count = orderbooks.len() as u64;
        let mut min_time = Utc::now();
        let mut max_time = DateTime::<Utc>::UNIX_EPOCH;
        let mut has = false;
        if let (Some(first), Some(last)) = (trades.first(), trades.last()) {
            min_time = first.t;
            max_time = last.t;
            has = true;
        }
        if let Some(first) = orderbooks.first() {
            if !has || first.t < min_time {
                min_time = first.t;
            }
            has = true;
        }
        if let Some(last) = orderbooks.last() {
            if last.t > max_time {
                max_time = last.t;
            }
            has = true;
        }
        if !has {
            let start = NaiveDate::parse_from_str(day, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|ndt| Utc.from_utc_datetime(&ndt))
                .unwrap_or_else(Utc::now);
            min_time = start;
            max_time = start + Duration::days(1) - Duration::milliseconds(1);
        }

        Ok(DayData {
            trades,
            orderbooks,
            min_time,
            max_time,
            trade_count,
            orderbook_count,
        })
    }

    async fn resolve_ticker_from_day(&self, alor_symbol: &str, day: &str) -> Result<String, String> {
        let want = to_qscalp_name(alor_symbol)?;
        let tickers = self.client.tickers_with_deals_and_quotes(day).await?;
        for t in tickers {
            if t.eq_ignore_ascii_case(&want) {
                return Ok(t);
            }
            if to_alor_name_with_day(&t, day) == alor_symbol {
                return Ok(t);
            }
        }
        Err(format!(
            "тикер {alor_symbol} не найден в архиве за {day}"
        ))
    }
}

fn resolve_day_key(explicit: &str, from: DateTime<Utc>, to: DateTime<Utc>) -> String {
    let day = explicit.trim();
    if day.len() == 10 && NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok() {
        return day.to_string();
    }
    if to <= from {
        return from.format("%Y-%m-%d").to_string();
    }
    let mid = from + (to - from) / 2;
    mid.format("%Y-%m-%d").to_string()
}

fn filter_events(
    events: &[Event],
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    limit: usize,
    desc: bool,
) -> Vec<Event> {
    if events.is_empty() || limit == 0 {
        return Vec::new();
    }
    if desc {
        let mut out = Vec::new();
        for e in events.iter().rev() {
            if out.len() >= limit {
                break;
            }
            if e.t >= to {
                continue;
            }
            if e.t < from {
                break;
            }
            out.push(e.clone());
        }
        return out;
    }
    let start = events.partition_point(|e| e.t < from);
    let mut out = Vec::new();
    for e in &events[start..] {
        if out.len() >= limit {
            break;
        }
        if e.t >= to {
            break;
        }
        out.push(e.clone());
    }
    out
}

fn nearest_orderbook(obs: &[Event], at: DateTime<Utc>) -> Option<Event> {
    if obs.is_empty() {
        return None;
    }
    let idx = obs.partition_point(|e| e.t < at);
    if idx < obs.len() && obs[idx].t == at {
        return Some(obs[idx].clone());
    }
    if idx == 0 {
        return None;
    }
    Some(obs[idx - 1].clone())
}
