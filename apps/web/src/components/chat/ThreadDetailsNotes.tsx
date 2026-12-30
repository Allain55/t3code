import type { ScopedThreadRef } from "@t3tools/contracts/environment";
// Upstream depends on the list kit, which carries the task list and its items.
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useGT } from "gt-react";
import { ListTodoIcon } from "lucide-react";
import { Slice } from "@tiptap/pm/model";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Button } from "../ui/button";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { noteDocToText, noteTextToDoc } from "../../lib/threadNotesText";
import type { ThreadNotes } from "../../state/threadNotesStore";

/** This fork's private notes for one thread: text and to-dos the agent never sees. */
export function ThreadDetailsNotes({
  threadRef,
  notes,
  editable,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly notes: ThreadNotes;
  /** False for a session that may read but not change the thread. */
  readonly editable: boolean;
}) {
  const gt = useGT();
  const { environmentId, threadId } = threadRef;
  const note = useSyncExternalStore(notes.subscribe, () =>
    notes.getNote({ environmentId, threadId }),
  );
  // Read again on each visit, so edits from another window or editor show up.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the thread's notes from its server when the section shows that thread
  useEffect(() => {
    void notes.load({ environmentId, threadId }, { refresh: true });
  }, [notes, environmentId, threadId]);

  return (
    <ThreadDetailsSection headingId="thread-details-notes-heading" title={gt`Notes`}>
      {note.text !== null ? (
        <NotesEditor
          key={`${environmentId}:${threadId}`}
          threadRef={threadRef}
          notes={notes}
          text={note.text}
          editable={editable}
        />
      ) : note.loadError !== null ? (
        <div className="flex items-start gap-2 px-2.5 text-xs text-destructive-foreground">
          <p className="min-w-0 flex-1 wrap-anywhere">{note.loadError}</p>
          <Button
            variant="ghost-muted"
            size="micro"
            onClick={() => void notes.load({ environmentId, threadId })}
          >
            {gt`Retry`}
          </Button>
        </div>
      ) : (
        <div className="mx-2.5 h-14 rounded-lg border border-border/60" aria-busy="true" />
      )}
      {note.saveError !== null ? (
        <div className="flex items-start gap-2 px-2.5 pt-1 text-2xs text-destructive-foreground">
          <p role="status" className="min-w-0 flex-1 wrap-anywhere">
            {gt`Not saved: ${{ error: note.saveError }}`}
          </p>
          <Button
            variant="ghost-muted"
            size="micro"
            onClick={() => notes.flush({ environmentId, threadId })}
          >
            {gt`Retry`}
          </Button>
        </div>
      ) : null}
    </ThreadDetailsSection>
  );
}

function NotesEditor({
  threadRef,
  notes,
  text,
  editable,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly notes: ThreadNotes;
  readonly text: string;
  readonly editable: boolean;
}) {
  const gt = useGT();
  const hint = gt`Never sent to the agent. Start a line with [ ] for a to-do.`;
  // The text this editor last showed or wrote, so only changes from elsewhere replace its content.
  const shown = useRef(text);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        dropcursor: false,
        gapcursor: false,
        hardBreak: false,
        heading: false,
        horizontalRule: false,
        italic: false,
        link: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        trailingNode: false,
        underline: false,
      }),
      TaskList,
      TaskItem.configure({
        nested: false,
        a11y: {
          checkboxLabel: (node, checked) =>
            checked
              ? gt`Done: ${{ task: node.textContent }}`
              : gt`To-do: ${{ task: node.textContent }}`,
        },
      }),
    ],
    content: noteTextToDoc(text),
    editable,
    // Notes are plain text and to-dos; pasted Markdown stays literal.
    enablePasteRules: false,
    editorProps: {
      // Pasted lines read as the saved file would, so a pasted `- [ ]` line is a to-do at once.
      clipboardTextParser: (pasted, _context, _plain, view) =>
        Slice.maxOpen(view.state.schema.nodeFromJSON(noteTextToDoc(pasted)).content),
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": gt`Notes`,
        class: "thread-notes-editor min-h-14 py-2 pr-8 pl-2.5 outline-none",
      },
    },
    onUpdate: ({ editor: updated }) => {
      const next = noteDocToText(updated.getJSON());
      if (next === shown.current) return;
      shown.current = next;
      notes.change(threadRef, next);
    },
    onBlur: () => notes.flush(threadRef),
  });
  const inTodo = useEditorState({
    editor,
    selector: ({ editor: current }) => current?.isActive("taskItem") ?? false,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts notes changed outside this editor, such as to-dos added from a reply, into its document
  useEffect(() => {
    if (!editor || text === shown.current) return;
    shown.current = text;
    editor.commands.setContent(noteTextToDoc(text), { emitUpdate: false });
  }, [editor, text]);

  // A session's write access can drop and return while it reconnects; the editor keeps its caret.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the session's write access to the editor instance
  useEffect(() => {
    editor?.setEditable(editable, false);
  }, [editor, editable]);

  // The hint is read out only where it is shown: empty notes that can be typed in.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the visible hint onto the editor element ProseMirror owns
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const element = editor.view.dom;
    if (text === "" && editable) element.setAttribute("aria-placeholder", hint);
    else element.removeAttribute("aria-placeholder");
  }, [editor, text, editable, hint]);

  const { environmentId, threadId } = threadRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves typing at once when the window is hidden or closed or the editor goes away, and reads the notes again when the window comes back, as another window may have changed them
  useEffect(() => {
    const ref = { environmentId, threadId };
    const save = () => notes.flush(ref);
    const refresh = () => void notes.load(ref, { refresh: true });
    const onVisibilityChange = () => (document.visibilityState === "hidden" ? save() : refresh());
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", save);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("focus", refresh);
      // Saves at once on a thread switch too; not every browser fires blur on a removed editor.
      save();
    };
  }, [notes, environmentId, threadId]);

  return (
    <div className="relative mx-2.5 rounded-lg border border-border/60 bg-background/40 text-xs">
      <div data-thread-details-task-list className="max-h-64 overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
      {text === "" && editable ? (
        <p
          aria-hidden
          className="pointer-events-none absolute top-2 right-8 left-2.5 text-muted-foreground/70"
        >
          {hint}
        </p>
      ) : null}
      <Button
        variant="ghost-muted"
        size="icon-xs"
        className="absolute top-1 right-1"
        hidden={!editable}
        aria-label={inTodo ? gt`Make the to-do plain text` : gt`Make the line a to-do`}
        aria-pressed={inTodo}
        // Keeps the caret in the editor, so the button acts on the line being typed.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => editor?.chain().focus().toggleTaskList().run()}
      >
        <ListTodoIcon aria-hidden />
      </Button>
    </div>
  );
}
