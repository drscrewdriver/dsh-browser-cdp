import { describe, it, expect, beforeEach } from "vitest";
import { staleRefFailure } from "../src/index.ts";
import { remember, resetGenerations } from "../src/ref-generations.ts";

// R2 — a stale @N must fail BEFORE any page call.
//
// The bug this pins: bcdp_* runs as a fresh subprocess with a fresh ref map, so
// an @N carried over from an older snapshot does not miss — it resolves to
// whatever element holds that number now, and the click lands on the wrong
// control. The gate is the only thing standing between "the model used a stale
// ref" and "the model silently clicked Delete".

describe("staleRefFailure (R2)", () => {
  beforeEach(() => resetGenerations());

  it("fails closed on a ref from a generation it no longer holds", () => {
    remember("snap-old-1", [1, 2, 3]);
    remember("snap-mid-2", [4, 5]);
    remember("snap-new-3", [6]); // snap-old-1 has now fallen out of the window

    const failure = staleRefFailure({ selector: "@7", snapId: "snap-old-1" });
    expect(failure).not.toBeNull();
    expect(failure).toMatchObject({ ok: false, code: "STALE_REF", retry: "reobserve", actionSent: false });
    expect(String(failure!.text)).toContain("snap-old-1");
  });

  it("also catches the ref=N spelling", () => {
    remember("snap-a", [1]);
    remember("snap-b", [2]);
    remember("snap-c", [3]);
    expect(staleRefFailure({ selector: "ref=4", snapId: "snap-a" })).toMatchObject({ code: "STALE_REF" });
  });

  it("lets the previous generation through — capacity 2 exists for that loop", () => {
    remember("snap-a", [1]);
    remember("snap-b", [2]);
    expect(staleRefFailure({ selector: "@2", snapId: "snap-a" })).toBeNull();
  });

  it("does not gate a loc= / CSS selector: those resolve against the live page", () => {
    expect(staleRefFailure({ selector: 'loc=css:#save', snapId: "snap-never-minted" })).toBeNull();
    expect(staleRefFailure({ selector: "button.save", snapId: "snap-never-minted" })).toBeNull();
  });

  it("does not gate when no generation is declared (@N means 'now')", () => {
    expect(staleRefFailure({ selector: "@7" })).toBeNull();
  });

  it("does not gate a coordinate click, which carries no ref at all", () => {
    expect(staleRefFailure({ x: 10, y: 20, snapId: "snap-never-minted" })).toBeNull();
  });
});
