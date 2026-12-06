import { useEffect, useState } from "react";
import { Copy, Check, CheckCircle2, AlertTriangle } from "lucide-react";
import { api, type EngineStatus } from "../lib/ipc";
import { Toggle } from "./Toggle";
import { ActionBar } from "./ActionBar";

export function SettingsView({
  status,
  attached = true,
  onLockNew,
  onDefend,
  onPing,
  onCopy,
  onOpenActions,
  busy,
}: {
  status: EngineStatus | null;
  attached?: boolean;
  onLockNew: (v: boolean) => void;
  onDefend: (v: boolean) => void;
  onPing: () => void;
  onCopy?: (label: string, text: string) => void;
  onOpenActions?: () => void;
  busy: boolean;
}) {
  const [dataDir, setDataDir] = useState("");
  const [pingResult, setPingResult] = useState<null | "ok" | "fail">(null);
  const [copiedDir, setCopiedDir] = useState(false);

  useEffect(() => {
    api
      .dataDirectory()
      .then(setDataDir)
      .catch(() => setDataDir(""));
  }, []);

  const runProbe = async () => {
    try {
      await api.pingGateway();
      onPing();
      setPingResult("ok");
    } catch {
      setPingResult("fail");
    }
  };

  const copyDir = () => {
    if (!dataDir) return;
    if (onCopy) {
      onCopy("path", dataDir);
    } else {
      void navigator.clipboard?.writeText(dataDir);
    }
    setCopiedDir(true);
    window.setTimeout(() => setCopiedDir(false), 1200);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex max-w-[560px] flex-col gap-5">
          {/* Protection */}
          <PrefGroup title="Protection">
            <PrefRow
              label="ARP Defender"
              hint="Pin gateway MAC to block spoofing"
            >
              <Toggle
                checked={status?.defend ?? false}
                onChange={onDefend}
                label="ARP Defender"
                tone="live"
              />
            </PrefRow>

            <PrefRow
              label="Lock New"
              hint="Auto-cut unfamiliar devices"
            >
              <Toggle
                checked={status?.lock_new ?? false}
                onChange={onLockNew}
                label="Lock New"
                tone="warn"
              />
            </PrefRow>
          </PrefGroup>

          {/* Diagnostics */}
          <PrefGroup title="Diagnostics">
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="text-[13px] font-medium text-[var(--fg-primary)]">
                  Gateway Probe
                </span>
                {pingResult === "ok" && (
                  <span className="inline-flex items-center gap-1 rounded-[5px] bg-[var(--tint-live)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-live-soft)]">
                    <CheckCircle2 size={11} />
                    Healthy
                  </span>
                )}
                {pingResult === "fail" && (
                  <span className="inline-flex items-center gap-1 rounded-[5px] bg-[var(--tint-danger)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-danger-soft)]">
                    <AlertTriangle size={11} />
                    No reply
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={busy || !attached}
                onClick={() => void runProbe()}
                className="h-[26px] cursor-pointer rounded-[6px] border border-[var(--border-control)] bg-white/[0.05] px-2.5 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Ping
              </button>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-2 px-4 py-3 text-[12px]">
              <KV
                label="Engine"
                value={status?.running ? "Capturing" : "Standby"}
              />
              <KV label="Gateway IP" value={status?.gateway_ip || "—"} />
              <KV label="Gateway MAC" value={status?.gateway_mac || "—"} />
              <KV label="This PC IP" value={status?.self_ip || "—"} />
              <KV label="This PC MAC" value={status?.self_mac || "—"} />
              <KV
                label="OUI DB"
                value={`${(status?.oui_entries ?? 0).toLocaleString()}`}
              />
            </div>
          </PrefGroup>

          {/* Storage */}
          <PrefGroup title="Storage">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[12px] text-[var(--fg-muted)]">
                  Data Folder
                </div>
                <div
                  className="mono selectable mt-0.5 truncate text-[12px] text-[var(--fg-primary)]"
                  title={dataDir}
                >
                  {dataDir || "—"}
                </div>
              </div>
              {dataDir && (
                <button
                  type="button"
                  onClick={copyDir}
                  className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-[6px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.07] hover:text-[var(--fg-primary)]"
                  aria-label="Copy data folder path"
                  title="Copy path"
                >
                  {copiedDir ? (
                    <Check size={13} className="text-[var(--accent-live-soft)]" />
                  ) : (
                    <Copy size={13} />
                  )}
                </button>
              )}
            </div>
            <div className="px-4 py-2 text-[11.5px] text-[var(--fg-faint)]">
              <span className="mono text-[var(--fg-muted)]">hostnames.json</span>{" "}
              ·{" "}
              <span className="mono text-[var(--fg-muted)]">history.jsonl</span>
            </div>
          </PrefGroup>
        </div>
      </div>

      <ActionBar
        statusDot="muted"
        statusText="Nephilim v1.0"
        primaryAction={
          attached
            ? {
                label: "Ping Gateway",
                keys: ["↵"],
                disabled: busy,
                onClick: () => void runProbe(),
              }
            : null
        }
        onOpenActions={onOpenActions ?? (() => {})}
      />
    </div>
  );
}

function PrefGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="px-1 text-[12px] font-medium text-[var(--fg-muted)]">
        {title}
      </h2>
      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[10px] border border-[var(--border-control)] bg-[var(--bg-detail)]">
        {children}
      </div>
    </section>
  );
}

function PrefRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[var(--fg-primary)]">
          {label}
        </div>
        <div className="mt-0.5 text-[11.5px] text-[var(--fg-muted)]">{hint}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[var(--fg-muted)]">{label}</span>
      <span className="tnum selectable truncate text-[var(--fg-primary)]">
        {value}
      </span>
    </div>
  );
}
