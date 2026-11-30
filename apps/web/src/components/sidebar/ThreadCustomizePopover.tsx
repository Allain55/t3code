import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { lazy, Suspense, useEffect } from "react";

import { useThreadShell } from "../../state/entities";
import { Popover, PopoverPopup } from "../ui/popover";
import { closeThreadCustomize, threadCustomizeTargetAtom } from "./threadCustomizeState";

const ThreadCustomizePanel = lazy(() => import("./ThreadCustomizePanel"));

export function ThreadCustomizeHost() {
  const gt = useGT();
  const target = useAtomValue(threadCustomizeTargetAtom);
  const thread = useThreadShell(target?.threadRef ?? null);
  const threadGone = target?.open === true && thread === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a thread deleted elsewhere closes the popover without onOpenChange; the shared target must close too, or rows keep hover cards off
  useEffect(() => {
    if (threadGone) closeThreadCustomize();
  }, [threadGone]);
  if (target === null) return null;
  const threadKey = scopedThreadKey(target.threadRef);
  // Beside the thread's row, so the row stays in view while it changes.
  const anchor = {
    getBoundingClientRect: () =>
      document
        .querySelector(`[data-sidebar-row="${CSS.escape(threadKey)}"]`)
        ?.getBoundingClientRect() ?? new DOMRect(target.point.x, target.point.y, 0, 0),
  };
  return (
    <Popover
      open={target.open && thread !== null}
      onOpenChange={(open) => {
        if (!open) closeThreadCustomize();
      }}
    >
      <PopoverPopup
        aria-label={gt("Customize thread")}
        anchor={anchor}
        side="right"
        align="start"
        sideOffset={8}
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
