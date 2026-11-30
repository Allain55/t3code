import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import {
  dismissContextMenu,
  dismissHeldContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "./contextMenuFallback";
import { createLocalApi } from "./localApi";

const items = [
  { id: "heading", label: "Thread actions", header: true },
  { id: "disabled", label: "Unavailable", disabled: true },
  { id: "rename", label: "Rename" },
  { id: "pin", label: "Pinned", checked: true, separatorBefore: true },
  {
    id: "copy",
    label: "Copy",
    children: [
      { id: "copy-unavailable", label: "Unavailable copy", disabled: true },
      { id: "path", label: "Path" },
      { id: "branch", label: "Branch" },
    ],
  },
];

function setup() {
  const origin = document.createElement("button");
  origin.textContent = "Selected thread";
  document.body.append(origin);
  origin.focus();
  return {
    origin,
    [Symbol.dispose]() {
      dismissContextMenu();
      origin.remove();
    },
  };
}

function press(key: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
}

const label = () => document.activeElement?.textContent;

it("starts a keyboard-opened menu on its first action and wraps through enabled actions", () => {
  using _fixture = setup();
  void showContextMenuFallback(items);
  expect(label()).toBe("Rename");
  press("ArrowUp");
  expect(label()).toBe("Copy");
  press("ArrowDown");
  expect(label()).toBe("Rename");
  press("End");
  expect(label()).toBe("Copy");
  press("Home");
  expect(label()).toBe("Rename");
});

it("opens and cancels one submenu level at a time, then returns to the thread", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items);
  press("End");
  const parent = document.activeElement;
  press("ArrowRight");
  expect(label()).toBe("Path");
  press("ArrowLeft");
  expect(document.activeElement).toBe(parent);
  press("Enter");
  expect(label()).toBe("Path");
  press("Escape");
  expect(document.activeElement).toBe(parent);
  expect(isContextMenuOpen()).toBe(true);
  press("Escape");
  expect(document.activeElement).toBe(fixture.origin);
  await expect(result).resolves.toBeNull();
});

it("activates the focused action with Space or Enter", async () => {
  using _fixture = setup();
  const first = showContextMenuFallback(items);
  press(" ");
  await expect(first).resolves.toBe("rename");
  const second = showContextMenuFallback(items);
  press("Enter");
  await expect(second).resolves.toBe("rename");
});

it("closes on Tab and returns focus to the opener so Tab continues from there", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items);
  expect(press("Tab").defaultPrevented).toBe(false);
  await expect(result).resolves.toBeNull();
  expect(document.activeElement).toBe(fixture.origin);
});

it("closes without taking focus back when focus moves elsewhere", async () => {
  using _fixture = setup();
  const result = showContextMenuFallback(items);
  const destination = document.createElement("button");
  document.body.append(destination);
  using _destination = { [Symbol.dispose]: () => destination.remove() };
  destination.focus();
  await expect(result).resolves.toBeNull();
  expect(document.activeElement).toBe(destination);
});

it("takes thumb Back and Forward presses so the app router stays put", () => {
  using _fixture = setup();
  void showContextMenuFallback(items);
  for (const button of [3, 4]) {
    const event = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(event);
    // Chromium runs history back/forward on a thumb-button mouseup nobody cancelled.
    expect(event.defaultPrevented).toBe(true);
  }
  expect(isContextMenuOpen()).toBe(true);
});

// NVDA browse mode sends Shift+F10 without keyboard focus on the opener, so the opener does
// not match :focus-visible; the caller's keyboard source must still start on the first action.
it("starts a keyboard-sourced menu on its first action when the opener was focused by pointer", async () => {
  using fixture = setup();
  fixture.origin.blur();
  await userEvent.click(fixture.origin);
  expect(fixture.origin.matches(":focus-visible")).toBe(false);
  void createLocalApi().contextMenu.show(items, { x: 0, y: 0 }, "keyboard");
  expect(label()).toBe("Rename");
});

const heldMenu = () => document.querySelector<HTMLElement>('[data-context-menu="true"]');

it("keeps the menu on screen, out of the way, after choosing an action that holds it", async () => {
  using fixture = setup();
  const result = showContextMenuFallback([
    { id: "rename", label: "Rename" },
    { id: "customize", label: "Customize…", keepsMenuOpen: true },
  ]);
  press("End");
  press("Enter");
  await expect(result).resolves.toBe("customize");

  const menu = heldMenu();
  expect(menu).not.toBeNull();
  expect(menu!.getAttribute("aria-hidden")).toBe("true");
  expect(menu!.dataset.contextMenuHeld).toBe("true");
  expect(menu!.hasAttribute("tabindex")).toBe(false);
  expect([...menu!.querySelectorAll("button")].every((button) => button.disabled)).toBe(true);
  expect(menu!.querySelector('[data-context-menu-item="customize"]')).not.toBeNull();
  // Focus goes back to the opener, as on any choice, so the panel returns it there.
  expect(document.activeElement).toBe(fixture.origin);
  // Held, it no longer answers keys or focus changes; only a dismissal removes it.
  expect(press("Escape").defaultPrevented).toBe(false);
  expect(heldMenu()).not.toBeNull();

  dismissHeldContextMenu();
  expect(heldMenu()).toBeNull();
  expect(isContextMenuOpen()).toBe(false);
});

it("removes a held menu when another menu opens, and leaves an open menu to its own dismissal", async () => {
  using _fixture = setup();
  const held = showContextMenuFallback([
    { id: "customize", label: "Customize…", keepsMenuOpen: true },
  ]);
  press("End");
  press("Enter");
  await expect(held).resolves.toBe("customize");

  const next = showContextMenuFallback(items);
  expect(document.querySelectorAll('[data-context-menu="true"]')).toHaveLength(1);
  dismissHeldContextMenu();
  expect(isContextMenuOpen()).toBe(true);
  press("Escape");
  await expect(next).resolves.toBeNull();
});

it("keeps a held menu under a press that dismisses it until the press ends, and takes its click", async () => {
  using _fixture = setup();
  const held = showContextMenuFallback([
    { id: "customize", label: "Customize…", keepsMenuOpen: true },
  ]);
  press("End");
  press("Enter");
  await expect(held).resolves.toBe("customize");
  const menu = heldMenu()!;

  menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  dismissHeldContextMenu();
  expect(heldMenu()).not.toBeNull();
  menu.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  menu.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(heldMenu()).toBeNull());
});

it("does not open submenus or take focus when the pointer moves over a held menu", async () => {
  using _fixture = setup();
  const held = showContextMenuFallback([
    { id: "copy", label: "Copy", children: [{ id: "path", label: "Path" }] },
    { id: "customize", label: "Customize…", keepsMenuOpen: true },
  ]);
  press("End");
  press("Enter");
  await expect(held).resolves.toBe("customize");
  const copy = heldMenu()!.querySelector<HTMLButtonElement>('[data-context-menu-item="copy"]')!;
  copy.dispatchEvent(new MouseEvent("mouseenter"));
  copy.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(document.querySelectorAll('[data-context-menu="true"]')).toHaveLength(1);
  expect(document.activeElement).not.toBe(copy);
});

it("leaves a held menu to its panel when the open menu is dismissed from elsewhere", async () => {
  using _fixture = setup();
  const held = showContextMenuFallback([
    { id: "customize", label: "Customize…", keepsMenuOpen: true },
  ]);
  press("End");
  press("Enter");
  await expect(held).resolves.toBe("customize");
  dismissContextMenu();
  expect(heldMenu()).not.toBeNull();
  dismissHeldContextMenu();
  expect(heldMenu()).toBeNull();
});
