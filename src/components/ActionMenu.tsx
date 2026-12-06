import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Ban,
  RotateCcw,
  Gauge,
  Timer,
  Undo2,
  Copy,
  RefreshCw,
  Activity,
  ShieldCheck,
  Lock,
  ArrowRight,
} from "lucide-react";
import { cn } from "../lib/format";
import type { EngineStatus, Host } from "../lib/ipc";
import type { AppView } from "../lib/shortcuts";
import { displayName, isHostCut, isHostLagged, isHostProtected } from "../lib/devices";
import { Kbd } from "./ActionBar";

type ActionItem = {
  id: string;
  section: "host" | "network";
  label: string;
  icon: typeof Ban;
  keys?: string[];
  tone?: "default" | "danger" | "live";
  onRun: () => void;
};

export function ActionMenu({
  open,
  onClose,
  view,
  attached,
  status,
  selectedHost,
  onCut,
  onRestore,
  onSpeed,
  onToggleLag,
  onResetDevice,
  onCopyIp,
  onCopyMac,
  onRescan,
  onResetAll,
  onPingGateway,
  onDefend,
  onLockNew,
  onView,
}: {
  open: boolean;
  onClose: () => void;
  view: AppView;
  attached: boolean;
  status: EngineStatus | null;
  selectedHost: Host | null;
  onCut: () => void;
  onRestore: () => void;
  onSpeed: (speed: number) => void;
  onToggleLag: () => void;
  onResetDevice: () => void;
  onCopyIp: () => void;
  onCopyMac: () => void;
  onRescan: () => void;
  onResetAll: () => void;
  onPingGateway: () => void;
  onDefend: (v: boolean) => void;
  onLockNew: (v: boolean) => void;
  onView: (v: AppView) => void;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const items = useMemo<ActionItem[]>(() => {
    const list: ActionItem[] = [];

    if (attached && selectedHost && view === "devices") {
      const protectedHost = isHostProtected(selectedHost);
      const cut = isHostCut(selectedHost);
      const lagged = isHostLagged(selectedHost);

      if (!protectedHost) {
        list.push(
          cut
            ? {
                id: "restore",
                section: "host",
                label: "Restore Access",
                icon: RotateCcw,
                keys: ["↵"],
                tone: "live",
                onRun: onRestore,
              }
            : {
                id: "cut",
                section: "host",
                label: "Cut Connection",
                icon: Ban,
                keys: ["↵"],
                tone: "danger",
                onRun: onCut,
              },
        );
        for (const pct of [25, 50, 75, 100]) {
          list.push({
            id: `speed-${pct}`,
            section: "host",
            label: pct === 100 ? "Set Full Speed (100%)" : `Limit Speed to ${pct}%`,
            icon: Gauge,
            onRun: () => onSpeed(pct),
          });
        }
        list.push({
          id: "lag",
          section: "host",
          label: lagged ? "Clear Latency" : "Add 150ms Lag",
          icon: Timer,
          keys: ["Ctrl", "L"],
          onRun: onToggleLag,
        });
        list.push({
          id: "reset-host",
          section: "host",
          label: "Reset Device Rules",
          icon: Undo2,
          keys: ["Ctrl", "⌫"],
          onRun: onResetDevice,
        });
      }

      list.push({
        id: "copy-ip",
        section: "host",
        label: "Copy IPv4 Address",
        icon: Copy,
        keys: ["Ctrl", "C"],
        onRun: onCopyIp,
      });
      list.push({
        id: "copy-mac",
        section: "host",
        label: "Copy MAC Address",
        icon: Copy,
        onRun: onCopyMac,
      });
    }

    if (attached) {
      list.push({
        id: "rescan",
        section: "network",
        label: "Rescan Subnet",
        icon: RefreshCw,
        keys: ["Ctrl", "⇧", "R"],
        onRun: onRescan,
      });
      if ((status?.target_count ?? 0) > 0) {
        list.push({
          id: "restore-all",
          section: "network",
          label: `Restore All (${status?.target_count ?? 0})`,
          icon: RotateCcw,
          tone: "live",
          onRun: onResetAll,
        });
      }
      list.push({
        id: "ping",
        section: "network",
        label: "Ping Gateway",
        icon: Activity,
        onRun: onPingGateway,
      });
    }

    list.push({
      id: "toggle-defend",
      section: "network",
      label: status?.defend ? "Disable ARP Defender" : "Enable ARP Defender",
      icon: ShieldCheck,
      onRun: () => onDefend(!(status?.defend ?? false)),
    });
    list.push({
      id: "toggle-lock",
      section: "network",
      label: status?.lock_new ? "Disable Lock New" : "Enable Lock New",
      icon: Lock,
      onRun: () => onLockNew(!(status?.lock_new ?? false)),
    });

    const views: { id: AppView; label: string; digit: string }[] = [
      { id: "devices", label: "Go to Devices", digit: "1" },
      { id: "traffic", label: "Go to Traffic", digit: "2" },
      { id: "history", label: "Go to History", digit: "3" },
      { id: "settings", label: "Go to Settings", digit: "4" },
    ];
    for (const v of views) {
      if (v.id === view) continue;
      list.push({
        id: `view-${v.id}`,
        section: "network",
        label: v.label,
        icon: ArrowRight,
        keys: ["Ctrl", v.digit],
        onRun: () => onView(v.id),
      });
    }

    return list;
  }, [
    attached,
    selectedHost,
    view,
    status?.target_count,
    status?.defend,
    status?.lock_new,
    onCut,
    onRestore,
    onSpeed,
    onToggleLag,
    onResetDevice,
    onCopyIp,
    onCopyMac,
    onRescan,
    onResetAll,
    onPingGateway,
    onDefend,
    onLockNew,
    onView,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.label.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlight(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setHighlight((cur) =>
      filtered.length === 0 ? 0 : Math.min(cur, filtered.length - 1),
    );
  }, [filtered.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-actions-trigger="true"]')) return;
      if (panelRef.current && target && !panelRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [open, onClose]);

  const execute = (item: ActionItem | undefined) => {
    if (!item) return;
    onClose();
    item.onRun();
  };

  const hostItems = filtered.filter((i) => i.section === "host");
  const networkItems = filtered.filter((i) => i.section === "network");
  const ordered = [...hostItems, ...networkItems];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={{ duration: 0.13, ease: [0.2, 0, 0, 1] }}
          role="dialog"
          aria-label="Actions menu"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight((i) => (ordered.length ? (i + 1) % ordered.length : 0));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((i) =>
                ordered.length ? (i - 1 + ordered.length) % ordered.length : 0,
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              execute(ordered[highlight]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          className="fixed right-3.5 bottom-11 z-40 flex w-[264px] flex-col overflow-hidden rounded-[11px] border border-[var(--border-popover)] bg-[var(--bg-popover)] shadow-[0_20px_50px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
        >
          <div className="max-h-[300px] overflow-y-auto p-1.5">
            {ordered.length === 0 ? (
              <div className="px-2.5 py-6 text-center text-[12px] text-[var(--fg-muted)]">
                No matching actions
              </div>
            ) : (
              <>
                {hostItems.length > 0 && selectedHost && (
                  <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-[var(--fg-faint)]">
                    {displayName(selectedHost)}
                  </div>
                )}
                {hostItems.map((item) => {
                  const idx = ordered.indexOf(item);
                  return (
                    <ActionRow
                      key={item.id}
                      item={item}
                      active={idx === highlight}
                      onHover={() => setHighlight(idx)}
                      onClick={() => execute(item)}
                    />
                  );
                })}

                {hostItems.length > 0 && networkItems.length > 0 && (
                  <div className="my-1.5 h-[1px] bg-white/[0.07]" />
                )}

                {networkItems.map((item) => {
                  const idx = ordered.indexOf(item);
                  return (
                    <ActionRow
                      key={item.id}
                      item={item}
                      active={idx === highlight}
                      onHover={() => setHighlight(idx)}
                      onClick={() => execute(item)}
                    />
                  );
                })}
              </>
            )}
          </div>

          <div className="border-t border-[var(--border-seam)] px-2.5 py-2">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              placeholder="Filter actions..."
              spellCheck={false}
              className="w-full bg-transparent text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ActionRow({
  item,
  active,
  onHover,
  onClick,
}: {
  item: ActionItem;
  active: boolean;
  onHover: () => void;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onMouseEnter={onHover}
      onClick={onClick}
      className={cn(
        "flex h-[30px] w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] px-2 text-left text-[12px] transition-colors",
        active ? "bg-white/[0.095]" : "hover:bg-white/[0.05]",
        item.tone === "danger"
          ? "text-[var(--accent-danger-soft)]"
          : item.tone === "live"
            ? "text-[var(--accent-live-soft)]"
            : active
              ? "text-white"
              : "text-[#d4d4d8]",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon size={13} strokeWidth={1.8} className="shrink-0 opacity-85" />
        <span className="truncate">{item.label}</span>
      </span>
      {item.keys && (
        <span className="flex shrink-0 items-center gap-1">
          {item.keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      )}
    </button>
  );
}
