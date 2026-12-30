import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { planSidebarThreadDrop } from "../components/Sidebar.logic";
import { forkFlags } from "./flags";
import {
  listActiveThreads,
  listDrafts,
  orderSidebarRowKeys,
  placeDraftRow,
  planNewestLastActiveMove,
  planThreadDrop,
  sortActiveForNewestLast,
} from "./newestLast";

const NEWEST_LAST = { newestLast: true, sinksUnarranged: false };
const STORED = { newestLast: false, sinksUnarranged: false };

describe("orderSidebarRowKeys", () => {
  it("puts drafts first, or after the threads drawn above them", () => {
    const input = { draftRowKeys: ["draft:d"], orderedThreadKeys: ["p1", "a1", "a2", "s1"] };
    expect(orderSidebarRowKeys({ ...input, threadsBeforeDrafts: 0 })).toEqual([
      "draft:d",
      "p1",
      "a1",
      "a2",
      "s1",
    ]);
    expect(orderSidebarRowKeys({ ...input, threadsBeforeDrafts: 3 })).toEqual([
      "p1",
      "a1",
      "a2",
      "draft:d",
      "s1",
    ]);
  });
});

describe("listing Active newest last", () => {
  beforeEach(() => {
    forkFlags.activeNewestLast = true;
  });
  afterEach(() => {
    forkFlags.activeNewestLast = false;
  });
  const thread = (id: string, createdAt: string, group?: { id: string }) => ({
    id: ThreadId.make(id),
    environmentId: EnvironmentId.make("local"),
    createdAt,
    activeOrderKey: null,
    ...(group ? { group } : {}),
  });
  const stored = [
    thread("new", "2026-03-02T09:00:00.000Z"),
    thread("old", "2026-03-01T09:00:00.000Z"),
  ];
  const listed = (
    threads: Parameters<typeof listActiveThreads<(typeof stored)[number]>>[0],
    options = { sortActiveBySend: false, workingShelfEnabled: false },
  ) => {
    const { activeThreads, activeListing } = listActiveThreads(threads, options);
    return { ids: activeThreads.map(({ id }) => id), ...activeListing };
  };

  it("mirrors the stored order, except in folders and beside a thread group", () => {
    expect(listed(stored)).toEqual({
      ids: ["old", "new"],
      newestLast: true,
      sinksUnarranged: true,
    });
    expect(listed(stored, { sortActiveBySend: false, workingShelfEnabled: true })).toEqual({
      ids: ["old", "new"],
      ...NEWEST_LAST,
    });
    expect(listed(stored, { sortActiveBySend: true, workingShelfEnabled: false })).toEqual({
      ids: ["new", "old"],
      ...STORED,
    });
    expect(listed([...stored, thread("g", "2026-03-01T08:00:00.000Z", { id: "g" })])).toEqual({
      ids: ["new", "old", "g"],
      ...STORED,
    });
  });

  it("is upstream's list with the flag off", () => {
    forkFlags.activeNewestLast = false;
    expect(listed(stored)).toEqual({ ids: ["new", "old"], ...STORED });
  });

  it("puts drafts, newest last, between the Active rows and the section below", () => {
    expect(listDrafts(["d2", "d1"], NEWEST_LAST)).toEqual(["d1", "d2"]);
    expect(listDrafts(["d2", "d1"], STORED)).toEqual(["d2", "d1"]);
    const rows = ["drafts", "a1", "a2", "snoozed"];
    expect(placeDraftRow(rows, NEWEST_LAST, 3)).toEqual(["a1", "a2", "drafts", "snoozed"]);
    expect(placeDraftRow(rows, NEWEST_LAST, undefined)).toEqual(["a1", "a2", "snoozed", "drafts"]);
    expect(placeDraftRow(rows, STORED, 3)).toEqual(rows);
  });
});

describe("drops in a newest-last Active list", () => {
  // Stored a1 < a2 < a3, drawn a3, a2, a1.
  const keys = new Map([
    ["a1", "f"],
    ["a2", "m"],
    ["a3", "t"],
  ]);

  it("keeps a drop between mirrored rows in the stored key order when it has bounds", () => {
    // A pinned group member lands between a3 and a2.
    const plan = planThreadDrop(planSidebarThreadDrop, NEWEST_LAST, () => keys, {
      activeKey: "p",
      activeSection: "pinned",
      target: {
        section: "active",
        pinnedOrder: [],
        activeOrder: ["a3", "p", "a2", "a1"],
        bounds: { before: "a3", after: "a2" },
      },
      pinnedOrder: ["p"],
      pinnedKeysById: new Map([["p", "m"]]),
      activeOrder: ["a3", "a2", "a1"],
      activeKeysById: keys,
      reorderableKeys: new Set(["p", "a1", "a2", "a3"]),
    });
    expect(plan.kind).toBe("move-active");
    if (plan.kind !== "move-active") return;
    expect(plan.assignments.map(({ id }) => id)).toEqual(["p"]);
    const key = plan.assignments[0]!.orderKey;
    expect("m" < key && key < "t").toBe(true);
  });

  it.each([
    // Working on: Active is sorted by return, and a drop mirrors the shown order.
    { name: "sorted by return", sinksUnarranged: false, activeKeysById: keys },
    // Working off: threads nobody arranged sort apart (`sortActiveForNewestLast`).
    { name: "arranged first", sinksUnarranged: true, activeKeysById: new Map<string, string>() },
  ])("arranges the list ($name) in the stored, newest-first key order", (scenario) => {
    // a1 is dragged to the top.
    const drop = (activeOrder: readonly string[]) =>
      planThreadDrop(
        planSidebarThreadDrop,
        { newestLast: true, sinksUnarranged: scenario.sinksUnarranged },
        () => keys,
        {
          activeKey: "a1",
          activeSection: "active",
          target: { section: "active", pinnedOrder: [], activeOrder },
          pinnedOrder: [],
          pinnedKeysById: new Map(),
          activeOrder: ["a3", "a2", "a1"],
          activeKeysById: scenario.activeKeysById,
          reorderableKeys: new Set(["a1", "a2", "a3"]),
        },
      );
    const plan = drop(["a1", "a3", "a2"]);
    expect(plan.kind).toBe("move-active");
    if (plan.kind !== "move-active") return;
    expect(plan.order).toEqual(["a1", "a3", "a2"]);
    expect(plan.assignments.map(({ id }) => id)).toEqual(["a1"]);
    expect(plan.assignments[0]!.orderKey > "t").toBe(true);
    // Dropped back on its own place, it changes nothing.
    expect(drop(["a3", "a2", "a1"])).toEqual({ kind: "none" });
  });

  it("leaves drops outside Active to upstream's planner", () => {
    const plan = planThreadDrop(planSidebarThreadDrop, NEWEST_LAST, () => keys, {
      activeKey: "a1",
      activeSection: "active",
      target: { section: "settled", pinnedOrder: [], activeOrder: [] },
      pinnedOrder: [],
      pinnedKeysById: new Map(),
      activeOrder: ["a3", "a2", "a1"],
      activeKeysById: keys,
      reorderableKeys: new Set(["a1"]),
    });
    expect(plan).toEqual({ kind: "settle" });
  });
});

describe("newest-last Active order", () => {
  interface Row {
    readonly id: string;
    readonly createdAt: string;
    readonly activeOrderKey: string | null;
  }
  const row = (id: string, createdAt: string, activeOrderKey: string | null = null): Row => ({
    id,
    createdAt,
    activeOrderKey,
  });
  const shown = (rows: readonly Row[]) =>
    sortActiveForNewestLast(rows)
      .toReversed()
      .map((entry) => entry.id);
  const move = (rows: readonly Row[], target: readonly string[], movedId: string) => {
    const assignments = planNewestLastActiveMove({
      shown: target,
      movedId,
      arrangedKeysById: new Map(rows.map((entry) => [entry.id, entry.activeOrderKey])),
    });
    if (assignments === null) return null;
    const keys = new Map(assignments.map(({ id, orderKey }) => [id, orderKey]));
    return rows.map((entry) => ({
      ...entry,
      activeOrderKey: keys.get(entry.id) ?? entry.activeOrderKey,
    }));
  };

  // The shapes moves have written: short leading-tier keys, a plain key, and a key between
  // two unarranged threads.
  const arranged = [
    row("a-plain", "2026-03-01T09:00:00.000Z", "j"),
    row("a-late", "2026-03-02T09:00:00.000Z", "0t"),
    row("a-early", "2026-03-03T09:00:00.000Z", "0e"),
    row("a-tiny", "2026-03-04T09:00:00.000Z", "0aan"),
    row("a-between", "2026-03-05T09:00:00.000Z", "0zrkjtgescn"),
  ];
  const older = row("older", "2026-03-08T09:00:00.000Z");
  const newest = row("newest", "2026-03-09T09:00:00.000Z");

  it("shows threads nobody arranged at the bottom, newest last, whatever keys moves wrote", () => {
    expect(shown([...arranged, newest, older])).toEqual([
      "a-plain",
      "a-between",
      "a-late",
      "a-early",
      "a-tiny",
      "older",
      "newest",
    ]);
    // A thread opened now lands at the very bottom.
    const opened = row("opened", "2026-03-10T09:00:00.000Z");
    expect(shown([...arranged, newest, older, opened]).at(-1)).toBe("opened");
  });

  it("keeps every move where it was dropped, and new threads still land below", () => {
    const rows = [...arranged, older, newest];
    const before = shown(rows);
    expect(before).toEqual([
      "a-plain",
      "a-between",
      "a-late",
      "a-early",
      "a-tiny",
      "older",
      "newest",
    ]);
    const moves: ReadonlyArray<readonly [string, readonly string[]]> = [
      // Within the arranged rows.
      ["a-early", ["a-plain", "a-early", "a-between", "a-late", "a-tiny", "older", "newest"]],
      // Between the unarranged rows.
      ["a-early", ["a-plain", "a-between", "a-late", "a-tiny", "older", "a-early", "newest"]],
      // To the very bottom.
      ["a-early", ["a-plain", "a-between", "a-late", "a-tiny", "older", "newest", "a-early"]],
      // An unarranged row to the top.
      ["newest", ["newest", "a-plain", "a-between", "a-late", "a-early", "a-tiny", "older"]],
    ];
    for (const [movedId, target] of moves) {
      const after = move(rows, target, movedId);
      expect(after, target.join()).not.toBeNull();
      expect(shown(after!), target.join()).toEqual(target);
      const opened = row("opened", "2026-03-10T09:00:00.000Z");
      expect(shown([...after!, opened]).at(-1), target.join()).toBe("opened");
    }
  });

  it("lets a row it cannot write sink below the move instead of refusing it", () => {
    const rows = [arranged[0]!, older, newest];
    const keysById = new Map(rows.map((entry) => [entry.id, entry.activeOrderKey]));
    // Dropped below "older", which has no key and cannot get one: its server is offline.
    const assignments = planNewestLastActiveMove({
      shown: ["older", "newest", "a-plain"],
      movedId: "a-plain",
      arrangedKeysById: keysById,
      writable: new Set(["a-plain", "newest"]),
    });
    expect(assignments?.map(({ id }) => id).toSorted()).toEqual(["a-plain", "newest"]);
    const keys = new Map(assignments!.map(({ id, orderKey }) => [id, orderKey]));
    const after = rows.map((entry) => ({
      ...entry,
      activeOrderKey: keys.get(entry.id) ?? entry.activeOrderKey,
    }));
    expect(shown(after)).toEqual(["newest", "a-plain", "older"]);
    // A row it cannot move at all is refused.
    expect(
      planNewestLastActiveMove({
        shown: ["older", "newest", "a-plain"],
        movedId: "a-plain",
        arrangedKeysById: keysById,
        writable: new Set(["newest"]),
      }),
    ).toBeNull();
  });

  it("gives the block fresh keys when equal keys leave no room", () => {
    const rows = [
      row("twin-1", "2026-03-01T09:00:00.000Z", "m"),
      row("twin-2", "2026-03-02T09:00:00.000Z", "m"),
      older,
    ];
    const target = ["twin-2", "older", "twin-1"];
    const after = move(rows, target, "twin-1");
    expect(after).not.toBeNull();
    expect(shown(after!)).toEqual(target);
  });

  it("keeps random moves where they were dropped, with new threads still landing below", () => {
    // A fixed-seed generator, so a failure replays.
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
    let rows: Row[] = [...arranged, older, newest];
    for (let step = 0; step < 300; step += 1) {
      if (random() < 0.2) {
        const day = String(10 + Math.floor(step / 24)).padStart(2, "0");
        const hour = String(step % 24).padStart(2, "0");
        rows.push(row(`new-${step}`, `2026-03-${day}T${hour}:00:00.000Z`));
        expect(shown(rows).at(-1)).toBe(`new-${step}`);
        continue;
      }
      const before = shown(rows);
      const movedId = pick(before);
      const rest = before.filter((id) => id !== movedId);
      const at = Math.floor(random() * (rest.length + 1));
      const target = rest.toSpliced(at, 0, movedId);
      const after = move(rows, target, movedId);
      expect(after, `step ${step}`).not.toBeNull();
      rows = after!;
      expect(shown(rows), `step ${step}`).toEqual(target);
    }
  });

  it("avoids the keys of hidden rows", () => {
    const rows = [row("a", "2026-03-01T09:00:00.000Z", "j"), newest];
    const hiddenKey = planNewestLastActiveMove({
      shown: ["a", "newest", "moved"],
      movedId: "moved",
      arrangedKeysById: new Map([["a", "j"]]),
    })!.find(({ id }) => id === "moved")!.orderKey;
    const assignments = planNewestLastActiveMove({
      shown: ["a", "newest", "moved"],
      movedId: "moved",
      arrangedKeysById: new Map([
        ...rows.map((entry) => [entry.id, entry.activeOrderKey] as const),
        ["hidden", hiddenKey],
      ]),
    })!;
    expect(assignments.map(({ orderKey }) => orderKey)).not.toContain(hiddenKey);
  });

  it.each([
    { from: "settled", undo: "unsettle" },
    { from: "pinned", undo: "unpin" },
  ] as const)(
    "moves a $from thread to the bottom of a newest-last Active list",
    ({ from, undo }) => {
      const plan = planThreadDrop(
        planSidebarThreadDrop,
        { newestLast: true, sinksUnarranged: true },
        () =>
          new Map([
            ["a-plain", "j"],
            ["older", null],
          ]),
        {
          activeKey: "moved",
          activeSection: from,
          target: {
            section: "active",
            pinnedOrder: [],
            activeOrder: ["a-plain", "older", "moved"],
          },
          reorderableKeys: new Set(["a-plain", "older", "moved"]),
          pinnedOrder: from === "pinned" ? ["moved"] : [],
          pinnedKeysById: new Map(from === "pinned" ? [["moved", "m"]] : []),
          activeOrder: ["a-plain", "older"],
          activeKeysById: new Map(),
        },
      );
      expect(plan.kind).toBe("move-active");
      if (plan.kind !== "move-active") return;
      expect(plan[undo]).toBe(true);
      expect(plan.assignments.map(({ id }) => id).toSorted()).toEqual(["moved", "older"]);
    },
  );
});
