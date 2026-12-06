import test from "node:test";
import assert from "node:assert/strict";
import {
  nextOverlay,
  resolveKeyAction,
  type KeyEventLike,
  type ShortcutContext,
} from "../src/lib/shortcuts.ts";

function ev(overrides: Partial<KeyEventLike> = {}): KeyEventLike {
  return {
    key: "",
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    targetTag: "BODY",
    targetType: undefined,
    isSearchInput: false,
    hasTextSelection: false,
    ...overrides,
  };
}

function ctx(overrides: Partial<ShortcutContext> = {}): ShortcutContext {
  return {
    view: "devices",
    attached: true,
    hasControllableSelection: true,
    anyPopoverOpen: false,
    searchHasQuery: false,
    ...overrides,
  };
}

test("global shortcuts Ctrl+K, Ctrl+1..4, Ctrl+B, Ctrl+Shift+R resolve across views", () => {
  assert.deepEqual(resolveKeyAction(ev({ key: "k", ctrlKey: true }), ctx()), {
    type: "toggle_actions",
  });
  assert.deepEqual(resolveKeyAction(ev({ key: "1", ctrlKey: true }), ctx({ view: "settings" })), {
    type: "switch_view",
    view: "devices",
  });
  assert.deepEqual(resolveKeyAction(ev({ key: "2", ctrlKey: true }), ctx()), {
    type: "switch_view",
    view: "traffic",
  });
  assert.deepEqual(resolveKeyAction(ev({ key: "3", ctrlKey: true }), ctx()), {
    type: "switch_view",
    view: "history",
  });
  assert.deepEqual(resolveKeyAction(ev({ key: "4", ctrlKey: true }), ctx()), {
    type: "switch_view",
    view: "settings",
  });
  assert.deepEqual(resolveKeyAction(ev({ key: "b", ctrlKey: true }), ctx()), {
    type: "toggle_rail",
  });
  assert.deepEqual(
    resolveKeyAction(ev({ key: "R", ctrlKey: true, shiftKey: true }), ctx()),
    { type: "rescan" },
  );
  assert.equal(
    resolveKeyAction(ev({ key: "R", ctrlKey: true, shiftKey: true }), ctx({ attached: false })),
    null,
  );
  assert.deepEqual(
    resolveKeyAction(ev({ key: "r", ctrlKey: true }), ctx({ view: "history" })),
    { type: "refresh_history" },
  );
});

test("ArrowUp and ArrowDown move selection on Devices even inside search input, but not in Lag number inputs or open popovers", () => {
  assert.deepEqual(
    resolveKeyAction(
      ev({ key: "ArrowDown", targetTag: "INPUT", isSearchInput: true }),
      ctx(),
    ),
    { type: "move_selection", delta: 1 },
  );
  assert.deepEqual(
    resolveKeyAction(
      ev({ key: "ArrowUp", targetTag: "INPUT", isSearchInput: true }),
      ctx(),
    ),
    { type: "move_selection", delta: -1 },
  );
  assert.equal(
    resolveKeyAction(
      ev({ key: "ArrowDown", targetTag: "INPUT", targetType: "number" }),
      ctx(),
    ),
    null,
  );
  assert.equal(
    resolveKeyAction(
      ev({ key: "ArrowDown" }),
      ctx({ anyPopoverOpen: true }),
    ),
    null,
  );
  assert.equal(
    resolveKeyAction(
      ev({ key: "ArrowDown" }),
      ctx({ attached: false }),
    ),
    null,
  );
});

test("Enter toggles Cut on Devices only when attached, controllable, no popover open, and not in number input", () => {
  assert.deepEqual(resolveKeyAction(ev({ key: "Enter" }), ctx()), {
    type: "toggle_cut",
  });
  assert.deepEqual(
    resolveKeyAction(ev({ key: "Enter", targetTag: "INPUT", isSearchInput: true }), ctx()),
    { type: "toggle_cut" },
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter", targetTag: "INPUT", targetType: "number" }), ctx()),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter" }), ctx({ attached: false })),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter" }), ctx({ hasControllableSelection: false })),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter" }), ctx({ anyPopoverOpen: true })),
    null,
  );
  assert.deepEqual(
    resolveKeyAction(ev({ key: "Enter" }), ctx({ view: "settings" })),
    { type: "ping_gateway" },
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter" }), ctx({ view: "settings", attached: false })),
    null,
  );
});

test("Ctrl+L, Ctrl+Backspace, and / respect input focus and detached state", () => {
  assert.deepEqual(resolveKeyAction(ev({ key: "l", ctrlKey: true }), ctx()), {
    type: "toggle_lag",
  });
  assert.equal(
    resolveKeyAction(ev({ key: "l", ctrlKey: true }), ctx({ attached: false })),
    null,
  );
  assert.deepEqual(resolveKeyAction(ev({ key: "Backspace", ctrlKey: true }), ctx()), {
    type: "reset_device",
  });
  assert.equal(
    resolveKeyAction(ev({ key: "Backspace", ctrlKey: true, targetTag: "INPUT" }), ctx()),
    null,
  );
  assert.deepEqual(resolveKeyAction(ev({ key: "/" }), ctx()), {
    type: "focus_search",
  });
  assert.equal(
    resolveKeyAction(ev({ key: "/", targetTag: "INPUT" }), ctx()),
    null,
  );
  assert.deepEqual(resolveKeyAction(ev({ key: "f", ctrlKey: true }), ctx({ view: "history" })), {
    type: "focus_search",
  });
});

test("Ctrl+C triggers copy_ip only when no text is selected and not inside an input", () => {
  assert.deepEqual(resolveKeyAction(ev({ key: "c", ctrlKey: true }), ctx()), {
    type: "copy_ip",
  });
  assert.equal(
    resolveKeyAction(ev({ key: "c", ctrlKey: true, hasTextSelection: true }), ctx()),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "c", ctrlKey: true, targetTag: "INPUT" }), ctx()),
    null,
  );
});

test("Escape obeys priority cascade: close_popover -> clear_search -> blur", () => {
  assert.deepEqual(
    resolveKeyAction(
      ev({ key: "Escape" }),
      ctx({ anyPopoverOpen: true, searchHasQuery: true }),
    ),
    { type: "escape", step: "close_popover" },
  );
  assert.deepEqual(
    resolveKeyAction(
      ev({ key: "Escape" }),
      ctx({ anyPopoverOpen: false, searchHasQuery: true }),
    ),
    { type: "escape", step: "clear_search" },
  );
  assert.deepEqual(
    resolveKeyAction(
      ev({ key: "Escape", targetTag: "INPUT" }),
      ctx({ anyPopoverOpen: false, searchHasQuery: false }),
    ),
    { type: "escape", step: "blur" },
  );
  assert.equal(
    resolveKeyAction(
      ev({ key: "Escape", targetTag: "BODY" }),
      ctx({ anyPopoverOpen: false, searchHasQuery: false }),
    ),
    null,
  );
});

test("Enter does not hijack focused buttons or switches, but still works on device rows", () => {
  assert.equal(
    resolveKeyAction(ev({ key: "Enter", targetTag: "BUTTON" }), ctx()),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter", targetTag: "A" }), ctx()),
    null,
  );
  assert.equal(
    resolveKeyAction(ev({ key: "Enter", targetTag: "BUTTON" }), ctx({ view: "settings" })),
    null,
  );
  assert.deepEqual(
    resolveKeyAction(ev({ key: "Enter", targetTag: "BUTTON", isDeviceRow: true }), ctx()),
    { type: "toggle_cut" },
  );
});

test("nextOverlay closes active overlay on same target and replaces sibling overlays cleanly", () => {
  assert.equal(nextOverlay(null, "actions"), "actions");
  assert.equal(nextOverlay("actions", "actions"), null);
  assert.equal(nextOverlay("adapter", "actions"), "actions");
  assert.equal(nextOverlay("device-filter", "adapter"), "adapter");
});
