import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";

import { createThreadNotes } from "../components/chat/threadNotesStore";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";

const readThreadNote = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:thread-notes:read",
  tag: WS_METHODS.threadNotesRead,
});

const writeThreadNote = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:thread-notes:write",
  tag: WS_METHODS.threadNotesWrite,
});

/** Whether this session may change notes on an environment. */
export const threadNotesWritableAtom = writeThreadNote.permissionAtom;

// The notes panel shows read and save failures itself.
export const threadNotes = createThreadNotes({
  debounceMs: 500,
  read: ({ environmentId, threadId }) =>
    runAtomCommand(
      appAtomRegistry,
      readThreadNote,
      { environmentId, input: { threadId } },
      { reportFailure: false },
    ),
  write: ({ environmentId, threadId }, text) =>
    runAtomCommand(
      appAtomRegistry,
      writeThreadNote,
      { environmentId, input: { threadId, text } },
      { reportFailure: false },
    ),
});
