import {
  pinOrderKeyBetween,
  planPinnedReorder,
  sortActiveThreadsByOrderKey,
} from "@t3tools/client-runtime/state/thread-sort";
import type { ReactNode } from "react";

import type { planSidebarThreadDrop } from "../components/Sidebar.logic";
import { forkFlags } from "./flags";

// This fork lists Active threads oldest first, so a new thread lands at the bottom. It shows the
// stored order (newest first) in reverse instead of storing another one, so a manual arrangement
// means the same order in every client, mirrored here.

/** How the sidebar draws Active: in upstream's stored order, or newest last. */
export interface ActiveListing {
  readonly newestLast: boolean;
  /** Newest last, with the threads no drag has arranged kept together at the bottom. */
  readonly sinksUnarranged: boolean;
}

type ActiveThread = Parameters<typeof sortActiveThreadsByOrderKey>[0][number] & {
  readonly group?: unknown;
};

/** Orders the Active threads as the sidebar lists them. */
export function listActiveThreads<T extends ActiveThread>(
  threads: readonly T[],
  options: { readonly sortActiveBySend: boolean; readonly workingShelfEnabled: boolean },
): { readonly activeThreads: readonly T[]; readonly activeListing: ActiveListing } {
  // Folders preview each project's latest threads and keep them first. A thread group lists at
  // its first member, above the ungrouped threads, which a mirrored list would break: Active keeps
  // the stored order while it lists one.
  const newestLast =
    forkFlags.activeNewestLast &&
    !options.sortActiveBySend &&
    !threads.some((thread) => thread.group);
  // With Working on, Active is sorted by return, and a thread that returns lands at the bottom
  // already.
  const sinksUnarranged = newestLast && !options.workingShelfEnabled;
  const stored = sinksUnarranged ? sortActiveForNewestLast(threads) : threads;
  return {
    activeThreads: newestLast ? stored.toReversed() : stored,
    activeListing: { newestLast, sinksUnarranged },
  };
}

/** Drafts wait where their thread will land: above Active, or below it, newest last too. */
export function listDrafts<T>(draftIds: readonly T[], listing: ActiveListing): readonly T[] {
  return listing.newestLast ? draftIds.toReversed() : draftIds;
}

/** Row keys in drawn order, for jumps and traversal: the drafts sit after the first threads. */
export function orderSidebarRowKeys(input: {
  readonly draftRowKeys: readonly string[];
  readonly orderedThreadKeys: readonly string[];
  readonly threadsBeforeDrafts: number;
}): string[] {
  const { draftRowKeys, orderedThreadKeys, threadsBeforeDrafts } = input;
  return [
    ...orderedThreadKeys.slice(0, threadsBeforeDrafts),
    ...draftRowKeys,
    ...orderedThreadKeys.slice(threadsBeforeDrafts),
  ];
}

/**
 * The sidebar's rows with the draft block (the first row) moved below the Active rows when they are
 * newest last, so a draft waits where its thread lands. `end`: the row count up to there.
 */
export function placeDraftRow(
  rows: ReactNode[],
  listing: ActiveListing,
  end: number | undefined,
): ReactNode[] {
  if (!listing.newestLast) return rows;
  const [drafts, ...rest] = rows;
  rest.splice((end ?? rows.length) - 1, 0, drafts);
  return rest;
}

/** Whether a sidebar marker starts a section listed below Active. */
export const startsBelowActive = (item: { readonly kind: string; readonly marker?: string }) =>
  item.kind === "marker" &&
  (item.marker === "working-header" ||
    item.marker === "snoozed-header" ||
    item.marker === "settled-header");

/**
 * Stored order of a newest-last Active list: threads nobody arranged first, newest first, then the
 * arranged ones by key. Shown reversed, a new thread always lands at the bottom, whatever keys
 * earlier moves wrote, and arranged threads stay above in their order.
 */
export function sortActiveForNewestLast<
  T extends Parameters<typeof sortActiveThreadsByOrderKey>[0][number],
>(threads: readonly T[]): T[] {
  const sorted = sortActiveThreadsByOrderKey(threads);
  return [
    ...sorted.filter((thread) => thread.activeOrderKey == null),
    ...sorted.filter((thread) => thread.activeOrderKey != null),
  ];
}

/**
 * Keys for a move in a newest-last Active list (`sortActiveForNewestLast`). Every row from the top
 * down to the moved row, or to the lowest arranged row, ends up arranged; the unarranged rows
 * below stay where new threads land. An unarranged row that cannot be written (its server is
 * offline) stays unarranged and sinks below the moved row. Null when the moved row cannot be.
 */
export function planNewestLastActiveMove(input: {
  /** The rows as shown after the move, top first. */
  readonly shown: readonly string[];
  readonly movedId: string;
  /** Stored keys, hidden rows included, so new keys avoid them. */
  readonly arrangedKeysById: ReadonlyMap<string, string | null | undefined>;
  readonly writable?: ReadonlySet<string> | undefined;
}): ReadonlyArray<{ readonly id: string; readonly orderKey: string }> | null {
  const { shown, movedId, arrangedKeysById, writable } = input;
  const keyOf = (id: string) => (id === movedId ? null : (arrangedKeysById.get(id) ?? null));
  const movedIndex = shown.indexOf(movedId);
  if (movedIndex === -1) return [];
  let cut = movedIndex;
  shown.forEach((id, index) => {
    if (keyOf(id) !== null) cut = Math.max(cut, index);
  });
  if (writable && !writable.has(movedId)) return null;
  const stored = shown
    .slice(0, cut + 1)
    .toReversed()
    .filter((id) => !writable || keyOf(id) !== null || writable.has(id));
  const inBlock = new Set(stored);
  const reserved = new Set(
    [...arrangedKeysById].flatMap(([id, key]) => (!inBlock.has(id) && key != null ? [key] : [])),
  );
  const assignments: Array<{ id: string; orderKey: string }> = [];
  let low: string | null = null;
  for (let index = 0; index < stored.length; index += 1) {
    const id = stored[index]!;
    const own = keyOf(id);
    if (own !== null) {
      low = own;
      continue;
    }
    const high =
      stored
        .slice(index + 1)
        .map(keyOf)
        .find((key) => key !== null) ?? null;
    let key = pinOrderKeyBetween(low, high);
    while (key !== null && reserved.has(key)) key = pinOrderKeyBetween(key, high);
    // Corrupt or out-of-order keys leave no room; the whole block gets fresh keys instead.
    if (key === null) {
      if (writable && stored.some((rowId) => !writable.has(rowId))) return null;
      const hidden = [...arrangedKeysById].filter(([rowId]) => !inBlock.has(rowId));
      return planPinnedReorder({ orderedIds: stored, keysById: new Map(hidden), movedId });
    }
    assignments.push({ id, orderKey: key });
    low = key;
  }
  return assignments;
}

type PlanDrop = typeof planSidebarThreadDrop;
type DropInput = Parameters<PlanDrop>[0];

/**
 * `planDrop` (upstream's `planSidebarThreadDrop`) for the rows as this fork draws them. Drops
 * outside Active are upstream's. `arrangedKeysById`: the stored Active keys of every thread, hidden
 * ones included, before derived ones fill the gaps.
 */
export function planThreadDrop(
  planDrop: PlanDrop,
  listing: ActiveListing,
  arrangedKeysById: () => ReadonlyMap<string, string | null>,
  input: DropInput,
): ReturnType<PlanDrop> {
  const { target, activeKey, activeSection } = input;
  if (!listing.newestLast || target.section !== "active") return planDrop(input);
  // Upstream plans on the stored order, which is the drawn one reversed.
  if (!listing.sinksUnarranged) {
    const plan = planDrop({
      ...input,
      activeOrder: input.activeOrder.toReversed(),
      target: {
        ...target,
        activeOrder: target.activeOrder.toReversed(),
        ...(target.bounds && {
          bounds: { before: target.bounds.after, after: target.bounds.before },
        }),
      },
    });
    return plan.kind === "move-active" ? { ...plan, order: target.activeOrder } : plan;
  }
  const { activePinned = activeSection === "pinned", activeSettled = activeSection === "settled" } =
    input;
  const order = target.activeOrder;
  if (
    activeSection === "working" ||
    target.stays ||
    (input.supportsSettlement === false && activeSettled) ||
    (activeSection === "active" &&
      target.heir === undefined &&
      order.length === input.activeOrder.length &&
      order.every((key, index) => key === input.activeOrder[index]))
  ) {
    return { kind: "none" };
  }
  const assignments = planNewestLastActiveMove({
    shown: order,
    movedId: activeKey,
    arrangedKeysById: arrangedKeysById(),
    writable: input.reorderableKeys,
  });
  if (assignments === null) return { kind: "none" };
  return {
    kind: "move-active",
    order,
    assignments,
    unpin: activePinned,
    unsettle: activeSettled,
    unsnooze: activeSection === "snoozed",
  };
}
