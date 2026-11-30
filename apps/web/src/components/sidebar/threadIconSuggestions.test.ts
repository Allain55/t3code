import { describe, expect, it } from "vite-plus/test";
import { lucideIconByName } from "../../lib/lucideIconByName";
import { THREAD_ICON_SUGGESTIONS } from "./threadIconSuggestions";

describe("THREAD_ICON_SUGGESTIONS", () => {
  it("offers each icon once, under a name Lucide resolves", () => {
    for (const name of THREAD_ICON_SUGGESTIONS) expect(lucideIconByName(name), name).toBeDefined();
    expect(new Set(THREAD_ICON_SUGGESTIONS).size).toBe(THREAD_ICON_SUGGESTIONS.length);
  });
});
