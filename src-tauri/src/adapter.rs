//! Adapter enumeration through `GetAdaptersInfo` (IPHLPAPI), plus the mapping
//! from an adapter GUID to its Npcap device name (`\Device\NPF_{GUID}`).
//!
//! `GetAdaptersInfo` is used instead of `GetAdaptersAddresses` because its
//! layout has no unions, so it can be declared exactly without any SDK headers.

#![allow(dead_code)]

use std::collections::HashSet;
use std::ffi::{c_char, c_int, c_ulong};
use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::process::Command;

use crate::net::{is_unicast, is_zero, mac_to_string, Mac};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_ADAPTER_NAME: usize = 256;
const MAX_ADAPTER_DESCRIPTION: usize = 128;
const MAX_ADAPTER_ADDRESS: usize = 8;
const DEFAULT_LINK_SPEED_BPS: u64 = 100_000_000;
const MIN_LINK_SPEED_BPS: u64 = 10_000_000;
const MAX_LINK_SPEED_BPS: u64 = 10_000_000_000;

#[repr(C)]
struct IpAddrString {
    next: *mut IpAddrString,
    ip_address: [c_char; 16],
    ip_mask: [c_char; 16],
    context: c_ulong,
}

#[repr(C)]
struct IpAdapterInfo {
    next: *mut IpAdapterInfo,
    combo_index: c_ulong,
    adapter_name: [c_char; MAX_ADAPTER_NAME + 4],
    description: [c_char; MAX_ADAPTER_DESCRIPTION + 4],
    address_length: u32,
    address: [u8; MAX_ADAPTER_ADDRESS],
    index: c_ulong,
    type_: u32,
    dhcp_enabled: u32,
    current_ip_address: *mut IpAddrString,
    ip_address_list: IpAddrString,
    gateway_list: IpAddrString,
    dhcp_server: IpAddrString,
    have_wins: c_int,
    primary_wins_server: IpAddrString,
    secondary_wins_server: IpAddrString,
    lease_obtained: i64,
    lease_expires: i64,
}

fn ptr_within_buf<T>(ptr: *const T, buf_start: usize, buf_end: usize) -> bool {
    if ptr.is_null() {
        return false;
    }
    let addr = ptr as usize;
    let align = std::mem::align_of::<T>();
    let size = std::mem::size_of::<T>();
    addr % align == 0
        && addr >= buf_start
        && addr
            .checked_add(size)
            .is_some_and(|end| end <= buf_end)
}

#[repr(C)]
struct MibIfRow {
    name: [u16; 256],
    index: c_ulong,
    type_: c_ulong,
    mtu: c_ulong,
    speed: c_ulong,
    phys_addr_len: c_ulong,
    phys_addr: [u8; 8],
    admin_status: c_ulong,
    oper_status: c_ulong,
    last_change: c_ulong,
    in_octets: c_ulong,
    in_ucast_pkts: c_ulong,
    in_nucast_pkts: c_ulong,
    in_discards: c_ulong,
    in_errors: c_ulong,
    in_unknown_protos: c_ulong,
    out_octets: c_ulong,
    out_ucast_pkts: c_ulong,
    out_nucast_pkts: c_ulong,
    out_discards: c_ulong,
    out_errors: c_ulong,
    out_qlen: c_ulong,
    descr_len: c_ulong,
    descr: [u8; 256],
}

#[link(name = "iphlpapi")]
extern "system" {
    fn GetAdaptersInfo(adapter_info: *mut u8, size: *mut c_ulong) -> c_ulong;
    fn GetIfEntry(if_row: *mut MibIfRow) -> c_ulong;
}

pub(crate) fn clamp_link_speed_bps(raw: u64) -> u64 {
    if raw == 0 {
        DEFAULT_LINK_SPEED_BPS
    } else {
        raw.clamp(MIN_LINK_SPEED_BPS, MAX_LINK_SPEED_BPS)
    }
}

fn query_link_speed_bps(if_index: u32) -> u64 {
    if if_index == 0 {
        return DEFAULT_LINK_SPEED_BPS;
    }
    let mut row: MibIfRow = unsafe { std::mem::zeroed() };
    row.index = if_index as c_ulong;
    let rc = unsafe { GetIfEntry(&mut row) };
    if rc == 0 {
        clamp_link_speed_bps(row.speed as u64)
    } else {
        DEFAULT_LINK_SPEED_BPS
    }
}

fn cstr_to_string(buf: &[c_char]) -> String {
    let bytes: Vec<u8> = buf
        .iter()
        .map(|c| *c as u8)
        .take_while(|b| *b != 0)
        .collect();
    String::from_utf8_lossy(&bytes).trim().to_string()
}

fn parse_ipv4(s: &str) -> Option<Ipv4Addr> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    s.parse::<Ipv4Addr>().ok().filter(|ip| !ip.is_unspecified())
}

fn mask_to_prefix(mask: &str) -> u8 {
    let Ok(m) = mask.trim().parse::<Ipv4Addr>() else {
        return 24;
    };
    u32::from(m).count_ones() as u8
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Adapter {
    /// Friendly description, e.g. "Intel(R) Wi-Fi 6 AX201 160MHz".
    pub description: String,
    /// `{GUID}` form, used to correlate with the Npcap device name.
    pub guid: String,
    /// Npcap device string, e.g. `\Device\NPF_{...}`.
    pub pcap_name: String,
    pub ip: String,
    pub prefix: u8,
    pub subnet: String,
    pub gateway: String,
    pub mac: String,
    /// Win32 IP Helper interface index (kept internal so frontend IPC stays unchanged).
    #[serde(skip)]
    pub if_index: u32,
    /// Detected NIC link speed in bits/sec (kept internal so frontend IPC stays unchanged).
    #[serde(skip)]
    pub link_speed_bps: u64,
}

/// Derive the network address from an IP and prefix length.
fn network_of(ip: Ipv4Addr, prefix: u8) -> Ipv4Addr {
    let prefix = prefix.min(32);
    let mask = if prefix == 0 {
        0u32
    } else {
        u32::MAX << (32 - prefix as u32)
    };
    Ipv4Addr::from(u32::from(ip) & mask)
}

/// Pairs an adapter GUID (`{2F0C...}`) with the Npcap device string that
/// embeds it (`\Device\NPF_{2F0C...}`). This is the only link between the OS
/// adapter list and the capture driver, so it is kept as a pure function.
fn match_pcap_name(guid: &str, pcap_devices: &[(String, String)]) -> String {
    let bare = guid.trim_matches(['{', '}']);
    if bare.is_empty() {
        return String::new();
    }
    let needle = bare.to_uppercase();
    pcap_devices
        .iter()
        .find(|(name, _)| name.to_uppercase().contains(&needle))
        .or_else(|| pcap_devices.iter().find(|(name, _)| name.contains(guid)))
        .map(|(name, _)| name.clone())
        .unwrap_or_default()
}

/// Enumerates every IPv4-capable adapter and pairs it with its Npcap device.
pub fn enumerate(pcap_devices: &[(String, String)]) -> Vec<Adapter> {
    // 8-byte aligned backing buffer so casting to `*const IpAdapterInfo` is always aligned.
    let mut buf = vec![0u64; (64 * 1024) / 8];
    let mut size = (buf.len() * std::mem::size_of::<u64>()) as c_ulong;

    let rc = unsafe { GetAdaptersInfo(buf.as_mut_ptr() as *mut u8, &mut size) };
    if rc == 111 {
        // ERROR_BUFFER_OVERFLOW: the required size is now in `size`.
        let words = (size as usize).div_ceil(std::mem::size_of::<u64>()).max(1);
        buf = vec![0u64; words];
        let mut size2 = (buf.len() * std::mem::size_of::<u64>()) as c_ulong;
        if unsafe { GetAdaptersInfo(buf.as_mut_ptr() as *mut u8, &mut size2) } != 0 {
            return Vec::new();
        }
    } else if rc != 0 {
        return Vec::new();
    }

    let buf_start = buf.as_ptr() as usize;
    let buf_end = buf_start + buf.len() * std::mem::size_of::<u64>();
    let mut out = Vec::new();
    let mut cur = buf.as_ptr() as *const IpAdapterInfo;

    // Bounded walk: a malformed list must not spin forever or read outside `buf`.
    for _ in 0..64 {
        if !ptr_within_buf(cur, buf_start, buf_end) {
            break;
        }
        let info = unsafe { &*cur };

        let mac: Mac = if info.address_length as usize == 6 {
            let mut m = [0u8; 6];
            m.copy_from_slice(&info.address[0..6]);
            m
        } else {
            [0u8; 6]
        };

        let mut ip: Option<(Ipv4Addr, u8)> = None;
        let mut node = &info.ip_address_list as *const IpAddrString;
        for _ in 0..16 {
            if !ptr_within_buf(node, buf_start, buf_end) {
                break;
            }
            let entry = unsafe { &*node };
            if let Some(v4) = parse_ipv4(&cstr_to_string(&entry.ip_address)) {
                let prefix = mask_to_prefix(&cstr_to_string(&entry.ip_mask));
                ip = Some((v4, prefix));
                break;
            }
            node = entry.next;
        }

        let gateway = parse_ipv4(&cstr_to_string(&info.gateway_list.ip_address))
            .unwrap_or(Ipv4Addr::UNSPECIFIED);

        if let Some((v4, prefix)) = ip {
            let guid = cstr_to_string(&info.adapter_name);
            let description = cstr_to_string(&info.description);
            let if_index = info.index as u32;
            let link_speed_bps = query_link_speed_bps(if_index);

            let pcap_name = match_pcap_name(&guid, pcap_devices);

            out.push(Adapter {
                description,
                guid,
                pcap_name,
                ip: v4.to_string(),
                prefix,
                subnet: network_of(v4, prefix).to_string(),
                gateway: gateway.to_string(),
                mac: mac_to_string(&mac),
                if_index,
                link_speed_bps,
            });
        }

        cur = info.next;
    }

    // Adapters with a gateway and a capture handle are the interesting ones.
    out.sort_by(|a, b| {
        let key = |x: &Adapter| {
            let has_gw = x.gateway != "0.0.0.0" && !x.gateway.is_empty();
            let has_pcap = !x.pcap_name.is_empty();
            (!(has_gw && has_pcap), !has_pcap, x.description.clone())
        };
        key(a).cmp(&key(b))
    });
    let mut seen_pcap = HashSet::new();
    out.retain(|a| a.pcap_name.is_empty() || seen_pcap.insert(a.pcap_name.clone()));
    out
}

/// Extracts the exact MAC for `ip` from `arp -a` output.
///
/// Matches the entire first whitespace-separated token so `"192.168.1.1"`
/// never accidentally matches `"192.168.1.10"`.
pub(crate) fn parse_arp_output(text: &str, ip: &str) -> Option<Mac> {
    let target = ip.trim();
    if target.is_empty() {
        return None;
    }
    for line in text.lines() {
        let mut tokens = line.split_whitespace();
        let Some(first) = tokens.next() else {
            continue;
        };
        if first != target {
            continue;
        }
        for token in tokens {
            if let Some(m) = crate::net::parse_mac(token) {
                if !is_zero(&m) && is_unicast(&m) {
                    return Some(m);
                }
            }
        }
    }
    None
}

/// Resolves a MAC for `ip` through the OS neighbour cache.
pub fn arp_lookup(ip: &str) -> Option<Mac> {
    let out = Command::new("arp")
        .args(["-a", ip])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    parse_arp_output(&text, ip)
}

/// Validates and converts any MAC string into Windows hyphenated form (`aa-bb-cc-dd-ee-ff`).
pub(crate) fn format_windows_mac(mac: &str) -> Result<String, String> {
    let parsed = crate::net::parse_mac(mac)
        .ok_or_else(|| format!("Invalid MAC address: {mac}"))?;
    if is_zero(&parsed) || !is_unicast(&parsed) {
        return Err(format!("Cannot pin non-unicast MAC address: {mac}"));
    }
    Ok(format!(
        "{:02x}-{:02x}-{:02x}-{:02x}-{:02x}-{:02x}",
        parsed[0], parsed[1], parsed[2], parsed[3], parsed[4], parsed[5]
    ))
}

fn command_error(out: &std::process::Output) -> String {
    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !err.is_empty() {
        err
    } else if !stdout.is_empty() {
        stdout
    } else {
        format!("exit code {:?}", out.status.code())
    }
}

/// Reads the gateway MAC from the OS neighbour cache.
pub fn gateway_mac(gateway: &str) -> Option<Mac> {
    arp_lookup(gateway)
}

/// Ping a host once to force the stack to populate its ARP cache, then read it.
pub fn resolve_mac_via_ping(ip: &str) -> Option<Mac> {
    let _ = Command::new("ping")
        .args(["-n", "1", "-w", "350", ip])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    arp_lookup(ip)
}

/// Pins `ip -> mac` as a static ARP entry, as Nephilim's Defender does.
///
/// Uses `netsh interface ipv4 set neighbors <if_index> <ip> <hyphen-mac> store=active`
/// because `arp -s` rejects colon-separated MACs and fails with Access Denied on
/// modern Windows versions.
pub fn set_static_neighbor(if_index: u32, ip: &str, mac: &str) -> Result<(), String> {
    let parsed_ip = ip
        .trim()
        .parse::<Ipv4Addr>()
        .map_err(|_| format!("Invalid IPv4 address: {ip}"))?;
    if parsed_ip.is_unspecified() {
        return Err("Cannot pin unspecified gateway address".into());
    }
    let win_mac = format_windows_mac(mac)?;
    let ip_str = parsed_ip.to_string();

    if if_index != 0 {
        let idx = if_index.to_string();
        let out = Command::new("netsh")
            .args([
                "interface",
                "ipv4",
                "set",
                "neighbors",
                &idx,
                &ip_str,
                &win_mac,
                "store=active",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to run netsh: {e}"))?;
        if out.status.success() {
            return Ok(());
        }
        return Err(format!(
            "Failed to pin gateway ARP entry (run as Administrator): {}",
            command_error(&out)
        ));
    }

    let out = Command::new("arp")
        .args(["-s", &ip_str, &win_mac])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run arp: {e}"))?;

    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "Failed to pin gateway ARP entry: {}",
            command_error(&out)
        ))
    }
}

/// Removes a static entry previously pinned by Defender.
pub fn clear_static_neighbor(if_index: u32, ip: &str) -> Result<(), String> {
    let parsed_ip = ip
        .trim()
        .parse::<Ipv4Addr>()
        .map_err(|_| format!("Invalid IPv4 address: {ip}"))?;
    if parsed_ip.is_unspecified() {
        return Ok(());
    }
    let ip_str = parsed_ip.to_string();

    if if_index != 0 {
        let idx = if_index.to_string();
        let out = Command::new("netsh")
            .args([
                "interface",
                "ipv4",
                "delete",
                "neighbors",
                &idx,
                &ip_str,
                "store=active",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to run netsh: {e}"))?;
        if out.status.success() {
            return Ok(());
        }
        // Fallback to `arp -d` in case entry was added dynamically or via legacy path.
        let fallback = Command::new("arp")
            .args(["-d", &ip_str])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to run arp: {e}"))?;
        if fallback.status.success() {
            return Ok(());
        }
        return Err(command_error(&out));
    }

    let out = Command::new("arp")
        .args(["-d", &ip_str])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run arp: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(command_error(&out))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefix_and_network_math() {
        assert_eq!(mask_to_prefix("255.255.255.0"), 24);
        assert_eq!(mask_to_prefix("255.255.0.0"), 16);
        assert_eq!(mask_to_prefix("255.255.255.252"), 30);
        assert_eq!(mask_to_prefix("garbage"), 24);
        assert_eq!(
            network_of(Ipv4Addr::new(192, 168, 1, 104), 24),
            Ipv4Addr::new(192, 168, 1, 0)
        );
        assert_eq!(
            network_of(Ipv4Addr::new(10, 20, 30, 40), 16),
            Ipv4Addr::new(10, 20, 0, 0)
        );
    }

    /// Calls the real Win32 API so a wrong `IpAdapterInfo` layout (which would
    /// silently read garbage field offsets) fails here instead of on a user's
    /// machine. Every Windows box with a NIC returns at least one adapter.
    #[test]
    fn get_adapters_info_layout_is_correct() {
        let adapters = enumerate(&[]);
        assert!(
            !adapters.is_empty(),
            "GetAdaptersInfo returned nothing -- the struct layout or buffer walk is wrong"
        );

        for a in &adapters {
            assert!(
                a.ip.parse::<Ipv4Addr>().is_ok(),
                "bad IP {:?} for {:?}",
                a.ip,
                a.description
            );
            assert!(a.prefix <= 32, "bad prefix {} for {:?}", a.prefix, a.ip);
            // A friendly description is printable text, never raw bytes.
            assert!(
                !a.description.is_empty() && a.description.chars().all(|c| !c.is_control()),
                "bad adapter description {:?}",
                a.description
            );
            // MAC is either absent (loopback) or a real 6-byte address.
            assert!(a.mac.len() == 17 || a.mac == "00:00:00:00:00:00");
            assert!(a.if_index > 0, "expected valid Win32 if_index for {:?}", a.description);
            assert!(
                a.link_speed_bps >= MIN_LINK_SPEED_BPS && a.link_speed_bps <= MAX_LINK_SPEED_BPS,
                "unexpected link_speed_bps {} for {:?}",
                a.link_speed_bps,
                a.description
            );
        }
    }

    #[test]
    fn guid_matches_npcap_device_name() {
        let devices = vec![
            (
                "\\Device\\NPF_{2F0C1B55-1111-4C2B-9A44-0A1B2C3D4E5F}".to_string(),
                "Intel(R) Wi-Fi".to_string(),
            ),
            (
                "\\Device\\NPF_{9B8A6C66-2222-4D1E-8B77-1C2D3E4F5A6B}".to_string(),
                "Ethernet".to_string(),
            ),
        ];

        assert_eq!(
            match_pcap_name("{2f0c1b55-1111-4c2b-9a44-0a1b2c3d4e5f}", &devices),
            "\\Device\\NPF_{2F0C1B55-1111-4C2B-9A44-0A1B2C3D4E5F}"
        );
        // Braces are optional in the OS-provided name.
        assert_eq!(
            match_pcap_name("9b8a6c66-2222-4d1e-8b77-1c2d3e4f5a6b", &devices),
            "\\Device\\NPF_{9B8A6C66-2222-4D1E-8B77-1C2D3E4F5A6B}"
        );
        // Unknown adapter must not silently borrow another device's handle.
        assert_eq!(match_pcap_name("{00000000-0000-0000-0000-000000000000}", &devices), "");
        assert_eq!(match_pcap_name("", &devices), "");
    }

    #[test]
    fn parse_arp_output_matches_exact_ip_and_rejects_prefix_collision() {
        let sample = "\
Interface: 192.168.1.5 --- 0x7
  Internet Address      Physical Address      Type
  192.168.1.10          aa-bb-cc-dd-ee-10     dynamic
  192.168.1.100         aa-bb-cc-dd-ee-99     dynamic
  192.168.1.1           64-13-6c-aa-bb-cc     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  192.168.1.9           00-00-00-00-00-00     invalid
";
        assert_eq!(
            parse_arp_output(sample, "192.168.1.1"),
            Some([0x64, 0x13, 0x6c, 0xaa, 0xbb, 0xcc])
        );
        assert_eq!(
            parse_arp_output(sample, "192.168.1.10"),
            Some([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x10])
        );
        // Must not match 192.168.1.10 when asking for 192.168.1.2 (absent).
        assert_eq!(parse_arp_output(sample, "192.168.1.2"), None);
        // Must reject broadcast and zero MACs.
        assert_eq!(parse_arp_output(sample, "192.168.1.255"), None);
        assert_eq!(parse_arp_output(sample, "192.168.1.9"), None);
    }

    #[test]
    fn format_windows_mac_normalizes_and_validates() {
        assert_eq!(
            format_windows_mac("64:13:6C:AA:BB:CC").as_deref(),
            Ok("64-13-6c-aa-bb-cc")
        );
        assert_eq!(
            format_windows_mac("64-13-6c-aa-bb-cc").as_deref(),
            Ok("64-13-6c-aa-bb-cc")
        );
        assert!(format_windows_mac("00:00:00:00:00:00").is_err());
        assert!(format_windows_mac("FF:FF:FF:FF:FF:FF").is_err());
        // Multicast MACs (LSB of first octet = 1) must be rejected too.
        assert!(format_windows_mac("01:00:5E:00:00:FB").is_err());
        assert!(format_windows_mac("not-a-mac").is_err());
    }

    #[cfg(target_pointer_width = "64")]
    #[test]
    fn ip_adapter_info_matches_win64_abi_size() {
        assert_eq!(std::mem::size_of::<IpAdapterInfo>(), 704);
    }

    #[test]
    fn clamp_link_speed_bps_handles_zero_and_bounds() {
        assert_eq!(clamp_link_speed_bps(0), 100_000_000);
        assert_eq!(clamp_link_speed_bps(500), 10_000_000);
        assert_eq!(clamp_link_speed_bps(300_000_000), 300_000_000);
        assert_eq!(clamp_link_speed_bps(50_000_000_000), 10_000_000_000);
    }
}
