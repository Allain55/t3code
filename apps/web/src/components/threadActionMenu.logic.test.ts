import { describe, expect, it } from "vite-plus/test";

import type { ContextMenuItem } from "@t3tools/contracts/ipc";

import {
  buildSidebarThreadMenuItems,
  buildThreadActionMenuItems,
  type SidebarThreadMenuState,
  type ThreadActionMenuState,
} from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        canCustomize: true,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const expected = reversed
        ? [
            "unpin",
            "unsettle",
            "unsnooze",
            "rename",
            "customize",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ]
        : [
            "pin",
            "settle",
            "snooze",
            "rename",
            "customize",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ];
      expect(items.filter((item) => item.disabled).map((item) => item.id)).toEqual(expected);
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
      canContinueElsewhere: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "continue-elsewhere")?.disabled).toBe(true);
  });

  it("offers Customize only where the caller can open it on a server that keeps appearance", () => {
    const ids = (state: ThreadActionMenuState) =>
      buildThreadActionMenuItems(state).map((item) => item.id);
    expect(ids(baseState)).not.toContain("customize");
    expect(ids({ ...baseState, canCustomize: true })).toContain("customize");
  });

  it("keeps the menu open for Customize only where the panel opens beside it", () => {
    const customize = (state: ThreadActionMenuState) =>
      buildThreadActionMenuItems(state).find((item) => item.id === "customize");
    expect(customize({ ...baseState, canCustomize: true })?.keepsMenuOpen).toBeUndefined();
    expect(
      customize({ ...baseState, canCustomize: true, customizeBesideMenu: true })?.keepsMenuOpen,
    ).toBe(true);
  });
});

describe("buildSidebarThreadMenuItems", () => {
  const sidebarState: SidebarThreadMenuState = { ...baseState, confirmsDelete: false };

  it("offers Customize after Rename only where the sidebar can open it", () => {
    const ids = (state: SidebarThreadMenuState) =>
      buildSidebarThreadMenuItems(state).map((item) => item.id);
    expect(ids(sidebarState)).not.toContain("customize");
    const withCustomize = ids({ ...sidebarState, canCustomize: true });
    expect(withCustomize[withCustomize.indexOf("rename") + 1]).toBe("customize");
  });

  it("keeps the sidebar menu open for Customize only where the panel opens beside it", () => {
    const customize = (state: SidebarThreadMenuState) =>
      buildSidebarThreadMenuItems(state).find((item) => item.id === "customize");
    expect(customize({ ...sidebarState, canCustomize: true })?.keepsMenuOpen).toBeUndefined();
    expect(
      customize({ ...sidebarState, canCustomize: true, customizeBesideMenu: true })?.keepsMenuOpen,
    ).toBe(true);
  });

  it("keeps guest sharing, copying and triage open to read-only clients", () => {
    const items = buildSidebarThreadMenuItems({
      ...baseState,
      canOperate: false,
      canTriage: true,
      grouped: false,
      branch: "main",
      canShareWithGuest: true,
      canContinueElsewhere: true,
      canMoveWorkspace: true,
      confirmsDelete: true,
    });
    const disabled = (list: ReadonlyArray<ContextMenuItem>): string[] =>
      list.flatMap((item) => [
        ...(item.disabled ? [item.id] : []),
        ...disabled(item.children ?? []),
      ]);
    expect(disabled(items)).toEqual([
      "pin",
      "rename",
      "regenerate-title",
      "organize",
      "group",
      "move-workspace",
      "continue-elsewhere",
      "archive",
      "delete",
    ]);
  });
});
