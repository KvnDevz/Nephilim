import { Router, Smartphone, Laptop, Cpu, HardDrive, Monitor } from "lucide-react";
import type { Host } from "../lib/ipc";

const ICONS = {
  router: Router,
  phone: Smartphone,
  computer: Laptop,
  iot: Cpu,
  device: HardDrive,
  self: Monitor,
} as const;

export function DeviceIcon({
  kind,
  tone = "normal",
  size = 15,
}: {
  kind: Host["kind"] | "self";
  tone?: "normal" | "blue" | "cyan" | "warn" | "danger" | "muted";
  size?: number;
}) {
  const Icon = ICONS[kind] ?? HardDrive;
  const colorMap = {
    normal: "var(--fg-primary)",
    blue: "var(--accent-blue)",
    cyan: "var(--accent-cyan)",
    warn: "var(--accent-yellow)",
    danger: "var(--accent-red)",
    muted: "var(--fg-muted)",
  } as const;

  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      style={{ color: colorMap[tone] }}
      className="shrink-0 transition-colors duration-150"
      aria-hidden
    />
  );
}
