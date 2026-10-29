import { useState } from "react";
import {
  Network,
  Gauge,
  History,
  Settings2,
  ShieldCheck,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "../lib/format";
import type { EngineStatus } from "../lib/ipc";
import { Toggle } from "./Toggle";

export type View = "devices" | "traffic" | "history" | "settings";

export function Sidebar({
  view,
  onView,
  status,
  attached,
  onLockNew,
  onDefend,
}: {
  view: View;
  onView: (v: View) => void;
  status: EngineStatus | null;
  attached: boolean;
  onLockNew: (v: boolean) => void;
  onDefend: (v: boolean) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const active = status?.adapter ?? null;

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col bg-[#0d1017] transition-[width] duration-150 ease-[cubic-bezier(0.2,0,0,1)]",
        collapsed ? "w-[50px]" : "w-[220px]",
      )}
      style={{ borderRight: "1px solid var(--border-structural)" }}
    >
      {/* Navigation */}
      <nav className="flex flex-col gap-0.5 p-2" aria-label="Workspace navigation">
        <NavItem
          icon={Network}
          label="Devices"
          active={view === "devices"}
          collapsed={collapsed}
          onClick={() => onView("devices")}
          badge={status?.host_count ? String(status.host_count) : undefined}
        />
        <NavItem
          icon={Gauge}
          label="Traffic"
          active={view === "traffic"}
          collapsed={collapsed}
          onClick={() => onView("traffic")}
          badge={status?.target_count ? String(status.target_count) : undefined}
        />
        <NavItem
          icon={History}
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

      {/* Flush Protection Controls (no nested card) */}
      <div
        className="flex flex-col gap-1.5 px-3 py-3"
        style={{ borderTop: "1px solid var(--border-structural)" }}
      >
        {!collapsed && (
          <span className="px-0.5 text-[11px] font-semibold text-[#7f848e]">
            Protection
          </span>
        )}

        <ProtectionRow
          icon={ShieldCheck}
          label="ARP Defender"
          checked={status?.defend ?? false}
          onChange={onDefend}
          collapsed={collapsed}
          tone="green"
        />
        <ProtectionRow
          icon={Lock}
          label="Lock new hosts"
          checked={status?.lock_new ?? false}
          onChange={onLockNew}
          collapsed={collapsed}
          tone="yellow"
        />
      </div>

      {/* Flush Active Adapter Summary (no nested card) */}
      {!collapsed && (
        <div
          className="flex flex-col gap-1.5 px-3.5 py-3"
          style={{ borderTop: "1px solid var(--border-structural)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#7f848e]">Interface</span>
            <span
              className="rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: attached ? "var(--tint-green)" : "var(--bg-recessed)",
                color: attached ? "var(--accent-green)" : "var(--fg-muted)",
              }}
            >
              {attached ? "Online" : "Detached"}
            </span>
          </div>

          {active ? (
            <>
              <p
                className="truncate text-[12px] font-medium text-[#d7dae0]"
                title={active.description}
              >
                {active.description || "Ethernet / Wi-Fi"}
              </p>
              <div className="mt-1 space-y-1 text-[11.5px]">
                <KV label="Host IP" value={active.ip} />
                <KV label="Gateway" value={status?.gateway_ip || active.gateway || "—"} />
                <KV label="Subnet" value={`${active.subnet}/${active.prefix}`} />
                <KV label="OUI DB" value={`${(status?.oui_entries ?? 0).toLocaleString()}`} />
              </div>
            </>
          ) : (
            <p className="text-[12px] text-[#5c6370]">No active interface</p>
          )}
        </div>
      )}

      {/* Footer Collapse Toggle */}
      <div
        className="mt-auto flex items-center justify-between px-2.5 py-2"
        style={{ borderTop: "1px solid var(--border-structural)" }}
      >
        {!collapsed && (
          <span className="num text-[11px] text-[#5c6370]">
            {status?.self_mac || "—"}
          </span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className={cn(
            "grid h-[28px] w-[28px] place-items-center rounded-[4px] text-[#7f848e] transition-colors hover:bg-[#161a24] hover:text-[#d7dae0]",
            collapsed && "mx-auto",
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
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
  icon: typeof Network;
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
        "relative flex h-[32px] w-full items-center gap-2.5 rounded-[4px] px-2.5 text-left text-[12.5px] font-medium transition-colors duration-100",
        collapsed && "justify-center px-0",
        active
          ? "bg-[#222938] text-[#d7dae0]"
          : "text-[#7f848e] hover:bg-[#161a24] hover:text-[#abb2bf]",
      )}
      style={active ? { boxShadow: "inset 2px 0 0 var(--accent-blue)" } : undefined}
    >
      <Icon
        size={15}
        strokeWidth={1.8}
        style={{ color: active ? "var(--accent-blue)" : "currentColor" }}
        className="shrink-0"
      />
      {!collapsed && (
        <>
          <span className="truncate">{label}</span>
          {badge && (
            <span className="num ml-auto rounded-[3px] bg-[#12151e] px-1.5 py-0.5 text-[11px] text-[#7f848e]">
              {badge}
            </span>
          )}
        </>
      )}
    </button>
  );
}

function ProtectionRow({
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
  tone: "green" | "yellow";
}) {
  const activeColor = tone === "green" ? "var(--accent-green)" : "var(--accent-yellow)";

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => onChange(!checked)}
        title={label}
        aria-label={label}
        className="grid h-[30px] w-full place-items-center rounded-[4px] transition-colors hover:bg-[#161a24]"
        style={{ color: checked ? activeColor : "var(--fg-muted)" }}
      >
        <Icon size={15} />
      </button>
    );
  }

  return (
    <div className="flex h-[28px] items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <Icon
          size={14}
          style={{ color: checked ? activeColor : "var(--fg-secondary)" }}
          className="shrink-0"
        />
        <span className="truncate text-[12px] text-[#abb2bf]">{label}</span>
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} tone={tone} />
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[#7f848e]">{label}</span>
      <span className="num truncate text-[#abb2bf]">{value}</span>
    </div>
  );
}
