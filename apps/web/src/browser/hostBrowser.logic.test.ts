import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { createGestureGate, resolveHostBrowserEnvironment } from "./hostBrowser.logic";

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
