import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Check, X, Clock } from "lucide-react";
import { api, type HistoryEntry } from "../lib/ipc";
import { cn } from "../lib/format";
import {
  filterHistory,
  formatHistoryTime,
  normalizeHistoryKind,
  type EffectiveHistoryKind,
  type HistoryKind,
} from "../lib/history";
import { ActionBar } from "./ActionBar";

const KIND_FILTERS: { key: HistoryKind; label: string }[] = [
  { key: "all", label: "All Events" },
  { key: "cut", label: "Cut" },
  { key: "speed", label: "Speed" },
  { key: "lag", label: "Lag" },
  { key: "restore", label: "Restore" },
  { key: "defender", label: "Defender" },
  { key: "lock_new", label: "Lock New" },
  { key: "attach", label: "Attach" },
];

const KIND_META: Record<EffectiveHistoryKind, { label: string; color: string }> = {
  cut: { label: "Cut", color: "var(--accent-danger-soft)" },
  speed: { label: "Speed", color: "var(--accent-warn-soft)" },
  lag: { label: "Lag", color: "var(--accent-lag-soft)" },
  restore: { label: "Restore", color: "var(--accent-live-soft)" },
  defender: { label: "Defender", color: "var(--accent-live-soft)" },
  lock_new: { label: "Lock New", color: "var(--accent-warn-soft)" },
  attach: { label: "Attach", color: "var(--fg-secondary)" },
  other: { label: "Event", color: "var(--fg-muted)" },
};

export function HistoryView({
  query: controlledQuery,
  onQuery: controlledOnQuery,
  refreshNonce = 0,
  searchInputRef,
  onOpenActions,
}: {
  query?: string;
  onQuery?: (q: string) => void;
  refreshNonce?: number;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onOpenActions?: () => void;
}) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [internalQuery, setInternalQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<HistoryKind>("all");
  const [menuOpen, setMenuOpen] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const query = controlledQuery ?? internalQuery;
  const setQuery = controlledOnQuery ?? setInternalQuery;

  const load = async () => {
    setLoading(true);
    try {
      setEntries(await api.history(300));
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshNonce]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  const visible = useMemo(
    () => filterHistory(entries, query, kindFilter),
    [entries, query, kindFilter],
  );

  const activeFilterLabel =
    KIND_FILTERS.find((f) => f.key === kindFilter)?.label ?? "All Events";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      {/* Top 50px Search & Filter Bar */}
      <div className="relative flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-seam)] px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            ref={searchInputRef}
            data-search-input="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter history..."
            spellCheck={false}
            aria-label="Filter history"
            className="h-full w-full bg-transparent text-[15px] font-normal tracking-[-0.01em] text-[var(--fg-primary)] placeholder:text-[#63636e] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-[5px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
              aria-label="Clear filter"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          className={cn(
            "flex h-[28px] shrink-0 cursor-pointer items-center gap-2 rounded-[7px] border border-[var(--border-control)] px-2.5 text-[12px] font-medium transition-colors",
            menuOpen || kindFilter !== "all"
              ? "bg-white/[0.085] text-[var(--fg-primary)]"
              : "bg-white/[0.05] text-[#d4d4d8] hover:bg-white/[0.08]",
          )}
        >
          <span>{activeFilterLabel}</span>
          <ChevronDown
            size={12}
            className={cn(
              "text-[var(--fg-muted)] transition-transform duration-150",
              menuOpen && "rotate-180",
            )}
          />
        </button>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              ref={menuRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.12, ease: [0.2, 0, 0, 1] }}
              role="listbox"
              aria-label="Filter history by action"
              className="fixed right-4 top-[92px] z-40 w-[176px] rounded-[10px] border border-[var(--border-popover)] bg-[var(--bg-popover)] p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
            >
              {KIND_FILTERS.map((opt) => {
                const active = opt.key === kindFilter;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setKindFilter(opt.key);
                      setMenuOpen(false);
                    }}
                    className={cn(
                      "flex h-[28px] w-full cursor-pointer items-center gap-2 rounded-[7px] px-2 text-[12px] transition-colors",
                      active
                        ? "bg-white/[0.09] font-medium text-white"
                        : "text-[#d4d4d8] hover:bg-white/[0.05]",
                    )}
                  >
                    <span className="grid w-3.5 place-items-center">
                      {active && <Check size={12} />}
                    </span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Single-Line Event Rows */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Clock size={18} className="text-[var(--fg-faint)]" />
            <p className="text-[13px] font-medium text-[var(--fg-primary)]">
              {entries.length === 0 ? "No events yet" : "No matching events"}
            </p>
            {(query || kindFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setKindFilter("all");
                }}
                className="mt-0.5 cursor-pointer rounded-[7px] bg-white/[0.06] px-2.5 py-1 text-[12px] text-[#d4d4d8] transition-colors hover:bg-white/[0.1] hover:text-white"
              >
                Clear filter
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col">
            {visible.map((entry, idx) => {
              const kind = normalizeHistoryKind(entry);
              const meta = KIND_META[kind];
              return (
                <div
                  key={`${entry.ts}-${idx}`}
                  className="grid h-[36px] grid-cols-[74px_118px_1fr_72px] items-center gap-3 border-b border-[var(--border-subtle)] px-2 text-[12.5px] last:border-b-0 hover:bg-white/[0.03]"
                >
                  <span
                    className="truncate font-medium"
                    style={{ color: meta.color }}
                  >
                    {meta.label}
                  </span>
                  <span className="tnum selectable truncate text-[var(--fg-primary)]">
                    {entry.ip || "—"}
                  </span>
                  <span className="truncate text-[var(--fg-secondary)]">
                    {entry.detail}
                  </span>
                  <span className="tnum text-right text-[11.5px] text-[var(--fg-faint)]">
                    {formatHistoryTime(entry.ts)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ActionBar
        statusDot="muted"
        statusText={
          loading
            ? "Loading..."
            : `${visible.length} ${visible.length === 1 ? "event" : "events"}`
        }
        primaryAction={{
          label: "Refresh",
          keys: ["Ctrl", "R"],
          disabled: loading,
          onClick: () => void load(),
        }}
        onOpenActions={onOpenActions ?? (() => {})}
      />
    </div>
  );
}
