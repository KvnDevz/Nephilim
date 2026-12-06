import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Shield, Copy, Check, ChevronDown, Monitor } from "lucide-react";
import { cn, timeAgo } from "../lib/format";
import type { Host } from "../lib/ipc";
import {
  clampSpeed,
  displayName,
  isHostAsymmetricLag,
  isHostCut,
  isHostLagged,
  isHostProtected,
  isSliderAdjustmentKey,
  parseLagDraft,
} from "../lib/devices";
import { DeviceIcon } from "./DeviceIcon";

const SPEED_STOPS = [
  { label: "Cut", value: 0 },
  { label: "25%", value: 25 },
  { label: "50%", value: 50 },
  { label: "75%", value: 75 },
  { label: "100%", value: 100 },
] as const;

const LAG_STOPS = [0, 50, 150, 300, 500] as const;

export function DeviceDetail({
  host,
  attached,
  busy,
  onSpeed,
  onLag,
  onCopy,
}: {
  host: Host | null;
  attached: boolean;
  busy: boolean;
  onSpeed: (speed: number) => void;
  onLag: (lagIn: number | null, lagOut: number | null) => void;
  onCopy: (label: string, value: string) => void;
}) {
  const [draftSpeed, setDraftSpeed] = useState<number | null>(null);
  const [lagIn, setLagIn] = useState(0);
  const [lagOut, setLagOut] = useState(0);
  const [splitOpen, setSplitOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const commitTimer = useRef<number | null>(null);

  useEffect(() => {
    setDraftSpeed(null);
    if (commitTimer.current !== null) {
      window.clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    if (host) {
      setLagIn(host.lag_in);
      setLagOut(host.lag_out);
      setSplitOpen(isHostAsymmetricLag(host));
    } else {
      setSplitOpen(false);
    }
  }, [host?.mac]);

  useEffect(() => {
    if (host) {
      setLagIn(host.lag_in);
      setLagOut(host.lag_out);
      if (isHostAsymmetricLag(host)) {
        setSplitOpen(true);
      }
    }
  }, [host?.lag_in, host?.lag_out]);

  useEffect(() => {
    return () => {
      if (commitTimer.current !== null) {
        window.clearTimeout(commitTimer.current);
      }
    };
  }, []);

  if (!attached || !host) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-[var(--bg-detail)] text-center">
        <Monitor size={18} className="text-[var(--fg-faint)]" />
        <p className="text-[12.5px] text-[var(--fg-muted)]">
          {attached ? "Select a device" : "Engine standby"}
        </p>
      </div>
    );
  }

  const shownSpeed = draftSpeed !== null ? draftSpeed : host.speed;
  const cut = shownSpeed === 0 || (draftSpeed === null && isHostCut(host));
  const throttled = !cut && shownSpeed > 0 && shownSpeed < 100;
  const lagged = isHostLagged(host);
  const protectedHost = isHostProtected(host);

  const sliderFill = cut
    ? "var(--accent-danger)"
    : throttled
      ? "var(--accent-warn-soft)"
      : "#f4f4f6";

  const speedTextColor = cut
    ? "var(--accent-danger-soft)"
    : throttled
      ? "var(--accent-warn-soft)"
      : "var(--fg-primary)";

  const commitSpeed = (next: number) => {
    const clamped = clampSpeed(next);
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

  const handleCopy = (field: string, label: string, text: string) => {
    onCopy(label, text);
    setCopiedField(field);
    window.setTimeout(() => {
      setCopiedField((cur) => (cur === field ? null : cur));
    }, 1200);
  };

  const subtitle =
    host.vendor && host.vendor !== "Unknown"
      ? `${host.vendor} · ${host.ip}`
      : host.ip;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--bg-detail)]">
      {/* Upper Calm Hero & Direct Controls */}
      <div className="flex flex-col gap-[18px] border-b border-[var(--border-seam)] px-[22px] pt-5 pb-[18px]">
        <div className="flex items-center gap-3">
          <div className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[10px] border border-white/[0.09] bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <DeviceIcon
              kind={host.is_self ? "self" : host.kind}
              tone={cut ? "danger" : throttled ? "warn" : "bright"}
              size={18}
            />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[#f5f5f7]"
              title={displayName(host)}
            >
              {displayName(host)}
            </h2>
            <p className="tnum mt-0.5 truncate text-[12px] text-[var(--fg-muted)]">
              {subtitle}
            </p>
          </div>
        </div>

        {protectedHost ? (
          <div className="flex items-center gap-2.5 rounded-[8px] bg-white/[0.03] px-3 py-2.5 text-[12px] text-[var(--fg-secondary)]">
            <Shield size={14} className="shrink-0 text-[var(--fg-muted)]" />
            <span>
              Protected host — Gateway and this PC cannot be limited or cut.
            </span>
          </div>
        ) : (
          <>
            {/* Ghost Bandwidth Slider + Borderless Quick-Stops */}
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <span className="text-[12px] text-[var(--fg-muted)]">
                  Bandwidth
                </span>
                <span
                  className="tnum text-[13px] font-semibold"
                  style={{ color: speedTextColor }}
                >
                  {cut ? "Cut" : `${shownSpeed}%`}
                </span>
              </div>

              <div className="py-1">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={shownSpeed}
                  disabled={busy}
                  aria-label={`Bandwidth limit for ${displayName(host)}`}
                  onChange={(e) => setDraftSpeed(Number(e.target.value))}
                  onPointerUp={(e) =>
                    commitSpeed(Number((e.target as HTMLInputElement).value))
                  }
                  onBlur={() => {
                    if (draftSpeed !== null) commitSpeed(draftSpeed);
                  }}
                  onKeyUp={(e) => {
                    if (isSliderAdjustmentKey(e.key)) {
                      commitSpeed(Number((e.target as HTMLInputElement).value));
                    }
                  }}
                  className="rc-slider w-full"
                  style={
                    {
                      "--track-fill": sliderFill,
                      "--track-pct": `${shownSpeed}%`,
                    } as CSSProperties
                  }
                />
              </div>

              <div className="tnum flex items-center justify-between gap-1">
                {SPEED_STOPS.map((stop) => {
                  const active = shownSpeed === stop.value;
                  return (
                    <button
                      key={stop.value}
                      type="button"
                      disabled={busy}
                      onClick={() => commitSpeed(stop.value)}
                      className={cn(
                        "cursor-pointer rounded-[6px] px-2.5 py-1 text-[11.5px] transition-colors disabled:opacity-40",
                        active
                          ? stop.value === 0
                            ? "bg-[var(--tint-danger)] font-medium text-[var(--accent-danger-soft)]"
                            : "bg-white/[0.09] font-medium text-[#f5f5f7]"
                          : "text-[var(--fg-muted)] hover:bg-white/[0.045] hover:text-[#d4d4d8]",
                      )}
                    >
                      {stop.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Inline Lag Selector + On-Demand Split RX/TX */}
            <div className="flex flex-col gap-2.5 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-[var(--fg-muted)]">Lag</span>
                <div className="tnum flex items-center gap-0.5">
                  {LAG_STOPS.map((ms) => {
                    const active = host.lag_in === ms && host.lag_out === ms;
                    return (
                      <button
                        key={ms}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setLagIn(ms);
                          setLagOut(ms);
                          onLag(ms, ms);
                        }}
                        className={cn(
                          "cursor-pointer rounded-[6px] px-2 py-0.5 text-[11.5px] transition-colors disabled:opacity-40",
                          active
                            ? ms === 0
                              ? "bg-white/[0.09] font-medium text-[#f5f5f7]"
                              : "bg-[var(--tint-lag)] font-medium text-[var(--accent-lag-soft)]"
                            : "text-[var(--fg-muted)] hover:bg-white/[0.045] hover:text-[#d4d4d8]",
                        )}
                      >
                        {ms === 0 ? "Off" : active ? `${ms} ms` : String(ms)}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setSplitOpen((s) => !s)}
                    className={cn(
                      "ml-1 inline-flex cursor-pointer items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[11px] transition-colors",
                      splitOpen
                        ? "bg-white/[0.07] text-[#d4d4d8]"
                        : "text-[#63636e] hover:text-[var(--fg-secondary)]",
                    )}
                    aria-expanded={splitOpen}
                  >
                    <span>Split</span>
                    <ChevronDown
                      size={11}
                      className={cn(
                        "transition-transform duration-150",
                        splitOpen && "rotate-180",
                      )}
                    />
                  </button>
                </div>
              </div>

              {splitOpen && (
                <div className="grid grid-cols-2 gap-2">
                  <LagField
                    label="RX"
                    value={lagIn}
                    disabled={busy}
                    onChange={setLagIn}
                    onCommit={(v) => onLag(v, null)}
                  />
                  <LagField
                    label="TX"
                    value={lagOut}
                    disabled={busy}
                    onChange={setLagOut}
                    onCommit={(v) => onLag(null, v)}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Lower Authentic Raycast Metadata Panel */}
      <div className="flex flex-col px-[22px] pt-2 pb-4">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] py-2 text-[12.5px]">
          <span className="text-[var(--fg-muted)]">Status</span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {cut ? (
              <MetaTag tone="danger">Cut</MetaTag>
            ) : throttled ? (
              <MetaTag tone="warn">Throttled</MetaTag>
            ) : host.online ? (
              <MetaTag tone="live">Online</MetaTag>
            ) : (
              <MetaTag tone="neutral">Offline</MetaTag>
            )}

            {lagged && (
              <MetaTag tone="lag">
                {host.lag_in === host.lag_out
                  ? `+${host.lag_in} ms`
                  : `↓${host.lag_in} · ↑${host.lag_out} ms`}
              </MetaTag>
            )}

            {host.is_gateway && <MetaTag tone="neutral">Gateway</MetaTag>}
            {host.is_self && <MetaTag tone="neutral">This PC</MetaTag>}
          </div>
        </div>

        <MetaRow
          label="IP Address"
          value={host.ip}
          copied={copiedField === "ip"}
          onCopy={() => handleCopy("ip", "IP", host.ip)}
        />
        <MetaRow
          label="MAC Address"
          value={host.mac}
          copied={copiedField === "mac"}
          onCopy={() => handleCopy("mac", "MAC", host.mac)}
        />
        <MetaRow
          label="RTT"
          value={host.rtt_ms > 0 ? `${host.rtt_ms} ms` : "—"}
        />
        <MetaRow label="Last Seen" value={timeAgo(host.last_seen_ms)} last />
      </div>
    </div>
  );
}

function LagField({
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
  const [draft, setDraft] = useState(String(value));
  const skipNextBlur = useRef(false);

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const flushCommit = () => {
    const parsed = parseLagDraft(draft, value);
    setDraft(String(parsed.value));
    if (parsed.changed) {
      onChange(parsed.value);
      onCommit(parsed.value);
    }
  };

  return (
    <label className="flex h-[28px] items-center justify-between gap-2 rounded-[7px] border border-[var(--border-control)] bg-white/[0.03] px-2.5 text-[11.5px] focus-within:border-white/[0.2] focus-within:bg-white/[0.05]">
      <span className="text-[var(--fg-muted)]">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={5000}
          step={25}
          value={draft}
          disabled={disabled}
          aria-label={`${label} lag in milliseconds`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (skipNextBlur.current) {
              skipNextBlur.current = false;
              return;
            }
            flushCommit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.stopPropagation();
              skipNextBlur.current = true;
              flushCommit();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Escape") {
              e.stopPropagation();
              skipNextBlur.current = true;
              setDraft(String(value));
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="tnum w-[56px] bg-transparent text-right text-[12px] text-[var(--fg-primary)] outline-none disabled:opacity-40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="text-[11px] text-[var(--fg-faint)]">ms</span>
      </div>
    </label>
  );
}

function MetaTag({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "live" | "warn" | "danger" | "lag" | "neutral";
}) {
  const styles = {
    live: { bg: "var(--tint-live)", fg: "var(--accent-live-soft)" },
    warn: { bg: "var(--tint-warn)", fg: "var(--accent-warn-soft)" },
    danger: { bg: "var(--tint-danger)", fg: "var(--accent-danger-soft)" },
    lag: { bg: "var(--tint-lag)", fg: "var(--accent-lag-soft)" },
    neutral: { bg: "rgba(255, 255, 255, 0.07)", fg: "#d4d4d8" },
  }[tone];

  return (
    <span
      className="tnum inline-flex items-center rounded-[5px] px-2 py-0.5 text-[11.5px] font-medium"
      style={{ backgroundColor: styles.bg, color: styles.fg }}
    >
      {children}
    </span>
  );
}

function MetaRow({
  label,
  value,
  copied,
  onCopy,
  last = false,
}: {
  label: string;
  value: string;
  copied?: boolean;
  onCopy?: () => void;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "group flex items-center justify-between gap-3 py-2 text-[12.5px]",
        !last && "border-b border-[var(--border-subtle)]",
      )}
    >
      <span className="shrink-0 text-[var(--fg-muted)]">{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          className="tnum selectable truncate text-[var(--fg-primary)]"
          title={value}
        >
          {value}
        </span>
        {onCopy && (
          <button
            type="button"
            onClick={onCopy}
            className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-[5px] text-[var(--fg-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
            aria-label={`Copy ${label}`}
            title={`Copy ${label}`}
          >
            {copied ? (
              <Check size={11.5} className="text-[var(--accent-live-soft)]" />
            ) : (
              <Copy size={11.5} />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
