import { mSource } from "gt-react";
import { expect, it } from "vite-plus/test";

import type { PanelMenuItem } from "./contextMenuPanel";
import { withCustomizeItem } from "./customizeThreadMenu";

const items = [
  { id: "pin", label: "Pin" },
  { id: "rename", label: "Rename…" },
  { id: "delete", label: "Delete" },
];

it("offers Customize after Rename, holding the menu only where the panel opens beside it", () => {
  const beside = withCustomizeItem(items, mSource, true);
  expect(beside.map((item) => item.id)).toEqual(["pin", "rename", "customize", "delete"]);
  expect((beside[2] as PanelMenuItem).keepsMenuOpen).toBe(true);
  const elsewhere = withCustomizeItem(items, mSource, false);
  expect((elsewhere[2] as PanelMenuItem).keepsMenuOpen).toBeUndefined();
  // A menu upstream rebuilt without a Rename still offers it.
  expect(withCustomizeItem(items.slice(0, 1), mSource, true).map((item) => item.id)).toEqual([
    "pin",
    "customize",
  ]);
});
