import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "~/rpc/atomRegistry";

import { onNextContextMenuPanel } from "../../contextMenuFallback";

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
}

// Closing keeps the target, so the panel stays drawn while the popover animates out.
export const threadCustomizeTargetAtom = Atom.make<ThreadCustomizeTarget | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-customize:target"),
);

export function openThreadCustomize(
  threadRef: ScopedThreadRef,
  point: { readonly x: number; readonly y: number },
): void {
  // Choosing Customize gave focus back to the menu's opener, so that is where it returns. A
  // panel that opened as a preview took no focus, and would hand it to the menu item it opened
  // from, which is gone by then.
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  appAtomRegistry.set(threadCustomizeTargetAtom, { threadRef, point, open: true, returnFocus });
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
      });
      return;
    }
    const target = appAtomRegistry.get(threadCustomizeTargetAtom);
    if (target?.open && target.preview) {
      appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, open: false });
    }
  });
}

export function closeThreadCustomize(): void {
  const target = appAtomRegistry.get(threadCustomizeTargetAtom);
  if (target?.open) appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, open: false });
}

/** Thread hover cards open beside their rows, where the popover sits, so rows hold them back. */
export function useThreadCustomizeOpen(): boolean {
  return useAtomValue(threadCustomizeTargetAtom, (target) => target?.open === true);
}
