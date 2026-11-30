import { describe, expect, it } from "vite-plus/test";

import { threadAppearanceColorUpdate } from "./threadAppearance.logic";

describe("threadAppearanceColorUpdate", () => {
  const rocket = { kind: "lucide", name: "rocket", color: "rose" } as const;
  const monogram = { kind: "monogram", text: "AB", color: "rose" } as const;
  const emoji = { kind: "emoji", emoji: "🚀" } as const;

  it.each([
    ["no icon", undefined, "teal", { color: "teal" }],
    ["a lucide icon", rocket, "teal", { color: "teal", icon: { ...rocket, color: "teal" } }],
    ["a monogram", monogram, "teal", { color: "teal", icon: { ...monogram, color: "teal" } }],
    ["an emoji", emoji, "teal", { color: "teal" }],
    // Clearing the colour keeps the icon, drawn in the thread's default colour.
    ["a cleared colour", rocket, null, { color: null, icon: { ...rocket, color: "blue" } }],
  ] as const)("recolours %s with the accent", (_, icon, color, expected) => {
    expect(
      threadAppearanceColorUpdate(icon === undefined ? undefined : { icon }, color, "blue"),
    ).toEqual(expected);
  });
});
