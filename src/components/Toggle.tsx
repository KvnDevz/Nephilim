import { cn } from "../lib/format";

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
  tone = "blue",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  tone?: "blue" | "green" | "yellow" | "red";
}) {
  const trackColor = {
    blue: "var(--accent-blue)",
    green: "var(--accent-green)",
    yellow: "var(--accent-yellow)",
    red: "var(--accent-red)",
  }[tone];

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "no-drag relative h-[18px] w-[34px] shrink-0 rounded-full transition-colors duration-150 outline-none",
        disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer",
      )}
      style={{
        backgroundColor: checked ? trackColor : "var(--bg-recessed)",
      }}
    >
      <span
        className="absolute top-[2px] block h-[14px] w-[14px] rounded-full transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)]"
        style={{
          transform: checked ? "translateX(18px)" : "translateX(2px)",
          backgroundColor: checked ? "#0d1017" : "var(--fg-secondary)",
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
        }}
      />
    </button>
  );
}
