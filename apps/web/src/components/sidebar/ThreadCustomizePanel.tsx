import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadAppearanceUpdate } from "@t3tools/contracts/fork/threadAppearance";
import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import { T, useGT, useMessages } from "gt-react";
import { CircleDashedIcon } from "lucide-react";
import { createElement, useId, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "~/lib/utils";
import { lucideIconByName } from "../../lib/lucideIconByName";
import { deriveProjectIdentity } from "../../projectIdentity";
import {
  filterProjectIconNames,
  isValidProjectMonogram,
  PROJECT_ICON_COLORS,
  projectIconColorClassName,
} from "../../projectIconOptions";
import { useProjects, useThreadShell } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { ProjectMonogram } from "../ProjectMonogram";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { threadAppearanceColorUpdate, threadIconDefaultColor } from "./threadAppearance.logic";
import { THREAD_ICON_SUGGESTIONS } from "./threadIconSuggestions";

const SWATCH_CLASS_NAME =
  "flex size-6 items-center justify-center rounded-full border border-transparent outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function iconLabel(name: string): string {
  return name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function isComposing(event: KeyboardEvent) {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

export default function ThreadCustomizePanel({
  threadRef,
  onDone,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const id = useId();
  const thread = useThreadShell(threadRef);
  const projects = useProjects();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const initialIcon = thread?.appearance?.icon ?? null;
  // The title can change while the popover is open (generated titles, other clients), so only an
  // edit of the field renames the thread.
  const [initialTitle] = useState(thread?.title ?? "");
  const [title, setTitle] = useState(initialTitle);
  const [iconMode, setIconMode] = useState<"lucide" | "monogram">(
    initialIcon?.kind === "monogram" ? "monogram" : "lucide",
  );
  const [letters, setLetters] = useState(initialIcon?.kind === "monogram" ? initialIcon.text : "");
  const [query, setQuery] = useState("");
  // Escape closes the popover, which blurs the field; the blur must not save what Escape dropped.
  const discardOnBlur = useRef(false);
  // Enter saves, and the blur after it would save again before the shell catches up.
  const pending = useRef<{ title: string | null; monogram: string | null }>({
    title: null,
    monogram: null,
  });
  if (thread === null) return null;

  const project =
    projects.find(
      (candidate) =>
        candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
    ) ?? null;
  const appearance = thread.appearance ?? null;
  const icon = appearance?.icon ?? null;
  const defaultColor = threadIconDefaultColor(project, thread.title);
  const iconColor = appearance?.color ?? defaultColor;
  const monogram = letters.normalize("NFKC").trim().toUpperCase();
  const validMonogram = isValidProjectMonogram(monogram);
  const icons = query.trim() ? filterProjectIconNames(query) : THREAD_ICON_SUGGESTIONS;

  const update = async (
    input: {
      readonly title?: string;
      readonly appearance?: OrchestrationV2ThreadAppearanceUpdate | null;
    },
    failureTitle: string,
  ) => {
    const result = await updateThreadMetadata({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, ...input },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: failureTitle,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
            gt`An error occurred.`,
        }),
      );
    }
  };
  const updateAppearance = (next: OrchestrationV2ThreadAppearanceUpdate | null) =>
    update({ appearance: next }, gt`Failed to customize thread`);
  const setColor = (color: ProjectIconColor | null) =>
    void updateAppearance(threadAppearanceColorUpdate(appearance, color, defaultColor));
  const setIcon = (next: ProjectIconOverride | null) => updateAppearance({ icon: next });
  // False when the field held no usable name, so Enter keeps the panel open on it.
  const commitTitle = (): boolean => {
    const trimmed = title.trim();
    if (trimmed === initialTitle || trimmed === thread.title || trimmed === pending.current.title) {
      return true;
    }
    if (trimmed.length === 0) {
      setTitle(thread.title);
      toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
      return false;
    }
    pending.current.title = trimmed;
    void update({ title: trimmed }, gt`Failed to rename thread`).then(() => {
      pending.current.title = null;
    });
    return true;
  };
  const commitLetters = () => {
    if (!validMonogram || monogram === pending.current.monogram) return;
    if (icon?.kind === "monogram" && icon.text === monogram) return;
    pending.current.monogram = monogram;
    void setIcon({ kind: "monogram", text: monogram, color: iconColor }).then(() => {
      pending.current.monogram = null;
    });
  };
  const handleBlur = (commit: () => unknown) => {
    if (discardOnBlur.current) {
      discardOnBlur.current = false;
      return;
    }
    commit();
  };
  const handleFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>, commit: () => unknown) => {
    if (isComposing(event)) return;
    if (event.key === "Enter") commit();
    if (event.key === "Escape") discardOnBlur.current = true;
  };
  // Renaming ends the visit: Enter saves the name and closes the panel, as Done does.
  const handleNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(event) || event.key !== "Enter") {
      handleFieldKeyDown(event, commitTitle);
      return;
    }
    if (commitTitle()) onDone();
  };

  return (
    <div className="flex flex-col gap-3 py-1">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-xs font-medium text-muted-foreground">
          <T>Name</T>
        </label>
        <Input
          id={`${id}-name`}
          size="sm"
          value={title}
          autoComplete="off"
          onChange={(event) => setTitle(event.currentTarget.value)}
          onBlur={() => handleBlur(commitTitle)}
          onKeyDown={handleNameKeyDown}
        />
      </div>

      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">
          <T>Color</T>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={gt`Thread color`}>
          <button
            type="button"
            aria-label={gt`Default color`}
            aria-pressed={appearance?.color === undefined}
            className={cn(
              SWATCH_CLASS_NAME,
              "text-muted-foreground",
              appearance?.color === undefined && "border-foreground/64",
            )}
            onClick={() => setColor(null)}
          >
            <CircleDashedIcon className="size-4" />
          </button>
          {PROJECT_ICON_COLORS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-label={messages(option.label)}
              aria-pressed={appearance?.color === option.value}
              className={cn(
                SWATCH_CLASS_NAME,
                appearance?.color === option.value && "border-foreground/64",
              )}
              onClick={() => setColor(option.value)}
            >
              <span className={cn("size-4 rounded-full", option.swatchClassName)} />
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            <T>Icon</T>
          </span>
          <Button
            size="micro"
            variant="ghost-muted"
            disabled={icon === null}
            onClick={() => void setIcon(null)}
          >
            <T>Remove icon</T>
          </Button>
          <div className="ms-auto">
            <ToggleGroup
              aria-label={gt`Icon type`}
              variant="segmented"
              size="sm"
              value={[iconMode]}
              onValueChange={(next) => {
                const value = next[0];
                if (value === "lucide" || value === "monogram") setIconMode(value);
              }}
            >
              <Toggle value="lucide">
                <T>Icons</T>
              </Toggle>
              <Toggle value="monogram">
                <T>Letters</T>
              </Toggle>
            </ToggleGroup>
          </div>
        </div>
        {iconMode === "lucide" ? (
          <>
            <Input
              type="text"
              role="searchbox"
              size="sm"
              value={query}
              aria-label={gt`Search Lucide icons`}
              placeholder={gt`Search all Lucide icons`}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || isComposing(event) || !query) return;
                event.stopPropagation();
                setQuery("");
              }}
            />
            {/* ScrollArea's own size-full beats a height class, so the wrapper sets the height. */}
            <div className="mt-1.5 h-32">
              <ScrollArea scrollFade>
                {icons.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    <T>No icons found.</T>
                  </p>
                ) : (
                  <div className="grid grid-cols-8 gap-0.5 p-0.5">
                    {icons.map((name) => {
                      const selected = icon?.kind === "lucide" && icon.name === name;
                      const Icon = lucideIconByName(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          aria-label={iconLabel(name)}
                          aria-pressed={selected}
                          className={cn(
                            "flex aspect-square items-center justify-center rounded-md border border-transparent outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            selected && "border-border bg-accent",
                            projectIconColorClassName(iconColor),
                          )}
                          onClick={() => {
                            if (!selected) void setIcon({ kind: "lucide", name, color: iconColor });
                          }}
                        >
                          {Icon ? createElement(Icon, { className: "size-4" }) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <ProjectMonogram
              text={validMonogram ? monogram : deriveProjectIdentity(thread.title).monogram}
              color={iconColor}
              className="size-8"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Input
                size="sm"
                value={letters}
                aria-label={gt`Letters`}
                aria-describedby={`${id}-monogram-hint`}
                aria-invalid={letters.trim().length > 0 && !validMonogram}
                autoComplete="off"
                onChange={(event) => setLetters(event.currentTarget.value)}
                onBlur={() => handleBlur(commitLetters)}
                onKeyDown={(event) => handleFieldKeyDown(event, commitLetters)}
              />
              <p id={`${id}-monogram-hint`} className="text-xs text-muted-foreground">
                <T>One or two letters or numbers.</T>
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="-mx-3 flex items-center justify-between gap-2 border-t border-border/60 px-3 pt-2">
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={appearance === null}
          onClick={() => void updateAppearance(null)}
        >
          <T>Reset</T>
        </Button>
        <Button size="sm" variant="outline" onClick={onDone}>
          <T>Done</T>
        </Button>
      </div>
    </div>
  );
}
