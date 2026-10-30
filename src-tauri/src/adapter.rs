//! Adapter enumeration through `GetAdaptersInfo` (IPHLPAPI), plus the mapping
//! from an adapter GUID to its Npcap device name (`\Device\NPF_{GUID}`).
//!
//! `GetAdaptersInfo` is used instead of `GetAdaptersAddresses` because its
//! layout has no unions, so it can be declared exactly without any SDK headers.

#![allow(dead_code)]

use std::ffi::{c_char, c_int, c_ulong};
use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::process::Command;

use crate::net::{mac_to_string, Mac};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_ADAPTER_NAME: usize = 256;
const MAX_ADAPTER_DESCRIPTION: usize = 128;
const MAX_ADAPTER_ADDRESS: usize = 8;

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
    lease_obtained: c_ulong,
    lease_expires: c_ulong,
}

#[link(name = "iphlpapi")]
extern "system" {
    fn GetAdaptersInfo(adapter_info: *mut u8, size: *mut c_ulong) -> c_ulong;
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
    let mut buf = vec![0u8; 64 * 1024];
    let mut size = buf.len() as c_ulong;

    let rc = unsafe { GetAdaptersInfo(buf.as_mut_ptr(), &mut size) };
    if rc == 111 {
        // ERROR_BUFFER_OVERFLOW: the required size is now in `size`.
        buf = vec![0u8; size as usize];
        let mut size2 = buf.len() as c_ulong;
        if unsafe { GetAdaptersInfo(buf.as_mut_ptr(), &mut size2) } != 0 {
            return Vec::new();
        }
    } else if rc != 0 {
        return Vec::new();
    }

    let mut out = Vec::new();
    let mut cur = buf.as_ptr() as *const IpAdapterInfo;

    // Bounded walk: a malformed list must not spin forever.
    for _ in 0..64 {
        if cur.is_null() {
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
            if node.is_null() {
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
    out.dedup_by(|a, b| a.pcap_name == b.pcap_name && !a.pcap_name.is_empty());
    out
}

/// Resolves a MAC for `ip` through the OS neighbour cache.
pub fn arp_lookup(ip: &str) -> Option<Mac> {
    let out = Command::new("arp")
        .args(["-a", ip])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let line = line.trim();
        if !line.starts_with(ip) {
            continue;
        }
        for token in line.split_whitespace() {
            if let Some(m) = crate::net::parse_mac(token) {
                if !m.iter().all(|b| *b == 0) {
                    return Some(m);
                }
            }
        }
    }
    None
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
pub fn set_static_neighbor(ip: &str, mac: &str) -> Result<(), String> {
    let out = Command::new("arp")
        .args(["-s", ip, mac])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;

    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        Err(if err.is_empty() { stdout } else { err })
    }
}

/// Removes a static entry previously pinned by Defender.
pub fn clear_static_neighbor(ip: &str) -> Result<(), String> {
    let out = Command::new("arp")
        .args(["-d", ip])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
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
}
