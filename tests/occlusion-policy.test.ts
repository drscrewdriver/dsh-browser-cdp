/**
 * Contract for pointer-occlusion refusal (issue: clicks into an overlay report
 * success while the page never sees them).
 *
 * Two layers are covered:
 *  1. the pure policy (`runtime/ego-browser/occlusion-policy.mjs`) — the
 *     decision matrix: what to probe, how a hit-test classifies, what the
 *     failure says;
 *  2. the wiring — the vendored harness must actually import that policy and
 *     route the refusal through it, or every case above passes while a covered
 *     click still dispatches.
 *
 * Revert guards: making `occlusionProbeSelector` return null for a plain
 * selector (i.e. never probing) fails the matrix; removing the import/call from
 * dist/out/index.js fails the wiring case.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  ALLOW_OCCLUDED_CLICK_ENV,
  OCCLUDED_TARGET_TAG,
  occlusionProbeSelector,
  classifyHitTest,
  describeOccluder,
  buildOcclusionMessage,
  buildOcclusionError,
} from "../runtime/ego-browser/occlusion-policy.mjs";

const HARness = new URL("../runtime/ego-browser/dist/out/index.js", import.meta.url);

describe("occlusionProbeSelector — what gets hit-tested", () => {
  it("probes a plain selector string", () => {
    expect(occlusionProbeSelector("#login-btn")).toBe("#login-btn");
  });

  it("probes a selector-only object (the resolved-element form)", () => {
    expect(occlusionProbeSelector({ selector: "a[href='/x']" })).toBe("a[href='/x']");
  });

  it("skips raw points: they carry no element identity", () => {
    expect(occlusionProbeSelector([10, 20])).toBeNull();
    expect(occlusionProbeSelector({ x: 10, y: 20 })).toBeNull();
    expect(occlusionProbeSelector({ selector: "#x", x: 4, y: 5 })).toBeNull();
  });

  it("skips empty / non-string selectors", () => {
    expect(occlusionProbeSelector("")).toBeNull();
    expect(occlusionProbeSelector({ selector: "" })).toBeNull();
    expect(occlusionProbeSelector(undefined)).toBeNull();
    expect(occlusionProbeSelector(null)).toBeNull();
  });

  it("honours force:true", () => {
    expect(occlusionProbeSelector("#login-btn", { force: true })).toBeNull();
  });

  it("honours the env escape hatch, and only the exact value 1", () => {
    expect(occlusionProbeSelector("#x", {}, { [ALLOW_OCCLUDED_CLICK_ENV]: "1" })).toBeNull();
    expect(occlusionProbeSelector("#x", {}, { [ALLOW_OCCLUDED_CLICK_ENV]: "0" })).toBe("#x");
    expect(occlusionProbeSelector("#x", {}, { [ALLOW_OCCLUDED_CLICK_ENV]: "true" })).toBe("#x");
  });

  it("defaults to probing (revert guard: a no-op selector fails here)", () => {
    expect(occlusionProbeSelector("#login-btn", {})).not.toBeNull();
  });
});

describe("classifyHitTest — three answers, not two", () => {
  it("reachable when the target (or a relative) owns the point", () => {
    expect(classifyHitTest({ reachable: true })).toBe("reachable");
  });

  it("occluded only on an explicit false", () => {
    expect(classifyHitTest({ reachable: false })).toBe("occluded");
  });

  it("unknown for a failed or unreadable probe (never treated as occluded)", () => {
    expect(classifyHitTest(null)).toBe("unknown");
    expect(classifyHitTest(undefined)).toBe("unknown");
    expect(classifyHitTest({})).toBe("unknown");
    expect(classifyHitTest({ reachable: "false" })).toBe("unknown");
  });

  it("unknown for an explicit null reachable (point outside the viewport)", () => {
    expect(classifyHitTest({ reachable: null, point: { x: 625, y: 1500 }, top: null, stack: [] })).toBe(
      "unknown",
    );
  });
});

describe("occluder description and failure text", () => {
  it("names tag, id and the first classes", () => {
    expect(describeOccluder({ tag: "div", id: "m", cls: "bili-mini-mask" })).toBe(
      "<div#m.bili-mini-mask>",
    );
    expect(describeOccluder({ tag: "div" })).toBe("<div>");
  });

  it("degrades to a readable phrase without inventing an element", () => {
    expect(describeOccluder(null)).toBe("another element");
    expect(describeOccluder({})).toBe("another element");
  });

  it("message carries the tag, the blocker, the point and both escape hatches", () => {
    const text = buildOcclusionMessage("#login-btn", {
      point: { x: 112, y: 132 },
      top: { tag: "div", id: null, cls: "bili-mini-mask" },
    });
    expect(text).toContain(OCCLUDED_TARGET_TAG);
    expect(text).toContain("<div.bili-mini-mask>");
    expect(text).toContain("(112,132)");
    expect(text).toContain("#login-btn");
    expect(text).toContain("force:true");
    expect(text).toContain(ALLOW_OCCLUDED_CLICK_ENV);
  });

  it("error keeps the structured facts next to the prose", () => {
    const probe = {
      reachable: false,
      point: { x: 1, y: 2 },
      top: { tag: "div", id: null, cls: "mask" },
      stack: [{ tag: "div", cls: "mask" }, { tag: "a", cls: "honor" }],
    };
    const error = buildOcclusionError("#x", probe);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("occluded");
    expect(error.blocker).toEqual(probe.top);
    expect(error.stackTop).toHaveLength(2);
    expect(error.message).toContain(OCCLUDED_TARGET_TAG);
  });

  it("a probe without a stack still builds (stackTop defaults to [])", () => {
    const error = buildOcclusionError("#x", { reachable: false, point: {}, top: null });
    expect(error.stackTop).toEqual([]);
    expect(error.blocker).toBeNull();
  });
});

describe("wiring: the harness actually refuses before dispatching", () => {
  const source = readFileSync(HARness, "utf8");

  it("imports the policy from the relative path", () => {
    expect(source).toContain("from '../../occlusion-policy.mjs'");
    expect(source).toContain("classifyHitTest");
    expect(source).toContain("buildOcclusionError");
  });

  it("probes with elementsFromPoint and throws the policy error", () => {
    expect(source).toContain("document.elementsFromPoint");
    expect(source).toContain('classifyHitTest(probe) === "occluded"');
    expect(source).toContain("buildOcclusionError(probeSelector, probe)");
  });

  it("does not blame an overlay when the hit-test stack is empty", () => {
    // An element whose centre sits outside the viewport yields no stack; the
    // probe must report null (unknown) so a real click is not refused for an
    // overlay that was never observed.
    expect(source).toContain(
      "stack.length?(top===this||this.contains(top)||top.contains(this)):null",
    );
  });
});
