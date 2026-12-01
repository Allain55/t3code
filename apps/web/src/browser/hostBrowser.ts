import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { clientHostEnvironmentAtom } from "~/state/clientHostEnvironment";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { readEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";

import { isWebUrl } from "./webUrl";

/**
 * In a window of its own (a Chrome app window or an installed web app) the web client's new tabs
 * land in that window's browser profile, not where the user browses. When its server runs on this
 * machine, the server opens links in the default browser instead, as the desktop app does.
 */
export function resolveHostBrowserEnvironment(input: {
  readonly desktop: boolean;
  readonly standalone: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly onThisMachine: boolean;
  readonly canOperate: boolean;
}): EnvironmentId | null {
  if (input.desktop || !input.standalone || !input.onThisMachine || !input.canOperate) return null;
  return input.environmentId;
}

/** The environment that opens this client's links, or null when links open in a new tab. */
export function hostBrowserEnvironmentId(): EnvironmentId | null {
  const environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  return resolveHostBrowserEnvironment({
    desktop: window.desktopBridge !== undefined,
    standalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
    environmentId,
    onThisMachine:
      environmentId !== null && appAtomRegistry.get(clientHostEnvironmentAtom(environmentId)),
    canOperate:
      environmentId !== null && readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
  });
}

const GESTURE_LIFETIME_MS = 10_000;

/** A click or key press in this document, which one link open may use. */
export function createGestureGate(now: () => number) {
  let unusedAt = Number.NEGATIVE_INFINITY;
  return {
    note: () => {
      unusedAt = now();
    },
    take: () => {
      const fresh = now() - unusedAt < GESTURE_LIFETIME_MS;
      unusedAt = Number.NEGATIVE_INFINITY;
      return fresh;
    },
  };
}

// A frame's clicks never reach this document, so its link requests open a tab, which spends the
// click's activation: one click cannot open the default browser again and again.
const gestures = createGestureGate(() => performance.now());

/** Opens a web link where the user browses: the default browser from an app window, else a new tab. */
export async function openWebUrl(url: string): Promise<void> {
  const environmentId = isWebUrl(url) ? hostBrowserEnvironmentId() : null;
  if (environmentId !== null && gestures.take()) {
    const result = await runAtomCommand(
      appAtomRegistry,
      shellEnvironment.openUrl,
      { environmentId, input: { url } },
      { reportFailure: false },
    );
    if (result._tag === "Success") return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

interface LinkClick {
  readonly defaultPrevented: boolean;
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly target: EventTarget | null;
}

const SAME_WINDOW_TARGETS = new Set(["", "_self", "_parent", "_top"]);

/** The external link a click would open in a new tab or window, or null when it would not. */
export function newWindowLinkUrl(click: LinkClick, appOrigin: string): string | null {
  if (click.defaultPrevented || click.altKey || (click.button !== 0 && click.button !== 1)) {
    return null;
  }
  const anchor = click.target instanceof Element ? click.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return null;
  const newWindow =
    !SAME_WINDOW_TARGETS.has(anchor.target) ||
    click.button === 1 ||
    click.metaKey ||
    click.ctrlKey ||
    click.shiftKey;
  if (!newWindow || !isWebUrl(anchor.href)) return null;
  // The app's own pages stay in its window.
  return new URL(anchor.href).origin === appOrigin ? null : anchor.href;
}

/**
 * Sends links that would open a new tab to the default browser while `hostBrowserEnvironmentId`
 * finds one. Runs after the page's own handlers, so a link they already opened is left alone.
 */
export function startHostBrowserLinks(): () => void {
  const note = (event: Event) => {
    if (event.isTrusted) gestures.note();
  };
  const open = (event: MouseEvent) => {
    const url = newWindowLinkUrl(event, window.location.origin);
    if (url === null || hostBrowserEnvironmentId() === null) return;
    event.preventDefault();
    void openWebUrl(url);
  };
  document.addEventListener("pointerdown", note, true);
  document.addEventListener("keydown", note, true);
  document.addEventListener("click", open);
  document.addEventListener("auxclick", open);
  return () => {
    document.removeEventListener("pointerdown", note, true);
    document.removeEventListener("keydown", note, true);
    document.removeEventListener("click", open);
    document.removeEventListener("auxclick", open);
  };
}
