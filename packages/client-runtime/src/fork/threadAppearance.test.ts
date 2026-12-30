import { CommandId, EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
} from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "@effect/vitest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";

import {
  AVAILABLE_CONNECTION_STATE,
  PrimaryConnectionTarget,
  type PreparedConnection,
  type SupervisorConnectionState,
} from "../connection/model.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import { updateThreadMetadata } from "../operations/commands.ts";
import type { WsRpcProtocolClient } from "../rpc/protocol.ts";
import * as RpcSession from "../rpc/session.ts";
import { presentThreadShell } from "../state/models.ts";
import { v2ThreadShell } from "../state/orchestrationV2TestFixtures.ts";

const environmentId = EnvironmentId.make("environment-1");

const layerTestRandom = Layer.succeed(
  SecureRandom.SecureRandom,
  SecureRandom.make((size) => new Uint8Array(size)),
);

const makeSupervisor = Effect.fn("TestThreadAppearance.makeSupervisor")(function* (
  commands: OrchestrationV2Command[],
) {
  const client = {
    [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command: OrchestrationV2Command) =>
      Effect.sync(() => ({ sequence: commands.push(command) })),
  } as unknown as WsRpcProtocolClient;
  const state: SupervisorConnectionState = {
    ...AVAILABLE_CONNECTION_STATE,
    desired: true,
    phase: "connected",
  };
  const session: RpcSession.RpcSession = {
    client,
    initialConfig: Effect.succeed({ environment: { capabilities: {} } } as never),
    subscribeServerConfig: (input = {}) => client.subscribeServerConfig(input),
    ready: Effect.void,
    probe: Effect.void,
    inboundFrames: Effect.succeed(0),
    awaitingReply: Effect.succeed(false),
    closed: Effect.never,
  };
  return EnvironmentSupervisor.EnvironmentSupervisor.of({
    target: new PrimaryConnectionTarget({
      environmentId,
      label: "Test environment",
      httpBaseUrl: "https://environment.example.test",
      wsBaseUrl: "wss://environment.example.test",
    }),
    state: yield* SubscriptionRef.make(state),
    session: yield* SubscriptionRef.make(Option.some(session)),
    prepared: yield* SubscriptionRef.make(Option.none<PreparedConnection>()),
    connect: Effect.void,
    disconnect: Effect.void,
    retryNow: Effect.void,
  } satisfies EnvironmentSupervisor.EnvironmentSupervisor["Service"]);
});

describe("thread appearance", () => {
  it.effect("sends an update that only changes the appearance, including a reset", () =>
    Effect.gen(function* () {
      const commands: OrchestrationV2Command[] = [];
      const supervisor = yield* makeSupervisor(commands);
      const threadId = ThreadId.make("thread-1");
      for (const [commandId, appearance] of [
        ["color", { color: "rose" }],
        ["reset", null],
      ] as const) {
        yield* updateThreadMetadata({
          commandId: CommandId.make(commandId),
          threadId,
          appearance,
        }).pipe(Effect.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor));
      }

      expect(commands).toEqual([
        {
          type: "thread.metadata.update",
          commandId: "color",
          threadId,
          appearance: { color: "rose" },
        },
        { type: "thread.metadata.update", commandId: "reset", threadId, appearance: null },
      ]);
    }).pipe(Effect.provide(layerTestRandom)),
  );

  it("passes a thread's appearance through, and leaves it out when there is none", () => {
    const appearance = {
      icon: { kind: "monogram", text: "AB", color: "rose" },
      color: "rose",
    } as const;
    expect(presentThreadShell(environmentId, { ...v2ThreadShell, appearance }).appearance).toEqual(
      appearance,
    );
    expect(presentThreadShell(environmentId, v2ThreadShell)).not.toHaveProperty("appearance");
  });
});
