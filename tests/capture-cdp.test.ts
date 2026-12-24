import { describe, it, expect } from "vitest";
import { CdpCaptureBackend, TargetSessions } from "../src/worker/capture-cdp.ts";
import type { CdpClient } from "../src/worker/cdp-client.ts";

class FakeCdp {
  handlers: Map<string, (params: Record<string, unknown>, sessionId?: string) => void>;
  calls: { method: string; params: Record<string, unknown>; sessionId?: string }[];
  constructor() { this.handlers = new Map(); this.calls = []; }
  on(method: string, handler: (params: Record<string, unknown>, sessionId?: string) => void) { this.handlers.set(method, handler); return () => this.handlers.delete(method); }
  async call(method: string, params: Record<string, unknown>, sessionId?: string) { this.calls.push({ method, params, sessionId }); return {}; }
  emit(method: string, params: Record<string, unknown>, sessionId?: string) { this.handlers.get(method)?.(params, sessionId); }
}

describe("CDP capture backend", () => {
  it("dispatches text, control keys, and modifiers", async () => {
    const calls: { targetId: string; method: string; params: Record<string, unknown> }[] = [];
    const sessions = { call: async (targetId: string, method: string, params: Record<string, unknown>) => calls.push({ targetId, method, params }) } as unknown as TargetSessions;
    await TargetSessions.prototype.sendInput.call(sessions, "target", { type: "insertText", text: "中文" });
    await TargetSessions.prototype.sendInput.call(sessions, "target", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
    await TargetSessions.prototype.sendInput.call(sessions, "target", { type: "keyUp", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
    expect(calls.map((call) => call.method)).toEqual(["Input.insertText", "Input.dispatchKeyEvent", "Input.dispatchKeyEvent"]);
    expect(calls[0].params.text).toBe("中文");
    expect(calls[1].params.modifiers).toBe(2);
    expect(calls[1].params.windowsVirtualKeyCode).toBe(65);
  });

  it("ACKs with the frame id while routing on the flattened target session", async () => {
    const cdp = new FakeCdp();
    const session = { targetId: "target-1", sessionId: "target-session", viewportW: 800, viewportH: 600 };
    const sessions = { ensure: async () => session, get: () => session, updateViewport: async () => session } as unknown as TargetSessions;
    const frames: { data: string }[] = [];
    const backend = new CdpCaptureBackend({ cdp: cdp as unknown as CdpClient, sessions, getConfig: () => ({ cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 10000 }), onStatus: () => {}, onJpegFrame: (frame: { data: string }) => frames.push(frame) });
    await backend.start({ targetId: "target-1" });
    cdp.emit("Page.screencastFrame", { sessionId: 42, data: "jpeg", metadata: { visibleViewportWidth: 800, visibleViewportHeight: 600 } }, "target-session");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(cdp.calls.some((call) => call.method === "Page.screencastFrameAck" && call.params.sessionId === 42 && call.sessionId === "target-session")).toBeTruthy();
    expect(frames.at(-1)!.data).toBe("jpeg");
    await backend.stop();
  });

  it("keeps both targets streaming when a second one is watched (#15)", async () => {
    const cdp = new FakeCdp();
    const sessions = { ensure: async (targetId: string) => ({ targetId, sessionId: `session-${targetId}` }), get: () => null, updateViewport: async () => ({}) } as unknown as TargetSessions;
    const backend = new CdpCaptureBackend({ cdp: cdp as unknown as CdpClient, sessions, getConfig: () => ({ cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 10000 }), onStatus: () => {}, onJpegFrame: () => {} });
    await backend.start({ targetId: "a" });
    await backend.start({ targetId: "b" });
    // Both stay live: NO stop of a when b starts — that stop was the freeze.
    expect(cdp.calls.filter((call) => call.method === "Page.stopScreencast")).toHaveLength(0);
    expect(backend.targetIds().sort()).toEqual(["a", "b"]);
    await backend.stopTarget("a");
    // b still streaming: only a's screencast was stopped.
    expect(cdp.calls.filter((call) => call.method === "Page.stopScreencast").map((call) => call.sessionId)).toEqual(["session-a"]);
    expect(backend.targetIds()).toEqual(["b"]);
    await backend.stop();
  });

  it("is idempotent per target: a second start on the same id neither restarts nor stops", async () => {
    const cdp = new FakeCdp();
    const sessions = { ensure: async (targetId: string) => ({ targetId, sessionId: `session-${targetId}` }), get: () => null, updateViewport: async () => ({}) } as unknown as TargetSessions;
    const backend = new CdpCaptureBackend({ cdp: cdp as unknown as CdpClient, sessions, getConfig: () => ({ cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 10000 }), onStatus: () => {}, onJpegFrame: () => {} });
    await backend.start({ targetId: "a" });
    await backend.start({ targetId: "a" });
    expect(cdp.calls.filter((call) => call.method === "Page.startScreencast")).toHaveLength(1);
    expect(cdp.calls.filter((call) => call.method === "Page.stopScreencast")).toHaveLength(0);
    await backend.stop();
  });

  it("routes frames per flattened session and drops unknown sessions (#15)", async () => {
    const cdp = new FakeCdp();
    const sessions = { ensure: async (targetId: string) => ({ targetId, sessionId: `session-${targetId}` }), get: () => null, updateViewport: async () => ({}) } as unknown as TargetSessions;
    const frames: { targetId: string; data: string }[] = [];
    const backend = new CdpCaptureBackend({ cdp: cdp as unknown as CdpClient, sessions, getConfig: () => ({ cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 10000 }), onStatus: () => {}, onJpegFrame: (frame: { targetId: string; data: string }) => frames.push(frame) });
    await backend.start({ targetId: "a" });
    await backend.start({ targetId: "b" });
    cdp.emit("Page.screencastFrame", { sessionId: 1, data: "frame-a", metadata: {} }, "session-a");
    cdp.emit("Page.screencastFrame", { sessionId: 2, data: "frame-b", metadata: {} }, "session-b");
    cdp.emit("Page.screencastFrame", { sessionId: 3, data: "frame-x", metadata: {} }, "session-unknown");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const byTarget = Object.fromEntries(frames.map((frame) => [frame.targetId, frame.data]));
    expect(byTarget["a"]).toBe("frame-a");
    expect(byTarget["b"]).toBe("frame-b");
    expect(frames.some((frame) => frame.data === "frame-x")).toBe(false);
    await backend.stop();
  });

  it("projects the wire format: png (Lightpanda) drops quality, jpeg (default) keeps it", async () => {
    const cdp = new FakeCdp();
    const sessions = { ensure: async () => ({ targetId: "t", sessionId: "s" }), get: () => null, updateViewport: async () => ({}) } as unknown as TargetSessions;
    const make = (imageFormat?: "jpeg" | "png") => new CdpCaptureBackend({ cdp: cdp as unknown as CdpClient, sessions, getConfig: () => ({ cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 10000 }), onStatus: () => {}, onJpegFrame: () => {}, ...(imageFormat === undefined ? {} : { imageFormat }) });
    await make("png").start({ targetId: "t" });
    const pngParams = cdp.calls.find((call) => call.method === "Page.startScreencast")!.params;
    expect(pngParams.format).toBe("png");
    expect(pngParams).not.toHaveProperty("quality");
    await make().start({ targetId: "t" });
    const jpegParams = cdp.calls.filter((call) => call.method === "Page.startScreencast").at(-1)!.params;
    expect(jpegParams.format).toBe("jpeg");
    expect(jpegParams.quality).toBe(55);
  });
});

// ── Issue #59: default recovery restarts the screencast; periodic screenshots are opt-in ──
interface Cdp59Config { cdpFps: number; cdpQuality: number; cdpMaxWidth: number; cdpBackstopIntervalMs: number; cdpBackstopScreenshot?: boolean }

function makeClock(start = 1000) {
  let t = start
  let seq = 0
  const timers = new Map<number, { fn: () => void; at: number }>()
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++seq
      timers.set(id, { fn, at: t + ms })
      return id as unknown as NodeJS.Timeout
    },
    clearTimer: (id: NodeJS.Timeout) => { timers.delete(id as unknown as number) },
    pending: () => timers.size,
    async tick(ms: number) {
      t += ms
      for (const [id, timer] of [...timers.entries()]) {
        if (timer.at <= t) {
          timers.delete(id)
          timer.fn()
        }
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    },
  }
}

function harness(config: Partial<Cdp59Config> = {}, screenshotData: string | null = "shot-b64") {
  const cdp = new FakeCdp()
  cdp.call = async (method: string, params: Record<string, unknown>, sessionId?: string) => {
    cdp.calls.push({ method, params, sessionId })
    if (method === "Page.captureScreenshot") return screenshotData === null ? {} : { data: screenshotData }
    return {}
  }
  const clock = makeClock()
  const sessionsByTarget = new Map<string, { targetId: string; sessionId: string; viewportW: number | null; viewportH: number | null }>()
  const sessions = {
    ensure: async (targetId: string) => {
      let s = sessionsByTarget.get(targetId)
      if (!s) { s = { targetId, sessionId: `session-${targetId}`, viewportW: 800, viewportH: 600 }; sessionsByTarget.set(targetId, s) }
      return s
    },
    get: (targetId: string) => sessionsByTarget.get(targetId) ?? null,
    updateViewport: async (targetId: string) => {
      let s = sessionsByTarget.get(targetId)
      if (!s) { s = { targetId, sessionId: `session-${targetId}`, viewportW: 800, viewportH: 600 }; sessionsByTarget.set(targetId, s) }
      return s
    },
  } as unknown as TargetSessions
  const frames: Array<{ targetId: string; data: string; backstop?: boolean }> = []
  const cfg: Cdp59Config = { cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 3000, ...config }
  const backend = new CdpCaptureBackend({
    cdp: cdp as unknown as CdpClient,
    sessions,
    getConfig: () => cfg,
    onStatus: () => {},
    onJpegFrame: (frame: { targetId: string; data: string; backstop?: boolean }) => frames.push(frame),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  })
  return { cdp, clock, backend, frames, cfg }
}

describe("CDP stalled-stream recovery (#59)", () => {
  it("default config restarts the stale screencast with the original parameters and never screenshots", async () => {
    const { cdp, clock, backend, frames } = harness()
    await backend.start({ targetId: "a" })
    const startsBefore = cdp.calls.filter((c) => c.method === "Page.startScreencast").length
    expect(startsBefore).toBe(1)
    expect(clock.pending()).toBe(1)

    await clock.tick(3000)
    const stops = cdp.calls.filter((c) => c.method === "Page.stopScreencast")
    const starts = cdp.calls.filter((c) => c.method === "Page.startScreencast")
    expect(stops).toHaveLength(1)
    expect(stops[0]!.sessionId).toBe("session-a")
    expect(starts).toHaveLength(2)
    expect(starts[1]!.sessionId).toBe("session-a")
    expect(starts[1]!.params).toEqual({ format: "jpeg", quality: 55, maxWidth: 960, everyNthFrame: 1 })
    expect(cdp.calls.some((c) => c.method === "Page.captureScreenshot")).toBe(false)
    expect(frames).toHaveLength(0)
    expect(backend.metrics.screencastRestarts).toBe(1)
    expect(backend.metrics.backstopScreenshots).toBe(0)
    expect(clock.pending()).toBe(1) // timer re-armed while targets are watched
    await backend.stop()
  })

  it("leaves a fresh target alone until its frames actually stall", async () => {
    const { cdp, clock, backend } = harness()
    await backend.start({ targetId: "a" })
    cdp.emit("Page.screencastFrame", { sessionId: 1, data: "live", metadata: {} }, "session-a")
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    await clock.tick(2000) // 2000ms since the real frame < 3000ms interval → fresh
    expect(cdp.calls.filter((c) => c.method === "Page.stopScreencast")).toHaveLength(0)
    expect(backend.metrics.screencastRestarts).toBe(0)
    await clock.tick(1000) // now 3000ms since the real frame → stalled
    expect(backend.metrics.screencastRestarts).toBe(1)
    expect(cdp.calls.filter((c) => c.method === "Page.captureScreenshot")).toHaveLength(0)
    await backend.stop()
  })

  it("only restarts the stalled target when several are watched", async () => {
    const { cdp, clock, backend } = harness()
    await backend.start({ targetId: "a" })
    await backend.start({ targetId: "b" })
    // b keeps streaming, a goes silent: b's frame lands at t=2500, the backstop
    // tick fires at t=4000 — a is 4000ms stale, b only 1500ms.
    await clock.tick(1500)
    cdp.emit("Page.screencastFrame", { sessionId: 2, data: "live-b", metadata: {} }, "session-b")
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    await clock.tick(1500)
    const stops = cdp.calls.filter((c) => c.method === "Page.stopScreencast")
    expect(stops.map((c) => c.sessionId)).toEqual(["session-a"])
    expect(backend.metrics.screencastRestarts).toBe(1)
    await backend.stop()
  })

  it("counts a failed screencast restart without throwing or screenshotting", async () => {
    const { cdp, clock, backend } = harness()
    await backend.start({ targetId: "a" })
    let startCalls = 1 // the initial start() already succeeded once
    cdp.call = async (method: string, params: Record<string, unknown>, sessionId?: string) => {
      cdp.calls.push({ method, params, sessionId })
      if (method === "Page.startScreencast") {
        startCalls += 1
        if (startCalls > 1) throw new Error("restart rejected")
      }
      return {}
    }
    await clock.tick(3000)
    expect(backend.metrics.restartErrors).toBe(1)
    expect(backend.metrics.screencastRestarts).toBe(0)
    expect(cdp.calls.some((c) => c.method === "Page.captureScreenshot")).toBe(false)
    await backend.stop()
  })

  it("cdpBackstopScreenshot:true keeps the legacy screenshot backstop (clip + backstop frame, no restart)", async () => {
    const { cdp, clock, backend, frames } = harness({ cdpBackstopScreenshot: true })
    await backend.start({ targetId: "a" })
    await clock.tick(3000)
    const shots = cdp.calls.filter((c) => c.method === "Page.captureScreenshot")
    expect(shots).toHaveLength(1)
    expect(shots[0]!.sessionId).toBe("session-a")
    expect(shots[0]!.params.format).toBe("jpeg")
    expect(shots[0]!.params.quality).toBe(55)
    expect(shots[0]!.params.captureBeyondViewport).toBe(false)
    expect(shots[0]!.params.clip).toEqual({ x: 0, y: 0, width: 800, height: 600, scale: 800 / 960 > 1 ? 960 / 800 : 1 })
    expect(cdp.calls.filter((c) => c.method === "Page.stopScreencast")).toHaveLength(0)
    expect(frames).toHaveLength(1)
    expect(frames[0]!.backstop).toBe(true)
    expect(frames[0]!.data).toBe("shot-b64")
    expect(backend.metrics.backstopScreenshots).toBe(1)
    expect(backend.metrics.screencastRestarts).toBe(0)
    await backend.stop()
  })

  it("cdpBackstopScreenshot:true emits no frame when the screenshot returns no data", async () => {
    const { cdp, clock, backend, frames } = harness({ cdpBackstopScreenshot: true }, null)
    await backend.start({ targetId: "a" })
    await clock.tick(3000)
    expect(cdp.calls.filter((c) => c.method === "Page.captureScreenshot")).toHaveLength(1)
    expect(frames).toHaveLength(0)
    expect(backend.metrics.backstopScreenshots).toBe(0)
    await backend.stop()
  })
})
