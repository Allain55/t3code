import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createThreadNotes, type ThreadNotesDeps } from "./threadNotesStore";

const ref = (threadId: string): ScopedThreadRef => ({
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make(threadId),
});
const thread = ref("thread-1");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/** A server holding notes per thread, with a log of the writes it got. */
function fakeServer(files: Record<string, string> = {}) {
  const state = {
    files,
    writes: [] as Array<[string, string]>,
    failWrites: false,
    failReads: false,
    reads: 0,
  };
  const read = vi.fn<ThreadNotesDeps["read"]>(async (target) => {
    state.reads += 1;
    return state.failReads
      ? AsyncResult.failure(Cause.fail(new Error("Could not read the notes of thread")))
      : AsyncResult.success({ text: files[target.threadId] ?? "" });
  });
  const write = vi.fn<ThreadNotesDeps["write"]>(async (target, text) => {
    if (state.failWrites) return AsyncResult.failure(Cause.fail(new Error("disk full")));
    state.writes.push([target.threadId, text]);
    files[target.threadId] = text;
    return AsyncResult.success(undefined);
  });
  return Object.assign(state, { read, write });
}

describe("thread notes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads a thread's notes once, separately from other threads", async () => {
    const server = fakeServer({ "thread-1": "idea", "thread-2": "other" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    await Promise.all([notes.load(thread), notes.load(thread), notes.load(ref("thread-2"))]);
    await notes.load(thread);

    expect(notes.getNote(thread).text).toBe("idea");
    expect(notes.getNote(ref("thread-2")).text).toBe("other");
    expect(server.reads).toBe(2);
  });

  it("saves typing once it pauses, as one write of the latest text", async () => {
    const server = fakeServer();
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);

    notes.change(thread, "c");
    notes.change(thread, "check relay");
    expect(notes.getNote(thread).text).toBe("check relay");
    await vi.advanceTimersByTimeAsync(399);
    expect(server.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    expect(server.writes).toEqual([["thread-1", "check relay"]]);
  });

  it("saves at once when asked to flush", async () => {
    const server = fakeServer();
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);

    notes.change(thread, "draft");
    notes.flush(thread);
    await vi.advanceTimersByTimeAsync(0);

    expect(server.writes).toEqual([["thread-1", "draft"]]);
  });

  it("adds selected lines as to-dos to the saved notes, even when no editor read them", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    const result = await notes.appendTodos(thread, "Add a darkMode preference\nBuild a toggle");
    await vi.advanceTimersByTimeAsync(0);

    expect(result).toEqual({ added: 2 });
    expect(server.writes).toEqual([
      ["thread-1", "idea\n- [ ] Add a darkMode preference\n- [ ] Build a toggle"],
    ]);
    expect(notes.getNote(thread).text).toBe(
      "idea\n- [ ] Add a darkMode preference\n- [ ] Build a toggle",
    );
  });

  it("adds to-dos to what another window saved since this one read the notes", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);
    server.files["thread-1"] = "idea\nfrom the other window";

    await notes.appendTodos(thread, "step");
    await vi.advanceTimersByTimeAsync(0);

    expect(server.writes).toEqual([["thread-1", "idea\nfrom the other window\n- [ ] step"]]);
  });

  it("adds to-dos after unsaved typing instead of replacing it", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);
    notes.change(thread, "idea, typed");
    server.files["thread-1"] = "changed elsewhere";

    await notes.appendTodos(thread, "step");
    await vi.advanceTimersByTimeAsync(0);

    expect(server.writes).toEqual([["thread-1", "idea, typed\n- [ ] step"]]);
  });

  it("adds nothing that would make the notes too long to save", async () => {
    const long = "x".repeat(99_990);
    const server = fakeServer({ "thread-1": long });
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    expect(await notes.appendTodos(thread, "a step that does not fit")).toEqual({ tooLong: true });
    expect(notes.getNote(thread).text).toBe(long);
    expect(server.writes).toEqual([]);
  });

  it("reports to-dos it could not save", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    server.failWrites = true;
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    expect(await notes.appendTodos(thread, "step")).toEqual({ error: "disk full" });
    expect(notes.getNote(thread)).toMatchObject({
      text: "idea\n- [ ] step",
      saveError: "disk full",
    });
  });

  it("settles adding to-dos only once the write that carries them lands", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);
    const slow = deferred<Awaited<ReturnType<typeof server.write>>>();
    server.write.mockImplementationOnce(() => slow.promise);
    notes.change(thread, "idea, typed");
    notes.flush(thread);
    let settled = false;

    const adding = notes.appendTodos(thread, "step").then((result) => {
      settled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(0);
    // The typing's write is still out, and it does not carry the to-do.
    expect(settled).toBe(false);
    slow.resolve(AsyncResult.success(undefined));

    expect(await adding).toEqual({ added: 1 });
    expect(server.writes).toEqual([["thread-1", "idea, typed\n- [ ] step"]]);
  });

  it("refreshes notes from the server unless they have unsaved typing", async () => {
    const server = fakeServer({ "thread-1": "idea" });
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);
    server.files["thread-1"] = "edited in another editor";

    notes.change(thread, "typing");
    await notes.load(thread, { refresh: true });
    expect(notes.getNote(thread).text).toBe("typing");

    await vi.advanceTimersByTimeAsync(400);
    server.files["thread-1"] = "edited again";
    await notes.load(thread, { refresh: true });
    expect(notes.getNote(thread).text).toBe("edited again");
  });

  it("keeps typing that happened while a read was on its way", async () => {
    const server = fakeServer({ "thread-1": "old" });
    const pending = deferred<Awaited<ReturnType<typeof server.read>>>();
    server.read.mockImplementationOnce(() => pending.promise);
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    const loading = notes.load(thread);
    notes.change(thread, "typed meanwhile");
    pending.resolve(AsyncResult.success({ text: "old" }));
    await loading;

    expect(notes.getNote(thread).text).toBe("typed meanwhile");
  });

  it("reports a failed save until a later save succeeds", async () => {
    const server = fakeServer();
    const notes = createThreadNotes({ debounceMs: 400, ...server });
    await notes.load(thread);
    server.failWrites = true;

    notes.change(thread, "a");
    await vi.advanceTimersByTimeAsync(400);
    expect(notes.getNote(thread).saveError).toBe("disk full");

    server.failWrites = false;
    notes.change(thread, "ab");
    await vi.advanceTimersByTimeAsync(400);
    expect(notes.getNote(thread).saveError).toBeNull();
    expect(server.writes).toEqual([["thread-1", "ab"]]);
  });

  it("reports notes it cannot read, and adds nothing to them", async () => {
    const server = fakeServer();
    server.failReads = true;
    const notes = createThreadNotes({ debounceMs: 400, ...server });

    await notes.load(thread);
    expect(notes.getNote(thread)).toMatchObject({
      text: null,
      loadError: "Could not read the notes of thread",
    });
    expect(await notes.appendTodos(thread, "step")).toEqual({
      error: "Could not read the notes of thread",
    });
    expect(server.write).not.toHaveBeenCalled();

    server.failReads = false;
    await notes.load(thread);
    expect(notes.getNote(thread)).toMatchObject({ text: "", loadError: null });
  });
});
