//! Локальный Cassandra hub (Lite-Invest Prop) через `rust-cassandra-connector`.
//! Отдельный порт (как cTrader hub): auth + REST + SignalR WS proxy.

use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ws::{Message as AxumMessage, WebSocket, WebSocketUpgrade};
use axum::extract::{FromRequest, Request, State};
use axum::http::{header, HeaderName, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use rust_cassandra_connector::session::SessionTokens;
use rust_cassandra_connector::{CassandraClient, FRONTEND_HEADER};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::{connect_async, tungstenite::Message as TsMessage};
use tower_http::cors::{Any, CorsLayer};
use tracing::warn;

/// Refresh с фронта: после рестарта процесса сессия хаба пустая.
const REFRESH_HEADER: &str = "x-cassandra-refresh-token";
/// Access после внутреннего reauth хаба — фронт синхронизирует localStorage.
const ACCESS_OUT_HEADER: &str = "x-cassandra-access-token";
/// Refresh после внутреннего reauth хаба.
const REFRESH_OUT_HEADER: &str = "x-cassandra-refresh-token";

static API_PORT: AtomicU16 = AtomicU16::new(0);

/// Состояние хаба.
#[derive(Clone)]
pub struct CassandraHub {
    client: Arc<CassandraClient>,
}

impl CassandraHub {
    /// Prod bases.
    pub fn new() -> Result<Self, String> {
        let client = CassandraClient::production().map_err(|e| e.to_string())?;
        Ok(Self {
            client: Arc::new(client),
        })
    }
}

/// Base URL API (`http://127.0.0.1:port/cassandra-api`).
pub fn cassandra_api_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/cassandra-api"))
    }
}

/// Base URL auth.
pub fn cassandra_auth_base() -> Option<String> {
    let port = API_PORT.load(Ordering::SeqCst);
    if port == 0 {
        None
    } else {
        Some(format!("http://127.0.0.1:{port}/cassandra-auth-api"))
    }
}

fn build_hub_router(hub: CassandraHub) -> Router {
    Router::new()
        .route("/cassandra-auth-api", any(auth_entry))
        .route("/cassandra-auth-api/{*rest}", any(auth_entry))
        .route("/cassandra-api/health", get(health))
        .route("/cassandra-api", any(api_entry))
        .route("/cassandra-api/{*rest}", any(api_entry))
        .with_state(hub)
}

/// Запуск хаба на `127.0.0.1:0`.
pub async fn start_cassandra_hub() -> Result<String, String> {
    let hub = CassandraHub::new()?;
    let app = build_hub_router(hub).layer(
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any)
            .expose_headers([
                HeaderName::from_static(ACCESS_OUT_HEADER),
                HeaderName::from_static(REFRESH_OUT_HEADER),
            ]),
    );
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("cassandra hub bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("cassandra hub addr: {e}"))?
        .port();
    API_PORT.store(port, Ordering::SeqCst);
    let base = format!("http://127.0.0.1:{port}");
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            warn!("Cassandra hub stopped: {e}");
        }
    });
    Ok(base)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    email: String,
    password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefreshBody {
    #[serde(default)]
    #[allow(dead_code)]
    access_token: String,
    #[serde(default)]
    #[allow(dead_code)]
    refresh_token: String,
}

async fn auth_entry(State(hub): State<CassandraHub>, req: Request) -> Response {
    let path = req.uri().path().to_string();
    let sub = path
        .strip_prefix("/cassandra-auth-api")
        .unwrap_or("")
        .to_string();

    if req.method() == Method::POST && sub.eq_ignore_ascii_case("/api/Authentication/Login") {
        return handle_login(hub, req).await;
    }
    if req.method() == Method::POST && sub.eq_ignore_ascii_case("/api/Authentication/Refresh") {
        return handle_refresh(hub, req).await;
    }

    (
        StatusCode::NOT_FOUND,
        format!("cassandra-auth-api: неизвестный путь {sub}"),
    )
        .into_response()
}

async fn handle_login(hub: CassandraHub, req: Request) -> Response {
    let bytes = match axum::body::to_bytes(req.into_body(), 1024 * 1024).await {
        Ok(b) => b,
        Err(e) => return (StatusCode::BAD_REQUEST, format!("body: {e}")).into_response(),
    };
    let body: LoginBody = match serde_json::from_slice(&bytes) {
        Ok(b) => b,
        Err(e) => return (StatusCode::BAD_REQUEST, format!("json: {e}")).into_response(),
    };
    match hub.client.login(&body.email, &body.password).await {
        Ok(tokens) => Json(tokens).into_response(),
        Err(e) => (StatusCode::UNAUTHORIZED, e.to_string()).into_response(),
    }
}

async fn handle_refresh(hub: CassandraHub, req: Request) -> Response {
    let bytes = match axum::body::to_bytes(req.into_body(), 1024 * 1024).await {
        Ok(b) => b,
        Err(e) => return (StatusCode::BAD_REQUEST, format!("body: {e}")).into_response(),
    };
    let body: RefreshBody = serde_json::from_slice(&bytes).unwrap_or(RefreshBody {
        access_token: String::new(),
        refresh_token: String::new(),
    });
    // Подхватываем токены с фронта (после рестарта хаба сессия пустая).
    if !body.access_token.trim().is_empty() && !body.refresh_token.trim().is_empty() {
        hub.client.set_tokens(SessionTokens {
            access_token: body.access_token.trim().to_string(),
            refresh_token: body.refresh_token.trim().to_string(),
            expire_minute: Some(30),
        });
    }
    if let Err(e) = hub.client.reauth().await {
        return (StatusCode::UNAUTHORIZED, e.to_string()).into_response();
    }
    let snap = hub.client.session();
    let access = snap.access_token.unwrap_or_default();
    let refresh = snap.refresh_token.unwrap_or_default();
    if access.is_empty() {
        return (StatusCode::UNAUTHORIZED, "нет accessToken после reauth").into_response();
    }
    Json(json!({
        "accessToken": access,
        "refreshToken": refresh,
        "accessTokenExpiresInMinutes": 30,
    }))
    .into_response()
}

/// Локальный health хаба: не проксируется наверх, иначе upstream отвечает 404.
fn current_health(hub: &CassandraHub) -> Value {
    json!({
        "ready": true,
        "loggedIn": hub.client.has_access_token(),
    })
}

async fn health(State(hub): State<CassandraHub>) -> Json<Value> {
    Json(current_health(&hub))
}

async fn api_entry(State(hub): State<CassandraHub>, req: Request) -> Response {
    if is_websocket_upgrade(req.headers()) {
        return ws_entry(hub, req).await;
    }

    let method = req.method().clone();
    let uri = req.uri().clone();
    let bearer = extract_bearer_token(req.headers());
    let refresh_from_req = extract_refresh_token(req.headers());
    let path = uri.path().to_string();
    let query = uri.query().map(str::to_string);
    let email_from_query = query_param(query.as_deref(), "email");
    let sub = path
        .strip_prefix("/cassandra-api")
        .unwrap_or("")
        .to_string();
    let upstream_path = if sub.is_empty() { "/".to_string() } else { sub };

    let body_bytes = match axum::body::to_bytes(req.into_body(), 8 * 1024 * 1024).await {
        Ok(b) => b,
        Err(e) => return (StatusCode::BAD_REQUEST, format!("body: {e}")).into_response(),
    };

    let mut path_with_query = upstream_path;
    if let Some(q) = query.as_deref() {
        path_with_query.push('?');
        path_with_query.push_str(q);
    }

    let json_body = if body_bytes.is_empty() {
        None
    } else {
        serde_json::from_slice::<Value>(&body_bytes).ok()
    };

    let reqwest_method = match method.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        "PATCH" => reqwest::Method::PATCH,
        other => {
            return (StatusCode::METHOD_NOT_ALLOWED, format!("method {other}")).into_response();
        }
    };

    // Bearer/refresh с фронта → сессия хаба (localStorage переживает рестарт процесса).
    apply_frontend_session(&hub, bearer, refresh_from_req);
    if let Some(email) = email_from_query {
        hub.client.set_email(email);
    }

    if !hub.client.has_access_token() {
        return (StatusCode::UNAUTHORIZED, "Cassandra hub: нет сессии").into_response();
    }

    match hub
        .client
        .api_raw(reqwest_method, &path_with_query, json_body)
        .await
    {
        Ok((status, text)) => {
            let code = StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            let content_type = if text.trim().is_empty() {
                "text/plain"
            } else {
                "application/json"
            };
            with_session_headers(
                &hub,
                Response::builder()
                    .status(code)
                    .header(header::CONTENT_TYPE, content_type)
                    .header("x-frontend", FRONTEND_HEADER)
                    .body(Body::from(text))
                    .unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response()),
            )
        }
        Err(e) => {
            let msg = e.to_string();
            let status = if is_auth_hub_error(&msg) {
                StatusCode::UNAUTHORIZED
            } else {
                StatusCode::BAD_GATEWAY
            };
            (status, msg).into_response()
        }
    }
}

/// После рестарта поднимает сессию хаба из токенов фронта. Уже живую сессию не затирает.
fn apply_frontend_session(
    hub: &CassandraHub,
    bearer: Option<String>,
    refresh_from_req: Option<String>,
) {
    let snap = hub.client.session();
    let hub_access = snap
        .access_token
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string);
    let hub_refresh = snap
        .refresh_token
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string);
    let next_access = hub_access.clone().or(bearer);
    let next_refresh = hub_refresh.clone().or(refresh_from_req);
    let Some(access) = next_access else {
        return;
    };
    if hub_access.as_deref() == Some(access.as_str())
        && hub_refresh.as_deref() == next_refresh.as_deref()
    {
        return;
    }
    hub.client.set_tokens(SessionTokens {
        access_token: access,
        refresh_token: next_refresh.unwrap_or_default(),
        expire_minute: Some(30),
    });
}

/// Отдаёт актуальные токены фронту, если хаб сделал refresh сам.
fn with_session_headers(hub: &CassandraHub, mut response: Response) -> Response {
    let snap = hub.client.session();
    if let Some(access) = snap.access_token.filter(|t| !t.is_empty()) {
        if let Ok(value) = access.parse() {
            response
                .headers_mut()
                .insert(HeaderName::from_static(ACCESS_OUT_HEADER), value);
        }
    }
    if let Some(refresh) = snap.refresh_token.filter(|t| !t.is_empty()) {
        if let Ok(value) = refresh.parse() {
            response
                .headers_mut()
                .insert(HeaderName::from_static(REFRESH_OUT_HEADER), value);
        }
    }
    response
}

/// Ошибки сессии/reauth — 401, чтобы фронт сделал refresh/login, а не показал 502.
fn is_auth_hub_error(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    lower.contains("not authenticated")
        || lower.contains("401")
        || lower.contains("auth:")
        || lower.contains("reauth")
        || lower.contains("unauthorized")
        || lower.contains("нет сессии")
}

fn is_websocket_upgrade(headers: &axum::http::HeaderMap) -> bool {
    headers
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

fn extract_bearer_token(headers: &axum::http::HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))?
        .trim();
    if token.is_empty() {
        None
    } else {
        Some(token.to_string())
    }
}

fn extract_refresh_token(headers: &axum::http::HeaderMap) -> Option<String> {
    let value = headers.get(REFRESH_HEADER)?.to_str().ok()?.trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    let query = query?;
    for (k, v) in url::form_urlencoded::parse(query.as_bytes()) {
        if k == key {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

async fn ws_entry(hub: CassandraHub, req: Request) -> Response {
    let uri = req.uri().clone();
    let upgrade = match WebSocketUpgrade::from_request(req, &hub).await {
        Ok(u) => u,
        Err(e) => {
            return (StatusCode::BAD_REQUEST, format!("ws upgrade: {e}")).into_response();
        }
    };
    match build_upstream_ws_url(&hub, &uri) {
        Ok(upstream) => upgrade
            .on_upgrade(move |socket| async move {
                if let Err(e) = bridge_sockets(socket, &upstream).await {
                    warn!("cassandra ws bridge: {e}");
                }
            })
            .into_response(),
        Err(e) => (StatusCode::UNAUTHORIZED, e).into_response(),
    }
}

fn build_upstream_ws_url(hub: &CassandraHub, uri: &Uri) -> Result<String, String> {
    let query_token = uri
        .query()
        .and_then(|q| query_param(Some(q), "access_token"));
    if let Some(token) = query_token.clone() {
        apply_frontend_session(hub, Some(token), None);
    }
    let access = hub
        .client
        .session()
        .access_token
        .filter(|t| !t.is_empty())
        .or(query_token)
        .ok_or_else(|| "Cassandra: нет сессии".to_string())?;

    let path = uri
        .path()
        .strip_prefix("/cassandra-api")
        .unwrap_or(uri.path());
    let query = uri.query().unwrap_or("");

    let mut params: Vec<(String, String)> = query
        .split('&')
        .filter(|p| !p.is_empty())
        .filter_map(|p| {
            let mut it = p.splitn(2, '=');
            let k = it.next()?.to_string();
            let v = it.next().unwrap_or("").to_string();
            Some((k, v))
        })
        .filter(|(k, _)| k != "access_token")
        .collect();
    params.push((
        "access_token".into(),
        url::form_urlencoded::byte_serialize(access.as_bytes()).collect(),
    ));
    let q = params
        .into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");

    let api_base = hub.client.api_base().trim_end_matches('/');
    let ws_origin = if let Some(rest) = api_base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = api_base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        api_base.replace("http", "ws")
    };
    Ok(format!("{ws_origin}{path}?{q}"))
}

async fn bridge_sockets(client_ws: WebSocket, upstream_url: &str) -> Result<(), String> {
    let (upstream, _) = connect_async(upstream_url)
        .await
        .map_err(|e| format!("upstream connect: {e}"))?;
    let (mut up_sink, mut up_stream) = upstream.split();
    let (mut client_sink, mut client_stream) = client_ws.split();

    let client_to_up = async {
        while let Some(msg) = client_stream.next().await {
            let msg = msg.map_err(|e| e.to_string())?;
            let out = match msg {
                AxumMessage::Text(t) => TsMessage::Text(t.to_string().into()),
                AxumMessage::Binary(b) => TsMessage::Binary(b.to_vec().into()),
                AxumMessage::Ping(p) => TsMessage::Ping(p.to_vec().into()),
                AxumMessage::Pong(p) => TsMessage::Pong(p.to_vec().into()),
                AxumMessage::Close(_) => {
                    let _ = up_sink.send(TsMessage::Close(None)).await;
                    break;
                }
            };
            up_sink.send(out).await.map_err(|e| e.to_string())?;
        }
        Ok::<(), String>(())
    };

    let up_to_client = async {
        while let Some(msg) = up_stream.next().await {
            let msg = msg.map_err(|e| e.to_string())?;
            let out = match msg {
                TsMessage::Text(t) => AxumMessage::Text(t.to_string().into()),
                TsMessage::Binary(b) => AxumMessage::Binary(b.to_vec().into()),
                TsMessage::Ping(p) => AxumMessage::Ping(p.to_vec().into()),
                TsMessage::Pong(p) => AxumMessage::Pong(p.to_vec().into()),
                TsMessage::Close(_) => {
                    let _ = client_sink.send(AxumMessage::Close(None)).await;
                    break;
                }
                TsMessage::Frame(_) => continue,
            };
            client_sink.send(out).await.map_err(|e| e.to_string())?;
        }
        Ok::<(), String>(())
    };

    tokio::select! {
        r = client_to_up => r,
        r = up_to_client => r,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reauth_без_refresh_считается_ошибкой_сессии() {
        assert!(is_auth_hub_error(
            "auth: reauth: нет refresh и нет email/password для login"
        ));
        assert!(is_auth_hub_error("not authenticated"));
        assert!(is_auth_hub_error("http status 401: unauthorized"));
        assert!(!is_auth_hub_error("http: connection refused"));
        assert!(!is_auth_hub_error("decode: expected value"));
    }

    #[test]
    fn apply_frontend_session_не_затирает_живую_сессию() {
        let hub = CassandraHub::new().expect("client");
        apply_frontend_session(
            &hub,
            Some("access-live".into()),
            Some("refresh-live".into()),
        );
        assert_eq!(
            hub.client.session().access_token.as_deref(),
            Some("access-live")
        );
        apply_frontend_session(
            &hub,
            Some("access-stale".into()),
            Some("refresh-stale".into()),
        );
        assert_eq!(
            hub.client.session().access_token.as_deref(),
            Some("access-live")
        );
        assert_eq!(
            hub.client.session().refresh_token.as_deref(),
            Some("refresh-live")
        );
    }

    #[test]
    fn health_хаба_не_светит_токены() {
        let hub = CassandraHub::new().expect("client");
        let empty = current_health(&hub);
        assert_eq!(empty["ready"], true);
        assert_eq!(empty["loggedIn"], false);
        assert!(empty.get("accessToken").is_none());
        apply_frontend_session(
            &hub,
            Some("access-live".into()),
            Some("refresh-live".into()),
        );
        let live = current_health(&hub);
        assert_eq!(live["loggedIn"], true);
        assert!(live.get("accessToken").is_none());
        assert!(live.get("refreshToken").is_none());
    }
}
