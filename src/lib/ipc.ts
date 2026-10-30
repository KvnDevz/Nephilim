import { invoke } from "@tauri-apps/api/core";

export type Adapter = {
  description: string;
  guid: string;
  pcap_name: string;
  ip: string;
  prefix: number;
  subnet: string;
  gateway: string;
  mac: string;
};

export type Host = {
  ip: string;
  mac: string;
  hostname: string;
  vendor: string;
  kind: "phone" | "computer" | "router" | "iot" | "device";
  online: boolean;
  last_seen_ms: number;
  is_gateway: boolean;
  is_self: boolean;
  rtt_ms: number;
  cut: boolean;
  speed: number;
  lag_in: number;
  lag_out: number;
};

export type EngineStatus = {
  running: boolean;
  adapter: Adapter | null;
  gateway_ip: string;
  gateway_mac: string;
  self_mac: string;
  self_ip: string;
  host_count: number;
  target_count: number;
  lock_new: boolean;
  defend: boolean;
  rx_packets: number;
  tx_packets: number;
  dropped_packets: number;
  throughput_bps: number;
  oui_entries: number;
  error: string;
};

export type HistoryEntry = {
  ts: string;
  kind: string;
  mac: string;
  ip: string;
  detail: string;
};

/** True when running inside the Tauri shell (vs. a plain browser preview). */
export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Browser-only stateful preview fallback used strictly when !isTauri()
const previewAdapters: Adapter[] = [
  {
    description: "Realtek Gaming GbE Family Controller",
    guid: "{7F4D9C2E-1B04-4F9A-B231-98E41A7C2011}",
    pcap_name: "\\Device\\NPF_{7F4D9C2E-1B04-4F9A-B231-98E41A7C2011}",
    ip: "192.168.1.2",
    prefix: 24,
    subnet: "192.168.1.0",
    gateway: "192.168.1.1",
    mac: "D8:43:AE:A5:F1:D0",
  },
];

const nowMs = Date.now();

let previewHosts: Host[] = [
  {
    ip: "192.168.1.1",
    mac: "64:13:6C:26:9B:16",
    hostname: "ZTE-F670L",
    vendor: "Zte",
    kind: "router",
    online: true,
    last_seen_ms: nowMs - 400,
    is_gateway: true,
    is_self: false,
    rtt_ms: 2,
    cut: false,
    speed: 100,
    lag_in: 0,
    lag_out: 0,
  },
  {
    ip: "192.168.1.2",
    mac: "D8:43:AE:A5:F1:D0",
    hostname: "DESKTOP-J4GNPNI",
    vendor: "Realtek Semiconductor",
    kind: "computer",
    online: true,
    last_seen_ms: nowMs - 100,
    is_gateway: false,
    is_self: true,
    rtt_ms: 1,
    cut: false,
    speed: 100,
    lag_in: 0,
    lag_out: 0,
  },
  {
    ip: "192.168.1.6",
    mac: "EA:B1:86:64:3D:88",
    hostname: "oppo-f11-pro",
    vendor: "Oppo",
    kind: "phone",
    online: true,
    last_seen_ms: nowMs - 1200,
    is_gateway: false,
    is_self: false,
    rtt_ms: 14,
    cut: false,
    speed: 100,
    lag_in: 0,
    lag_out: 0,
  },
  {
    ip: "192.168.1.7",
    mac: "42:B9:EB:81:67:17",
    hostname: "infinix-smart-6",
    vendor: "Infinix",
    kind: "phone",
    online: true,
    last_seen_ms: nowMs - 2400,
    is_gateway: false,
    is_self: false,
    rtt_ms: 42,
    cut: false,
    speed: 50,
    lag_in: 150,
    lag_out: 150,
  },
  {
    ip: "192.168.1.10",
    mac: "86:E9:C4:49:95:10",
    hostname: "galaxy-a7-2018",
    vendor: "Samsung",
    kind: "phone",
    online: true,
    last_seen_ms: nowMs - 3800,
    is_gateway: false,
    is_self: false,
    rtt_ms: 19,
    cut: false,
    speed: 100,
    lag_in: 0,
    lag_out: 0,
  },
  {
    ip: "192.168.1.11",
    mac: "A2:2C:3E:A4:E1:72",
    hostname: "itel-c671l",
    vendor: "Itel",
    kind: "phone",
    online: true,
    last_seen_ms: nowMs - 6000,
    is_gateway: false,
    is_self: false,
    rtt_ms: 96,
    cut: true,
    speed: 0,
    lag_in: 0,
    lag_out: 0,
  },
];

let previewDefend = true;
let previewLockNew = false;
let previewRunning = true;
const previewHistory: HistoryEntry[] = [
  {
    ts: "2026-10-29T14:04:12Z",
    kind: "speed",
    mac: "A2:2C:3E:A4:E1:72",
    ip: "192.168.1.11",
    detail: "Bandwidth set to 0% (Cut)",
  },
  {
    ts: "2026-10-29T14:03:48Z",
    kind: "lag",
    mac: "42:B9:EB:81:67:17",
    ip: "192.168.1.7",
    detail: "Lag set to 150ms in / 150ms out",
  },
  {
    ts: "2026-10-29T14:03:20Z",
    kind: "speed",
    mac: "42:B9:EB:81:67:17",
    ip: "192.168.1.7",
    detail: "Bandwidth throttled to 50%",
  },
  {
    ts: "2026-10-29T14:01:05Z",
    kind: "defend",
    mac: "64:13:6C:26:9B:16",
    ip: "192.168.1.1",
    detail: "Gateway ARP entry pinned (Defender enabled)",
  },
  {
    ts: "2026-10-29T14:00:58Z",
    kind: "attach",
    mac: "D8:43:AE:A5:F1:D0",
    ip: "192.168.1.2",
    detail: "Attached Realtek Gaming GbE Family Controller",
  },
];

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    switch (cmd) {
      case "list_adapters":
        return previewAdapters as unknown as T;
      case "list_devices":
        return previewHosts.map((h) => ({ ...h })) as unknown as T;
      case "get_status": {
        const targets = previewHosts.filter(
          (h) => h.cut || h.speed < 100 || h.lag_in > 0 || h.lag_out > 0,
        ).length;
        const st: EngineStatus = {
          running: previewRunning,
          adapter: previewRunning ? previewAdapters[0] : null,
          gateway_ip: "192.168.1.1",
          gateway_mac: "64:13:6C:26:9B:16",
          self_mac: "D8:43:AE:A5:F1:D0",
          self_ip: "192.168.1.2",
          host_count: previewHosts.length,
          target_count: targets,
          lock_new: previewLockNew,
          defend: previewDefend,
          rx_packets: 48291,
          tx_packets: 46104,
          dropped_packets: 1284,
          throughput_bps: 18_420_000,
          oui_entries: 37429,
          error: "",
        };
        return st as unknown as T;
      }
      case "set_speed": {
        const mac = String(args?.mac ?? "");
        const speed = Number(args?.speed ?? 100);
        previewHosts = previewHosts.map((h) =>
          h.mac === mac ? { ...h, speed, cut: speed === 0 } : h,
        );
        return undefined as unknown as T;
      }
      case "set_lag": {
        const mac = String(args?.mac ?? "");
        const lagIn = args?.lagIn as number | null;
        const lagOut = args?.lagOut as number | null;
        previewHosts = previewHosts.map((h) =>
          h.mac === mac
            ? {
                ...h,
                lag_in: lagIn !== null && lagIn !== undefined ? lagIn : h.lag_in,
                lag_out: lagOut !== null && lagOut !== undefined ? lagOut : h.lag_out,
              }
            : h,
        );
        return undefined as unknown as T;
      }
      case "reset_device": {
        const mac = String(args?.mac ?? "");
        previewHosts = previewHosts.map((h) =>
          h.mac === mac ? { ...h, speed: 100, cut: false, lag_in: 0, lag_out: 0 } : h,
        );
        return undefined as unknown as T;
      }
      case "reset_all": {
        previewHosts = previewHosts.map((h) => ({
          ...h,
          speed: 100,
          cut: false,
          lag_in: 0,
          lag_out: 0,
        }));
        return undefined as unknown as T;
      }
      case "set_lock_new":
        previewLockNew = Boolean(args?.enabled);
        return undefined as unknown as T;
      case "set_defend":
        previewDefend = Boolean(args?.enabled);
        return undefined as unknown as T;
      case "attach_adapter":
        previewRunning = true;
        return undefined as unknown as T;
      case "detach_adapter":
        previewRunning = false;
        return undefined as unknown as T;
      case "get_history":
        return previewHistory as unknown as T;
      case "data_directory":
        return "C:\\Users\\ocako\\AppData\\Local\\Nephilim" as unknown as T;
      default:
        return undefined as unknown as T;
    }
  }
  return invoke<T>(cmd, args);
}

export const api = {
  listAdapters: () => call<Adapter[]>("list_adapters"),
  attach: (pcapName: string) => call<void>("attach_adapter", { pcapName }),
  detach: () => call<void>("detach_adapter"),
  devices: () => call<Host[]>("list_devices"),
  status: () => call<EngineStatus>("get_status"),
  setSpeed: (mac: string, speed: number) =>
    call<void>("set_speed", { mac, speed }),
  setLag: (mac: string, lagIn: number | null, lagOut: number | null) =>
    call<void>("set_lag", { mac, lagIn, lagOut }),
  resetDevice: (mac: string) => call<void>("reset_device", { mac }),
  resetAll: () => call<void>("reset_all"),
  setLockNew: (enabled: boolean) => call<void>("set_lock_new", { enabled }),
  setDefend: (enabled: boolean) => call<void>("set_defend", { enabled }),
  rescan: () => call<void>("rescan"),
  pingGateway: () => call<void>("ping_gateway"),
  history: (limit = 200) => call<HistoryEntry[]>("get_history", { limit }),
  dataDirectory: () => call<string>("data_directory"),
};
