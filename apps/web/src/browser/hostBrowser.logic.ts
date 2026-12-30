import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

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
