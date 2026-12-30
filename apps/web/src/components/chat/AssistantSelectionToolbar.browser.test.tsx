// oxlint-disable t3code/no-mock-soup-in-tests -- the notes server is not this toolbar's
import "~/index.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AssistantSelectionToolbar } from "./AssistantSelectionToolbar";

const onAddToNotes = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock("./addSelectionToThreadNotes", () => ({
  useAddSelectionToThreadNotes: () => onAddToNotes,
}));

const threadRef = { environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("t") };

function Reply() {
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  return (
    <div ref={setViewport} data-assistant-citation-viewport="true" style={{ height: 300 }}>
      <AssistantSelectionToolbar
        viewport={viewport}
        isWorking={false}
        threadRef={threadRef}
        onCite={() => true}
      />
      <div data-assistant-citation-source="reply" className="text-sm">
        <ul>
          <li>Add a darkMode preference</li>
          <li>Build a toggle control</li>
        </ul>
        <p>Those are the core steps.</p>
      </div>
    </div>
  );
}

it("offers to add a selection from a reply to the thread's notes, beside Cite", async () => {
  onAddToNotes.mockClear();
  await using _screen = await render(<Reply />);

  await userEvent.tripleClick(page.getByText("Add a darkMode preference"));
  await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
  await expect
    .element(page.getByRole("button", { name: "Cite selection in composer" }))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Add to notes as to-dos" }));

  expect(onAddToNotes).toHaveBeenCalledOnce();
  expect(onAddToNotes.mock.calls[0]![0].split("\n").filter(Boolean)).toEqual([
    "Add a darkMode preference",
    "Build a toggle control",
  ]);
  expect(document.getSelection()?.isCollapsed ?? true).toBe(true);
  await expect
    .element(page.getByRole("button", { name: "Add to notes as to-dos" }))
    .not.toBeInTheDocument();
});

it("moves Tab from the selection to its first action, then on to the next", async () => {
  await using _screen = await render(<Reply />);

  await userEvent.tripleClick(page.getByText("Build a toggle control"));
  await expect.element(page.getByRole("button", { name: "Add to notes as to-dos" })).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await expect
    .element(page.getByRole("button", { name: "Cite selection in composer" }))
    .toHaveFocus();
  await userEvent.keyboard("{Tab}");

  await expect.element(page.getByRole("button", { name: "Add to notes as to-dos" })).toHaveFocus();
});
