# Nephilim Engine Architecture

Comprehensive technical specifications for the Nephilim Layer-2 traffic governance engine.

---

## Subsystems Overview

### 1. Packet Capture & Injection Subsystem (`src-tauri/src/pcap.rs`)
- Uses direct dynamic C-ABI bindings to `wpcap.dll` and `packet.dll`.
- Opens network adapters in promiscuous mode with an internal 2MB ring buffer (`pcap_setbuff`).
- Configures packet filtering via BPF expressions targeting ARP, IPv4, UDP, and ICMP frames.

### 2. Device Discovery (`src-tauri/src/engine.rs`)
- **ARP Subnet Sweeper:** Probes target IPv4 addresses in non-blocking batches of 30 addresses per round.
- **Service Enumerator:** Dispatches mDNS broadcast queries and NetBIOS node status requests (`0x0021`) to retrieve hostnames.
- **OUI Vendor Lookup:** Direct match against an offline compile-time database of 37,000+ IEEE prefixes (`src-tauri/src/oui.rs`).

### 3. Traffic Shaper (`Shaper` in `src-tauri/src/engine.rs`)
- **Token Bucket Algorithm:** Implements fractional token accumulation based on interface link speed.
- **Latency Queue:** Independent bidirectional FIFO queues (`queue_in`, `queue_out`) for millisecond-precision lag simulation.
- **L2 Packet Rewrite:** Rewrites Ethernet MAC headers and relays packets between target host and default gateway.

### 4. ARP Defender (`src-tauri/src/adapter.rs`)
- Listens for unsolicited ARP replies attempting to overwrite the gateway's hardware address.
- Pins the correct gateway entry using Windows IP Helper API (`SetIpNetEntry2`).
- Dispatches gratuitous ARP correction frames to re-assert legitimate Layer-2 network topology.
