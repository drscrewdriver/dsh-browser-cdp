/**
 * T11 — the captcha gate. A challenge the PAGE reports is a human step too, so
 * it promotes exactly like handoff / bcdp_wait_for_human — and a clean page
 * promotes nothing at all. The effect is injectable, so "exactly once" and
 * "not detected = zero side effects" are pinned without spawning a browser.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import type { EgoContext } from "../src/types.ts";

import {
  effectiveLocalHeadless,
  maybeUpgradeToHeaded,
  resetHeadlessRuntimeOverride,
  shouldPromoteOnHumanStep,
} from "../src/index.ts";

const ctx = { logger: { info() {}, warn() {}, error() {} } } as unknown as EgoContext;

const makeCfg = (o: Record<string, unknown> = {}) =>
  ({ headlessMode: "auto", localHeadless: true, autoHeadedOnHuman: true, ...o }) as unknown as Parameters<typeof maybeUpgradeToHeaded>[1];

function counter(result: { ok: boolean; error?: string } = { ok: true }) {
  const calls: number[] = [];
  return { calls, open: async () => { calls.push(calls.length + 1); return result } };
}

afterEach(() => { resetHeadlessRuntimeOverride(); });

describe("maybeUpgradeToHeaded: the captcha reason (T11)", () => {
  it("promotes once on auto + headless, then the state makes it a no-op", async () => {
    const { calls, open } = counter();
    // Explicit desktop platform/env: "no DISPLAY" is real on a display-less CI
    // runner, and the ambient values must not decide this contract.
    const out = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open, "win32", {});
    expect(out.promoted).toBe(true);
    expect(calls.length).toBe(1);
    expect(effectiveLocalHeadless(makeCfg(), "win32", {})).toBe(false);
    const again = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open, "win32", {});
    expect(again.promoted).toBe(false);
    expect(again.skipped).toBe("already headed");
    expect(calls.length).toBe(1);
  });

  it("never overrides a pinned headlessMode", async () => {
    const { calls, open } = counter();
    const out = await maybeUpgradeToHeaded(ctx, makeCfg({ headlessMode: "headless" }), "captcha", open, "win32", {});
    expect(out.promoted).toBe(false);
    expect(out.skipped).toBe("headlessMode is headless");
    expect(calls.length).toBe(0);
  });

  it("respects autoHeadedOnHuman=false and an already-headed instance", async () => {
    const off = counter();
    expect((await maybeUpgradeToHeaded(ctx, makeCfg({ autoHeadedOnHuman: false }), "captcha", off.open, "win32", {})).skipped).toBe("autoHeadedOnHuman is off");
    expect(off.calls.length).toBe(0);
    const headed = counter();
    expect((await maybeUpgradeToHeaded(ctx, makeCfg({ localHeadless: false }), "captcha", headed.open, "win32", {})).skipped).toBe("already headed");
    expect(shouldPromoteOnHumanStep(makeCfg({ localHeadless: false }), "win32", {})).toBe(false);
    expect(headed.calls.length).toBe(0);
  });

  it("a failed open reports an error instead of throwing", async () => {
    const { open } = counter({ ok: false, error: "no display" });
    const out = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open, "win32", {});
    expect(out.promoted).toBe(false);
    expect(out.error).toBe("no display");
  });
});

describe("bcdp_captcha: promote only when a challenge was DETECTED (T11)", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");

  it("names captcha as a human-step reason and gates on detected===true", () => {
    expect(src).toContain("export type HumanStepReason = 'wait_for_human' | 'handoff' | 'captcha'");
    expect(src).toContain("if (base.ok !== true || base.detected !== true) return base");
    expect(src.match(/maybeUpgradeToHeaded\(ctx, cfg, 'captcha'\)/g)?.length).toBe(1);
  });

  it("reports the promotion in the tool result", () => {
    expect(src).toContain("promoted: promotion.promoted,");
    expect(src).toContain("promotedWhy: promotion.skipped ?? promotion.error");
  });
});

/**
 * T12 (P1-D) — the explicit-headed gate. An explicit `headed:true` is the
 * human's own request: it outranks `autoHeadedOnHuman=false`, it overrides a
 * pinned headless mode while SAYING SO, and it never re-promotes or throws.
 */
import {
  HEADED_GATED_TOOLS,
  gateToolForHeaded,
  headedParam,
  promoteExplicitly,
  shouldPromoteExplicitly,
  withHeadedGate,
} from "../src/index.ts";

afterEach(() => { resetHeadlessRuntimeOverride(); });

describe("shouldPromoteExplicitly: an explicit request vs the settings (T12)", () => {
  // Explicit desktop platform/env throughout: a display-less runner (CI's
  // ubuntu job) would otherwise read every one of these as "no display".
  it("promotes a headless instance, and says nothing about overriding", () => {
    expect(shouldPromoteExplicitly(makeCfg(), "win32", {})).toEqual({ promote: true });
  });

  it("wins over autoHeadedOnHuman=false (an explicit request IS the human's intent)", () => {
    expect(shouldPromoteExplicitly(makeCfg({ autoHeadedOnHuman: false }), "win32", {}).promote).toBe(true);
  });

  it("promotes on a pinned headlessMode and reports overrode:'headless'", () => {
    expect(shouldPromoteExplicitly(makeCfg({ headlessMode: "headless" }), "win32", {})).toEqual({ promote: true, overrode: "headless" });
  });

  it("is a no-op when the instance is already headed", () => {
    expect(shouldPromoteExplicitly(makeCfg({ localHeadless: false }), "win32", {}).skipped).toBe("already headed");
  });

  it("cannot conjure a display", () => {
    const out = shouldPromoteExplicitly(makeCfg(), "linux", { DISPLAY: "" } as NodeJS.ProcessEnv);
    expect(out.promote).toBe(false);
    expect(out.skipped).toBe("no display to draw a window on");
  });
});

describe("promoteExplicitly: the effect (T12)", () => {
  it("opens exactly one window, then the state makes it a no-op", async () => {
    const { calls, open } = counter();
    const first = await promoteExplicitly(ctx, makeCfg(), open, "win32", {});
    expect(first.promoted).toBe(true);
    expect(calls.length).toBe(1);
    const again = await promoteExplicitly(ctx, makeCfg(), open, "win32", {});
    expect(again.promoted).toBe(false);
    expect(again.skipped).toBe("already headed");
    expect(calls.length).toBe(1);
  });

  it("reports overrode:'headless' when the config pinned headless", async () => {
    const { calls, open } = counter();
    const out = await promoteExplicitly(ctx, makeCfg({ headlessMode: "headless" }), open, "win32", {});
    expect(out).toEqual({ promoted: true, overrode: "headless" });
    expect(calls.length).toBe(1);
  });

  it("a failed open is a receipt, not an error", async () => {
    const { open } = counter({ ok: false, error: "no window server" });
    const out = await promoteExplicitly(ctx, makeCfg(), open, "win32", {});
    expect(out.promoted).toBe(false);
    expect(out.skipped).toBe("no window server");
  });
});

describe("withHeadedGate: the decorator (T12)", () => {
  it("runs the handler untouched when headed is absent (zero side effects)", async () => {
    const { calls, open } = counter();
    const gated = withHeadedGate(ctx, makeCfg(), async () => ({ ok: true }), { openWindow: open, platform: "win32", env: {} });
    const out = await gated({} as Record<string, unknown>, {} as never);
    expect(out).toEqual({ ok: true });
    expect(calls.length).toBe(0);
  });

  it("promotes BEFORE the call and merges the receipt into the result", async () => {
    const order: string[] = [];
    const open = async () => { order.push("promote"); return { ok: true }; };
    const gated = withHeadedGate(ctx, makeCfg(), async () => { order.push("run"); return { ok: true } }, { openWindow: open, platform: "win32", env: {} });
    const out = await gated({ headed: true }, {} as never) as Record<string, unknown>;
    expect(order).toEqual(["promote", "run"]);
    expect(out).toEqual({ ok: true, promoted: true });
  });

  it("leaves a non-object result alone instead of spreading it", async () => {
    const gated = withHeadedGate(ctx, makeCfg(), async () => "plain text" as unknown as { ok: boolean }, { openWindow: async () => ({ ok: true }), platform: "win32", env: {} });
    expect(await gated({ headed: true }, {} as never)).toBe("plain text");
  });
});

describe("the gate is applied at the registration funnel (T12)", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");

  it("lists the 11 gated tools that a human can actually see", () => {
    expect(HEADED_GATED_TOOLS.length).toBe(11);
    for (const name of ["bcdp_navigate", "bcdp_snapshot", "bcdp_screenshot", "bcdp_read_element", "bcdp_click", "bcdp_fill", "bcdp_key", "bcdp_scroll", "bcdp_captcha", "bcdp_page_info", "bcdp_wait_for_human"]) {
      expect(HEADED_GATED_TOOLS).toContain(name);
    }
    // bcdp_space already has `headed` for op=window — it must NOT be gated.
    expect(HEADED_GATED_TOOLS).not.toContain("bcdp_space");
  });

  it("adds the shared parameter and wraps execute on a copy", async () => {
    const executed: string[] = [];
    const tool = {
      name: "bcdp_click",
      parameters: { selector: { type: "string", required: true } },
      execute: async (args: Record<string, unknown>) => { executed.push(String(args.selector)); return { ok: true } },
    };
    const gated = gateToolForHeaded(ctx, makeCfg(), tool as never) as unknown as {
      parameters: Record<string, unknown>;
      execute: (a: Record<string, unknown>, e: never) => Promise<Record<string, unknown>>;
    };
    expect(gated.parameters.headed).toEqual(headedParam);
    expect(gated).not.toBe(tool);
    const out = await gated.execute({ selector: "#go", headed: true }, {} as never);
    expect(executed).toEqual(["#go"]);
    // The receipt is always present on an explicit request; whether a window
    // actually opens is a property of the machine, not of the decorator.
    expect(typeof out.promoted).toBe("boolean");
  });

  it("wires the gate in reg, the one funnel every tool passes through", () => {
    expect(src).toContain("const gated = gateToolForHeaded(ctx, cfg, tool)");
    expect(src).toContain("toolHandles.set(gated.name, gated)");
    expect(src).toContain("registerTool(gated)");
  });
});
