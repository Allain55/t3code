import type { JSONContent } from "@tiptap/core";

// A thread note is plain Markdown: text lines and `- [ ]` / `- [x]` to-do lines, so the file
// reads the same in any editor. A box without the bullet is a to-do too, as typing `[ ] ` makes
// one. Other Markdown stays literal text.
const TODO_LINE = /^[ \t]*(?:[-*+][ \t]+)?\[([ xX])\](?:[ \t](.*))?$/;
// Bullets, numbers and to-do boxes a selection of a rendered list can start with.
const LIST_MARKER = /^(?:(?:[-*+•]|\d+[.)])(?:\s+|$))?(?:\[[ xX]\](?:\s+|$))?/;

const paragraph = (text: string): JSONContent =>
  text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" };

export function noteTextToDoc(text: string): JSONContent {
  const content: JSONContent[] = [];
  for (const line of text.split(/\r?\n/)) {
    const todo = TODO_LINE.exec(line);
    if (!todo) {
      content.push(paragraph(line));
      continue;
    }
    const item: JSONContent = {
      type: "taskItem",
      attrs: { checked: todo[1] !== " " },
      content: [paragraph(todo[2] ?? "")],
    };
    const previous = content.at(-1);
    if (previous?.type === "taskList") previous.content!.push(item);
    else content.push({ type: "taskList", content: [item] });
  }
  return { type: "doc", content };
}

const inlineText = (node: JSONContent): string =>
  node.text ?? (node.content ?? []).map(inlineText).join("");

export function noteDocToText(doc: JSONContent): string {
  const lines: string[] = [];
  for (const block of doc.content ?? []) {
    if (block.type !== "taskList") {
      lines.push(inlineText(block));
      continue;
    }
    for (const item of block.content ?? []) {
      // A to-do is one line, so paragraphs pasted into one item join with a space.
      const text = (item.content ?? []).map(inlineText).join(" ");
      lines.push(`- [${item.attrs?.checked ? "x" : " "}] ${text}`);
    }
  }
  return lines.join("\n");
}

/** Adds each non-empty line of `selected` as an open to-do after the note's last line. */
export function appendNoteTodos(
  text: string,
  selected: string,
): { readonly text: string; readonly added: number } {
  const todos = selected
    .split(/\r?\n/)
    .map((line) => line.trim().replace(LIST_MARKER, "").trim())
    .filter((line) => line !== "")
    .map((line) => `- [ ] ${line}`);
  if (todos.length === 0) return { text, added: 0 };
  const kept = text.replace(/\s+$/, "");
  return { text: [...(kept ? [kept] : []), ...todos].join("\n"), added: todos.length };
}
