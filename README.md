# Nephilim

> Deterministic LAN Traffic Shaper & ARP Governance Desktop Engine

Nephilim is a high-performance desktop application for Layer-2 network traffic analysis, bandwidth shaping, and ARP spoofing defense. Built with a modern **Rust 2021** native engine and a **Tauri v2 + React 19** interface.

---

## Key Features

- **Subnet Device Discovery:** Real-time ARP scanning, mDNS service query, and NetBIOS resolution across active network interfaces.
- **Microsecond Traffic Shaping:** Token-bucket rate limiter with directional inbound/outbound lag injection per host.
- **Autonomous ARP Defender:** Proactive detection of hostile ARP cache poisoning with automated gateway MAC pinning via `SetIpNetEntry2`.
- **Offline Hardware Database:** Embedded IEEE OUI vendor prefix database with 37,000+ entries for instant device identification.
- **Zero-Latency Native Backend:** Direct NPF packet capture and frame injection via WinPcap C-ABI (`wpcap.dll`, `packet.dll`).
- **Low Footprint:** Native compiled executable with minimal memory overhead and zero external runtime dependencies.

---

## Architecture

```
┌────────────────────────────────────────────────────────┐
│              Tauri v2 + React 19 Frontend              │
│       (Virtual list, 412px control rail, 0px CLS)      │
└───────────────────────────┬────────────────────────────┘
                            │ IPC Commands & Events
┌───────────────────────────▼────────────────────────────┐
│                   Nephilim Rust Engine                 │
│  ┌─────────────────┐  ┌──────────────────────────────┐ │
│  │ ARP Subnet Scan │  │ Token-Bucket Shaper Engine   │ │
│  └─────────────────┘  └──────────────────────────────┘ │
│  ┌─────────────────┐  ┌──────────────────────────────┐ │
│  │ IEEE OUI Lookup │  │ Gateway Defender & Pinning   │ │
│  └─────────────────┘  └──────────────────────────────┘ │
└───────────────────────────┬────────────────────────────┘
                            │ C-ABI
┌───────────────────────────▼────────────────────────────┐
│             WinPcap / NPF Kernel Driver                │
│             (wpcap.dll / packet.dll)                   │
└────────────────────────────────────────────────────────┘
```

---

## Prerequisites

1. **Windows 10 / 11 (x86_64)**
2. **WinPcap 4.1.3** installed (provides `wpcap.dll` and `packet.dll`).
3. **Rust 1.77+** and **Node.js 18+** (for building from source).

---

## Development & Building

### 1. Install Node dependencies
```bash
npm install
```

### 2. Run in development mode
```bash
npm run tauri:dev
```

### 3. Build production bundle
```bash
npm run tauri:build
```

Compiled installers and portable binaries will be output to `src-tauri/target/release/bundle/`.

---

## License

MIT License. See [LICENSE](LICENSE) for details.
