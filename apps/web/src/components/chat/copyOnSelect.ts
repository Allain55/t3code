import { msg } from "gt-react";
import { useEffect } from "react";

import { m } from "../../i18n/messages";
import { isMacPlatform } from "../../lib/utils";
import { toastManager } from "../ui/toast";
import { stackedThreadToast } from "../ui/toastHelpers";

const EDITABLE = "input, textarea, [contenteditable]:not([contenteditable='false'])";

function sameRange(a: Range, b: Range): boolean {
  return (
    a.compareBoundaryPoints(Range.START_TO_START, b) === 0 &&
    a.compareBoundaryPoints(Range.END_TO_END, b) === 0
  );
}

/**
 * Fork: copies the text a mouse gesture selects in `element` on release, the way Warp does.
 * It copies through the browser's own copy command, so the clipboard gets what Ctrl+C would put
 * there. Browsers allow that only within about 5 seconds of the press; `onBlocked` reports a
 * longer one.
 */
export function observeCopyOnSelect(element: HTMLElement, onBlocked: () => void): () => void {
  const document = element.ownerDocument;
  const view = document.defaultView!;
  // The selection when a press in `element` began; undefined when no such press is under way.
  let before: Range | null | undefined;

  const onPointerDown = (event: PointerEvent) => {
    before = undefined;
    if (!event.isPrimary || event.button !== 0 || event.pointerType !== "mouse") return;
    const target = event.target as Element | null;
    if (!target || !element.contains(target) || target.closest(EDITABLE)) return;
    const selection = document.getSelection();
    before =
      selection && !selection.isCollapsed && selection.rangeCount > 0
        ? selection.getRangeAt(0).cloneRange()
        : null;
  };
  const onMouseUp = (event: MouseEvent) => {
    if (event.button !== 0 || before === undefined) return;
    const previous = before;
    before = undefined;
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
    if (!selection.toString().trim()) return;
    // A click on a button or on the selection itself copies nothing again.
    if (previous && sameRange(previous, selection.getRangeAt(0))) return;
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {}
    if (!copied) onBlocked();
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  view.addEventListener("mouseup", onMouseUp, true);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    view.removeEventListener("mouseup", onMouseUp, true);
  };
}

function reportBlockedCopy() {
  const shortcut = isMacPlatform(navigator.platform) ? "⌘C" : "Ctrl+C";
  toastManager.add(
    stackedThreadToast({
      type: "info",
      title: m(msg("Selection not copied")),
      description: m(
        msg("The browser copies only within 5 seconds of the click. Press {shortcut} to copy it.", {
          shortcut,
        }),
      ),
    }),
  );
}

export function useCopyOnSelect(viewport: HTMLElement | null): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to document pointer events to copy the timeline selection on release
  useEffect(() => {
    if (!viewport) return;
    return observeCopyOnSelect(viewport, reportBlockedCopy);
  }, [viewport]);
}
