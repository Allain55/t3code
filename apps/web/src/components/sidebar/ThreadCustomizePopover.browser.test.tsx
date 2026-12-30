// oxlint-disable t3code/no-mock-soup-in-tests -- the thread and its server are two reads and one command here
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts/ipc";
import { mSource } from "gt-react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import {
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "../../contextMenuFallback";
import { dismissHeldContextMenu } from "../../fork/contextMenuPanel";
import { customizableThreadMenu } from "../../fork/customizeThreadMenu";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { ThreadCustomizeHost } from "./ThreadCustomizePopover";
import {
  openThreadCustomize,
  previewThreadCustomizeFromNextMenu,
  threadCustomizeTargetAtom,
} from "./threadCustomizeState";

const state = vi.hoisted(() => ({
  keepsAppearance: true,
  updateMetadata: vi.fn(async (_input: unknown) => ({ _tag: "Success" as const })),
}));
vi.mock("../../state/entities", () => ({
  useThreadShell: (ref: ScopedThreadRef | null) =>
    ref === null
      ? null
      : {
          environmentId: ref.environmentId,
          id: ref.threadId,
          projectId: "project-1",
          title: "Old name",
          appearance: null,
        },
  useProjects: () => [],
}));
vi.mock("../../state/use-orchestration-command", () => ({
  useOrchestrationCommand: () => state.updateMetadata,
}));
vi.mock("../../state/threads", () => ({ threadEnvironment: { updateMetadata: {} } }));
vi.mock("../../state/presentation", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const config = {
    environment: {
      capabilities: {
        get threadAppearance() {
          return state.keepsAppearance;
        },
      },
    },
  };
  return {
    environmentPresentations: { serverConfigsAtom: Atom.make(new Map([["local", config]])) },
  };
});

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make("thread-1"),
};
const point = { x: 200, y: 120 };
const menuItems = [
  { id: "customize", label: "Customize…", keepsMenuOpen: true },
  { id: "archive", label: "Archive" },
];

/** A platform menu that chooses `choice`. */
function fakeNativeMenu(choice: string) {
  const calls: unknown[][] = [];
  return {
    calls,
    api: {
      contextMenu: {
        show: async <T extends string>(
          items: readonly ContextMenuItem<T>[],
          position?: { x: number; y: number },
          source?: ContextMenuSource,
          options?: { minWidth: number },
        ): Promise<T | null> => {
          calls.push([items.map((item) => item.id), position, source, options]);
          return items.find((item) => item.id === choice)?.id ?? null;
        },
        close: async () => {},
      },
    },
  };
}

const threadItems = [
  { id: "rename", label: "Rename…" },
  { id: "archive", label: "Archive" },
];

function threadMenu(input: { choice?: string; besideMenu: boolean; mayChange?: boolean }) {
  const native = fakeNativeMenu(input.choice ?? "archive");
  const menu = customizableThreadMenu({
    api: native.api,
    threadRef,
    messages: mSource,
    besideMenu: input.besideMenu,
    canOperate: () => true,
    checkOperate: () => input.mayChange ?? true,
  });
  return {
    calls: native.calls,
    show: () => menu.show(threadItems, point, undefined, { minWidth: 176 }),
  };
}

function setup() {
  state.updateMetadata.mockClear();
  state.keepsAppearance = true;
  return {
    [Symbol.dispose]() {
      dismissContextMenu();
      dismissHeldContextMenu();
      appAtomRegistry.set(threadCustomizeTargetAtom, null);
    },
  };
}

const host = (
  <RegistryContext.Provider value={appAtomRegistry}>
    <ThreadCustomizeHost />
  </RegistryContext.Provider>
);
const target = () => appAtomRegistry.get(threadCustomizeTargetAtom);
const panel = () => page.getByRole("dialog", { name: "Customize thread" });
const nameField = () => page.getByLabelText("Name", { exact: true });
const menuItem = (id: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-context-menu="true"]:not([data-context-menu-held]) [data-context-menu-item="${id}"]`,
  )!;

it("saves the name and closes on Enter, as Done does", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  await act(() => openThreadCustomize(threadRef, point));
  await expect.element(nameField()).toHaveValue("Old name");

  await userEvent.fill(nameField(), "New name");
  await userEvent.keyboard("{Enter}");
  expect(state.updateMetadata).toHaveBeenCalledWith({
    environmentId: threadRef.environmentId,
    input: { threadId: threadRef.threadId, title: "New name" },
  });
  expect(target()?.open).toBe(false);
  await expect.element(panel()).not.toBeInTheDocument();
  // The blur as the panel closes does not save it a second time.
  expect(state.updateMetadata).toHaveBeenCalledTimes(1);
});

it("keeps the panel open when Enter finds no usable name", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  await act(() => openThreadCustomize(threadRef, point));
  await userEvent.fill(nameField(), "   ");
  await userEvent.keyboard("{Enter}");
  expect(target()?.open).toBe(true);
  await expect.element(nameField()).toHaveValue("Old name");
  expect(state.updateMetadata).not.toHaveBeenCalled();
});

it("shows the panel beside a hovered Customize while the menu keeps focus and its other choices", async () => {
  using _fixture = setup();
  // Wide enough for the panel to fit right of the menu.
  await page.viewport(1280, 800);
  await using _screen = await render(host);
  previewThreadCustomizeFromNextMenu(threadRef, point);
  const chosen = showContextMenuFallback(menuItems, point);

  await userEvent.hover(menuItem("customize"));
  await expect.element(panel()).toBeVisible();
  expect(target()).toMatchObject({ open: true, preview: true });
  expect(document.activeElement).toBe(menuItem("customize"));
  expect(isContextMenuOpen()).toBe(true);
  // Beside the item, as a submenu would be.
  const item = menuItem("customize").getBoundingClientRect();
  const shown = panel().element().getBoundingClientRect();
  expect(shown.left).toBeGreaterThanOrEqual(item.right);
  expect(Math.abs(shown.top - item.top)).toBeLessThan(16);

  // Archive lies below, inside the way to the panel, so it takes over once the pointer rests.
  await userEvent.hover(menuItem("archive"));
  await vi.waitFor(() => expect(target()?.open).toBe(false));
  await expect.element(panel()).not.toBeInTheDocument();
  expect(isContextMenuOpen()).toBe(true);
  await userEvent.click(menuItem("archive"));
  await expect(chosen).resolves.toBe("archive");
});

it("shows the app's own menu also where a native one exists, so Customize opens on hover there too", async () => {
  using _fixture = setup();
  await page.viewport(1280, 800);
  await using _screen = await render(host);
  // The desktop app's menus are native, and a native menu cannot hold the panel.
  const native = threadMenu({ besideMenu: true });
  const chosen = native.show();

  await vi.waitFor(() => expect(isContextMenuOpen()).toBe(true));
  await userEvent.hover(menuItem("customize"));
  await expect.element(panel()).toBeVisible();
  expect(native.calls).toEqual([]);
  // As wide as the platform's menu would be.
  const menu = menuItem("archive").closest<HTMLElement>("[data-context-menu]")!;
  expect(menu.style.minWidth).toContain("176px");
  await userEvent.hover(menuItem("archive"));
  await userEvent.click(menuItem("archive"));
  await expect(chosen).resolves.toBe("archive");
});

it("keeps the desktop app's edit menu and window dragging away from the app's own menu", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  const chosen = showContextMenuFallback(menuItems, point);
  const rightClick = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  menuItem("archive").dispatchEvent(rightClick);
  expect(rightClick.defaultPrevented).toBe(true);
  expect(isContextMenuOpen()).toBe(true);
  // Over the window's drag region (the sidebar header) the menu still takes the pointer.
  const menu = menuItem("archive").closest<HTMLElement>("[data-context-menu]")!;
  expect(menu.style.getPropertyValue("-webkit-app-region")).toBe("no-drag");
  dismissContextMenu();
  await expect(chosen).resolves.toBeNull();
});

it("offers no Customize on a server that does not keep a thread's appearance", async () => {
  using _fixture = setup();
  state.keepsAppearance = false;
  const native = threadMenu({ besideMenu: true });
  await expect(native.show()).resolves.toBe("archive");
  expect(native.calls).toEqual([[["rename", "archive"], point, undefined, { minWidth: 176 }]]);
});

it("leaves the menu to the platform where Customize does not open on hover", async () => {
  using _fixture = setup();
  const native = threadMenu({ besideMenu: false });
  await expect(native.show()).resolves.toBe("archive");
  expect(native.calls).toEqual([
    [["rename", "customize", "archive"], point, undefined, { minWidth: 176 }],
  ]);
  expect(isContextMenuOpen()).toBe(false);
});

it("opens the panel for a chosen Customize, which its caller sees as a dismissed menu", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  await act(async () => {
    await expect(threadMenu({ choice: "customize", besideMenu: false }).show()).resolves.toBeNull();
  });
  await expect.element(panel()).toBeVisible();
});

it("takes the held menu away when the user may not change the thread", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  const chosen = threadMenu({ besideMenu: true, mayChange: false }).show();
  await vi.waitFor(() => expect(isContextMenuOpen()).toBe(true));
  await userEvent.click(menuItem("customize"));
  await expect(chosen).resolves.toBeNull();
  expect(document.querySelector("[data-context-menu]")).toBeNull();
  expect(target()?.open ?? false).toBe(false);
});

it("chooses Customize when the pointer moves into its panel, which then stays", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  const opener = document.createElement("button");
  opener.textContent = "Thread row";
  document.body.append(opener);
  using _opener = { [Symbol.dispose]: () => opener.remove() };
  opener.focus();
  previewThreadCustomizeFromNextMenu(threadRef, point);
  const chosen = showContextMenuFallback(menuItems, point);

  await userEvent.hover(menuItem("customize"));
  await expect.element(panel()).toBeVisible();
  await userEvent.hover(panel());
  await expect(chosen).resolves.toBe("customize");
  // Focus is in the panel, so leaving it closes it as a chosen panel does.
  expect(panel().element().contains(document.activeElement)).toBe(true);
  const shownPanel = panel().element();
  // What the sidebar does with the choice: the same panel stays.
  await act(() => openThreadCustomize(threadRef, point));
  expect(target()).toMatchObject({ open: true, preview: false });
  expect(panel().element()).toBe(shownPanel);
  expect(document.querySelector("[data-context-menu-held]")).not.toBeNull();

  await userEvent.click(page.getByRole("button", { name: "Done" }));
  await expect.element(panel()).not.toBeInTheDocument();
  await vi.waitFor(() => expect(document.querySelector("[data-context-menu]")).toBeNull());
  // Back where the menu was opened from, not lost with the menu item the panel opened beside.
  expect(document.activeElement).toBe(opener);
});

it("puts focus in Name when Customize is clicked while its preview shows", async () => {
  using _fixture = setup();
  await page.viewport(1280, 800);
  await using _screen = await render(host);
  previewThreadCustomizeFromNextMenu(threadRef, point);
  const chosen = showContextMenuFallback(menuItems, point);

  await userEvent.hover(menuItem("customize"));
  await expect.element(panel()).toBeVisible();
  await userEvent.click(menuItem("customize"));
  await expect(chosen).resolves.toBe("customize");
  await act(() => openThreadCustomize(threadRef, point));
  await expect.element(nameField()).toHaveFocus();
  expect(target()?.preview).toBeUndefined();
});

it("leaves focus where the user clicked when they leave a panel the pointer opened", async () => {
  using _fixture = setup();
  await page.viewport(1280, 800);
  await using _screen = await render(host);
  const opener = document.createElement("button");
  opener.textContent = "Thread row";
  const composer = document.createElement("input");
  composer.setAttribute("aria-label", "Composer");
  composer.style.cssText = "position:fixed;left:1000px;top:600px;";
  document.body.append(opener, composer);
  using _elements = { [Symbol.dispose]: () => [opener, composer].forEach((node) => node.remove()) };
  opener.focus();
  previewThreadCustomizeFromNextMenu(threadRef, point);
  const chosen = showContextMenuFallback(menuItems, point);

  await userEvent.hover(menuItem("customize"));
  await expect.element(panel()).toBeVisible();
  await userEvent.hover(panel());
  await expect(chosen).resolves.toBe("customize");
  await act(() => openThreadCustomize(threadRef, point));

  await userEvent.click(composer);
  await expect.element(panel()).not.toBeInTheDocument();
  expect(document.activeElement).toBe(composer);
});

it("sends focus nowhere new when nothing had focus as it opened", async () => {
  using _fixture = setup();
  await using _screen = await render(host);
  const first = document.createElement("button");
  first.textContent = "First on the page";
  document.body.prepend(first);
  using _first = { [Symbol.dispose]: () => first.remove() };
  (document.activeElement as HTMLElement | null)?.blur();

  await act(() => openThreadCustomize(threadRef, point));
  expect(target()?.returnFocus).toBeNull();
  await expect.element(nameField()).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(panel()).not.toBeInTheDocument();
  expect(document.activeElement).not.toBe(first);
});
