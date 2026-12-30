import {
  ThreadNoteError,
  type ThreadNoteReadInput,
  type ThreadNoteReadResult,
  type ThreadNoteWriteInput,
} from "@t3tools/contracts/fork/threadNotes";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";

/**
 * This fork's private thread notes: one Markdown file per thread under `<base dir>/fork`, outside
 * the app's own data, so the database stays the release's and the files open in any editor. A dev
 * server keeps its own folder beside its own state, as its database holds the same thread ids.
 */
export class ThreadNotes extends Context.Service<
  ThreadNotes,
  {
    /** Notes never written read as empty. */
    readonly read: (
      input: ThreadNoteReadInput,
    ) => Effect.Effect<ThreadNoteReadResult, ThreadNoteError>;
    /** Text that is only whitespace removes the file. */
    readonly write: (input: ThreadNoteWriteInput) => Effect.Effect<void, ThreadNoteError>;
  }
>()("t3/fork/ThreadNotes") {}

// Encoded, so no id names a path outside the folder; the ".md" suffix keeps "." and ".." plain
// names. Null when the id has no UTF-8 form (a lone surrogate) or encodes too long.
const encodedFileName = (threadId: string): string | null => {
  try {
    const encoded = encodeURIComponent(threadId).replaceAll("*", "%2A");
    return encoded.length <= 200 ? encoded : null;
  } catch {
    return null;
  }
};

// Every UTF-16 code unit as four hex digits, so even ids with lone surrogates hash apart.
const codeUnits = (threadId: string) =>
  new TextEncoder().encode(
    Array.from({ length: threadId.length }, (_, index) =>
      threadId.charCodeAt(index).toString(16).padStart(4, "0"),
    ).join(""),
  );

const make = Effect.gen(function* () {
  const { baseDir, stateDir } = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Effect.service(Digest.Digest).pipe(Effect.provide(Digest.layerWebCrypto));
  const stateName = path.basename(stateDir);
  const directory =
    stateName === "userdata"
      ? path.join(baseDir, "fork", "thread-notes")
      : path.join(baseDir, "fork", stateName, "thread-notes");

  // An id without a file name of its own is hashed; "#" never appears in an encoded id.
  const notePath = Effect.fn("ThreadNotes.notePath")(function* (threadId: string) {
    const encoded = encodedFileName(threadId);
    if (encoded !== null) return path.join(directory, `${encoded}.md`);
    const hash = yield* digest.digest(Digest.sha256, codeUnits(threadId)).pipe(Effect.orDie);
    return path.join(directory, `#sha256-${Hex.encode(hash)}.md`);
  });

  const read = Effect.fn("ThreadNotes.read")(function* ({ threadId }: ThreadNoteReadInput) {
    yield* Effect.annotateCurrentSpan("threadId", threadId);
    const file = yield* notePath(threadId);
    const text = yield* fileSystem.readFileString(file).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(""),
      ),
      Effect.mapError((cause) => new ThreadNoteError({ operation: "read", threadId, cause })),
    );
    return { text };
  });

  const write = Effect.fn("ThreadNotes.write")(function* ({
    threadId,
    text,
  }: ThreadNoteWriteInput) {
    yield* Effect.annotateCurrentSpan("threadId", threadId);
    const file = yield* notePath(threadId);
    yield* (
      text.trim() === ""
        ? fileSystem.remove(file, { force: true })
        : writeFileStringAtomically({ filePath: file, contents: text }).pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.provideService(Path.Path, path),
          )
    ).pipe(
      Effect.mapError((cause) => new ThreadNoteError({ operation: "write", threadId, cause })),
    );
  });

  return ThreadNotes.of({ read, write });
});

export const layer = Layer.effect(ThreadNotes, make);
