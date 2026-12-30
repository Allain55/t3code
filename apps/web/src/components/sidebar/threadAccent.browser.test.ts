import { describe, expect, it } from "vite-plus/test";

import "~/index.css";
import { THREAD_ACCENT_CLASSES } from "../../fork/threadAppearance";

const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

/** A CSS colour's relative luminance (WCAG), with the browser's own colour parsing: a pixel painted
 * in it, read back as sRGB. */
function luminance(color: string): number {
  if (canvas === null) throw new Error("No 2D canvas");
  // A colour the canvas rejects would leave the previous fill and measure that instead.
  if (!CSS.supports("color", color)) throw new Error(`Not a CSS colour: ${color}`);
  canvas.fillStyle = color;
  canvas.fillRect(0, 0, 1, 1);
  // Array.from, not the typed array's map, which would round the results back to integers.
  const [r = 0, g = 0, b = 0] = Array.from(
    canvas.getImageData(0, 0, 1, 1).data.slice(0, 3),
    (channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    },
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function wcagContrast(a: string, b: string): number {
  const [lighter = 0, darker = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

// The standard sidebars, then custom-theme sidebars that are mid-grey, dark slate, saturated and pale.
const SIDEBARS = [null, "#777777", "#2e3440", "#1d4ed8", "#fef9c3"] as const;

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
        for (const [value, accentClassName] of Object.entries(THREAD_ACCENT_CLASSES)) {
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
    const row = document.createElement("div");
    row.className = `thread-accent ${THREAD_ACCENT_CLASSES.red}`;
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

  it("gives a status chip the sidebar's own text colours, also on a strong fill", () => {
    for (const appearance of ["light", "dark"] as const) {
      for (const sidebar of SIDEBARS) {
        using _colors = rootColors(appearance, sidebar);
        const paint = (parent: HTMLElement) => {
          const probe = document.createElement("span");
          probe.style.color = "var(--contrast-muted-foreground)";
          probe.style.borderColor = "var(--contrast-sidebar-foreground)";
          parent.append(probe);
          const style = getComputedStyle(probe);
          return `${style.color} ${style.borderTopColor}`;
        };
        const plain = document.createElement("div");
        document.body.append(plain);
        const row = document.createElement("div");
        row.className = `thread-accent thread-accent-strong ${THREAD_ACCENT_CLASSES.yellow}`;
        const chip = document.createElement("span");
        chip.className = "thread-accent-status";
        row.append(chip);
        document.body.append(row);
        try {
          expect(paint(chip), `${appearance} ${sidebar ?? "theme"}`).toBe(paint(plain));
        } finally {
          plain.remove();
          row.remove();
        }
      }
    }
  });

  it("paints the fill and its edge under the row's content", () => {
    const row = document.createElement("div");
    row.className = `relative isolate thread-accent ${THREAD_ACCENT_CLASSES.red}`;
    document.body.append(row);
    try {
      const fill = getComputedStyle(row, "::before");
      expect(fill.backgroundColor).toBe(
        paintedRow(`thread-accent ${THREAD_ACCENT_CLASSES.red}`).fill,
      );
      expect(fill.boxShadow).toContain("inset");
      expect([fill.position, fill.zIndex, fill.pointerEvents]).toEqual(["absolute", "-10", "none"]);
    } finally {
      row.remove();
    }
  });

  it("fills the open row more strongly than the rest", () => {
    const rest = paintedRow(`thread-accent ${THREAD_ACCENT_CLASSES.red}`).fill;
    const strong = paintedRow(
      `thread-accent thread-accent-strong ${THREAD_ACCENT_CLASSES.red}`,
    ).fill;
    expect(strong).not.toBe(rest);
  });
});
