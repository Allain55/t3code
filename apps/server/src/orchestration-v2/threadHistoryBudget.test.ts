import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { EventId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { vi } from "vite-plus/test";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import {
  isThreadHistoryUserTurn,
  THREAD_HISTORY_PAGE_POLICY,
  THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
} from "./threadHistoryPaging.ts";
import { buildBoundedThreadStreamSnapshot } from "./ThreadStream.ts";

// The test setup gives every other test upstream's budget (upstreamHistoryBudget.setup.ts).
vi.unmock("./threadHistoryBudget.ts");

const layerTest = Layer.mergeAll(
  ProjectionStore.layer.pipe(
    Layer.provide(NodeCrypto.layerDigest),
    Layer.provideMerge(SqlitePersistence.layerMemory),
  ),
  SqlitePersistence.layerMemory,
);
const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.4",
} satisfies ModelSelection;
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const PROMPTS = 10;
// More rows and bytes than upstream's budget holds for 8 prompts; under 150 commands, none fold.
const COMMANDS_PER_PROMPT = 120;
// The wire omits command output, so the bytes ride on long commands.
const SCRIPT = "x".repeat(1_000);

it.effect("a thread opens with its newest 8 tool-heavy prompts whole", () =>
  Effect.gen(function* () {
    const store = yield* ProjectionStore.ProjectionStoreV2;
    const sql = yield* SqlClient.SqlClient;
    const now = yield* DateTime.now;
    const nowIso = DateTime.formatIso(now);
    const threadId = ThreadId.make("thread:history-budget");
    yield* store.apply({
      id: EventId.make("event:history-budget:thread"),
      type: "thread.created",
      threadId,
      occurredAt: now,
      payload: {
        createdBy: "user",
        creationSource: "web",
        id: threadId,
        projectId: ProjectId.make("project:history-budget"),
        title: "History budget",
        providerInstanceId: modelSelection.instanceId,
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        activeProviderThreadId: null,
        lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
        forkedFrom: null,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        settledOverride: null,
        settledAt: null,
        lastVisitedAt: null,
        deletedAt: null,
      },
    });

    let ordinal = 0;
    for (let prompt = 1; prompt <= PROMPTS; prompt += 1) {
      const runId = `run:history-budget:${prompt}`;
      yield* sql`
        INSERT INTO orchestration_v2_projection_runs (
          run_id, thread_id, ordinal, provider, provider_thread_id, status,
          requested_at, completed_at, payload_json
        ) VALUES (
          ${runId}, ${threadId}, ${prompt}, 'codex', NULL, 'completed', ${nowIso}, ${nowIso},
          ${encodeJson({
            id: runId,
            threadId,
            ordinal: prompt,
            providerInstanceId: modelSelection.instanceId,
            modelSelection,
            providerThreadId: null,
            userMessageId: `message:history-budget:${prompt}`,
            rootNodeId: `node:history-budget:${prompt}`,
            activeAttemptId: null,
            status: "completed",
            requestedAt: nowIso,
            startedAt: nowIso,
            completedAt: nowIso,
            checkpointId: null,
            contextHandoffId: null,
          })}
        )
      `;
      for (let step = 0; step <= COMMANDS_PER_PROMPT; step += 1) {
        ordinal += 1;
        const id = `turn-item:history-budget:${ordinal}`;
        const message = step === 0;
        yield* sql`
          INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, run_id, node_id, provider_thread_id, provider_turn_id,
            parent_item_id, ordinal, type, status, updated_at, payload_json
          ) VALUES (
            ${id}, ${threadId}, ${runId}, NULL, NULL, NULL, NULL, ${ordinal},
            ${message ? "user_message" : "command_execution"}, 'completed', ${nowIso},
            ${encodeJson({
              id,
              threadId,
              runId,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal,
              status: "completed",
              title: null,
              startedAt: nowIso,
              completedAt: nowIso,
              updatedAt: nowIso,
              ...(message
                ? {
                    type: "user_message",
                    createdBy: "user",
                    creationSource: "web",
                    messageId: `message:history-budget:${prompt}`,
                    inputIntent: "turn_start",
                    text: `Prompt ${prompt}`,
                    attachments: [],
                  }
                : {
                    type: "command_execution",
                    title: `command ${ordinal}`,
                    input: `echo ${ordinal} ${SCRIPT}`,
                    output: "ok",
                    exitCode: 0,
                  }),
            })}
          )
        `;
      }
    }

    // What a client gets when it opens the thread (ws.ts, subscribeOrchestrationV2Thread).
    const snapshot = yield* store.getThreadSnapshotWindow(threadId, {
      rowLimit: THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
      deferWork: true,
      userTurnLimit: THREAD_HISTORY_PAGE_POLICY.maxUserTurns,
    });
    const opened = buildBoundedThreadStreamSnapshot({
      ...snapshot,
      compactTurnItems: true,
      dedupeBodies: true,
      compactIds: true,
    });
    const visible = opened.projection.visibleTurnItems;
    const prompts = visible.filter((row) => isThreadHistoryUserTurn(row.item));
    assert.deepEqual(
      prompts.map((row) => ("text" in row.item ? row.item.text : null)),
      Array.from({ length: 8 }, (_, index) => `Prompt ${PROMPTS - 7 + index}`),
    );
    assert.lengthOf(visible, 8 * (COMMANDS_PER_PROMPT + 1));
    assert.isTrue(opened.hasMoreHistory);

    // Load earlier still brings the rest.
    assert.isNotNull(opened.historyCursor);
    const older = yield* store.getThreadHistoryPage(
      threadId,
      opened.historyCursor!,
      undefined,
      undefined,
      "deferred",
    );
    assert.deepEqual(
      older.items
        .filter((row) => isThreadHistoryUserTurn(row.item))
        .map((row) => ("text" in row.item ? row.item.text : null)),
      ["Prompt 1", "Prompt 2"],
    );
    assert.lengthOf(older.items, 2 * (COMMANDS_PER_PROMPT + 1));
    assert.isFalse(older.hasMoreHistory);
  }).pipe(Effect.provide(layerTest)),
);
