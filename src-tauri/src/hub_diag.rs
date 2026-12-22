//! Диагностика локальных хабов: старт, Rust-probe health, безопасный снимок без токенов.

use std::collections::HashMap;
use std::sync::OnceLock;
use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::alor_md_hub;
use crate::alor_trades_hub;
use crate::bybitfx_hub;
use crate::cassandra_hub;
use crate::ctrader_hub;
use crate::metatrader_hub;
use crate::replay;
use crate::vantage_hub;

static START_ERRORS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn start_errors() -> &'static Mutex<HashMap<String, String>> {
    START_ERRORS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Запомнить успешный старт хаба.
pub fn record_ok(id: &str) {
    start_errors().lock().remove(id);
}

/// Запомнить ошибку старта хаба (релиз без консоли).
pub fn record_err(id: &str, err: impl Into<String>) {
    start_errors().lock().insert(id.to_string(), err.into());
}

fn start_error(id: &str) -> Option<String> {
    start_errors().lock().get(id).cloned()
}

/// Строка диагностики одного хаба.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubDiagRow {
    /// Стабильный id (`ctrader`, `bybitfx`, …).
    pub id: String,
    /// Подпись в UI.
    pub title: String,
    /// Порт уже выделен, base URL известен.
    pub started: bool,
    /// Base URL хаба.
    pub base: Option<String>,
    /// URL health/probe.
    pub health_url: Option<String>,
    /// Ошибка `start_*_hub`, если была.
    pub start_error: Option<String>,
    /// Rust достучался до health (с учётом ожидаемых 400/401).
    pub probe_ok: bool,
    /// HTTP-статус probe.
    pub http_status: Option<u16>,
    /// Ошибка сети/таймаута Rust-probe.
    pub probe_error: Option<String>,
    /// Health JSON без токенов и секретов.
    pub health: Option<Value>,
}

/// Снимок всех хабов процесса.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubsDiag {
    /// Хабы в фиксированном порядке.
    pub hubs: Vec<HubDiagRow>,
}

struct HubSpec {
    id: &'static str,
    title: &'static str,
    base: Option<String>,
    health_url: Option<String>,
    /// Статусы, при которых хаб считается живым.
    alive_statuses: &'static [u16],
}

fn hub_specs() -> Vec<HubSpec> {
    let ctrader = ctrader_hub::ctrader_api_base();
    let bybitfx = bybitfx_hub::bybitfx_api_base();
    let vantage = vantage_hub::vantage_api_base();
    let metatrader = metatrader_hub::metatrader_api_base();
    let alor_trades = alor_trades_hub::alor_trades_api_base();
    let alor_md = alor_md_hub::alor_md_api_base();
    let cassandra = cassandra_hub::cassandra_api_base();
    let replay = replay::replay_api_base().map(|s| s.to_string());

    vec![
        HubSpec {
            id: "ctrader",
            title: "cTrader / FXPRO",
            health_url: ctrader.as_ref().map(|b| format!("{b}/ctrader/health")),
            base: ctrader,
            alive_statuses: &[200],
        },
        HubSpec {
            id: "bybitfx",
            title: "BybitFX",
            health_url: bybitfx.as_ref().map(|b| format!("{b}/health")),
            base: bybitfx,
            alive_statuses: &[200],
        },
        HubSpec {
            id: "metatrader",
            title: "MetaTrader",
            health_url: metatrader.as_ref().map(|b| format!("{b}/health")),
            base: metatrader,
            alive_statuses: &[200],
        },
        HubSpec {
            id: "vantage",
            title: "Vantage",
            health_url: vantage.as_ref().map(|b| format!("{b}/health")),
            base: vantage,
            alive_statuses: &[200],
        },
        HubSpec {
            id: "alor_trades",
            title: "Alor сделки",
            health_url: alor_trades.as_ref().map(|b| format!("{b}/health")),
            base: alor_trades,
            alive_statuses: &[200],
        },
        HubSpec {
            id: "alor_md",
            title: "Alor MD",
            health_url: alor_md.as_ref().map(|b| format!("{b}/alor-md")),
            base: alor_md,
            alive_statuses: &[200, 400, 401, 404],
        },
        HubSpec {
            id: "cassandra",
            title: "Cassandra",
            health_url: cassandra.as_ref().map(|b| format!("{b}/health")),
            base: cassandra,
            alive_statuses: &[200, 401],
        },
        HubSpec {
            id: "replay",
            title: "Replay",
            health_url: replay.as_ref().map(|b| format!("{b}/health")),
            base: replay,
            alive_statuses: &[200],
        },
    ]
}

fn is_secret_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    k.contains("token")
        || k.contains("password")
        || k.contains("secret")
        || k.contains("authorization")
}

/// Убрать токены из health JSON.
pub fn sanitize_health(value: Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut out = Map::new();
            for (k, v) in map {
                if is_secret_key(&k) {
                    continue;
                }
                out.insert(k, sanitize_health(v));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.into_iter().map(sanitize_health).collect()),
        other => other,
    }
}

async fn probe_hub(client: &reqwest::Client, spec: HubSpec) -> HubDiagRow {
    let started = spec.base.is_some();
    let start_error = start_error(spec.id);
    let Some(health_url) = spec.health_url.clone() else {
        return HubDiagRow {
            id: spec.id.into(),
            title: spec.title.into(),
            started,
            base: spec.base,
            health_url: None,
            start_error,
            probe_ok: false,
            http_status: None,
            probe_error: if started {
                None
            } else {
                Some("хаб ещё не запущен".into())
            },
            health: None,
        };
    };

    match client.get(&health_url).send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            let health = serde_json::from_str::<Value>(&body)
                .ok()
                .map(sanitize_health);
            let probe_ok = spec.alive_statuses.contains(&status);
            HubDiagRow {
                id: spec.id.into(),
                title: spec.title.into(),
                started: true,
                base: spec.base,
                health_url: Some(health_url),
                start_error,
                probe_ok,
                http_status: Some(status),
                probe_error: if probe_ok {
                    None
                } else {
                    Some(format!("HTTP {status}"))
                },
                health,
            }
        }
        Err(err) => HubDiagRow {
            id: spec.id.into(),
            title: spec.title.into(),
            started: true,
            base: spec.base,
            health_url: Some(health_url),
            start_error,
            probe_ok: false,
            http_status: None,
            probe_error: Some(err.to_string()),
            health: None,
        },
    }
}

/// Опросить все локальные хабы из Rust (без WebView).
pub async fn diagnose_hubs() -> Result<HubsDiag, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(3))
        .no_proxy()
        .build()
        .map_err(|e| format!("HTTP-клиент диагностики: {e}"))?;

    let specs = hub_specs();
    let mut handles = Vec::with_capacity(specs.len());
    for spec in specs {
        let client = client.clone();
        handles.push(tokio::spawn(async move { probe_hub(&client, spec).await }));
    }

    let mut hubs = Vec::with_capacity(handles.len());
    for handle in handles {
        hubs.push(handle.await.map_err(|e| format!("probe join: {e}"))?);
    }
    Ok(HubsDiag { hubs })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sanitize_убирает_токены() {
        let raw = json!({
            "ready": true,
            "userToken": "secret-a",
            "tradeToken": "secret-b",
            "nested": { "refreshToken": "x", "loggedIn": true }
        });
        let clean = sanitize_health(raw);
        assert_eq!(clean["ready"], true);
        assert!(clean.get("userToken").is_none());
        assert!(clean.get("tradeToken").is_none());
        assert!(clean["nested"].get("refreshToken").is_none());
        assert_eq!(clean["nested"]["loggedIn"], true);
    }
}
