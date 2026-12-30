import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { OrchestrationV2ThreadShellJson } from "../orchestrationV2.ts";

describe("thread appearance", () => {
  it("reads a thread whose appearance this build cannot read, without it", () => {
    const shell = {
      id: "thread-test",
      projectId: "project-test",
      title: "Thread",
      providerInstanceId: "codex",
      modelSelection: { instanceId: "codex", model: "gpt-5.4" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: { rootThreadId: "thread-test", parentThreadId: null, relationshipToParent: null },
      forkedFrom: null,
      createdBy: "user",
      creationSource: "mobile",
      latestRunId: null,
      activeRunId: null,
      status: "idle",
      pendingRuntimeRequest: null,
      latestVisibleMessage: null,
      latestUserMessageAt: null,
      hasActionableProposedPlan: false,
      itemCount: 0,
      visibleItemCount: 0,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      deletedAt: null,
    };
    const decode = Schema.decodeUnknownSync(OrchestrationV2ThreadShellJson);
    const appearance = { icon: { kind: "lucide", name: "rocket", color: "rose" }, color: "rose" };
    expect(decode(shell).appearance).toBeUndefined();
    expect(decode({ ...shell, appearance }).appearance).toEqual(appearance);
    expect(decode({ ...shell, appearance: { color: "chartreuse" } }).appearance).toBeNull();
    expect(
      decode({ ...shell, appearance: { icon: { kind: "sticker", id: "x" }, color: "rose" } })
        .appearance,
    ).toEqual({ icon: null, color: "rose" });
  });
});
