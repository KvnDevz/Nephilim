import { cn } from "../lib/format";

export type ActionBarPrimary = {
  label: string;
  keys: string[];
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger" | "live";
};

export function ActionBar({
  statusDot = "live",
  statusText,
  showRestoreAll = false,
  onRestoreAll,
  primaryAction,
  onOpenActions,
}: {
  statusDot?: "live" | "warn" | "muted";
  statusText: string;
  showRestoreAll?: boolean;
  onRestoreAll?: () => void;
  primaryAction?: ActionBarPrimary | null;
  onOpenActions: () => void;
}) {
  const dotColor =
    statusDot === "live"
      ? "var(--accent-live)"
      : statusDot === "warn"
        ? "var(--accent-warn)"
        : "var(--fg-faint)";

  return (
    <div className="flex h-[36px] shrink-0 items-center justify-between border-t border-[var(--border-seam)] bg-[var(--bg-bar)] px-3.5 text-[12px] text-[var(--fg-muted)]">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex items-center gap-2 truncate">
          <span
            className="h-[6px] w-[6px] shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <span className="tnum truncate">{statusText}</span>
        </span>

        {showRestoreAll && onRestoreAll && (
          <>
            <span className="text-[var(--fg-faint)]" aria-hidden>
              ·
            </span>
            <button
              type="button"
              onClick={onRestoreAll}
              className="cursor-pointer rounded-[5px] px-1.5 py-0.5 font-medium text-[var(--accent-live-soft)] transition-colors hover:bg-[var(--tint-live)]"
            >
              Restore all
            </button>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {primaryAction && (
          <>
            <button
              type="button"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
              className={cn(
                "flex h-[24px] cursor-pointer items-center gap-1.5 rounded-[6px] px-2 font-medium transition-colors hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40",
                primaryAction.tone === "danger"
                  ? "text-[var(--accent-danger-soft)]"
                  : primaryAction.tone === "live"
                    ? "text-[var(--accent-live-soft)]"
                    : "text-[var(--fg-primary)]",
              )}
            >
              <span>{primaryAction.label}</span>
              <span className="flex items-center gap-1">
                {primaryAction.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </span>
            </button>
            <span className="h-[13px] w-[1px] bg-white/[0.09]" aria-hidden />
          </>
        )}

        <button
          type="button"
          data-actions-trigger="true"
          onClick={onOpenActions}
          className="flex h-[24px] cursor-pointer items-center gap-1.5 rounded-[6px] px-2 font-medium text-[var(--fg-primary)] transition-colors hover:bg-white/[0.06]"
        >
          <span>Actions</span>
          <span className="flex items-center gap-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      </div>
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-[5px] border border-white/[0.08] bg-white/[0.08] px-1.5 font-sans text-[10.5px] font-medium text-[#d4d4d8]">
      {children}
    </kbd>
  );
}
