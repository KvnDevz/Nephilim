import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 12345678 -> "12.3 Mb/s" */
export function formatBits(bps: number): { value: string; unit: string } {
  if (!Number.isFinite(bps) || bps <= 0) return { value: "0", unit: "bps" };
  const units = ["bps", "Kb/s", "Mb/s", "Gb/s"];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return { value: v >= 100 ? v.toFixed(0) : v.toFixed(1), unit: units[i] };
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function shortMac(mac: string): string {
  const clean = mac.replace(/[:-]/g, "").toUpperCase();
  if (clean.length !== 12) return mac;
  return `${clean.slice(0, 2)}:${clean.slice(2, 4)}:${clean.slice(4, 6)}:${clean.slice(
    8,
    10,
  )}:${clean.slice(10, 12)}`;
}

/** "Google Espressif Inc." -> "GE" for avatar fallbacks. */
export function initials(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function timeAgo(tsMs: number): string {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return "—";
  const secs = Math.round((Date.now() - tsMs) / 1000);
  // Clock skew can put a fresh timestamp slightly in the future.
  if (secs <= 4) return "now";
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
