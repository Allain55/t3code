// oxlint-disable t3code/no-mock-soup-in-tests -- the notes server and toasts are the edges of this action
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({ capable: true, shown: true, writable: true }));

vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useServerConfigs: (() =>
    new Map([
      ["local", { environment: { capabilities: state.capable ? { threadNotes: true } : {} } }],
    ])) as never,
}));
vi.mock(import("~/hooks/useSettings"), async (importOriginal) => ({
  ...(await importOriginal()),
  useClientSettings: ((select: (settings: unknown) => unknown) =>
    select({
      threadDetailsItems: state.shown ? {} : { notes: false },
      threadDetailsUsageEnabled: false,
    })) as never,
}));
vi.mock(import("~/state/threadNotes"), async (importOriginal) => ({
  ...(await importOriginal()),
  threadNotesWritableAtom: (() => Atom.make(state.writable)) as never,
}));

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import { useAddSelectionToThreadNotes } from "./addSelectionToThreadNotes";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make("thread-1"),
};

function Probe(props: { readonly threadRef: ScopedThreadRef | null }) {
  const addToNotes = useAddSelectionToThreadNotes(props.threadRef);
  return <p>{addToNotes ? "offered" : "not offered"}</p>;
}

it.each([
  { name: "a server with notes, a writer, the item shown", change: {}, offered: true },
  { name: "a server without this fork's notes", change: { capable: false }, offered: false },
  { name: "the Notes item hidden", change: { shown: false }, offered: false },
  { name: "a session that may not change notes", change: { writable: false }, offered: false },
])("offers Add to notes for $name: $offered", async ({ change, offered }) => {
  Object.assign(state, { capable: true, shown: true, writable: true }, change);

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Probe threadRef={threadRef} />
    </RegistryContext.Provider>,
  );

  await expect
    .element(page.getByText(offered ? "offered" : "not offered", { exact: true }))
    .toBeVisible();
});

it("offers nothing without a thread", async () => {
  Object.assign(state, { capable: true, shown: true, writable: true });

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Probe threadRef={null} />
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByText("not offered", { exact: true })).toBeVisible();
});
