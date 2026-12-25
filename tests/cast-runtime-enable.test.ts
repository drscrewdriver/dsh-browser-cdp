import { describe, it, expect } from "vitest";
import { TargetSessions } from "../src/worker/capture-cdp.ts";
import { armBinding } from "../src/worker/pick-ui.ts";
import type { CdpClient } from "../src/worker/cdp-client.ts";

class FakeCdp {
  calls: { method: string; params: Record<string, unknown>; sessionId?: string }[] = [];
  on() { return () => {}; }
  async call(method: string, params: Record<string, unknown> = {}, sessionId?: string) {
    this.calls.push({ method, params, sessionId });
    if (method === "Target.attachToTarget") return { sessionId: "S-1" };
    return {};
  }
}

describe("cast worker Runtime.enable footprint (JD fingerprint regression)", () => {
  it("does not enable Runtime for mere frame-capture attachment", async () => {
    const cdp = new FakeCdp();
    const sessions = new TargetSessions(cdp as unknown as CdpClient);
    await sessions.ensure("T-1");
    expect(cdp.calls.some((c) => c.method === "Page.enable")).toBe(true);
    expect(cdp.calls.some((c) => c.method === "Runtime.enable")).toBe(false);
  });

  it("enables Runtime only when the picker arms its binding", async () => {
    const cdp = new FakeCdp();
    const sessions = new TargetSessions(cdp as unknown as CdpClient);
    await sessions.ensure("T-1");
    cdp.calls.length = 0;
    const outcome = await armBinding(async (method, params, options) => {
      cdp.calls.push({ method, params: params as Record<string, unknown>, sessionId: options?.sessionId });
      return {};
    }, "S-1");
    expect(outcome.ok).toBe(true);
    expect(cdp.calls.map((c) => c.method)).toEqual(["Runtime.enable", "Runtime.addBinding"]);
    expect(cdp.calls.map((c) => c.sessionId)).toEqual(["S-1", "S-1"]);
  });

  it("reports the failure when Runtime.enable is rejected instead of arming a dead binding", async () => {
    const methods: string[] = [];
    const outcome = await armBinding(async (method) => {
      methods.push(method);
      if (method === "Runtime.enable") throw Object.assign(new Error("domain refused"), { code: "enable-failed" });
      return {};
    }, "S-1");
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("enable-failed");
    expect(methods).toEqual(["Runtime.enable"]);
  });
});
