import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Zap, RotateCcw } from "lucide-react";
import { formatBits, formatCount } from "../lib/format";
import type { EngineStatus, Host } from "../lib/ipc";
import { DeviceIcon } from "./DeviceIcon";
import { displayName, Pill } from "./DeviceRow";

export function TrafficView({
  status,
  devices,
  onResetDevice,
}: {
  status: EngineStatus | null;
  devices: Host[];
  onResetDevice: (mac: string) => void;
}) {
  const [samples, setSamples] = useState<number[]>(() =>
    new Array(60).fill(status?.throughput_bps ?? 0),
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setSamples((prev) => {
        const next = prev.slice(1);
        next.push(status?.throughput_bps ?? 0);
        return next;
      });
    }, 900);
    return () => window.clearInterval(id);
  }, [status?.throughput_bps]);

  const peak = Math.max(...samples, 1_000_000);
  const now = formatBits(status?.throughput_bps ?? 0);
  const peakFmt = formatBits(Math.max(...samples, 0));
  const controlled = devices.filter(
    (d) => d.cut || d.speed < 100 || d.lag_in > 0 || d.lag_out > 0,
  );
  const dropped = status?.dropped_packets ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-[#0f1219] p-5">
      {/* Top: Flat Tonal Throughput Block */}
      <section className="rounded-[6px] bg-[#0d1017] p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-[12px] font-medium text-[#7f848e]">
              Live interface throughput
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="num text-[24px] font-semibold leading-none text-[#d7dae0]">
                {now.value}
              </span>
              <span className="num text-[12px] text-[#7f848e]">{now.unit}</span>
              <span className="num ml-2 text-[11.5px] text-[#5c6370]">
                Peak {peakFmt.value} {peakFmt.unit}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-[12px]">
            <span className="num flex items-center gap-1.5 text-[#abb2bf]">
              <ArrowDown size={13} className="text-[#61afef]" />
              {formatCount(status?.rx_packets ?? 0)} RX
            </span>
            <span className="num flex items-center gap-1.5 text-[#abb2bf]">
              <ArrowUp size={13} className="text-[#56b6c2]" />
              {formatCount(status?.tx_packets ?? 0)} TX
            </span>
            <span
              className="num flex items-center gap-1.5"
              style={{
                color: dropped > 0 ? "var(--accent-red)" : "var(--fg-secondary)",
              }}
            >
              <Zap size={13} />
              {formatCount(dropped)} dropped
            </span>
          </div>
        </div>

        <ThroughputChart samples={samples} peak={peak} />
      </section>

      {/* Bottom Grid: Session Counters + Active Traffic Rules */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[6px] bg-[#0d1017] p-4">
          <h2 className="text-[12.5px] font-semibold text-[#d7dae0]">
            Packet accounting
          </h2>
          <p className="mt-0.5 text-[11.5px] text-[#7f848e]">
            Cumulative frame statistics for the current capture session.
          </p>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <MetricTile
              label="Frames received"
              value={formatCount(status?.rx_packets ?? 0)}
              color="var(--fg-bright)"
            />
            <MetricTile
              label="Frames relayed"
              value={formatCount(status?.tx_packets ?? 0)}
              color="var(--fg-bright)"
            />
            <MetricTile
              label="Frames dropped"
              value={formatCount(dropped)}
              color={dropped > 0 ? "var(--accent-red)" : "var(--fg-bright)"}
            />
            <MetricTile
              label="Discovered hosts"
              value={String(status?.host_count ?? 0)}
              color="var(--fg-bright)"
            />
            <MetricTile
              label="Active rules"
              value={String(status?.target_count ?? 0)}
              color={
                (status?.target_count ?? 0) > 0
                  ? "var(--accent-yellow)"
                  : "var(--fg-bright)"
              }
            />
            <MetricTile
              label="Gateway IPv4"
              value={status?.gateway_ip || "—"}
              color="var(--accent-blue)"
            />
          </div>
        </section>

        <section className="flex flex-col rounded-[6px] bg-[#0d1017] p-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[12.5px] font-semibold text-[#d7dae0]">
                Active shaping & cut rules
              </h2>
              <p className="mt-0.5 text-[11.5px] text-[#7f848e]">
                Hosts currently intercepted by the Nephilim packet shaper.
              </p>
            </div>
            <span className="num rounded-[3px] bg-[#12151e] px-2 py-0.5 text-[11px] text-[#7f848e]">
              {controlled.length} active
            </span>
          </div>

          {controlled.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <p className="text-[12.5px] text-[#7f848e]">
                All hosts are running at unthrottled full speed (100%).
              </p>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-1">
              {controlled.map((host) => {
                const isCut = host.cut || host.speed === 0;
                const isLag = host.lag_in > 0 || host.lag_out > 0;
                return (
                  <div
                    key={host.mac}
                    className="flex h-[38px] items-center justify-between gap-2.5 rounded-[4px] bg-[#12151e] px-3"
                    style={{
                      boxShadow: isCut
                        ? "inset 2px 0 0 var(--accent-red)"
                        : "inset 2px 0 0 var(--accent-yellow)",
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <DeviceIcon
                        kind={host.is_self ? "self" : host.kind}
                        tone={isCut ? "danger" : "warn"}
                        size={14}
                      />
                      <span className="truncate text-[12.5px] font-medium text-[#d7dae0]">
                        {displayName(host)}
                      </span>
                      <span className="num text-[11.5px] text-[#7f848e]">
                        {host.ip}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {isLag && (
                        <Pill tone="purple">
                          ↓{host.lag_in} ↑{host.lag_out}ms
                        </Pill>
                      )}
                      <Pill tone={isCut ? "red" : "yellow"}>
                        {isCut ? "Cut (0%)" : `${host.speed}%`}
                      </Pill>
                      <button
                        type="button"
                        onClick={() => onResetDevice(host.mac)}
                        className="flex h-[22px] items-center gap-1 rounded-[3px] bg-[#161a24] px-2 text-[11px] text-[#abb2bf] transition-colors hover:bg-[#222938] hover:text-[#d7dae0]"
                      >
                        <RotateCcw size={10} />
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
    </div>
  );
}

function ThroughputChart({ samples, peak }: { samples: number[]; peak: number }) {
  const path = useMemo(() => {
    const w = 100;
    const h = 36;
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
    <div className="h-[104px] w-full rounded-[4px] bg-[#12151e] p-2">
      <svg
        viewBox="0 0 100 36"
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <defs>
          <linearGradient id="odp-trace-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(97, 175, 239, 0.20)" />
            <stop offset="100%" stopColor="rgba(97, 175, 239, 0.0)" />
          </linearGradient>
        </defs>

        {[9, 18, 27].map((y) => (
          <line
            key={y}
            x1="0"
            x2="100"
            y1={y}
            y2={y}
            stroke="#181c26"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        <path d={path.area} fill="url(#odp-trace-fill)" />
        <path
          d={path.line}
          fill="none"
          stroke="#61afef"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

function MetricTile({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="rounded-[4px] bg-[#12151e] px-3 py-2.5">
      <div className="text-[11px] text-[#7f848e]">{label}</div>
      <div
        className="num mt-1 truncate text-[16px] font-semibold leading-tight"
        style={{ color }}
      >
        {value}
      </div>
    </div>
  );
}
