import type { OrchestrationV2ThreadAppearanceUpdate } from "@t3tools/contracts/fork/threadAppearance";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ServerCommand,
} from "@t3tools/contracts/orchestrationV2";

type ThreadMetadataUpdateCommand = Extract<
  OrchestrationV2ServerCommand,
  { readonly type: "thread.metadata.update" }
>;

const monogramSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Null clears the appearance. Inside one, an absent field keeps its value and null clears it. */
function applyUpdate(
  thread: OrchestrationV2AppThread,
  update: OrchestrationV2ThreadAppearanceUpdate | null,
): OrchestrationV2AppThread {
  const { appearance: current, ...rest } = thread;
  const icon =
    update === null ? null : update.icon === undefined ? (current?.icon ?? null) : update.icon;
  const color =
    update === null ? null : update.color === undefined ? (current?.color ?? null) : update.color;
  if (icon === null && color === null) return rest;
  return {
    ...rest,
    appearance: { ...(icon === null ? {} : { icon }), ...(color === null ? {} : { color }) },
  };
}

/** The thread with the command's appearance change, if it has one. */
export function withThreadAppearance(
  thread: OrchestrationV2AppThread,
  command: ThreadMetadataUpdateCommand,
): OrchestrationV2AppThread {
  return command.appearance === undefined ? thread : applyUpdate(thread, command.appearance);
}

/** Why the server refuses a command's appearance, or null. */
export function threadAppearanceProblem(
  command: Pick<OrchestrationV2ServerCommand, "type">,
): string | null {
  const icon =
    command.type === "thread.metadata.update"
      ? (command as ThreadMetadataUpdateCommand).appearance?.icon
      : undefined;
  return icon?.kind === "monogram" && Array.from(monogramSegmenter.segment(icon.text)).length > 2
    ? "Thread monograms must contain at most two characters."
    : null;
}

/** Appearance is cosmetic, so changing only it keeps the thread's place in activity-sorted lists. */
export function isAppearanceOnlyUpdate(command: ThreadMetadataUpdateCommand): boolean {
  const { type: _type, commandId: _commandId, threadId: _threadId, appearance, ...rest } = command;
  return appearance !== undefined && Object.values(rest).every((value) => value === undefined);
}
