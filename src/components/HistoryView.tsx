import { useEffect, useState } from "react";
import { RefreshCw, History as HistoryIcon } from "lucide-react";
import { api, type HistoryEntry } from "../lib/ipc";
import { cn } from "../lib/format";
import { Pill } from "./DeviceRow";

const KIND_BADGE: Record<
  string,
  { tone: "blue" | "cyan" | "green" | "yellow" | "red" | "purple" | "neutral"; label: string }
> = {
  speed: { tone: "yellow", label: "Speed" },
  cut: { tone: "red", label: "Cut" },
  lag: { tone: "purple", label: "Lag" },
  restore: { tone: "green", label: "Restore" },
  lock_new: { tone: "red", label: "Lock New" },
  defend: { tone: "blue", label: "Defender" },
  attach: { tone: "cyan", label: "Attach" },
};

export function HistoryView() {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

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
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#0f1219]">
      {/* Subheader */}
      <div
        className="flex h-[40px] shrink-0 items-center justify-between px-4"
        style={{ borderBottom: "1px solid var(--border-structural)" }}
      >
        <div className="flex items-center gap-2.5">
          <h2 className="text-[13px] font-semibold text-[#d7dae0]">
            Session & Audit History
          </h2>
          <span className="num rounded-[3px] bg-[#12151e] px-2 py-0.5 text-[11px] text-[#7f848e]">
            {entries.length} events
          </span>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          className="flex h-[26px] items-center gap-1.5 rounded-[4px] bg-[#161a24] px-2.5 text-[11.5px] font-medium text-[#abb2bf] transition-colors hover:bg-[#1c212e] hover:text-[#d7dae0]"
        >
          <RefreshCw size={12} className={cn(loading && "animate-spin")} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Column Headers */}
      <div
        className="grid h-[28px] shrink-0 grid-cols-[150px_96px_130px_145px_1fr] items-center gap-3 bg-[#0d1017] px-4 text-[11px] font-semibold text-[#7f848e]"
        style={{ borderBottom: "1px solid var(--border-structural)" }}
      >
        <span>Timestamp</span>
        <span>Action</span>
        <span>IPv4 Address</span>
        <span>MAC Address</span>
        <span>Detail</span>
      </div>

      {/* Event Rows */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-20 text-center">
            <HistoryIcon size={20} className="text-[#5c6370]" />
            <p className="text-[13px] font-medium text-[#d7dae0]">No events recorded</p>
            <p className="max-w-[280px] text-[12px] text-[#7f848e]">
              Bandwidth changes, cuts, lag switches, and protection events are logged here automatically.
            </p>
          </div>
        ) : (
          entries.map((e, i) => {
            const badge = KIND_BADGE[e.kind] ?? {
              tone: "neutral" as const,
              label: e.kind,
            };
            return (
              <div
                key={`${e.ts}-${i}`}
                className="grid h-[36px] grid-cols-[150px_96px_130px_145px_1fr] items-center gap-3 px-4 text-[12px] transition-colors hover:bg-[#1c212e]"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <span className="num text-[#7f848e]">
                  {e.ts.replace("T", " ").replace("Z", "")}
                </span>
                <div>
                  <Pill tone={badge.tone}>{badge.label}</Pill>
                </div>
                <span className="num text-[#abb2bf]">{e.ip || "—"}</span>
                <span className="num text-[11.5px] text-[#5c6370]">{e.mac || "—"}</span>
                <span className="truncate text-[#abb2bf]">{e.detail}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
