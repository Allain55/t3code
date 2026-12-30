import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { isWebUrl } from "@t3tools/shared/url";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { clientHostEnvironmentAtom } from "~/state/clientHostEnvironment";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { readEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";

import { createGestureGate, resolveHostBrowserEnvironment } from "./hostBrowser.logic";
import { setHostBrowserOpener } from "./hostBrowserOpener";

/**
 * The environment that opens this client's links, or null when links open in a new tab
 * (`resolveHostBrowserEnvironment` says why).
 */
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

// A frame's clicks never reach this document, so its link requests open a tab, which spends the
// click's activation: one click cannot open the default browser again and again.
const gestures = createGestureGate(() => performance.now());

async function openOnHost(url: string): Promise<boolean> {
  const environmentId = isWebUrl(url) ? hostBrowserEnvironmentId() : null;
  if (environmentId === null || !gestures.take()) return false;
  const result = await runAtomCommand(
    appAtomRegistry,
    shellEnvironment.openUrl,
    { environmentId, input: { url } },
    { reportFailure: false },
  );
  return result._tag === "Success";
}

type OpenWindow = typeof window.open;

/** Opens a web link where the user browses: the default browser from an app window, else a new tab. */
async function openWebUrl(url: string, openWindow: OpenWindow): Promise<void> {
  if (await openOnHost(url)) return;
  openWindow.call(window, url, "_blank", "noopener,noreferrer");
}

/** The external address a `window.open` call shows in a tab it keeps no hold of, or null. */
export function detachedTabUrl(
  [url, target, features]: Parameters<OpenWindow>,
  appOrigin: string,
): string | null {
  if (url === undefined || target !== "_blank" || !/\bnoopener\b/.test(features ?? "")) return null;
  const href = String(url);
  return isWebUrl(href) && new URL(href).origin !== appOrigin ? href : null;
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
 * Sends links and `window.open` calls that would open a new tab to the default browser while
 * `hostBrowserEnvironmentId` finds one. Runs after the page's own handlers, so a link they already
 * opened is left alone.
 */
export function startHostBrowserLinks(): () => void {
  const note = (event: Event) => {
    if (event.isTrusted) gestures.note();
  };
  const openWindow = window.open;
  window.open = (...args) => {
    const url = detachedTabUrl(args, window.location.origin);
    if (url === null || hostBrowserEnvironmentId() === null) return openWindow.apply(window, args);
    void openWebUrl(url, openWindow);
    // What a `noopener` call returns.
    return null;
  };
  setHostBrowserOpener(openOnHost);
  const open = (event: MouseEvent) => {
    const url = newWindowLinkUrl(event, window.location.origin);
    if (url === null || hostBrowserEnvironmentId() === null) return;
    event.preventDefault();
    void openWebUrl(url, openWindow);
  };
  document.addEventListener("pointerdown", note, true);
  document.addEventListener("keydown", note, true);
  document.addEventListener("click", open);
  document.addEventListener("auxclick", open);
  return () => {
    window.open = openWindow;
    setHostBrowserOpener(null);
    document.removeEventListener("pointerdown", note, true);
    document.removeEventListener("keydown", note, true);
    document.removeEventListener("click", open);
    document.removeEventListener("auxclick", open);
  };
}
