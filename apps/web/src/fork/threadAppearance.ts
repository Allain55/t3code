import type { ProjectIconColor } from "@t3tools/contracts/project";

import type { ProjectFaviconProject } from "../components/ProjectFavicon";
import type { SidebarThreadSummary } from "../types";
import { cn } from "~/lib/utils";

/** Each sets `--thread-accent`, the hue the `thread-accent` row styles (fork.css) fill with. */
export const THREAD_ACCENT_CLASSES: Record<ProjectIconColor, string> = {
  gray: "[--thread-accent:var(--color-gray-500)]",
  red: "[--thread-accent:var(--color-red-500)]",
  orange: "[--thread-accent:var(--color-orange-500)]",
  amber: "[--thread-accent:var(--color-amber-500)]",
  yellow: "[--thread-accent:var(--color-yellow-500)]",
  lime: "[--thread-accent:var(--color-lime-500)]",
  green: "[--thread-accent:var(--color-green-500)]",
  emerald: "[--thread-accent:var(--color-emerald-500)]",
  teal: "[--thread-accent:var(--color-teal-500)]",
  cyan: "[--thread-accent:var(--color-cyan-500)]",
  sky: "[--thread-accent:var(--color-sky-500)]",
  blue: "[--thread-accent:var(--color-blue-500)]",
  indigo: "[--thread-accent:var(--color-indigo-500)]",
  violet: "[--thread-accent:var(--color-violet-500)]",
  purple: "[--thread-accent:var(--color-purple-500)]",
  fuchsia: "[--thread-accent:var(--color-fuchsia-500)]",
  pink: "[--thread-accent:var(--color-pink-500)]",
  rose: "[--thread-accent:var(--color-rose-500)]",
};

/**
 * The classes of a sidebar row whose thread has an accent colour, or null: its fill, over the
 * row's state background and under its content, and text that stays readable on it (fork.css).
 */
export function threadAccentRowClassName(
  thread: Pick<SidebarThreadSummary, "appearance">,
  emphasized: boolean,
): string | null {
  const color = thread.appearance?.color;
  if (color === undefined) return null;
  return cn(
    "relative isolate thread-accent",
    THREAD_ACCENT_CLASSES[color],
    emphasized && "thread-accent-strong",
  );
}

type IconThread = Pick<SidebarThreadSummary, "environmentId" | "title" | "appearance">;

const ownIconProjects = new WeakMap<IconThread, ProjectFaviconProject>();

/** What a thread's row draws as its project icon: the thread's own icon, else its project's. */
export function threadIconProject(
  thread: IconThread,
  project: ProjectFaviconProject | null,
): ProjectFaviconProject | null {
  const icon = thread.appearance?.icon;
  if (icon == null) return project;
  let own = ownIconProjects.get(thread);
  if (own === undefined) {
    // An icon override draws without reading the favicon fields.
    own = {
      environmentId: thread.environmentId,
      workspaceRoot: "",
      title: thread.title,
      faviconPath: null,
      projectIcon: icon,
    };
    ownIconProjects.set(thread, own);
  }
  return own;
}
