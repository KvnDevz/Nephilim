import { useState } from "react";
import { useEngine } from "./hooks/useEngine";
import { TitleBar } from "./components/TitleBar";
import { Sidebar, type View } from "./components/Sidebar";
import { DeviceTable } from "./components/DeviceTable";
import { Inspector } from "./components/Inspector";
import { TrafficView } from "./components/TrafficView";
import { HistoryView } from "./components/HistoryView";
import { SettingsView } from "./components/SettingsView";
import { Toasts } from "./components/Toasts";
import { api } from "./lib/ipc";

export function App() {
  const engine = useEngine();
  const [view, setView] = useState<View>("devices");
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const attached = engine.status?.running ?? false;
  const selectedHost =
    engine.devices.find((d) => d.mac === selectedMac) ?? null;

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 2400);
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
      flash("Gateway responded to probe");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Gateway probe failed");
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0f1219] text-[#abb2bf]">
      <TitleBar
        status={engine.status}
        adapters={engine.adapters}
        attached={attached}
        busy={engine.busy}
        onPickAdapter={(pcap) => void engine.attach(pcap)}
        onToggleAttach={handleToggleAttach}
        onRescan={() => {
          void engine.rescan();
          flash("Scanning subnet & resolving DHCP names...");
        }}
        onResetAll={() => {
          void engine.resetAll();
          flash("Restored all devices to full speed");
        }}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          view={view}
          onView={setView}
          status={engine.status}
          attached={attached}
          onLockNew={(v) => void engine.setLockNew(v)}
          onDefend={(v) => void engine.setDefend(v)}
        />

        <main className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[#0f1219]">
          {view === "devices" && (
            <>
              <DeviceTable
                devices={engine.devices}
                selected={selectedMac}
                onSelect={(mac) =>
                  setSelectedMac((cur) => (cur === mac ? null : mac))
                }
                onSpeed={(mac, speed) => void engine.setSpeed(mac, speed)}
                onCut={(mac) => void engine.setSpeed(mac, 0)}
                onRestore={(mac) => void engine.setSpeed(mac, 100)}
                onLag={(mac, li, lo) => void engine.setLag(mac, li, lo)}
                onResetDevice={(mac) => {
                  void engine.resetDevice(mac);
                  flash("Device rules cleared");
                }}
                onPingGateway={() => void handlePingGateway()}
                attached={attached}
                loading={engine.loading}
                busy={engine.busy}
              />

              <Inspector
                host={selectedHost}
                onClose={() => setSelectedMac(null)}
                onSpeed={(s) => {
                  if (selectedHost) void engine.setSpeed(selectedHost.mac, s);
                }}
                onCut={() => {
                  if (selectedHost) void engine.setSpeed(selectedHost.mac, 0);
                }}
                onRestore={() => {
                  if (selectedHost) void engine.setSpeed(selectedHost.mac, 100);
                }}
                onLag={(li, lo) => {
                  if (selectedHost) void engine.setLag(selectedHost.mac, li, lo);
                }}
                onReset={() => {
                  if (selectedHost) {
                    void engine.resetDevice(selectedHost.mac);
                    flash("Device rules cleared");
                  }
                }}
                busy={engine.busy}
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
              onPing={() => flash("Gateway responded to probe")}
              busy={engine.busy}
            />
          )}
        </main>
      </div>

      {/* VSCode One Dark Pro Status Footer */}
      <footer
        className="flex h-[24px] shrink-0 items-center justify-between bg-[#0d1017] px-3 text-[11.5px] text-[#7f848e]"
        style={{ borderTop: "1px solid var(--border-structural)" }}
      >
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span
              className="h-[6px] w-[6px] rounded-full"
              style={{
                backgroundColor: attached
                  ? "var(--accent-green)"
                  : "var(--accent-yellow)",
              }}
            />
            <span className="text-[#abb2bf]">
              {attached ? "NPF Packet Engine Active" : "Engine Standby"}
            </span>
          </span>

          {engine.status?.adapter && (
            <span className="num hidden sm:inline">
              {engine.status.adapter.ip}/{engine.status.adapter.prefix} · GW{" "}
              {engine.status.gateway_ip || engine.status.adapter.gateway}
            </span>
          )}
        </div>

        <div className="num flex items-center gap-4">
          <span
            style={{
              color: engine.status?.defend
                ? "var(--accent-green)"
                : "var(--fg-muted)",
            }}
          >
            Defender: {engine.status?.defend ? "ON" : "OFF"}
          </span>
          <span
            style={{
              color: engine.status?.lock_new
                ? "var(--accent-yellow)"
                : "var(--fg-muted)",
            }}
          >
            Lock New: {engine.status?.lock_new ? "ARMED" : "OFF"}
          </span>
          <span>Nephilim v1.0</span>
        </div>
      </footer>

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
