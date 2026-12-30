import { FORK_WS_METHODS } from "@t3tools/contracts/fork/rpc";
import type { OpenUrlInput } from "@t3tools/contracts/fork/rpc";
import type {
  ThreadNoteReadInput,
  ThreadNoteWriteInput,
} from "@t3tools/contracts/fork/threadNotes";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as OpenLink from "./OpenLink.ts";
import * as ThreadNotes from "./ThreadNotes.ts";

// The services this fork adds and the RPCs they answer; server.ts and ws.ts plug these in whole.

export const layer = Layer.merge(ThreadNotes.layer, OpenLink.layer);

export const rpcHandlers = Effect.gen(function* () {
  const threadNotes = yield* ThreadNotes.ThreadNotes;
  const links = yield* OpenLink.OpenLink;
  return {
    // Normalized, so the opener gets the URL the schema checked, without stray control characters.
    [FORK_WS_METHODS.shellOpenUrl]: (input: OpenUrlInput) =>
      links.openLink(new URL(input.url).href),
    [FORK_WS_METHODS.threadNotesRead]: (input: ThreadNoteReadInput) => threadNotes.read(input),
    [FORK_WS_METHODS.threadNotesWrite]: (input: ThreadNoteWriteInput) => threadNotes.write(input),
  };
});
