import { expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../../test/render";
import {
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "../contextMenuFallback";
import {
  commitContextMenuPanel,
  dismissHeldContextMenu,
  onNextContextMenuPanel,
} from "./contextMenuPanel";

const items = [
  { id: "rename", label: "Rename" },
  { id: "customize", label: "Customize…", keepsMenuOpen: true },
  { id: "copy", label: "Copy", children: [{ id: "path", label: "Path" }] },
  { id: "archive", label: "Archive" },
];
const at = { x: 120, y: 320 };

function setup() {
  const timers = fakeTimers();
  const origin = document.createElement("button");
  origin.textContent = "Selected thread";
  document.body.append(origin);
  origin.focus();
  const panel = vi.fn<(itemId: string | null) => void>();
  onNextContextMenuPanel(panel);
  return {
    origin,
    panel,
    [Symbol.dispose]() {
      dismissContextMenu();
      dismissHeldContextMenu();
      origin.remove();
      timers[Symbol.dispose]();
    },
  };
}

const liveItem = (id: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-context-menu="true"]:not([data-context-menu-held]) [data-context-menu-item="${id}"]`,
  )!;
const box = (id: string) => liveItem(id).getBoundingClientRect();
const mouse = (type: string, id: string, x = 0, y = 0) =>
  liveItem(id).dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: false }));
const hover = (id: string) => mouse("mouseenter", id);
const press = (key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
};

// The panel as its caller draws it: right of the menu, tall, pushed up by the viewport.
function drawPanel() {
  const menu = liveItem("customize").closest("[data-context-menu]")!.getBoundingClientRect();
  const panel = document.createElement("div");
  panel.dataset.contextMenuPanel = "";
  panel.style.cssText = `position:fixed;left:${menu.right + 4}px;top:20px;width:300px;height:600px;`;
  document.body.append(panel);
  return { [Symbol.dispose]: () => panel.remove() };
}

// Shows the panel, then moves the pointer off the item's top edge towards the panel's top.
function leaveTowardsPanel(fixture: ReturnType<typeof setup>) {
  hover("customize");
  vi.advanceTimersByTime(150);
  expect(fixture.panel).toHaveBeenLastCalledWith("customize");
  const item = box("customize");
  mouse("mouseleave", "customize", item.right - 20, item.top - 1);
  // Up and to the right, over Rename.
  mouse("mouseenter", "rename", item.right - 16, item.top - 6);
}

it("shows a holding item's panel while the pointer rests on it and keeps the menu choosing", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  vi.advanceTimersToNextFrame();
  expect(liveItem("customize").getAttribute("aria-haspopup")).toBe("dialog");

  hover("customize");
  vi.advanceTimersByTime(149);
  expect(fixture.panel).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(fixture.panel).toHaveBeenLastCalledWith("customize");
  expect(liveItem("customize").getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(liveItem("customize"));
  expect(isContextMenuOpen()).toBe(true);

  hover("archive");
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(liveItem("customize").getAttribute("aria-expanded")).toBe("false");
  liveItem("archive").click();
  await expect(result).resolves.toBe("archive");
  expect(fixture.panel).toHaveBeenCalledTimes(2);
});

it("does not flash the panel for a pointer passing over the item", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  hover("customize");
  vi.advanceTimersByTime(100);
  hover("archive");
  vi.advanceTimersByTime(1_000);
  expect(fixture.panel).not.toHaveBeenCalled();
  press("Escape");
  await expect(result).resolves.toBeNull();
  expect(fixture.panel).not.toHaveBeenCalled();
});

it("chooses the item and holds the menu, panel and all, once the pointer reaches the panel", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  // Before the panel shows there is nothing to reach.
  expect(commitContextMenuPanel()).toBe(false);
  expect(isContextMenuOpen()).toBe(true);

  hover("customize");
  vi.advanceTimersByTime(150);
  expect(commitContextMenuPanel()).toBe(true);
  await expect(result).resolves.toBe("customize");
  // The caller now opens the same panel as the chosen item's; the menu does not close it.
  expect(fixture.panel).toHaveBeenCalledTimes(1);
  const held = document.querySelector<HTMLElement>("[data-context-menu-held]");
  expect(held?.querySelector('[data-context-menu-item="customize"]')).not.toBeNull();
  expect(document.activeElement).toBe(fixture.origin);
  expect(commitContextMenuPanel()).toBe(false);
  expect(fixture.panel).toHaveBeenCalledTimes(1);
});

it("closes the panel when the item is chosen by click or key, for the caller to open afresh", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  hover("customize");
  vi.advanceTimersByTime(150);
  expect(document.activeElement).toBe(liveItem("customize"));
  press("Enter");
  await expect(result).resolves.toBe("customize");
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(document.querySelector("[data-context-menu-held]")).not.toBeNull();
});

it("gives a pointer that leaves the item before its panel shows no panel later", () => {
  using fixture = setup();
  void showContextMenuFallback(items, at);
  hover("customize");
  vi.advanceTimersByTime(100);
  const item = box("customize");
  mouse("mouseleave", "customize", item.right + 2, item.top + 10);
  vi.advanceTimersByTime(1_000);
  expect(fixture.panel).not.toHaveBeenCalled();
  expect(isContextMenuOpen()).toBe(true);
});

it("closes the panel for a submenu, for keys moving on, and with the menu", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  hover("customize");
  vi.advanceTimersByTime(150);
  hover("copy");
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(document.querySelectorAll('[data-context-menu="true"]')).toHaveLength(2);

  hover("customize");
  expect(document.querySelectorAll('[data-context-menu="true"]')).toHaveLength(1);
  vi.advanceTimersByTime(150);
  expect(fixture.panel).toHaveBeenLastCalledWith("customize");
  press("ArrowDown");
  expect(fixture.panel).toHaveBeenLastCalledWith(null);

  hover("customize");
  vi.advanceTimersByTime(150);
  press("Escape");
  await expect(result).resolves.toBeNull();
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(fixture.panel).toHaveBeenCalledTimes(6);
});

it("keeps the panel when the pointer comes back onto its item from outside the menu", () => {
  using fixture = setup();
  void showContextMenuFallback(items, at);
  hover("customize");
  vi.advanceTimersByTime(150);
  const item = box("customize");
  const point = { clientX: item.left + item.width / 2, clientY: item.top + item.height / 2 };
  liveItem("customize")
    .closest("[data-context-menu]")!
    .dispatchEvent(new MouseEvent("mouseenter", point));
  liveItem("customize").dispatchEvent(new MouseEvent("mouseenter", point));
  vi.advanceTimersByTime(1_000);
  expect(fixture.panel).toHaveBeenCalledTimes(1);
});

it("keeps the panel for a pointer crossing items on its way there, until it rests", () => {
  using fixture = setup();
  void showContextMenuFallback(items, at);
  using _panel = drawPanel();
  leaveTowardsPanel(fixture);
  expect(fixture.panel).toHaveBeenLastCalledWith("customize");
  // Still moving towards it.
  const item = box("customize");
  vi.advanceTimersByTime(250);
  liveItem("rename")
    .closest("[data-context-menu]")!
    .dispatchEvent(
      new MouseEvent("mousemove", { clientX: item.right - 12, clientY: item.top - 10 }),
    );
  vi.advanceTimersByTime(250);
  expect(fixture.panel).toHaveBeenLastCalledWith("customize");
  // At rest over Rename, Rename takes over.
  vi.advanceTimersByTime(50);
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(fixture.panel).toHaveBeenCalledTimes(2);
});

it("chooses the item when the crossing pointer reaches the panel", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  using _panel = drawPanel();
  leaveTowardsPanel(fixture);
  expect(commitContextMenuPanel()).toBe(true);
  await expect(result).resolves.toBe("customize");
  vi.advanceTimersByTime(1_000);
  expect(fixture.panel).toHaveBeenCalledTimes(1);
});

it("closes the panel at once for a pointer that turns away from it", () => {
  using fixture = setup();
  void showContextMenuFallback(items, at);
  using _panel = drawPanel();
  leaveTowardsPanel(fixture);
  const rename = box("rename");
  liveItem("rename")
    .closest("[data-context-menu]")!
    .dispatchEvent(
      new MouseEvent("mousemove", { clientX: rename.left + 4, clientY: rename.top + 4 }),
    );
  expect(fixture.panel).toHaveBeenLastCalledWith(null);

  // Down, away from the panel's side, does not wait either.
  hover("customize");
  vi.advanceTimersByTime(150);
  const item = box("customize");
  mouse("mouseleave", "customize", item.left + 4, item.bottom + 1);
  mouse("mouseenter", "copy", item.left + 4, item.bottom + 20);
  expect(fixture.panel).toHaveBeenLastCalledWith(null);
  expect(document.querySelectorAll('[data-context-menu="true"]')).toHaveLength(2);
});

it("opens the panel at once from the keyboard, as a choice", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items, at);
  liveItem("customize").focus();
  expect(press("ArrowRight").defaultPrevented).toBe(true);
  await expect(result).resolves.toBe("customize");
  // Nothing was showing, so the caller opens the panel itself.
  expect(fixture.panel).not.toHaveBeenCalled();
});

it("leaves a menu without a panel listener as it was, and gives the listener to one menu only", async () => {
  using fixture = setup();
  const first = showContextMenuFallback(items, at);
  press("Escape");
  await expect(first).resolves.toBeNull();

  const second = showContextMenuFallback(items, at);
  expect(liveItem("customize").hasAttribute("aria-haspopup")).toBe(false);
  hover("customize");
  vi.advanceTimersByTime(1_000);
  expect(fixture.panel).not.toHaveBeenCalled();
  liveItem("customize").focus();
  expect(press("ArrowRight").defaultPrevented).toBe(false);
  press("Escape");
  await expect(second).resolves.toBeNull();
});
