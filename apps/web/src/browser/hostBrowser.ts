import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { clientHostEnvironmentAtom } from "~/state/clientHostEnvironment";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { readEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";

import { isWebUrl } from "./webUrl";

/**
 * The environment that opens this client's links, or null when links open in a new tab.
 *
 * In a window of its own (a Chrome app window or an installed web app) the web client's new tabs
 * land in that window's browser profile, not where the user browses. When its server runs on this
 * machine, the server opens them in the default browser, as the desktop app does.
 */
export function hostBrowserEnvironmentId(): EnvironmentId | null {
  if (window.desktopBridge !== undefined) return null;
  if (!window.matchMedia?.("(display-mode: standalone)").matches) return null;
  const environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  if (environmentId === null) return null;
  if (!appAtomRegistry.get(clientHostEnvironmentAtom(environmentId))) return null;
  return readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) ? environmentId : null;
}

/** Opens a web link where the user browses: the default browser from an app window, else a new tab. */
export async function openWebUrl(url: string): Promise<void> {
  const environmentId = isWebUrl(url) ? hostBrowserEnvironmentId() : null;
  if (environmentId !== null) {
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
  readonly target: EventTarget | null;
}

/** The external link a click would open in a new tab or window, or null when it would not. */
export function newWindowLinkUrl(click: LinkClick, appOrigin: string): string | null {
  if (click.defaultPrevented || (click.button !== 0 && click.button !== 1)) return null;
  const anchor = click.target instanceof Element ? click.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return null;
  const newWindow =
    anchor.target === "_blank" ||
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
  const open = (event: MouseEvent) => {
    const url = newWindowLinkUrl(event, window.location.origin);
    if (url === null || hostBrowserEnvironmentId() === null) return;
    event.preventDefault();
    void openWebUrl(url);
  };
  document.addEventListener("click", open);
  document.addEventListener("auxclick", open);
  return () => {
    document.removeEventListener("click", open);
    document.removeEventListener("auxclick", open);
  };
}
