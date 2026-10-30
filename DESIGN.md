# Design System — Nephilim (VSCode One Dark Pro Edition)

## Aesthetic Direction
- **Domain**: Desktop network control & packet-shaping utility (Windows, Tauri v2)
- **Mode**: Operate — dense, scannable, tactile, low-glare desktop workspace
- **Theme Polarity**: Intentional Dark Mode — **VSCode One Dark Pro** calibrated luminance hierarchy
- **Borderless Craft Principle**: Zero unnecessary 1px outlines around rows, buttons, badges, inputs, or cards. Regions and interactive controls are separated by One Dark Pro surface luminance steps (`#181a1f` → `#1e2227` → `#21252b` → `#282c34` → `#2c313a` → `#323842` → `#353b45` → `#3e4451`) and anchored by crisp `2px` inset left accent bars (`inset 2px 0 0 #61afef`).

## Color Tokens (VSCode One Dark Pro)

### Surfaces
- `--bg-well`: `#181a1f` — Deepest inset trough for range slider tracks and flush 1px structural pane seams
- `--bg-recessed`: `#1e2227` — Recessed inputs, `<select>` wells, preset pills, and segmented filter tracks
- `--bg-dock`: `#21252b` — Top command bar, collapsible left sidebar, right inspector dock, sticky table header, settings groups, status footer
- `--bg-canvas`: `#282c34` — Primary workspace editor canvas (Device Table, Traffic view, History log)
- `--bg-surface-subtle`: `#2c313a` — Resting action buttons, vendor pills, and dock hover states
- `--bg-surface-elevated`: `#323842` — Hovered device rows and active segmented filter tab
- `--bg-surface-active`: `#353b45` — Selected/inspected device row and focused input surface
- `--bg-selection-strong`: `#3e4451` — Pressed controls and active preset pills

### Foreground Hierarchy
- `--fg-bright`: `#d7dae0` — Active headings, selected hostnames, primary metrics
- `--fg-primary`: `#abb2bf` — Standard One Dark Pro body text, IPv4 addresses, control labels
- `--fg-secondary`: `#7f848e` — Column headers, MAC addresses, vendor labels, units
- `--fg-muted`: `#5c6370` — Offline indicators, placeholders, relative timestamps

### Semantic Accents
- `--accent-blue`: `#61afef` — Primary selection bar, 100% nominal bandwidth fill, throughput trace, Gateway badge
- `--accent-cyan`: `#56b6c2` — Workstation (`This PC`) badge and live telemetry accent
- `--accent-green`: `#98c379` — Engine active dot, Online status, ARP Defender active, low RTT (`<=25ms`), Restore actions
- `--accent-yellow`: `#e5c07b` — Throttled bandwidth (`1..99%`), moderate RTT (`26..80ms`), Lock-New armed
- `--accent-orange`: `#d19a66` — Sustained shaping warning
- `--accent-red`: `#e06c75` — Severed connection (`Cut` / `0%`), high RTT (`>80ms`), dropped packets
- `--accent-purple`: `#c678dd` — Artificial packet delay (`Lag` switch active)

## Typography & Scannability
- **UI Sans**: `"Segoe UI Variable Text", "Inter", "Segoe UI", system-ui, sans-serif`
- **Telemetry Mono**: `"JetBrains Mono", "Cascadia Mono", "Cascadia Code", Consolas, monospace` with `font-variant-numeric: tabular-nums` enforced via `.num` on all IPs, MACs, RTTs, percentages, and packet counters.

## Layout & Operate Ergonomics
- **4-Column Fixed-Track Device Table**:
  1. `Device`: Borderless `30px` icon well + online indicator dot + resolved hostname + inline role/state pills
  2. `Address & Vendor`: Tabular IPv4 + MAC address + borderless OUI Vendor pill
  3. `Latency & Seen`: Color-coded RTT ms + active lag badge + relative last-seen timestamp
  4. `Bandwidth & Controls`: Always-visible inline `0..100%` range slider, tabular percentage readout, `25%/50%/100%` presets, 1-click `Cut/Restore`, and 1-click `Lag` switch.
- **Flush Collapsible Docks**: Left Sidebar (`220px` / `50px`) and Right Inspector (`336px`) use flush sections without nested card-in-card wrappers.
