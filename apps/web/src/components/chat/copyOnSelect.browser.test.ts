import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { observeCopyOnSelect } from "./copyOnSelect";

function mount(html: string) {
  const stack = new DisposableStack();
  const element = stack.adopt(document.body.appendChild(document.createElement("div")), (e) =>
    e.remove(),
  );
  element.innerHTML = html;
  const onBlocked = vi.fn();
  stack.defer(observeCopyOnSelect(element, onBlocked));
  const copies: string[] = [];
  const recordCopy = () => copies.push(document.getSelection()?.toString() ?? "");
  document.addEventListener("copy", recordCopy);
  stack.defer(() => document.removeEventListener("copy", recordCopy));
  stack.defer(() => document.getSelection()?.removeAllRanges());
  const find = (selector: string) => element.querySelector(selector)!;
  return { element, find, onBlocked, copies, [Symbol.dispose]: () => stack.dispose() };
}

function select(node: Node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
}

/** A press whose selection is made by `during`, standing in for the browser's own. */
function press(target: Element, during?: () => void, init: PointerEventInit = {}) {
  const button = init.button ?? 0;
  target.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      isPrimary: true,
      button,
      pointerType: "mouse",
      ...init,
    }),
  );
  during?.();
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button }));
}

function spyOnExecCommand(result: boolean) {
  const execCommand = vi.spyOn(document, "execCommand").mockReturnValue(result);
  return Object.assign(execCommand, { [Symbol.dispose]: () => execCommand.mockRestore() });
}

describe("observeCopyOnSelect", () => {
  it("copies a double-clicked word as Ctrl+C would", async () => {
    using view = mount("<p>Run <span>migrate</span> now</p>");

    await userEvent.dblClick(view.find("span"));

    expect(view.copies).toEqual(["migrate"]);
    expect(view.onBlocked).not.toHaveBeenCalled();
  });

  it("copies again each time a click grows the selection", async () => {
    using view = mount("<p><span>First</span> line</p><p>Second line</p>");

    await userEvent.tripleClick(view.find("span"));

    expect(view.copies.map((text) => text.trim())).toEqual(["First", "First line"]);
  });

  it("copies nothing when a press leaves the selection as it was", () => {
    using view = mount("<p>Some text</p><button>Expand</button>");
    using execCommand = spyOnExecCommand(true);
    select(view.find("p"));

    press(view.find("button"));

    expect(execCommand).not.toHaveBeenCalled();
  });

  it.each([
    { name: "in a text field", target: "textarea", init: {} },
    { name: "in an editor", target: "[contenteditable]", init: {} },
    { name: "outside the element", target: "body", init: {} },
    { name: "by touch", target: "p", init: { pointerType: "touch" } },
    { name: "with another button", target: "p", init: { button: 2 } },
  ])("ignores a selection made $name", ({ target, init }) => {
    using view = mount("<p>Some text</p><textarea>draft</textarea><div contenteditable>note</div>");
    using execCommand = spyOnExecCommand(true);

    press(
      target === "body" ? document.body : view.find(target),
      () => select(view.find("p")),
      init,
    );

    expect(execCommand).not.toHaveBeenCalled();
  });

  it("reports a copy the browser blocks", () => {
    using view = mount("<p>Some text</p>");
    using execCommand = spyOnExecCommand(false);

    press(view.find("p"), () => select(view.find("p")));

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(view.onBlocked).toHaveBeenCalledOnce();
  });
});
