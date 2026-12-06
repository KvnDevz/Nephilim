# Nephilim UI Redesign — Raycast macOS Edition

**Date:** 2026-12-06  
**Scope:** Full frontend UI redesign (project-scale)  
**Target Repo:** `C:\Users\ocako\.gemini\antigravity\scratch\Nephilim`  
**Status:** Approved

---

## 1. Intent & Why

Nephilim's existing desktop interface looks and feels like a cluttered IDE clone: muddy flat blue-navy surfaces (`#0d1017`–`#0f1219`, drifted from `DESIGN.md`), rainbow syntax-highlighting pastel pills everywhere, a 40px top bar packed with controls and telemetry, a 412px control cluster permanently bolted onto every device row, verbose subtitles across secondary screens, and a floating Inspector drawer that overlaps the device controls behind it.

The user wants to **discard the entire current visual identity from scratch** and rebuild Nephilim's UI in the spirit of **Raycast macOS** — deep neutral obsidian/graphite surfaces, crisp 1px hairline boundaries, generous breathing room, single-line scannable lists, a flush docked detail pane, keyboard-first action bar (`Enter`, `Ctrl+K`), and an aggressive reduction in text density so the interface feels calm, sharp, and immediate to operate.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Replace the visual language across the entire application (`TitleBar`, `Sidebar`/rail, `Devices`, `Traffic`, `History`, `Settings`, `Toasts`, `Toggle`, `index.css`, and `DESIGN.md`) with a cohesive Raycast macOS obsidian/graphite system.
- Deliver a **low-text, high-signal** Operate-mode interface: single-line device rows, minimal short labels, zero prose paragraphs, and semantic color reserved strictly for active states.
- Implement **Slim Glass Rail + Raycast Workspace** (Approach B) paired with **Clean List + Flush Docked Detail Pane + Bottom Action Bar** (Opsi A).
- Provide responsive keyboard ergonomics (`↑`/`↓`, `/`, `Enter`, `Ctrl+K`, `Ctrl+B`, `Esc`) alongside effortless mouse operation.
- Preserve 100% functional parity with the Rust engine and `src/lib/ipc.ts` (including the non-Tauri browser preview fallback and optimistic slider drag handling).

### Non-Goals
- No changes to the Rust backend (`src-tauri/src/*`), Tauri window config (`src-tauri/tauri.conf.json`), or IPC command signatures in `src/lib/ipc.ts`.
- No new network-layer features beyond client-side UI polish (e.g., filtering existing history rows, copy-to-clipboard, keyboard action menu).
- No light mode or user-selectable theme engine (`PRODUCT.md` anchors usage to evening/dark-room desktop operation; obsidian dark is intentional).
- No macOS traffic-light window controls (`[●][●][●]` on left) or `⌘` glyphs — Windows-native window controls on the right and `Ctrl` keycap labels remain standard. *(Designer call, stated to user with no objection.)*

### Anti-Goals (Failure Conditions Even If Technically Working)
- Any visual carryover from the discarded VS Code One Dark Pro look (navy-blue `#0d1017`/`#0f1219` surfaces, 2px left blue accent bars, pastel rainbow pills).
- Inline sliders, preset clusters, or permanent Cut/Lag buttons inside device list rows.
- Floating/overlay detail drawers that cover the device list.
- Any visible gap, margin, or dark gutter between the device list pane and the docked detail pane (`gap: 0`, flush 1px hairline seam — explicitly called out by the user).
- Text clutter: multi-line verbose rows, long instructional subtitles, uppercase table column headers over simple lists, or persistent low-value telemetry (`OUI DB`, full adapter driver names, subnet strings) crowding the main chrome.

---

## 3. Constraints

- **Stack:** Tauri v2 (`decorations: false`, `1400×880`, min `1120×720`), React 19, TypeScript 5.7, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`.
- **Backend contract:** All data and mutations flow through `useEngine()` (`src/hooks/useEngine.ts`) and `api` (`src/lib/ipc.ts`). Background polling runs every `900ms` with a `1600ms` optimistic overlay; local slider drag state (`draftSpeed`) must continue to prevent polling jitter while dragging.
- **Product non-negotiables (`PRODUCT.md`):**
  - **Reversibility:** `Restore (N)` / `Restore All` must stay immediately reachable whenever any host is shaped, cut, or lagged.
  - **Honesty about state:** Errors from the engine or IPC must surface visibly with clear problem text and dismiss control; never show a device as cut/online contrary to engine state.
  - **Protected hosts:** Gateway (`is_gateway`) and local workstation (`is_self`) cannot be throttled, cut, or lagged; UI must explain this calmly and disable/omit destructive actions for them.
  - **Frameless window ergonomics:** Top bar must preserve `data-tauri-drag-region` / `.drag-region` and `.no-drag` on interactive controls so the desktop window remains easy to drag and snap on Windows.

---

## 4. Approaches Considered

Three structural approaches for translating Raycast macOS to Nephilim (all using Opsi A's clean list + docked detail + action bar) were prototyped visually in the browser companion and compared with the user:

1. **Approach A — Command-First Single Shell (No Sidebar)** *(Initial recommendation)*  
   Dropped the left rail entirely; moved the 4 views into compact top-bar tabs and tucked `ARP Defender` / `Lock New` into the bottom bar and `Ctrl+K`.  
   *Trade-off:* Widest horizontal split and purest Raycast launcher silhouette, but hid the two protection toggles behind menus/Settings.

2. **Approach B — Slim Glass Rail + Raycast Workspace *(Picked by user)***  
   Uses a slim collapsible left rail (`172px` expanded / `52px` collapsed) for the 4 views (`Devices`, `Traffic`, `History`, `Settings`) and permanent 1-click toggles for `Defender` and `Lock New`, paired with a pure Raycast workspace on the right (search bar + flush master-detail split + bottom action bar + `Ctrl+K` popover).  
   *Why picked:* After viewing all three mockups side-by-side, the user selected Approach B so navigation and the two LAN protection switches stay permanently visible and 1-click accessible while keeping the Raycast visual craft and clean list-detail workflow.

3. **Approach C — Pure Raycast Extension Style (Zero Nav Bar + Breadcrumb)**  
   No sidebar and no tab bar; giant search/command bar at the very top, with secondary views reached via quick chips/commands and a `←` back arrow.  
   *Trade-off:* Most minimal chrome, but cramped window drag surface and slower mouse switching between `Devices` and `Traffic`.

---

## 5. Design Specification

> **Attribution convention:** Items marked **[User decision]** come directly from user choices/feedback. Items marked **[Proposal / Designer call]** were proposed by the assistant during brainstorming and accepted in the visual blueprint (or settled as sensible defaults for user review).

### 5.1 Visual System & Design Tokens **[Proposal / Designer call, refined with user feedback]**

- **Neutral Obsidian / Graphite Surface Ladder** (zero blue tint):
  - `--bg-rail`: `#0d0d0f` — Slim left navigation rail
  - `--bg-canvas`: `#111113` — Primary workspace & device list surface
  - `--bg-bar`: `#131316` — Top bar & bottom action bar
  - `--bg-detail`: `#151518` — Flush docked detail pane & secondary view cards
  - `--bg-elevated`: `#1b1b1f` — Hover surfaces, inset inputs, preset buttons, popovers
  - `--bg-active`: `rgba(255, 255, 255, 0.085)` — Active nav item & selected list row pill (with `inset 0 1px 0 rgba(255, 255, 255, 0.06)` subtle top specular highlight)
  - `--bg-active-strong`: `rgba(255, 255, 255, 0.12)` — Active preset segment / pressed state
- **Specular Hairline Borders:**
  - `--border-seam`: `rgba(255, 255, 255, 0.07)` — Structural pane seams (top bar, rail, split divider, action bar, flush detail sections)
  - `--border-control`: `rgba(255, 255, 255, 0.08)` — Chips, dropdowns, inputs, keycaps
  - `--border-popover`: `rgba(255, 255, 255, 0.14)` — Floating popovers (`Ctrl+K`, Adapter menu, Filter menu, Toasts)
- **Foreground Hierarchy** (high-contrast neutral ink):
  - `--fg-primary`: `#f4f4f6` — Primary titles, selected names, active metrics
  - `--fg-secondary`: `#a1a1aa` — Body controls, resting nav labels, values
  - `--fg-muted`: `#71717a` — Inline row subtitles, metadata keys, inactive icons, quiet RTTs
  - `--fg-faint`: `#52525b` — Group labels, subtle timestamps
- **Restrained Semantic Accents** (used *only* for active state signals and brand mark — never decorative):
  - `--accent-brand` / `--accent-danger`: `#ff6363` (soft text `#ff7a7a`, tint `rgba(255, 99, 99, 0.14)`) — Brand mark, Cut state, Dropped packets, Throughput chart stroke
  - `--accent-live`: `#30d158` (soft text `#4ade80`, tint `rgba(48, 209, 88, 0.12)`) — Engine capturing dot, Online status, ARP Defender ON, Restore action
  - `--accent-warn`: `#ffb340` (soft text `#ffc266`, tint `rgba(255, 179, 64, 0.14)`) — Throttled bandwidth (`1..99%`), Lock New ON, Standby dot
  - `--accent-lag`: `#bf5af2` (soft text `#d896ff`, tint `rgba(191, 90, 242, 0.14)`) — Active artificial latency (`lag_in > 0 || lag_out > 0`)
- **Typography:**
  - UI Sans (primary everywhere, including titles, presets, percentages, and Metadata values): `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif` (13px base, medium weight `450–500` — never chunky bold monospace on headings or buttons!). Enforce `font-variant-numeric: tabular-nums` (`.tnum`) on all numbers, IPs, percentages, RTTs, throughput, and timestamps so values never jitter while updating.
  - Monospace (optional subtle use strictly for raw technical strings like data folder paths if needed, never for UI headers, percentages, or button rows).
  - Vector Icons: Crisp monochrome `lucide-react` stroke icons (`16px` in list rows with NO enclosing box, `18px` inside a refined `38×38px` squircle tile in the detail hero). Never OS emojis.
  - Text selection: Keep `user-select: none` on window chrome/controls, but allow `user-select: text` on selectable metadata values (`IP Address`, `MAC Address`, data folder path).

### 5.2 Window Shell: Top Bar & Slim Rail **[User decision: Approach B + low-text simplification]**

#### Top Bar (`38px` height, full-width drag region — whisper-quiet, zero boxed pills)
- **Left:** Compact `18px` coral-crimson `N` brand mark + `Nephilim` (`12.5px` semibold). No subnet or verbose status text.
- **Right (`.no-drag` controls):**
  1. **Single Borderless Status / Adapter Trigger:** Quiet ghost button (no box border at rest; subtle `rgba(255,255,255,0.06)` hover) showing live status dot (`#30d158` capturing / `#ffb340` standby) + live throughput (`18.4 Mb/s` when attached, `Standby` when detached) + muted chevron. Clicking opens an anchored **Adapter Popover** containing: available network interfaces (radio check on active, description + IP), a `Rescan subnet` action (`Ctrl+Shift+R`), and an `Attach` / `Detach` toggle. Replaces the old native `<select>`, `Attach/Capturing` button, `Rescan` pill, and `Restore` pill in the top bar.
  2. **Windows Window Controls:** Flush `38px × 38px` Minimize, Maximize/Restore, and Close buttons separated by a subtle hairline seam (Close hovers with `#ff6363` fill + dark icon).

#### Slim Left Rail (`172px` expanded, `52px` collapsed via button or `Ctrl+B`)
- **Top Nav Group (`4` items, `32px` height, `7px` radius):**
  - `Devices` (count badge = `host_count`, omitted if 0)
  - `Traffic` (count badge = `target_count`, omitted if 0)
  - `History`
  - `Settings`
  - Active item uses `--bg-active` pill with subtle top highlight (NO 2px left blue bar).
- **Hairline Divider** (`rgba(255, 255, 255, 0.06)`).
- **Protection Toggles (no uppercase heading above them to keep text minimal):**
  - `Defender` + compact macOS-style pill switch (`#30d158` when ON)
  - `Lock New` + compact pill switch (`#ffb340` when ON)
  - When rail is collapsed (`52px`), each renders as a centered `32×32px` icon toggle button with tooltip showing current state.
- **Bottom Footer (pinned via `mt-auto`, single hairline border-top):**
  - Expanded: quiet status dot + `Online` / `Off` on left, collapse button (`PanelLeftClose`) on right. Gateway IP, self MAC, and OUI DB count live in `Settings` (and adapter popover), not permanently in the rail.
  - Collapsed: centered expand button (`PanelLeftOpen`).

### 5.3 Primary View: `Devices` **[User decision: Opsi A + low-text + zero-gap flush seam]**

The main workspace to the right of the slim rail consists of 3 stacked vertical regions:

#### A. Search & Filter Bar (`50px` height — authentic Raycast command input)
- **Left:** Clean borderless search input (`15px`, `placeholder="Search devices..."`, no noisy search chrome). Typing filters by hostname, vendor, IP, or MAC. Tiny clear `×` button appears only when query is non-empty.
- **Right:** Single compact Raycast-style **Filter Dropdown** (`All Devices ▾`, `28px` height, `7px` radius, `rgba(255,255,255,0.055)` surface), containing `All Devices`, `Online`, `Limited`, `Cut`, and `Lag` with counts inside the popover.

#### B. Flush Zero-Gap Master-Detail Split (`grid-cols-[40%_60%]` / `flex`, `gap: 0`)
- **Authentic Raycast proportions & flush seam [User decision]:** `40%` left list (`min-w-[290px] max-w-[440px]`) / `60%` right detail (`flex-1`), with **zero gap/gutter** (`gap: 0`) separated solely by a `1px solid rgba(255, 255, 255, 0.07)` hairline seam.
- **Left Pane — Pure Raycast `List` (scrollable, `padding: 10px 8px`):**
  - **Grouping:** At most two quiet groups with inline muted count (e.g., `Active  2`, `Local Network  4`). Omit `Active` when no hosts have rules.
  - **Single-Line Pure Row (`38px` height, `8px` radius, `white-space: nowrap` everywhere — NEVER wraps!):**
    - Follows Raycast's `isShowingDetail={true}` rule: keep rows whisper-clean and move secondary telemetry (`IP`, `MAC`, `Vendor`, `RTT`) to the right Metadata panel.
    - Left: `16px` crisp monochrome `DeviceIcon` (no enclosing box!) + **Display Name** (`13px`, weight `450`/`500`, single-line ellipsis; muted opacity when cut or offline).
    - Right: **minimal single accessory only when meaningful** (strictly `whitespace-nowrap`, never two lines):
      - Cut -> subtle red dot + `Cut` (`#ff7a7a`)
      - Throttled -> subtle amber dot + `50%` (`#ffc266`)
      - Lag only (100% speed) -> subtle purple dot + `+150ms` (`#d896ff`)
      - Protected roles -> quiet muted `Gateway` or `This PC` (`#52525b`)
      - Normal unrestricted devices -> completely empty on the right!
    - Selected row uses smooth Raycast highlight (`rgba(255, 255, 255, 0.09)` + `inset 0 1px 0 rgba(255, 255, 255, 0.06)`, pure white title).
  - **Auto-selection behavior [Designer call]:** When devices load and none is selected (or the currently selected MAC is filtered out), automatically select the first visible device so the right detail pane is always populated when devices exist.
  - **Loading / Empty / Detached States:**
    - Initial load (`loading && devices.length === 0`): subtle single-line skeleton rows.
    - Detached (`!attached`, unconditionally — even when stale cached hosts remain in `devices` after a mid-session detach): centered minimal prompt `"Engine standby"` + 1-click `Attach` button (if an adapter exists). Hides stale cached hosts so the UI never displays outdated `online`/`cut` states or controls that fail with `"Not attached to an adapter"` (upholding `PRODUCT.md`'s Honesty About State). When `!attached`, host-specific shortcuts (`Enter`, `Ctrl+L`, `Ctrl+Backspace`) and host-level items in `Ctrl+K` are omitted/disabled. *(Designer call, settled during builder check.)*
    - Attached & scanning (`attached && devices.length === 0`): subtle spinner + `"Scanning network..."`.
    - Filter empty (`attached && devices.length > 0 && visible.length === 0`): `"No matching devices"` + `Clear filter` button.

- **Right Pane — Authentic Raycast `List.Item.Detail` & `Metadata` (`flex-1`, flush against 1px left seam, scrollable):**
  - **Upper Area (`padding: 20px 22px 18px`, `border-bottom: 1px solid rgba(255, 255, 255, 0.07)`):**
    - **Hero Header:** `38×38px` translucent rounded squircle (`10px` radius, hairline border + subtle top highlight) containing `18px` `DeviceIcon`, beside Device Name (`16px` semibold `#f5f5f7`) and single quiet subtitle (`Infinix · 192.168.1.7`).
    - If **Protected Host** (`is_gateway || is_self`): replaces controls with a single calm inline note (shield icon + `"Protected host — Gateway and this PC cannot be limited or cut."`).
    - If **Controllable Host**:
      - **Ghost Bandwidth Control (zero boxed button grid!):** Clean header (`Bandwidth` left, tabular `50%` right), sleek thin `4px` macOS slider with crisp `14px` white thumb (preserving local `draftSpeed` optimistic drag state so 900ms polling never fights the pointer), and 5 borderless ghost quick-stops (`Cut`, `25%`, `50%`, `75%`, `100%`) where ONLY the active stop gets a subtle translucent pill fill (`rgba(255,255,255,0.09)`).
      - **Compact Inline Lag Row:** Single horizontal row (`Lag` label left; borderless ghost presets `Off`, `50`, `150`, `300`, `500` right — active stop highlighted softly in purple tint — plus a quiet `Split ▾` toggle). Clicking `Split ▾` (or automatically whenever `lag_in !== lag_out`) expands two clean inline numeric inputs (`RX` / `TX`, `0..5000 ms`, commit on blur/Enter) so asymmetric lag stays 1 click away without cluttering the resting view.
  - **Lower Area — Authentic Raycast `Metadata` Table (`padding: 8px 22px 14px`):**
    - Crisp hairline rows (`padding: 8px 0`, `border-bottom: 1px solid rgba(255, 255, 255, 0.055)`), muted keys on left, clean sans `tabular-nums` values on right:
      1. `Status` — Raycast **TagList** pills (`Online` green, `Offline` muted, `Throttled` amber, `Cut` crimson, plus `+150 ms` purple tag when lagged, or `Gateway` / `This PC` neutral tag).
      2. `IP Address` — `192.168.1.7` (hover reveals subtle copy icon).
      3. `MAC Address` — `42:B9:EB:81:67:17` (hover reveals subtle copy icon).
      4. `RTT` — `42 ms` (or `—`).
      5. `Last Seen` — `2s ago`.
  - When no device is available (empty/detached list), the detail pane shows a quiet centered placeholder (`"Select a device"`).

#### C. Bottom Action Bar (`36px` height, flush at bottom of workspace)
- **Left:** Live status dot + ultra-short summary (`2 active` when `target_count > 0`, otherwise `6 online` when attached, or `Standby`), plus a quiet clickable emerald text action `· Restore all` shown only when `target_count > 0` (keeps reversibility 1 click away without crowding the top bar).
- **Right:**
  - Primary context action button (when a controllable host is selected): `Cut` + `<kbd>↵</kbd>` (or `Restore` + `<kbd>↵</kbd>` when cut). Hidden/disabled cleanly when selected host is protected or none selected.
  - Vertical hairline separator.
  - `Actions` + `<kbd>Ctrl</kbd><kbd>K</kbd>` button toggling the Actions Popover.

#### D. Raycast `Ctrl+K` Actions Popover **[Proposal / Designer call]**
- Anchored above the bottom-right `Actions` button (`position: fixed` or portal-safe overlay so no ancestor `overflow: hidden` clips it), `width: 248px`, dark glass background (`rgba(22, 22, 26, 0.96)` with subtle backdrop blur & `1px solid rgba(255, 255, 255, 0.14)` border).
- Includes a mini filter input (`Filter actions...`) at top + arrow-key navigable action list (`↑`/`↓` highlight, `↵` execute & close, `Esc` / outside click closes):
  - **Host actions** (when a host is selected):
    - `Cut Connection` / `Restore Access` (`↵`) *(controllable only)*
    - `Set Speed 25%` / `Set Speed 50%` / `Set Speed 75%` / `Restore 100%` *(controllable only)*
    - `Toggle 150ms Lag` (`Ctrl+L`) *(controllable only)*
    - `Reset Device Rules` (`Ctrl+Backspace`) *(controllable only)*
    - `Copy IPv4` (`Ctrl+C` when no text selected)
    - `Copy MAC`
  - **Network & App actions:**
    - `Rescan Subnet` (`Ctrl+Shift+R`)
    - `Restore All Devices` *(when `target_count > 0`)*
    - `Ping Gateway`
    - `Toggle ARP Defender`
    - `Toggle Lock New`
    - `Go to Traffic` / `Go to History` / `Go to Settings`

### 5.4 Secondary Views (Consistent Low-Text Raycast Diet) **[Proposal / Designer call, refined per user feedback]**

All secondary views render inside the same right-hand workspace (to the right of the Slim Rail) and include the same `36px` bottom Action Bar tailored to the active view.

#### `Traffic`
- **Top Throughput Area:** Large tabular live rate (`18.4 Mb/s`) + quiet `Peak` readout on left, compact `RX / TX / Drop` counters on right, over a crisp SVG area chart (`#ff6363` 1.5px stroke + vertical fade gradient, subtle hairline horizontal rules). Zero subtitle paragraphs.
- **Compact Metrics Strip:** Clean single-row or 3-col hairline summary (`Hosts`, `Active Rules`, `Gateway`).
- **Active Rules List:** Single-line rows identical in craft to `Devices` (device icon, name, IP, status accessory `50%` / `Cut` / `+150ms`, right-aligned `Restore` button). Quiet empty state (`"All devices at 100%"`) when none shaped.
- **Bottom Action Bar:** Left: engine status; Right: `Restore All` (when `target_count > 0`) + `Actions Ctrl K`.

#### `History`
- **Top Filter Bar (`46px`):** `Filter history...` search input + compact action-type dropdown (`All`, `Speed`, `Cut`, `Lag`, `Restore`, `Defender`, `Lock New`, `Attach`).
- **Client-side `Cut` Normalization *(Designer call, settled during builder check)*:** Because `src-tauri/src/engine.rs` logs `0%` cuts as `kind: "speed"` with `detail: "0%"` (and `src/lib/ipc.ts` mocks `"Bandwidth set to 0% (Cut)"`), the frontend derives an effective action kind client-side without touching Rust: any entry where `kind === "cut"` OR (`kind === "speed"` and `/\b0%\b|\(cut\)/i.test(detail)`) is classified as `Cut` (styled with the crimson `Cut` label, included under the `Cut` filter, and excluded from the `Speed` filter so `Speed` strictly lists non-zero throttling events).
- **Event List:** Clean single-line `36px` rows separated by subtle hairlines (no verbose 5-column table header): semantic action label (`Cut`, `Lag`, `Speed`, `Restore`, `Defender`, `Lock New`, `Attach`), tabular IP, concise detail string, right-aligned compact timestamp.
- **Bottom Action Bar:** Left: `N events`; Right: `Refresh Ctrl R` + `Actions Ctrl K`.

#### `Settings`
- Centered single column (`max-w-[560px]`, generous vertical padding) of macOS/Raycast Preferences inset panels (`#151518` with `1px solid rgba(255, 255, 255, 0.08)` border and internal hairline dividers) — short labels + concise 1-line hints (no multi-line paragraphs):
  1. **Protection:** `ARP Defender` toggle (short hint: `"Pin gateway MAC to block spoofing"`) + `Lock New` toggle (`"Auto-cut unfamiliar devices"`).
  2. **Diagnostics:** `Gateway Probe` row with `Ping` button + inline green/red result pill on run, followed by compact key-value rows (`Engine`, `Gateway IP`, `Gateway MAC`, `This PC IP`, `This PC MAC`, `OUI DB`).
  3. **Storage:** `Data Folder` showing monospace path (`dataDir`) with 1-click copy button (and quiet filename note `hostnames.json · history.jsonl`).
- **Bottom Action Bar:** Left: `Nephilim v1.0`; Right: `Ping Gateway ↵` + `Actions Ctrl K`.

### 5.5 Keyboard Shortcuts & Focus Rules **[Proposal / Designer call]**

- `Ctrl+K` — Toggle Actions Popover (works globally from any view).
- `Ctrl+1` / `Ctrl+2` / `Ctrl+3` / `Ctrl+4` — Switch between `Devices`, `Traffic`, `History`, `Settings`.
- `Ctrl+B` — Toggle Slim Rail collapse.
- `Ctrl+Shift+R` — Rescan subnet.
- `/` or `Ctrl+F` — Focus search input (on `Devices` or `History`). Ignored if user is already typing in a text/number input.
- `↑` / `↓` — Move device selection on `Devices` (works even while the search input is focused, matching Raycast behavior; when Actions Popover is open, navigates popover items instead).
- `Enter` — On `Devices` (when popover is closed and not editing a Lag number input): toggles Cut/Restore on selected controllable host. When popover is open: runs highlighted action.
- `Ctrl+L` — Toggle 150ms symmetric lag on selected controllable host (`Devices`).
- `Ctrl+Backspace` — Reset rules on selected controllable host (`Devices`).
- `Esc` — Priority order: close open popover (Actions / Adapter / Filter) -> clear search query -> blur input.

### 5.6 Overlays & Feedback
- **Toasts (`Toasts.tsx`):** Floating Raycast pill at `bottom-12 right-4` above the bottom action bar; dark glass surface (`rgba(24, 24, 28, 0.94)` + hairline border + subtle icon), crisp error contrast (`#ff7a7a` icon + high-legibility text), `role="alert"` for errors, dismissible.
- **Popovers (Adapter, Filter, Actions):** All floating popovers escape overflow clipping (`fixed` or positioned outside scrolling containers), support `Esc` and outside-click dismissal, and animate crisply (`120–150ms`).

### 5.7 Repo Documentation & Housekeeping
- Update `DESIGN.md` at the end of implementation to document the new **Raycast Obsidian** design system (replacing the outdated VS Code One Dark Pro specification).
- Add `.superpowers/` to `.gitignore` so brainstorm mockup artifacts stay untracked.

---

## 6. What's Left to the Builder

- **Component file layout:** Whether to refactor existing files in-place (`DeviceTable.tsx`, `DeviceRow.tsx`, `Inspector.tsx`) or replace them with semantic names (`DeviceList.tsx`, `DeviceDetail.tsx`, `ActionBar.tsx`, `ActionMenu.tsx`, `AdapterMenu.tsx`) while updating `App.tsx` imports cleanly.
- **Animation implementation:** Choosing between lightweight CSS transitions (`120–180ms cubic-bezier(0.2, 0, 0, 1)`) and `motion/react` `AnimatePresence` for popovers and toasts (keeping Operate-mode crispness with zero sluggish choreography).
- **Exact CSS token organization:** Structuring custom properties and Tailwind v4 utilities inside `src/index.css` and styling the custom range slider track/thumb cleanly across Chromium WebView2 (Windows Tauri runtime).
- **Testing & Visual Verification:** Running `npm.cmd run build` (`tsc --noEmit && vite build`), launching `npm.cmd run dev` to visually inspect every view (`Devices`, `Traffic`, `History`, `Settings`, `Ctrl+K` popover, Adapter popover, Protected Host detail, Detached/Empty states, and `1120×720` min-width window), and running the Impeccable design detector over changed files.
