import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Minus,
  Square,
  X,
  RefreshCw,
  RotateCcw,
  Power,
} from "lucide-react";
import { cn, formatBits, formatCount } from "../lib/format";
import { isTauri, type Adapter, type EngineStatus } from "../lib/ipc";

const safeWin = () => (isTauri() ? getCurrentWindow() : null);

export function TitleBar({
  status,
  adapters,
  attached,
  busy,
  onPickAdapter,
  onToggleAttach,
  onRescan,
  onResetAll,
}: {
  status: EngineStatus | null;
  adapters: Adapter[];
  attached: boolean;
  busy: boolean;
  onPickAdapter: (pcapName: string) => void;
  onToggleAttach: () => void;
  onRescan: () => void;
  onResetAll: () => void;
}) {
  const net = formatBits(status?.throughput_bps ?? 0);
  const activeAdapter = status?.adapter ?? adapters[0] ?? null;
  const controlled = status?.target_count ?? 0;
  const dropped = status?.dropped_packets ?? 0;

  return (
    <header
      data-tauri-drag-region
      className="drag-region flex h-[40px] shrink-0 items-center justify-between bg-[#0d1017] pl-3 select-none"
      style={{ borderBottom: "1px solid var(--border-structural)" }}
    >
      {/* Left: Brand + Adapter Control */}
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2 pr-1">
          <BrandMark />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#d7dae0]">
            Nephilim
          </span>
          <span
            className="h-[6px] w-[6px] rounded-full"
            style={{
              backgroundColor: attached ? "var(--accent-green)" : "var(--accent-yellow)",
            }}
            title={attached ? "Engine capturing" : "Engine standby"}
          />
        </div>

        {/* Recessed borderless adapter selector */}
        {adapters.length > 0 && (
          <select
            value={activeAdapter?.pcap_name ?? ""}
            onChange={(e) => onPickAdapter(e.target.value)}
            aria-label="Network interface"
            className="no-drag h-[26px] max-w-[230px] truncate rounded-[4px] bg-[#12151e] px-2.5 text-[12px] text-[#abb2bf] transition-colors outline-none hover:bg-[#161a24] focus:bg-[#222938] focus:text-[#d7dae0]"
            style={{ border: "none" }}
          >
            {adapters.map((a) => (
              <option key={a.pcap_name} value={a.pcap_name} className="bg-[#0d1017] text-[#abb2bf]">
                {a.description || a.pcap_name} ({a.ip})
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={onToggleAttach}
          disabled={busy || !activeAdapter}
          className={cn(
            "no-drag flex h-[26px] w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium transition-colors disabled:opacity-40",
            attached
              ? "bg-[#161a24] text-[#abb2bf] hover:bg-[#1c212e] hover:text-[#d7dae0]"
              : "bg-[rgba(152,195,121,0.14)] text-[#98c379] hover:bg-[rgba(152,195,121,0.22)]",
          )}
          title={attached ? "Detach capture engine" : "Attach capture engine"}
        >
          <Power size={12} className="shrink-0" />
          <span>{attached ? "Capturing" : "Attach"}</span>
        </button>

        <button
          type="button"
          onClick={onRescan}
          disabled={busy || !attached}
          className="no-drag flex h-[26px] items-center gap-1.5 rounded-[4px] bg-[#161a24] px-2.5 text-[12px] font-medium text-[#abb2bf] transition-colors hover:bg-[#1c212e] hover:text-[#d7dae0] disabled:opacity-40"
          title="Probe subnet with ARP, mDNS, NetBIOS and PTR queries"
        >
          <RefreshCw size={12} className={cn(busy && "animate-spin")} />
          <span>Rescan</span>
        </button>
      </div>

      {/* Center: Live Tabular Telemetry Strip */}
      <div className="hidden items-center gap-5 lg:flex">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[12px] text-[#7f848e]">Rate</span>
          <span className="num text-[12.5px] font-semibold text-[#d7dae0]">
            {attached ? net.value : "0.0"}
          </span>
          <span className="num text-[11px] text-[#7f848e]">{attached ? net.unit : "bps"}</span>
        </div>

        <div className="flex items-baseline gap-1.5">
          <span className="text-[12px] text-[#7f848e]">Rules</span>
          <span
            className="num text-[12px] font-medium"
            style={{
              color: controlled > 0 ? "var(--accent-yellow)" : "var(--fg-primary)",
            }}
          >
            {controlled} / {status?.host_count ?? 0}
          </span>
        </div>

        <div className="flex items-baseline gap-3 text-[12px]">
          <span className="num text-[#7f848e]">
            RX <strong className="font-medium text-[#abb2bf]">{formatCount(status?.rx_packets ?? 0)}</strong>
          </span>
          <span className="num text-[#7f848e]">
            TX <strong className="font-medium text-[#abb2bf]">{formatCount(status?.tx_packets ?? 0)}</strong>
          </span>
          <span className="num text-[#7f848e]">
            Drop{" "}
            <strong
              className="font-medium"
              style={{ color: dropped > 0 ? "var(--accent-red)" : "var(--fg-primary)" }}
            >
              {formatCount(dropped)}
            </strong>
          </span>
        </div>
      </div>

      {/* Right: Restore All + Window Controls */}
      <div className="flex h-full items-center gap-2">
        {controlled > 0 && (
          <button
            type="button"
            onClick={onResetAll}
            disabled={busy}
            className="no-drag flex h-[26px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[rgba(152,195,121,0.14)] px-2.5 text-[12px] font-medium text-[#98c379] transition-colors hover:bg-[rgba(152,195,121,0.22)] disabled:opacity-40"
            title="Restore all devices to full speed (100%)"
          >
            <RotateCcw size={12} className="shrink-0" />
            <span>Restore all</span>
            <span className="num font-semibold">({controlled})</span>
          </button>
        )}

        <WindowControls />
      </div>
    </header>
  );
}

function BrandMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="1.5" y="2.5" width="5" height="3" rx="1" fill="#61afef" />
      <rect x="9.5" y="2.5" width="5" height="3" rx="1" fill="#61afef" />
      <rect x="1.5" y="10.5" width="5" height="3" rx="1" fill="#56b6c2" />
      <rect x="9.5" y="10.5" width="5" height="3" rx="1" fill="#56b6c2" />
      <path d="M8 2v12" stroke="#e06c75" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function WindowControls() {
  const btn =
    "no-drag grid h-full w-[42px] place-items-center text-[#7f848e] transition-colors duration-100 hover:bg-[#161a24] hover:text-[#d7dae0]";

  return (
    <div className="flex h-full items-center">
      <button
        type="button"
        className={btn}
        onClick={() => void safeWin()?.minimize()}
        aria-label="Minimize window"
      >
        <Minus size={14} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => void safeWin()?.toggleMaximize()}
        aria-label="Maximize window"
      >
        <Square size={11} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={cn(btn, "hover:bg-[#e06c75] hover:text-[#0a0c10]")}
        onClick={() => void safeWin()?.close()}
        aria-label="Close window"
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
