import { describe, it, expect, beforeEach } from "vitest";
import {
  CONSOLE_CAPACITY,
  CONSOLE_TEXT_LIMIT,
  push,
  drain,
  snapshot,
  resetConsoleBuffer,
  renderConsole,
} from "../src/console-buffer.ts";

// R5 — the page's own voice. A failed submit or a hydration throw is invisible
// to every other bcdp_* tool; the workaround was hand-writing a window.__err
// capture through bcdp_js and hoping the error had already happened.

describe("console buffer (R5)", () => {
  beforeEach(() => resetConsoleBuffer());

  it("records a console.error and hands it back on drain", () => {
    push("error", "Uncaught TypeError: x is undefined");
    const out = drain();
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]!.level).toBe("error");
    expect(out.entries[0]!.text).toContain("x is undefined");
    // drain CLEARS: a second read must not replay the same event.
    expect(drain().entries).toHaveLength(0);
  });

  it("keeps the newest when the buffer overflows, and says so", () => {
    for (let i = 0; i < CONSOLE_CAPACITY + 5; i += 1) push("log", `entry ${i}`);
    const out = snapshot();
    expect(out.entries).toHaveLength(CONSOLE_CAPACITY);
    expect(out.truncated).toBe(true);
    expect(out.dropped).toBe(5);
    // Newest survive: the first five were the ones dropped.
    expect(out.entries[0]!.text).toBe("entry 5");
    expect(out.entries.at(-1)!.text).toBe(`entry ${CONSOLE_CAPACITY + 4}`);
  });

  it("caps a single entry so one huge log cannot dominate the reply", () => {
    push("log", "x".repeat(CONSOLE_TEXT_LIMIT * 4));
    const entry = snapshot().entries[0]!;
    expect(entry.text.length).toBeLessThanOrEqual(CONSOLE_TEXT_LIMIT);
    expect(entry.text.endsWith("…")).toBe(true);
  });

  it("drops an empty event instead of storing a blank line", () => {
    expect(push("log", "   \n  ")).toBe(false);
    expect(snapshot().entries).toHaveLength(0);
  });

  it("collapses whitespace so a multi-line traceback stays one readable line", () => {
    push("exception", "Error: boom\n    at one.js:1\n    at two.js:2");
    expect(snapshot().entries[0]!.text).toBe("Error: boom at one.js:1 at two.js:2");
  });

  it("renders level + text, and announces dropped entries", () => {
    push("warn", "deprecated");
    push("error", "failed");
    const out = drain();
    const text = renderConsole(out.entries, 3);
    expect(text).toContain("[warn] deprecated");
    expect(text).toContain("[error] failed");
    expect(text).toContain("3 older entries dropped");
    expect(renderConsole([], 0)).toBe("no console output captured");
  });
});
