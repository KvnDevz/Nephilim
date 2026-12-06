import test from "node:test";
import assert from "node:assert/strict";
import type { HistoryEntry } from "../src/lib/ipc.ts";
import {
  filterHistory,
  formatHistoryTime,
  normalizeHistoryKind,
} from "../src/lib/history.ts";

test("normalizeHistoryKind classifies Rust 0% and preview (Cut) speed entries as cut, preserving non-zero speed", () => {
  assert.equal(normalizeHistoryKind({ kind: "speed", detail: "0%" }), "cut");
  assert.equal(
    normalizeHistoryKind({ kind: "speed", detail: "Bandwidth set to 0% (Cut)" }),
    "cut",
  );
  assert.equal(normalizeHistoryKind({ kind: "cut", detail: "Cut host" }), "cut");
  assert.equal(normalizeHistoryKind({ kind: "speed", detail: "50%" }), "speed");
  assert.equal(
    normalizeHistoryKind({ kind: "speed", detail: "Bandwidth throttled to 50%" }),
    "speed",
  );
  assert.equal(normalizeHistoryKind({ kind: "speed", detail: "100%" }), "speed");
  assert.equal(normalizeHistoryKind({ kind: "defend", detail: "Pinned" }), "defender");
  assert.equal(normalizeHistoryKind({ kind: "lag", detail: "150ms" }), "lag");
  assert.equal(normalizeHistoryKind({ kind: "restore", detail: "All" }), "restore");
  assert.equal(normalizeHistoryKind({ kind: "lock_new", detail: "Armed" }), "lock_new");
  assert.equal(normalizeHistoryKind({ kind: "attach", detail: "GbE" }), "attach");
  assert.equal(normalizeHistoryKind({ kind: "unknown_x", detail: "" }), "other");
});

test("filterHistory partitions Cut out of Speed and filters case-insensitively across ip, mac, detail", () => {
  const entries: HistoryEntry[] = [
    { ts: "2026-10-29T14:04:12Z", kind: "speed", mac: "AA:11", ip: "192.168.1.11", detail: "0%" },
    { ts: "2026-10-29T14:04:10Z", kind: "speed", mac: "AA:12", ip: "192.168.1.12", detail: "Bandwidth set to 0% (Cut)" },
    { ts: "2026-10-29T14:03:20Z", kind: "speed", mac: "AA:07", ip: "192.168.1.7", detail: "Bandwidth throttled to 50%" },
    { ts: "2026-10-29T14:03:48Z", kind: "lag", mac: "AA:07", ip: "192.168.1.7", detail: "150ms in / 150ms out" },
    { ts: "2026-10-29T14:01:05Z", kind: "defend", mac: "AA:01", ip: "192.168.1.1", detail: "Pinned gateway" },
  ];

  assert.deepEqual(
    filterHistory(entries, "", "cut").map((e) => e.ip),
    ["192.168.1.11", "192.168.1.12"],
  );
  assert.deepEqual(
    filterHistory(entries, "", "speed").map((e) => e.ip),
    ["192.168.1.7"],
  );
  assert.deepEqual(
    filterHistory(entries, "", "defender").map((e) => e.ip),
    ["192.168.1.1"],
  );
  assert.deepEqual(
    filterHistory(entries, "throttled", "all").map((e) => e.ip),
    ["192.168.1.7"],
  );
  assert.deepEqual(
    filterHistory(entries, "192.168.1.12", "cut").map((e) => e.mac),
    ["AA:12"],
  );
});

test("formatHistoryTime returns compact HH:MM:SS for ISO timestamps and falls back safely", () => {
  assert.equal(formatHistoryTime("2026-10-29T14:04:12Z"), "14:04:12");
  assert.equal(formatHistoryTime("2026-10-29T09:15:00.123Z"), "09:15:00");
  assert.equal(formatHistoryTime(""), "—");
  assert.equal(formatHistoryTime("14:04:12"), "14:04:12");
});
