//! Локальный HTTP `/replay/*` на 127.0.0.1 (паритет qscalp replay-service).

use crate::replay::client::Client;
use crate::replay::store::Store;
use crate::replay::types::EventStream;
use axum::extract::{Query, State};
use axum::http::{HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use tower_http::cors::{AllowOrigin, CorsLayer};

static REPLAY_API_BASE: OnceLock<String> = OnceLock::new();

/// Base URL локального replay API (после start).
pub fn replay_api_base() -> Option<&'static str> {
    REPLAY_API_BASE.get().map(|s| s.as_str())
}

#[derive(Clone)]
struct AppState {
    store: Arc<Store>,
}

/// Стартует сервер на 127.0.0.1:0, возвращает base URL.
pub async fn start_replay_server(cache_dir: PathBuf) -> Result<String, String> {
    if let Some(base) = replay_api_base() {
        return Ok(base.to_string());
    }
    std::fs::create_dir_all(&cache_dir).map_err(|e| format!("mkdir replay cache: {e}"))?;
    let client = Client::new("https://erinrv.qscalp.ru", cache_dir)?;
    let store = Arc::new(Store::new(client));
    let state = AppState { store };

    let cors = CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(tower_http::cors::Any)
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            origin
                .to_str()
                .map(|o| {
                    o.starts_with("http://localhost:")
                        || o.starts_with("http://127.0.0.1:")
                        || o.starts_with("tauri://")
                        // Прод WebView2: http://tauri.localhost (не https).
                        || o.starts_with("http://tauri.localhost")
                        || o.starts_with("https://tauri.localhost")
                        || o == "null"
                })
                .unwrap_or(false)
        }));

    let app = Router::new()
        .route("/health", get(handle_health))
        .route("/replay/days", get(handle_archive_days))
        .route("/replay/symbols", get(handle_symbols))
        .route("/replay/availability", get(handle_availability))
        .route("/replay/day-stats", get(handle_day_stats))
        .route("/replay/events", get(handle_events))
        .route("/replay/detections", get(handle_detections))
        .route(
            "/replay/detections/backfill",
            post(handle_detections_backfill),
        )
        .layer(cors)
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))
        .await
        .map_err(|e| format!("bind replay: {e}"))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("local_addr: {e}"))?;
    let base = format!("http://127.0.0.1:{}", addr.port());
    let _ = REPLAY_API_BASE.set(base.clone());

    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            eprintln!("replay HTTP остановлен: {err}");
        }
    });

    Ok(base)
}

async fn handle_health() -> Json<Value> {
    Json(json!({
        "ok": true,
        "service": "li-screener-replay",
        "source": "qscalp",
        "store": "ok"
    }))
}

#[derive(Deserialize)]
struct CountsQuery {
    #[serde(default)]
    counts: Option<String>,
    #[serde(default)]
    day: Option<String>,
}

fn parse_counts(raw: Option<&str>) -> bool {
    matches!(
        raw.map(|s| s.trim().to_ascii_lowercase()).as_deref(),
        Some("1" | "true" | "yes" | "on")
    )
}

async fn handle_archive_days(State(state): State<AppState>) -> Response {
    match state.store.list_archive_days().await {
        Ok(days) => Json(json!({ "days": days })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e })),
        )
            .into_response(),
    }
}

async fn handle_symbols(State(state): State<AppState>, Query(q): Query<CountsQuery>) -> Response {
    let with_counts = parse_counts(q.counts.as_deref());
    let day = q.day.as_deref().map(str::trim).filter(|d| !d.is_empty());
    match state.store.list_symbols(day).await {
        Ok(symbols) => Json(json!({
            "symbols": symbols,
            "counts": with_counts,
            "day": day.unwrap_or("")
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct AvailabilityQuery {
    symbol: String,
    #[serde(default)]
    counts: Option<String>,
}

async fn handle_availability(
    State(state): State<AppState>,
    Query(q): Query<AvailabilityQuery>,
) -> Response {
    let with_counts = parse_counts(q.counts.as_deref());
    match state.store.list_availability(&q.symbol, with_counts).await {
        Ok(days) => Json(json!({
            "symbol": q.symbol,
            "days": days,
            "counts": with_counts
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct DayStatsQuery {
    symbol: String,
    day: String,
}

async fn handle_day_stats(
    State(state): State<AppState>,
    Query(q): Query<DayStatsQuery>,
) -> Response {
    match state.store.day_stats(&q.symbol, &q.day).await {
        Ok(day) => Json(json!({ "day": day })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct EventsQuery {
    symbol: String,
    #[serde(default)]
    from: Option<String>,
    #[serde(default)]
    to: Option<String>,
    #[serde(default)]
    at: Option<String>,
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default)]
    limit: Option<String>,
    #[serde(default)]
    direction: Option<String>,
    #[serde(default)]
    stream: Option<String>,
    #[serde(default)]
    paging: Option<String>,
    #[serde(default)]
    before: Option<String>,
    #[serde(default)]
    after: Option<String>,
    #[serde(default)]
    day: Option<String>,
}

async fn handle_events(State(state): State<AppState>, Query(q): Query<EventsQuery>) -> Response {
    let stream = EventStream::parse(q.stream.as_deref().unwrap_or(""));
    let paging = q.paging.as_deref().unwrap_or("").to_ascii_lowercase();
    let day = q.day.as_deref().unwrap_or("");

    if paging == "frames" || paging == "frame" {
        if stream != EventStream::Orderbooks {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "stream: frames поддерживается только для orderbooks" })),
            )
                .into_response();
        }
        let mut at = match q.at.as_deref().map(parse_time_param).transpose() {
            Ok(Some(t)) => t,
            Ok(None) => {
                if let Some(cursor) = q.cursor.as_deref() {
                    match parse_time_param(cursor) {
                        Ok(t) => t,
                        Err(e) => {
                            return (
                                StatusCode::BAD_REQUEST,
                                Json(json!({ "error": format!("at: {e}") })),
                            )
                                .into_response();
                        }
                    }
                } else {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "error": "at: нужен at или cursor" })),
                    )
                        .into_response();
                }
            }
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("at: {e}") })),
                )
                    .into_response();
            }
        };
        let mut before = parse_frame_count(q.before.as_deref(), 0).unwrap_or(0);
        let mut after = match parse_frame_count(q.after.as_deref(), -1) {
            Ok(v) => v,
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("after: {e}") })),
                )
                    .into_response();
            }
        };
        // cursor without at → forward from cursor
        if q.at.is_none() && q.cursor.is_some() {
            before = 0;
            if after < 0 {
                after = parse_frame_count(q.limit.as_deref(), 2000).unwrap_or(2000);
            }
            // exclusive: frames strictly after cursor — bump 1ms
            at += chrono::Duration::milliseconds(1);
        }
        if after < 0 {
            after = if let Some(lim) = q.limit.as_deref() {
                parse_frame_count(Some(lim), 0).unwrap_or(0)
            } else if before > 0 {
                0
            } else {
                2000
            };
        }
        return match state
            .store
            .query_orderbook_frames(&q.symbol, at, before as usize, after as usize, day)
            .await
        {
            Ok(result) => Json(result).into_response(),
            Err(e) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": e })),
            )
                .into_response(),
        };
    }

    let mut from = match q.from.as_deref().map(parse_time_param).transpose() {
        Ok(Some(t)) => t,
        Ok(None) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "from: обязателен" })),
            )
                .into_response();
        }
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("from: {e}") })),
            )
                .into_response();
        }
    };
    let mut to = match q.to.as_deref().map(parse_time_param).transpose() {
        Ok(Some(t)) => t,
        Ok(None) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "to: обязателен" })),
            )
                .into_response();
        }
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("to: {e}") })),
            )
                .into_response();
        }
    };
    let direction = q.direction.as_deref().unwrap_or("asc");
    let desc = direction.eq_ignore_ascii_case("desc");
    if let Some(cursor) = q.cursor.as_deref() {
        match parse_time_param(cursor) {
            Ok(cursor_time) => {
                if desc {
                    to = cursor_time;
                } else {
                    from = cursor_time + chrono::Duration::milliseconds(1);
                }
            }
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("cursor: {e}") })),
                )
                    .into_response();
            }
        }
    }
    let mut limit = 3000usize;
    if let Some(raw) = q.limit.as_deref() {
        match raw.parse::<usize>() {
            Ok(n) if n > 0 => limit = n.min(10_000),
            _ => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "limit должен быть положительным числом" })),
                )
                    .into_response();
            }
        }
    }
    match state
        .store
        .query_events(&q.symbol, from, to, limit, direction, stream, day)
        .await
    {
        Ok(result) => Json(result).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct DetectionsQuery {
    #[serde(default)]
    symbol: Option<String>,
    #[serde(default)]
    kind: Option<String>,
}

async fn handle_detections(Query(q): Query<DetectionsQuery>) -> Json<Value> {
    Json(json!({
        "symbol": q.symbol.unwrap_or_default(),
        "kind": q.kind.unwrap_or_default(),
        "detections": []
    }))
}

async fn handle_detections_backfill() -> Response {
    (
        StatusCode::NOT_IMPLEMENTED,
        Json(json!({
            "error": "detections backfill доступен только для источника clickhouse"
        })),
    )
        .into_response()
}

fn parse_frame_count(raw: Option<&str>, default: i32) -> Result<i32, String> {
    let Some(raw) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(default);
    };
    let parsed: i32 = raw
        .parse()
        .map_err(|_| "должно быть целым ≥ 0".to_string())?;
    if parsed < 0 {
        return Err("должно быть целым ≥ 0".into());
    }
    Ok(parsed)
}

fn parse_time_param(raw: &str) -> Result<DateTime<Utc>, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("пустая дата".into());
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
        return Ok(dt.with_timezone(&Utc));
    }
    for layout in [
        "%Y-%m-%dT%H:%M:%S%.fZ",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
    ] {
        if let Ok(ndt) = chrono::NaiveDateTime::parse_from_str(raw, layout) {
            return Ok(Utc.from_utc_datetime(&ndt));
        }
        if layout == "%Y-%m-%d" {
            if let Ok(d) = NaiveDate::parse_from_str(raw, layout) {
                if let Some(ndt) = d.and_hms_opt(0, 0, 0) {
                    return Ok(Utc.from_utc_datetime(&ndt));
                }
            }
        }
    }
    if let Ok(ms) = raw.parse::<i64>() {
        if ms > 1_000_000_000_000 {
            return DateTime::<Utc>::from_timestamp_millis(ms)
                .ok_or_else(|| "неверная дата".to_string());
        }
        return DateTime::<Utc>::from_timestamp(ms, 0).ok_or_else(|| "неверная дата".to_string());
    }
    Err("неверная дата".into())
}
