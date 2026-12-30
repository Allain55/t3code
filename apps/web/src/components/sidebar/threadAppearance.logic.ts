import type {
  OrchestrationV2ThreadAppearance,
  OrchestrationV2ThreadAppearanceUpdate,
} from "@t3tools/contracts/fork/threadAppearance";
import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";

import { deriveProjectIdentity } from "../../projectIdentity";

/** The colour a thread icon takes when the thread has no accent: its project's. */
export function threadIconDefaultColor(
  project: {
    readonly title: string;
    readonly projectIcon?: ProjectIconOverride | null | undefined;
  } | null,
  threadTitle: string,
): ProjectIconColor {
  const projectIcon = project?.projectIcon;
  if (projectIcon != null && projectIcon.kind !== "emoji") return projectIcon.color;
  return deriveProjectIdentity(project?.title ?? threadTitle).color;
}

/** A new accent recolours the thread's icon as well, so the row keeps one colour. */
export function threadAppearanceColorUpdate(
  appearance: OrchestrationV2ThreadAppearance | null | undefined,
  color: ProjectIconColor | null,
  defaultColor: ProjectIconColor,
): OrchestrationV2ThreadAppearanceUpdate {
  const icon = appearance?.icon;
  return {
    color,
    ...(icon != null && icon.kind !== "emoji"
      ? { icon: { ...icon, color: color ?? defaultColor } }
      : {}),
  };
}
