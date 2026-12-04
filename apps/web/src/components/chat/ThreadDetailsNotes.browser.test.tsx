import "~/index.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ThreadDetailsNotes } from "./ThreadDetailsNotes";
import { createThreadNotes } from "../../state/threadNotesStore";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make("thread-1"),
};

function setup(saved: string | Error = "", debounceMs = 0, editable = true) {
  // `file` is this thread's note; other threads start empty. `writes` logs every thread's saves.
  const server = {
    file: saved,
    writes: [] as string[],
    writesByThread: [] as Array<[string, string]>,
    failWrites: false,
  };
  const notes = createThreadNotes({
    debounceMs,
    read: async (ref) =>
      ref.threadId !== threadRef.threadId
        ? AsyncResult.success({ text: "" })
        : server.file instanceof Error
          ? AsyncResult.failure(Cause.fail(server.file))
          : AsyncResult.success({ text: server.file }),
    write: async (ref, text) => {
      if (server.failWrites) return AsyncResult.failure(Cause.fail(new Error("disk full")));
      server.writes.push(text);
      server.writesByThread.push([ref.threadId, text]);
      if (ref.threadId === threadRef.threadId) server.file = text;
      return AsyncResult.success(undefined);
    },
  });
  return {
    server,
    notes,
    ui: <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable={editable} />,
  };
}

const editor = () => page.getByRole("textbox", { name: "Notes" });
const lastWrite = (server: { writes: string[] }) => server.writes.at(-1);

it("shows saved notes with their to-dos as checkboxes", async () => {
  const { ui } = setup("make sure smth done\n- [x] todo 1\n- [ ] todo 2");
  await using _screen = await render(ui);

  await expect.element(editor().getByText("make sure smth done")).toBeVisible();
  const boxes = page.getByRole("checkbox");
  await expect.element(boxes.nth(0)).toBeChecked();
  await expect.element(boxes.nth(1)).not.toBeChecked();
  expect(boxes.all()).toHaveLength(2);
});

it("saves what is typed as Markdown", async () => {
  const { server, ui } = setup("");
  await using _screen = await render(ui);

  await userEvent.click(editor());
  await userEvent.keyboard("check relay after{Enter}[[ ] update the docs");

  await expect.poll(() => lastWrite(server)).toBe("check relay after\n- [ ] update the docs");
});

it("saves a ticked to-do", async () => {
  const { server, ui } = setup("- [ ] todo 1\n- [ ] todo 2");
  await using _screen = await render(ui);

  await userEvent.click(page.getByRole("checkbox").nth(1));

  await expect.poll(() => lastWrite(server)).toBe("- [ ] todo 1\n- [x] todo 2");
});

it("turns the current line into a to-do from the section's button", async () => {
  const { server, ui } = setup("");
  await using _screen = await render(ui);
  await userEvent.click(editor());
  await userEvent.keyboard("ship it");

  await userEvent.click(page.getByRole("button", { name: "Make the line a to-do" }));

  await expect.poll(() => lastWrite(server)).toBe("- [ ] ship it");
  await expect.element(page.getByRole("checkbox")).not.toBeChecked();
});

it("shows to-dos added from elsewhere while it is open", async () => {
  const { server, notes, ui } = setup("idea");
  await using _screen = await render(ui);
  await expect.element(editor().getByText("idea")).toBeVisible();

  await notes.appendTodos(threadRef, "Build a toggle");

  await expect.element(page.getByRole("checkbox")).toBeInTheDocument();
  await expect.element(editor().getByText("Build a toggle", { exact: true })).toBeVisible();
  await expect.poll(() => lastWrite(server)).toBe("idea\n- [ ] Build a toggle");
});

it("says when the notes cannot be read, and reads them again on Retry", async () => {
  const { server, ui } = setup(new Error("Could not read the notes of thread thread-1"));
  await using _screen = await render(ui);

  await expect
    .element(page.getByText("Could not read the notes of thread thread-1"))
    .toBeInTheDocument();
  server.file = "back again";
  await userEvent.click(page.getByRole("button", { name: "Retry" }));

  await expect.element(editor().getByText("back again")).toBeVisible();
});

it("says when typing was not saved", async () => {
  const { server, ui } = setup("");
  server.failWrites = true;
  await using _screen = await render(ui);
  await userEvent.click(editor());

  await userEvent.keyboard("lost?");

  await expect.element(page.getByText("Not saved: disk full")).toBeInTheDocument();
});

it("saves typing at once when the window is hidden or closed", async () => {
  const { server, ui } = setup("", 60_000);
  await using _screen = await render(ui);
  await userEvent.click(editor());
  await userEvent.keyboard("closing now");

  window.dispatchEvent(new PageTransitionEvent("pagehide"));

  await expect.poll(() => lastWrite(server)).toBe("closing now");
});

it("makes pasted to-do lines to-dos at once, as the saved file would", async () => {
  const { server, ui } = setup("");
  await using _screen = await render(ui);
  await userEvent.click(editor());
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", "- [ ] pasted to-do\nplain line");

  editor()
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));

  await expect.element(page.getByRole("checkbox", { name: "To-do: pasted to-do" })).toBeVisible();
  await expect.poll(() => lastWrite(server)).toBe("- [ ] pasted to-do\nplain line");
});

it("shows notes read-only to a session that may not change them", async () => {
  const { server, ui } = setup("- [ ] look only", 0, false);
  await using _screen = await render(ui);
  await expect.element(page.getByRole("checkbox")).toBeVisible();

  await userEvent.click(page.getByRole("checkbox"));

  await expect.element(editor()).toHaveAttribute("contenteditable", "false");
  await expect.element(page.getByRole("checkbox")).not.toBeChecked();
  expect(page.getByRole("button", { name: "Make the line a to-do" }).query()).toBeNull();
  expect(server.writes).toEqual([]);
});

it("saves typing at once when the thread changes", async () => {
  const { server, notes } = setup("", 60_000);
  const other = { ...threadRef, threadId: ThreadId.make("thread-2") };
  await using screen = await render(
    <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable />,
  );
  await userEvent.click(editor());
  await userEvent.keyboard("first thread");

  await screen.rerender(<ThreadDetailsNotes threadRef={other} notes={notes} editable />);

  await expect.poll(() => server.writesByThread).toEqual([["thread-1", "first thread"]]);
});

it("saves typing at once when the window is hidden", async () => {
  const { server, ui } = setup("", 60_000);
  await using _screen = await render(ui);
  await userEvent.click(editor());
  await userEvent.keyboard("tabbing away");
  // An own property shadows Document.prototype's getter until it is deleted.
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  try {
    document.dispatchEvent(new Event("visibilitychange"));

    await expect.poll(() => lastWrite(server)).toBe("tabbing away");
  } finally {
    delete (document as { visibilityState?: unknown }).visibilityState;
  }
});

it("saves typing at once when the editor loses focus", async () => {
  const { server, ui } = setup("", 60_000);
  await using _screen = await render(ui);
  await userEvent.click(editor());
  await userEvent.keyboard("clicked elsewhere");

  editor().element().blur();

  await expect.poll(() => lastWrite(server)).toBe("clicked elsewhere");
});

it("reads the notes again when the window regains focus", async () => {
  const { server, ui } = setup("from this window");
  await using _screen = await render(ui);
  await expect.element(editor().getByText("from this window")).toBeVisible();
  server.file = "changed in another window";

  window.dispatchEvent(new FocusEvent("focus"));

  await expect.element(editor().getByText("changed in another window")).toBeVisible();
});

it("saves again on Retry after a failed save", async () => {
  const { server, ui } = setup("", 60_000);
  server.failWrites = true;
  await using _screen = await render(ui);
  await userEvent.click(editor());
  await userEvent.keyboard("try again");
  editor().element().blur();
  await expect.element(page.getByText("Not saved: disk full")).toBeVisible();
  server.failWrites = false;

  await userEvent.click(page.getByRole("button", { name: "Retry" }));

  await expect.poll(() => lastWrite(server)).toBe("try again");
  await expect.element(page.getByText("Not saved: disk full")).not.toBeInTheDocument();
});

it("keeps the same editor when write access goes and comes back", async () => {
  const { notes } = setup("steady");
  await using screen = await render(
    <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable />,
  );
  const shown = editor().element();

  await screen.rerender(
    <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable={false} />,
  );
  await expect.element(editor()).toHaveAttribute("contenteditable", "false");
  await screen.rerender(<ThreadDetailsNotes threadRef={threadRef} notes={notes} editable />);

  await expect.element(editor()).toHaveAttribute("contenteditable", "true");
  expect(editor().element()).toBe(shown);
});

it("reads out the hint only for empty notes that can be typed in", async () => {
  const hint = "Never sent to the agent. Start a line with [ ] for a to-do.";
  const { notes } = setup("");
  await using screen = await render(
    <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable />,
  );
  await expect.element(editor()).toHaveAttribute("aria-placeholder", hint);

  await screen.rerender(
    <ThreadDetailsNotes threadRef={threadRef} notes={notes} editable={false} />,
  );
  await expect.element(editor()).not.toHaveAttribute("aria-placeholder");
  await screen.rerender(<ThreadDetailsNotes threadRef={threadRef} notes={notes} editable />);
  await userEvent.click(editor());
  await userEvent.keyboard("x");

  await expect.element(editor()).not.toHaveAttribute("aria-placeholder");
});
