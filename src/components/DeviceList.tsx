import { useEffect, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChevronDown,
  Check,
  X,
  WifiOff,
  Loader2,
  Search,
  Power,
} from "lucide-react";
import { cn } from "../lib/format";
import type { Host } from "../lib/ipc";
import {
  displayName,
  formatRowAccessory,
  isHostCut,
  type FilterKey,
} from "../lib/devices";
import { DeviceIcon } from "./DeviceIcon";

const FILTER_OPTIONS: { key: FilterKey; label: string; short: string }[] = [
  { key: "all", label: "All Devices", short: "All Devices" },
  { key: "online", label: "Online", short: "Online" },
  { key: "shaped", label: "Limited", short: "Limited" },
  { key: "cut", label: "Cut", short: "Cut" },
  { key: "lag", label: "Lag", short: "Lag" },
];

export function DeviceSearchBar({
  query,
  onQuery,
  filter,
  onFilter,
  counts,
  searchInputRef,
}: {
  query: string;
  onQuery: (q: string) => void;
  filter: FilterKey;
  onFilter: (f: FilterKey) => void;
  counts: Record<FilterKey, number>;
  searchInputRef: RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current =
    FILTER_OPTIONS.find((f) => f.key === filter) ?? FILTER_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="relative flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-seam)] bg-[var(--bg-canvas)] px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <input
          ref={searchInputRef}
          data-search-input="true"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search devices..."
          spellCheck={false}
          aria-label="Search devices"
          className="h-full w-full bg-transparent text-[15px] font-normal tracking-[-0.01em] text-[var(--fg-primary)] placeholder:text-[#63636e] outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQuery("")}
            className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-[5px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
            aria-label="Clear search"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <div className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            "flex h-[28px] cursor-pointer items-center gap-2 rounded-[7px] border border-[var(--border-control)] px-2.5 text-[12px] font-medium transition-colors",
            open || filter !== "all"
              ? "bg-white/[0.085] text-[var(--fg-primary)]"
              : "bg-white/[0.05] text-[#d4d4d8] hover:bg-white/[0.08]",
          )}
        >
          <span>{current.short}</span>
          <ChevronDown
            size={12}
            className={cn(
              "text-[var(--fg-muted)] transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              ref={menuRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.12, ease: [0.2, 0, 0, 1] }}
              role="listbox"
              aria-label="Filter devices"
              className="fixed right-4 top-[92px] z-40 w-[184px] rounded-[10px] border border-[var(--border-popover)] bg-[var(--bg-popover)] p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = opt.key === filter;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onFilter(opt.key);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex h-[30px] w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] px-2 text-[12px] transition-colors",
                      active
                        ? "bg-white/[0.09] font-medium text-white"
                        : "text-[#d4d4d8] hover:bg-white/[0.05]",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="grid w-3.5 place-items-center">
                        {active && <Check size={12} />}
                      </span>
                      <span>{opt.label}</span>
                    </span>
                    <span className="tnum text-[11px] text-[var(--fg-muted)]">
                      {counts[opt.key]}
                    </span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export function DeviceList({
  devices,
  grouped,
  selectedMac,
  onSelect,
  attached,
  loading,
  busy,
  hasAdapter,
  onAttach,
  onClearFilter,
}: {
  devices: Host[];
  grouped: { active: Host[]; local: Host[]; ordered: Host[] };
  selectedMac: string | null;
  onSelect: (mac: string) => void;
  attached: boolean;
  loading: boolean;
  busy: boolean;
  hasAdapter: boolean;
  onAttach: () => void;
  onClearFilter: () => void;
}) {
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (!selectedMac) return;
    const el = rowRefs.current.get(selectedMac);
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedMac]);

  return (
    <div
      className="flex min-h-0 w-[40%] min-w-[280px] max-w-[440px] shrink-0 flex-col overflow-y-auto border-r border-[var(--border-seam)] bg-[var(--bg-canvas)] px-2 py-2.5"
      role="listbox"
      aria-label="Network devices"
    >
      {!attached ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="grid h-10 w-10 place-items-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[var(--fg-muted)]">
            <WifiOff size={18} />
          </div>
          <div className="space-y-1">
            <p className="text-[13.5px] font-medium text-[var(--fg-primary)]">
              Engine standby
            </p>
            <p className="text-[12px] text-[var(--fg-muted)]">
              Attach an interface to discover LAN devices.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !hasAdapter}
            onClick={onAttach}
            className="mt-1 flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[7px] bg-[var(--tint-live)] px-3 text-[12px] font-medium text-[var(--accent-live-soft)] transition-colors hover:bg-[rgba(48,209,88,0.2)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Power size={12} />
            <span>Attach</span>
          </button>
        </div>
      ) : loading && devices.length === 0 ? (
        <div className="flex flex-col gap-1 px-1 pt-1">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex h-[38px] items-center justify-between gap-3 rounded-[8px] px-2.5"
              style={{ opacity: 0.65 - i * 0.08 }}
            >
              <div className="flex items-center gap-2.5">
                <div className="h-4 w-4 rounded-[4px] bg-white/[0.07]" />
                <div className="h-3 w-32 rounded-[4px] bg-white/[0.07]" />
              </div>
              <div className="h-2.5 w-10 rounded-[4px] bg-white/[0.05]" />
            </div>
          ))}
        </div>
      ) : devices.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
          <Loader2
            size={18}
            className="animate-spin text-[var(--fg-secondary)]"
          />
          <p className="text-[13px] font-medium text-[var(--fg-primary)]">
            Scanning network...
          </p>
        </div>
      ) : grouped.ordered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
          <Search size={18} className="text-[var(--fg-faint)]" />
          <p className="text-[13px] font-medium text-[var(--fg-primary)]">
            No matching devices
          </p>
          <button
            type="button"
            onClick={onClearFilter}
            className="mt-0.5 cursor-pointer rounded-[7px] bg-white/[0.06] px-2.5 py-1 text-[12px] text-[#d4d4d8] transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            Clear filter
          </button>
        </div>
      ) : (
        <>
          {grouped.active.length > 0 && (
            <div className="mb-2.5">
              <SectionHeader label="Active" count={grouped.active.length} />
              <div className="flex flex-col gap-[1px]">
                {grouped.active.map((host) => (
                  <DeviceListRow
                    key={host.mac}
                    host={host}
                    selected={selectedMac === host.mac}
                    onSelect={() => onSelect(host.mac)}
                    registerRef={(el) => {
                      if (el) rowRefs.current.set(host.mac, el);
                      else rowRefs.current.delete(host.mac);
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {grouped.local.length > 0 && (
            <div>
              <SectionHeader
                label="Local Network"
                count={grouped.local.length}
              />
              <div className="flex flex-col gap-[1px]">
                {grouped.local.map((host) => (
                  <DeviceListRow
                    key={host.mac}
                    host={host}
                    selected={selectedMac === host.mac}
                    onSelect={() => onSelect(host.mac)}
                    registerRef={(el) => {
                      if (el) rowRefs.current.set(host.mac, el);
                      else rowRefs.current.delete(host.mac);
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SectionHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
      <span>{label}</span>
      <span className="tnum text-[11px] font-normal text-[var(--fg-faint)]">
        {count}
      </span>
    </div>
  );
}

function DeviceListRow({
  host,
  selected,
  onSelect,
  registerRef,
}: {
  host: Host;
  selected: boolean;
  onSelect: () => void;
  registerRef: (el: HTMLButtonElement | null) => void;
}) {
  const cut = isHostCut(host);
  const accessory = formatRowAccessory(host);

  const iconTone = selected
    ? "bright"
    : cut
      ? "danger"
      : !host.online
        ? "muted"
        : "default";

  const accessoryColor =
    accessory?.tone === "danger"
      ? "var(--accent-danger-soft)"
      : accessory?.tone === "warn"
        ? "var(--accent-warn-soft)"
        : accessory?.tone === "lag"
          ? "var(--accent-lag-soft)"
          : "var(--fg-faint)";

  const dotColor =
    accessory?.tone === "danger"
      ? "var(--accent-danger)"
      : accessory?.tone === "warn"
        ? "var(--accent-warn)"
        : "var(--accent-lag)";

  return (
    <button
      ref={registerRef}
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "flex h-[38px] w-full shrink-0 cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 text-left transition-colors duration-100",
        selected
          ? "bg-[var(--bg-active)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          : "hover:bg-white/[0.04]",
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <DeviceIcon
          kind={host.is_self ? "self" : host.kind}
          tone={iconTone}
          size={16}
        />
        <span
          className={cn(
            "truncate whitespace-nowrap text-[13px]",
            selected
              ? "font-medium text-white"
              : cut || !host.online
                ? "font-normal text-[#8e8e98]"
                : "font-normal text-[#d4d4d8]",
          )}
          title={displayName(host)}
        >
          {displayName(host)}
        </span>
      </span>

      {accessory && (
        <span
          className="tnum inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11.5px]"
          style={{
            color: accessoryColor,
            fontWeight: accessory.tone === "muted" ? 400 : 500,
          }}
        >
          {accessory.dot && (
            <span
              className="h-[5px] w-[5px] shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          )}
          <span>{accessory.text}</span>
        </span>
      )}
    </button>
  );
}
