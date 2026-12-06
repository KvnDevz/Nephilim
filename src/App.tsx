import { useMemo, useRef, useState } from "react";
import { useEngine } from "./hooks/useEngine";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { DeviceList, DeviceSearchBar } from "./components/DeviceList";
import { DeviceDetail } from "./components/DeviceDetail";
import { ActionBar } from "./components/ActionBar";
import { ActionMenu } from "./components/ActionMenu";
import { TrafficView } from "./components/TrafficView";
import { HistoryView } from "./components/HistoryView";
import { SettingsView } from "./components/SettingsView";
import { Toasts } from "./components/Toasts";
import { api } from "./lib/ipc";
import {
  filterHosts,
  groupHosts,
  isHostCut,
  isHostLagged,
  isHostProtected,
  resolveSelection,
  type FilterKey,
} from "./lib/devices";
import type { AppView } from "./lib/shortcuts";

export function App() {
  const engine = useEngine();
  const [view, setView] = useState<AppView>("devices");
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [deviceQuery, setDeviceQuery] = useState("");
  const [deviceFilter, setDeviceFilter] = useState<FilterKey>("all");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const attached = engine.status?.running ?? false;

  const visibleDevices = useMemo(
    () => filterHosts(engine.devices, deviceQuery, deviceFilter),
    [engine.devices, deviceQuery, deviceFilter],
  );
  const grouped = useMemo(() => groupHosts(visibleDevices), [visibleDevices]);
  const effectiveSelectedMac = resolveSelection(
    grouped.ordered,
    selectedMac,
    attached,
  );
  const selectedHost =
    grouped.ordered.find((d) => d.mac === effectiveSelectedMac) ?? null;

  const counts: Record<FilterKey, number> = useMemo(
    () => ({
      all: engine.devices.length,
      online: engine.devices.filter((d) => d.online).length,
      shaped: engine.devices.filter((d) => d.cut || d.speed < 100).length,
      cut: engine.devices.filter((d) => d.cut || d.speed === 0).length,
      lag: engine.devices.filter((d) => d.lag_in > 0 || d.lag_out > 0).length,
    }),
    [engine.devices],
  );

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 2200);
  };

  const handleCopy = (label: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    flash(`Copied ${label}`);
  };

  const handleToggleAttach = () => {
    if (attached) {
      void engine.detach();
    } else {
      const target =
        engine.status?.adapter?.pcap_name ?? engine.adapters[0]?.pcap_name;
      if (target) void engine.attach(target);
    }
  };

  const handlePingGateway = async () => {
    try {
      await api.pingGateway();
      flash("Gateway responded");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Gateway probe failed");
    }
  };

  const controlledCount = engine.status?.target_count ?? 0;
  const controllableSelected =
    attached && selectedHost !== null && !isHostProtected(selectedHost);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      <TitleBar
        status={engine.status}
        adapters={engine.adapters}
        attached={attached}
        busy={engine.busy}
        onPickAdapter={(pcap) => void engine.attach(pcap)}
        onToggleAttach={handleToggleAttach}
        onRescan={() => {
          void engine.rescan();
          flash("Rescanning subnet...");
        }}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          view={view}
          onView={setView}
          status={engine.status}
          attached={attached}
          collapsed={railCollapsed}
          onToggleCollapse={() => setRailCollapsed((c) => !c)}
          onLockNew={(v) => void engine.setLockNew(v)}
          onDefend={(v) => void engine.setDefend(v)}
        />

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          {view === "devices" && (
            <>
              <DeviceSearchBar
                query={deviceQuery}
                onQuery={setDeviceQuery}
                filter={deviceFilter}
                onFilter={setDeviceFilter}
                counts={counts}
                searchInputRef={searchInputRef}
              />

              <div className="flex min-h-0 flex-1 gap-0 overflow-hidden">
                <DeviceList
                  devices={engine.devices}
                  grouped={grouped}
                  selectedMac={effectiveSelectedMac}
                  onSelect={(mac) => setSelectedMac(mac)}
                  attached={attached}
                  loading={engine.loading}
                  busy={engine.busy}
                  hasAdapter={engine.adapters.length > 0}
                  onAttach={handleToggleAttach}
                  onClearFilter={() => {
                    setDeviceQuery("");
                    setDeviceFilter("all");
                  }}
                />

                <DeviceDetail
                  host={selectedHost}
                  attached={attached}
                  busy={engine.busy}
                  onSpeed={(s) => {
                    if (selectedHost) void engine.setSpeed(selectedHost.mac, s);
                  }}
                  onLag={(li, lo) => {
                    if (selectedHost) void engine.setLag(selectedHost.mac, li, lo);
                  }}
                  onCopy={handleCopy}
                />
              </div>

              <ActionBar
                statusDot={attached ? "live" : "warn"}
                statusText={
                  !attached
                    ? "Standby"
                    : controlledCount > 0
                      ? `${controlledCount} active`
                      : `${counts.online} online`
                }
                showRestoreAll={attached && controlledCount > 0}
                onRestoreAll={() => {
                  void engine.resetAll();
                  flash("Restored all devices");
                }}
                primaryAction={
                  controllableSelected && selectedHost
                    ? isHostCut(selectedHost)
                      ? {
                          label: "Restore",
                          keys: ["↵"],
                          tone: "live",
                          onClick: () => void engine.setSpeed(selectedHost.mac, 100),
                        }
                      : {
                          label: "Cut",
                          keys: ["↵"],
                          tone: "danger",
                          onClick: () => void engine.setSpeed(selectedHost.mac, 0),
                        }
                    : null
                }
                onOpenActions={() => setActionsOpen((o) => !o)}
              />
            </>
          )}

          {view === "traffic" && (
            <TrafficView
              status={engine.status}
              devices={engine.devices}
              onResetDevice={(mac) => void engine.resetDevice(mac)}
            />
          )}

          {view === "history" && <HistoryView />}

          {view === "settings" && (
            <SettingsView
              status={engine.status}
              onLockNew={(v) => void engine.setLockNew(v)}
              onDefend={(v) => void engine.setDefend(v)}
              onPing={() => flash("Gateway responded")}
              busy={engine.busy}
            />
          )}
        </main>
      </div>

      <ActionMenu
        open={actionsOpen}
        onClose={() => setActionsOpen(false)}
        view={view}
        attached={attached}
        status={engine.status}
        selectedHost={selectedHost}
        onCut={() => {
          if (selectedHost) void engine.setSpeed(selectedHost.mac, 0);
        }}
        onRestore={() => {
          if (selectedHost) void engine.setSpeed(selectedHost.mac, 100);
        }}
        onSpeed={(s) => {
          if (selectedHost) void engine.setSpeed(selectedHost.mac, s);
        }}
        onToggleLag={() => {
          if (!selectedHost) return;
          const next = isHostLagged(selectedHost) ? 0 : 150;
          void engine.setLag(selectedHost.mac, next, next);
        }}
        onResetDevice={() => {
          if (selectedHost) {
            void engine.resetDevice(selectedHost.mac);
            flash("Rules reset");
          }
        }}
        onCopyIp={() => {
          if (selectedHost) handleCopy("IP", selectedHost.ip);
        }}
        onCopyMac={() => {
          if (selectedHost) handleCopy("MAC", selectedHost.mac);
        }}
        onRescan={() => {
          void engine.rescan();
          flash("Rescanning subnet...");
        }}
        onResetAll={() => {
          void engine.resetAll();
          flash("Restored all devices");
        }}
        onPingGateway={() => void handlePingGateway()}
        onDefend={(v) => void engine.setDefend(v)}
        onLockNew={(v) => void engine.setLockNew(v)}
        onView={setView}
      />

      <Toasts
        error={engine.error}
        notice={notice}
        onDismissError={engine.clearError}
        onDismissNotice={() => setNotice(null)}
      />
    </div>
  );
}

export default App;
