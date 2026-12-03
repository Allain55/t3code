import { msg } from "gt-react";
import { useEffect } from "react";

import { m } from "../../i18n/messages";
import { EDITABLE_SELECTOR } from "../../lib/editableFocus";
import { isMacPlatform } from "../../lib/utils";
import { toastManager } from "../ui/toast";
import { stackedThreadToast } from "../ui/toastHelpers";

function sameRange(a: Range, b: Range): boolean {
  return (
    a.compareBoundaryPoints(Range.START_TO_START, b) === 0 &&
    a.compareBoundaryPoints(Range.END_TO_END, b) === 0
  );
}

/**
 * This fork copies what a mouse gesture selects in `element` on release, as Warp does, through
 * the browser's copy command, so the clipboard gets what Ctrl+C would. Browsers allow that only
 * within 5 seconds of the press; `onBlocked` reports a longer gesture.
 */
export function observeCopyOnSelect(element: HTMLElement, onBlocked: () => void): () => void {
  const document = element.ownerDocument;
  const view = document.defaultView!;
  // The selection when a press in `element` began; undefined when no such press is under way.
  let before: Range | null | undefined;
  const forget = () => {
    before = undefined;
  };

  const onPointerDown = (event: PointerEvent) => {
    before = undefined;
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    const target = event.target as Element | null;
    if (!target || !element.contains(target) || target.closest(EDITABLE_SELECTOR)) return;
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
  // A press that drags the selected text or opens the context menu (Ctrl+click on a Mac) made no
  // selection, even if a mouseup follows.
  view.addEventListener("pointercancel", forget, true);
  document.addEventListener("dragstart", forget, true);
  document.addEventListener("contextmenu", forget, true);
  view.addEventListener("mouseup", onMouseUp, true);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    view.removeEventListener("pointercancel", forget, true);
    document.removeEventListener("dragstart", forget, true);
    document.removeEventListener("contextmenu", forget, true);
    view.removeEventListener("mouseup", onMouseUp, true);
  };
}

function reportBlockedCopy() {
  const shortcut = isMacPlatform(navigator.platform) ? "⌘C" : "Ctrl+C";
  toastManager.add({
    ...stackedThreadToast({
      type: "info",
      title: m(msg("Selection not copied")),
      description: m(
        msg(
          "A selection that takes over 5 seconds can't be copied automatically. Press {shortcut} to copy it.",
          { shortcut },
        ),
      ),
    }),
    // Repeated long drags update one toast instead of stacking copies of it.
    id: "copy-on-select-blocked",
  });
}

export function useCopyOnSelect(viewport: HTMLElement | null): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to document pointer events to copy the timeline selection on release
  useEffect(() => {
    if (!viewport) return;
    return observeCopyOnSelect(viewport, reportBlockedCopy);
  }, [viewport]);
}
