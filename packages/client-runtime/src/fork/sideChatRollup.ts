import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as Atom from "effect/reactivity/Atom";

import type { EnvironmentConnectionPhase } from "../connection/presentation.ts";
import {
  resolveThreadWorkingStartedAt,
  threadFollowsConnection,
  type EnvironmentThreadShell,
  type PendingSubagentRequest,
} from "../state/models.ts";
import { isThreadWorking } from "../state/threadInbox.ts";
import type { ThreadListStatus } from "../state/threadStatus.ts";
import { sameWorkingSideChats, sideChatsKeepWorking, type WorkingSideChats } from "./sideChats.ts";

type SideChatRow = Parameters<typeof isThreadWorking>[0] & {
  readonly workingSideChats?: WorkingSideChats | undefined;
};

/**
 * Whether a thread shows its working side chats as its status: they keep it working and it needs
 * nothing from the user itself, so they take Done's place.
 */
export function showsWorkingSideChats<T extends SideChatRow>(
  thread: T,
): thread is T & { readonly workingSideChats: WorkingSideChats } {
  return sideChatsKeepWorking(thread) && isThreadWorking(thread);
}

// A failed row reads Failed, and an offline one Offline: its cached side chat work lights no dot.
const OWN_FOLDER_DOT_STATUSES: ReadonlySet<ThreadListStatus> = new Set([
  "failed",
  "connecting",
  "reconnecting",
  "offline",
]);

/**
 * Whether a hidden thread's side chats light its folder's working dot, as its row would show.
 * Folders hold whole thread shells; upstream's input type names only the fields it reads.
 */
export function showsSideChatsInFolderDot(thread: object, status: ThreadListStatus): boolean {
  return !OWN_FOLDER_DOT_STATUSES.has(status) && showsWorkingSideChats(thread as SideChatRow);
}

const NO_SIDE_CHATS: ReadonlyMap<ThreadId, WorkingSideChats> = new Map();

/**
 * What each parent's side chats are working on. Lists hide side chats, so without this their
 * parent reads as finished while one still runs. One that asks the user rolls up as a request.
 */
function workingSideChatsByParent(
  sideChatsByParent: ReadonlyMap<ThreadId, ReadonlyArray<OrchestrationV2ThreadShell>>,
  present: (thread: OrchestrationV2ThreadShell) => EnvironmentThreadShell,
): ReadonlyMap<ThreadId, WorkingSideChats> {
  let byParent: Map<ThreadId, WorkingSideChats> | undefined;
  for (const [parentId, sideChats] of sideChatsByParent) {
    let working: WorkingSideChats | undefined;
    for (const thread of sideChats) {
      if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
      const shell = present(thread);
      if (!isThreadWorking(shell)) continue;
      // Waiting on commands counts from when its run ended, like a row's own Waiting.
      const startedAt =
        resolveThreadWorkingStartedAt(shell) ??
        (shell.runtime?.status === "idle" ? (shell.latestRun?.completedAt ?? null) : null);
      const earlier =
        working === undefined ||
        (startedAt !== null &&
          (working.startedAt === null || Date.parse(startedAt) < Date.parse(working.startedAt)));
      working = {
        count: (working?.count ?? 0) + 1,
        startedAt: earlier ? startedAt : (working?.startedAt ?? null),
      };
    }
    if (working === undefined) continue;
    byParent ??= new Map();
    byParent.set(parentId, working);
  }
  return byParent ?? NO_SIDE_CHATS;
}

type ByEnvironment<A> = (environmentId: EnvironmentId) => Atom.Atom<A>;
type SubagentRequests = ReadonlyMap<ThreadId, PendingSubagentRequest>;
/** Presents one thread row of an environment; `rest` is what upstream passes beyond these. */
type PresentThread<Rest extends ReadonlyArray<unknown>> = (
  environmentId: EnvironmentId,
  thread: OrchestrationV2ThreadShell,
  requests: SubagentRequests,
  connectionPhase: EnvironmentConnectionPhase | undefined,
  ...rest: Rest
) => EnvironmentThreadShell;

/**
 * Rolls side chats up to their parents without touching upstream's many `scopedThread` calls: the
 * request map each call passes carries the environment's working side chats, and the returned
 * `scopedThread` reads them back and adds them to the row.
 */
export function createSideChatRollup<Rest extends ReadonlyArray<unknown>>(input: {
  readonly requestsAtom: ByEnvironment<SubagentRequests>;
  readonly sideChatsByParentAtom: ByEnvironment<
    ReadonlyMap<ThreadId, ReadonlyArray<OrchestrationV2ThreadShell>>
  >;
  readonly connectionPhaseAtom: ByEnvironment<EnvironmentConnectionPhase | undefined>;
  readonly scopedThread: PresentThread<Rest>;
}): {
  readonly pendingSubagentRequestsAtom: ByEnvironment<SubagentRequests>;
  readonly scopedThread: PresentThread<Rest>;
} {
  const sideChatsOf = new WeakMap<SubagentRequests, ReadonlyMap<ThreadId, WorkingSideChats>>();
  const workingSideChatsAtom = Atom.family((environmentId: EnvironmentId) => {
    let previous = NO_SIDE_CHATS;
    return Atom.make((get) => {
      const requests = get(input.requestsAtom(environmentId));
      const connectionPhase = get(input.connectionPhaseAtom(environmentId));
      // The shared shell cache presents only the side chats a tick replaced.
      const next = workingSideChatsByParent(
        get(input.sideChatsByParentAtom(environmentId)),
        (thread) =>
          input.scopedThread(
            environmentId,
            thread,
            requests,
            connectionPhase,
            // Upstream's extra arguments are optional.
            ...([] as unknown as Rest),
          ),
      );
      if (
        previous.size === next.size &&
        [...next].every(([threadId, working]) =>
          sameWorkingSideChats(previous.get(threadId), working),
        )
      ) {
        return previous;
      }
      previous = next;
      return next;
    }).pipe(Atom.withLabel(`environment-working-side-chats:${environmentId}`));
  });
  // One row for each presented row and roll-up, so rows keep their identity between reads.
  const rows = new WeakMap<
    EnvironmentThreadShell,
    {
      working: WorkingSideChats;
      phase: EnvironmentConnectionPhase | undefined;
      row: EnvironmentThreadShell;
    }
  >();
  return {
    pendingSubagentRequestsAtom: Atom.family((environmentId: EnvironmentId) =>
      Atom.make((get) => {
        const requests = get(input.requestsAtom(environmentId));
        const sideChats = get(workingSideChatsAtom(environmentId));
        if (sideChats.size === 0) return requests;
        const carrying: SubagentRequests = new Map(requests);
        sideChatsOf.set(carrying, sideChats);
        return carrying;
      }).pipe(Atom.withLabel(`environment-requests-with-side-chats:${environmentId}`)),
    ),
    scopedThread: (environmentId, thread, requests, connectionPhase, ...rest) => {
      const own = input.scopedThread(environmentId, thread, requests, connectionPhase, ...rest);
      const working = sideChatsOf.get(requests)?.get(thread.id);
      if (working === undefined) return own;
      const cached = rows.get(own);
      if (cached?.phase === connectionPhase && sameWorkingSideChats(cached?.working, working)) {
        return cached!.row;
      }
      const parent = { ...own, workingSideChats: working };
      // Working side chats are cached live state, so their parent follows the connection too.
      const row =
        connectionPhase !== undefined && threadFollowsConnection(parent)
          ? { ...parent, connectionPhase }
          : parent;
      rows.set(own, { working, phase: connectionPhase, row });
      return row;
    },
  };
}
