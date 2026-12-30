import { describe, expect, it, vi } from "vite-plus/test";

import {
  detachedTabUrl,
  hostBrowserEnvironmentId,
  newWindowLinkUrl,
  startHostBrowserLinks,
} from "./hostBrowser";
import { keepInThisBrowser, openWebUrlOnHost, setHostBrowserOpener } from "./hostBrowserOpener";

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

describe("detachedTabUrl", () => {
  it("picks calls that open another site's page without keeping hold of its tab", () => {
    const detached = "noopener,noreferrer";
    expect(detachedTabUrl(["https://example.com/a", "_blank", detached], APP)).toBe(
      "https://example.com/a",
    );
    // The caller uses the window it gets back.
    expect(detachedTabUrl(["https://example.com/a", "_blank"], APP)).toBeNull();
    expect(detachedTabUrl(["", "_blank"], APP)).toBeNull();
    expect(detachedTabUrl(["https://example.com/a", "popout", detached], APP)).toBeNull();
    expect(detachedTabUrl([`${APP}/settings`, "_blank", detached], APP)).toBeNull();
    expect(detachedTabUrl(["about:blank", "_blank", detached], APP)).toBeNull();
  });
});

describe("startHostBrowserLinks", () => {
  it("leaves window.open to the browser when the page is one of its tabs, and back as it was", () => {
    expect(window.matchMedia("(display-mode: standalone)").matches).toBe(false);
    expect(hostBrowserEnvironmentId()).toBeNull();
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const browserOpen = window.open;
    const stop = startHostBrowserLinks();
    window.open("https://example.com/", "_blank", "noopener,noreferrer");
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    stop();
    expect(window.open).toBe(browserOpen);
  });
});

describe("openWebUrlOnHost", () => {
  it("asks the host's opener, except once for a sign-in that returns to this browser", async () => {
    using stack = new DisposableStack();
    stack.defer(() => setHostBrowserOpener(null));
    expect(await openWebUrlOnHost("https://example.com/")).toBe(false);
    const opened: string[] = [];
    setHostBrowserOpener(async (url) => opened.push(url) > 0);
    keepInThisBrowser("https://sign.in/");
    expect(await openWebUrlOnHost("https://sign.in/")).toBe(false);
    expect(await openWebUrlOnHost("https://example.com/")).toBe(true);
    expect(await openWebUrlOnHost("https://sign.in/")).toBe(true);
    expect(opened).toEqual(["https://example.com/", "https://sign.in/"]);
  });
});
