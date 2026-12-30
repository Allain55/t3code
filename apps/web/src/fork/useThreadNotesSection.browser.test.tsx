// oxlint-disable t3code/no-mock-soup-in-tests -- the section's server is these two reads
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { useThreadNotesSection } from "./useThreadNotesSection";

const state = vi.hoisted(() => ({ capable: true, writable: true }));

vi.mock("../state/entities", () => ({
  useServerConfigs: () =>
    new Map([["environment", { environment: { capabilities: { threadNotes: state.capable } } }]]),
}));
// The thread's notes come from a fake server; write access follows `state.writable`.
vi.mock("../state/threadNotes", async () => {
  const { createThreadNotes } = await import("../state/threadNotesStore");
  return {
    threadNotes: createThreadNotes({
      debounceMs: 0,
      read: async () => AsyncResult.success({ text: "- [ ] check the relay" }),
      write: async () => AsyncResult.success(undefined),
    }),
    threadNotesWritableAtom: () => Atom.make(state.writable),
  };
});

function Card() {
  const notes = useThreadNotesSection({
    environmentId: EnvironmentId.make("environment"),
    threadId: ThreadId.make("thread"),
  });
  return <section aria-label="Details">{notes}</section>;
}

function setup(next: Partial<typeof state> = {}) {
  Object.assign(state, { capable: true, writable: true }, next);
}

it("shows no Notes on a server without this fork's notes", async () => {
  setup({ capable: false });
  await using _screen = await render(<Card />);
  expect(page.getByRole("region", { name: "Details" }).element().childElementCount).toBe(0);
});

it("shows Notes, editable, on a server that keeps this fork's notes", async () => {
  setup();
  await using _screen = await render(<Card />);
  await expect
    .element(page.getByRole("textbox", { name: "Notes" }))
    .toHaveAttribute("contenteditable", "true");
  await expect
    .element(page.getByRole("checkbox", { name: "To-do: check the relay" }))
    .toBeVisible();
});

it("shows Notes read-only to a session that may not change them", async () => {
  setup({ writable: false });
  await using _screen = await render(<Card />);
  await expect
    .element(page.getByRole("textbox", { name: "Notes" }))
    .toHaveAttribute("contenteditable", "false");
});
