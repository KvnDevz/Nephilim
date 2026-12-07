//! Diagnostic probe: what naming sources actually exist on this LAN?
//!
//! Run with `cargo run --example lanprobe`. It performs one ARP sweep, sends
//! the same mDNS/NetBIOS probes the engine sends, then dumps every reply for
//! 10 seconds so the naming pipeline can be designed against real traffic.

use std::collections::HashMap;
use std::io::Write;
use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use nephilim_lib::adapter;
use nephilim_lib::net;
use nephilim_lib::pcap;

/// Every line goes to stdout and to a file, so the elevated process (whose
/// console is detached) still leaves a readable report behind.
struct Out {
    file: std::fs::File,
}

impl Out {
    fn line(&mut self, s: &str) {
        println!("{s}");
        let _ = writeln!(self.file, "{s}");
        let _ = self.file.flush();
    }
}

fn main() {
    let path = std::env::args().nth(1).unwrap_or_else(|| "lanprobe.txt".into());
    let file = std::fs::File::create(&path).expect("create report file");
    let mut out = Out { file };
    out.line(&format!("report: {path}"));
    run(&mut out);
    out.line("\n-- done --");
}

fn run(out: &mut Out) {
    let devices = match pcap::api() {
        Ok(api) => api.list_devices().unwrap_or_default(),
        Err(e) => {
            out.line(&format!("pcap unavailable: {e}"));
            return;
        }
    };
    let pairs: Vec<(String, String)> = devices
        .into_iter()
        .map(|d| (d.name, d.description))
        .collect();

    let adapters = adapter::enumerate(&pairs);
    out.line("== adapters ==");
    for a in &adapters {
        out.line(&format!(
            "{:<46} {:<15} /{:<2} gw={:<15} mac={} pcap={}",
            a.description, a.ip, a.prefix, a.gateway, a.mac,
            if a.pcap_name.is_empty() { "<none>" } else { "ok" }
        ));
    }

    let Some(ad) = adapters
        .iter()
        .find(|a| !a.pcap_name.is_empty() && a.gateway != "0.0.0.0")
        .or_else(|| adapters.iter().find(|a| !a.pcap_name.is_empty()))
    else {
        out.line("no usable adapter");
        return;
    };
    out.line(&format!("\nusing: {} ({})", ad.description, ad.ip));

    let api = pcap::api().expect("pcap");
    let cap = match api.open(&ad.pcap_name, 65535, true, 50) {
        Ok(c) => c,
        Err(e) => {
            out.line(&format!("open failed: {e}"));
            return;
        }
    };
    out.line(&format!("datalink = {}", cap.datalink()));

    let self_mac = net::parse_mac(&ad.mac).unwrap_or([0; 6]);
    let self_ip: Ipv4Addr = ad.ip.parse().unwrap();
    let gw_ip: Ipv4Addr = ad.gateway.parse().unwrap();

    out.line("\n== sweeping subnet ==");
    let host_bits = 32u32.saturating_sub(ad.prefix as u32).min(16);
    let host_count = 1u32 << host_bits;
    let network = u32::from(self_ip) & !(host_count - 1);
    let mut sent = 0;
    for host in 1..host_count.saturating_sub(1) {
        let ip = Ipv4Addr::from(network | host);
        if ip == self_ip {
            continue;
        }
        if cap.send(&net::arp_request(self_mac, self_ip, ip)).is_ok() {
            sent += 1;
        }
    }
    out.line(&format!("ARP requests sent: {sent}"));

    let _ = cap.send(&net::mdns_query(self_mac, self_ip));
    for host in [1u32, 2, 254] {
        let _ = cap.send(&net::netbios_query(self_mac, self_ip, Ipv4Addr::from(network | host), "*"));
    }
    out.line("mDNS + NetBIOS probes sent\n");

    // Record what comes back.
    let mut arp_ips: HashMap<String, Ipv4Addr> = HashMap::new();
    let mut dns_names: Vec<(String, String, String)> = Vec::new();
    let mut nb_names: Vec<(String, String)> = Vec::new();
    let mut dhcp: Vec<(String, String, String)> = Vec::new();
    let mut counts: HashMap<String, u32> = HashMap::new();

    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        let f = match cap.next_frame() {
            pcap::NextFrame::Packet(f) => f,
            pcap::NextFrame::Timeout => continue,
            pcap::NextFrame::Closed | pcap::NextFrame::Error(_) => break,
        };
        let Some(eth) = net::parse_eth(&f) else { continue };
        if eth.src == self_mac {
            continue;
        }

        match eth.ethertype {
            net::ETHERTYPE_ARP => {
                if let Some(a) = net::parse_arp(&f[eth.payload_offset..]) {
                    if !net::is_zero(&a.sender_mac) && net::is_unicast(&a.sender_mac) {
                        arp_ips.insert(net::mac_to_string(&a.sender_mac), a.sender_ip);
                    }
                }
            }
            net::ETHERTYPE_IPV4 => {
                let payload = &f[eth.payload_offset..];
                let Some(ip) = net::parse_ipv4(payload) else { continue };
                if ip.proto != 17 {
                    continue;
                }
                let end = ip.total_len.min(payload.len()).max(ip.header_len);
                let Some(udp) = net::parse_udp(&payload[ip.header_len..end]) else { continue };
                *counts.entry(format!("udp {}->{}", udp.src_port, udp.dst_port)).or_insert(0) += 1;

                match (udp.src_port, udp.dst_port) {
                    (137, _) | (_, 137) => {
                        if udp.src_port == 137 {
                            nb_names.push((ip.src.to_string(), decode_nbstat(udp.payload)));
                        }
                    }
                    (5353, _) | (_, 5353) => {
                        if let Some(names) = dns_names_in(udp.payload) {
                            for name in names {
                                dns_names.push((
                                    ip.src.to_string(),
                                    net::mac_to_string(&eth.src),
                                    name,
                                ));
                            }
                        }
                    }
                    (67, 68) | (68, 67) => {
                        if let Some((h, v)) = net::parse_dhcp_hostname(udp.payload) {
                            dhcp.push((
                                net::mac_to_string(&eth.src),
                                h.unwrap_or_default(),
                                v.unwrap_or_default(),
                            ));
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }

    out.line(&format!("== ARP hosts seen: {} ==", arp_ips.len()));
    let mut rows: Vec<_> = arp_ips.into_iter().collect();
    rows.sort_by_key(|(_, ip)| u32::from(*ip));
    for (mac, ip) in &rows {
        let key = net::oui_key(&net::parse_mac(mac).unwrap());
        let vendor = nephilim_lib::oui::vendor_for_oui(&key).unwrap_or("<no OUI match>");
        out.line(&format!("  {:<15} {}  {}", ip, mac, vendor));
    }

    out.line("\n== UDP port pairs observed ==");
    let mut c: Vec<_> = counts.into_iter().collect();
    c.sort_by(|a, b| b.1.cmp(&a.1));
    for (k, v) in c.iter().take(12) {
        out.line(&format!("  {:<18} {v}", k));
    }

    out.line("\n== mDNS/DNS names ==");
    if dns_names.is_empty() {
        out.line("  (none)");
    }
    for (ip, mac, name) in &dns_names {
        out.line(&format!("  {ip:<15} {mac}  {name}"));
    }

    out.line("\n== NetBIOS names ==");
    if nb_names.is_empty() {
        out.line("  (none)");
    }
    for (ip, n) in &nb_names {
        out.line(&format!("  {ip:<15} {n}"));
    }

    out.line("\n== DHCP hostnames ==");
    if dhcp.is_empty() {
        out.line("  (none)");
    }
    for (mac, h, v) in &dhcp {
        out.line(&format!("  {mac}  host='{h}' vendor='{v}'"));
    }

    out.line("\n== gateway ==");
    if let Some(m) = adapter::gateway_mac(&gw_ip.to_string()) {
        out.line(&format!("  {gw_ip} -> {}", net::mac_to_string(&m)));
    } else {
        out.line(&format!("  {gw_ip} -> unresolved"));
    }

    // Reverse DNS through the router's own resolver.
    out.line("\n== reverse DNS (PTR) ==");
    let servers = nephilim_lib::resolver::system_servers(gw_ip);
    out.line(&format!("  servers: {servers:?}"));
    let ips: Vec<Ipv4Addr> = rows.iter().map(|(_, ip)| *ip).collect();
    let started = Instant::now();
    let names = nephilim_lib::resolver::resolve_many(&ips, &servers);
    out.line(&format!(
        "  resolved {}/{} in {} ms",
        names.len(),
        ips.len(),
        started.elapsed().as_millis()
    ));

    out.line("\n== device name + vendor as the UI will show it ==");
    for (mac, ip) in &rows {
        let parsed = net::parse_mac(mac).unwrap();
        let name = names.get(ip).cloned().unwrap_or_default();
        let vendor = nephilim_lib::oui::vendor_for(&parsed, &name)
            .unwrap_or_else(|| "<unknown>".into());
        let kind = if vendor == "<unknown>" { "device" } else { nephilim_lib::oui::device_kind(&vendor) };
        out.line(&format!(
            "  {:<15} {}  name='{}'  vendor='{}'  kind={}  randomMac={}",
            ip,
            mac,
            name,
            vendor,
            kind,
            nephilim_lib::oui::is_local_mac(&parsed)
        ));
    }
}

/// Parses a NetBIOS node-status response: the name table is a list of
/// 16-byte entries (15-char name + suffix) followed by a type/flags word.
fn decode_nbstat(p: &[u8]) -> String {
    if p.len() < 57 {
        return format!("short reply ({} bytes)", p.len());
    }
    let num = p[56] as usize;
    let mut names = Vec::new();
    let base = 57;
    for i in 0..num {
        let off = base + i * 18;
        if off + 18 > p.len() {
            break;
        }
        let raw = &p[off..off + 15];
        let name: String = raw
            .iter()
            .take_while(|b| **b != 0 && **b != 0x20)
            .map(|b| *b as char)
            .collect();
        let suffix = p[off + 15];
        let flags = u16::from_be_bytes([p[off + 16], p[off + 17]]);
        let group = flags & 0x8000 != 0;
        if !name.is_empty() {
            names.push(format!("{name}<{suffix:02X}>{}{}", if group { "[G]" } else { "" }, ""));
        }
    }
    if names.is_empty() {
        format!("{num} entries, none decoded")
    } else {
        names.join(" ")
    }
}

/// Minimal DNS-name reader over the answer section; returns A-record owners.
fn dns_names_in(p: &[u8]) -> Option<Vec<String>> {
    if p.len() < 12 {
        return None;
    }
    let qd = u16::from_be_bytes([p[4], p[5]]) as usize;
    let an = u16::from_be_bytes([p[6], p[7]]) as usize;
    if an == 0 {
        return None;
    }
    let mut i = 12;
    for _ in 0..qd {
        i = skip_name(p, i)?;
        i += 4;
        if i > p.len() {
            return None;
        }
    }
    let mut out = Vec::new();
    for _ in 0..an {
        let (name, next) = read_name(p, i)?;
        i = next;
        if i + 10 > p.len() {
            break;
        }
        let rtype = u16::from_be_bytes([p[i], p[i + 1]]);
        let rdlen = u16::from_be_bytes([p[i + 8], p[i + 9]]) as usize;
        let rdata = i + 10;
        if rtype == 1 && rdlen == 4 && rdata + 4 <= p.len() {
            out.push(format!(
                "{name} = {}.{}.{}.{}",
                p[rdata], p[rdata + 1], p[rdata + 2], p[rdata + 3]
            ));
        } else if rtype == 12 {
            if let Some((ptr, _)) = read_name(p, rdata) {
                out.push(format!("{name} -> {ptr}"));
            }
        }
        i = rdata + rdlen;
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn skip_name(p: &[u8], mut i: usize) -> Option<usize> {
    loop {
        if i >= p.len() {
            return None;
        }
        let l = p[i] as usize;
        if l == 0 {
            return Some(i + 1);
        }
        if l & 0xc0 == 0xc0 {
            return Some(i + 2);
        }
        i += 1 + l;
    }
}

fn read_name(p: &[u8], mut i: usize) -> Option<(String, usize)> {
    let mut labels = Vec::new();
    let mut jumps = 0;
    let mut next = None;
    loop {
        if i >= p.len() || jumps > 8 {
            return None;
        }
        let l = p[i] as usize;
        if l == 0 {
            i += 1;
            break;
        }
        if l & 0xc0 == 0xc0 {
            if i + 1 >= p.len() {
                return None;
            }
            let ptr = ((l & 0x3f) << 8) | p[i + 1] as usize;
            if next.is_none() {
                next = Some(i + 2);
            }
            i = ptr;
            jumps += 1;
            continue;
        }
        if i + 1 + l > p.len() {
            return None;
        }
        labels.push(String::from_utf8_lossy(&p[i + 1..i + 1 + l]).to_string());
        i += 1 + l;
    }
    Some((labels.join("."), next.unwrap_or(i)))
}
