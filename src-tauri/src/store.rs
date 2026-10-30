//! Persistent state on disk for Nephilim host metadata and historical telemetry.
//!
//! `hostnames.json`  MAC -> last known resolved hostname cache
//! `history.jsonl`   append-only scan/action event log

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;

use once_cell::sync::Lazy;

static DIR: Lazy<PathBuf> = Lazy::new(|| {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let dir = base.join("Nephilim");
    let _ = fs::create_dir_all(&dir);
    dir
});

static HOSTNAMES: Lazy<Mutex<HashMap<String, String>>> = Lazy::new(|| {
    let path = DIR.join("hostnames.json");
    let map = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    Mutex::new(map)
});

pub fn data_dir() -> PathBuf {
    DIR.clone()
}

pub fn remember_hostname(mac: &str, hostname: &str) {
    if hostname.is_empty() {
        return;
    }
    let mut map = HOSTNAMES.lock();
    let key = mac.to_uppercase();
    if map.get(&key).map(|v| v.as_str()) != Some(hostname) {
        map.insert(key, hostname.to_string());
        let _ = save_hostnames(&map);
    }
}

pub fn cached_hostname(mac: &str) -> Option<String> {
    HOSTNAMES.lock().get(&mac.to_uppercase()).cloned()
}

fn save_hostnames(map: &HashMap<String, String>) -> Result<(), String> {
    let path = DIR.join("hostnames.json");
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize, Clone)]
pub struct HistoryEntry {
    pub ts: String,
    pub kind: String,
    pub mac: String,
    pub ip: String,
    pub detail: String,
}

pub fn log_event(kind: &str, mac: &str, ip: &str, detail: &str) {
    let entry = HistoryEntry {
        ts: now_iso(),
        kind: kind.to_string(),
        mac: mac.to_string(),
        ip: ip.to_string(),
        detail: detail.to_string(),
    };
    if let Ok(mut line) = serde_json::to_string(&entry) {
        line.push('\n');
        if let Ok(mut f) = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(DIR.join("history.jsonl"))
        {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

pub fn read_history(limit: usize) -> Vec<HistoryEntry> {
    let Ok(text) = fs::read_to_string(DIR.join("history.jsonl")) else {
        return Vec::new();
    };
    let mut out: Vec<HistoryEntry> = text
        .lines()
        .filter_map(|l| serde_json::from_str::<HistoryEntry>(l).ok())
        .collect();
    if out.len() > limit {
        out = out.split_off(out.len() - limit);
    }
    out.reverse();
    out
}

/// ISO-8601 local timestamp without pulling in a date crate.
pub fn now_iso() -> String {
    #[cfg(windows)]
    {
        use std::time::{SystemTime, UNIX_EPOCH};
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        // Convert epoch seconds to a civil date (UTC) with the standard algorithm.
        let days = (secs / 86_400) as i64;
        let rem = secs % 86_400;
        let (y, m, d) = civil_from_days(days);
        format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
            y,
            m,
            d,
            rem / 3600,
            (rem % 3600) / 60,
            rem % 60
        )
    }
    #[cfg(not(windows))]
    {
        String::new()
    }
}

/// Howard Hinnant's `civil_from_days`.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}
