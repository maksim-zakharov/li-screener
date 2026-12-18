//! Единый Alor MD REST-хаб для всех Tauri-окон.
//! `/alor-md/*` → `https://api.alor.ru/*` с process-wide rate-limit.

use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::{to_bytes, Body};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use axum::Router;
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

/// Как на фронте: maxConcurrent=1, minTime, retries.
const MIN_TIME_MS: u64 = 180;
const RETRIES_429: u32 = 2;
const BACKOFF_429_MS: u64 = 700;
const BODY_LIMIT: usize = 16 * 1024 * 1024;

const ALOR_MD_ORIGIN: &str = "https://api.alor.ru";
const HUB_PREFIX: &str = "/alor-md";

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба: один reqwest-клиент + единый gate.
pub struct AlorMdHub {
    client: reqwest::Client,
    /// maxConcurrent=1: держим на время upstream-запроса (+ retry).
    gate: Mutex<RateSlot>,
}

struct RateSlot {
    last_start: Option<Instant>,
}

impl AlorMdHub {
    /// Создаёт HTTPS-клиент и rate-slot.
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(60))
            .connect_timeout(Duration::from_secs(10))
            .pool_max_idle_per_host(2)
            .build()
            .map_err(|e| format!("alor-md hub client: {e}"))?;
        Ok(Self {
            client,
            gate: Mutex::new(RateSlot { last_start: None }),
        })
    }

    /// Ждёт слот (minTime) и возвращает guard на время запроса.
    async fn acquire(&self) -> tokio::sync::MutexGuard<'_, RateSlot> {
        let mut slot = self.gate.lock().await;
        if let Some(last) = slot.last_start {
            let elapsed = last.elapsed();
            let min = Duration::from_millis(MIN_TIME_MS);
            if elapsed < min {
                let wait = min - elapsed;
                tokio::time::sleep(wait).await;
            }
        }
        slot.last_start = Some(Instant::now());
        slot
    }
}

/// Base URL `http://127.0.0.1:port`.
pub fn alor_md_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}"))
    }
}

/// Запуск хаба на `127.0.0.1:0`.
pub async fn start_alor_md_hub() -> Result<String, String> {
    let hub = Arc::new(AlorMdHub::new()?);
    let app = Router::new()
        .route("/alor-md", any(alor_md_hub_handler))
        .route("/alor-md/{*rest}", any(alor_md_hub_handler))
        .with_state(hub)
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        );
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("alor-md hub bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("alor-md hub addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}");
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            warn!("Alor MD hub stopped: {e}");
        }
    });
    Ok(base)
}

/// Proxy `GET|POST /alor-md/...` → `https://api.alor.ru/...`.
pub async fn alor_md_hub_handler(State(hub): State<Arc<AlorMdHub>>, req: Request) -> Response {
    if is_websocket_upgrade(req.headers()) {
        return (
            StatusCode::BAD_REQUEST,
            "alor-md hub: только REST, WebSocket запрещён",
        )
            .into_response();
    }

    let method = req.method().clone();
    if method != Method::GET && method != Method::HEAD && method != Method::POST {
        return (
            StatusCode::METHOD_NOT_ALLOWED,
            "alor-md hub: разрешены GET/HEAD/POST",
        )
            .into_response();
    }

    let path = req.uri().path();
    let Some(upstream_path) = strip_hub_prefix(path) else {
        return (StatusCode::NOT_FOUND, "ожидается /alor-md/...").into_response();
    };
    if upstream_path.is_empty() || upstream_path == "/" {
        return (StatusCode::BAD_REQUEST, "пустой путь после /alor-md").into_response();
    }

    let query = req.uri().query().map(str::to_string);
    let mut target = format!("{ALOR_MD_ORIGIN}{upstream_path}");
    if let Some(q) = query.as_deref() {
        target.push('?');
        target.push_str(q);
    }

    let headers = prepare_alor_headers(req.headers());
    let body_bytes = match to_bytes(req.into_body(), BODY_LIMIT).await {
        Ok(c) => c,
        Err(e) => {
            return (StatusCode::BAD_GATEWAY, format!("body read: {e}")).into_response();
        }
    };

    let mut attempt = 0u32;
    loop {
        let response = {
            let _slot = hub.acquire().await;
            match send_upstream(&hub.client, &method, &target, &headers, body_bytes.clone()).await {
                Ok(r) => r,
                Err(e) => {
                    warn!("alor-md hub upstream error → {target}: {e}");
                    return (
                        StatusCode::BAD_GATEWAY,
                        format!("api.alor.ru недоступен: {e}"),
                    )
                        .into_response();
                }
            }
        };

        if response.status() == StatusCode::TOO_MANY_REQUESTS && attempt < RETRIES_429 {
            attempt += 1;
            let backoff = BACKOFF_429_MS * 2u64.pow(attempt - 1);
            tokio::time::sleep(Duration::from_millis(backoff)).await;
            continue;
        }
        return response;
    }
}

async fn send_upstream(
    client: &reqwest::Client,
    method: &Method,
    target: &str,
    headers: &HeaderMap,
    body: axum::body::Bytes,
) -> Result<Response, String> {
    let mut builder = match *method {
        Method::GET => client.get(target),
        Method::HEAD => client.head(target),
        Method::POST => client.post(target),
        _ => return Err("unsupported method".into()),
    };

    for (name, value) in headers.iter() {
        builder = builder.header(name.as_str(), value.as_bytes());
    }

    if *method == Method::POST && !body.is_empty() {
        builder = builder.body(body.to_vec());
    }

    let resp = builder.send().await.map_err(|e| e.to_string())?;
    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut out_headers = HeaderMap::new();
    for (name, value) in resp.headers().iter() {
        if is_hop_by_hop(name.as_str()) {
            continue;
        }
        if let (Ok(n), Ok(v)) = (
            HeaderName::from_bytes(name.as_str().as_bytes()),
            HeaderValue::from_bytes(value.as_bytes()),
        ) {
            out_headers.append(n, v);
        }
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;

    let mut out = Response::builder().status(status);
    for (k, v) in out_headers.iter() {
        out = out.header(k, v);
    }
    out.body(Body::from(bytes))
        .map_err(|e| format!("build response: {e}"))
}

fn strip_hub_prefix(path: &str) -> Option<String> {
    if path == HUB_PREFIX {
        return Some("/".to_string());
    }
    path.strip_prefix(&format!("{HUB_PREFIX}/"))
        .map(|rest| format!("/{rest}"))
}

fn is_websocket_upgrade(headers: &HeaderMap) -> bool {
    headers
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

fn prepare_alor_headers(incoming: &HeaderMap) -> HeaderMap {
    let mut out = HeaderMap::new();
    for (name, value) in incoming.iter() {
        if is_hop_by_hop(name.as_str()) {
            continue;
        }
        if name == header::HOST || name == header::ORIGIN || name == header::REFERER {
            continue;
        }
        out.append(name.clone(), value.clone());
    }
    out
}

fn is_hop_by_hop(name: &str) -> bool {
    matches!(
        name,
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailers"
            | "transfer-encoding"
            | "upgrade"
            | "content-length"
    )
}

#[cfg(test)]
mod tests {
    use super::strip_hub_prefix;

    #[test]
    fn снимает_префикс_alor_md() {
        assert_eq!(
            strip_hub_prefix("/alor-md/md/v2/Securities").as_deref(),
            Some("/md/v2/Securities")
        );
        assert_eq!(strip_hub_prefix("/alor-md").as_deref(), Some("/"));
        assert_eq!(strip_hub_prefix("/other"), None);
    }
}
