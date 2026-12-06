import { useState } from "react";
import {
  Monitor,
  Activity,
  Clock,
  Settings2,
  ShieldCheck,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "../lib/format";
import type { EngineStatus } from "../lib/ipc";
import type { AppView } from "../lib/shortcuts";
import { Toggle } from "./Toggle";

export type View = AppView;

export function Sidebar({
  view,
  onView,
  status,
  attached,
  collapsed: controlledCollapsed,
  onToggleCollapse,
  onLockNew,
  onDefend,
}: {
  view: AppView;
  onView: (v: AppView) => void;
  status: EngineStatus | null;
  attached: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onLockNew: (v: boolean) => void;
  onDefend: (v: boolean) => void;
}) {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = controlledCollapsed ?? internalCollapsed;
  const handleToggleCollapse =
    onToggleCollapse ?? (() => setInternalCollapsed((c) => !c));

  const defendOn = status?.defend ?? false;
  const lockNewOn = status?.lock_new ?? false;

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col border-r border-[var(--border-seam)] bg-[var(--bg-rail)] transition-[width] duration-150 ease-[cubic-bezier(0.2,0,0,1)]",
        collapsed ? "w-[52px]" : "w-[172px]",
      )}
    >
      <div className="flex flex-1 flex-col px-2 pt-2.5">
        <nav className="flex flex-col gap-0.5" aria-label="Workspace navigation">
          <NavItem
            icon={Monitor}
            label="Devices"
            active={view === "devices"}
            collapsed={collapsed}
            onClick={() => onView("devices")}
            badge={
              attached && status?.host_count ? String(status.host_count) : undefined
            }
          />
          <NavItem
            icon={Activity}
            label="Traffic"
            active={view === "traffic"}
            collapsed={collapsed}
            onClick={() => onView("traffic")}
            badge={
              attached && status?.target_count
                ? String(status.target_count)
                : undefined
            }
          />
          <NavItem
            icon={Clock}
            label="History"
            active={view === "history"}
            collapsed={collapsed}
            onClick={() => onView("history")}
          />
          <NavItem
            icon={Settings2}
            label="Settings"
            active={view === "settings"}
            collapsed={collapsed}
            onClick={() => onView("settings")}
          />
        </nav>

        <div className="mx-1.5 my-2.5 h-[1px] bg-white/[0.06]" />

        {/* Permanent 1-click protection controls (no uppercase heading bloat) */}
        <div className="flex flex-col gap-0.5">
          <ProtectionSwitch
            icon={ShieldCheck}
            label="Defender"
            checked={defendOn}
            onChange={onDefend}
            collapsed={collapsed}
            tone="live"
          />
          <ProtectionSwitch
            icon={Lock}
            label="Lock New"
            checked={lockNewOn}
            onChange={onLockNew}
            collapsed={collapsed}
            tone="warn"
          />
        </div>
      </div>

      {/* Minimal Footer */}
      <div className="flex h-[36px] shrink-0 items-center justify-between border-t border-[var(--border-seam)] px-2.5 text-[11.5px] text-[var(--fg-muted)]">
        {!collapsed && (
          <span className="flex items-center gap-1.5">
            <span
              className="h-[6px] w-[6px] rounded-full"
              style={{
                backgroundColor: attached
                  ? "var(--accent-live)"
                  : "var(--fg-faint)",
              }}
            />
            <span>{attached ? "Online" : "Off"}</span>
          </span>
        )}
        <button
          type="button"
          onClick={handleToggleCollapse}
          className={cn(
            "grid h-[26px] w-[26px] cursor-pointer place-items-center rounded-[6px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--fg-primary)]",
            collapsed && "mx-auto",
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand rail (Ctrl+B)" : "Collapse rail (Ctrl+B)"}
        >
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </div>
    </aside>
  );
}

function NavItem({
  icon: Icon,
  label,
  active,
  collapsed,
  onClick,
  badge,
}: {
  icon: typeof Monitor;
  label: string;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
  badge?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={cn(
        "flex h-[32px] w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 text-left text-[12.5px] transition-colors duration-100",
        collapsed && "justify-center px-0",
        active
          ? "bg-[var(--bg-active)] font-medium text-[#f5f5f7] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          : "text-[var(--fg-muted)] hover:bg-white/[0.04] hover:text-[#d4d4d8]",
      )}
    >
      <Icon
        size={14}
        strokeWidth={1.8}
        className={cn(
          "shrink-0",
          active ? "text-[#f5f5f7]" : "text-current",
        )}
      />
      {!collapsed && (
        <>
          <span className="truncate">{label}</span>
          {badge && (
            <span className="tnum ml-auto text-[11px] text-[var(--fg-faint)]">
              {badge}
            </span>
          )}
        </>
      )}
    </button>
  );
}

function ProtectionSwitch({
  icon: Icon,
  label,
  checked,
  onChange,
  collapsed,
  tone,
}: {
  icon: typeof ShieldCheck;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  collapsed: boolean;
  tone: "live" | "warn";
}) {
  const activeColor =
    tone === "live" ? "var(--accent-live-soft)" : "var(--accent-warn-soft)";

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => onChange(!checked)}
        title={`${label}: ${checked ? "ON" : "OFF"}`}
        aria-label={`${label}: ${checked ? "ON" : "OFF"}`}
        className="grid h-[32px] w-full cursor-pointer place-items-center rounded-[7px] transition-colors hover:bg-white/[0.05]"
        style={{ color: checked ? activeColor : "var(--fg-muted)" }}
      >
        <Icon size={14} strokeWidth={1.8} />
      </button>
    );
  }

  return (
    <div className="flex h-[30px] items-center justify-between gap-2 px-2.5">
      <span className="truncate text-[12px] text-[var(--fg-secondary)]">
        {label}
      </span>
      <Toggle checked={checked} onChange={onChange} label={label} tone={tone} />
    </div>
  );
}
