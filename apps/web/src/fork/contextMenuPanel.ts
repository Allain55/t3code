import type { ContextMenuItem } from "@t3tools/contracts/ipc";

/**
 * A menu item whose panel opens beside the web menu (Customize): the menu shows the panel while
 * the pointer rests on the item, like a submenu, and once the item is chosen stays on screen,
 * inert, until dismissHeldContextMenu(). A native menu ignores the mark.
 */
export interface PanelMenuItem<T extends string = string> extends ContextMenuItem<T> {
  keepsMenuOpen?: boolean;
}

const opensPanel = (item: ContextMenuItem) => (item as PanelMenuItem).keepsMenuOpen === true;

// Long enough for a pointer passing over the item on its way down the menu not to flash a panel.
const PANEL_HOVER_DELAY_MS = 150;
// How long a pointer heading for a panel may rest before the item under it takes over.
const PANEL_AIM_REST_MS = 300;

// A menu kept on screen after its panel's item was chosen. It no longer counts as open.
let removeHeldMenu: (() => void) | null = null;
// The caller's panel for the next menu, and the open menu's way to choose the item whose panel shows.
let nextPanelListener: ((itemId: string | null) => void) | null = null;
let commitShownPanel: (() => void) | null = null;

/** Removes a held menu. It belongs to the panel beside it; only that panel or a new menu does this. */
export function dismissHeldContextMenu(): void {
  removeHeldMenu?.();
  removeHeldMenu = null;
}

/**
 * The next web menu shows a panel item's panel on hover: the listener gets the item's id, then
 * null to close it. Mark the panel `data-context-menu-panel`. Set it right before showing the
 * menu; a native menu leaves it unused.
 */
export function onNextContextMenuPanel(listener: (itemId: string | null) => void): void {
  nextPanelListener = listener;
}

/**
 * The pointer reached the panel: choose its item, holding the menu as choosing it would, and
 * leave the panel to the caller. False when no menu shows a panel.
 */
export function commitContextMenuPanel(): boolean {
  if (commitShownPanel === null) return false;
  commitShownPanel();
  return true;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function isPointInTriangle(point: Point, a: Point, b: Point, c: Point): boolean {
  const side = (p: Point, q: Point) =>
    (point.x - q.x) * (p.y - q.y) - (p.x - q.x) * (point.y - q.y);
  const sides = [side(a, b), side(b, c), side(c, a)];
  return !(sides.some((value) => value < 0) && sides.some((value) => value > 0));
}

const panelRect = () =>
  document.querySelector("[data-context-menu-panel]")?.getBoundingClientRect() ?? null;

/**
 * Leaves copies of the menus on screen for the panel beside them: hidden from assistive tech,
 * their actions disabled, and below popovers so the panel is never covered. A copy carries none
 * of the menu's listeners, so hovering it opens no submenu and moves no focus.
 */
function holdCopies(menus: readonly HTMLElement[], view: Window): void {
  const held = menus.map((menu) => {
    const copy = menu.cloneNode(true) as HTMLElement;
    // Not focusable: a press on it would move focus into a menu hidden from assistive tech.
    copy.removeAttribute("tabindex");
    copy.setAttribute("aria-hidden", "true");
    copy.dataset.contextMenuHeld = "true";
    copy.style.zIndex = "49";
    for (const button of copy.querySelectorAll("button")) button.disabled = true;
    menu.after(copy);
    return copy;
  });
  // A press on the held menu closes the panel, which removes the menu. Removed before the press
  // ends, the click would land on whatever lies under it (a thread row), so the menu stays until
  // the pointer is released and takes that click itself.
  let pressed = false;
  let removeOnRelease = false;
  const remove = () => {
    for (const menu of held) menu.remove();
    view.removeEventListener("pointerup", onRelease, true);
    view.removeEventListener("pointercancel", onRelease, true);
  };
  const onRelease = () => {
    pressed = false;
    if (removeOnRelease) setTimeout(remove);
  };
  for (const menu of held) {
    menu.addEventListener("pointerdown", () => {
      pressed = true;
    });
    menu.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }
  view.addEventListener("pointerup", onRelease, true);
  view.addEventListener("pointercancel", onRelease, true);
  removeHeldMenu = () => {
    if (pressed) removeOnRelease = true;
    else remove();
  };
}

export interface ContextMenuPanels<T extends string> {
  /** Called for each menu, and for each item once the menu has added its own listeners to it. */
  readonly addMenu: (menu: HTMLElement) => void;
  readonly addItem: (button: HTMLButtonElement, item: ContextMenuItem<T>, level: number) => void;
  /** The menu is closing its levels from `level` up. */
  readonly closingFrom: (level: number) => void;
  /** Whether `button` is the item whose panel shows, or is about to. */
  readonly isTrigger: (button: HTMLElement) => boolean;
  /** The menu settles on `result`. True when it stays on screen instead, held for a panel. */
  readonly settle: (result: T | null) => boolean;
}

/**
 * The panels of one web menu (contextMenuFallback.ts), which reports what it does and otherwise
 * knows nothing of them. `cleanup` and `closeMenusFromLevel` are the menu's own.
 */
export function createContextMenuPanels<T extends string>(menu: {
  readonly view: Window;
  readonly menuStack: readonly HTMLElement[];
  readonly cleanup: (result: T | null) => void;
  readonly closeMenusFromLevel: (level: number) => void;
}): ContextMenuPanels<T> {
  dismissHeldContextMenu();
  const listener = nextPanelListener;
  nextPanelListener = null;
  const panelItems = new Map<T, number>();
  let settled = false;
  // The pointer is coming back onto the item whose panel shows, which closes nothing.
  let returning = false;
  // The panel item under the pointer: its panel sits where its submenu would, one level down, and
  // is shown once the hover delay has passed.
  let panel: { id: T; level: number; trigger: HTMLButtonElement; shown: boolean } | null = null;
  let panelTimer: ReturnType<typeof setTimeout> | undefined;
  // The way from the item to its panel can cross other items, as the panel is tall and the
  // viewport can push it up. Like a native submenu, the panel stays open while the pointer heads
  // into the triangle between where it left the item and the panel's near edge; the item it
  // crosses takes over only once it rests there (`pending`) or turns away.
  let aim: (Point & { timer: ReturnType<typeof setTimeout>; pending: (() => void) | null }) | null =
    null;

  const endAim = (runPending: boolean) => {
    if (!aim) return;
    clearTimeout(aim.timer);
    const { pending } = aim;
    aim = null;
    if (runPending && !settled) pending?.();
  };
  const restUntilEnd = () => setTimeout(() => endAim(true), PANEL_AIM_REST_MS);
  const startAim = (event: MouseEvent) => {
    const rect = panelRect();
    endAim(false);
    if (!rect) return;
    // A few pixels behind where it left, so a pointer moving straight across still counts.
    const behind = rect.left >= event.clientX ? -5 : 5;
    aim = { x: event.clientX + behind, y: event.clientY, timer: restUntilEnd(), pending: null };
  };
  const headingForPanel = (event: MouseEvent) => {
    const rect = panelRect();
    if (!aim || !rect) return false;
    const edge = rect.left >= aim.x ? rect.left : rect.right;
    return isPointInTriangle(
      { x: event.clientX, y: event.clientY },
      aim,
      { x: edge, y: rect.top },
      { x: edge, y: rect.bottom },
    );
  };

  // `keepShown` leaves a shown panel to the caller, which now opens it as the chosen item's.
  const closePanel = (keepShown = false) => {
    endAim(false);
    clearTimeout(panelTimer);
    const closing = panel;
    panel = null;
    if (commitShownPanel === commit) commitShownPanel = null;
    if (!closing?.shown || keepShown) return;
    closing.trigger.setAttribute("aria-expanded", "false");
    listener?.(null);
  };
  const showPanelSoon = (id: T, level: number, trigger: HTMLButtonElement) => {
    if (listener === null || panel?.trigger === trigger) return;
    closePanel();
    panel = { id, level, trigger, shown: false };
    panelTimer = setTimeout(() => {
      if (settled || panel?.trigger !== trigger) return;
      panel.shown = true;
      trigger.setAttribute("aria-expanded", "true");
      commitShownPanel = commit;
      listener(id);
    }, PANEL_HOVER_DELAY_MS);
  };

  // Settles the menu like a choice, with focus back at its opener, but leaves it on screen.
  // `keepPanel`: the pointer reached the panel, which stays. Chosen by click or key, the panel
  // closes and the caller opens it afresh, with focus inside.
  const hold = (id: T, level: number, keepPanel = false) => {
    if (settled) return;
    settled = true;
    closePanel(keepPanel);
    menu.closeMenusFromLevel(level + 1);
    holdCopies(menu.menuStack, menu.view);
    menu.cleanup(id);
  };
  const commit = () => {
    if (panel?.shown) hold(panel.id, panel.level, true);
  };

  return {
    addMenu(element) {
      // Over the desktop app's drag region (the sidebar header) the menu still takes the pointer,
      // and a right click inside it brings up no native edit menu on top.
      element.style.cssText += "-webkit-app-region:no-drag;";
      element.addEventListener("contextmenu", (event) => event.preventDefault());
      // Runs before the menu's and its items' own hover handlers, which it holds back while the
      // pointer is only crossing on its way to the panel.
      element.addEventListener(
        "mouseenter",
        (event) => {
          if (panel === null) return;
          const target = event.target as HTMLElement;
          // Entering an item also enters its label and icon, which have no handlers to hold back.
          if (target !== element && target.dataset.contextMenuItem === undefined) return;
          // Its own panel, shown or on its way, stays as it is.
          if (panel.trigger === target) {
            endAim(false);
            returning = true;
            return;
          }
          if (target === element) {
            const under = document.elementFromPoint(event.clientX, event.clientY);
            if (under !== null && panel.trigger.contains(under)) {
              event.stopImmediatePropagation();
              return;
            }
          }
          if (aim && headingForPanel(event)) {
            event.stopImmediatePropagation();
            const { clientX, clientY } = event;
            aim.pending = () =>
              target.dispatchEvent(new MouseEvent("mouseenter", { clientX, clientY }));
            return;
          }
          endAim(false);
        },
        true,
      );
      element.addEventListener("mousemove", (event) => {
        if (!aim) return;
        if (!headingForPanel(event)) {
          endAim(true);
          return;
        }
        clearTimeout(aim.timer);
        aim.timer = restUntilEnd();
      });
    },
    addItem(button, item, level) {
      button.dataset.contextMenuItem = item.id;
      if (!opensPanel(item) || button.disabled) return;
      panelItems.set(item.id, level);
      button.addEventListener("mouseenter", () => {
        returning = false;
        showPanelSoon(item.id, level, button);
      });
      button.addEventListener("mouseleave", (event) => {
        if (panel?.trigger !== button) return;
        // A pointer that only passed over the item gets no panel later.
        if (panel.shown) startAim(event);
        else closePanel();
      });
      if (listener === null) return;
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-expanded", "false");
      // Opening a panel is a choice, as opening a submenu with this key is.
      button.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        hold(item.id, level);
      });
    },
    closingFrom(level) {
      if (panel && level <= panel.level + 1 && !returning) closePanel();
    },
    isTrigger: (button) => panel?.trigger === button,
    settle(result) {
      const level = result === null ? undefined : panelItems.get(result);
      if (level !== undefined && !settled) {
        hold(result!, level);
        return true;
      }
      settled = true;
      closePanel();
      return false;
    },
  };
}
