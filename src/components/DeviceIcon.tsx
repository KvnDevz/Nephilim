import {
  Router,
  Smartphone,
  Laptop,
  Cpu,
  HardDrive,
  Monitor,
} from "lucide-react";
import type { Host } from "../lib/ipc";

const ICONS = {
  router: Router,
  phone: Smartphone,
  computer: Laptop,
  iot: Cpu,
  device: HardDrive,
  self: Monitor,
} as const;

export type DeviceIconTone =
  | "default"
  | "bright"
  | "warn"
  | "danger"
  | "muted"
  | "normal"
  | "blue"
  | "cyan";

export function DeviceIcon({
  kind,
  tone = "default",
  size = 16,
}: {
  kind: Host["kind"] | "self";
  tone?: DeviceIconTone;
  size?: number;
}) {
  const Icon = ICONS[kind] ?? HardDrive;
  const color =
    tone === "bright"
      ? "var(--fg-primary)"
      : tone === "warn"
        ? "var(--accent-warn-soft)"
        : tone === "danger"
          ? "var(--accent-danger-soft)"
          : tone === "muted"
            ? "var(--fg-faint)"
            : "var(--fg-secondary)";

  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      style={{ color }}
      className="shrink-0 transition-colors duration-150"
      aria-hidden
    />
  );
}
