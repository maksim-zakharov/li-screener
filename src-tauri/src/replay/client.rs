//! HTTP-клиент erinrv.qscalp.ru + локальный кэш .qsh.

use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

fn day_href_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)href="(/)?(\d{4}-\d{2}-\d{2})/"#).unwrap())
}

fn file_href_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)href="[^"]*?/([^"/]+\.(?:Deals|Quotes|AuxInfo)\.qsh)""#).unwrap()
    })
}

/// Файл на erinrv за день.
#[derive(Debug, Clone)]
pub struct RemoteFile {
    /// Имя файла
    pub name: String,
    /// Тикер qscalp
    pub ticker: String,
    /// Deals|Quotes|AuxInfo
    pub kind: String,
    /// YYYY-MM-DD
    pub day: String,
}

struct DayListing {
    at: Instant,
    files: Vec<RemoteFile>,
}

/// Клиент архива.
pub struct Client {
    base_url: String,
    cache_dir: PathBuf,
    http: reqwest::Client,
    dates: Mutex<(Vec<String>, Option<Instant>)>,
    dates_ttl: Duration,
    day_cache: Mutex<HashMap<String, DayListing>>,
    day_ttl: Duration,
}

impl Client {
    /// Создаёт клиент.
    pub fn new(base_url: &str, cache_dir: PathBuf) -> Result<Self, String> {
        let base = base_url.trim().trim_end_matches('/').to_string();
        let base = if base.is_empty() {
            "https://erinrv.qscalp.ru".to_string()
        } else {
            base
        };
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .danger_accept_invalid_certs(true)
            .build()
            .map_err(|e| format!("HTTP-клиент qscalp: {e}"))?;
        Ok(Self {
            base_url: base,
            cache_dir,
            http,
            dates: Mutex::new((Vec::new(), None)),
            dates_ttl: Duration::from_secs(30 * 60),
            day_cache: Mutex::new(HashMap::new()),
            day_ttl: Duration::from_secs(10 * 60),
        })
    }

    /// Путь кэша.
    pub fn cache_dir(&self) -> &Path {
        &self.cache_dir
    }

    /// YYYY-MM-DD с корня архива.
    pub async fn list_days(&self) -> Result<Vec<String>, String> {
        {
            let guard = self.dates.lock().map_err(|_| "dates lock")?;
            if let Some(at) = guard.1 {
                if at.elapsed() < self.dates_ttl && !guard.0.is_empty() {
                    return Ok(guard.0.clone());
                }
            }
        }
        let body = self.get(&format!("{}/", self.base_url)).await?;
        let mut seen = HashSet::new();
        let mut days = Vec::new();
        for caps in day_href_re().captures_iter(&body) {
            let day = caps.get(2).unwrap().as_str().to_string();
            if seen.insert(day.clone()) {
                days.push(day);
            }
        }
        days.sort();
        {
            let mut guard = self.dates.lock().map_err(|_| "dates lock")?;
            *guard = (days.clone(), Some(Instant::now()));
        }
        Ok(days)
    }

    /// Файлы за день.
    pub async fn list_day_files(&self, day: &str) -> Result<Vec<RemoteFile>, String> {
        let day = day.trim();
        if day.is_empty() {
            return Err("day обязателен".into());
        }
        {
            let guard = self.day_cache.lock().map_err(|_| "day lock")?;
            if let Some(cached) = guard.get(day) {
                if cached.at.elapsed() < self.day_ttl {
                    return Ok(cached.files.clone());
                }
            }
        }
        let body = self.get(&format!("{}/{}/", self.base_url, day)).await?;
        let mut seen = HashSet::new();
        let mut files = Vec::new();
        for caps in file_href_re().captures_iter(&body) {
            let name = caps.get(1).unwrap().as_str().to_string();
            if !seen.insert(name.clone()) {
                continue;
            }
            if let Some((ticker, kind)) = parse_qsh_file_name(&name, day) {
                files.push(RemoteFile {
                    name,
                    ticker,
                    kind,
                    day: day.to_string(),
                });
            }
        }
        files.sort_by(|a, b| a.name.cmp(&b.name));
        {
            let mut guard = self.day_cache.lock().map_err(|_| "day lock")?;
            guard.insert(
                day.to_string(),
                DayListing {
                    at: Instant::now(),
                    files: files.clone(),
                },
            );
        }
        Ok(files)
    }

    /// Тикеры с Deals+Quotes.
    pub async fn tickers_with_deals_and_quotes(&self, day: &str) -> Result<Vec<String>, String> {
        let files = self.list_day_files(day).await?;
        let mut has_deals = HashSet::new();
        let mut has_quotes = HashSet::new();
        for f in &files {
            match f.kind.as_str() {
                "Deals" => {
                    has_deals.insert(f.ticker.clone());
                }
                "Quotes" => {
                    has_quotes.insert(f.ticker.clone());
                }
                _ => {}
            }
        }
        let mut out: Vec<String> = has_deals
            .into_iter()
            .filter(|t| has_quotes.contains(t))
            .collect();
        out.sort();
        Ok(out)
    }

    /// Гарантирует локальные Deals+Quotes.
    pub async fn ensure_downloaded(
        &self,
        day: &str,
        qscalp_ticker: &str,
    ) -> Result<(PathBuf, PathBuf), String> {
        let day = day.trim();
        let qscalp_ticker = qscalp_ticker.trim();
        if day.is_empty() || qscalp_ticker.is_empty() {
            return Err("day и ticker обязательны".into());
        }
        let files = self.list_day_files(day).await?;
        let mut deals_name = None;
        let mut quotes_name = None;
        for f in &files {
            if f.day != day {
                continue;
            }
            if !f.ticker.eq_ignore_ascii_case(qscalp_ticker) {
                continue;
            }
            match f.kind.as_str() {
                "Deals" => deals_name = Some(f.name.clone()),
                "Quotes" => quotes_name = Some(f.name.clone()),
                _ => {}
            }
        }
        let (Some(deals_name), Some(quotes_name)) = (deals_name, quotes_name) else {
            return Err(format!(
                "для {qscalp_ticker} на {day} нет пары Deals+Quotes"
            ));
        };
        let deals_path = self.download_file(day, &deals_name).await?;
        let quotes_path = self.download_file(day, &quotes_name).await?;
        Ok((deals_path, quotes_path))
    }

    /// Пути кэша без загрузки.
    pub fn local_paths(&self, day: &str, qscalp_ticker: &str) -> (PathBuf, PathBuf) {
        let deals = self
            .cache_dir
            .join(day)
            .join(format!("{qscalp_ticker}.{day}.Deals.qsh"));
        let quotes = self
            .cache_dir
            .join(day)
            .join(format!("{qscalp_ticker}.{day}.Quotes.qsh"));
        (deals, quotes)
    }

    /// Оба файла уже на диске.
    pub fn has_local_pair(&self, day: &str, qscalp_ticker: &str) -> bool {
        let (deals, quotes) = self.local_paths(day, qscalp_ticker);
        file_non_empty(&deals) && file_non_empty(&quotes)
    }

    async fn download_file(&self, day: &str, file_name: &str) -> Result<PathBuf, String> {
        let dest_dir = self.cache_dir.join(day);
        std::fs::create_dir_all(&dest_dir)
            .map_err(|e| format!("mkdir {}: {e}", dest_dir.display()))?;
        let dest = dest_dir.join(file_name);
        if file_non_empty(&dest) {
            return Ok(dest);
        }
        let url = format!("{}/{}/{}", self.base_url, day, file_name);
        let tmp = dest.with_extension("qsh.partial");
        let bytes = self
            .http
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("скачивание {file_name}: {e}"))?
            .error_for_status()
            .map_err(|e| format!("скачивание {file_name}: {e}"))?
            .bytes()
            .await
            .map_err(|e| format!("тело {file_name}: {e}"))?;
        std::fs::write(&tmp, &bytes).map_err(|e| format!("запись partial: {e}"))?;
        std::fs::rename(&tmp, &dest).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("rename: {e}")
        })?;
        Ok(dest)
    }

    async fn get(&self, url: &str) -> Result<String, String> {
        let resp = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|e| format!("GET {url}: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GET {url}: HTTP {}", resp.status().as_u16()));
        }
        resp.text()
            .await
            .map_err(|e| format!("GET {url} body: {e}"))
    }
}

fn parse_qsh_file_name(name: &str, day: &str) -> Option<(String, String)> {
    let suffixes = [".Deals.qsh", ".Quotes.qsh", ".AuxInfo.qsh"];
    for suf in suffixes {
        if let Some(rest) = name.strip_suffix(suf) {
            let kind = suf
                .trim_start_matches('.')
                .trim_end_matches(".qsh")
                .to_string();
            let prefix = if let Some(p) = rest.strip_suffix(&format!(".{day}")) {
                p
            } else if let Some(idx) = rest.rfind('.') {
                &rest[..idx]
            } else {
                rest
            };
            if prefix.is_empty() {
                return None;
            }
            return Some((prefix.to_string(), kind));
        }
    }
    None
}

fn file_non_empty(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|m| m.len() > 0)
        .unwrap_or(false)
}
