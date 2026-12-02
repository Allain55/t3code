/**
 * Fork: overrides THREAD_HISTORY_PAGE_POLICY so a thread opens with about its newest 8 prompts
 * whole; upstream's budget ends after 1–3 tool-heavy ones. The bytes stay below the web client's
 * thread cache limit (THREAD_CACHE_MAX_JSON_LENGTH), so an opened thread usually stays cached.
 */
export const THREAD_HISTORY_BUDGET: {
  readonly maxUserTurns?: number;
  readonly maxTurnItems?: number;
  readonly maxEncodedBytes?: number;
} = {
  maxUserTurns: 8,
  maxTurnItems: 1_500,
  maxEncodedBytes: 3.5 * 1_048_576,
};
