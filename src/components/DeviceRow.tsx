import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, RotateCcw, Shield, Timer } from "lucide-react";
import { cn, timeAgo } from "../lib/format";
import type { Host } from "../lib/ipc";
import { DeviceIcon } from "./DeviceIcon";

export const TABLE_GRID_COLS =
  "grid-cols-[minmax(190px,1.25fr)_minmax(175px,1.1fr)_136px_412px]";

export type FilterKey = "all" | "online" | "shaped" | "cut" | "lag";

const QUICK_SPEEDS = [25, 50, 100] as const;

export function useHostFilter(devices: Host[], query: string, filter: FilterKey) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((d) => {
      const isCut = d.cut || d.speed === 0;
      const isThrottled = !isCut && d.speed > 0 && d.speed < 100;
      const isLag = d.lag_in > 0 || d.lag_out > 0;

      if (filter === "online" && !d.online) return false;
      if (filter === "cut" && !isCut) return false;
      if (filter === "shaped" && !isThrottled && !isCut) return false;
      if (filter === "lag" && !isLag) return false;

      if (!q) return true;
      return (
        d.hostname.toLowerCase().includes(q) ||
        d.vendor.toLowerCase().includes(q) ||
        d.ip.includes(q) ||
        d.mac.toLowerCase().includes(q)
      );
    });
  }, [devices, query, filter]);
}

export function displayName(h: Host): string {
  if (h.hostname) return h.hostname;
  if (h.is_gateway) return "Default Gateway";
  if (h.is_self) return "This Workstation";
  if (h.vendor && h.vendor !== "Unknown") return `${h.vendor} (${h.ip.split(".").pop()})`;
  return `Host ${h.ip}`;
}

export function DeviceRow({
  host,
  selected,
  onSelect,
  onSpeed,
  onCut,
  onRestore,
  onLag,
}: {
  host: Host;
  selected: boolean;
  onSelect: () => void;
  onSpeed: (speed: number) => void;
  onCut: () => void;
  onRestore: () => void;
  onLag: (lagIn: number | null, lagOut: number | null) => void;
  onReset?: () => void;
  busy?: boolean;
}) {
  const locked = host.is_gateway || host.is_self;

  // Local slider drag state so polling never fights the pointer
  const [draftSpeed, setDraftSpeed] = useState<number | null>(null);
  const commitTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (commitTimer.current !== null) {
        window.clearTimeout(commitTimer.current);
      }
    };
  }, []);

  // Once host.speed catches up or drag ends, clear draftSpeed smoothly
  const shownSpeed = draftSpeed !== null ? draftSpeed : host.speed;
  const cut = shownSpeed === 0 || (draftSpeed === null && host.cut);
  const throttled = !cut && shownSpeed > 0 && shownSpeed < 100;
  const lagging = host.lag_in > 0 || host.lag_out > 0;

  // Left 2px bar & row background luminance
  const leftBar = selected
    ? "inset 2px 0 0 var(--accent-blue)"
    : cut
      ? "inset 2px 0 0 var(--accent-red)"
      : throttled
        ? "inset 2px 0 0 var(--accent-yellow)"
        : lagging
          ? "inset 2px 0 0 var(--accent-purple)"
          : "none";

  const rowBg = selected
    ? "bg-[#222938]"
    : cut
      ? "bg-[rgba(224,108,117,0.06)] hover:bg-[#1c212e]"
      : throttled
        ? "bg-[rgba(229,192,123,0.05)] hover:bg-[#1c212e]"
        : "bg-[#0f1219] hover:bg-[#1c212e]";

  const iconWellBg = cut
    ? "var(--tint-red)"
    : throttled
      ? "var(--tint-yellow)"
      : host.is_gateway
        ? "var(--tint-blue)"
        : host.is_self
          ? "var(--tint-cyan)"
          : "var(--bg-dock)";

  const iconTone = cut
    ? "danger"
    : throttled
      ? "warn"
      : host.is_gateway
        ? "blue"
        : host.is_self
          ? "cyan"
          : host.online
            ? "normal"
            : "muted";

  const rttColor =
    host.rtt_ms <= 0
      ? "var(--fg-muted)"
      : host.rtt_ms <= 25
        ? "var(--accent-green)"
        : host.rtt_ms <= 80
          ? "var(--accent-yellow)"
          : "var(--accent-red)";

  const sliderFill =
    shownSpeed === 0
      ? "var(--accent-red)"
      : shownSpeed < 100
        ? "var(--accent-yellow)"
        : "var(--accent-blue)";

  const commitSpeed = (next: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(next)));
    setDraftSpeed(clamped);
    onSpeed(clamped);
    if (commitTimer.current !== null) {
      window.clearTimeout(commitTimer.current);
    }
    commitTimer.current = window.setTimeout(() => {
      setDraftSpeed(null);
      commitTimer.current = null;
    }, 350);
  };

  return (
    <div
      role="row"
      tabIndex={0}
      aria-selected={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        boxShadow: leftBar,
        borderBottom: "1px solid var(--border-subtle)",
      }}
      className={cn(
        "group grid h-[50px] cursor-pointer items-center gap-3 px-3.5 transition-colors duration-100 outline-none",
        TABLE_GRID_COLS,
        rowBg,
      )}
    >
      {/* Column 1: Device Identity */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className="relative grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[4px]"
          style={{ backgroundColor: iconWellBg }}
        >
          <DeviceIcon
            kind={host.is_self ? "self" : host.kind}
            tone={iconTone}
            size={15}
          />
          <span
            className="absolute -right-0.5 -bottom-0.5 h-[6px] w-[6px] rounded-full"
            style={{
              backgroundColor: host.online ? "var(--accent-green)" : "var(--fg-muted)",
            }}
            title={host.online ? "Online" : "Offline"}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "truncate text-[13px] font-medium",
                cut
                  ? "text-[#7f848e] line-through"
                  : selected
                    ? "text-[#d7dae0]"
                    : "text-[#abb2bf]",
              )}
              title={displayName(host)}
            >
              {displayName(host)}
            </span>

            {host.is_gateway && <Pill tone="blue">Gateway</Pill>}
            {host.is_self && <Pill tone="cyan">This PC</Pill>}
            {cut && <Pill tone="red">Cut</Pill>}
            {throttled && <Pill tone="yellow">{shownSpeed}%</Pill>}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[#7f848e]">
            <span className="capitalize">{host.kind}</span>
            {!host.online && <span className="text-[#5c6370]">· Offline</span>}
          </div>
        </div>
      </div>

      {/* Column 2: IPv4, MAC & OUI Vendor */}
      <div className="min-w-0">
        <div className="num text-[12.5px] font-medium text-[#abb2bf]">{host.ip}</div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <span className="num shrink-0 text-[11px] text-[#7f848e]">{host.mac}</span>
          {host.vendor && host.vendor !== "Unknown" && (
            <span
              className="truncate rounded-[3px] bg-[#161a24] px-1.5 py-0 text-[11px] text-[#7f848e] group-hover:bg-[#222938] group-hover:text-[#abb2bf]"
              title={host.vendor}
            >
              {host.vendor}
            </span>
          )}
        </div>
      </div>

      {/* Column 3: Latency & Seen (Fixed 136px Track) */}
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="num shrink-0 text-[12px] font-medium" style={{ color: rttColor }}>
            {host.rtt_ms > 0 ? `${host.rtt_ms} ms` : "—"}
          </span>
          {lagging && (
            <Pill tone="purple">+{Math.max(host.lag_in, host.lag_out)}ms</Pill>
          )}
        </div>
        <div className="num mt-0.5 truncate text-[11px] text-[#5c6370]">
          {timeAgo(host.last_seen_ms)}
        </div>
      </div>

      {/* Column 4: Zero-Shift Fixed-Grid Controls (412px = 248px + 8px + 72px + 8px + 76px) */}
      <div
        className="flex h-full w-[412px] items-center justify-end cursor-default"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {locked ? (
          <div className="flex h-[30px] w-[412px] items-center justify-between rounded-[4px] bg-[#12151e] px-3 text-[11.5px] text-[#5c6370]">
            <span className="num text-[#7f848e]">100% · Unrestricted</span>
            <span className="flex items-center gap-1.5 text-[#7f848e]">
              <Shield size={11} className="text-[#61afef]" />
              <span>Protected Host</span>
            </span>
          </div>
        ) : (
          <div className="grid w-[412px] grid-cols-[248px_72px_76px] items-center gap-2">
            {/* Slot 1 (248px Fixed): Unified Bandwidth Pod [ % Readout | Slider | 25 · 50 · 100 ] */}
            <div className="flex h-[30px] w-[248px] items-center rounded-[4px] bg-[#12151e] px-2">
              <span
                className="num w-[36px] shrink-0 text-right text-[11.5px] font-semibold"
                style={{ color: sliderFill }}
              >
                {shownSpeed}%
              </span>

              <div className="mx-2 flex w-[90px] shrink-0 items-center">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={shownSpeed}
                  aria-label={`Bandwidth percentage for ${displayName(host)}`}
                  onChange={(e) => {
                    setDraftSpeed(Number(e.target.value));
                  }}
                  onPointerUp={(e) => {
                    commitSpeed(Number((e.target as HTMLInputElement).value));
                  }}
                  onBlur={() => {
                    if (draftSpeed !== null) {
                      commitSpeed(draftSpeed);
                    }
                  }}
                  onKeyUp={(e) => {
                    commitSpeed(Number((e.target as HTMLInputElement).value));
                  }}
                  className="odp-slider w-full"
                  style={
                    {
                      "--track-fill": sliderFill,
                      "--track-pct": `${shownSpeed}%`,
                    } as React.CSSProperties
                  }
                />
              </div>

              <div className="mr-1.5 h-[14px] w-[1px] shrink-0 bg-[#0f1219]" />

              <div className="grid w-[88px] shrink-0 grid-cols-3 gap-0.5">
                {QUICK_SPEEDS.map((pct) => {
                  const active = !cut && shownSpeed === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => commitSpeed(pct)}
                      className={cn(
                        "num flex h-[22px] w-full items-center justify-center rounded-[3px] text-[11px] font-medium transition-colors duration-100",
                        active
                          ? "bg-[#293144] text-[#d7dae0]"
                          : "text-[#7f848e] hover:bg-[#161a24] hover:text-[#d7dae0]",
                      )}
                      title={`Set bandwidth to ${pct}%`}
                    >
                      {pct}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Slot 2 (72px Fixed): 1-Click Lag Switch */}
            <button
              type="button"
              onClick={() => onLag(lagging ? 0 : 150, lagging ? 0 : 150)}
              style={
                lagging
                  ? {
                      backgroundColor: "var(--tint-purple)",
                      color: "var(--accent-purple)",
                      boxShadow: "inset 2px 0 0 var(--accent-purple)",
                    }
                  : undefined
              }
              className={cn(
                "num flex h-[30px] w-[72px] shrink-0 items-center justify-center gap-1 rounded-[4px] text-[11.5px] font-medium transition-colors duration-100",
                !lagging &&
                  "bg-[#161a24] text-[#abb2bf] hover:bg-[#222938] hover:text-[#d7dae0]",
              )}
              title={lagging ? "Clear artificial latency" : "Inject 150ms latency"}
            >
              <Timer size={12} className="shrink-0" />
              <span>{lagging ? `${Math.max(host.lag_in, host.lag_out)}ms` : "Lag"}</span>
            </button>

            {/* Slot 3 (76px Fixed): 1-Click Cut / Restore Toggle */}
            <button
              type="button"
              onClick={() => {
                if (cut) {
                  setDraftSpeed(100);
                  onRestore();
                  if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
                  commitTimer.current = window.setTimeout(() => setDraftSpeed(null), 350);
                } else {
                  setDraftSpeed(0);
                  onCut();
                  if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
                  commitTimer.current = window.setTimeout(() => setDraftSpeed(null), 350);
                }
              }}
              style={
                cut
                  ? {
                      backgroundColor: "rgba(224, 108, 117, 0.18)",
                      color: "var(--accent-red)",
                      boxShadow: "inset 2px 0 0 var(--accent-red)",
                    }
                  : undefined
              }
              className={cn(
                "flex h-[30px] w-[76px] shrink-0 items-center justify-center gap-1 rounded-[4px] text-[11.5px] font-medium transition-colors duration-100",
                !cut &&
                  "bg-[#161a24] text-[#abb2bf] hover:bg-[rgba(224,108,117,0.14)] hover:text-[#e06c75]",
              )}
              title={cut ? "Restore full network access (100%)" : "Cut network access (0%)"}
            >
              {cut ? (
                <RotateCcw size={12} className="shrink-0" />
              ) : (
                <Ban size={12} className="shrink-0" />
              )}
              <span>{cut ? "Restore" : "Cut"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Pill({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "blue" | "cyan" | "green" | "yellow" | "red" | "purple" | "neutral";
}) {
  const styles = {
    blue: { bg: "var(--tint-blue)", fg: "var(--accent-blue)" },
    cyan: { bg: "var(--tint-cyan)", fg: "var(--accent-cyan)" },
    green: { bg: "var(--tint-green)", fg: "var(--accent-green)" },
    yellow: { bg: "var(--tint-yellow)", fg: "var(--accent-yellow)" },
    red: { bg: "var(--tint-red)", fg: "var(--accent-red)" },
    purple: { bg: "var(--tint-purple)", fg: "var(--accent-purple)" },
    neutral: { bg: "var(--bg-dock)", fg: "var(--fg-muted)" },
  }[tone];

  return (
    <span
      className="num inline-flex h-[18px] shrink-0 items-center rounded-[3px] px-1.5 text-[11px] font-medium"
      style={{ backgroundColor: styles.bg, color: styles.fg }}
    >
      {children}
    </span>
  );
}
