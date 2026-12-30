import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import { resolveSidebarFolderDot, resolveThreadStatusPill } from "../components/Sidebar.logic";
import { makeThreadFixture } from "../test-fixtures";
import type { SidebarThreadSummary } from "../types";
import { withSideChatPill } from "./sideChatStatus";

const runtime = {
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: "Codex",
  lastError: null,
  updatedAt: "2026-03-09T10:00:00.000Z",
};
const completedRun = {
  ...makeThreadFixture().latestRun,
  runId: "run" as never,
  status: "completed" as const,
  requestedAt: "2026-03-09T10:00:00.000Z",
  startedAt: "2026-03-09T10:00:00.000Z",
  completedAt: "2026-03-09T10:05:00.000Z",
  assistantMessageId: null,
};

describe("the status pill", () => {
  const pillOf = (thread: SidebarThreadSummary) =>
    withSideChatPill(thread, resolveThreadStatusPill({ thread }));

  it("shows a finished thread's working side chats until the thread needs the user", () => {
    const finished: SidebarThreadSummary = {
      ...makeThreadFixture({ runtime: null, latestRun: completedRun }),
      lastVisitedAt: "2026-03-09T10:04:00.000Z",
      workingSideChats: { count: 2, startedAt: null },
    };
    expect(resolveThreadListStatus(finished)).toBe("ready");
    const pill = pillOf(finished);
    expect(pill?.pulse).toBe(true);
    expect(mSource(pill!.label)).toBe("2 side chats");
    expect(pillOf({ ...finished, hasPendingUserInput: true })?.label).toBe("Awaiting Input");
    expect(pillOf({ ...finished, runtime })?.label).toBe("Working");
    const { workingSideChats: _none, ...done } = finished;
    expect(pillOf(done)?.label).toBe("Completed");
    // Cached side chat work goes stale like cached runs while the connection is lost.
    const reconnecting = { ...finished, connectionPhase: "reconnecting" as const };
    expect(resolveThreadListStatus(reconnecting)).toBe("reconnecting");
    expect(pillOf(reconnecting)?.label).toBe("Reconnecting");
    // A failure is settled state: it still reads Failed.
    const failed = { ...reconnecting, runtime: { ...runtime, status: "failed" as const } };
    expect(resolveThreadListStatus(failed)).toBe("failed");
  });
});

describe("a folder's dot", () => {
  const resolveDot = (threads: ReadonlyArray<object>) => resolveSidebarFolderDot(threads as never);

  it("flags the most urgent hidden thread and stays quiet otherwise", () => {
    const idle = {
      hasActionableProposedPlan: false,
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      interactionMode: "default" as const,
      latestRun: completedRun,
      lastVisitedAt: "2026-03-09T10:06:00.000Z",
      runtime: null,
    };
    const working = { ...idle, runtime };
    const unread = { ...idle, lastVisitedAt: "2026-03-09T10:04:00.000Z" };
    const limited = {
      ...idle,
      runtime: { ...runtime, status: "failed" as const, lastErrorClass: "usage_limit" as const },
    };

    expect(resolveDot([idle])).toBeNull();
    // A waiting thread lights the working dot, as its row reads Waiting, even with an unread
    // completion.
    expect(resolveDot([{ ...unread, runtime: { ...runtime, status: "idle" as const } }])).toBe(
      "working",
    );
    expect(resolveDot([idle, working])).toBe("working");
    // Working outranks an unread completion, so the folder stays blue while anything works.
    expect(resolveDot([working, unread])).toBe("working");
    expect(resolveDot([unread, limited])).toBe("attention");

    // Working side chats take Done's place, as on the row.
    const workingSideChats = { count: 1, startedAt: null };
    expect(resolveDot([idle, { ...idle, workingSideChats }])).toBe("working");
    expect(resolveDot([{ ...unread, workingSideChats }])).toBe("working");
    expect(resolveDot([{ ...idle, workingSideChats }, unread])).toBe("working");
    expect(resolveDot([{ ...limited, workingSideChats }])).toBe("attention");
    // A thread waiting on its own work is blue too, with or without its side chats.
    const waiting = { ...idle, runtime: { ...runtime, status: "idle" as const } };
    expect(resolveDot([waiting])).toBe("working");
    expect(resolveDot([{ ...waiting, workingSideChats }])).toBe("working");
    // A plan waiting for the user keeps its Done, so the dot stays unread.
    const planReady = {
      ...unread,
      interactionMode: "plan" as const,
      hasActionableProposedPlan: true,
      workingSideChats,
    };
    expect(resolveDot([planReady])).toBe("unread");
    // An offline row reads Offline, so its cached side chats light no dot.
    expect(
      resolveDot([{ ...idle, workingSideChats, connectionPhase: "offline" as const }]),
    ).toBeNull();
  });
});
