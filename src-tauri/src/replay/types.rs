//! JSON-контракт `/replay/*` (паритет с replay-service qscalp).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Метаданные символа.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolInfo {
    /// Тикер
    pub symbol: String,
    /// Минимальное event_time
    pub min_time: DateTime<Utc>,
    /// Максимальное event_time
    pub max_time: DateTime<Utc>,
    /// Число сделок
    pub trade_count: u64,
    /// Число снимков стакана
    pub orderbook_count: u64,
}

/// День с данными.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayAvailability {
    /// YYYY-MM-DD
    pub day: String,
    /// Начало
    pub min_time: DateTime<Utc>,
    /// Конец
    pub max_time: DateTime<Utc>,
    /// Сделки
    pub trade_count: u64,
    /// Стаканы
    pub orderbook_count: u64,
}

/// Тип события timeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EventKind {
    /// Сделка
    Trade,
    /// Стакан
    Orderbook,
}

/// Поток /replay/events.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventStream {
    /// Все
    All,
    /// Только сделки
    Trades,
    /// Только стаканы
    Orderbooks,
}

impl EventStream {
    /// Разбор query stream=.
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "trades" | "trade" => Self::Trades,
            "orderbooks" | "orderbook" => Self::Orderbooks,
            _ => Self::All,
        }
    }
}

/// Payload сделки.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TradePayload {
    /// ID
    pub trade_id: u64,
    /// Цена
    pub price: f64,
    /// Объём
    pub qty: f64,
    /// Сторона
    pub side: String,
    /// Board
    pub board: String,
}

/// Payload стакана.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderbookPayload {
    /// Глубина
    pub depth: u16,
    /// Bids
    pub bids: Value,
    /// Asks
    pub asks: Value,
}

/// Событие timeline.
#[derive(Debug, Clone, Serialize)]
pub struct Event {
    /// Время ISO
    pub t: DateTime<Utc>,
    /// Тип
    pub kind: EventKind,
    /// Тикер
    pub symbol: String,
    /// Сделка
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trade: Option<TradePayload>,
    /// Стакан
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orderbook: Option<OrderbookPayload>,
}

/// Ответ /replay/events.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventsResult {
    /// События
    pub events: Vec<Event>,
    /// Есть ещё
    pub has_more: bool,
    /// Курсор
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
    /// Seed-стакан
    #[serde(skip_serializing_if = "Option::is_none")]
    pub initial_orderbook: Option<Event>,
}
