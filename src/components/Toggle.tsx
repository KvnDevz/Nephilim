import { cn } from "../lib/format";

export type ToggleTone = "live" | "warn" | "danger" | "green" | "yellow";

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
  tone = "live",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  tone?: ToggleTone;
}) {
  const trackColor =
    tone === "warn" || tone === "yellow"
      ? "var(--accent-warn)"
      : tone === "danger"
        ? "var(--accent-danger)"
        : "var(--accent-live)";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "no-drag relative h-[15px] w-[26px] shrink-0 rounded-full transition-colors duration-150 outline-none",
        disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer",
      )}
      style={{
        backgroundColor: checked ? trackColor : "rgba(255, 255, 255, 0.12)",
      }}
    >
      <span
        className="absolute top-[2px] left-0 block h-[11px] w-[11px] rounded-full bg-white transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)]"
        style={{
          transform: checked ? "translateX(13px)" : "translateX(2px)",
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.45)",
        }}
      />
    </button>
  );
}
