import type { HistoryEntry } from "./ipc.ts";

export type HistoryKind =
  | "all"
  | "speed"
  | "cut"
  | "lag"
  | "restore"
  | "defender"
  | "lock_new"
  | "attach";

export type EffectiveHistoryKind = Exclude<HistoryKind, "all"> | "other";

const CUT_DETAIL_RE = /(?:^|[^\d])0%(?!\d)|\(cut\)/i;

export function normalizeHistoryKind(
  entry: Pick<HistoryEntry, "kind" | "detail">,
): EffectiveHistoryKind {
  const k = entry.kind.trim().toLowerCase();
  if (k === "cut") return "cut";
  if (k === "speed") {
    return CUT_DETAIL_RE.test(entry.detail) ? "cut" : "speed";
  }
  if (k === "lag") return "lag";
  if (k === "restore") return "restore";
  if (k === "defend" || k === "defender") return "defender";
  if (k === "lock_new") return "lock_new";
  if (k === "attach") return "attach";
  return "other";
}

export function filterHistory(
  entries: HistoryEntry[],
  query: string,
  kind: HistoryKind,
): HistoryEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    const normalized = normalizeHistoryKind(entry);
    if (kind !== "all" && normalized !== kind) return false;
    if (!q) return true;
    return (
      entry.ip.toLowerCase().includes(q) ||
      entry.mac.toLowerCase().includes(q) ||
      entry.detail.toLowerCase().includes(q) ||
      normalized.includes(q)
    );
  });
}

export function formatHistoryTime(ts: string): string {
  if (!ts) return "—";
  const match = ts.match(/T(\d{2}:\d{2}:\d{2})/);
  if (match) return match[1];
  const plain = ts.trim();
  return plain || "—";
}
