import { useState } from "react";
import {
  Search,
  X,
  Radio,
  WifiOff,
  Loader2,
  Activity,
} from "lucide-react";
import { cn } from "../lib/format";
import type { Host } from "../lib/ipc";
import {
  DeviceRow,
  TABLE_GRID_COLS,
  useHostFilter,
  type FilterKey,
} from "./DeviceRow";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "online", label: "Online" },
  { key: "shaped", label: "Limited" },
  { key: "cut", label: "Cut" },
  { key: "lag", label: "Lag" },
];

export function DeviceTable({
  devices,
  selected,
  onSelect,
  onSpeed,
  onCut,
  onRestore,
  onLag,
  onResetDevice,
  onPingGateway,
  attached,
  loading,
  busy,
}: {
  devices: Host[];
  selected: string | null;
  onSelect: (mac: string) => void;
  onSpeed: (mac: string, speed: number) => void;
  onCut: (mac: string) => void;
  onRestore: (mac: string) => void;
  onLag: (mac: string, lagIn: number | null, lagOut: number | null) => void;
  onResetDevice: (mac: string) => void;
  onPingGateway: () => void;
  attached: boolean;
  loading: boolean;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const visible = useHostFilter(devices, query, filter);

  const counts: Record<FilterKey, number> = {
    all: devices.length,
    online: devices.filter((d) => d.online).length,
    shaped: devices.filter((d) => d.cut || d.speed < 100).length,
    cut: devices.filter((d) => d.cut || d.speed === 0).length,
    lag: devices.filter((d) => d.lag_in > 0 || d.lag_out > 0).length,
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0f1219]">
      {/* SubHeader Filter & Diagnostics Bar */}
      <div
        className="flex h-[40px] shrink-0 items-center justify-between gap-3 bg-[#0f1219] px-3.5"
        style={{ borderBottom: "1px solid var(--border-structural)" }}
      >
        <div className="flex items-center gap-2.5">
          {/* Recessed Borderless Search Input */}
          <div className="group relative flex h-[28px] w-[240px] items-center rounded-[4px] bg-[#12151e] focus-within:bg-[#222938] focus-within:[box-shadow:inset_2px_0_0_var(--accent-blue)]">
            <Search
              size={13}
              className="pointer-events-none ml-2.5 shrink-0 text-[#5c6370] group-focus-within:text-[#61afef]"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter hostname, IP, MAC, vendor..."
              spellCheck={false}
              className="h-full w-full bg-transparent px-2 text-[12px] text-[#abb2bf] placeholder:text-[#5c6370] focus:text-[#d7dae0] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mr-1.5 rounded-[3px] p-0.5 text-[#7f848e] hover:bg-[#161a24] hover:text-[#d7dae0]"
                aria-label="Clear filter"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Segmented Filter Control */}
          <div className="flex items-center gap-0.5 rounded-[4px] bg-[#12151e] p-[2px]">
            {FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "flex h-[24px] items-center gap-1.5 rounded-[3px] px-2.5 text-[11.5px] font-medium transition-colors duration-100",
                    active
                      ? "bg-[#1c212e] text-[#d7dae0]"
                      : "text-[#7f848e] hover:text-[#abb2bf]",
                  )}
                >
                  <span>{f.label}</span>
                  <span
                    className={cn(
                      "num text-[11px]",
                      active ? "text-[#61afef]" : "text-[#5c6370]",
                    )}
                  >
                    {counts[f.key]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Quick Diagnostics & Scan Status */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onPingGateway}
            disabled={busy || !attached}
            className="flex h-[26px] items-center gap-1.5 rounded-[4px] bg-[#161a24] px-2.5 text-[11.5px] font-medium text-[#abb2bf] transition-colors hover:bg-[#1c212e] hover:text-[#d7dae0] disabled:opacity-40"
            title="Verify gateway reachability"
          >
            <Activity size={12} className="text-[#56b6c2]" />
            <span>Ping gateway</span>
          </button>

          <div className="hidden items-center gap-1.5 text-[11.5px] sm:flex">
            {attached ? (
              <span className="flex items-center gap-1.5 text-[#98c379]">
                <Radio size={12} />
                <span>ARP + PTR active</span>
              </span>
            ) : (
              <span className="text-[#5c6370]">Standby</span>
            )}
          </div>
        </div>
      </div>

      {/* Sticky 4-Column Table Header */}
      <div
        className={cn(
          "grid h-[28px] shrink-0 items-center gap-3 bg-[#0d1017] px-3.5 text-[11px] font-semibold text-[#7f848e]",
          TABLE_GRID_COLS,
        )}
        style={{ borderBottom: "1px solid var(--border-structural)" }}
      >
        <span>Device</span>
        <span>Address & Vendor</span>
        <span>Latency & Seen</span>
        <span className="text-right">Bandwidth & Controls</span>
      </div>

      {/* Scrollable Table Rows */}
      <div className="min-h-0 flex-1 overflow-y-auto" role="rowgroup">
        {loading && devices.length === 0 ? (
          <SkeletonRows />
        ) : visible.length === 0 ? (
          <EmptyState
            hasDevices={devices.length > 0}
            attached={attached}
            query={query}
            filter={filter}
          />
        ) : (
          visible.map((host) => (
            <DeviceRow
              key={host.mac}
              host={host}
              selected={selected === host.mac}
              onSelect={() => onSelect(host.mac)}
              onSpeed={(s) => onSpeed(host.mac, s)}
              onCut={() => onCut(host.mac)}
              onRestore={() => onRestore(host.mac)}
              onLag={(li, lo) => onLag(host.mac, li, lo)}
              onReset={() => onResetDevice(host.mac)}
              busy={busy}
            />
          ))
        )}
      </div>
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="flex flex-col">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className={cn("grid h-[48px] items-center gap-3 px-3.5", TABLE_GRID_COLS)}
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            opacity: 0.7 - i * 0.08,
          }}
        >
          <div className="flex items-center gap-2.5">
            <div className="h-[30px] w-[30px] rounded-[4px] bg-[#0d1017]" />
            <div className="space-y-1.5">
              <div className="h-3 w-28 rounded-[3px] bg-[#161a24]" />
              <div className="h-2.5 w-16 rounded-[3px] bg-[#0d1017]" />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="h-3 w-24 rounded-[3px] bg-[#161a24]" />
            <div className="h-2.5 w-32 rounded-[3px] bg-[#0d1017]" />
          </div>
          <div className="space-y-1.5">
            <div className="h-3 w-14 rounded-[3px] bg-[#161a24]" />
            <div className="h-2.5 w-16 rounded-[3px] bg-[#0d1017]" />
          </div>
          <div className="flex justify-end gap-2">
            <div className="h-5 w-32 rounded-[3px] bg-[#0d1017]" />
            <div className="h-5 w-16 rounded-[3px] bg-[#161a24]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  hasDevices,
  attached,
  query,
  filter,
}: {
  hasDevices: boolean;
  attached: boolean;
  query: string;
  filter: FilterKey;
}) {
  if (hasDevices) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 py-20 text-center">
        <Search size={20} className="text-[#5c6370]" />
        <p className="text-[13px] font-medium text-[#d7dae0]">No matching hosts</p>
        <p className="max-w-[300px] text-[12px] text-[#7f848e]">
          {query
            ? `No host matches "${query}". Clear the search box to view all hosts.`
            : `No hosts are currently in the "${filter}" state.`}
        </p>
      </div>
    );
  }

  if (!attached) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2.5 py-20 text-center">
        <div className="grid h-10 w-10 place-items-center rounded-[6px] bg-[#0d1017] text-[#7f848e]">
          <WifiOff size={18} />
        </div>
        <p className="text-[13px] font-medium text-[#d7dae0]">Capture engine detached</p>
        <p className="max-w-[320px] text-[12px] text-[#7f848e]">
          Select a network interface in the top command bar and click Attach to scan your LAN.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2.5 py-20 text-center">
      <div className="grid h-10 w-10 place-items-center rounded-[6px] bg-[#0d1017] text-[#61afef]">
        <Loader2 size={18} className="animate-spin" />
      </div>
      <p className="text-[13px] font-medium text-[#d7dae0]">Probing subnet...</p>
      <p className="max-w-[320px] text-[12px] text-[#7f848e]">
        Sending ARP sweeps and resolving DHCP lease names from your gateway.
      </p>
    </div>
  );
}
