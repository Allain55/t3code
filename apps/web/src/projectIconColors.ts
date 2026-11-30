import type { ProjectIconColor } from "@t3tools/contracts";
import { msg } from "gt-react";

export const PROJECT_ICON_COLORS: ReadonlyArray<{
  readonly value: ProjectIconColor;
  readonly label: string;
  readonly className: string;
  readonly swatchClassName: string;
  /** A thread row's tint and edge in this colour, at the strength of the open row. */
  readonly accentClassName: string;
}> = [
  {
    value: "gray",
    label: msg("Gray", { $context: "colour name, project icon colour" }),
    className: "text-gray-600 dark:text-gray-400",
    swatchClassName: "bg-gray-500",
    accentClassName: "bg-gray-500/12 ring-gray-500/50 dark:bg-gray-400/20 dark:ring-gray-400/50",
  },
  {
    value: "red",
    label: msg("Red", { $context: "colour name, project icon colour" }),
    className: "text-red-600 dark:text-red-400",
    swatchClassName: "bg-red-500",
    accentClassName: "bg-red-500/12 ring-red-500/50 dark:bg-red-400/20 dark:ring-red-400/50",
  },
  {
    value: "orange",
    label: msg("Orange", { $context: "colour name, project icon colour" }),
    className: "text-orange-600 dark:text-orange-400",
    swatchClassName: "bg-orange-500",
    accentClassName:
      "bg-orange-500/12 ring-orange-500/50 dark:bg-orange-400/20 dark:ring-orange-400/50",
  },
  {
    value: "amber",
    label: msg("Amber", { $context: "colour name, project icon colour" }),
    className: "text-amber-600 dark:text-amber-400",
    swatchClassName: "bg-amber-500",
    accentClassName:
      "bg-amber-500/12 ring-amber-500/50 dark:bg-amber-400/20 dark:ring-amber-400/50",
  },
  {
    value: "yellow",
    label: msg("Yellow", { $context: "colour name, project icon colour" }),
    className: "text-yellow-600 dark:text-yellow-400",
    swatchClassName: "bg-yellow-500",
    accentClassName:
      "bg-yellow-500/12 ring-yellow-500/50 dark:bg-yellow-400/20 dark:ring-yellow-400/50",
  },
  {
    value: "lime",
    label: msg("Lime", { $context: "colour name, project icon colour" }),
    className: "text-lime-600 dark:text-lime-400",
    swatchClassName: "bg-lime-500",
    accentClassName: "bg-lime-500/12 ring-lime-500/50 dark:bg-lime-400/20 dark:ring-lime-400/50",
  },
  {
    value: "green",
    label: msg("Green", { $context: "colour name, project icon colour" }),
    className: "text-green-600 dark:text-green-400",
    swatchClassName: "bg-green-500",
    accentClassName:
      "bg-green-500/12 ring-green-500/50 dark:bg-green-400/20 dark:ring-green-400/50",
  },
  {
    value: "emerald",
    label: msg("Emerald", { $context: "colour name, project icon colour" }),
    className: "text-emerald-600 dark:text-emerald-400",
    swatchClassName: "bg-emerald-500",
    accentClassName:
      "bg-emerald-500/12 ring-emerald-500/50 dark:bg-emerald-400/20 dark:ring-emerald-400/50",
  },
  {
    value: "teal",
    label: msg("Teal", { $context: "colour name, project icon colour" }),
    className: "text-teal-600 dark:text-teal-400",
    swatchClassName: "bg-teal-500",
    accentClassName: "bg-teal-500/12 ring-teal-500/50 dark:bg-teal-400/20 dark:ring-teal-400/50",
  },
  {
    value: "cyan",
    label: msg("Cyan", { $context: "colour name, project icon colour" }),
    className: "text-cyan-600 dark:text-cyan-400",
    swatchClassName: "bg-cyan-500",
    accentClassName: "bg-cyan-500/12 ring-cyan-500/50 dark:bg-cyan-400/20 dark:ring-cyan-400/50",
  },
  {
    value: "sky",
    label: msg("Sky", { $context: "colour name, project icon colour" }),
    className: "text-sky-600 dark:text-sky-400",
    swatchClassName: "bg-sky-500",
    accentClassName: "bg-sky-500/12 ring-sky-500/50 dark:bg-sky-400/20 dark:ring-sky-400/50",
  },
  {
    value: "blue",
    label: msg("Blue", { $context: "colour name, project icon colour" }),
    className: "text-blue-600 dark:text-blue-400",
    swatchClassName: "bg-blue-500",
    accentClassName: "bg-blue-500/12 ring-blue-500/50 dark:bg-blue-400/20 dark:ring-blue-400/50",
  },
  {
    value: "indigo",
    label: msg("Indigo", { $context: "colour name, project icon colour" }),
    className: "text-indigo-600 dark:text-indigo-400",
    swatchClassName: "bg-indigo-500",
    accentClassName:
      "bg-indigo-500/12 ring-indigo-500/50 dark:bg-indigo-400/20 dark:ring-indigo-400/50",
  },
  {
    value: "violet",
    label: msg("Violet", { $context: "colour name, project icon colour" }),
    className: "text-violet-600 dark:text-violet-400",
    swatchClassName: "bg-violet-500",
    accentClassName:
      "bg-violet-500/12 ring-violet-500/50 dark:bg-violet-400/20 dark:ring-violet-400/50",
  },
  {
    value: "purple",
    label: msg("Purple", { $context: "colour name, project icon colour" }),
    className: "text-purple-600 dark:text-purple-400",
    swatchClassName: "bg-purple-500",
    accentClassName:
      "bg-purple-500/12 ring-purple-500/50 dark:bg-purple-400/20 dark:ring-purple-400/50",
  },
  {
    value: "fuchsia",
    label: msg("Fuchsia", { $context: "colour name, project icon colour" }),
    className: "text-fuchsia-600 dark:text-fuchsia-400",
    swatchClassName: "bg-fuchsia-500",
    accentClassName:
      "bg-fuchsia-500/12 ring-fuchsia-500/50 dark:bg-fuchsia-400/20 dark:ring-fuchsia-400/50",
  },
  {
    value: "pink",
    label: msg("Pink", { $context: "colour name, project icon colour" }),
    className: "text-pink-600 dark:text-pink-400",
    swatchClassName: "bg-pink-500",
    accentClassName: "bg-pink-500/12 ring-pink-500/50 dark:bg-pink-400/20 dark:ring-pink-400/50",
  },
  {
    value: "rose",
    label: msg("Rose", { $context: "colour name, project icon colour" }),
    className: "text-rose-600 dark:text-rose-400",
    swatchClassName: "bg-rose-500",
    accentClassName: "bg-rose-500/12 ring-rose-500/50 dark:bg-rose-400/20 dark:ring-rose-400/50",
  },
];

const PROJECT_ICON_COLOR_CLASSES = Object.fromEntries(
  PROJECT_ICON_COLORS.map(({ value, className }) => [value, className]),
) as Record<ProjectIconColor, string>;

export function projectIconColorClassName(color: ProjectIconColor): string {
  return PROJECT_ICON_COLOR_CLASSES[color];
}

const PROJECT_ICON_ACCENT_CLASSES = Object.fromEntries(
  PROJECT_ICON_COLORS.map(({ value, accentClassName }) => [value, accentClassName]),
) as Record<ProjectIconColor, string>;

export function projectIconAccentClassName(color: ProjectIconColor): string {
  return PROJECT_ICON_ACCENT_CLASSES[color];
}
