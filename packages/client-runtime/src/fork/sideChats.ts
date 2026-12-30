import type { ThreadRunSummary, ThreadRuntimeSummary } from "../state/models.ts";

// A side chat has no row of its own, so its parent shows that it works. Leaf module: state/models.ts
// and state/threadInbox.ts import it.

export interface WorkingSideChats {
  readonly count: number;
  /** When the longest-working one started, for the elapsed time. */
  readonly startedAt: string | null;
}

export interface SideChatParent {
  readonly runtime: Pick<ThreadRuntimeSummary, "status" | "lastError"> | null;
  readonly latestRun?: Pick<ThreadRunSummary, "status"> | null | undefined;
  readonly workingSideChats?: WorkingSideChats | undefined;
}

/** The thread's own run failed: that needs the user, whatever its side chats do. */
export function threadOwnRunFailed(thread: Omit<SideChatParent, "workingSideChats">): boolean {
  return (
    thread.runtime?.lastError != null ||
    thread.runtime?.status === "failed" ||
    thread.latestRun?.status === "failed"
  );
}

/** Whether side chats keep a thread working, and its cached state live, by themselves. */
export function sideChatsKeepWorking(thread: SideChatParent): boolean {
  return thread.workingSideChats !== undefined && !threadOwnRunFailed(thread);
}

export const sameWorkingSideChats = (
  left: WorkingSideChats | undefined,
  right: WorkingSideChats | undefined,
) =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.count === right.count &&
    left.startedAt === right.startedAt);
