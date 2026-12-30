import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ReactNode } from "react";

import { ThreadDetailsNotes } from "../components/chat/ThreadDetailsNotes";
import { useServerConfigs } from "../state/entities";
import { threadNotes, threadNotesWritableAtom } from "../state/threadNotes";

/** The thread's Notes for its details card, or null: only a server with this fork keeps them. */
export function useThreadNotesSection(threadRef: ScopedThreadRef): ReactNode {
  const editable = useAtomValue(threadNotesWritableAtom(threadRef.environmentId));
  const config = useServerConfigs().get(threadRef.environmentId);
  if (config?.environment.capabilities.threadNotes !== true) return null;
  return <ThreadDetailsNotes threadRef={threadRef} notes={threadNotes} editable={editable} />;
}
