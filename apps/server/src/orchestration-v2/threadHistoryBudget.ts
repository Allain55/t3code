/**
 * How much history a thread opens with. Upstream's 10 prompts, 500 turn rows and 1 MiB end
 * after 1–3 prompts in tool-heavy threads; this fork opens about 8 of them whole.
 */
export const THREAD_HISTORY_BUDGET = {
  maxUserTurns: 8,
  maxTurnItems: 1_500,
  maxEncodedBytes: 8 * 1_048_576,
} as const;
