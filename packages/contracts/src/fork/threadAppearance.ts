import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { ProjectIconColor, ProjectIconOverride, ReceivedProjectIcon } from "../project.ts";

/** How the sidebar draws a thread: an accent colour and an icon in place of the project's. */
export const OrchestrationV2ThreadAppearance = Schema.Struct({
  icon: Schema.optional(Schema.NullOr(ReceivedProjectIcon)),
  color: Schema.optional(ProjectIconColor),
});
export type OrchestrationV2ThreadAppearance = typeof OrchestrationV2ThreadAppearance.Type;

/** In thread.metadata.update: an absent field is kept and null clears it. */
export const OrchestrationV2ThreadAppearanceUpdate = Schema.Struct({
  icon: Schema.optional(Schema.NullOr(ProjectIconOverride)),
  color: Schema.optional(Schema.NullOr(ProjectIconColor)),
});
export type OrchestrationV2ThreadAppearanceUpdate =
  typeof OrchestrationV2ThreadAppearanceUpdate.Type;

/**
 * A thread's appearance; absent or null, the sidebar draws the thread with its project's icon.
 * It is cosmetic, so a colour or icon this build cannot read drops it instead of the thread.
 */
export const ThreadAppearanceField = Schema.optional(
  Schema.NullOr(OrchestrationV2ThreadAppearance).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(null)),
  ),
);

/** In thread.metadata.update: null resets the appearance, absent leaves it unchanged. */
export const ThreadAppearanceUpdateField = Schema.optional(
  Schema.NullOr(OrchestrationV2ThreadAppearanceUpdate),
);
