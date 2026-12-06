import test from "node:test";
import assert from "node:assert/strict";
import type { Host } from "../src/lib/ipc.ts";
import {
  clampLag,
  clampSpeed,
  computeFilterCounts,
  displayName,
  filterHosts,
  formatRowAccessory,
  groupHosts,
  isHostAsymmetricLag,
  isHostControlled,
  isHostProtected,
  isSliderAdjustmentKey,
  parseLagDraft,
  resolveSelection,
} from "../src/lib/devices.ts";

function makeHost(overrides: Partial<Host> = {}): Host {
  return {
    ip: "192.168.1.10",
    mac: "AA:BB:CC:DD:EE:10",
    hostname: "galaxy-a7",
    vendor: "Samsung",
    kind: "phone",
    online: true,
    last_seen_ms: Date.now() - 1000,
    is_gateway: false,
    is_self: false,
    rtt_ms: 14,
    cut: false,
    speed: 100,
    lag_in: 0,
    lag_out: 0,
    ...overrides,
  };
}

test("groupHosts puts shaped, cut, and lagged hosts in active and unrestricted in local, preserving ordered list", () => {
  const normal = makeHost({ mac: "01", hostname: "normal" });
  const throttled = makeHost({ mac: "02", hostname: "throttled", speed: 50 });
  const cut = makeHost({ mac: "03", hostname: "cut", speed: 0, cut: true });
  const lagged = makeHost({ mac: "04", hostname: "lagged", lag_in: 150, lag_out: 0 });

  const grouped = groupHosts([normal, throttled, cut, lagged]);
  assert.deepEqual(
    grouped.active.map((h) => h.mac),
    ["02", "03", "04"],
  );
  assert.deepEqual(
    grouped.local.map((h) => h.mac),
    ["01"],
  );
  assert.deepEqual(
    grouped.ordered.map((h) => h.mac),
    ["02", "03", "04", "01"],
  );
  assert.equal(isHostControlled(normal), false);
  assert.equal(isHostControlled(lagged), true);
});

test("resolveSelection returns null when detached even if cached hosts exist", () => {
  const host = makeHost({ mac: "AA:01" });
  assert.equal(resolveSelection([host], host.mac, false), null);
  assert.equal(resolveSelection([host], null, false), null);
});

test("resolveSelection preserves valid selection and falls back to first ordered host when filtered out or null", () => {
  const a = makeHost({ mac: "AA:01" });
  const b = makeHost({ mac: "AA:02" });
  assert.equal(resolveSelection([a, b], null, true), "AA:01");
  assert.equal(resolveSelection([a, b], "AA:02", true), "AA:02");
  assert.equal(resolveSelection([b], "AA:01", true), "AA:02");
  assert.equal(resolveSelection([], "AA:01", true), null);
});

test("formatRowAccessory returns single non-wrapping accessory per priority: cut > throttled > lag-only > role > null", () => {
  assert.deepEqual(
    formatRowAccessory(makeHost({ speed: 0, cut: true, lag_in: 150 })),
    { text: "Cut", tone: "danger", dot: true },
  );
  assert.deepEqual(
    formatRowAccessory(makeHost({ speed: 50, lag_in: 150, lag_out: 150 })),
    { text: "50%", tone: "warn", dot: true },
  );
  assert.deepEqual(
    formatRowAccessory(makeHost({ speed: 100, lag_in: 150, lag_out: 50 })),
    { text: "+150ms", tone: "lag", dot: true },
  );
  assert.deepEqual(
    formatRowAccessory(makeHost({ is_gateway: true })),
    { text: "Gateway", tone: "muted", dot: false },
  );
  assert.deepEqual(
    formatRowAccessory(makeHost({ is_self: true })),
    { text: "This PC", tone: "muted", dot: false },
  );
  assert.equal(formatRowAccessory(makeHost()), null);
});

test("filterHosts filters by query across hostname, ip, mac, vendor and by filter key", () => {
  const gw = makeHost({ mac: "01", ip: "192.168.1.1", hostname: "ZTE-F670L", vendor: "Zte", is_gateway: true });
  const cut = makeHost({ mac: "02", ip: "192.168.1.11", hostname: "itel-c671l", vendor: "Itel", speed: 0, cut: true });
  const lag = makeHost({ mac: "03", ip: "192.168.1.7", hostname: "infinix", vendor: "Infinix", speed: 50, lag_in: 150, lag_out: 150 });
  const off = makeHost({ mac: "04", ip: "192.168.1.20", hostname: "", vendor: "Apple", online: false });
  const all = [gw, cut, lag, off];

  assert.deepEqual(filterHosts(all, "", "cut").map((h) => h.mac), ["02"]);
  assert.deepEqual(filterHosts(all, "", "shaped").map((h) => h.mac), ["02", "03"]);
  assert.deepEqual(filterHosts(all, "", "lag").map((h) => h.mac), ["03"]);
  assert.deepEqual(filterHosts(all, "", "online").map((h) => h.mac), ["01", "02", "03"]);
  assert.deepEqual(filterHosts(all, "infinix", "all").map((h) => h.mac), ["03"]);
  assert.deepEqual(filterHosts(all, "192.168.1.11", "all").map((h) => h.mac), ["02"]);
  assert.equal(displayName(off), "Apple (20)");
  assert.equal(isHostProtected(gw), true);
  assert.equal(isHostProtected(cut), false);
});

test("isHostAsymmetricLag and clamping helpers enforce spec bounds", () => {
  assert.equal(isHostAsymmetricLag(makeHost({ lag_in: 150, lag_out: 150 })), false);
  assert.equal(isHostAsymmetricLag(makeHost({ lag_in: 150, lag_out: 0 })), true);
  assert.equal(isHostAsymmetricLag(makeHost({ lag_in: 0, lag_out: 25 })), true);
  assert.equal(clampSpeed(-5), 0);
  assert.equal(clampSpeed(104.6), 100);
  assert.equal(clampSpeed(49.6), 50);
  assert.equal(clampLag(-10), 0);
  assert.equal(clampLag(9999), 5000);
  assert.equal(clampLag(Number.NaN), 0);
});

test("computeFilterCounts returns all zeros when detached even with stale cached hosts", () => {
  const hosts = [
    makeHost({ mac: "01", online: true, speed: 50, lag_in: 150, lag_out: 150 }),
    makeHost({ mac: "02", online: true, speed: 0, cut: true }),
  ];
  assert.deepEqual(computeFilterCounts(hosts, false), {
    all: 0,
    online: 0,
    shaped: 0,
    cut: 0,
    lag: 0,
  });
  assert.deepEqual(computeFilterCounts(hosts, true), {
    all: 2,
    online: 2,
    shaped: 2,
    cut: 1,
    lag: 1,
  });
});

test("isSliderAdjustmentKey allows only range-stepping keys and ignores Tab, Enter, Escape", () => {
  for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]) {
    assert.equal(isSliderAdjustmentKey(k), true);
  }
  for (const k of ["Tab", "Enter", "Escape", "k", " "]) {
    assert.equal(isSliderAdjustmentKey(k), false);
  }
});

test("parseLagDraft supports empty string edits and detects unchanged commits", () => {
  assert.deepEqual(parseLagDraft("", 150), { value: 0, changed: true });
  assert.deepEqual(parseLagDraft("", 0), { value: 0, changed: false });
  assert.deepEqual(parseLagDraft("250", 150), { value: 250, changed: true });
  assert.deepEqual(parseLagDraft("150", 150), { value: 150, changed: false });
  assert.deepEqual(parseLagDraft("9999", 150), { value: 5000, changed: true });
  assert.deepEqual(parseLagDraft("-20", 0), { value: 0, changed: false });
});
