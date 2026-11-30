import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "~/rpc/atomRegistry";

export interface ThreadCustomizeTarget {
  readonly threadRef: ScopedThreadRef;
  /** Where the menu opened, for a thread with no row on screen. */
  readonly point: { readonly x: number; readonly y: number };
  readonly open: boolean;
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
  appAtomRegistry.set(threadCustomizeTargetAtom, { threadRef, point, open: true });
}

export function closeThreadCustomize(): void {
  const target = appAtomRegistry.get(threadCustomizeTargetAtom);
  if (target?.open) appAtomRegistry.set(threadCustomizeTargetAtom, { ...target, open: false });
}

/** Thread hover cards open beside their rows, where the popover sits, so rows hold them back. */
export function useThreadCustomizeOpen(): boolean {
  return useAtomValue(threadCustomizeTargetAtom, (target) => target?.open === true);
}
