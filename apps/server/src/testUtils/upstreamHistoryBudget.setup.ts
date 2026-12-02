import { vi } from "vite-plus/test";

// Fork: upstream's tests size their fixtures for its history budget, so they run without the
// fork's override. threadHistoryBudget.test.ts opts back in.
vi.mock("../orchestration-v2/threadHistoryBudget.ts", () => ({ THREAD_HISTORY_BUDGET: {} }));
