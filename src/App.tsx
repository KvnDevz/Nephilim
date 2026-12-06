import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  computeFilterCounts,
  filterHosts,
  groupHosts,
  isHostCut,
  isHostLagged,
  isHostProtected,
  resolveSelection,
  type FilterKey,
} from "./lib/devices";
import {
  nextOverlay,
  resolveKeyAction,
  type AppView,
  type OverlayId,
} from "./lib/shortcuts";

export function App() {
  const engine = useEngine();
  const [view, setView] = useState<AppView>("devices");
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [deviceQuery, setDeviceQuery] = useState("");
  const [deviceFilter, setDeviceFilter] = useState<FilterKey>("all");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyRefreshNonce, setHistoryRefreshNonce] = useState(0);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [openOverlay, setOpenOverlay] = useState<OverlayId>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const attached = engine.status?.running ?? false;
  const actionsOpen = openOverlay === "actions";
  const closeOverlay = useCallback(() => setOpenOverlay(null), []);
  const toggleOverlay = useCallback((id: Exclude<OverlayId, null>) => {
    setOpenOverlay((cur) => nextOverlay(cur, id));
  }, []);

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
    () => computeFilterCounts(engine.devices, attached),
    [engine.devices, attached],
  );

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const handleCopy = useCallback(
    (label: string, text: string) => {
      void navigator.clipboard?.writeText(text);
      flash(`Copied ${label}`);
    },
    [flash],
  );

  const handleToggleAttach = useCallback(() => {
    if (attached) {
      void engine.detach();
    } else {
      const target =
        engine.status?.adapter?.pcap_name ?? engine.adapters[0]?.pcap_name;
      if (target) void engine.attach(target);
    }
  }, [attached, engine]);

  const handlePingGateway = useCallback(async () => {
    try {
      await api.pingGateway();
      flash("Gateway responded");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Gateway probe failed");
    }
  }, [flash]);

  const controlledCount = engine.status?.target_count ?? 0;
  const controllableSelected =
    attached && selectedHost !== null && !isHostProtected(selectedHost);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const inputEl = target instanceof HTMLInputElement ? target : null;
      const selectionText = window.getSelection()?.toString() ?? "";

      const action = resolveKeyAction(
        {
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          targetTag: target?.tagName ?? "BODY",
          targetType: inputEl?.type,
          isSearchInput: inputEl?.dataset.searchInput === "true",
          isDeviceRow: target?.dataset.deviceRow === "true",
          hasTextSelection: selectionText.length > 0,
        },
        {
          view,
          attached,
          hasControllableSelection: controllableSelected,
          anyPopoverOpen: openOverlay !== null,
          searchHasQuery:
            view === "devices"
              ? deviceQuery.length > 0
              : view === "history"
                ? historyQuery.length > 0
                : false,
        },
      );

      if (!action) return;
      e.preventDefault();

      switch (action.type) {
        case "toggle_actions":
          toggleOverlay("actions");
          break;
        case "switch_view":
          setView(action.view);
          closeOverlay();
          break;
        case "toggle_rail":
          setRailCollapsed((c) => !c);
          break;
        case "rescan":
          void engine.rescan();
          flash("Rescanning subnet...");
          break;
        case "refresh_history":
          setHistoryRefreshNonce((n) => n + 1);
          break;
        case "focus_search":
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          break;
        case "move_selection": {
          if (grouped.ordered.length === 0) break;
          const idx = grouped.ordered.findIndex(
            (h) => h.mac === effectiveSelectedMac,
          );
          const nextIdx =
            idx < 0
              ? 0
              : Math.max(
                  0,
                  Math.min(grouped.ordered.length - 1, idx + action.delta),
                );
          setSelectedMac(grouped.ordered[nextIdx].mac);
          break;
        }
        case "toggle_cut":
          if (selectedHost && !isHostProtected(selectedHost)) {
            const nextSpeed = isHostCut(selectedHost) ? 100 : 0;
            void engine.setSpeed(selectedHost.mac, nextSpeed);
          }
          break;
        case "toggle_lag":
          if (selectedHost && !isHostProtected(selectedHost)) {
            const nextLag = isHostLagged(selectedHost) ? 0 : 150;
            void engine.setLag(selectedHost.mac, nextLag, nextLag);
          }
          break;
        case "reset_device":
          if (selectedHost && !isHostProtected(selectedHost)) {
            void engine.resetDevice(selectedHost.mac);
            flash("Rules reset");
          }
          break;
        case "ping_gateway":
          void handlePingGateway();
          break;
        case "copy_ip":
          if (selectedHost) handleCopy("IP", selectedHost.ip);
          break;
        case "escape":
          if (action.step === "close_popover") {
            closeOverlay();
          } else if (action.step === "clear_search") {
            if (view === "devices") setDeviceQuery("");
            else if (view === "history") setHistoryQuery("");
          } else if (action.step === "blur") {
            (document.activeElement as HTMLElement | null)?.blur();
          }
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    view,
    attached,
    controllableSelected,
    openOverlay,
    closeOverlay,
    toggleOverlay,
    deviceQuery,
    historyQuery,
    grouped.ordered,
    effectiveSelectedMac,
    selectedHost,
    engine,
    flash,
    handleCopy,
    handlePingGateway,
  ]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      <TitleBar
        status={engine.status}
        adapters={engine.adapters}
        attached={attached}
        busy={engine.busy}
        menuOpen={openOverlay === "adapter"}
        onToggleMenu={() => toggleOverlay("adapter")}
        onCloseMenu={closeOverlay}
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
          onView={(v) => {
            setView(v);
            closeOverlay();
          }}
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
                filterOpen={openOverlay === "device-filter"}
                onToggleFilter={() => toggleOverlay("device-filter")}
                onCloseFilter={closeOverlay}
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
                          onClick: () =>
                            void engine.setSpeed(selectedHost.mac, 100),
                        }
                      : {
                          label: "Cut",
                          keys: ["↵"],
                          tone: "danger",
                          onClick: () =>
                            void engine.setSpeed(selectedHost.mac, 0),
                        }
                    : null
                }
                onOpenActions={() => toggleOverlay("actions")}
              />
            </>
          )}

          {view === "traffic" && (
            <TrafficView
              status={engine.status}
              devices={engine.devices}
              attached={attached}
              onResetDevice={(mac) => void engine.resetDevice(mac)}
              onResetAll={() => {
                void engine.resetAll();
                flash("Restored all devices");
              }}
              onOpenActions={() => toggleOverlay("actions")}
            />
          )}

          {view === "history" && (
            <HistoryView
              query={historyQuery}
              onQuery={setHistoryQuery}
              refreshNonce={historyRefreshNonce}
              filterOpen={openOverlay === "history-filter"}
              onToggleFilter={() => toggleOverlay("history-filter")}
              onCloseFilter={closeOverlay}
              searchInputRef={searchInputRef}
              onOpenActions={() => toggleOverlay("actions")}
            />
          )}

          {view === "settings" && (
            <SettingsView
              status={engine.status}
              attached={attached}
              onLockNew={(v) => void engine.setLockNew(v)}
              onDefend={(v) => void engine.setDefend(v)}
              onPing={() => flash("Gateway responded")}
              onCopy={handleCopy}
              onOpenActions={() => toggleOverlay("actions")}
              busy={engine.busy}
            />
          )}
        </main>
      </div>

      <ActionMenu
        open={actionsOpen}
        onClose={closeOverlay}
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
        onView={(v) => {
          setView(v);
          closeOverlay();
        }}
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
