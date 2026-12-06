import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, motion } from "motion/react";
import {
  Minus,
  Square,
  X,
  ChevronDown,
  Check,
  RefreshCw,
  Power,
} from "lucide-react";
import { cn, formatBits } from "../lib/format";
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
}: {
  status: EngineStatus | null;
  adapters: Adapter[];
  attached: boolean;
  busy: boolean;
  onPickAdapter: (pcapName: string) => void;
  onToggleAttach: () => void;
  onRescan: () => void;
  onResetAll?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const net = formatBits(status?.throughput_bps ?? 0);
  const activeAdapter = status?.adapter ?? adapters[0] ?? null;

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

  return (
    <header
      data-tauri-drag-region
      className="drag-region flex h-[38px] shrink-0 items-center justify-between border-b border-[var(--border-seam)] bg-[var(--bg-bar)] pl-3.5 select-none"
    >
      {/* Left: Brand */}
      <div className="flex items-center gap-2">
        <div
          className="grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[10px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
          style={{
            background: "linear-gradient(145deg, #ff6363, #d93838)",
          }}
          aria-hidden
        >
          N
        </div>
        <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#f5f5f7]">
          Nephilim
        </span>
      </div>

      {/* Right: Single Borderless Status/Adapter Trigger + Windows Controls */}
      <div className="flex h-full items-center gap-1">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={
            activeAdapter
              ? `${activeAdapter.description || activeAdapter.pcap_name} (${activeAdapter.ip})`
              : "Network interface"
          }
          className={cn(
            "no-drag tnum flex h-[26px] cursor-pointer items-center gap-2 rounded-[6px] px-2.5 text-[12px] transition-colors",
            menuOpen
              ? "bg-white/[0.08] text-[var(--fg-primary)]"
              : "text-[var(--fg-secondary)] hover:bg-white/[0.06] hover:text-[var(--fg-primary)]",
          )}
        >
          <span
            className="h-[6px] w-[6px] shrink-0 rounded-full"
            style={{
              backgroundColor: attached
                ? "var(--accent-live)"
                : "var(--accent-warn)",
              boxShadow: attached ? "0 0 8px rgba(48, 209, 88, 0.5)" : "none",
            }}
          />
          <span>{attached ? `${net.value} ${net.unit}` : "Standby"}</span>
          <ChevronDown
            size={12}
            className={cn(
              "text-[var(--fg-faint)] transition-transform duration-150",
              menuOpen && "rotate-180 text-[var(--fg-secondary)]",
            )}
          />
        </button>

        <div className="ml-1.5 flex h-full items-center border-l border-white/[0.055]">
          <WindowControls />
        </div>
      </div>

      {/* Anchored Adapter & Engine Popover */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            ref={menuRef}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.13, ease: [0.2, 0, 0, 1] }}
            role="menu"
            aria-label="Network interface controls"
            className="no-drag fixed top-[42px] right-[122px] z-40 w-[284px] overflow-hidden rounded-[11px] border border-[var(--border-popover)] bg-[var(--bg-popover)] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
          >
            <div className="px-2 pt-1 pb-1.5 text-[11px] font-medium text-[var(--fg-faint)]">
              Interface
            </div>

            {adapters.length === 0 ? (
              <div className="px-2.5 py-2 text-[12px] text-[var(--fg-muted)]">
                No network interfaces found
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {adapters.map((a) => {
                  const isCurrent =
                    activeAdapter?.pcap_name === a.pcap_name && attached;
                  return (
                    <button
                      key={a.pcap_name}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMenuOpen(false);
                        onPickAdapter(a.pcap_name);
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-left transition-colors disabled:opacity-40",
                        isCurrent
                          ? "bg-white/[0.08] text-white"
                          : "text-[#d4d4d8] hover:bg-white/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium">
                          {a.description || a.pcap_name}
                        </div>
                        <div className="tnum text-[11px] text-[var(--fg-muted)]">
                          {a.ip}/{a.prefix}
                        </div>
                      </div>
                      {isCurrent && (
                        <Check
                          size={13}
                          className="shrink-0 text-[var(--accent-live-soft)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="my-1.5 h-[1px] bg-white/[0.07]" />

            <button
              type="button"
              disabled={busy || !attached}
              onClick={() => {
                setMenuOpen(false);
                onRescan();
              }}
              className="flex h-[30px] w-full cursor-pointer items-center justify-between rounded-[7px] px-2 text-[12px] text-[#d4d4d8] transition-colors hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="flex items-center gap-2">
                <RefreshCw
                  size={13}
                  className={cn(busy && "animate-spin")}
                />
                <span>Rescan Subnet</span>
              </span>
              <span className="text-[10.5px] text-[var(--fg-muted)]">
                Ctrl ⇧ R
              </span>
            </button>

            <button
              type="button"
              disabled={busy || !activeAdapter}
              onClick={() => {
                setMenuOpen(false);
                onToggleAttach();
              }}
              className={cn(
                "flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-[7px] px-2 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                attached
                  ? "text-[var(--accent-danger-soft)] hover:bg-[var(--tint-danger)]"
                  : "text-[var(--accent-live-soft)] hover:bg-[var(--tint-live)]",
              )}
            >
              <Power size={13} />
              <span>{attached ? "Detach Engine" : "Attach Engine"}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function WindowControls() {
  const btn =
    "no-drag grid h-full w-[38px] cursor-pointer place-items-center text-[var(--fg-muted)] transition-colors duration-100 hover:bg-white/[0.06] hover:text-[var(--fg-primary)]";

  return (
    <div className="flex h-full items-center">
      <button
        type="button"
        className={btn}
        onClick={() => void safeWin()?.minimize()}
        aria-label="Minimize window"
      >
        <Minus size={13} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => void safeWin()?.toggleMaximize()}
        aria-label="Maximize window"
      >
        <Square size={10.5} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={cn(btn, "hover:bg-[#ff6363] hover:text-[#0b0b0d]")}
        onClick={() => void safeWin()?.close()}
        aria-label="Close window"
      >
        <X size={13.5} strokeWidth={2} />
      </button>
    </div>
  );
}
