import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { formatBits, formatCount } from "../lib/format";
import type { EngineStatus, Host } from "../lib/ipc";
import {
  displayName,
  isHostControlled,
  isHostCut,
  isHostLagged,
} from "../lib/devices";
import { DeviceIcon } from "./DeviceIcon";
import { ActionBar } from "./ActionBar";

export function TrafficView({
  status,
  devices,
  attached = true,
  onResetDevice,
  onResetAll,
  onOpenActions,
}: {
  status: EngineStatus | null;
  devices: Host[];
  attached?: boolean;
  onResetDevice: (mac: string) => void;
  onResetAll?: () => void;
  onOpenActions?: () => void;
}) {
  const [samples, setSamples] = useState<number[]>(() =>
    new Array(60).fill(status?.throughput_bps ?? 0),
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setSamples((prev) => {
        const next = prev.slice(1);
        next.push(attached ? (status?.throughput_bps ?? 0) : 0);
        return next;
      });
    }, 900);
    return () => window.clearInterval(id);
  }, [attached, status?.throughput_bps]);

  const peak = Math.max(...samples, 1_000_000);
  const now = formatBits(attached ? (status?.throughput_bps ?? 0) : 0);
  const peakFmt = formatBits(Math.max(...samples, 0));
  const controlled = attached ? devices.filter(isHostControlled) : [];
  const dropped = status?.dropped_packets ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
        {/* Throughput Hero & Area Chart */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-baseline gap-2">
              <span className="tnum text-[26px] font-semibold leading-none tracking-[-0.02em] text-[#f5f5f7]">
                {now.value}
              </span>
              <span className="tnum text-[13px] text-[var(--fg-muted)]">
                {now.unit}
              </span>
              <span className="tnum ml-2 text-[12px] text-[var(--fg-faint)]">
                Peak {peakFmt.value} {peakFmt.unit}
              </span>
            </div>

            <div className="tnum flex items-center gap-5 text-[12px] text-[var(--fg-muted)]">
              <span>
                RX{" "}
                <strong className="ml-1 font-medium text-[var(--fg-primary)]">
                  {formatCount(status?.rx_packets ?? 0)}
                </strong>
              </span>
              <span>
                TX{" "}
                <strong className="ml-1 font-medium text-[var(--fg-primary)]">
                  {formatCount(status?.tx_packets ?? 0)}
                </strong>
              </span>
              <span>
                Drop{" "}
                <strong
                  className="ml-1 font-medium"
                  style={{
                    color:
                      dropped > 0
                        ? "var(--accent-danger-soft)"
                        : "var(--fg-primary)",
                  }}
                >
                  {formatCount(dropped)}
                </strong>
              </span>
            </div>
          </div>

          <ThroughputChart samples={samples} peak={peak} />
        </section>

        {/* Compact Hairline Metric Strip */}
        <section className="grid grid-cols-3 border-y border-[var(--border-seam)] py-3">
          <StatCell
            label="Hosts"
            value={attached ? String(status?.host_count ?? 0) : "0"}
          />
          <StatCell
            label="Active Rules"
            value={String(controlled.length)}
            tone={controlled.length > 0 ? "warn" : "default"}
          />
          <StatCell
            label="Gateway"
            value={status?.gateway_ip || "—"}
          />
        </section>

        {/* Single-Line Active Rules List */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 px-2 text-[11.5px] font-medium text-[var(--fg-muted)]">
            <span>Active Rules</span>
            <span className="tnum text-[11px] font-normal text-[var(--fg-faint)]">
              {controlled.length}
            </span>
          </div>

          {controlled.length === 0 ? (
            <div className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-detail)] px-4 py-7 text-center text-[12.5px] text-[var(--fg-muted)]">
              {attached ? "All devices at 100%" : "Engine standby"}
            </div>
          ) : (
            <div className="flex flex-col gap-[1px]">
              {controlled.map((host) => {
                const cut = isHostCut(host);
                const lagged = isHostLagged(host);
                const maxLag = Math.max(host.lag_in, host.lag_out);
                return (
                  <div
                    key={host.mac}
                    className="flex h-[38px] items-center justify-between gap-3 rounded-[8px] px-2.5 transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <DeviceIcon
                        kind={host.is_self ? "self" : host.kind}
                        tone={cut ? "danger" : "warn"}
                        size={16}
                      />
                      <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                        {displayName(host)}
                      </span>
                      <span className="tnum shrink-0 text-[12px] text-[var(--fg-muted)]">
                        {host.ip}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <span
                        className="tnum text-[12px] font-medium"
                        style={{
                          color: cut
                            ? "var(--accent-danger-soft)"
                            : host.speed < 100
                              ? "var(--accent-warn-soft)"
                              : "var(--accent-lag-soft)",
                        }}
                      >
                        {cut
                          ? "Cut"
                          : host.speed < 100
                            ? lagged
                              ? `${host.speed}% · +${maxLag}ms`
                              : `${host.speed}%`
                            : `+${maxLag}ms`}
                      </span>

                      <button
                        type="button"
                        onClick={() => onResetDevice(host.mac)}
                        className="flex h-[24px] cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] text-[var(--fg-secondary)] transition-colors hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
                      >
                        <RotateCcw size={11} />
                        <span>Restore</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ActionBar
        statusDot={attached ? "live" : "warn"}
        statusText={
          !attached
            ? "Standby"
            : controlled.length > 0
              ? `${controlled.length} active`
              : "Online"
        }
        showRestoreAll={attached && controlled.length > 0}
        onRestoreAll={onResetAll}
        onOpenActions={onOpenActions ?? (() => {})}
      />
    </div>
  );
}

function ThroughputChart({ samples, peak }: { samples: number[]; peak: number }) {
  const path = useMemo(() => {
    const w = 100;
    const h = 34;
    const step = w / Math.max(1, samples.length - 1);
    const pts = samples.map((v, i) => {
      const norm = Math.min(1, v / peak);
      const y = h - Math.sqrt(norm) * (h - 3) - 1.5;
      return `${(i * step).toFixed(2)},${y.toFixed(2)}`;
    });
    return {
      line: `M${pts.join(" L")}`,
      area: `M0,${h} L${pts.join(" L")} L${w},${h} Z`,
    };
  }, [samples, peak]);

  return (
    <div className="h-[116px] w-full rounded-[10px] border border-[var(--border-control)] bg-[var(--bg-detail)] p-2.5">
      <svg
        viewBox="0 0 100 34"
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          <linearGradient id="rc-trace-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(255, 99, 99, 0.24)" />
            <stop offset="100%" stopColor="rgba(255, 99, 99, 0)" />
          </linearGradient>
        </defs>

        {[8.5, 17, 25.5].map((y) => (
          <line
            key={y}
            x1="0"
            x2="100"
            y1={y}
            y2={y}
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        <path d={path.area} fill="url(#rc-trace-fill)" />
        <path
          d={path.line}
          fill="none"
          stroke="#ff6363"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

function StatCell({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "warn";
}) {
  return (
    <div className="flex flex-col gap-0.5 px-2">
      <span className="text-[11.5px] text-[var(--fg-muted)]">{label}</span>
      <span
        className="tnum text-[14.5px] font-semibold"
        style={{
          color:
            tone === "warn" ? "var(--accent-warn-soft)" : "var(--fg-primary)",
        }}
      >
        {value}
      </span>
    </div>
  );
}
