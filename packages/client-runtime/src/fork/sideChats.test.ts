import { EnvironmentId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadFamily,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it } from "vite-plus/test";

import { PrimaryConnectionTarget } from "../connection/model.ts";
import type { EnvironmentConnectionPhase } from "../connection/presentation.ts";
import { v2Now, v2ShellSnapshot, v2ThreadShell } from "../state/orchestrationV2TestFixtures.ts";
import type { EnvironmentShellState } from "../state/shell.ts";
import { isThreadWorking } from "../state/threadInbox.ts";
import { createEnvironmentThreadShellAtoms } from "../state/threadShell.ts";
import { showsWorkingSideChats } from "./sideChatRollup.ts";

const environmentId = EnvironmentId.make("environment-v2");

function makeHarness(environmentIds: ReadonlyArray<EnvironmentId> = [environmentId]) {
  const connectionPhaseAtom = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<EnvironmentConnectionPhase>("connected"),
  );
  const snapshotAtom = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<OrchestrationV2ShellSnapshot | null>(v2ShellSnapshot),
  );
  const shellStateAtom = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<Pick<EnvironmentShellState, "status" | "removedAt">>({
      status: "live",
      removedAt: new Map(),
    }),
  );
  const familyAtom = Atom.family((_key: string) =>
    Atom.make<AsyncResult.AsyncResult<OrchestrationV2ThreadFamily, unknown>>(AsyncResult.initial()),
  );
  const threadFamilyAtom = (familyEnvironmentId: EnvironmentId, threadId: ThreadId) =>
    familyAtom(JSON.stringify([familyEnvironmentId, threadId]));
  const threadGroupsEnabledAtom = Atom.family((_environmentId: EnvironmentId) => Atom.make(true));
  const catalogValueAtom = Atom.make({
    isReady: true,
    entries: new Map(
      environmentIds.map((id) => [
        id,
        {
          target: new PrimaryConnectionTarget({
            environmentId: id,
            label: "Environment",
            httpBaseUrl: "https://example.test",
            wsBaseUrl: "wss://example.test",
          }),
          profile: Option.none(),
          enabled: true,
        },
      ]),
    ),
  });
  return {
    registry: AtomRegistry.make(),
    snapshotAtom,
    threads: createEnvironmentThreadShellAtoms({
      catalogValueAtom,
      snapshotAtom,
      connectionPhaseAtom,
      shellStateAtom,
      threadFamilyAtom,
      hiddenThreadTagsAtom: () => Atom.make(null),
      threadGroupsEnabledAtom,
    }),
  };
}

function thread(id: string, working: boolean) {
  return {
    id: ThreadId.make(id),
    environmentId,
    createdAt: "2026-06-01T00:00:00.000Z",
    unsettledAt: null,
    latestRun: null,
    hasActionableProposedPlan: false,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    interactionMode: "default" as const,
    runtime: working
      ? {
          status: "running" as const,
          activeRunId: null,
          providerInstanceId: ProviderInstanceId.make("codex"),
          providerName: "Codex",
          lastError: null,
          updatedAt: "2026-06-01T00:00:00.000Z",
        }
      : null,
  };
}

describe("a thread whose side chats work", () => {
  const sideChats = { count: 1, startedAt: "2026-06-01T00:00:00.000Z" };
  const settledRun = (status: "completed" | "failed") => ({
    runId: RunId.make("run"),
    status,
    requestedAt: "2026-06-01T00:00:00.000Z",
    startedAt: "2026-06-01T00:00:00.000Z",
    completedAt: "2026-06-01T00:01:00.000Z",
    assistantMessageId: null,
  });
  const idle = thread("a", false);
  const planReady = {
    ...idle,
    interactionMode: "plan" as const,
    hasActionableProposedPlan: true,
    latestRun: settledRun("completed"),
  };

  // Upstream's input type does not name the side chats the shells carry.
  const working = (row: Parameters<typeof showsWorkingSideChats>[0]) => isThreadWorking(row);

  it("counts a thread whose side chat works, unless the thread needs the user", () => {
    expect(working(idle)).toBe(false);
    expect(working({ ...idle, workingSideChats: sideChats })).toBe(true);
    expect(working({ ...idle, workingSideChats: sideChats, hasPendingUserInput: true })).toBe(
      false,
    );
    expect(
      working({ ...idle, workingSideChats: sideChats, pendingSubagentRequest: "approval" }),
    ).toBe(false);
    expect(working({ ...planReady, workingSideChats: sideChats })).toBe(false);
  });

  it("lets a failed thread leave Working while its side chat still works", () => {
    const failedRun = { ...idle, latestRun: settledRun("failed"), workingSideChats: sideChats };
    expect(isThreadWorking(failedRun)).toBe(false);
    expect(showsWorkingSideChats(failedRun)).toBe(false);
    const runtime = thread("a", true).runtime!;
    const limited = {
      ...idle,
      runtime: { ...runtime, status: "failed" as const, lastError: "Usage limit reached" },
      workingSideChats: sideChats,
    };
    expect(isThreadWorking(limited)).toBe(false);
    expect(showsWorkingSideChats(limited)).toBe(false);
  });

  it("shows side chats as the status only where the thread needs nothing itself", () => {
    expect(showsWorkingSideChats({ ...idle, workingSideChats: sideChats })).toBe(true);
    expect(showsWorkingSideChats(idle)).toBe(false);
    expect(showsWorkingSideChats({ ...planReady, workingSideChats: sideChats })).toBe(false);
  });
});

describe("side chat roll-up", () => {
  it("shows a parent working while its side chats work, until they finish or ask", () => {
    const { registry, threads, snapshotAtom } = makeHarness();
    const root = {
      ...v2ThreadShell,
      latestRunId: RunId.make("root-run"),
      status: "completed" as const,
    };
    const sideChat = {
      ...v2ThreadShell,
      id: ThreadId.make("side-chat"),
      status: "running" as const,
      activityRunStatus: "running" as const,
      latestRunId: RunId.make("side-chat-run"),
      activeRunId: RunId.make("side-chat-run"),
      activityRunStartedAt: DateTime.makeUnsafe("2026-06-01T00:02:00.000Z"),
      lineage: {
        ...v2ThreadShell.lineage,
        parentThreadId: root.id,
        relationshipToParent: "fork" as const,
        sideChat: true,
      },
    };
    const earlier = {
      ...sideChat,
      id: ThreadId.make("side-chat-earlier"),
      activityRunStartedAt: DateTime.makeUnsafe("2026-06-01T00:01:00.000Z"),
    };
    const parentRef = { environmentId, threadId: root.id };
    const parent = threads.threadShellAtom(parentRef);
    const quietList = threads.quietThreadShellsAtom;
    const disposeParent = registry.mount(parent);
    const disposeQuiet = registry.mount(quietList);
    const show = (...children: ReadonlyArray<OrchestrationV2ThreadShell>) =>
      registry.set(snapshotAtom(environmentId), {
        ...v2ShellSnapshot,
        threads: [root, ...children],
      });
    const quietParent = () => registry.get(quietList).find((thread) => thread.id === root.id);

    show();
    expect(registry.get(parent)?.workingSideChats).toBeUndefined();
    expect(isThreadWorking(registry.get(parent)!)).toBe(false);

    show(sideChat);
    expect(registry.get(parent)?.workingSideChats).toEqual({
      count: 1,
      startedAt: "2026-06-01T00:02:00.000Z",
    });
    expect(isThreadWorking(registry.get(parent)!)).toBe(true);
    expect(quietParent()?.workingSideChats?.count).toBe(1);

    // Streaming ticks in the side chat leave the parent's shell alone.
    const working = registry.get(parent);
    show({ ...sideChat, updatedAt: DateTime.makeUnsafe("2026-06-01T00:03:00.000Z"), itemCount: 9 });
    expect(registry.get(parent)).toBe(working);

    show(sideChat, earlier);
    expect(registry.get(parent)?.workingSideChats).toEqual({
      count: 2,
      startedAt: "2026-06-01T00:01:00.000Z",
    });

    // Waiting on commands it awaits is still work.
    const waitingOnCommands = {
      ...sideChat,
      status: "completed" as const,
      activityRunStatus: null,
      activityRunStartedAt: null,
      latestRunCompletedAt: DateTime.makeUnsafe("2026-06-01T00:05:00.000Z"),
      activeRunId: null,
      pendingBackgroundTasks: [
        { taskId: "tests", kind: "command" as const, awaited: true as const },
      ],
    };
    show(waitingOnCommands);
    // It counts from when its run ended, like a row's own Waiting.
    expect(registry.get(parent)?.workingSideChats).toEqual({
      count: 1,
      startedAt: "2026-06-01T00:05:00.000Z",
    });

    // A side chat that asks the user brings the parent out of Working with the request.
    const asking = {
      ...sideChat,
      pendingRuntimeRequest: {
        id: RuntimeRequestId.make("ask"),
        kind: "user_input" as const,
        createdAt: v2Now,
      },
    };
    show(asking);
    expect(registry.get(parent)?.workingSideChats).toBeUndefined();
    expect(registry.get(parent)?.pendingSubagentRequest).toBe("user_input");
    expect(isThreadWorking(registry.get(parent)!)).toBe(false);

    show({ ...sideChat, archivedAt: v2Now });
    expect(registry.get(parent)?.workingSideChats).toBeUndefined();

    show({ ...sideChat, status: "completed" as const, activityRunStatus: null, activeRunId: null });
    expect(registry.get(parent)?.workingSideChats).toBeUndefined();
    expect(isThreadWorking(registry.get(parent)!)).toBe(false);
    expect(quietParent()?.workingSideChats).toBeUndefined();
    disposeQuiet();
    disposeParent();
    registry.dispose();
  });

  it("updates a running parent's quiet shell when its side chats start and stop", () => {
    const { registry, threads, snapshotAtom } = makeHarness();
    const root = {
      ...v2ThreadShell,
      status: "running" as const,
      activityRunStatus: "running" as const,
      latestRunId: RunId.make("root-run"),
      activeRunId: RunId.make("root-run"),
    };
    const sideChat = {
      ...v2ThreadShell,
      id: ThreadId.make("side-chat"),
      status: "running" as const,
      activityRunStatus: "running" as const,
      latestRunId: RunId.make("side-chat-run"),
      activeRunId: RunId.make("side-chat-run"),
      lineage: {
        ...v2ThreadShell.lineage,
        parentThreadId: root.id,
        relationshipToParent: "fork" as const,
        sideChat: true,
      },
    };
    const quiet = threads.quietThreadShellAtom({ environmentId, threadId: root.id });
    const dispose = registry.mount(quiet);
    registry.set(snapshotAtom(environmentId), { ...v2ShellSnapshot, threads: [root] });
    expect(registry.get(quiet)?.workingSideChats).toBeUndefined();
    // Only the roll-up changes; the parent's own shell is the same streaming run.
    registry.set(snapshotAtom(environmentId), { ...v2ShellSnapshot, threads: [root, sideChat] });
    expect(registry.get(quiet)?.workingSideChats?.count).toBe(1);
    registry.set(snapshotAtom(environmentId), { ...v2ShellSnapshot, threads: [root] });
    expect(registry.get(quiet)?.workingSideChats).toBeUndefined();
    dispose();
    registry.dispose();
  });
});
