import "~/index.css";

import { EnvironmentId, ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ThreadDetailsNotes } from "./ThreadDetailsNotes";
import { createThreadNotes } from "./threadNotesStore";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make("thread-1"),
};

function setup(saved: string | Error = "", debounceMs = 0, editable = true) {
  const server = {
    file: saved,
    writes: [] as string[],
    failWrites: false,
  };
  const notes = createThreadNotes({
    debounceMs,
    read: async () =>
      server.file instanceof Error
        ? AsyncResult.failure(Cause.fail(server.file))
        : AsyncResult.success({ text: server.file }),
    write: async (_ref, text) => {
      if (server.failWrites) return AsyncResult.failure(Cause.fail(new Error("disk full")));
      server.writes.push(text);
      server.file = text;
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
