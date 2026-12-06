# Nephilim Raycast macOS UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Nephilim's entire frontend UI from scratch with a low-text **Raycast macOS** obsidian/graphite interface using Approach B (Slim Glass Rail + Raycast Workspace) and Opsi A (clean single-line 40% list + flush zero-gap 60% detail/metadata pane + bottom action bar + `Ctrl+K` actions popover).

**Architecture:** Extract testable pure TypeScript modules under `src/lib/` (`devices.ts`, `history.ts`, `shortcuts.ts`) verified via Node 24's built-in `node:test`, replace design tokens in `src/index.css`, rebuild the window shell (`TitleBar`, `Sidebar`, `ActionBar`, `ActionMenu`), swap the old `DeviceTable`/`DeviceRow`/`Inspector` for `DeviceList` + `DeviceDetail`, simplify `TrafficView`/`HistoryView`/`SettingsView`, and wire global keyboard ergonomics in `src/App.tsx` without touching Rust (`src-tauri/`) or IPC contracts (`src/lib/ipc.ts`, `src/hooks/useEngine.ts`).

**Tech Stack:** Tauri v2 (`1400×880`, min `1120×720`, `decorations: false`), React 19, TypeScript 5.7 (`strict: true`), Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`, Node 24 built-in `node:test` (zero new dependencies).

**Spec:** `docs/superpowers/specs/2026-12-06-raycast-ui-redesign-design.md`

## Global Constraints

- **No backend or IPC changes:** Do not modify `src-tauri/*`, `src/lib/ipc.ts`, or `src/hooks/useEngine.ts`; all mutations and 900ms polling with 1600ms optimistic overlays remain untouched.
- **No new packages:** Do not add npm dependencies; use existing React 19, Tailwind v4, `lucide-react`, `motion`, and Node 24 built-in `node:test`.
- **Windows shell rule:** Run npm/node commands via `npm.cmd` and `node` in PowerShell (PS execution policy blocks `npm.ps1`).
- **Impeccable craft gate:** Read `C:\Users\ocako\.gemini\config\skills\impeccable\reference\craft-floor.md` before making the first UI edit, and run `C:\Users\ocako\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json <changed targets>` once UI changes finish.
- **Hard aesthetic bans:** Zero blue-navy IDE surfaces (`#0d1017`, `#0f1219`, `#12151e`, `#161a24`), zero One Dark Pro pastel badges (`#61afef`, `#98c379`, `#e5c07b`, `#c678dd`), zero OS emojis as icons, zero 2px left accent bars, zero horizontal gap (`gap: 0`) between list and detail pane, zero overlapping inspector drawers, zero multi-line wrapped list rows, zero prose paragraphs.
- **Windows-native chrome:** Keep frameless drag regions (`data-tauri-drag-region` / `.drag-region` / `.no-drag`), Windows minimize/maximize/close on the top right, and `Ctrl` keycap labels (no macOS traffic lights or `⌘`).
- **Product non-negotiables (`PRODUCT.md`):** Reversibility (`Restore all` always reachable when `target_count > 0`), Honesty about state (visible errors; hide stale hosts when detached), Protected Hosts (refuse to throttle/cut/lag `is_gateway || is_self`).

## Review Focus

1. **Detached mid-session with stale cached hosts (`!attached && devices.length > 0`):** `Devices` must unconditionally hide cached hosts, display `"Engine standby"` + 1-click `Attach`, and disable host-scoped shortcuts (`Enter`, `Ctrl+L`, `Ctrl+Backspace`) and host items in `Ctrl+K`. *(Pinned in Tasks 1, 2, 4.)*
2. **Typing inside inputs vs. global keyboard shortcuts:** When focus is inside a text/number input, `/` and `Ctrl+Backspace` must not hijack typing, `Enter` inside a Lag RX/TX number input must commit lag instead of toggling Cut, and `Ctrl+C` must not run when text is selected; conversely, `↑`/`↓` inside the `Devices` search input MUST still navigate the device list. *(Pinned in Task 2.)*
3. **Selection fallback when filters or polls drop the selected MAC:** `resolveSelection` must auto-select the first visible host in `Active`-then-`Local Network` display order, or return `null` cleanly when zero hosts match. *(Pinned in Task 1.)*
4. **History `Cut` classification against Rust `"0%"` and preview `"(Cut)"` entries without misclassifying `"50%"` or `"100%"`:** Client-side normalization must classify both `"0%"` and `"Bandwidth set to 0% (Cut)"` as `cut`, exclude them from `speed`, and keep `"50%"`/`"100%"` under `speed`. *(Pinned in Task 2.)*
5. **Optimistic slider drag & asymmetric lag preservation across 900ms polling:** Dragging the slider in `DeviceDetail` must hold local `draftSpeed` without snapping back mid-drag, and hosts with `lag_in !== lag_out` must auto-reveal the `Split` RX/TX inputs while committing only the edited direction (`onLag(v, null)` / `onLag(null, v)`). *(Pinned in Tasks 1, 4.)*

---

## File Structure Map

| Action | File | Responsibility |
|---|---|---|
| Modify | `.gitignore` | Ignore `.superpowers/` brainstorm artifacts |
| Modify | `src/index.css` | Raycast Obsidian CSS variables, `.tnum`, `.selectable`, `.rc-slider`, clean scrollbar |
| Create | `src/lib/devices.ts` | Pure device filtering, grouping (`active` / `local`), auto-selection, display name, single-accessory formatter, speed/lag clamping |
| Create | `src/lib/history.ts` | Pure history `cut` normalization, search/kind filtering, compact timestamp formatting |
| Create | `src/lib/shortcuts.ts` | Pure keyboard shortcut resolver with focus & overlay precedence rules |
| Create | `tests/devices.test.ts` | `node:test` unit suite for `src/lib/devices.ts` |
| Create | `tests/history.test.ts` | `node:test` unit suite for `src/lib/history.ts` |
| Create | `tests/shortcuts.test.ts` | `node:test` unit suite for `src/lib/shortcuts.ts` |
| Modify | `src/components/Toggle.tsx` | Compact `26×15px` macOS/Raycast pill switch (`live` green / `warn` amber) |
| Modify | `src/components/DeviceIcon.tsx` | Crisp `lucide-react` stroke icons mapped to neutral & semantic Raycast tokens |
| Modify | `src/components/Toasts.tsx` | Floating dark-glass pill toast above bottom action bar (`role="alert"` on errors) |
| Create | `src/components/ActionBar.tsx` | Shared `36px` flush Raycast bottom action bar |
| Create | `src/components/ActionMenu.tsx` | Fixed-position `Ctrl+K` filterable Raycast actions popover |
| Modify | `src/components/TitleBar.tsx` | Whisper-quiet `38px` top drag bar with single borderless status trigger + Adapter Popover + Windows window controls |
| Modify | `src/components/Sidebar.tsx` | Collapsible `172px`/`52px` Slim Glass Rail (4 views, `Defender` & `Lock New`, `Online`/`Off` footer) |
| Create | `src/components/DeviceList.tsx` | Exports `DeviceSearchBar` (full-width `50px` Raycast search bar + `All Devices ▾` filter popover) and `DeviceList` (`40%` single-line grouped list + standby/empty/skeleton states) |
| Create | `src/components/DeviceDetail.tsx` | Flush `60%` `List.Item.Detail` hero, ghost slider & stops, inline lag + on-demand `Split ▾` RX/TX, and Raycast `Metadata` table |
| Delete | `src/components/DeviceTable.tsx`, `DeviceRow.tsx`, `Inspector.tsx` | Replaced by `DeviceList.tsx` and `DeviceDetail.tsx` |
| Modify | `src/components/TrafficView.tsx` | Low-text Raycast throughput chart (`#ff6363`), hairline metrics, active rules list, `ActionBar` |
| Modify | `src/components/HistoryView.tsx` | Low-text filterable audit log using `normalizeHistoryKind`, single-line rows, `ActionBar` |
| Modify | `src/components/SettingsView.tsx` | Centered macOS Preferences inset panels (Protection, Diagnostics, Storage), `ActionBar` |
| Modify | `src/App.tsx`, `index.html` | Wire Approach B shell, global shortcuts, `ActionMenu`, remove old status footer |
| Modify | `DESIGN.md` | Document the shipped Raycast macOS Obsidian design system |

---

### Task 1: Housekeeping, Design Tokens & Pure Device Domain Helpers

**Files:**
- Modify: `.gitignore`
- Modify: `src/index.css`
- Create: `src/lib/devices.ts`
- Test: `tests/devices.test.ts`

**Interfaces:**
- Consumes: `Host` type from `src/lib/ipc.ts` (type-only import)
- Produces (`src/lib/devices.ts`):
  - `export type FilterKey = "all" | "online" | "shaped" | "cut" | "lag";`
  - `export type AccessoryTone = "danger" | "warn" | "lag" | "muted";`
  - `export type RowAccessory = { text: string; tone: AccessoryTone; dot: boolean } | null;`
  - `export function displayName(h: Host): string`
  - `export function isHostProtected(h: Host): boolean`
  - `export function isHostControlled(h: Host): boolean`
  - `export function isHostAsymmetricLag(h: Host): boolean`
  - `export function filterHosts(devices: Host[], query: string, filter: FilterKey): Host[]`
  - `export function groupHosts(visible: Host[]): { active: Host[]; local: Host[]; ordered: Host[] }`
  - `export function resolveSelection(ordered: Host[], selectedMac: string | null, attached: boolean): string | null`
  - `export function formatRowAccessory(h: Host): RowAccessory`
  - `export function clampSpeed(v: number): number`
  - `export function clampLag(v: number): number`

- [ ] **Step 1: Add `.superpowers/` to `.gitignore`**

Append `.superpowers/` under a `# Local brainstorm artifacts` comment at the bottom of `.gitignore`.

- [ ] **Step 2: Write failing unit tests in `tests/devices.test.ts`**

Create `tests/devices.test.ts` using `node:test` and `node:assert/strict` importing from `../src/lib/devices.ts`:
- `test("groupHosts puts shaped, cut, and lagged hosts in active and unrestricted in local, preserving ordered list")` — asserts `active` holds cut/throttled/lagged hosts, `local` holds 100%-unlagged hosts, and `ordered` equals `[...active, ...local]`.
- `test("resolveSelection returns null when detached even if cached hosts exist")` — asserts `resolveSelection([hostA], hostA.mac, false) === null`.
- `test("resolveSelection preserves valid selection and falls back to first ordered host when filtered out or null")` — asserts `resolveSelection([a, b], null, true) === a.mac`, `resolveSelection([a, b], b.mac, true) === b.mac`, `resolveSelection([b], a.mac, true) === b.mac`, and `resolveSelection([], a.mac, true) === null`.
- `test("formatRowAccessory returns single non-wrapping accessory per priority: cut > throttled > lag-only > role > null")` — asserts:
  - cut (`speed: 0`) -> `{ text: "Cut", tone: "danger", dot: true }`
  - throttled (`speed: 50`, even with lag) -> `{ text: "50%", tone: "warn", dot: true }`
  - lag-only (`speed: 100, lag_in: 150, lag_out: 150`) -> `{ text: "+150ms", tone: "lag", dot: true }`
  - gateway -> `{ text: "Gateway", tone: "muted", dot: false }`
  - self -> `{ text: "This PC", tone: "muted", dot: false }`
  - normal unrestricted phone -> `null`
- `test("filterHosts filters by query across hostname, ip, mac, vendor and by filter key")` — asserts `cut`, `shaped`, `lag`, `online`, and case-insensitive search.
- `test("isHostAsymmetricLag and clamping helpers enforce spec bounds")` — asserts `isHostAsymmetricLag` is `true` iff `lag_in !== lag_out`, `clampSpeed(-5) === 0`, `clampSpeed(104.6) === 100`, `clampLag(-10) === 0`, `clampLag(9999) === 5000`.

- [ ] **Step 3: Run tests to confirm failure**

Run: `node --test tests/devices.test.ts`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `src/lib/devices.ts`).

- [ ] **Step 4: Implement `src/lib/devices.ts`**

Implement every exported type and function listed in Interfaces above (use `import type { Host } from "./ipc.ts"` so Node 24 native TS stripping runs cleanly alongside Vite/tsc). `displayName` preserves exact fallback order (`hostname` -> `"Default Gateway"` -> `"This Workstation"` -> `${vendor} (${lastOctet})` -> `Host ${ip}`).

- [ ] **Step 5: Run tests to verify pass**

Run: `node --test tests/devices.test.ts`
Expected: PASS (all 6 tests passing).

- [ ] **Step 6: Replace design tokens & base styles in `src/index.css`**

Before editing any UI/CSS file, read `C:\Users\ocako\.gemini\config\skills\impeccable\reference\craft-floor.md`.
Replace `src/index.css` with the exact Raycast Obsidian token set from Spec Section 5.1:
- Surfaces: `--bg-rail: #0d0d0f`, `--bg-canvas: #111113`, `--bg-bar: #131316`, `--bg-detail: #151518`, `--bg-elevated: #1b1b1f`, `--bg-popover: rgba(22, 22, 26, 0.96)`, `--bg-active: rgba(255, 255, 255, 0.085)`, `--bg-active-strong: rgba(255, 255, 255, 0.12)`.
- Borders: `--border-seam: rgba(255, 255, 255, 0.07)`, `--border-subtle: rgba(255, 255, 255, 0.055)`, `--border-control: rgba(255, 255, 255, 0.08)`, `--border-popover: rgba(255, 255, 255, 0.14)`.
- Ink: `--fg-primary: #f4f4f6`, `--fg-secondary: #a1a1aa`, `--fg-muted: #71717a`, `--fg-faint: #52525b`.
- Semantic accents + soft text & tint tokens: `--accent-brand`/`--accent-danger: #ff6363` (`#ff7a7a`, `rgba(255,99,99,0.14)`), `--accent-live: #30d158` (`#4ade80`, `rgba(48,209,88,0.12)`), `--accent-warn: #ffb340` (`#ffc266`, `rgba(255,179,64,0.14)`), `--accent-lag: #bf5af2` (`#d896ff`, `rgba(191,90,242,0.14)`).
- Fonts: `--font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`; `--font-mono: "JetBrains Mono", "Cascadia Mono", Consolas, monospace`.
- Utilities: `.tnum` (`font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1`), `.num` (alias keeping mono only where explicitly used, e.g. file paths), `.selectable` (`user-select: text; -webkit-user-select: text`), `.drag-region`/`.no-drag`, subtle neutral scrollbar (`rgba(255,255,255,0.12)`), and `input[type="range"].rc-slider` (`4px` height, `--track-fill` / `--track-pct` gradient over `rgba(255,255,255,0.1)`, `14px` crisp `#ffffff` thumb with subtle dark elevation shadow).

- [ ] **Step 7: Verify TypeScript build & commit**

Run: `node --test tests/devices.test.ts` and `npm.cmd run build`
Expected: Tests PASS; Vite/tsc build PASSES (old components still compile cleanly since CSS tokens don't break TS).
Commit:
```powershell
git add .gitignore src/index.css src/lib/devices.ts tests/devices.test.ts
git commit -m "feat(ui): add Raycast Obsidian tokens and pure device state helpers"
```

---

### Task 2: Pure History Normalization & Keyboard Shortcut Router

**Files:**
- Create: `src/lib/history.ts`
- Create: `src/lib/shortcuts.ts`
- Test: `tests/history.test.ts`
- Test: `tests/shortcuts.test.ts`

**Interfaces:**
- Consumes: `HistoryEntry` from `src/lib/ipc.ts` (type-only import)
- Produces (`src/lib/history.ts`):
  - `export type HistoryKind = "all" | "speed" | "cut" | "lag" | "restore" | "defender" | "lock_new" | "attach";`
  - `export type EffectiveHistoryKind = Exclude<HistoryKind, "all"> | "other";`
  - `export function normalizeHistoryKind(entry: Pick<HistoryEntry, "kind" | "detail">): EffectiveHistoryKind`
  - `export function filterHistory(entries: HistoryEntry[], query: string, kind: HistoryKind): HistoryEntry[]`
  - `export function formatHistoryTime(ts: string): string`
- Produces (`src/lib/shortcuts.ts`):
  - `export type AppView = "devices" | "traffic" | "history" | "settings";`
  - `export type KeyEventLike = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; targetTag: string; targetType?: string; isSearchInput?: boolean; hasTextSelection?: boolean };`
  - `export type ShortcutContext = { view: AppView; attached: boolean; hasControllableSelection: boolean; anyPopoverOpen: boolean; searchHasQuery: boolean };`
  - `export type KeyAction = | { type: "toggle_actions" } | { type: "switch_view"; view: AppView } | { type: "toggle_rail" } | { type: "rescan" } | { type: "refresh_history" } | { type: "focus_search" } | { type: "move_selection"; delta: -1 | 1 } | { type: "toggle_cut" } | { type: "toggle_lag" } | { type: "reset_device" } | { type: "ping_gateway" } | { type: "copy_ip" } | { type: "escape"; step: "close_popover" | "clear_search" | "blur" } | null;`
  - `export function resolveKeyAction(ev: KeyEventLike, ctx: ShortcutContext): KeyAction`

- [ ] **Step 1: Write failing tests in `tests/history.test.ts` and `tests/shortcuts.test.ts`**

In `tests/history.test.ts`:
- `test("normalizeHistoryKind classifies Rust 0% and preview (Cut) speed entries as cut, preserving non-zero speed")` — asserts `{ kind: "speed", detail: "0%" }` -> `"cut"`, `{ kind: "speed", detail: "Bandwidth set to 0% (Cut)" }` -> `"cut"`, `{ kind: "cut", detail: "..." }` -> `"cut"`, `{ kind: "speed", detail: "50%" }` -> `"speed"`, `{ kind: "speed", detail: "100%" }` -> `"speed"`, `{ kind: "defend", detail: "..." }` -> `"defender"`.
- `test("filterHistory partitions Cut out of Speed and filters case-insensitively across ip, mac, detail")` — asserts `filterHistory(entries, "", "cut")` returns only 0%/Cut entries and `filterHistory(entries, "", "speed")` excludes them.
- `test("formatHistoryTime returns compact HH:MM:SS for ISO timestamps and falls back safely")` — asserts `"2026-10-29T14:04:12Z"` -> `"14:04:12"`.

In `tests/shortcuts.test.ts`:
- `test("global shortcuts Ctrl+K, Ctrl+1..4, Ctrl+B, Ctrl+Shift+R resolve across views")`
- `test("ArrowUp and ArrowDown move selection on Devices even when focus is inside the search input, but not inside Lag number inputs or open popovers")`
- `test("Enter toggles Cut only on Devices when attached, controllable, no popover open, and not inside a number input")` — asserts returns `null` when `!attached`, when `!hasControllableSelection`, when `targetType === "number"`, or when `anyPopoverOpen`.
- `test("Ctrl+L and Ctrl+Backspace do nothing when detached or inside inputs")` — asserts `null` when `!attached` or typing in `<input>`.
- `test("Ctrl+C triggers copy_ip only when no text is selected and not inside an input")`
- `test("Escape obeys priority cascade: close_popover -> clear_search -> blur")`

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/history.test.ts tests/shortcuts.test.ts`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `src/lib/history.ts` and `src/lib/shortcuts.ts`**

Implement both modules per Interfaces and test assertions above. In `normalizeHistoryKind`, map `"defend"` -> `"defender"`, and match `/\b0%\b|\(cut\)/i.test(entry.detail)` when `entry.kind === "speed"`.

- [ ] **Step 4: Run all unit tests to verify pass & commit**

Run: `node --test tests/devices.test.ts tests/history.test.ts tests/shortcuts.test.ts`
Expected: PASS (all tests green).
Commit:
```powershell
git add src/lib/history.ts src/lib/shortcuts.ts tests/history.test.ts tests/shortcuts.test.ts
git commit -m "feat(ui): add history normalization and keyboard shortcut router"
```

---

### Task 3: Core Raycast Primitives & Window Shell (`Toggle`, `DeviceIcon`, `Toasts`, `ActionBar`, `ActionMenu`, `TitleBar`, `Sidebar`)

**Files:**
- Modify: `src/components/Toggle.tsx`
- Modify: `src/components/DeviceIcon.tsx`
- Modify: `src/components/Toasts.tsx`
- Create: `src/components/ActionBar.tsx`
- Create: `src/components/ActionMenu.tsx`
- Modify: `src/components/TitleBar.tsx`
- Modify: `src/components/Sidebar.tsx`

**Interfaces:**
- Consumes: `AppView` from `src/lib/shortcuts.ts`, `Adapter`/`EngineStatus`/`Host`/`isTauri` from `src/lib/ipc.ts`, `displayName`/`isHostProtected` from `src/lib/devices.ts`, `cn`/`formatBits` from `src/lib/format.ts`.
- Produces:
  - `Toggle({ checked, onChange, disabled, label, tone }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string; tone?: "live" | "warn" | "danger" })`
  - `DeviceIcon({ kind, tone, size }: { kind: Host["kind"] | "self"; tone?: "default" | "bright" | "warn" | "danger" | "muted"; size?: number })`
  - `ActionBar({ statusDot, statusText, showRestoreAll, onRestoreAll, primaryAction, onOpenActions }: { statusDot: "live" | "warn" | "muted"; statusText: string; showRestoreAll?: boolean; onRestoreAll?: () => void; primaryAction?: { label: string; keys: string[]; onClick: () => void; tone?: "default" | "danger" | "live" } | null; onOpenActions: () => void })`
  - `ActionMenu({ open, onClose, view, attached, status, selectedHost, onCut, onRestore, onSpeed, onToggleLag, onResetDevice, onCopyIp, onCopyMac, onRescan, onResetAll, onPingGateway, onDefend, onLockNew, onView }: ...)`
  - `TitleBar({ status, adapters, attached, busy, onPickAdapter, onToggleAttach, onRescan }: ...)`
  - `Sidebar({ view, onView, status, attached, collapsed, onToggleCollapse, onLockNew, onDefend }: ...)`

- [ ] **Step 1: Update `src/components/Toggle.tsx`, `src/components/DeviceIcon.tsx`, and `src/components/Toasts.tsx`**

- `Toggle.tsx`: `26×15px` macOS pill track (`rgba(255,255,255,0.12)` off, `var(--accent-live)` for `"live"`, `var(--accent-warn)` for `"warn"`), `11×11px` crisp `#ffffff` circular thumb translating `2px` -> `13px`, `150ms` smooth ease.
- `DeviceIcon.tsx`: crisp `lucide-react` stroke icons (`strokeWidth={1.75}`), colors mapped to `--fg-secondary`, `--fg-primary`, `--accent-warn`, `--accent-danger`, `--fg-faint`.
- `Toasts.tsx`: anchored `bottom-12 right-4 z-50`, dark glass pill (`bg-[var(--bg-popover)] border border-[var(--border-popover)] backdrop-blur-md rounded-[9px] shadow-[0_12px_32px_rgba(0,0,0,0.55)]`), `AlertTriangle` in `#ff7a7a` (`role="alert"`) for errors, `Check` in `#4ade80` for notices, crisp dismiss `X`.

- [ ] **Step 2: Create `src/components/ActionBar.tsx` and `src/components/ActionMenu.tsx`**

- `ActionBar.tsx`: `36px` flush bottom strip (`bg-[var(--bg-bar)] border-t border-[var(--border-seam)] px-3.5`), left status dot + `statusText` + conditional quiet emerald `· Restore all` button; right optional `primaryAction` button with `<kbd>` keycaps (`bg-white/[0.08] border border-white/[0.08] rounded-[5px] min-w-[20px] h-[20px]`) + hairline divider + `Actions [Ctrl][K]` button.
- `ActionMenu.tsx`: fixed overlay (`fixed right-3.5 bottom-11 z-40 w-[256px]`) with `AnimatePresence` (`120ms` fade/slide), backdrop/outside-click listener, top auto-focused filter input (`placeholder="Filter actions..."`), `↑`/`↓`/`↵`/`Esc` handling inside popover. Sections:
  - Host actions (ONLY when `attached && selectedHost`): if `!isHostProtected(selectedHost)`, include `Cut Connection`/`Restore Access` (`↵`), `Set 25%`, `Set 50%`, `Set 75%`, `Restore 100%`, `Toggle 150ms Lag` (`Ctrl+L`), `Reset Device Rules` (`Ctrl+⌫`); always include `Copy IPv4` (`Ctrl+C`) and `Copy MAC`.
  - Network & App actions: `Rescan Subnet` (`Ctrl+⇧+R`, when `attached`), `Restore All Devices` (when `(status?.target_count ?? 0) > 0`), `Ping Gateway` (when `attached`), `Toggle ARP Defender`, `Toggle Lock New`, and view jumps for the 3 inactive views (`Ctrl+1..4`).

- [ ] **Step 3: Rebuild `src/components/TitleBar.tsx` (Whisper-Quiet Top Bar + Adapter Popover)**

- `38px` height (`data-tauri-drag-region`, `.drag-region`, `bg-[var(--bg-bar)] border-b border-[var(--border-seam)]`).
- Left: `18×18px` crimson gradient `N` squircle mark + `Nephilim` (`12.5px` semibold `#f5f5f7`).
- Right (`.no-drag`):
  - Single borderless ghost trigger showing status dot (`#30d158` if attached else `#ffb340`) + `.tnum` throughput (`${net.value} ${net.unit}` when attached, `"Standby"` when detached) + `ChevronDown`. Zero box border at rest; subtle `hover:bg-white/[0.06]`.
  - Clicking opens a `fixed top-[42px] right-[122px] z-40 w-[280px]` Raycast **Adapter Popover** (dismisses on outside click or `Esc`): lists all `adapters` (description + `.tnum` IP, checkmark on active, click calls `onPickAdapter`), hairline divider, `Rescan subnet` button (`RefreshCw`, disabled when `!attached || busy`), and `Detach engine` / `Attach engine` toggle button at bottom.
  - Vertical hairline separator + flush `38×38px` Windows Minimize, Maximize/Restore, and Close controls (Close hover `bg-[#ff6363] text-[#0b0b0d]`).

- [ ] **Step 4: Rebuild `src/components/Sidebar.tsx` (Slim Glass Rail)**

- Controlled `collapsed` prop (`w-[172px]` expanded, `w-[52px]` collapsed, `bg-[var(--bg-rail)] border-r border-[var(--border-seam)]`).
- Top nav: `Devices` (`host_count` badge if > 0), `Traffic` (`target_count` badge if > 0), `History`, `Settings`. Active item uses `bg-[var(--bg-active)] text-[#f5f5f7] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] rounded-[7px]` (NO 2px left accent bar!).
- Hairline divider (`bg-white/[0.06]`) + 2 short switches (no uppercase section header!): `Defender` (`tone="live"`) and `Lock New` (`tone="warn"`). When collapsed, render as centered `32×32px` icon buttons with tooltip showing `"Defender: ON/OFF"` and `"Lock New: ON/OFF"`.
- Bottom footer (`mt-auto border-t border-[var(--border-seam)]`): expanded shows quiet status dot + `Online`/`Off` and collapse icon (`PanelLeftClose`, title `"Collapse rail (Ctrl+B)"`); collapsed shows centered `PanelLeftOpen`.

- [ ] **Step 5: Verify build & commit**

Run: `npm.cmd run build` (note: temporarily verify `App.tsx` still compiles or inspect any prop diff with `Sidebar`/`TitleBar` — if `TitleBar`/`Sidebar` props changed cleanly, update only the minimal call sites or keep optional defaults until Task 6 so `npm.cmd run build` stays green at every commit!). Keep `collapsed` optional with internal fallback and `onResetAll` optional on `TitleBar` so `App.tsx` stays 100% green right now.
Expected: `tsc --noEmit && vite build` PASSES with 0 errors.
Commit:
```powershell
git add src/components/Toggle.tsx src/components/DeviceIcon.tsx src/components/Toasts.tsx src/components/ActionBar.tsx src/components/ActionMenu.tsx src/components/TitleBar.tsx src/components/Sidebar.tsx
git commit -m "feat(ui): rebuild Raycast window shell, slim rail, action bar, and Ctrl+K menu"
```

---

### Task 4: Primary `Devices` Workspace (`DeviceList` + `DeviceDetail`)

**Files:**
- Create: `src/components/DeviceList.tsx`
- Create: `src/components/DeviceDetail.tsx`
- Modify: `src/App.tsx` (swap `DeviceTable`/`Inspector` to `DeviceList` + `DeviceDetail` + `ActionBar` so build stays green when deleting legacy components)
- Delete: `src/components/DeviceTable.tsx`, `src/components/DeviceRow.tsx`, `src/components/Inspector.tsx`

**Interfaces:**
- Consumes: `src/lib/devices.ts` (`FilterKey`, `displayName`, `isHostProtected`, `isHostAsymmetricLag`, `filterHosts`, `groupHosts`, `formatRowAccessory`, `clampSpeed`, `clampLag`), `DeviceIcon`, `ActionBar`.
- Produces:
  - `DeviceSearchBar({ query, onQuery, filter, onFilter, counts, searchInputRef }: ...)` (spans 100% width above the `40%`/`60%` split)
  - `DeviceList({ devices, grouped, selectedMac, onSelect, attached, loading, busy, hasAdapter, onAttach, onClearFilter }: ...)` (`40%` left column of the zero-gap split)
  - `DeviceDetail({ host, attached, busy, onSpeed, onCut, onRestore, onLag, onReset, onCopy }: ...)` (`60%` right column of the zero-gap split)

- [ ] **Step 1: Create `src/components/DeviceList.tsx` (`DeviceSearchBar` + `40%` Pure Raycast List)**

- `DeviceSearchBar` (`h-[50px] shrink-0 border-b border-[var(--border-seam)] px-4 flex items-center justify-between gap-3`, rendered above the `flex-1 flex gap-0` split so it spans both list and detail columns):
  - Clean borderless `<input ref={searchInputRef} data-search-input="true" placeholder="Search devices..." />` (`15px`, `#f4f4f6`, placeholder `#63636e`), tiny `×` clear icon only when `query` is non-empty.
  - Right compact **Filter Dropdown** (`All Devices ▾`, `h-[28px] rounded-[7px] bg-white/[0.055] border border-[var(--border-control)]`), opening an anchored popover with `All Devices`, `Online`, `Limited`, `Cut`, `Lag` and their live `.tnum` counts (`Esc` calls `e.preventDefault()` when closing the dropdown so global `Esc` does not also clear search).
- `DeviceList` (`w-[40%] min-w-[280px] max-w-[440px] shrink-0 border-r border-[var(--border-seam)] bg-[var(--bg-canvas)] overflow-y-auto px-2 py-2.5`):
  - **Unconditional Detached check first:** If `!attached`, render clean centered `"Engine standby"` state + 1-click `Attach` button (disabled when `busy || !hasAdapter`), hiding any stale cached hosts.
  - Loading (`loading && devices.length === 0`): 6 subtle `38px` single-line skeleton rows.
  - Scanning (`devices.length === 0`): subtle `Loader2` + `"Scanning network..."`.
  - Empty filter (`grouped.ordered.length === 0`): `"No matching devices"` + `Clear filter` ghost button.
  - Normal list: render `Active` section (with quiet inline `.tnum` count, omitted when `grouped.active.length === 0`) and `Local Network` section (`grouped.local.length` count).
  - Each `38px` row (`rounded-[8px] px-2.5 flex items-center justify-between gap-2 whitespace-nowrap`): `16px` monochrome `DeviceIcon` (no enclosing box!) + truncated `displayName(host)` (`13px`, `#ffffff` when selected, `#d4d4d8` resting, `#8e8e98` when cut/offline) + `formatRowAccessory(host)` on right (`5px` semantic dot + `whitespace-nowrap` label, or empty for normal hosts). Selected row scrolls into view via `scrollIntoView({ block: "nearest" })` when navigating with keyboard!

- [ ] **Step 2: Create `src/components/DeviceDetail.tsx` (Flush `60%` `List.Item.Detail` & `Metadata`)**

- Flush zero-gap container (`flex-1 min-w-0 bg-[var(--bg-detail)] overflow-y-auto`, ZERO left margin or gap!).
- When `!attached || !host`: quiet centered `"Select a device"` placeholder (or empty matching standby when detached).
- **Upper Area (`px-[22px] pt-5 pb-[18px] border-b border-[var(--border-seam)] flex flex-col gap-[18px]`):**
  - **Hero:** `38×38px` translucent squircle (`rounded-[10px] bg-white/[0.06] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]`) + `18px` `DeviceIcon`, beside `displayName(host)` (`16px` semibold `#f5f5f7`) and single-line muted subtitle (`${host.vendor !== "Unknown" ? host.vendor + " · " : ""}${host.ip}`).
  - **Protected Host (`isHostProtected(host)`):** calm inline row with `Shield` icon + `"Protected host — Gateway and this PC cannot be limited or cut."` (no slider, no lag controls).
  - **Controllable Host:**
    - **Bandwidth:** header (`Bandwidth` left, `.tnum` readout right — `Cut` in `#ff7a7a` if 0, `${shownSpeed}%` in `#ffc266` if `<100`, `100%` in `#f4f4f6`), sleek `.rc-slider` (`min=0 max=100`, holding local `draftSpeed` state cleared `350ms` after commit so `900ms` polling never fights dragging, resetting immediately when `host.mac` changes!), and 5 borderless ghost quick-stops (`Cut`, `25%`, `50%`, `75%`, `100%`, active stop `bg-white/[0.09] text-[#f5f5f7]`).
    - **Lag:** single horizontal row (`Lag` label left; borderless ghost presets `Off`, `50`, `150`, `300`, `500` — active highlighted in `bg-[var(--tint-lag)] text-[#d896ff]` — plus `Split ▾` toggle). Auto-expands compact inline `RX` and `TX` `<input type="number" min={0} max={5000} step={25} />` fields when user toggles `Split` OR when `isHostAsymmetricLag(host)` is true; commits `onLag(clampLag(v), null)` / `onLag(null, clampLag(v))` on blur or `Enter` (with `e.stopPropagation()` on `Enter` so global Cut shortcut never fires).
- **Lower Area — Authentic Raycast `Metadata` (`px-[22px] pt-2 pb-3.5`):**
  - Flush hairline rows (`py-2 border-b border-[var(--border-subtle)] last:border-b-0 flex items-center justify-between text-[12.5px]`):
    1. `Status`: Raycast TagList pills (`Cut` crimson / `Throttled` amber / `Online` green / `Offline` muted; plus `+${maxLag} ms` or `↓${lag_in} · ↑${lag_out} ms` purple pill if lagged; plus `Gateway` / `This PC` neutral pill if applicable).
    2. `IP Address`: `.tnum .selectable` + hover-revealed copy button (`Copy` -> `Check`).
    3. `MAC Address`: `.tnum .selectable` + hover-revealed copy button.
    4. `RTT`: `.tnum` `${host.rtt_ms} ms` (or `"—"`).
    5. `Last Seen`: `.tnum` `timeAgo(host.last_seen_ms)`.

- [ ] **Step 3: Wire `DeviceList` + `DeviceDetail` in `src/App.tsx` and delete obsolete components**

Delete `src/components/DeviceTable.tsx`, `src/components/DeviceRow.tsx`, and `src/components/Inspector.tsx`. Update `src/App.tsx` (and temporary imports in `TrafficView`/`HistoryView` if they imported `displayName` or `Pill` from `DeviceRow` — point `displayName` to `../lib/devices`!).

- [ ] **Step 4: Run tests + build & commit**

Run: `node --test tests/*.test.ts` and `npm.cmd run build`
Expected: All tests PASS; `tsc --noEmit && vite build` PASSES with 0 errors.
Commit:
```powershell
git add -A src/components/DeviceList.tsx src/components/DeviceDetail.tsx src/components/DeviceTable.tsx src/components/DeviceRow.tsx src/components/Inspector.tsx src/App.tsx src/components/TrafficView.tsx src/components/HistoryView.tsx
git commit -m "feat(ui): replace device table and inspector with Raycast list and detail pane"
```

---

### Task 5: Secondary Views on Low-Text Raycast Diet (`TrafficView`, `HistoryView`, `SettingsView`)

**Files:**
- Modify: `src/components/TrafficView.tsx`
- Modify: `src/components/HistoryView.tsx`
- Modify: `src/components/SettingsView.tsx`

**Interfaces:**
- Consumes: `ActionBar`, `DeviceIcon`, `Toggle`, `displayName` (`src/lib/devices.ts`), `normalizeHistoryKind`/`filterHistory`/`formatHistoryTime`/`HistoryKind` (`src/lib/history.ts`), `formatBits`/`formatCount` (`src/lib/format.ts`).
- Produces:
  - `TrafficView({ status, devices, attached, onResetDevice, onResetAll, onOpenActions })`
  - `HistoryView({ query, onQuery, onOpenActions, refreshNonce, searchInputRef })`
  - `SettingsView({ status, attached, busy, onLockNew, onDefend, onPing, onCopy, onOpenActions })`

- [ ] **Step 1: Rebuild `src/components/TrafficView.tsx`**

- Layout: flex column (`flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)]`) with scrollable body + flush bottom `ActionBar`.
- Hero Throughput section (zero explanatory subtitles): large `.tnum` live rate (`26px` semibold `#f5f5f7`), quiet `Peak` readout, compact right-aligned `RX · TX · Drop` counters, and clean SVG area chart (`#ff6363` `1.5px` stroke + soft vertical crimson fade gradient + 3 subtle hairline grid lines).
- Compact hairline 3-col metric strip (`Hosts`, `Active Rules`, `Gateway`).
- `Active Rules` section: single-line `38px` rows matching `DeviceList` (icon, `displayName(host)`, muted IP, status label `Cut` / `50%` / `+150ms`, quiet `Restore` button); quiet empty state `"All devices at 100%"` when none controlled.
- Bottom `ActionBar`: status dot + `${controlled.length} active` (or `Online`/`Standby`), `showRestoreAll={controlled.length > 0}`, `onOpenActions`.

- [ ] **Step 2: Rebuild `src/components/HistoryView.tsx`**

- Top `50px` Search & Filter Bar (`placeholder="Filter history..."`, `data-search-input="true"`, `ref={searchInputRef}`) + compact Action-Type Dropdown (`All`, `Speed`, `Cut`, `Lag`, `Restore`, `Defender`, `Lock New`, `Attach`) backed by `filterHistory` + `normalizeHistoryKind`.
- Clean single-line `36px` event rows separated by subtle hairlines (no 5-column table header): fixed-width semantic label (`Cut` `#ff7a7a`, `Lag` `#d896ff`, `Speed` `#ffc266`, `Restore` `#4ade80`, `Defender` `#4ade80`, `Lock New` `#ffc266`, `Attach` `#a1a1aa`), `.tnum` IP, truncated detail, right-aligned muted `formatHistoryTime(e.ts)`.
- Re-fetches when `refreshNonce` increments (for `Ctrl+R`) or when Refresh action clicked.
- Bottom `ActionBar`: `${visible.length} events` on left; primary action `Refresh` (`Ctrl`, `R`) + `Actions Ctrl K` on right.

- [ ] **Step 3: Rebuild `src/components/SettingsView.tsx`**

- Centered `max-w-[560px]` column inside scrollable canvas (`bg-[var(--bg-canvas)]`) + flush bottom `ActionBar`.
- Three inset macOS Preferences panels (`rounded-[10px] bg-[var(--bg-detail)] border border-[var(--border-control)] divide-y divide-[var(--border-subtle)]`):
  1. **Protection:** `ARP Defender` (`Toggle tone="live"`, short 1-line hint `"Pin gateway MAC to block spoofing"`) + `Lock New` (`Toggle tone="warn"`, `"Auto-cut unfamiliar devices"`).
  2. **Diagnostics:** `Gateway Probe` row with compact `Ping` button + inline green/crimson status pill on run, followed by compact 2-col hairline KV list (`Engine`, `Gateway IP`, `Gateway MAC`, `This PC IP`, `This PC MAC`, `OUI DB`).
  3. **Storage:** `Data Folder` with `.selectable` monospace path, 1-click copy button, and quiet note `hostnames.json · history.jsonl`.
- Bottom `ActionBar`: `"Nephilim v1.0"` on left; primary action `Ping Gateway` (`↵`, when `attached`) + `Actions Ctrl K` on right.

- [ ] **Step 4: Verify build & commit**

Keep `App.tsx` passing any newly added props (`attached`, `onResetAll`, `onOpenActions`, `refreshNonce`, `onCopy`) so `npm.cmd run build` passes cleanly right away.
Run: `npm.cmd run build`
Expected: PASS with 0 errors.
Commit:
```powershell
git add src/components/TrafficView.tsx src/components/HistoryView.tsx src/components/SettingsView.tsx src/App.tsx
git commit -m "feat(ui): redesign Traffic, History, and Settings in low-text Raycast style"
```

---

### Task 6: Complete `App.tsx` Shell Integration & Global Keyboard Ergonomics

**Files:**
- Modify: `src/App.tsx`
- Modify: `index.html`

**Interfaces:**
- Consumes: `resolveKeyAction` (`src/lib/shortcuts.ts`), `filterHosts`/`groupHosts`/`resolveSelection`/`isHostProtected` (`src/lib/devices.ts`), `TitleBar`, `Sidebar`, `DeviceList`, `DeviceDetail`, `ActionBar`, `ActionMenu`, `TrafficView`, `HistoryView`, `SettingsView`, `Toasts`.

- [ ] **Step 1: Finalize `src/App.tsx` shell, selection sync, and keyboard router**

- Remove the legacy VS Code `<footer>` status bar completely (replaced by each view's Raycast `ActionBar`).
- Lift `deviceQuery`, `deviceFilter`, `historyQuery`, `railCollapsed`, `actionsOpen`, and `historyRefreshNonce` into `App.tsx`.
- Compute `visibleDevices = filterHosts(engine.devices, deviceQuery, deviceFilter)`, `grouped = groupHosts(visibleDevices)`, and `effectiveSelectedMac = resolveSelection(grouped.ordered, selectedMac, attached)` so auto-selection and detached hiding are 100% deterministic.
- Register one global `keydown` handler (bailing early if `ev.defaultPrevented`, so local dropdowns closing on `Esc` consume the key cleanly) delegating to `resolveKeyAction(ev, ctx)`:
  - `toggle_actions` -> toggle `actionsOpen`
  - `switch_view` -> `setView(action.view)`, close `actionsOpen`
  - `toggle_rail` -> `setRailCollapsed(c => !c)`
  - `rescan` -> trigger `engine.rescan()` + flash `"Rescanning subnet..."`
  - `refresh_history` -> increment `historyRefreshNonce`
  - `focus_search` -> focus `searchInputRef.current`
  - `move_selection` -> step `effectiveSelectedMac` through `grouped.ordered` (clamped at bounds)
  - `toggle_cut` -> toggle `0` / `100` on `selectedHost`
  - `toggle_lag` -> toggle `0` / `150` symmetric lag on `selectedHost`
  - `reset_device` -> `engine.resetDevice(selectedHost.mac)` + flash `"Rules reset"`
  - `ping_gateway` -> `handlePingGateway()`
  - `copy_ip` -> copy `selectedHost.ip` + flash `"Copied IP"`
  - `escape` -> close `actionsOpen` -> clear active view's search (`deviceQuery` on `devices`, `historyQuery` on `history`) -> blur active input.
- Render `ActionMenu` once at root with full host & global actions.
- Update `index.html` `<meta name="color-scheme" content="dark" />` and ensure body ground matches `#111113`.

- [ ] **Step 2: Run full unit test suite + production TypeScript/Vite build & commit**

Run: `node --test tests/*.test.ts` and `npm.cmd run build`
Expected: All unit tests PASS; `tsc --noEmit && vite build` PASSES with 0 warnings/errors.
Commit:
```powershell
git add src/App.tsx index.html
git commit -m "feat(ui): wire Approach B Raycast shell and keyboard shortcuts"
```

---

### Task 7: Documentation (`DESIGN.md`), Live Visual Audit & Impeccable Detector Pass

**Files:**
- Modify: `DESIGN.md`

- [ ] **Step 1: Update `DESIGN.md` to document the shipped Raycast macOS Obsidian design system**

Replace the obsolete VS Code One Dark Pro `DESIGN.md` with the exact tokens, typography, Approach B Slim Rail + 40/60 zero-gap Master-Detail layout, Action Bar / `Ctrl+K` grammar, and low-text rules actually shipped in `src/index.css` and `src/components/*`.

- [ ] **Step 2: Run Impeccable design detector over all changed UI targets**

Run:
```powershell
C:\Users\ocako\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json src/index.css src/App.tsx src/components/TitleBar.tsx src/components/Sidebar.tsx src/components/DeviceList.tsx src/components/DeviceDetail.tsx src/components/ActionBar.tsx src/components/ActionMenu.tsx src/components/TrafficView.tsx src/components/HistoryView.tsx src/components/SettingsView.tsx src/components/Toggle.tsx src/components/Toasts.tsx src/components/DeviceIcon.tsx
```
Fix any real findings (contrast, spacing, accessibility, leftover legacy tokens) before moving on.

- [ ] **Step 3: Visually verify the live app in the browser (`npm.cmd run dev`)**

Start Vite dev server (`npm.cmd run dev` on `http://127.0.0.1:1420`) and inspect via the browser subagent at both **`1400×880`** (default window) and **`1120×720`** (min window):
- Verify `Devices`: whisper-quiet top bar (`● 18.4 Mb/s ▾`), Slim Rail, `40%`/`60%` flush zero-gap seam, zero wrapped text, crisp vector icons, slider + ghost presets, inline `Lag` + `Split ▾` expansion, authentic Raycast `Metadata` table, Protected Host (`ZTE-F670L`), `Ctrl+K` Actions popover, Adapter popover (`Detach` -> `"Engine standby"` + `Attach`), and rail collapse (`Ctrl+B`).
- Verify `Traffic`, `History` (filtering `Cut` vs `Speed`), and `Settings` (`Ping` probe).
- Fix any visual flaw spotted on screen and re-check once after batching fixes; stop dev server cleanly when done.

- [ ] **Step 4: Final verification & commit**

Run: `node --test tests/*.test.ts` and `npm.cmd run build` and `git status --short`
Expected: All tests PASS, production build PASSES, `.superpowers/` ignored, working tree clean after commit.
Commit:
```powershell
git add DESIGN.md
git commit -m "docs: update DESIGN.md for Raycast macOS Obsidian redesign"
```
