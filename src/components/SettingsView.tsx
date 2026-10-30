import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Lock,
  Activity,
  FolderOpen,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { api, type EngineStatus } from "../lib/ipc";
import { Toggle } from "./Toggle";

export function SettingsView({
  status,
  onLockNew,
  onDefend,
  onPing,
  busy,
}: {
  status: EngineStatus | null;
  onLockNew: (v: boolean) => void;
  onDefend: (v: boolean) => void;
  onPing: () => void;
  busy: boolean;
}) {
  const [dataDir, setDataDir] = useState("");
  const [pingResult, setPingResult] = useState<null | "ok" | "fail">(null);

  useEffect(() => {
    api
      .dataDirectory()
      .then(setDataDir)
      .catch(() => setDataDir(""));
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#0f1219] p-5">
      <div className="mx-auto max-w-[660px] space-y-5">
        {/* Protection Group */}
        <SectionGroup
          title="LAN Protection & Guardrails"
          subtitle="Real-time ARP table protection and automatic quarantine for newly discovered hosts."
        >
          <SettingRow
            icon={ShieldCheck}
            title="ARP Defender"
            detail="Pins the router's burned-in MAC address in your local neighbour table so other ARP spoofers on the LAN cannot intercept this workstation."
          >
            <Toggle
              checked={status?.defend ?? false}
              onChange={onDefend}
              label="ARP Defender"
              tone="green"
            />
          </SettingRow>

          <SettingRow
            icon={Lock}
            title="Auto-lock new devices"
            detail="Immediately applies a 0% bandwidth cut to any unfamiliar MAC address that joins the subnet while armed."
          >
            <Toggle
              checked={status?.lock_new ?? false}
              onChange={onLockNew}
              label="Auto-lock new devices"
              tone="yellow"
            />
          </SettingRow>
        </SectionGroup>

        {/* Diagnostics Group */}
        <SectionGroup
          title="Gateway & Engine Diagnostics"
          subtitle="Verify packet injection and inspect active NPF/WinPcap adapter bindings."
        >
          <SettingRow
            icon={Activity}
            title="Gateway reachability probe"
            detail="Dispatches an ARP/ICMP probe to the default gateway through the active packet capture handle."
          >
            <button
              type="button"
              disabled={busy || !status?.running}
              onClick={async () => {
                try {
                  await api.pingGateway();
                  onPing();
                  setPingResult("ok");
                } catch {
                  setPingResult("fail");
                }
              }}
              className="h-[28px] rounded-[4px] bg-[#161a24] px-3 text-[12px] font-medium text-[#abb2bf] transition-colors hover:bg-[#1c212e] hover:text-[#d7dae0] disabled:opacity-40"
            >
              Run probe
            </button>
          </SettingRow>

          {pingResult && (
            <div
              className="mx-4 mb-3 flex items-center gap-2 rounded-[4px] bg-[#12151e] px-3 py-2 text-[12px]"
              style={{
                boxShadow:
                  pingResult === "ok"
                    ? "inset 2px 0 0 var(--accent-green)"
                    : "inset 2px 0 0 var(--accent-red)",
                color:
                  pingResult === "ok" ? "var(--accent-green)" : "var(--accent-red)",
              }}
            >
              {pingResult === "ok" ? (
                <CheckCircle2 size={14} className="shrink-0" />
              ) : (
                <AlertTriangle size={14} className="shrink-0" />
              )}
              <span>
                {pingResult === "ok"
                  ? "Gateway responded. Packet injection binding is healthy."
                  : "Gateway did not answer. Verify your active network interface."}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-6 gap-y-2 px-4 py-3 text-[12px]">
            <KV label="Engine state" value={status?.running ? "Capturing" : "Standby"} />
            <KV label="Gateway IPv4" value={status?.gateway_ip || "—"} />
            <KV label="Gateway MAC" value={status?.gateway_mac || "—"} />
            <KV label="Workstation IPv4" value={status?.self_ip || "—"} />
            <KV label="Workstation MAC" value={status?.self_mac || "—"} />
            <KV label="IEEE OUI database" value={`${(status?.oui_entries ?? 0).toLocaleString()} prefixes`} />
          </div>
        </SectionGroup>

        {/* Local Persistence Group */}
        <SectionGroup
          title="Local Storage"
          subtitle="Directory where Nephilim stores resolved DHCP/mDNS hostnames and the audit log."
        >
          <div className="p-4">
            <div className="flex items-center gap-2.5 rounded-[4px] bg-[#12151e] px-3 py-2">
              <FolderOpen size={14} className="shrink-0 text-[#61afef]" />
              <span className="num truncate text-[12px] text-[#abb2bf]">
                {dataDir || "—"}
              </span>
            </div>
            <p className="mt-2 text-[11.5px] text-[#7f848e]">
              Contains <span className="num text-[#abb2bf]">hostnames.json</span> (persistent hostname cache) and{" "}
              <span className="num text-[#abb2bf]">history.jsonl</span> (append-only event log).
            </p>
          </div>
        </SectionGroup>
      </div>
    </div>
  );
}

function SectionGroup({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-[13px] font-semibold text-[#d7dae0]">{title}</h2>
        <p className="text-[11.5px] text-[#7f848e]">{subtitle}</p>
      </div>
      <div className="overflow-hidden rounded-[6px] bg-[#0d1017]">{children}</div>
    </section>
  );
}

function SettingRow({
  icon: Icon,
  title,
  detail,
  children,
}: {
  icon: typeof ShieldCheck;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex items-start justify-between gap-4 px-4 py-3.5"
      style={{ borderBottom: "1px solid var(--bg-canvas)" }}
    >
      <div className="flex items-start gap-3">
        <Icon size={15} className="mt-0.5 shrink-0 text-[#61afef]" />
        <div>
          <div className="text-[12.5px] font-medium text-[#d7dae0]">{title}</div>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#7f848e]">
            {detail}
          </p>
        </div>
      </div>
      <div className="shrink-0 pt-0.5">{children}</div>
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
