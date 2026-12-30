import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  THREAD_NOTE_MAX_LENGTH,
  type ThreadNoteReadResult,
} from "@t3tools/contracts/fork/threadNotes";

import { FileSaveCoordinator } from "../components/files/fileSaveCoordinator";
import { appendNoteTodos } from "../lib/threadNotesText";

export interface ThreadNoteState {
  /** Null until the first read lands. */
  readonly text: string | null;
  readonly loadError: string | null;
  /** Why the newest typing is not saved; null once a save lands. */
  readonly saveError: string | null;
}

const UNLOADED_NOTE: ThreadNoteState = { text: null, loadError: null, saveError: null };

export interface ThreadNotesDeps {
  readonly debounceMs: number;
  readonly read: (
    ref: ScopedThreadRef,
  ) => Promise<AtomCommandResult<ThreadNoteReadResult, unknown>>;
  readonly write: (
    ref: ScopedThreadRef,
    text: string,
  ) => Promise<AtomCommandResult<unknown, unknown>>;
}

const failureMessage = (result: AtomCommandResult<unknown, unknown>) => {
  if (result._tag !== "Failure") return null;
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : String(error);
};

/**
 * Each thread's private notes as this client holds them: read from the thread's server, changed
 * here, and saved back after a pause in typing, one write at a time.
 */
export function createThreadNotes(deps: ThreadNotesDeps) {
  let notes: Readonly<Record<string, ThreadNoteState>> = {};
  const listeners = new Set<() => void>();
  const loads = new Map<string, Promise<void>>();
  const saves = new Map<string, FileSaveCoordinator>();
  // Changes per note: a read that started before a change cannot replace it, and a wait for a
  // save knows which write carries its change.
  const revisions = new Map<string, number>();
  const saveWaiters = new Map<
    string,
    Array<{ readonly revision: number; readonly settle: (error: string | null) => void }>
  >();

  const getNote = (ref: ScopedThreadRef) => notes[scopedThreadKey(ref)] ?? UNLOADED_NOTE;
  const update = (ref: ScopedThreadRef, patch: Partial<ThreadNoteState>) => {
    notes = { ...notes, [scopedThreadKey(ref)]: { ...getNote(ref), ...patch } };
    for (const listener of listeners) listener();
  };

  const saverFor = (ref: ScopedThreadRef) => {
    const key = scopedThreadKey(ref);
    let saver = saves.get(key);
    if (!saver) {
      saver = new FileSaveCoordinator({
        debounceMs: deps.debounceMs,
        persist: async (text) => {
          // The coordinator writes the newest text, which carries every change made so far.
          const revision = revisions.get(key) ?? 0;
          const result = await deps.write(ref, text);
          const error = failureMessage(result);
          if (!isAtomCommandInterrupted(result)) update(ref, { saveError: error });
          const waiting = saveWaiters.get(key) ?? [];
          saveWaiters.set(
            key,
            waiting.filter((waiter) => waiter.revision > revision),
          );
          for (const waiter of waiting) if (waiter.revision <= revision) waiter.settle(error);
          return result;
        },
        onPendingChange: () => {},
        onConfirmed: () => {},
      });
      saves.set(key, saver);
    }
    return saver;
  };

  const hasUnsavedTyping = (ref: ScopedThreadRef) =>
    saves.get(scopedThreadKey(ref))?.unconfirmedContents != null;

  /** Reads the notes the first time; `refresh` reads them again unless typing is unsaved. */
  const load = (ref: ScopedThreadRef, options?: { readonly refresh?: boolean }) => {
    const key = scopedThreadKey(ref);
    const running = loads.get(key);
    if (running) return running;
    const loaded = getNote(ref).text !== null;
    if ((loaded && !options?.refresh) || (loaded && hasUnsavedTyping(ref))) {
      return Promise.resolve();
    }
    const revisionBefore = revisions.get(key) ?? 0;
    const read = deps.read(ref).then((result) => {
      loads.delete(key);
      if (result._tag === "Success") {
        if ((revisions.get(key) ?? 0) === revisionBefore) {
          update(ref, { text: result.value.text, loadError: null });
        }
      } else if (!loaded && !isAtomCommandInterrupted(result)) {
        update(ref, { loadError: failureMessage(result) });
      }
    });
    loads.set(key, read);
    return read;
  };

  const change = (ref: ScopedThreadRef, text: string) => {
    const key = scopedThreadKey(ref);
    revisions.set(key, (revisions.get(key) ?? 0) + 1);
    update(ref, { text });
    saverFor(ref).change(text);
  };

  /** Saves typing now instead of after the pause. */
  const flush = (ref: ScopedThreadRef) => saves.get(scopedThreadKey(ref))?.flush();

  /**
   * Adds each line of `selected` as an open to-do to the newest notes and saves them at once.
   * Settles once the write with the to-dos lands or fails. Adds nothing that would make the notes
   * too long to save.
   */
  const appendTodos = async (
    ref: ScopedThreadRef,
    selected: string,
  ): Promise<
    { readonly added: number } | { readonly error: string | null } | { readonly tooLong: true }
  > => {
    // Another window may have saved since these notes were read.
    await load(ref, { refresh: true });
    const { text, loadError } = getNote(ref);
    if (text === null) return { error: loadError };
    const next = appendNoteTodos(text, selected);
    if (next.added === 0) return { added: 0 };
    if (next.text.length > THREAD_NOTE_MAX_LENGTH) return { tooLong: true };
    const key = scopedThreadKey(ref);
    change(ref, next.text);
    const saved = new Promise<string | null>((settle) => {
      const revision = revisions.get(key) ?? 0;
      saveWaiters.set(key, [...(saveWaiters.get(key) ?? []), { revision, settle }]);
    });
    flush(ref);
    const error = await saved;
    return error === null ? { added: next.added } : { error };
  };

  /** Calls `listener` after any note changes; `getNote` keeps an unchanged note's object. */
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { getNote, subscribe, load, change, flush, appendTodos };
}

export type ThreadNotes = ReturnType<typeof createThreadNotes>;
