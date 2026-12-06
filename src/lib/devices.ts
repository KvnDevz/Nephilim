import type { Host } from "./ipc.ts";

export type FilterKey = "all" | "online" | "shaped" | "cut" | "lag";

export type AccessoryTone = "danger" | "warn" | "lag" | "muted";

export type RowAccessory = {
  text: string;
  tone: AccessoryTone;
  dot: boolean;
} | null;

export function displayName(h: Host): string {
  if (h.hostname) return h.hostname;
  if (h.is_gateway) return "Default Gateway";
  if (h.is_self) return "This Workstation";
  if (h.vendor && h.vendor !== "Unknown") {
    return `${h.vendor} (${h.ip.split(".").pop()})`;
  }
  return `Host ${h.ip}`;
}

export function isHostProtected(h: Host): boolean {
  return h.is_gateway || h.is_self;
}

export function isHostCut(h: Host): boolean {
  return h.cut || h.speed === 0;
}

export function isHostThrottled(h: Host): boolean {
  return !isHostCut(h) && h.speed > 0 && h.speed < 100;
}

export function isHostLagged(h: Host): boolean {
  return h.lag_in > 0 || h.lag_out > 0;
}

export function isHostControlled(h: Host): boolean {
  return isHostCut(h) || isHostThrottled(h) || isHostLagged(h);
}

export function isHostAsymmetricLag(h: Host): boolean {
  return h.lag_in !== h.lag_out;
}

export function filterHosts(
  devices: Host[],
  query: string,
  filter: FilterKey,
): Host[] {
  const q = query.trim().toLowerCase();
  return devices.filter((d) => {
    const cut = isHostCut(d);
    const throttled = isHostThrottled(d);
    const lagged = isHostLagged(d);

    if (filter === "online" && !d.online) return false;
    if (filter === "cut" && !cut) return false;
    if (filter === "shaped" && !throttled && !cut) return false;
    if (filter === "lag" && !lagged) return false;

    if (!q) return true;
    return (
      d.hostname.toLowerCase().includes(q) ||
      d.vendor.toLowerCase().includes(q) ||
      d.ip.includes(q) ||
      d.mac.toLowerCase().includes(q)
    );
  });
}

export function groupHosts(visible: Host[]): {
  active: Host[];
  local: Host[];
  ordered: Host[];
} {
  const active: Host[] = [];
  const local: Host[] = [];
  for (const host of visible) {
    if (isHostControlled(host)) {
      active.push(host);
    } else {
      local.push(host);
    }
  }
  return { active, local, ordered: [...active, ...local] };
}

export function resolveSelection(
  ordered: Host[],
  selectedMac: string | null,
  attached: boolean,
): string | null {
  if (!attached || ordered.length === 0) return null;
  if (selectedMac && ordered.some((h) => h.mac === selectedMac)) {
    return selectedMac;
  }
  return ordered[0].mac;
}

export function formatRowAccessory(h: Host): RowAccessory {
  if (isHostCut(h)) {
    return { text: "Cut", tone: "danger", dot: true };
  }
  if (isHostThrottled(h)) {
    return { text: `${h.speed}%`, tone: "warn", dot: true };
  }
  if (isHostLagged(h)) {
    const peak = Math.max(h.lag_in, h.lag_out);
    return { text: `+${peak}ms`, tone: "lag", dot: true };
  }
  if (h.is_gateway) {
    return { text: "Gateway", tone: "muted", dot: false };
  }
  if (h.is_self) {
    return { text: "This PC", tone: "muted", dot: false };
  }
  return null;
}

export function clampSpeed(v: number): number {
  if (!Number.isFinite(v)) return 100;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function clampLag(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(5000, Math.round(v)));
}

export function computeFilterCounts(
  devices: Host[],
  attached: boolean,
): Record<FilterKey, number> {
  if (!attached) {
    return { all: 0, online: 0, shaped: 0, cut: 0, lag: 0 };
  }
  return {
    all: devices.length,
    online: devices.filter((d) => d.online).length,
    shaped: devices.filter((d) => isHostCut(d) || isHostThrottled(d)).length,
    cut: devices.filter((d) => isHostCut(d)).length,
    lag: devices.filter((d) => isHostLagged(d)).length,
  };
}

const SLIDER_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

export function isSliderAdjustmentKey(key: string): boolean {
  return SLIDER_KEYS.has(key);
}

export function parseLagDraft(
  draft: string,
  previousValue: number,
): { value: number; changed: boolean } {
  const trimmed = draft.trim();
  const parsed = trimmed === "" ? 0 : clampLag(Number(trimmed));
  return { value: parsed, changed: parsed !== previousValue };
}
