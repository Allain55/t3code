import { showsWorkingSideChats } from "@t3tools/client-runtime/fork/sideChatRollup";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { msg, part, plural, useGT, type Msg } from "gt-react";
import { MessagesSquareIcon, type LucideProps } from "lucide-react";

import type { ThreadStatusPill } from "../components/Sidebar.logic";
import type { SidebarThreadSummary } from "../types";
import { cn } from "~/lib/utils";

// How the sidebar and the command palette show a thread's working side chats, which have no rows.

/** Working side chats' colour, apart from Working's blue and Input's indigo. */
// oxlint-disable-next-line shadcn/no-raw-colors -- a hue of its own; the theme has no teal
const SIDE_CHAT_CLASS_NAME = "text-teal-700 dark:text-teal-300";

/** Pulses in steps (status-pulse), so a row tells its side chats from its own Working. */
export function SideChatStatusIcon({ className, ...props }: LucideProps) {
  return (
    <MessagesSquareIcon
      {...props}
      className={cn("shrink-0 motion-safe:animate-status-pulse", className)}
    />
  );
}

const sideChatStatus = (gt: ReturnType<typeof useGT>, count: number) => ({
  label: gt`${plural({ count }, { "=1": "Side chat", other: part`${{ count }} side chats` })}`,
  icon: "sideChat" as const,
  className: SIDE_CHAT_CLASS_NAME,
});

/** A row's status, with working side chats in the place of Done or of none. */
export function withSideChatStatus<S extends { readonly icon: string }>(
  gt: ReturnType<typeof useGT>,
  thread: SidebarThreadSummary,
  status: S | null,
) {
  return (status === null || status.icon === "done") && showsWorkingSideChats(thread)
    ? sideChatStatus(gt, thread.workingSideChats.count)
    : status;
}

/**
 * A collapsed group heading's status. Its members' working side chats count as work, so they take
 * the place of a waiting or finished member's status, or of none, as they do in the folder dot.
 */
export function withGroupSideChatStatus<S extends { readonly icon: string }>(
  gt: ReturnType<typeof useGT>,
  members: readonly SidebarThreadSummary[],
  status: S | null,
) {
  if (status !== null && status.icon !== "done" && status.icon !== "waiting") return status;
  for (const member of members) {
    if (resolveThreadListRowStatus(member) === "ready" && showsWorkingSideChats(member)) {
      return sideChatStatus(gt, member.workingSideChats.count);
    }
  }
  return status;
}

/** When the time in a row's status started: its longest-working side chat's, if it shows those. */
export const sideChatsStartedAt = (
  status: { readonly icon: string },
  thread: Pick<SidebarThreadSummary, "workingSideChats">,
) => (status.icon === "sideChat" ? (thread.workingSideChats?.startedAt ?? null) : null);

const sideChatsLabel = (gt: ReturnType<typeof useGT>, count: number) =>
  gt`${plural(
    { count },
    {
      one: part`${{ count }} side chat working`,
      other: part`${{ count }} side chats working`,
    },
  )}`;

// A connection status means the side chats' state is stale, like the row's own.
const showsBesideStatus = (status: { readonly icon: string } | null) =>
  status?.icon !== "sideChat" && status?.icon !== "connection";

/** A row's status for speech, with its working side chats. */
export function withSideChatsSpoken(
  gt: ReturnType<typeof useGT>,
  thread: Pick<SidebarThreadSummary, "workingSideChats">,
  status: { readonly icon: string; readonly label: string } | null,
): string | null {
  const count = thread.workingSideChats?.count;
  if (count === undefined || status?.icon === "connection") return status?.label ?? null;
  const spoken = sideChatsLabel(gt, count);
  return status === null || status.icon === "sideChat" ? spoken : `${status.label}, ${spoken}`;
}

/**
 * The side chats working beside a row's own status. `standalone`: beside its time instead, when it
 * has no status, so it takes a chip of its own on an accent row.
 */
export function SideChatsBadge(props: {
  readonly thread: Pick<SidebarThreadSummary, "workingSideChats">;
  readonly status: { readonly icon: string } | null;
  readonly standalone?: boolean;
}) {
  const gt = useGT();
  const count = props.thread.workingSideChats?.count;
  if (count === undefined || !showsBesideStatus(props.status)) return null;
  return (
    <span
      role="img"
      aria-label={sideChatsLabel(gt, count)}
      className={cn(
        "inline-flex items-center gap-0.5",
        props.standalone ? "thread-accent-status ml-1 font-medium" : "ml-0.5",
        SIDE_CHAT_CLASS_NAME,
      )}
    >
      <SideChatStatusIcon aria-hidden className="size-3.5" />
      {count}
    </span>
  );
}

const COMPLETED = msg("Completed");

/** The command palette's status pill, with working side chats in the place of Completed. */
export function withSideChatPill(
  thread: SidebarThreadSummary,
  pill: ThreadStatusPill | null,
): ThreadStatusPill | null {
  if ((pill !== null && pill.label !== COMPLETED) || !showsWorkingSideChats(thread)) return pill;
  const { count } = thread.workingSideChats;
  return {
    // A counted message is a `Msg`, which `useMessages()` renders too; upstream types only strings.
    label:
      msg`${plural({ count }, { "=1": "Side chat", other: part`${{ count }} side chats` })}` as Msg &
        string,
    colorClass: SIDE_CHAT_CLASS_NAME,
    dotClass: "bg-teal-500 dark:bg-teal-300/90",
    pulse: true,
  };
}
