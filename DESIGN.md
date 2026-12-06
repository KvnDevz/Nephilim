# Design System — Nephilim (Raycast Obsidian Edition)

## Aesthetic Direction
- **Domain:** Windows LAN traffic shaper & ARP governance desktop utility (Tauri v2 + React 19)
- **Mode:** Operate — calm, low-text, keyboard-first desktop instrument inspired by Raycast macOS
- **Theme Polarity:** Intentional Dark Mode — neutral obsidian/graphite luminance layers with zero blue-navy tint
- **Structural Craft:** Flush zero-gap panes (`gap: 0`) separated by crisp `1px` specular hairlines (`rgba(255, 255, 255, 0.07)`), subtle top inner highlights on active pills (`inset 0 1px 0 rgba(255, 255, 255, 0.06)`), zero nested cards, and zero decorative borders or 2px left accent bars.

## Color Tokens

### Surfaces
- `--bg-rail`: `#0d0d0f` — Slim collapsible navigation rail (`172px` / `52px`)
- `--bg-canvas`: `#111113` — Primary workspace surface, search bar, and device list
- `--bg-bar`: `#131316` — Whisper-quiet `38px` top drag bar and `36px` bottom action bar
- `--bg-detail`: `#151518` — Flush docked `List.Item.Detail` pane, chart container, and Preferences inset groups
- `--bg-elevated`: `#1b1b1f` — Elevated control fills
- `--bg-popover`: `rgba(22, 22, 26, 0.96)` — Floating Raycast popovers (`Ctrl+K` Actions, Adapter menu, Filter dropdowns, Toasts) with `backdrop-blur-xl`
- `--bg-active`: `rgba(255, 255, 255, 0.085)` — Active nav item and selected list row pill
- `--bg-active-strong`: `rgba(255, 255, 255, 0.12)` — Pressed or emphasized control fill

### Borders
- `--border-seam`: `rgba(255, 255, 255, 0.07)` — Structural pane dividers
- `--border-subtle`: `rgba(255, 255, 255, 0.055)` — Metadata and event row hairlines
- `--border-control`: `rgba(255, 255, 255, 0.08)` — Dropdown triggers, inset inputs, preference groups
- `--border-popover`: `rgba(255, 255, 255, 0.14)` — Floating popover outlines

### Foreground Hierarchy
- `--fg-primary`: `#f4f4f6` — Titles, active items, metadata values, primary readouts
- `--fg-secondary`: `#a1a1aa` — Resting body labels and icon strokes
- `--fg-muted`: `#71717a` — Metadata keys, section labels, secondary readouts, resting nav labels
- `--fg-faint`: `#52525b` — Counts, muted role labels (`Gateway`, `This PC`), compact timestamps

### Restrained Semantic Accents (Active States Only)
- `--accent-brand` / `--accent-danger`: `#ff6363` (`#ff7a7a` text, `rgba(255, 99, 99, 0.14)` tint) — Brand mark, Cut state, Dropped packets, Traffic trace stroke
- `--accent-live`: `#30d158` (`#4ade80` text, `rgba(48, 209, 88, 0.12)` tint) — Capturing status dot, Online tag, ARP Defender switch, Restore actions
- `--accent-warn`: `#ffb340` (`#ffc266` text, `rgba(255, 179, 64, 0.14)` tint) — Throttled bandwidth (`1..99%`), Lock New switch, Standby dot
- `--accent-lag`: `#bf5af2` (`#d896ff` text, `rgba(191, 90, 242, 0.14)` tint) — Active latency injection

## Typography & Icons
- **UI Sans:** `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif` (`13px` base) with `.tnum` (`font-variant-numeric: tabular-nums`) on all numbers, IPs, MACs, percentages, RTTs, throughput, and timestamps.
- **Monospace (`.mono`):** Reserved strictly for file paths and local storage filenames (`hostnames.json`, `history.jsonl`).
- **Icons:** Crisp `lucide-react` monochrome stroke icons (`16px` bare in list rows, `18px` inside `38×38px` squircle tile in Detail hero). Zero OS emojis.
- **Selective Text Selection:** Global chrome uses `user-select: none`; telemetry values (`IP Address`, `MAC Address`, `Data Folder`) carry `.selectable` for direct copy.

## Layout & Interaction Architecture
- **Top Bar (`38px`):** Frameless Windows drag bar with `N Nephilim` brand on left; single borderless status trigger (`● 18.4 Mb/s ▾` / `Standby ▾`) opening the anchored Adapter Popover (`Interface`, `Rescan Subnet`, `Attach/Detach`) beside flush Windows window controls on right.
- **Slim Glass Rail (`172px` / `52px`):** 4 views (`Devices`, `Traffic`, `History`, `Settings`), hairline divider, permanent 1-click `Defender` & `Lock New` macOS pill toggles, and quiet `Online`/`Off` + collapse (`Ctrl+B`) footer.
- **Devices Workspace:** Full-width `50px` Search Bar (`Search devices...` + `All Devices ▾` dropdown), flush zero-gap `40%` / `60%` Master-Detail split (`DeviceList` single-line non-wrapping `38px` rows grouped into `Active` and `Local Network`; `DeviceDetail` upper hero + ghost slider/stops + inline `Lag` with on-demand `Split ▾` RX/TX + lower Raycast `Metadata` table), and `36px` bottom `ActionBar` (`Restore all` link when rules active, `Cut ↵`, `Actions Ctrl K`).
- **Keyboard Ergonomics:** `↑`/`↓` list navigation (works even while search is focused), `Enter` Cut/Restore, `Ctrl+K` filterable Actions Popover, `Ctrl+1..4` view switching, `Ctrl+B` rail toggle, `/` or `Ctrl+F` search focus, `Ctrl+L` lag toggle, `Ctrl+Backspace` reset rules, `Ctrl+Shift+R` rescan, and `Esc` cascade (popover → search → blur).
