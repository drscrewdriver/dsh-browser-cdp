import { describe, it, expect, beforeEach } from "vitest";
import { remember, deltaBetween, renderDelta, resetGenerations } from "../src/ref-generations.ts";

// R3 — a second snapshot of an unchanged page must not re-send the page.
//
// Multi-step flows usually move one or two nodes between observations, and the
// old behaviour was to reprint the whole tree (up to 200 elements) every time.
// The trap this pins: "changed" is a LINE comparison, not an id comparison. An
// element that keeps its backendNodeId while its text or checked state moves on
// is precisely what the reader needs to see, and an anchor-set diff reports it
// as unchanged.

const gen = (snapId: string, lines: Record<number, string>) =>
  remember(snapId, Object.keys(lines).map(Number), new Map(Object.entries(lines).map(([k, v]) => [Number(k), v])));

describe("generation delta (R3)", () => {
  beforeEach(() => resetGenerations());

  it("reports no changes when nothing moved", () => {
    gen("snap-1-1", { 1: "body", 2: 'button "Save"' });
    const current = gen("snap-2-1", { 1: "body", 2: 'button "Save"' });
    const delta = deltaBetween("snap-1-1", current)!
    expect(delta.added).toEqual([])
    expect(delta.removed).toEqual([])
    expect(delta.changed).toEqual([])
    expect(delta.unchanged).toBe(2)
    expect(renderDelta(delta)).toContain("no changes since snap-1-1")
  })

  it("reports a changed element by line, not by id", () => {
    gen("snap-1-1", { 1: "body", 2: 'checkbox "Remember me" [unchecked]' });
    const current = gen("snap-2-1", { 1: "body", 2: 'checkbox "Remember me" [checked]' });
    const delta = deltaBetween("snap-1-1", current)!
    expect(delta.changed).toHaveLength(1)
    expect(delta.changed[0]).toMatchObject({ backendNodeId: 2 })
    expect(delta.changed[0]!.before).toContain("unchecked")
    expect(delta.changed[0]!.after).toContain("checked")
    expect(renderDelta(delta)).toContain("~ ")
  })

  it("reports added and removed nodes", () => {
    gen("snap-1-1", { 1: "body", 2: "button A" });
    const current = gen("snap-2-1", { 1: "body", 3: "button B" });
    const delta = deltaBetween("snap-1-1", current)!
    expect(delta.added.map((e) => e.backendNodeId)).toEqual([3])
    expect(delta.removed.map((e) => e.backendNodeId)).toEqual([2])
    expect(renderDelta(delta)).toContain("+ button B")
    expect(renderDelta(delta)).toContain("- button A")
  })

  // The whole point is a SIZE claim, so it gets asserted as one: the delta text
  // has to be a fraction of the tree it replaces, not merely different.
  it("an unchanged page's delta is far smaller than the full tree", () => {
    const lines: Record<number, string> = {};
    for (let i = 1; i <= 60; i += 1) lines[i] = `row ${i} button "Open item ${i}"`;
    gen("snap-1-1", lines);
    const current = gen("snap-2-1", lines);
    const delta = deltaBetween("snap-1-1", current)!;
    const fullTree = Object.values(lines).join("\n");
    const deltaText = renderDelta(delta);
    expect(deltaText.length).toBeLessThan(fullTree.length * 0.3);
  })

  it("changing exactly one field yields exactly one changed entry", () => {
    const lines: Record<number, string> = {};
    for (let i = 1; i <= 20; i += 1) lines[i] = `textbox "Field ${i}"`;
    gen("snap-1-1", lines);
    const mutated = { ...lines, 7: 'textbox "Field 7" [value=typed]' };
    const current = gen("snap-2-1", mutated);
    const delta = deltaBetween("snap-1-1", current)!;
    expect(delta.changed).toHaveLength(1);
    expect(delta.changed[0]!.backendNodeId).toBe(7);
    expect(delta.added).toHaveLength(0);
    expect(delta.removed).toHaveLength(0);
    expect(delta.unchanged).toBe(19);
  })

  it("returns null for a generation it never held", () => {
    const current = gen("snap-2-1", { 1: "body" });
    expect(deltaBetween("snap-does-not-exist", current)).toBeNull()
  })
})
