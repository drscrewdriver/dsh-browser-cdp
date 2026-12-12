import { describe, it, expect, beforeEach } from "vitest";
import {
  GENERATION_CAPACITY,
  mintSnapId,
  remember,
  isCurrent,
  isKnown,
  anchorsFor,
  previousGeneration,
  resetGenerations,
} from "../src/ref-generations.ts";
import { anchorFor, isAnchorFormat } from "../src/jev/anchors.ts";

// R2: the generation table is the bookkeeping that makes "this @N is stale"
// answerable at all. Without it the host knows no snapshot produced any
// backendNodeId (findings F4b), so every ref looks equally valid and a stale one
// silently resolves to whatever holds that number now.

describe("ref generations", () => {
  beforeEach(() => resetGenerations());

  it("keeps two generations and forgets the third", () => {
    const first = remember(mintSnapId(1), [10, 11]);
    const second = remember(mintSnapId(2), [12]);
    const third = remember(mintSnapId(3), [13]);
    // Two, not one: "snapshot, act, snapshot, act" is the common loop, and a
    // capacity of 1 would make every second call look stale.
    expect(GENERATION_CAPACITY).toBe(2);
    expect(isKnown(first.snapId)).toBe(false);
    expect(isKnown(second.snapId)).toBe(true);
    expect(isKnown(third.snapId)).toBe(true);
    expect(isCurrent(third.snapId)).toBe(true);
    expect(isCurrent(second.snapId)).toBe(false);
    expect(previousGeneration()?.snapId).toBe(second.snapId);
  });

  it("mints distinct ids inside the same millisecond", () => {
    const a = mintSnapId(1000);
    const b = mintSnapId(1000);
    expect(a).not.toBe(b);
    expect(a.startsWith("snap-1000-")).toBe(true);
  });

  it("anchors a generation with the same sb- fingerprint the codebase already uses", () => {
    const generation = remember("snap-1-1", [42]);
    const expected = anchorFor("snap-1-1", 42);
    expect(isAnchorFormat(expected)).toBe(true);
    expect(generation.anchors.has(expected)).toBe(true);
    expect(anchorsFor("snap-1-1")?.has(expected)).toBe(true);
    // The same node in a different generation must not collide: that is the
    // whole basis for saying an @N from an older snapshot is a different thing.
    expect(anchorFor("snap-2-1", 42)).not.toBe(expected);
  });

  it("ignores non-numeric ids instead of minting anchors for them", () => {
    const generation = remember("snap-9-9", [Number.NaN, 7]);
    expect(generation.backendNodeIds.size).toBe(1);
    expect(generation.anchors.size).toBe(1);
  });

  it("re-remembering the same snapId replaces it in place", () => {
    remember("snap-5-5", [1]);
    remember("snap-5-5", [2]);
    expect(anchorsFor("snap-5-5")?.has(anchorFor("snap-5-5", 1))).toBe(false);
    expect(anchorsFor("snap-5-5")?.has(anchorFor("snap-5-5", 2))).toBe(true);
  });

  it("answers false for a snapId it never minted", () => {
    remember(mintSnapId(1), [1]);
    expect(isKnown("snap-from-another-process")).toBe(false);
    expect(isKnown("")).toBe(false);
    expect(anchorsFor("snap-from-another-process")).toBeNull();
  });
});
