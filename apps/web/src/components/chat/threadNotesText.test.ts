import { describe, expect, it } from "vite-plus/test";

import { appendNoteTodos, noteDocToText, noteTextToDoc } from "./threadNotesText";

const paragraph = (text: string) =>
  text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" };
const todo = (text: string, checked = false) => ({
  type: "taskItem",
  attrs: { checked },
  content: [paragraph(text)],
});

describe("noteTextToDoc", () => {
  it("reads to-do lines as checkable items and other lines as text", () => {
    expect(noteTextToDoc("make sure smth done\n\n- [x] todo 1\n- [ ] todo 2")).toEqual({
      type: "doc",
      content: [
        paragraph("make sure smth done"),
        paragraph(""),
        { type: "taskList", content: [todo("todo 1", true), todo("todo 2")] },
      ],
    });
  });

  it("starts an empty note with one empty line", () => {
    expect(noteTextToDoc("")).toEqual({ type: "doc", content: [paragraph("")] });
  });

  it("accepts the to-do spellings other Markdown editors write", () => {
    expect(noteTextToDoc("* [X] shipped\r\n  + [ ] later")).toEqual({
      type: "doc",
      content: [{ type: "taskList", content: [todo("shipped", true), todo("later")] }],
    });
  });

  it("reads a box without a bullet as a to-do, as typing one makes", () => {
    expect(noteTextToDoc("[ ] call back\n[x]")).toEqual({
      type: "doc",
      content: [{ type: "taskList", content: [todo("call back"), todo("", true)] }],
    });
  });

  it("keeps a plain bullet as text", () => {
    expect(noteTextToDoc("- not a to-do")).toEqual({
      type: "doc",
      content: [paragraph("- not a to-do")],
    });
  });
});

describe("noteDocToText", () => {
  it("writes to-dos as Markdown task lines", () => {
    expect(
      noteDocToText({
        type: "doc",
        content: [
          paragraph("check relay after"),
          { type: "taskList", content: [todo("todo 1", true), todo("todo 2")] },
          paragraph(""),
          paragraph("docs"),
        ],
      }),
    ).toBe("check relay after\n- [x] todo 1\n- [ ] todo 2\n\ndocs");
  });

  it("writes nothing for an empty note", () => {
    expect(noteDocToText({ type: "doc", content: [paragraph("")] })).toBe("");
  });

  it("keeps a to-do on one line when it holds several paragraphs", () => {
    expect(
      noteDocToText({
        type: "doc",
        content: [
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [paragraph("a"), paragraph("b")],
              },
            ],
          },
        ],
      }),
    ).toBe("- [ ] a b");
  });

  it("gives back the text it read", () => {
    const text = "notes\n- [ ] one\n- [x] two\n\n\nafter";
    expect(noteDocToText(noteTextToDoc(text))).toBe(text);
  });
});

describe("appendNoteTodos", () => {
  it("adds each selected line as an open to-do at the end", () => {
    expect(
      appendNoteTodos(
        "make sure smth done\n- [x] todo 1",
        "Add a darkMode preference\nBuild a toggle control\n",
      ),
    ).toEqual({
      text: "make sure smth done\n- [x] todo 1\n- [ ] Add a darkMode preference\n- [ ] Build a toggle control",
      added: 2,
    });
  });

  it("starts an empty note with the to-dos", () => {
    expect(appendNoteTodos("", "check the mobile layout")).toEqual({
      text: "- [ ] check the mobile layout",
      added: 1,
    });
  });

  it("drops list markers, blank lines and surrounding space from the selection", () => {
    expect(appendNoteTodos("", "  1. first \n\n- second\n* [x] third\n•\tfourth")).toEqual({
      text: "- [ ] first\n- [ ] second\n- [ ] third\n- [ ] fourth",
      added: 4,
    });
  });

  it("puts the to-dos right after the last line, not after trailing blank lines", () => {
    expect(appendNoteTodos("idea\n\n", "step")).toEqual({ text: "idea\n- [ ] step", added: 1 });
  });

  it("leaves the note alone when the selection has no text", () => {
    expect(appendNoteTodos("idea", " \n- \n")).toEqual({ text: "idea", added: 0 });
  });
});
