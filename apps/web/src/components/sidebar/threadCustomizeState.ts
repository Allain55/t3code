import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem, ContextMenuSource, LocalApi } from "@t3tools/contracts/ipc";
import * as Atom from "effect/reactivity/Atom";
import { getMessages } from "gt-react";

import { appAtomRegistry } from "~/rpc/atomRegistry";

import {
  commitContextMenuPanel,
  onNextContextMenuPanel,
  showContextMenuFallback,
} from "../../contextMenuFallback";

export interface ThreadCustomizeTarget {
  readonly threadRef: ScopedThreadRef;
  /** Where the menu opened, for a thread with no row on screen. */
  readonly point: { readonly x: number; readonly y: number };
  readonly open: boolean;
  /**
   * Shown while the pointer rests on Customize in a live web menu, which keeps focus and still
   * takes other choices; choosing Customize, or entering the panel, opens it for real.
   */
  readonly preview?: boolean;
  /** Where focus goes back to when it closes. */
  readonly returnFocus?: HTMLElement | null;
  /** A new one for each opening, so a panel chosen after its preview mounts afresh, focus and all. */
  readonly openId: number;
}

// Closing keeps the target, so the panel stays drawn while the popover animates out.
export const threadCustomizeTargetAtom = Atom.make<ThreadCustomizeTarget | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-customize:target"),
);

let openCount = 0;

// Choosing Customize gives focus back to the menu's opener, which is where it returns on close.
// Nothing focused (the body) is no place to return to.
function focusedElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

export function openThreadCustomize(
  threadRef: ScopedThreadRef,
  point: { readonly x: number; readonly y: number },
): void {
  const target = appAtomRegistry.get(threadCustomizeTargetAtom);
  // The pointer moved into the preview, which became the panel already (see
  // enterThreadCustomizePreview); it stays as it is.
  if (
    target?.open &&
    target.preview &&
    target.threadRef.environmentId === threadRef.environmentId &&
    target.threadRef.threadId === threadRef.threadId
  ) {
    appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, preview: false });
    return;
  }
  appAtomRegistry.set(threadCustomizeTargetAtom, {
    threadRef,
    point,
    open: true,
    returnFocus: focusedElement(),
    openId: (openCount += 1),
  });
}

/**
 * The pointer moved into the preview: Customize is chosen in the menu, which gives focus back to
 * its opener, and focus moves into the panel, so leaving the panel closes it as usual.
 */
export function enterThreadCustomizePreview(panel: HTMLElement): void {
  const target = appAtomRegistry.get(threadCustomizeTargetAtom);
  if (!target?.open || !target.preview || !commitContextMenuPanel()) return;
  appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, returnFocus: focusedElement() });
  panel.focus({ preventScroll: true });
}

/** Shows the panel beside the next menu's Customize item while the pointer rests on it. */
export function previewThreadCustomizeFromNextMenu(
  threadRef: ScopedThreadRef,
  point: { readonly x: number; readonly y: number },
): void {
  onNextContextMenuPanel((itemId) => {
    if (itemId === "customize") {
      appAtomRegistry.set(threadCustomizeTargetAtom, {
        threadRef,
        point,
        open: true,
        preview: true,
        openId: (openCount += 1),
      });
      return;
    }
    const target = appAtomRegistry.get(threadCustomizeTargetAtom);
    if (target?.open && target.preview) {
      appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, open: false });
    }
  });
}

/**
 * Shows a thread's context menu. Where Customize opens on hover (`hoverCustomize`), it is the
 * app's own menu, also in the desktop app: a native menu cannot hold the panel beside an item.
 * Elsewhere the platform's menu.
 */
export async function showThreadContextMenu<T extends string>(
  api: Pick<LocalApi, "contextMenu">,
  items: readonly ContextMenuItem<T>[],
  position: { x: number; y: number } | undefined,
  source: ContextMenuSource | undefined,
  hoverCustomize: {
    readonly threadRef: ScopedThreadRef;
    readonly point: { readonly x: number; readonly y: number };
  } | null,
  options?: { minWidth: number },
): Promise<T | null> {
  if (hoverCustomize === null) return api.contextMenu.show(items, position, source, options);
  const m = await getMessages();
  previewThreadCustomizeFromNextMenu(hoverCustomize.threadRef, hoverCustomize.point);
  return showContextMenuFallback(items, position, source, m, options?.minWidth);
}

export function closeThreadCustomize(): void {
  const target = appAtomRegistry.get(threadCustomizeTargetAtom);
  if (target?.open) appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, open: false });
}

/** Thread hover cards open beside their rows, where the popover sits, so rows hold them back. */
export function useThreadCustomizeOpen(): boolean {
  return useAtomValue(threadCustomizeTargetAtom, (target) => target?.open === true);
}
