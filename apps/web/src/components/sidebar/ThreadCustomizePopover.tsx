import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { lazy, Suspense, useEffect } from "react";

import { dismissHeldContextMenu } from "../../fork/contextMenuPanel";
import { useThreadShell } from "../../state/entities";
import { Popover, PopoverPopup } from "../ui/popover";
import {
  closeThreadCustomize,
  enterThreadCustomizePreview,
  threadCustomizeTargetAtom,
} from "./threadCustomizeState";

const ThreadCustomizePanel = lazy(() => import("./ThreadCustomizePanel"));

export function ThreadCustomizeHost() {
  const gt = useGT();
  const target = useAtomValue(threadCustomizeTargetAtom);
  const thread = useThreadShell(target?.threadRef ?? null);
  const threadGone = target?.open === true && thread === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a thread deleted elsewhere closes the popover without onOpenChange; the shared target must close too, or rows keep hover cards off
  useEffect(() => {
    if (!threadGone) return;
    closeThreadCustomize();
    // A panel that never opened will not finish closing, so its held menu goes here.
    dismissHeldContextMenu();
  }, [threadGone]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes the context menu DOM that Customize kept on screen for this panel when the host unmounts
  useEffect(() => dismissHeldContextMenu, []);
  if (target === null) return null;
  const threadKey = scopedThreadKey(target.threadRef);
  // Beside the menu item it opened from while that menu is on screen (the app's own menu, also in
  // the desktop app, wide view: live while the pointer rests on the item, held once chosen),
  // otherwise beside the thread's row, so the row stays in view while it changes.
  const menuItem = () =>
    document.querySelector('[data-context-menu] [data-context-menu-item="customize"]');
  const anchor = {
    getBoundingClientRect: () =>
      (
        menuItem() ?? document.querySelector(`[data-sidebar-row="${CSS.escape(threadKey)}"]`)
      )?.getBoundingClientRect() ?? new DOMRect(target.point.x, target.point.y, 0, 0),
  };
  // A preview leaves focus in the menu, which closes when focus leaves it.
  const preview = target.preview === true;
  // Back to where the menu opened, not to the menu item a preview opened beside, which is gone.
  // Focus the user moved on (a click into the composer) stays there, as Base UI leaves it.
  const returnFocus = () => (target.returnFocus?.isConnected ? target.returnFocus : true);
  return (
    <Popover
      key={target.openId}
      open={target.open && thread !== null}
      onOpenChange={(open) => {
        if (!open) closeThreadCustomize();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) dismissHeldContextMenu();
      }}
    >
      <PopoverPopup
        aria-label={gt`Customize thread`}
        anchor={anchor}
        side="right"
        align="start"
        sideOffset={menuItem() === null ? 8 : 4}
        initialFocus={preview ? false : undefined}
        // A preview the pointer has entered holds focus and returns it like a chosen panel.
        finalFocus={preview && target.returnFocus === undefined ? false : returnFocus}
        // Reaching the panel chooses Customize, as moving into a submenu stays in it; the menu
        // finds the panel by this mark, to keep it open for a pointer on its way there.
        onPointerEnter={
          preview ? (event) => enterThreadCustomizePreview(event.currentTarget) : undefined
        }
        data-context-menu-panel=""
        padding="compact"
        width="md"
      >
        <Suspense fallback={<div className="h-96" />}>
          <ThreadCustomizePanel
            key={threadKey}
            threadRef={target.threadRef}
            onDone={closeThreadCustomize}
          />
        </Suspense>
      </PopoverPopup>
    </Popover>
  );
}
