export type AppView = "devices" | "traffic" | "history" | "settings";

export type OverlayId =
  | "actions"
  | "adapter"
  | "device-filter"
  | "history-filter"
  | null;

export function nextOverlay(
  current: OverlayId,
  target: Exclude<OverlayId, null>,
): OverlayId {
  return current === target ? null : target;
}

export type KeyEventLike = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  targetTag: string;
  targetType?: string;
  isSearchInput?: boolean;
  isDeviceRow?: boolean;
  hasTextSelection?: boolean;
};

export type ShortcutContext = {
  view: AppView;
  attached: boolean;
  hasControllableSelection: boolean;
  anyPopoverOpen: boolean;
  searchHasQuery: boolean;
};

export type KeyAction =
  | { type: "toggle_actions" }
  | { type: "switch_view"; view: AppView }
  | { type: "toggle_rail" }
  | { type: "rescan" }
  | { type: "refresh_history" }
  | { type: "focus_search" }
  | { type: "move_selection"; delta: -1 | 1 }
  | { type: "toggle_cut" }
  | { type: "toggle_lag" }
  | { type: "reset_device" }
  | { type: "ping_gateway" }
  | { type: "copy_ip" }
  | { type: "escape"; step: "close_popover" | "clear_search" | "blur" }
  | null;

const VIEW_BY_DIGIT: Record<string, AppView> = {
  "1": "devices",
  "2": "traffic",
  "3": "history",
  "4": "settings",
};

function isEditableTarget(ev: KeyEventLike): boolean {
  const tag = ev.targetTag.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    return ev.targetType !== "range" && ev.targetType !== "checkbox" && ev.targetType !== "button";
  }
  return false;
}

export function resolveKeyAction(
  ev: KeyEventLike,
  ctx: ShortcutContext,
): KeyAction {
  const mod = ev.ctrlKey || ev.metaKey;
  const keyLower = ev.key.toLowerCase();
  const inInput = isEditableTarget(ev);
  const inNumberInput = ev.targetTag.toUpperCase() === "INPUT" && ev.targetType === "number";

  if (ev.key === "Escape") {
    if (ctx.anyPopoverOpen) return { type: "escape", step: "close_popover" };
    if (ctx.searchHasQuery && (ctx.view === "devices" || ctx.view === "history")) {
      return { type: "escape", step: "clear_search" };
    }
    if (inInput) return { type: "escape", step: "blur" };
    return null;
  }

  if (mod && !ev.altKey) {
    if (keyLower === "k" && !ev.shiftKey) {
      return { type: "toggle_actions" };
    }

    if (!ev.shiftKey && ev.key in VIEW_BY_DIGIT) {
      return { type: "switch_view", view: VIEW_BY_DIGIT[ev.key] };
    }

    if (keyLower === "b" && !ev.shiftKey) {
      return { type: "toggle_rail" };
    }

    if (keyLower === "r" && ev.shiftKey) {
      return ctx.attached ? { type: "rescan" } : null;
    }

    if (keyLower === "r" && !ev.shiftKey && ctx.view === "history") {
      return { type: "refresh_history" };
    }

    if (keyLower === "f" && !ev.shiftKey && (ctx.view === "devices" || ctx.view === "history")) {
      return { type: "focus_search" };
    }

    if (keyLower === "l" && !ev.shiftKey && ctx.view === "devices" && !ctx.anyPopoverOpen) {
      if (!ctx.attached || !ctx.hasControllableSelection || inInput) return null;
      return { type: "toggle_lag" };
    }

    if (ev.key === "Backspace" && !ev.shiftKey && ctx.view === "devices" && !ctx.anyPopoverOpen) {
      if (!ctx.attached || !ctx.hasControllableSelection || inInput) return null;
      return { type: "reset_device" };
    }

    if (keyLower === "c" && !ev.shiftKey && ctx.view === "devices" && !ctx.anyPopoverOpen) {
      if (inInput || ev.hasTextSelection || !ctx.attached) return null;
      return { type: "copy_ip" };
    }

    return null;
  }

  if (ev.altKey || ctx.anyPopoverOpen) return null;

  if (ev.key === "/" && !inInput && (ctx.view === "devices" || ctx.view === "history")) {
    return { type: "focus_search" };
  }

  if (
    (ev.key === "ArrowDown" || ev.key === "ArrowUp") &&
    ctx.view === "devices" &&
    ctx.attached
  ) {
    if (inInput && !ev.isSearchInput) return null;
    if (inNumberInput) return null;
    return { type: "move_selection", delta: ev.key === "ArrowDown" ? 1 : -1 };
  }

  if (ev.key === "Enter") {
    if (inNumberInput) return null;
    const upperTag = ev.targetTag.toUpperCase();
    const isNativeControl =
      (upperTag === "BUTTON" || upperTag === "A") && !ev.isDeviceRow;
    if (isNativeControl) return null;

    if (ctx.view === "devices") {
      if (inInput && !ev.isSearchInput) return null;
      if (!ctx.attached || !ctx.hasControllableSelection) return null;
      return { type: "toggle_cut" };
    }
    if (ctx.view === "settings") {
      if (inInput || !ctx.attached) return null;
      return { type: "ping_gateway" };
    }
  }

  return null;
}
