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
    const out = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open);
    expect(out.promoted).toBe(true);
    expect(calls.length).toBe(1);
    expect(effectiveLocalHeadless(makeCfg())).toBe(false);
    const again = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open);
    expect(again.promoted).toBe(false);
    expect(again.skipped).toBe("already headed");
    expect(calls.length).toBe(1);
  });

  it("never overrides a pinned headlessMode", async () => {
    const { calls, open } = counter();
    const out = await maybeUpgradeToHeaded(ctx, makeCfg({ headlessMode: "headless" }), "captcha", open);
    expect(out.promoted).toBe(false);
    expect(out.skipped).toBe("headlessMode is headless");
    expect(calls.length).toBe(0);
  });

  it("respects autoHeadedOnHuman=false and an already-headed instance", async () => {
    const off = counter();
    expect((await maybeUpgradeToHeaded(ctx, makeCfg({ autoHeadedOnHuman: false }), "captcha", off.open)).skipped).toBe("autoHeadedOnHuman is off");
    expect(off.calls.length).toBe(0);
    const headed = counter();
    expect((await maybeUpgradeToHeaded(ctx, makeCfg({ localHeadless: false }), "captcha", headed.open)).skipped).toBe("already headed");
    expect(shouldPromoteOnHumanStep(makeCfg({ localHeadless: false }))).toBe(false);
    expect(headed.calls.length).toBe(0);
  });

  it("a failed open reports an error instead of throwing", async () => {
    const { open } = counter({ ok: false, error: "no display" });
    const out = await maybeUpgradeToHeaded(ctx, makeCfg(), "captcha", open);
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
