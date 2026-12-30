import { FORK_WS_METHODS } from "@t3tools/contracts/fork/rpc";
import type { OpenUrlInput } from "@t3tools/contracts/fork/rpc";
import * as Effect from "effect/Effect";

import * as OpenLink from "./OpenLink.ts";

// The services this fork adds and the RPCs they answer; server.ts and ws.ts plug these in whole.

export const layer = OpenLink.layer;

export const rpcHandlers = Effect.gen(function* () {
  const links = yield* OpenLink.OpenLink;
  return {
    // Normalized, so the opener gets the URL the schema checked, without stray control characters.
    [FORK_WS_METHODS.shellOpenUrl]: (input: OpenUrlInput) =>
      links.openLink(new URL(input.url).href),
  };
});
