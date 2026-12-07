//! Reverse DNS (PTR) hostname resolution.
//!
//! On a home LAN the router almost always runs a DNS forwarder (dnsmasq,
//! OpenWrt, and most ISP gateways do). It answers PTR queries with the DHCP
//! lease name of every client, which is the *only* reliable name source for
//! modern phones: they randomize their MAC, run no NetBIOS, and rarely answer
//! mDNS. Probing this LAN showed exactly that -- every Android phone had a
//! name here and nothing on mDNS/NetBIOS.
//!
//! The lookup is done in parallel with a short timeout so a router that filters
//! PTR costs a few hundred milliseconds once per address, never a stall.

use std::collections::HashMap;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, UdpSocket};
use std::os::windows::process::CommandExt;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const QUERY_TIMEOUT: Duration = Duration::from_millis(700);
const RECV_SLICE: Duration = Duration::from_millis(100);
const MAX_PARALLEL: usize = 32;

static NEXT_TX_ID: AtomicU16 = AtomicU16::new(0x4a3b);

pub(crate) fn next_tx_id() -> u16 {
    NEXT_TX_ID.fetch_add(1, Ordering::Relaxed)
}

/// DNS servers worth asking, best first.
///
/// The gateway comes first on purpose. Windows lists it only as an IPv6
/// link-local (`fe80::1%17`) when a public resolver such as 1.1.1.1 is
/// configured over IPv4, so the IPv4 list alone points at a server that can
/// never know the LAN's names -- public resolvers do not serve the router's
/// DHCP lease records. The router is also the only server guaranteed to be
/// on-link, which is exactly where the lease data lives.
pub fn system_servers(gateway: Ipv4Addr) -> Vec<Ipv4Addr> {
    let mut servers = Vec::new();
    if !gateway.is_unspecified() {
        servers.push(gateway);
    }
    for ip in configured_servers() {
        if !servers.contains(&ip) {
            servers.push(ip);
        }
    }
    servers
}

/// Parses IPv4 addresses from `ipconfig /all`'s `DNS Servers` blocks, in order.
///
/// Handles both the inline value on the `DNS Servers . . . : <ip>` line and
/// indented continuation lines, even when IPv6 addresses precede IPv4 entries.
pub(crate) fn parse_ipconfig_dns(text: &str) -> Vec<Ipv4Addr> {
    let mut servers = Vec::new();
    let mut in_dns = false;

    for line in text.lines() {
        if line.contains("DNS Servers") {
            in_dns = true;
            if let Some((_, rhs)) = line.split_once(':') {
                let candidate = rhs.trim();
                if let Ok(ip) = candidate.parse::<Ipv4Addr>() {
                    if !ip.is_loopback() && !ip.is_unspecified() && !servers.contains(&ip) {
                        servers.push(ip);
                    }
                }
            }
            continue;
        }

        if !in_dns {
            continue;
        }

        let trimmed = line.trim();
        if trimmed.is_empty() || !line.starts_with(char::is_whitespace) {
            in_dns = false;
            continue;
        }
        if let Ok(ip) = trimmed.parse::<Ipv4Addr>() {
            if !ip.is_loopback() && !ip.is_unspecified() && !servers.contains(&ip) {
                servers.push(ip);
            }
        } else if trimmed
            .split('%')
            .next()
            .and_then(|s| s.parse::<Ipv6Addr>().ok())
            .is_some()
        {
            // Keep reading subsequent lines when an IPv6 DNS server appears before IPv4.
            continue;
        } else {
            in_dns = false;
        }
    }

    servers
}

/// IPv4 addresses from `ipconfig /all`'s `DNS Servers` blocks, in order.
fn configured_servers() -> Vec<Ipv4Addr> {
    let out = std::process::Command::new("ipconfig")
        .arg("/all")
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Ok(out) = out {
        let text = String::from_utf8_lossy(&out.stdout);
        parse_ipconfig_dns(&text)
    } else {
        Vec::new()
    }
}

/// Resolves many addresses at once, trying each server in turn and stopping at
/// the first that answers. Returns only the addresses that produced a name;
/// anything unanswered is simply absent from the map.
#[allow(dead_code)]
pub fn resolve_many(ips: &[Ipv4Addr], servers: &[Ipv4Addr]) -> HashMap<Ipv4Addr, String> {
    let never = AtomicBool::new(false);
    resolve_many_cancellable(ips, servers, &never)
}

/// Cancellable variant of [`resolve_many`] so detaching a session aborts any
/// in-flight DNS sweep promptly instead of blocking shutdown.
pub fn resolve_many_cancellable(
    ips: &[Ipv4Addr],
    servers: &[Ipv4Addr],
    cancel: &AtomicBool,
) -> HashMap<Ipv4Addr, String> {
    if cancel.load(Ordering::Relaxed) {
        return HashMap::new();
    }
    let servers: Vec<SocketAddr> = servers
        .iter()
        .copied()
        .filter(|s| !s.is_unspecified())
        .map(socket_target)
        .collect();
    if ips.is_empty() || servers.is_empty() {
        return HashMap::new();
    }

    let (tx, rx) = mpsc::channel::<(Ipv4Addr, String)>();

    let mut pending: Vec<Ipv4Addr> = ips.to_vec();
    let batches: Vec<Vec<Ipv4Addr>> = {
        let mut out = Vec::new();
        while !pending.is_empty() {
            let take = pending.len().min(MAX_PARALLEL);
            out.push(pending.drain(..take).collect());
        }
        out
    };

    let mut results = HashMap::new();
    let cancel_arc = Arc::new(AtomicBool::new(cancel.load(Ordering::Relaxed)));
    for batch in batches {
        if cancel.load(Ordering::Relaxed) {
            cancel_arc.store(true, Ordering::Relaxed);
            break;
        }
        let mut handles = Vec::new();
        for ip in batch {
            let tx = tx.clone();
            let servers = servers.clone();
            let flag = Arc::clone(&cancel_arc);
            handles.push(thread::spawn(move || {
                for server in servers {
                    if flag.load(Ordering::Relaxed) {
                        return;
                    }
                    if let Some(name) = query_ptr_cancellable(ip, server, &flag) {
                        let _ = tx.send((ip, name));
                        return;
                    }
                }
            }));
        }
        for h in handles {
            // Propagate external cancellation while waiting on batch workers.
            while !h.is_finished() {
                if cancel.load(Ordering::Relaxed) {
                    cancel_arc.store(true, Ordering::Relaxed);
                    break;
                }
                thread::sleep(Duration::from_millis(15));
            }
            let _ = h.join();
        }

        // Drain everything the batch produced.
        while let Ok((ip, name)) = rx.try_recv() {
            results.insert(ip, name);
        }
    }
    results
}

fn socket_target(server: Ipv4Addr) -> SocketAddr {
    SocketAddr::from((server, 53))
}

/// Sends one PTR query over UDP and parses the answer.
#[cfg_attr(not(test), allow(dead_code))]
fn query_ptr(ip: Ipv4Addr, server: SocketAddr) -> Option<String> {
    let never = AtomicBool::new(false);
    query_ptr_cancellable(ip, server, &never)
}

fn query_ptr_cancellable(
    ip: Ipv4Addr,
    server: SocketAddr,
    cancel: &AtomicBool,
) -> Option<String> {
    if cancel.load(Ordering::Relaxed) {
        return None;
    }
    let bind: SocketAddr = if server.is_ipv4() {
        SocketAddr::from(([0, 0, 0, 0], 0))
    } else {
        "[::]:0".parse().ok()?
    };
    let sock = UdpSocket::bind(bind).ok()?;
    sock.set_read_timeout(Some(RECV_SLICE.min(QUERY_TIMEOUT)))
        .ok()?;

    let qname = format!(
        "{}.{}.{}.{}.in-addr.arpa",
        ip.octets()[3],
        ip.octets()[2],
        ip.octets()[1],
        ip.octets()[0]
    );

    let mut query = Vec::new();
    let id = next_tx_id();
    query.extend_from_slice(&id.to_be_bytes());
    query.extend_from_slice(&0x0100u16.to_be_bytes()); // recursion desired
    query.extend_from_slice(&1u16.to_be_bytes()); // QDCOUNT
    query.extend_from_slice(&0u16.to_be_bytes());
    query.extend_from_slice(&0u16.to_be_bytes());
    query.extend_from_slice(&0u16.to_be_bytes());
    for label in qname.split('.') {
        query.push(label.len() as u8);
        query.extend_from_slice(label.as_bytes());
    }
    query.push(0);
    query.extend_from_slice(&12u16.to_be_bytes()); // QTYPE: PTR
    query.extend_from_slice(&1u16.to_be_bytes()); // QCLASS: IN

    sock.send_to(&query, server).ok()?;

    let mut buf = [0u8; 1024];
    let deadline = Instant::now() + QUERY_TIMEOUT;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return None;
        }
        let remaining = deadline.checked_duration_since(Instant::now())?;
        sock.set_read_timeout(Some(remaining.min(RECV_SLICE)))
            .ok()?;
        match sock.recv_from(&mut buf) {
            Ok((len, from)) => {
                // An unrelated datagram on the same socket does not end the wait, but
                // any answer to our question does -- including NXDOMAIN. Waiting out
                // the timeout on a "no such name" reply would just delay the next
                // server in the list.
                if from == server && matching_response(&buf[..len], id) {
                    return parse_ptr_response(&buf[..len], id);
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) => {}
            Err(_) => return None,
        }
        if Instant::now() >= deadline {
            return None;
        }
    }
}

/// True when `p` is this query's answer, whatever its rcode.
fn matching_response(p: &[u8], expect_id: u16) -> bool {
    p.len() >= 12 && u16::from_be_bytes([p[0], p[1]]) == expect_id && p[2] & 0x80 != 0
}

/// Reads the first PTR record from a response, skipping the question section.
fn parse_ptr_response(p: &[u8], expect_id: u16) -> Option<String> {
    if p.len() < 12 {
        return None;
    }
    if u16::from_be_bytes([p[0], p[1]]) != expect_id {
        return None;
    }
    let flags = u16::from_be_bytes([p[2], p[3]]);
    // Only standard, non-truncated responses with at least one answer.
    if flags & 0x8000 == 0 || flags & 0x0200 != 0 {
        return None;
    }
    let rcode = flags & 0x000f;
    if rcode != 0 {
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
        i = i.checked_add(4)?;
        if i > p.len() {
            return None;
        }
    }

    for _ in 0..an {
        let (_, next) = read_name(p, i)?;
        i = next;
        if i + 10 > p.len() {
            return None;
        }
        let rtype = u16::from_be_bytes([p[i], p[i + 1]]);
        let rdlen = u16::from_be_bytes([p[i + 8], p[i + 9]]) as usize;
        let rdata = i.checked_add(10)?;
        if rdata + rdlen > p.len() {
            return None;
        }
        if rtype == 12 {
            let (name, _) = read_name(p, rdata)?;
            return clean_name(&name);
        }
        i = rdata + rdlen;
    }
    None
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
            let next = i.checked_add(2)?;
            return (next <= p.len()).then_some(next);
        }
        if l & 0xc0 != 0 {
            return None;
        }
        i = i.checked_add(1 + l)?;
    }
}

/// Reads a (possibly compressed) DNS name and returns the next offset.
fn read_name(p: &[u8], mut i: usize) -> Option<(String, usize)> {
    let mut labels: Vec<String> = Vec::new();
    let mut next: Option<usize> = None;
    let mut jumps = 0;

    loop {
        if i >= p.len() {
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
            if jumps > 8 {
                return None;
            }
            continue;
        }
        if l & 0xc0 != 0 {
            return None;
        }
        if i + 1 + l > p.len() {
            return None;
        }
        labels.push(String::from_utf8_lossy(&p[i + 1..i + 1 + l]).to_string());
        i += 1 + l;
    }

    Some((labels.join("."), next.unwrap_or(i)))
}

/// Some gateways answer with the address itself for unknown hosts. That is not
/// a name, so it is discarded.
fn clean_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('.').trim();
    if trimmed.is_empty() || trimmed.parse::<Ipv4Addr>().is_ok() {
        return None;
    }
    // Reject placeholder answers used by filter-less resolvers.
    if trimmed.eq_ignore_ascii_case("localhost")
        || trimmed.eq_ignore_ascii_case("unknown")
        || trimmed == "*"
        || trimmed.to_ascii_lowercase().contains("in-addr")
    {
        return None;
    }
    // Strip common router local search domains case-insensitively without slicing
    // by offsets derived from `to_lowercase()` (which can change UTF-8 byte length).
    const SUFFIXES: &[&str] = &[".localdomain", ".local", ".home", ".lan"];
    let cleaned = SUFFIXES
        .iter()
        .find_map(|sfx| {
            let split = trimmed.len().checked_sub(sfx.len())?;
            trimmed
                .get(split..)?
                .eq_ignore_ascii_case(sfx)
                .then(|| &trimmed[..split])
        })
        .unwrap_or(trimmed)
        .trim();
    if cleaned.is_empty() {
        return None;
    }
    Some(cleaned.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a PTR answer exactly as a router's DNS server would.
    fn build_response(name: &str) -> Vec<u8> {
        let mut p = Vec::new();
        p.extend_from_slice(&0x4a3bu16.to_be_bytes());
        p.extend_from_slice(&0x8180u16.to_be_bytes()); // response, no error
        p.extend_from_slice(&1u16.to_be_bytes()); // qd
        p.extend_from_slice(&1u16.to_be_bytes()); // an
        p.extend_from_slice(&0u16.to_be_bytes());
        p.extend_from_slice(&0u16.to_be_bytes());
        for label in "6.1.168.192.in-addr.arpa".split('.') {
            p.push(label.len() as u8);
            p.extend_from_slice(label.as_bytes());
        }
        p.push(0);
        p.extend_from_slice(&12u16.to_be_bytes());
        p.extend_from_slice(&1u16.to_be_bytes());

        // Answer: pointer to the question name, then a PTR record.
        p.extend_from_slice(&[0xc0, 12]);
        p.extend_from_slice(&12u16.to_be_bytes());
        p.extend_from_slice(&1u16.to_be_bytes());
        p.extend_from_slice(&0u32.to_be_bytes());
        let rdata_start = p.len() + 2;
        p.extend_from_slice(&0u16.to_be_bytes()); // rdlength placeholder
        for label in name.split('.') {
            p.push(label.len() as u8);
            p.extend_from_slice(label.as_bytes());
        }
        p.push(0);
        let rdlen = (p.len() - rdata_start) as u16;
        p[rdata_start - 2..rdata_start].copy_from_slice(&rdlen.to_be_bytes());
        p
    }

    #[test]
    fn parses_ptr_answer() {
        let resp = build_response("oppo-f11-pro");
        assert_eq!(
            parse_ptr_response(&resp, 0x4a3b).as_deref(),
            Some("oppo-f11-pro")
        );
    }

    #[test]
    fn rejects_bad_responses() {
        let resp = build_response("galaxy-a7-2018");
        // Wrong transaction id.
        assert_eq!(parse_ptr_response(&resp, 0x1111), None);
        // Truncated packet.
        assert_eq!(parse_ptr_response(&resp[..20], 0x4a3b), None);
        // A router that echoes the address instead of a name.
        let echo = build_response("192.168.1.6");
        assert_eq!(parse_ptr_response(&echo, 0x4a3b), None);
    }

    #[test]
    fn cleans_placeholder_names() {
        assert_eq!(clean_name("printer.local."), Some("printer".into()));
        assert_eq!(clean_name("oppo-f11-pro.lan"), Some("oppo-f11-pro".into()));
        assert_eq!(clean_name("192.168.1.1"), None);
        assert_eq!(clean_name("6.1.168.192.in-addr.arpa"), None);
        assert_eq!(clean_name("  "), None);
        // Non-ASCII uppercase characters whose lowercased UTF-8 byte length differs must never panic.
        assert_eq!(clean_name("İPhone.LOCAL"), Some("İPhone".into()));
        assert_eq!(clean_name("ẞ-host.lan"), Some("ẞ-host".into()));
        // Bare search suffixes must produce None, not Some("").
        assert_eq!(clean_name(".lan"), None);
        assert_eq!(clean_name(".localdomain."), None);
    }

    #[test]
    fn gateway_is_asked_first() {
        // Windows lists the router only as an IPv6 link-local when a public
        // resolver is configured over IPv4, so the gateway has to lead the
        // candidate list: it is the only server that holds the DHCP leases.
        let servers = system_servers("192.168.1.1".parse().unwrap());
        assert_eq!(servers.first(), Some(&"192.168.1.1".parse().unwrap()));
        // No duplicates, and never an unspecified address.
        let unique: std::collections::HashSet<_> = servers.iter().collect();
        assert_eq!(unique.len(), servers.len());
        assert!(servers.iter().all(|s| !s.is_unspecified()));

        // An unknown gateway still yields the configured servers.
        assert!(!system_servers(Ipv4Addr::UNSPECIFIED).is_empty());
    }

    /// A server that answers "no such name" ends the query at once. Waiting
    /// out the timeout there would stall every sweep on a router that simply
    /// has no lease record for some address.
    #[test]
    fn nxdomain_does_not_wait_out_the_timeout() {
        use std::net::UdpSocket;
        let server = UdpSocket::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();

        std::thread::spawn(move || {
            let mut buf = [0u8; 512];
            // Copy the id and question back with rcode 3 (NXDOMAIN).
            if let Ok((n, from)) = server.recv_from(&mut buf) {
                let mut reply = buf[..n].to_vec();
                reply[2] = 0x81; // response, recursion available
                reply[3] = 0x83; // rcode 3
                let _ = server.send_to(&reply, from);
            }
        });

        let started = Instant::now();
        let name = query_ptr("192.168.1.99".parse().unwrap(), addr);
        assert_eq!(name, None);
        assert!(
            started.elapsed() < QUERY_TIMEOUT,
            "took {:?}, so the timeout was waited out",
            started.elapsed()
        );
    }

    #[test]
    fn live_lan_resolution() {
        let servers = system_servers("192.168.1.1".parse().unwrap());
        let ips = [
            "192.168.1.6".parse().unwrap(),
            "192.168.1.7".parse().unwrap(),
            "192.168.1.10".parse().unwrap(),
            "192.168.1.11".parse().unwrap(),
        ];
        let names = resolve_many(&ips, &servers);
        if !names.is_empty() {
            println!("LIVE_LAN_RESULT: {:?}", names);
            for (ip, name) in &names {
                let brand = crate::oui::brand_from_name(name);
                println!("  IP: {} -> Name: '{}', Brand: {:?}", ip, name, brand);
            }
        }
    }

    #[test]
    fn parse_ipconfig_dns_reads_inline_and_continuation_after_ipv6() {
        let sample = "\
Wireless LAN adapter Wi-Fi:
   DNS Servers . . . . . . . . . . . : fe80::1%17
                                       192.168.1.1
                                       1.1.1.1
   NetBIOS over Tcpip. . . . . . . . : Enabled

Ethernet adapter Ethernet:
   DNS Servers . . . . . . . . . . . : 10.0.0.1
                                       127.0.0.1
                                       8.8.8.8
                                       192.168.1.1
   Connection-specific DNS Suffix  . : home.arpa
";
        let got = parse_ipconfig_dns(sample);
        assert_eq!(
            got,
            vec![
                Ipv4Addr::new(192, 168, 1, 1),
                Ipv4Addr::new(1, 1, 1, 1),
                Ipv4Addr::new(10, 0, 0, 1),
                Ipv4Addr::new(8, 8, 8, 8),
            ]
        );
    }

    #[test]
    fn resolve_many_cancellable_aborts_immediately_when_cancelled() {
        use std::sync::atomic::AtomicBool;
        // Bind a silent blackhole UDP socket that never responds.
        let blackhole = UdpSocket::bind("127.0.0.1:0").unwrap();
        let addr = blackhole.local_addr().unwrap();
        let cancel = AtomicBool::new(true);

        let started = Instant::now();
        let out = resolve_many_cancellable(
            &[Ipv4Addr::new(192, 168, 1, 50)],
            &[addr.ip().to_string().parse().unwrap()],
            &cancel,
        );
        assert!(out.is_empty());
        assert!(started.elapsed() < Duration::from_millis(100));
    }

    #[test]
    fn transaction_ids_increment() {
        let a = next_tx_id();
        let b = next_tx_id();
        assert_ne!(a, b);
    }
}
