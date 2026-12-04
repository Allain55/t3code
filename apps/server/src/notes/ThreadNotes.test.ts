import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ThreadNotes from "./ThreadNotes.ts";

const layer = ThreadNotes.layer.pipe(
  Layer.provideMerge(
    ServerConfig.layerTest(process.cwd(), { prefix: "t3code-thread-notes-test-" }),
  ),
  Layer.provideMerge(NodeServices.layer),
);

// A dev server's state sits in `<base dir>/dev` instead of `userdata`.
const devLayer = ThreadNotes.layer.pipe(
  Layer.provideMerge(
    Layer.effect(
      ServerConfig.ServerConfig,
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        const path = yield* Path.Path;
        return { ...config, stateDir: path.join(config.baseDir, "dev") };
      }),
    ).pipe(
      Layer.provide(
        ServerConfig.layerTest(process.cwd(), { prefix: "t3code-thread-notes-dev-test-" }),
      ),
    ),
  ),
  Layer.provideMerge(NodeServices.layer),
);

const threadId = ThreadId.make("55f4edd5-61e7-4e34-92fa-99968ea5c83f");

describe("thread notes", () => {
  it.effect("reads a thread without notes as empty", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      expect(yield* notes.read({ threadId })).toEqual({ text: "" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("keeps a thread's notes as a Markdown file of its own beside the app's data", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      yield* notes.write({ threadId, text: "check relay after\n- [ ] update the docs" });

      expect(yield* notes.read({ threadId })).toEqual({
        text: "check relay after\n- [ ] update the docs",
      });
      const file = path.join(baseDir, "fork", "thread-notes", `${threadId}.md`);
      expect(yield* fileSystem.readFileString(file)).toBe(
        "check relay after\n- [ ] update the docs",
      );
      expect(((yield* fileSystem.stat(file)).mode & 0o777).toString(8)).toBe("600");
      expect(yield* notes.read({ threadId: ThreadId.make("other") })).toEqual({ text: "" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("removes the file when the notes are emptied", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* notes.write({ threadId, text: "idea" });

      yield* notes.write({ threadId, text: " \n\n" });

      expect(yield* notes.read({ threadId })).toEqual({ text: "" });
      expect(
        yield* fileSystem.exists(path.join(baseDir, "fork", "thread-notes", `${threadId}.md`)),
      ).toBe(false);
      // Emptying notes that were never written is not an error.
      yield* notes.write({ threadId: ThreadId.make("never-written"), text: "" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("keeps every thread id inside the notes folder", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const ids = ["../escape", "..", "a/b", "a\\b", "provider-thread:x"].map((id) =>
        ThreadId.make(id),
      );

      for (const [index, id] of ids.entries()) {
        yield* notes.write({ threadId: id, text: `note ${index}` });
      }

      for (const [index, id] of ids.entries()) {
        expect(yield* notes.read({ threadId: id })).toEqual({ text: `note ${index}` });
      }
      expect(yield* fileSystem.readDirectory(path.join(baseDir, "fork"))).toEqual(["thread-notes"]);
      expect(
        (yield* fileSystem.readDirectory(path.join(baseDir, "fork", "thread-notes"))).length,
      ).toBe(ids.length);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("reports a note it cannot read", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // A folder where the note's file belongs cannot be read as one.
      yield* fileSystem.makeDirectory(
        path.join(baseDir, "fork", "thread-notes", `${threadId}.md`),
        {
          recursive: true,
        },
      );

      const error = yield* Effect.flip(notes.read({ threadId }));

      expect(error._tag).toBe("ThreadNoteError");
      expect(error.message).toBe(`Could not read the notes of thread ${threadId}`);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("hashes an id that has no file name of its own", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // A lone surrogate cannot be encoded, and 70 of these encode to 630 characters.
      const ids = ["broken\uD800", "\uDC00", "é".repeat(70), "*"].map((id) => ThreadId.make(id));

      for (const [index, id] of ids.entries()) {
        yield* notes.write({ threadId: id, text: `note ${index}` });
      }

      for (const [index, id] of ids.entries()) {
        expect(yield* notes.read({ threadId: id })).toEqual({ text: `note ${index}` });
      }
      const files = yield* fileSystem.readDirectory(path.join(baseDir, "fork", "thread-notes"));
      expect(files.toSorted()).toEqual(
        expect.arrayContaining(["%2A.md", expect.stringMatching(/^#sha256-[0-9a-f]{64}\.md$/)]),
      );
      expect(files.filter((name) => name.startsWith("#sha256-"))).toHaveLength(3);
      // An id spelled like a hashed name keeps a file of its own.
      const lookalike = ThreadId.make(files.find((name) => name.startsWith("#"))!.slice(1, -3));
      expect(yield* notes.read({ threadId: lookalike })).toEqual({ text: "" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("keeps a dev server's notes apart from the installed app's", () =>
    Effect.gen(function* () {
      const notes = yield* ThreadNotes.ThreadNotes;
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      yield* notes.write({ threadId, text: "dev note" });

      expect(
        yield* fileSystem.readFileString(
          path.join(baseDir, "fork", "dev", "thread-notes", `${threadId}.md`),
        ),
      ).toBe("dev note");
      expect(yield* fileSystem.exists(path.join(baseDir, "fork", "thread-notes"))).toBe(false);
    }).pipe(Effect.provide(devLayer)),
  );
});
