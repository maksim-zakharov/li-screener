//! Маппинг Alor ↔ qscalp тикеров (порт internal/qscalp/symbols.go).

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

fn month_code_by_number() -> &'static HashMap<u32, char> {
    static MAP: OnceLock<HashMap<u32, char>> = OnceLock::new();
    MAP.get_or_init(|| {
        HashMap::from([
            (1, 'F'),
            (2, 'G'),
            (3, 'H'),
            (4, 'J'),
            (5, 'K'),
            (6, 'M'),
            (7, 'N'),
            (8, 'Q'),
            (9, 'U'),
            (10, 'V'),
            (11, 'X'),
            (12, 'Z'),
        ])
    })
}

fn month_number_by_code() -> &'static HashMap<char, u32> {
    static MAP: OnceLock<HashMap<char, u32>> = OnceLock::new();
    MAP.get_or_init(|| {
        HashMap::from([
            ('F', 1),
            ('G', 2),
            ('H', 3),
            ('J', 4),
            ('K', 5),
            ('M', 6),
            ('N', 7),
            ('Q', 8),
            ('U', 9),
            ('V', 10),
            ('X', 11),
            ('Z', 12),
        ])
    })
}

fn alor_root_to_qscalp() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        HashMap::from([
            ("SI", "Si"),
            ("EU", "Eu"),
            ("CNY", "CR"),
            ("GOLD", "GD"),
            ("SILV", "SV"),
            ("PLD", "PD"),
            ("PLT", "PT"),
            ("UCNY", "UC"),
            ("MIX", "MX"),
            ("MXI", "MM"),
            ("RTS", "RI"),
            ("BR", "BR"),
            ("NG", "NG"),
            ("ED", "ED"),
            ("ALRS", "AL"),
            ("GAZR", "GZ"),
            ("SBRF", "SR"),
            ("VTBR", "VB"),
            ("LKOH", "LK"),
            ("ROSN", "RN"),
            ("GMKN", "GK"),
            ("MGNT", "MN"),
            ("PLZL", "PZ"),
            ("YDEX", "YX"),
            ("TATN", "TT"),
            ("SNGR", "SN"),
            ("HYDR", "HY"),
            ("FEES", "FS"),
            ("IRAO", "IR"),
            ("MTLR", "MT"),
            ("NLMK", "NM"),
            ("CHMF", "CH"),
            ("MOEX", "ME"),
            ("AFKS", "AK"),
            ("AFLT", "AF"),
            ("PIKK", "PI"),
            ("MAGN", "MG"),
            ("RTKM", "RT"),
            ("TRNFP", "TN"),
            ("PHOR", "PH"),
            ("FLOT", "FL"),
            ("POSI", "PS"),
            ("VKCO", "VK"),
            ("SPBE", "SP"),
            ("WUSH", "WU"),
            ("SMLT", "SM"),
            ("GLDRUBF", "GD"),
        ])
    })
}

fn qscalp_root_to_alor() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        let mut out: HashMap<&'static str, &'static str> = HashMap::new();
        for (&alor, &qs) in alor_root_to_qscalp() {
            if let Some(prev) = out.get(qs) {
                if prev.len() >= alor.len() {
                    continue;
                }
            }
            out.insert(qs, alor);
        }
        out.insert("GD", "GOLD");
        out.insert("SV", "SILV");
        out.insert("PD", "PLD");
        out.insert("PT", "PLT");
        out.insert("CR", "CNY");
        out.insert("UC", "UCNY");
        out.insert("MX", "MIX");
        out.insert("MM", "MXI");
        out.insert("RI", "RTS");
        out.insert("Si", "SI");
        out.insert("Eu", "EU");
        out
    })
}

fn identity_symbols() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        HashSet::from([
            "CNYRUB_TOM",
            "CNYRUB_TOD",
            "CNY000000TOD",
            "CNYRUBTODTOM",
            "USDRUB_TOM",
            "USDRUB_TOD",
            "EURRUB_TOM",
            "EURRUB_TOD",
            "EURUSD_TOM",
            "GLDRUB_TOM",
            "SLVRUB_TOM",
            "AMDRUB_TOM",
            "BYNRUB_TOM",
            "BYNRUB_TOD",
        ])
    })
}

/// Alor-тикер → имя файла на erinrv.
pub fn to_qscalp_name(alor_symbol: &str) -> Result<String, String> {
    let symbol = alor_symbol.trim();
    if symbol.is_empty() {
        return Err("пустой symbol".into());
    }
    if identity_symbols().contains(symbol) {
        return Ok(symbol.to_string());
    }
    let upper = symbol.to_ascii_uppercase();
    if identity_symbols().contains(upper.as_str()) {
        return Ok(upper);
    }
    if looks_like_qscalp_future(symbol) {
        return Ok(symbol.to_string());
    }
    if let Some((root, month, year)) = parse_alor_future(symbol) {
        let qs_root = alor_root_to_qscalp()
            .get(root.to_ascii_uppercase().as_str())
            .map(|s| (*s).to_string())
            .unwrap_or_else(|| title_root(&root));
        let code = month_code_by_number()
            .get(&month)
            .copied()
            .ok_or_else(|| format!("неизвестный месяц {month} в {symbol}"))?;
        let year_digit = year % 10;
        return Ok(format!("{qs_root}{code}{year_digit}"));
    }
    Ok(symbol.to_string())
}

/// qscalp-имя → Alor с уточнением года по дню архива.
pub fn to_alor_name_with_day(qscalp_name: &str, day: &str) -> String {
    let name = qscalp_name.trim();
    if name.is_empty() {
        return name.to_string();
    }
    if identity_symbols().contains(name) {
        return name.to_string();
    }
    let Some((root, month_code, year_digit)) = parse_qscalp_future(name) else {
        return name.to_string();
    };
    let mut day_year: i32 = 2026;
    if day.len() >= 4 {
        if let Ok(y) = day[..4].parse::<i32>() {
            day_year = y;
        }
    }
    let century_base = (day_year / 10) * 10;
    let mut year = century_base + year_digit as i32;
    if year > day_year + 2 {
        year -= 10;
    }
    if year < day_year - 8 {
        year += 10;
    }
    let alor_root = qscalp_root_to_alor()
        .get(root.as_str())
        .copied()
        .unwrap_or_else(|| {
            // leak-free: uppercase owned then boxed — just return owned string path
            ""
        });
    let alor_root = if alor_root.is_empty() {
        root.to_ascii_uppercase()
    } else {
        alor_root.to_string()
    };
    let month = month_number_by_code()
        .get(&month_code)
        .copied()
        .unwrap_or(1);
    format!("{alor_root}-{month:02}.{:02}", year % 100)
}

fn parse_alor_future(symbol: &str) -> Option<(String, u32, i32)> {
    let parts: Vec<&str> = symbol.split('-').collect();
    if parts.len() != 2 {
        return None;
    }
    let root = parts[0].to_string();
    let my: Vec<&str> = parts[1].split('.').collect();
    if my.len() != 2 {
        return None;
    }
    let month: u32 = my[0].parse().ok()?;
    let mut year: i32 = my[1].parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    if year < 100 {
        year += 2000;
    }
    Some((root, month, year))
}

fn parse_qscalp_future(name: &str) -> Option<(String, char, u32)> {
    let bytes = name.as_bytes();
    if bytes.len() < 3 {
        return None;
    }
    let last = bytes[bytes.len() - 1];
    if !last.is_ascii_digit() {
        return None;
    }
    let month_code = bytes[bytes.len() - 2] as char;
    if !month_number_by_code().contains_key(&month_code) {
        return None;
    }
    let root = &name[..name.len() - 2];
    if root.is_empty() {
        return None;
    }
    Some((root.to_string(), month_code, (last - b'0') as u32))
}

fn looks_like_qscalp_future(name: &str) -> bool {
    parse_qscalp_future(name).is_some()
}

fn title_root(root: &str) -> String {
    let lower = root.to_ascii_lowercase();
    let mut chars = lower.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => root.to_string(),
    }
}
