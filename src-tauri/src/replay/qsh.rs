//! Парсер QScalp History (.qsh) — порт replay-service/internal/qsh.

use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use flate2::read::GzDecoder;
use std::collections::HashMap;
use std::io::{self, Read};
use std::path::Path;

const SIGNATURE: &[u8] = b"QScalp History Data";
const UNIX_EPOCH_TICKS: i64 = 621_355_968_000_000_000;
const TICKS_PER_SECOND: i64 = 10_000_000;
const MS_YEAR1_TO_UNIX: i64 = 62_135_596_800_000;
const MSK_OFFSET_SECS: i32 = 3 * 3600;

const STREAM_QUOTES: u8 = 0x10;
const STREAM_DEALS: u8 = 0x20;

const DEAL_FLAG_TIMESTAMP: u8 = 1 << 2;
const DEAL_FLAG_DEAL_ID: u8 = 1 << 3;
const DEAL_FLAG_ORDER_ID: u8 = 1 << 4;
const DEAL_FLAG_PRICE: u8 = 1 << 5;
const DEAL_FLAG_AMOUNT: u8 = 1 << 6;
const DEAL_FLAG_OI: u8 = 1 << 7;

/// Заголовок qsh v4.
#[derive(Debug, Clone)]
pub struct Header {
    /// Тип потока
    pub stream: u8,
    /// Код инструмента
    pub instrument: String,
    /// Время записи (.NET ticks)
    pub recording_time_ticks: i64,
}

/// Сделка.
#[derive(Debug, Clone)]
pub struct Deal {
    /// UTC
    pub time: DateTime<Utc>,
    /// ID
    pub id: i64,
    /// Цена
    pub price: f64,
    /// Объём
    pub qty: f64,
    /// buy|sell
    pub side: String,
}

/// Уровень стакана.
#[derive(Debug, Clone)]
pub struct BookLevel {
    /// Цена
    pub price: f64,
    /// Объём
    pub volume: f64,
}

/// Снимок стакана.
#[derive(Debug, Clone)]
pub struct QuotesSnapshot {
    /// UTC
    pub time: DateTime<Utc>,
    /// Bids best first
    pub bids: Vec<BookLevel>,
    /// Asks best first
    pub asks: Vec<BookLevel>,
}

/// Бинарный ридер после gzip.
struct Reader {
    data: Vec<u8>,
    pos: usize,
}

impl Reader {
    fn open_bytes(raw: &[u8]) -> Result<(Self, Header), String> {
        let mut gz = GzDecoder::new(raw);
        let mut data = Vec::new();
        gz.read_to_end(&mut data)
            .map_err(|e| format!("gzip: {e}"))?;
        let mut r = Self { data, pos: 0 };
        let header = r.read_header()?;
        Ok((r, header))
    }

    fn eof(&self) -> bool {
        self.pos >= self.data.len()
    }

    fn remaining(&self) -> usize {
        self.data.len().saturating_sub(self.pos)
    }

    fn byte(&mut self) -> Result<u8, io::Error> {
        if self.eof() {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof"));
        }
        let b = self.data[self.pos];
        self.pos += 1;
        Ok(b)
    }

    fn consume(&mut self, n: usize) -> Result<&[u8], io::Error> {
        if self.remaining() < n {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof"));
        }
        let start = self.pos;
        self.pos += n;
        Ok(&self.data[start..self.pos])
    }

    fn u64_le(&mut self) -> Result<u64, io::Error> {
        let buf = self.consume(8)?;
        Ok(u64::from_le_bytes(buf.try_into().unwrap()))
    }

    fn i64_le(&mut self) -> Result<i64, io::Error> {
        Ok(self.u64_le()? as i64)
    }

    fn uleb(&mut self) -> Result<u64, io::Error> {
        let mut result: u64 = 0;
        let mut shift: u32 = 0;
        loop {
            let b = self.byte()?;
            result |= u64::from(b & 0x7f) << shift;
            if b & 0x80 == 0 {
                return Ok(result);
            }
            shift += 7;
            if shift > 63 {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "uleb overflow"));
            }
        }
    }

    fn leb(&mut self) -> Result<i64, io::Error> {
        let mut result: i64 = 0;
        let mut shift: u32 = 0;
        loop {
            let b = self.byte()?;
            result |= i64::from(b & 0x7f) << shift;
            shift += 7;
            if b & 0x80 == 0 {
                if shift < 64 && (b & 0x40) != 0 {
                    result |= -1i64 << shift;
                }
                return Ok(result);
            }
            if shift > 63 {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "leb overflow"));
            }
        }
    }

    fn growing(&mut self) -> Result<i64, io::Error> {
        let x = self.uleb()?;
        if x == 268_435_455 {
            return self.leb();
        }
        Ok(x as i64)
    }

    fn string(&mut self) -> Result<String, io::Error> {
        let n = self.leb()?;
        if n < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("отрицательная длина строки: {n}"),
            ));
        }
        let buf = self.consume(n as usize)?;
        Ok(String::from_utf8_lossy(buf).into_owned())
    }

    fn read_header(&mut self) -> Result<Header, String> {
        let sig = self.consume(SIGNATURE.len()).map_err(|e| e.to_string())?;
        if sig != SIGNATURE {
            return Err("неверная сигнатура qsh".into());
        }
        let version = self.byte().map_err(|e| e.to_string())?;
        if version != 4 {
            return Err(format!("неподдерживаемая версия qsh: {version}"));
        }
        let _recorder = self.string().map_err(|e| e.to_string())?;
        let _comment = self.string().map_err(|e| e.to_string())?;
        let recording_time_ticks = self.i64_le().map_err(|e| e.to_string())?;
        let stream_count = self.byte().map_err(|e| e.to_string())?;
        if stream_count != 1 {
            return Err(format!("ожидается 1 поток, получено {stream_count}"));
        }
        let stream = self.byte().map_err(|e| e.to_string())?;
        let instrument = self.string().map_err(|e| e.to_string())?;
        Ok(Header {
            stream,
            instrument,
            recording_time_ticks,
        })
    }
}

/// Открыть gzip-сжатый qsh с диска.
pub fn open_file(path: &Path) -> Result<(ReaderHandle, Header), String> {
    let raw = std::fs::read(path).map_err(|e| format!("чтение {}: {e}", path.display()))?;
    let (reader, header) = Reader::open_bytes(&raw)?;
    Ok((ReaderHandle(reader), header))
}

/// Обёртка ридера для публичного API.
pub struct ReaderHandle(Reader);

/// Шаг цены из кода инструмента TRANSAQ:SiZ6:FUT:1:1.
pub fn parse_tick_size(instrument_code: &str, fallback: f64) -> f64 {
    let parts: Vec<&str> = instrument_code.split(':').collect();
    if parts.len() >= 5 {
        if let Ok(v) = parts[parts.len() - 1].parse::<f64>() {
            if v > 0.0 {
                return v;
            }
        }
    }
    if fallback > 0.0 {
        fallback
    } else {
        1.0
    }
}

fn time_from_dotnet_ticks(ticks: i64) -> DateTime<Utc> {
    if ticks < UNIX_EPOCH_TICKS {
        return DateTime::<Utc>::UNIX_EPOCH;
    }
    let delta = ticks - UNIX_EPOCH_TICKS;
    let sec = delta / TICKS_PER_SECOND;
    let nsec = (delta % TICKS_PER_SECOND) * 100;
    DateTime::<Utc>::from_timestamp(sec, nsec as u32).unwrap_or(DateTime::<Utc>::UNIX_EPOCH)
}

fn msk_fixed() -> chrono::FixedOffset {
    chrono::FixedOffset::east_opt(MSK_OFFSET_SECS).unwrap()
}

/// ms с 0001-01-01 → UTC (компоненты как MSK wall).
fn time_from_year1_millis(ms: i64) -> DateTime<Utc> {
    let unix_ms = ms - MS_YEAR1_TO_UNIX;
    let utc_wall =
        DateTime::<Utc>::from_timestamp_millis(unix_ms).unwrap_or(DateTime::<Utc>::UNIX_EPOCH);
    let naive = NaiveDateTime::new(utc_wall.date_naive(), utc_wall.time());
    msk_fixed()
        .from_local_datetime(&naive)
        .single()
        .map(|dt| dt.with_timezone(&Utc))
        .unwrap_or(utc_wall)
}

/// UTC → ms year1 по московским компонентам.
fn year1_millis_from_time(t: DateTime<Utc>) -> i64 {
    let local = t.with_timezone(&msk_fixed());
    let wall = NaiveDateTime::new(local.date_naive(), local.time());
    let wall_utc = DateTime::<Utc>::from_naive_utc_and_offset(wall, Utc);
    wall_utc.timestamp_millis() + MS_YEAR1_TO_UNIX
}

/// Читает все сделки из Deals-потока.
pub fn read_deals(handle: &mut ReaderHandle, header: &Header) -> Result<Vec<Deal>, String> {
    if header.stream != STREAM_DEALS {
        return Err(format!("ожидается поток Deals, получено {}", header.stream));
    }
    let r = &mut handle.0;
    let tick = parse_tick_size(&header.instrument, 1.0);
    let mut frame_ms = year1_millis_from_time(time_from_dotnet_ticks(header.recording_time_ticks));
    let mut prev_timestamp: i64 = 0;
    let mut prev_deal_id: i64 = 0;
    let mut prev_order_id: i64 = 0;
    let mut prev_price: i64 = 0;
    let mut prev_amount: i64 = 0;
    let mut prev_oi: i64 = 0;
    let mut out = Vec::new();

    while !r.eof() {
        let delta = match r.growing() {
            Ok(v) => v,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        };
        frame_ms += delta;
        let flags = match r.byte() {
            Ok(v) => v,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        };
        if flags & DEAL_FLAG_TIMESTAMP != 0 {
            prev_timestamp += r.growing().map_err(|e| e.to_string())?;
        }
        if flags & DEAL_FLAG_DEAL_ID != 0 {
            prev_deal_id += r.growing().map_err(|e| e.to_string())?;
        }
        if flags & DEAL_FLAG_ORDER_ID != 0 {
            prev_order_id += r.leb().map_err(|e| e.to_string())?;
        }
        if flags & DEAL_FLAG_PRICE != 0 {
            prev_price += r.leb().map_err(|e| e.to_string())?;
        }
        if flags & DEAL_FLAG_AMOUNT != 0 {
            prev_amount = r.leb().map_err(|e| e.to_string())?;
        }
        if flags & DEAL_FLAG_OI != 0 {
            prev_oi += r.leb().map_err(|e| e.to_string())?;
        }
        let side = match flags & 0x03 {
            1 => "buy",
            2 => "sell",
            _ => continue,
        };
        let mut ts_ms = prev_timestamp;
        if ts_ms == 0 {
            ts_ms = frame_ms;
        }
        let _ = prev_order_id;
        let _ = prev_oi;
        out.push(Deal {
            time: time_from_year1_millis(ts_ms),
            id: prev_deal_id,
            price: prev_price as f64 * tick,
            qty: prev_amount as f64,
            side: side.to_string(),
        });
    }
    Ok(out)
}

/// Читает снимки стакана; depth — макс. уровней (0 = все).
pub fn read_quotes(
    handle: &mut ReaderHandle,
    header: &Header,
    depth: usize,
) -> Result<Vec<QuotesSnapshot>, String> {
    if header.stream != STREAM_QUOTES {
        return Err(format!(
            "ожидается поток Quotes, получено {}",
            header.stream
        ));
    }
    let r = &mut handle.0;
    let tick = parse_tick_size(&header.instrument, 1.0);
    let mut book: HashMap<i64, i64> = HashMap::new();
    let mut key: i64 = 0;
    let mut frame_ms = year1_millis_from_time(time_from_dotnet_ticks(header.recording_time_ticks));
    let mut out = Vec::with_capacity(65_536);

    while !r.eof() {
        let delta = match r.growing() {
            Ok(v) => v,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        };
        frame_ms += delta;
        let nrows = match r.leb() {
            Ok(v) => v,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        };
        if nrows < 0 {
            return Err(format!("nrows={nrows}"));
        }
        for _ in 0..nrows {
            key += r.leb().map_err(|e| e.to_string())?;
            let vol = r.leb().map_err(|e| e.to_string())?;
            if vol == 0 {
                book.remove(&key);
            } else {
                book.insert(key, vol);
            }
        }
        let (bids, asks) = materialize_book(&book, tick, depth);
        if bids.is_empty() && asks.is_empty() {
            continue;
        }
        out.push(QuotesSnapshot {
            time: time_from_year1_millis(frame_ms),
            bids,
            asks,
        });
    }
    Ok(out)
}

fn materialize_book(
    book: &HashMap<i64, i64>,
    tick: f64,
    depth: usize,
) -> (Vec<BookLevel>, Vec<BookLevel>) {
    let mut bids = Vec::with_capacity(32);
    let mut asks = Vec::with_capacity(32);
    for (&price_ticks, &volume) in book {
        if volume == 0 {
            continue;
        }
        let price = price_ticks as f64 * tick;
        if volume < 0 {
            bids.push(BookLevel {
                price,
                volume: (-volume) as f64,
            });
        } else {
            asks.push(BookLevel {
                price,
                volume: volume as f64,
            });
        }
    }
    bids.sort_by(|a, b| {
        b.price
            .partial_cmp(&a.price)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    asks.sort_by(|a, b| {
        a.price
            .partial_cmp(&b.price)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    if depth > 0 {
        if bids.len() > depth {
            bids.truncate(depth);
        }
        if asks.len() > depth {
            asks.truncate(depth);
        }
    }
    (bids, asks)
}
