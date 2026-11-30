import { modeLrgb, modeOklab, modeOklch, modeRgb, useMode, wcagContrast } from "culori/fn";
import { describe, expect, it } from "vite-plus/test";

import "~/index.css";
import { PROJECT_ICON_COLORS } from "../../projectIconColors";

for (const mode of [modeRgb, modeLrgb, modeOklab, modeOklch]) useMode(mode);

// The standard sidebars, then custom-theme sidebars that are mid-grey, saturated and pale.
const SIDEBARS = [null, "#777777", "#1d4ed8", "#fef9c3"] as const;

function rootColors(appearance: "light" | "dark", sidebar: string | null): Disposable {
  const root = document.documentElement;
  root.classList.toggle("dark", appearance === "dark");
  if (sidebar !== null) root.style.setProperty("--sidebar", sidebar);
  return {
    [Symbol.dispose]: () => {
      root.classList.remove("dark");
      root.style.removeProperty("--sidebar");
    },
  };
}

function paintedRow(
  className: string,
  strength?: string,
): { fill: string; text: string; mutedText: string } {
  const row = document.createElement("div");
  row.className = className;
  // A hovered row's strength, which a test cannot hover into.
  if (strength !== undefined) row.style.setProperty("--thread-accent-strength", strength);
  const probe = document.createElement("span");
  probe.style.backgroundColor = "var(--thread-accent-fill)";
  probe.style.color = "var(--contrast-sidebar-foreground)";
  probe.style.borderColor = "var(--contrast-sidebar-muted-foreground)";
  row.append(probe);
  document.body.append(row);
  try {
    const style = getComputedStyle(probe);
    return { fill: style.backgroundColor, text: style.color, mutedText: style.borderTopColor };
  } finally {
    row.remove();
  }
}

describe("thread accent rows", () => {
  it("keep their text readable on every colour, strength, appearance and sidebar", () => {
    for (const appearance of ["light", "dark"] as const) {
      for (const sidebar of SIDEBARS) {
        using _colors = rootColors(appearance, sidebar);
        for (const { value, accentClassName } of PROJECT_ICON_COLORS) {
          for (const state of ["rest", "hover", "strong"] as const) {
            const label = `${appearance} ${sidebar ?? "theme"} ${value} ${state}`;
            const row = paintedRow(
              `thread-accent ${accentClassName}${state === "strong" ? " thread-accent-strong" : ""}`,
              state === "hover" ? "48%" : undefined,
            );
            expect(wcagContrast(row.text, row.fill), label).toBeGreaterThanOrEqual(4.5);
            expect(wcagContrast(row.mutedText, row.fill), label).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  it("puts status labels back on the sidebar's colour, which their colours are chosen for", () => {
    const red = PROJECT_ICON_COLORS.find((color) => color.value === "red")!;
    const row = document.createElement("div");
    row.className = `thread-accent ${red.accentClassName}`;
    const status = document.createElement("span");
    status.className = "thread-accent-status";
    const sidebar = document.createElement("span");
    sidebar.style.backgroundColor = "var(--sidebar)";
    row.append(status, sidebar);
    document.body.append(row);
    try {
      expect(getComputedStyle(status).backgroundColor).toBe(
        getComputedStyle(sidebar).backgroundColor,
      );
    } finally {
      row.remove();
    }
  });

  it("fills the open row more strongly than the rest", () => {
    const red = PROJECT_ICON_COLORS.find((color) => color.value === "red")!;
    const rest = paintedRow(`thread-accent ${red.accentClassName}`).fill;
    const strong = paintedRow(`thread-accent thread-accent-strong ${red.accentClassName}`).fill;
    expect(strong).not.toBe(rest);
  });
});
