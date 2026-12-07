//! Persistent state on disk for Nephilim host metadata and historical telemetry.
//!
//! `hostnames.json`  MAC -> last known resolved hostname cache
//! `history.jsonl`   append-only scan/action event log

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use once_cell::sync::Lazy;

const MAX_HISTORY_LINES: usize = 2000;
const COMPACT_TRIGGER_BYTES: u64 = 512 * 1024;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
static HISTORY_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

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

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("state");
    let tmp_path = path.with_file_name(format!("{file_name}.{}.{seq}.tmp", std::process::id()));

    let write_res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp_path)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(e.to_string());
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        // On Windows, a transient AV/indexer lock can cause rename to fail briefly.
        let mut moved = false;
        for _ in 0..3 {
            std::thread::sleep(std::time::Duration::from_millis(10));
            if fs::rename(&tmp_path, path).is_ok() {
                moved = true;
                break;
            }
        }
        if !moved {
            let _ = fs::remove_file(&tmp_path);
            return Err(err.to_string());
        }
    }
    Ok(())
}

fn save_hostnames(map: &HashMap<String, String>) -> Result<(), String> {
    save_hostnames_to(&DIR.join("hostnames.json"), map)
}

pub(crate) fn save_hostnames_to(
    path: &Path,
    map: &HashMap<String, String>,
) -> Result<(), String> {
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    atomic_write(path, json.as_bytes())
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
    append_history_to(
        &DIR.join("history.jsonl"),
        &entry,
        MAX_HISTORY_LINES,
        COMPACT_TRIGGER_BYTES,
    );
}

pub(crate) fn append_history_to(
    path: &Path,
    entry: &HistoryEntry,
    max_lines: usize,
    compact_trigger_bytes: u64,
) {
    let Ok(mut line) = serde_json::to_string(entry) else {
        return;
    };
    line.push('\n');

    let _guard = HISTORY_LOCK.lock();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = f.write_all(line.as_bytes());
    }

    if max_lines > 0 {
        let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if size > compact_trigger_bytes {
            compact_history_locked(path, max_lines);
        }
    }
}

fn compact_history_locked(path: &Path, max_lines: usize) {
    let Ok(text) = fs::read_to_string(path) else {
        return;
    };
    let valid_lines: Vec<&str> = text
        .lines()
        .filter(|l| serde_json::from_str::<HistoryEntry>(l).is_ok())
        .collect();
    if valid_lines.len() <= max_lines {
        return;
    }
    let start = valid_lines.len() - max_lines;
    let mut rebuilt = valid_lines[start..].join("\n");
    rebuilt.push('\n');
    let _ = atomic_write(path, rebuilt.as_bytes());
}

pub fn read_history(limit: usize) -> Vec<HistoryEntry> {
    read_history_from(&DIR.join("history.jsonl"), limit)
}

pub(crate) fn read_history_from(path: &Path, limit: usize) -> Vec<HistoryEntry> {
    if limit == 0 {
        return Vec::new();
    }
    let _guard = HISTORY_LOCK.lock();
    let Ok(text) = fs::read_to_string(path) else {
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

/// ISO-8601 UTC timestamp without pulling in a date crate.
pub fn now_iso() -> String {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::thread;

    fn temp_test_dir(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "nephilim_store_test_{}_{}_{}",
            label,
            std::process::id(),
            nanos
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn save_hostnames_to_atomically_overwrites_without_leaving_temp_files() {
        let dir = temp_test_dir("atomic");
        let path = dir.join("hostnames.json");

        let mut map = HashMap::new();
        map.insert("AA:BB:CC:DD:EE:01".to_string(), "phone-one".to_string());
        save_hostnames_to(&path, &map).unwrap();

        map.insert("AA:BB:CC:DD:EE:02".to_string(), "laptop-two".to_string());
        save_hostnames_to(&path, &map).unwrap();

        let loaded: HashMap<String, String> =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(loaded, map);

        // No leftover .tmp files in the directory.
        let entries: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries, vec!["hostnames.json".to_string()]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn history_append_and_read_are_thread_safe_and_bounded() {
        let dir = temp_test_dir("history");
        let path = Arc::new(dir.join("history.jsonl"));

        let mut handles = Vec::new();
        for t in 0..4 {
            let p = Arc::clone(&path);
            handles.push(thread::spawn(move || {
                for i in 0..15 {
                    let entry = HistoryEntry {
                        ts: now_iso(),
                        kind: "speed".into(),
                        mac: format!("AA:BB:CC:DD:{t:02X}:{i:02X}"),
                        ip: format!("192.168.1.{}", 10 + i),
                        detail: format!("t{t}-i{i}"),
                    };
                    append_history_to(&p, &entry, 20, 1024);
                }
            }));
        }
        for h in handles {
            h.join().unwrap();
        }

        // File must have been compacted to <= 20 lines and every line must be valid JSON.
        let raw = fs::read_to_string(&*path).unwrap();
        let lines: Vec<&str> = raw.lines().collect();
        assert!(
            lines.len() <= 20,
            "expected <= 20 lines after compaction, got {}",
            lines.len()
        );
        assert!(lines.len() >= 10, "compaction dropped too many lines: {}", lines.len());
        for line in &lines {
            assert!(
                serde_json::from_str::<HistoryEntry>(line).is_ok(),
                "corrupted JSONL line: {line}"
            );
        }

        // read_history_from returns newest first and respects limit (including 0).
        assert!(read_history_from(&path, 0).is_empty());
        let recent = read_history_from(&path, 5);
        assert_eq!(recent.len(), 5);
        let last_line: HistoryEntry = serde_json::from_str(lines.last().unwrap()).unwrap();
        assert_eq!(recent[0].detail, last_line.detail);

        let _ = fs::remove_dir_all(&dir);
    }
}
