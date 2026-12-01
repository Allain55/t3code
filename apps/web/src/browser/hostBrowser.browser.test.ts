import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  createGestureGate,
  hostBrowserEnvironmentId,
  newWindowLinkUrl,
  openWebUrl,
  resolveHostBrowserEnvironment,
} from "./hostBrowser";

const APP = "http://127.0.0.1:3773";

function linkFixture() {
  const stack = new DisposableStack();
  const link = (attributes: Record<string, string>) => {
    const anchor = document.createElement("a");
    for (const [name, value] of Object.entries(attributes)) anchor.setAttribute(name, value);
    const label = document.createElement("span");
    anchor.append(label);
    document.body.append(anchor);
    stack.defer(() => anchor.remove());
    return label;
  };
  return Object.assign(stack, { link });
}

const click = (
  target: Element,
  overrides: Partial<Parameters<typeof newWindowLinkUrl>[0]> = {},
) => ({
  defaultPrevented: false,
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  target,
  ...overrides,
});

describe("newWindowLinkUrl", () => {
  it("picks external links that open a new tab or window", () => {
    using fixture = linkFixture();
    const { link } = fixture;
    const blank = link({ href: "https://github.com/pulls", target: "_blank" });
    expect(newWindowLinkUrl(click(blank), APP)).toBe("https://github.com/pulls");
    const named = link({ href: "https://github.com/issues", target: "docs" });
    expect(newWindowLinkUrl(click(named), APP)).toBe("https://github.com/issues");
    const plain = link({ href: "https://example.com/docs" });
    expect(newWindowLinkUrl(click(plain), APP)).toBeNull();
    expect(
      newWindowLinkUrl(click(link({ href: "https://example.com/", target: "_self" })), APP),
    ).toBeNull();
    expect(newWindowLinkUrl(click(plain, { ctrlKey: true }), APP)).toBe("https://example.com/docs");
    expect(newWindowLinkUrl(click(plain, { metaKey: true }), APP)).toBe("https://example.com/docs");
    expect(newWindowLinkUrl(click(plain, { shiftKey: true }), APP)).toBe(
      "https://example.com/docs",
    );
    expect(newWindowLinkUrl(click(plain, { button: 1 }), APP)).toBe("https://example.com/docs");
  });

  it("leaves the app's own pages, downloads, other schemes and handled clicks alone", () => {
    using fixture = linkFixture();
    const { link } = fixture;
    const own = link({ href: `${APP}/settings`, target: "_blank" });
    expect(newWindowLinkUrl(click(own), APP)).toBeNull();
    const download = link({ href: "https://example.com/a.zip", target: "_blank", download: "" });
    expect(newWindowLinkUrl(click(download), APP)).toBeNull();
    const mail = link({ href: "mailto:someone@example.com", target: "_blank" });
    expect(newWindowLinkUrl(click(mail), APP)).toBeNull();
    const handled = link({ href: "https://example.com", target: "_blank" });
    expect(newWindowLinkUrl(click(handled, { defaultPrevented: true }), APP)).toBeNull();
    // Alt+click downloads the link.
    expect(newWindowLinkUrl(click(handled, { altKey: true }), APP)).toBeNull();
    expect(newWindowLinkUrl(click(handled, { button: 2 }), APP)).toBeNull();
    expect(newWindowLinkUrl(click(document.body), APP)).toBeNull();
  });
});

describe("resolveHostBrowserEnvironment", () => {
  const environmentId = EnvironmentId.make("local");
  const appWindow = {
    desktop: false,
    standalone: true,
    environmentId,
    onThisMachine: true,
    canOperate: true,
  };

  it("uses the server only for an app window on the server's machine that may operate it", () => {
    expect(resolveHostBrowserEnvironment(appWindow)).toBe(environmentId);
    expect(resolveHostBrowserEnvironment({ ...appWindow, standalone: false })).toBeNull();
    expect(resolveHostBrowserEnvironment({ ...appWindow, desktop: true })).toBeNull();
    expect(resolveHostBrowserEnvironment({ ...appWindow, onThisMachine: false })).toBeNull();
    expect(resolveHostBrowserEnvironment({ ...appWindow, canOperate: false })).toBeNull();
    expect(resolveHostBrowserEnvironment({ ...appWindow, environmentId: null })).toBeNull();
  });
});

describe("createGestureGate", () => {
  it("lets one open use each recent gesture", () => {
    let now = 1_000;
    const gate = createGestureGate(() => now);
    expect(gate.take()).toBe(false);
    gate.note();
    now += 50;
    expect(gate.take()).toBe(true);
    expect(gate.take()).toBe(false);
    gate.note();
    now += 10_000;
    expect(gate.take()).toBe(false);
  });
});

describe("openWebUrl", () => {
  it("opens a new tab when the page is a tab of a browser", async () => {
    expect(window.matchMedia("(display-mode: standalone)").matches).toBe(false);
    expect(hostBrowserEnvironmentId()).toBeNull();
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    await openWebUrl("https://example.com/");
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
  });
});
