import * as Schema from "effect/Schema";

import { ThreadId } from "../baseSchemas.ts";

// A thread's private notes, kept by the server that owns the thread and never sent to an agent.

/** Notes are short jottings; the cap keeps one save message small. */
export const THREAD_NOTE_MAX_LENGTH = 100_000;

// Thread ids are short; the cap bounds the note's file name.
const NoteThreadId = ThreadId.check(Schema.isMaxLength(200));

export const ThreadNoteReadInput = Schema.Struct({ threadId: NoteThreadId });
export type ThreadNoteReadInput = typeof ThreadNoteReadInput.Type;

export const ThreadNoteReadResult = Schema.Struct({ text: Schema.String });
export type ThreadNoteReadResult = typeof ThreadNoteReadResult.Type;

/** Empty text deletes the note. */
export const ThreadNoteWriteInput = Schema.Struct({
  threadId: NoteThreadId,
  text: Schema.String.check(Schema.isMaxLength(THREAD_NOTE_MAX_LENGTH)),
});
export type ThreadNoteWriteInput = typeof ThreadNoteWriteInput.Type;

export class ThreadNoteError extends Schema.TaggedError<ThreadNoteError>()("ThreadNoteError", {
  operation: Schema.Literals(["read", "write"]),
  threadId: ThreadId,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Could not ${this.operation} the notes of thread ${this.threadId}`;
  }
}
