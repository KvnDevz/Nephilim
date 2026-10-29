import { useEffect, useState } from "react";
import { X, Ban, RotateCcw, Undo2, Copy, Check } from "lucide-react";
import { cn, timeAgo } from "../lib/format";
import type { Host } from "../lib/ipc";
import { DeviceIcon } from "./DeviceIcon";
import { displayName, Pill } from "./DeviceRow";

const SPEED_PRESETS = [0, 25, 50, 75, 100];
const LAG_PRESETS = [0, 50, 150, 300, 500];

export function Inspector({
  host,
  onClose,
  onSpeed,
  onCut,
  onRestore,
  onLag,
  onReset,
  busy,
}: {
  host: Host | null;
  onClose: () => void;
  onSpeed: (v: number) => void;
  onCut: () => void;
  onRestore: () => void;
  onLag: (lagIn: number | null, lagOut: number | null) => void;
  onReset: () => void;
  busy: boolean;
}) {
  const [lagIn, setLagIn] = useState(0);
  const [lagOut, setLagOut] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (host) {
      setLagIn(host.lag_in);
      setLagOut(host.lag_out);
    }
  }, [host?.mac, host?.lag_in, host?.lag_out]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!host) return null;

  const cut = host.cut || host.speed === 0;
  const throttled = !cut && host.speed > 0 && host.speed < 100;
  const lagging = host.lag_in > 0 || host.lag_out > 0;
  const locked = host.is_gateway || host.is_self;

  const copyValue = (label: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1200);
  };

  const speedColor = cut
    ? "var(--accent-red)"
    : throttled
      ? "var(--accent-yellow)"
      : "var(--fg-bright)";

  const sliderFill = cut
    ? "var(--accent-red)"
    : throttled
      ? "var(--accent-yellow)"
      : "var(--accent-blue)";

  return (
    <aside
      className="absolute top-0 right-0 bottom-0 z-20 flex w-[336px] shrink-0 flex-col overflow-hidden bg-[#0d1017] shadow-[-16px_0_32px_rgba(0,0,0,0.45)]"
      style={{ borderLeft: "1px solid var(--border-structural)" }}
    >
      {/* Section 1: Flush Header */}
      <div
        className="flex items-start gap-2.5 px-4 py-3.5"
        style={{ borderBottom: "1px solid var(--border-structural)" }}
      >
        <div
          className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[4px]"
          style={{
            backgroundColor: cut
              ? "var(--tint-red)"
              : throttled
                ? "var(--tint-yellow)"
                : "var(--bg-recessed)",
          }}
        >
          <DeviceIcon
            kind={host.is_self ? "self" : host.kind}
            tone={cut ? "danger" : throttled ? "warn" : "blue"}
            size={16}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2
              className="truncate text-[13.5px] font-semibold text-[#d7dae0]"
              title={displayName(host)}
            >
              {displayName(host)}
            </h2>
          </div>
          <p className="num mt-0.5 text-[11.5px] text-[#7f848e]">
            {host.ip} · {host.mac}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {cut ? (
              <Pill tone="red">Cut off</Pill>
            ) : throttled ? (
              <Pill tone="yellow">Limited ({host.speed}%)</Pill>
            ) : host.online ? (
              <Pill tone="green">Online</Pill>
            ) : (
              <Pill tone="neutral">Offline</Pill>
            )}
            {lagging && (
              <Pill tone="purple">
                Lag ↓{host.lag_in}ms ↑{host.lag_out}ms
              </Pill>
            )}
            {host.is_gateway && <Pill tone="blue">Gateway</Pill>}
            {host.is_self && <Pill tone="cyan">This PC</Pill>}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[4px] text-[#7f848e] transition-colors hover:bg-[#161a24] hover:text-[#d7dae0]"
          aria-label="Close inspector"
        >
          <X size={14} />
        </button>
      </div>

      {/* Scrollable Flush Sections (No Nested Cards) */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Section 2: Precision Bandwidth Shaper */}
        <section
          className="px-4 py-3.5"
          style={{ borderBottom: "1px solid var(--border-structural)" }}
        >
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] font-medium text-[#7f848e]">
              Bandwidth allowance
            </span>
            <span
              className="num text-[20px] font-semibold leading-none"
              style={{ color: speedColor }}
            >
              {host.speed}%
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={host.speed}
            disabled={busy || locked}
            onChange={(e) => onSpeed(Number(e.target.value))}
            className="odp-slider mt-3 w-full"
            style={
              {
                "--track-fill": sliderFill,
                "--track-pct": `${host.speed}%`,
              } as React.CSSProperties
            }
            aria-label="Bandwidth limit percentage"
          />

          <div className="mt-2.5 grid grid-cols-5 gap-1.5">
            {SPEED_PRESETS.map((pct) => {
              const active = host.speed === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  disabled={busy || locked}
                  onClick={() => onSpeed(pct)}
                  style={
                    active
                      ? { boxShadow: "inset 2px 0 0 var(--accent-blue)" }
                      : undefined
                  }
                  className={cn(
                    "num h-[26px] rounded-[4px] text-[11.5px] font-medium transition-colors disabled:opacity-40",
                    active
                      ? "bg-[#293144] text-[#d7dae0]"
                      : "bg-[#12151e] text-[#7f848e] hover:bg-[#161a24] hover:text-[#abb2bf]",
                  )}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 3: Asymmetric Latency Shaper */}
        <section
          className="px-4 py-3.5"
          style={{ borderBottom: "1px solid var(--border-structural)" }}
        >
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] font-medium text-[#7f848e]">
              Packet delay (lag switch)
            </span>
            <span className="num text-[11.5px] text-[#c678dd]">
              {lagging ? `Active` : "0 ms"}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <LagInput
              label="Inbound (RX)"
              value={lagIn}
              disabled={busy || locked}
              onChange={setLagIn}
              onCommit={(v) => onLag(v, null)}
            />
            <LagInput
              label="Outbound (TX)"
              value={lagOut}
              disabled={busy || locked}
              onChange={setLagOut}
              onCommit={(v) => onLag(null, v)}
            />
          </div>

          <div className="mt-2.5 flex items-center gap-1">
            {LAG_PRESETS.map((ms) => {
              const active = host.lag_in === ms && host.lag_out === ms;
              return (
                <button
                  key={ms}
                  type="button"
                  disabled={busy || locked}
                  onClick={() => {
                    setLagIn(ms);
                    setLagOut(ms);
                    onLag(ms, ms);
                  }}
                  style={
                    active && ms > 0
                      ? { boxShadow: "inset 2px 0 0 var(--accent-purple)" }
                      : undefined
                  }
                  className={cn(
                    "num h-[24px] flex-1 rounded-[4px] text-[11px] font-medium transition-colors disabled:opacity-40",
                    active
                      ? "bg-[#293144] text-[#d7dae0]"
                      : "bg-[#12151e] text-[#7f848e] hover:bg-[#161a24] hover:text-[#abb2bf]",
                  )}
                >
                  {ms}ms
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 4: Hardware & Network Telemetry */}
        <section className="px-4 py-3.5">
          <span className="text-[12px] font-medium text-[#7f848e]">
            Network telemetry
          </span>
          <div className="mt-2.5 space-y-2 text-[12px]">
            <TelemetryRow
              label="IPv4 address"
              value={host.ip}
              mono
              copied={copiedField === "ip"}
              onCopy={() => copyValue("ip", host.ip)}
            />
            <TelemetryRow
              label="MAC address"
              value={host.mac}
              mono
              copied={copiedField === "mac"}
              onCopy={() => copyValue("mac", host.mac)}
            />
            <TelemetryRow
              label="Hostname"
              value={host.hostname || "Unresolved"}
              mono
              copied={copiedField === "host"}
              onCopy={
                host.hostname ? () => copyValue("host", host.hostname) : undefined
              }
            />
            <TelemetryRow
              label="Vendor"
              value={host.vendor || "Unknown"}
            />
            <TelemetryRow
              label="Device class"
              value={host.kind}
            />
            <TelemetryRow
              label="Round-trip time"
              value={host.rtt_ms > 0 ? `${host.rtt_ms} ms` : "—"}
              mono
            />
            <TelemetryRow
              label="Last activity"
              value={timeAgo(host.last_seen_ms)}
              mono
            />
          </div>
        </section>
      </div>

      {/* Section 5: Footer Actions */}
      {!locked && (
        <div
          className="grid grid-cols-2 gap-2 px-4 py-3"
          style={{ borderTop: "1px solid var(--border-structural)" }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={cut ? onRestore : onCut}
            className={cn(
              "flex h-[30px] items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium transition-colors disabled:opacity-40",
              cut
                ? "bg-[rgba(152,195,121,0.14)] text-[#98c379] hover:bg-[rgba(152,195,121,0.22)]"
                : "bg-[rgba(224,108,117,0.14)] text-[#e06c75] hover:bg-[rgba(224,108,117,0.22)]",
            )}
          >
            {cut ? <RotateCcw size={13} /> : <Ban size={13} />}
            <span>{cut ? "Restore access" : "Cut connection"}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onReset}
            className="flex h-[30px] items-center justify-center gap-1.5 rounded-[4px] bg-[#161a24] text-[12px] font-medium text-[#abb2bf] transition-colors hover:bg-[#1c212e] hover:text-[#d7dae0] disabled:opacity-40"
          >
            <Undo2 size={13} />
            <span>Reset rules</span>
          </button>
        </div>
      )}
    </aside>
  );
}

function LagInput({
  label,
  value,
  disabled,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-[#7f848e]">{label}</span>
      <div className="relative flex h-[28px] items-center rounded-[4px] bg-[#12151e] focus-within:bg-[#222938] focus-within:[box-shadow:inset_2px_0_0_var(--accent-blue)]">
        <input
          type="number"
          min={0}
          max={5000}
          step={25}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            const v = Math.max(0, Math.min(5000, Number(e.target.value) || 0));
            onChange(v);
          }}
          onBlur={() => onCommit(value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onCommit(value);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="num h-full w-full bg-transparent pr-7 pl-2.5 text-[12px] text-[#d7dae0] outline-none disabled:opacity-40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="pointer-events-none absolute right-2 text-[11px] text-[#5c6370]">
          ms
        </span>
      </div>
    </label>
  );
}

function TelemetryRow({
  label,
  value,
  mono,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  mono?: boolean;
  copied?: boolean;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#7f848e]">{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          className={cn(
            "truncate text-[#abb2bf]",
            mono ? "num" : "capitalize",
          )}
          title={value}
        >
          {value}
        </span>
        {onCopy && (
          <button
            type="button"
            onClick={onCopy}
            className="rounded-[3px] p-0.5 text-[#5c6370] transition-colors hover:bg-[#161a24] hover:text-[#d7dae0]"
            aria-label={`Copy ${label}`}
            title={`Copy ${label}`}
          >
            {copied ? (
              <Check size={11} className="text-[#98c379]" />
            ) : (
              <Copy size={11} />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
