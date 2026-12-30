import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { THREAD_NOTE_MAX_LENGTH } from "@t3tools/contracts/fork/threadNotes";
import * as Atom from "effect/reactivity/Atom";
import { getMessages, msg, part, plural } from "gt-react";

import { useClientSettings } from "../../hooks/useSettings";
import { getFormattingLocale } from "../../i18n/runtime";
import { useServerConfigs } from "../../state/entities";
import { threadNotes, threadNotesWritableAtom } from "../../state/threadNotes";
import { toastManager } from "../ui/toast";
import { stackedThreadToast } from "../ui/toastHelpers";
import { resolveThreadDetailsVisibility } from "./threadDetailsItems";

const NOT_WRITABLE = Atom.make(false).pipe(Atom.withLabel("thread-notes:not-writable"));

/** Adds each line of a reply selection as a to-do to the thread's notes, and says how it went. */
async function addSelectionToThreadNotes(threadRef: ScopedThreadRef, selected: string) {
  const result = await threadNotes.appendTodos(threadRef, selected);
  const m = await getMessages();
  if ("error" in result || "tooLong" in result) {
    const description =
      "tooLong" in result
        ? m(
            msg`The notes hold up to ${{ limit: THREAD_NOTE_MAX_LENGTH.toLocaleString(getFormattingLocale()) }} characters, and these to-dos would go past that.`,
          )
        : result.error;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not add to notes")),
        ...(description === null ? {} : { description }),
      }),
    );
    return;
  }
  if (result.added === 0) return;
  toastManager.add(
    stackedThreadToast({
      type: "success",
      title: m(msg("Added to notes")),
      description: m(
        msg`${plural(
          { count: result.added },
          { "=1": "The to-do is", other: part`The ${{ count: result.added }} to-dos are` },
        )} at the end of the thread's notes.`,
      ),
    }),
  );
}

/**
 * The reply selection's "Add to notes" action, offered only where the notes show and save: a
 * server with this fork's notes, a session that may change them, and the Notes item not hidden.
 */
export function useAddSelectionToThreadNotes(
  threadRef: ScopedThreadRef | null,
): ((text: string) => void) | undefined {
  const environmentId = threadRef?.environmentId ?? null;
  const serverConfigs = useServerConfigs();
  const capable =
    environmentId !== null &&
    serverConfigs.get(environmentId)?.environment.capabilities.threadNotes === true;
  const shown = useClientSettings((settings) => resolveThreadDetailsVisibility(settings).notes);
  const writable = useAtomValue(
    environmentId === null ? NOT_WRITABLE : threadNotesWritableAtom(environmentId),
  );
  if (threadRef === null || !capable || !shown || !writable) return undefined;
  return (text) => void addSelectionToThreadNotes(threadRef, text);
}
