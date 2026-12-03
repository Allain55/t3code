import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { observeCopyOnSelect } from "./copyOnSelect";

const TIMELINE =
  '<p>Some text</p><span class="blank">   </span><button>Expand</button><textarea>draft</textarea><div contenteditable>note</div>';

function mount(html = TIMELINE) {
  const stack = new DisposableStack();
  const element = stack.adopt(document.body.appendChild(document.createElement("div")), (e) =>
    e.remove(),
  );
  element.innerHTML = html;
  const outside = stack.adopt(document.body.appendChild(document.createElement("div")), (e) =>
    e.remove(),
  );
  outside.innerHTML = "<div contenteditable>outside note</div>";
  const onBlocked = vi.fn();
  stack.defer(observeCopyOnSelect(element, onBlocked));
  const copies: string[] = [];
  const recordCopy = () => copies.push(document.getSelection()?.toString() ?? "");
  document.addEventListener("copy", recordCopy);
  stack.defer(() => document.removeEventListener("copy", recordCopy));
  stack.defer(() => document.getSelection()?.removeAllRanges());
  const find = (selector: string) => element.querySelector(selector)!;
  return { find, outside, onBlocked, copies, [Symbol.dispose]: () => stack.dispose() };
}

function select(node: Node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
}

type Gesture = { button?: number; releaseButton?: number; pointerType?: string };

/** A press whose selection is made by `during`, standing in for the browser's own. */
function press(
  target: Element,
  during?: () => void,
  { button = 0, releaseButton = button, pointerType = "mouse" }: Gesture = {},
) {
  target.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, button, pointerType }),
  );
  during?.();
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: releaseButton }));
}

function spyOnExecCommand(result: boolean) {
  const execCommand = vi.spyOn(document, "execCommand").mockReturnValue(result);
  return Object.assign(execCommand, { [Symbol.dispose]: () => execCommand.mockRestore() });
}

describe("observeCopyOnSelect", () => {
  it("copies a double-clicked word", async () => {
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

  it("copies a press's selection once", () => {
    using view = mount();
    using execCommand = spyOnExecCommand(true);

    press(view.find("p"), () => select(view.find("p")));
    select(view.find("[contenteditable]"));
    view.find("p").dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));

    expect(execCommand).toHaveBeenCalledOnce();
  });

  it("copies a selection a Shift+click grows backwards", () => {
    using view = mount();
    using execCommand = spyOnExecCommand(true);
    const text = view.find("p").firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 5, text, 9);

    press(view.find("p"), () => document.getSelection()!.setBaseAndExtent(text, 9, text, 0));

    expect(execCommand).toHaveBeenCalledOnce();
  });

  it("copies nothing when a press leaves the selection as it was", () => {
    using view = mount();
    using execCommand = spyOnExecCommand(true);
    select(view.find("p"));

    press(view.find("button"));

    expect(execCommand).not.toHaveBeenCalled();
  });

  it.each<{ name: string; target?: string; selects?: string; gesture?: Gesture }>([
    { name: "in a text field", target: "textarea" },
    { name: "in an editor", target: "[contenteditable]" },
    { name: "outside the element", target: "body" },
    { name: "by touch", gesture: { pointerType: "touch" } },
    { name: "pressing another button", gesture: { button: 2, releaseButton: 0 } },
    { name: "releasing another button", gesture: { button: 0, releaseButton: 2 } },
    { name: "of only whitespace", selects: ".blank" },
  ])("ignores a selection made $name", ({ target = "p", selects = "p", gesture }) => {
    using view = mount();
    using execCommand = spyOnExecCommand(true);

    press(
      target === "body" ? document.body : view.find(target),
      () => select(view.find(selects)),
      gesture,
    );

    expect(execCommand).not.toHaveBeenCalled();
  });

  it.each(["pointercancel", "dragstart", "contextmenu"])(
    "ignores a selection after a press interrupted by %s",
    (type) => {
      using view = mount();
      using execCommand = spyOnExecCommand(true);

      press(view.find("p"), () => {
        view.find("p").dispatchEvent(new Event(type, { bubbles: true }));
        select(view.find("p"));
      });

      expect(execCommand).not.toHaveBeenCalled();
    },
  );

  it("forgets a press in the element that ended without a mouseup", () => {
    using view = mount();
    using execCommand = spyOnExecCommand(true);
    const note = view.outside.querySelector("[contenteditable]")!;

    // A prevented pointerdown suppresses its mouseup.
    view
      .find("p")
      .dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }),
      );
    press(note, () => select(note));

    expect(execCommand).not.toHaveBeenCalled();
  });

  it("reports a copy the browser blocks", () => {
    using view = mount();
    using execCommand = spyOnExecCommand(false);

    press(view.find("p"), () => select(view.find("p")));

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(view.onBlocked).toHaveBeenCalledOnce();
  });
});
