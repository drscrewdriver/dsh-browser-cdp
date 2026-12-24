import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CliFramePoller,
  parseFrameSentinel,
  buildFrameScript,
  FRAME_SENTINEL,
  cliFramePollActive,
} from "../src/cast/cli-frame-poller.ts";

// A minimal valid PNG-looking base64 payload (bytes need not be a real PNG —
// the poller treats them as opaque bytes and just round-trips base64).
const PNG_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64")

function frameLine(url = "https://example.com/", title = "Example"): string {
  return `${FRAME_SENTINEL}${JSON.stringify({ png: PNG_B64, url, title })}`
}

describe("parseFrameSentinel", () => {
  it("decodes a well-formed frame line", () => {
    const f = parseFrameSentinel(`noise\n${frameLine("https://a.test/", "A")}`, 1, 1000)
    expect(f).not.toBeNull()
    expect(f!.url).toBe("https://a.test/")
    expect(f!.title).toBe("A")
    expect(f!.seq).toBe(1)
    expect(f!.updatedAt).toBe(1000)
    expect(Buffer.isBuffer(f!.png)).toBe(true)
    expect(f!.png.toString("base64")).toBe(PNG_B64)
  })

  it("takes the LAST sentinel line when trailing noise or repeats exist", () => {
    const stdout = `${frameLine("https://old/", "old")}\nlog line\n${frameLine("https://new/", "new")}`
    const f = parseFrameSentinel(stdout, 7, 0)
    expect(f!.url).toBe("https://new/")
  })

  it("returns null when no sentinel is present", () => {
    expect(parseFrameSentinel("just some logs\nnothing here", 1, 0)).toBeNull()
  })

  it("returns null on malformed JSON payload", () => {
    expect(parseFrameSentinel(`${FRAME_SENTINEL}{not json`, 1, 0)).toBeNull()
  })

  it("returns null when png is empty or non-string", () => {
    expect(parseFrameSentinel(`${FRAME_SENTINEL}${JSON.stringify({ png: "", url: "u", title: "t" })}`, 1, 0)).toBeNull()
    expect(parseFrameSentinel(`${FRAME_SENTINEL}${JSON.stringify({ url: "u" })}`, 1, 0)).toBeNull()
  })

  it("decodes a multi-tab capture into per-tab frames", () => {
    const payload = JSON.stringify({
      png: PNG_B64,
      fmt: "jpeg",
      url: "https://www.baidu.com/",
      title: "百度一下",
      targetId: "T2",
      frames: [
        { targetId: "T1", png: PNG_B64, fmt: "jpeg", url: "https://www.sina.com.cn/", title: "新浪网" },
        { targetId: "T2", png: PNG_B64, fmt: "jpeg", url: "https://www.baidu.com/", title: "百度一下" },
      ],
      tabs: [
        { targetId: "T1", url: "https://www.sina.com.cn/", title: "新浪网", active: false },
        { targetId: "T2", url: "https://www.baidu.com/", title: "百度一下", active: true },
      ],
    })
    const f = parseFrameSentinel(`${FRAME_SENTINEL}${payload}`, 5, 0)!
    expect(f.frames).toHaveLength(2)
    expect(f.frames[0]!.targetId).toBe("T1")
    expect(f.frames[0]!.png.toString("base64")).toBe(PNG_B64)
    expect(f.targetId).toBe("T2")
  })

  it("tolerates missing url/title into empty strings", () => {
    const f = parseFrameSentinel(`${FRAME_SENTINEL}${JSON.stringify({ png: PNG_B64 })}`, 3, 0)
    expect(f!.url).toBe("")
    expect(f!.title).toBe("")
    expect(f!.targetId).toBe("")
    expect(f!.tabs).toEqual([])
    expect(f!.fmt).toBe("png")
  })

  it("decodes the tab inventory + active target of a multi-tab capture", () => {
    const payload = JSON.stringify({
      png: PNG_B64,
      fmt: "jpeg",
      url: "https://www.baidu.com/",
      title: "百度一下",
      targetId: "T2",
      tabs: [
        { targetId: "T0", url: "chrome://newtab/", title: "新标签页", active: false },
        { targetId: "T1", url: "https://www.sina.com.cn/", title: "新浪网", active: false },
        { targetId: "T2", url: "https://www.baidu.com/", title: "百度一下", active: true },
      ],
    })
    const f = parseFrameSentinel(`${FRAME_SENTINEL}${payload}`, 4, 0)!
    expect(f.fmt).toBe("jpeg")
    expect(f.targetId).toBe("T2")
    expect(f.tabs).toHaveLength(3)
    expect(f.tabs[2]).toEqual({ targetId: "T2", url: "https://www.baidu.com/", title: "百度一下", active: true })
  })

  it("drops inventory rows without a targetId and coerces a bad fmt", () => {
    const payload = JSON.stringify({ png: PNG_B64, fmt: "gif", targetId: "T1", tabs: [{ url: "u" }, { targetId: "T1", url: "u", title: "t", active: true }] })
    const f = parseFrameSentinel(`${FRAME_SENTINEL}${payload}`, 1, 0)!
    expect(f.fmt).toBe("png")
    expect(f.tabs).toEqual([{ targetId: "T1", url: "u", title: "t", active: true }])
  })
})

describe("buildFrameScript", () => {
  it("binds the space and does NOT switch tabs (passive observer)", () => {
    const s = buildFrameScript('"dsh-agent-abc12345"')
    expect(s).toContain("taskSpaces.useOrCreate(\"dsh-agent-abc12345\")")
    expect(s).toContain("page.screenshot({ fullPage: false })")
    expect(s).toContain(FRAME_SENTINEL)
    // must not mutate the active tab
    expect(s).not.toContain("switchTab")
    expect(s).not.toContain("ensureRealTab")
  })

  it("captures the browser-active tab through its own CDP session", () => {
    const s = buildFrameScript('"space"')
    expect(s).toContain("browser.listTabs()")
    expect(s).toContain("t.active === true")
    expect(s).toContain("cdp('Target.attachToTarget'")
    expect(s).toContain("cdp('Page.captureScreenshot'")
    expect(s).toContain("__actImg")
  })

  it("仅激活 by default: one planned capture, frames[] still emitted", () => {
    const s = buildFrameScript('"space"')
    expect(s).toContain("const __all = false")
    expect(s).toContain("frames: __frames")
    expect(s).toContain("__active ? [__active] : []")
  })

  it("全模式 plans one capture per tab, capped", () => {
    const s = buildFrameScript('"space"', { all: true, maxTabs: 4 })
    expect(s).toContain("const __all = true")
    expect(s).toContain("__tabs.slice(0, 4)")
    // a sane ceiling regardless of the caller
    expect(buildFrameScript('"space"', { all: true, maxTabs: 99 })).toContain("__tabs.slice(0, 8)")
  })

  it("reports the whole tab inventory so the panel can render every tab", () => {
    const s = buildFrameScript('"space"')
    expect(s).toContain("tabs: __tabs.map")
    expect(s).toContain("active: t.active === true")
  })

  it("falls back to the facade capture when the sessionId path fails", () => {
    const s = buildFrameScript('"space"')
    expect(s).toContain("if (__png === '')")
    expect(s).toContain("__fmt = 'png'")
  })
})

describe("CliFramePoller", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("captures a frame on start (immediate tick) and every interval", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 5000,
      capture: async () => { calls += 1; return frameLine(`https://c${calls}/`, `t${calls}`) },
    })
    poller.start()
    // immediate tick fires
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getFrame()!.url).toBe("https://c1/")
    await vi.advanceTimersByTimeAsync(5000)
    expect(poller.getFrame()!.url).toBe("https://c2/")
    await vi.advanceTimersByTimeAsync(5000)
    expect(poller.getFrame()!.url).toBe("https://c3/")
    poller.stop()
    expect(poller.isRunning()).toBe(false)
    expect(poller.getFrame()).toBeNull()
  })

  it("skips a tick when the lock is busy and keeps the previous frame", async () => {
    let busy = false
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 5000,
      isBusy: () => busy,
      capture: async () => { calls += 1; return frameLine(`https://x${calls}/`) },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    busy = true
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(1) // no new capture while busy
    expect(poller.getFrame()!.url).toBe("https://x1/") // previous frame kept
    busy = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(2)
    poller.stop()
  })

  it("keeps the last good frame when a capture has no sentinel", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 5000,
      capture: async () => {
        calls += 1
        return calls === 1 ? frameLine("https://good/") : "Error: no active tab"
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getFrame()!.url).toBe("https://good/")
    await vi.advanceTimersByTimeAsync(5000) // failed capture
    expect(poller.getFrame()!.url).toBe("https://good/") // unchanged
    poller.stop()
  })

  it("invokes onFrame on each successful capture and never on a failed one", async () => {
    const pushed: Array<{ url: string; seq: number }> = []
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 5000,
      onFrame: (f) => pushed.push({ url: f.url, seq: f.seq }),
      capture: async () => {
        calls += 1
        return calls === 1 ? frameLine("https://p1/") : "Error: no active tab"
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0) // success → push
    await vi.advanceTimersByTimeAsync(5000) // failure → no push
    expect(pushed).toHaveLength(1)
    expect(pushed[0].url).toBe("https://p1/")
    poller.stop()
  })

  it("is idempotent on start and does not overlap slow captures", async () => {
    let calls = 0
    let release: () => void = () => {}
    const poller = new CliFramePoller({
      intervalMs: 1000,
      capture: () => {
        calls += 1
        return new Promise<string>((resolve) => {
          release = () => resolve(frameLine(`https://s${calls}/`))
        })
      },
    })
    poller.start()
    poller.start() // second start is a no-op (one timer)
    await vi.advanceTimersByTimeAsync(0) // tick 1 in flight (awaiting release)
    await vi.advanceTimersByTimeAsync(1000) // tick 2 skipped: inFlight
    expect(calls).toBe(1)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getFrame()!.url).toBe("https://s1/")
    poller.stop()
  })
})

/**
 * Regression suite for the silent permanent stall (measured live: 66 minutes of
 * `frames=0` while `isRunning()` reported true, the panel still drawing a frame
 * whose tab had already been destroyed).
 *
 * Before the self-heal, a capture promise that never settled pinned `inFlight`
 * forever: every later tick early-returned, nothing was counted, and neither a
 * `stop()/start()` nor a config toggle could revive it.
 */
describe("CliFramePoller self-heal", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("recovers when a capture never settles (watchdog clears the guard)", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      captureTimeoutMs: 3000,
      staleTicks: 2,
      capture: () => {
        calls += 1
        // The FIRST capture hangs forever — the exact production shape.
        if (calls === 1) return new Promise<string>(() => {})
        return Promise.resolve(frameLine(`https://recovered${calls}/`))
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    expect(poller.getFrame()).toBeNull()
    // The capture ceiling abandons the hung capture, so the guard is released
    // and the next interval captures again.
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBeGreaterThan(1)
    expect(poller.getFrame()).not.toBeNull()
    expect(poller.getFrame()!.url).toContain("https://recovered")
    expect(poller.getStatus().timeouts).toBeGreaterThan(0)
    poller.stop()
  })

  it("stop() releases the in-flight guard so start() can revive a wedged poller", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      captureTimeoutMs: 60000,
      capture: () => {
        calls += 1
        if (calls === 1) return new Promise<string>(() => {}) // hang
        return Promise.resolve(frameLine("https://alive/"))
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0) // tick 1 wedged
    expect(poller.getStatus().skippedInFlight).toBeGreaterThanOrEqual(0)
    poller.stop()
    // Old behaviour: inFlight stayed true here, so the next start() skipped all
    // ticks and the poller stayed dead until a plugin reload.
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getFrame()!.url).toBe("https://alive/")
    poller.stop()
  })

  it("start() force-restarts a poller whose guard is wedged", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      captureTimeoutMs: 2000,
      capture: () => {
        calls += 1
        if (calls === 1) return new Promise<string>(() => {})
        return Promise.resolve(frameLine(`https://restart${calls}/`))
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0) // wedged capture, timer still alive
    // Jump the wall clock WITHOUT running timers: this is the state a suspended
    // or stalled host wakes up in, where the capture ceiling never got to fire.
    vi.setSystemTime(Date.now() + 60_000)
    const before = poller.getStatus().watchdogResets
    poller.start() // must NOT be a plain no-op now
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getStatus().watchdogResets).toBeGreaterThan(before)
    expect(poller.getFrame()).not.toBeNull()
    poller.stop()
  })

  it("keeps the last good frame through timeouts (never blanks the panel)", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      captureTimeoutMs: 500,
      capture: () => {
        calls += 1
        if (calls === 1) return Promise.resolve(frameLine("https://good/"))
        return new Promise<string>(() => {}) // every later capture hangs
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getFrame()!.url).toBe("https://good/")
    await vi.advanceTimersByTimeAsync(10000)
    // Silent degrade is intentional: the last frame stays, now labelled stale.
    expect(poller.getFrame()!.url).toBe("https://good/")
    expect(poller.getStatus().stale).toBe(true)
    poller.stop()
  })

  it("counts every gate so a stall is never silent again", async () => {
    let busy = true
    const poller = new CliFramePoller({
      intervalMs: 1000,
      isBusy: () => busy,
      capture: async () => frameLine("https://x/"),
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000)
    const s = poller.getStatus()
    expect(s.skippedBusy).toBeGreaterThanOrEqual(2)
    expect(s.lastOutcome).toBe("busy")
    expect(s.attempts).toBe(0)
    // And once the lock clears it captures without a restart.
    busy = false
    await vi.advanceTimersByTimeAsync(1000)
    expect(poller.getFrame()).not.toBeNull()
    expect(poller.getStatus().ok).toBe(1)
    poller.stop()
  })

  it("reports stale=false right after a good frame and stale=true after the budget", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      staleTicks: 2,
      capture: () => {
        calls += 1
        // Only the immediate tick succeeds; later ones return an empty capture.
        return Promise.resolve(calls === 1 ? frameLine("https://once/") : "")
      },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(poller.getStatus().stale).toBe(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(poller.getStatus().stale).toBe(true)
    expect(poller.getStatus().noSentinel).toBe(0) // empty capture is not a parse failure
    expect(poller.getStatus().skippedNoSpace).toBeGreaterThanOrEqual(0)
    poller.stop()
  })
})

/**
 * Issue #60 — the degraded ego-cli frame source must only run while someone
 * watches the panel, must never cold-start an exited browser, and must stop
 * itself after repeated capture failures instead of spawning the CLI forever.
 */
describe("cliFramePollActive (#60)", () => {
  const base = { ws: null, frames: "ego-cli-poll", attachStatus: "ready", enabled: true, watchers: 1 }
  it("is active only when every term holds", () => {
    expect(cliFramePollActive(base)).toBe(true)
    expect(cliFramePollActive({ ...base, ws: "ws://127.0.0.1:9222" })).toBe(false)
    expect(cliFramePollActive({ ...base, frames: "cdp-screencast" })).toBe(false)
    expect(cliFramePollActive({ ...base, frames: undefined })).toBe(false)
    expect(cliFramePollActive({ ...base, attachStatus: "unreachable" })).toBe(false)
    expect(cliFramePollActive({ ...base, enabled: false })).toBe(false)
    expect(cliFramePollActive({ ...base, watchers: 0 })).toBe(false)
    expect(cliFramePollActive({ ...base, watchers: 0, fakeWatcher: true })).toBe(true)
    expect(cliFramePollActive({ ...base, watchers: 3 })).toBe(true)
  })
})

describe("CliFramePoller watcher/source gates (#60)", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("does not capture when the source is gone, and stops itself", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      capture: async () => { calls += 1; return frameLine("https://x/") },
      isSourceAlive: async () => false,
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(0)
    expect(poller.isRunning()).toBe(false)
    expect(poller.getStatus().lastOutcome).toBe("source-gone")
    expect(poller.getStatus().attempts).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(0)
  })

  it("keeps capturing while the source is alive or unknown, stops on a definite false", async () => {
    let calls = 0
    let alive: boolean | undefined = true
    const poller = new CliFramePoller({
      intervalMs: 1000,
      capture: async () => { calls += 1; return frameLine(`https://x${calls}/`) },
      isSourceAlive: async () => alive,
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    alive = undefined
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(2)
    alive = false
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(2)
    expect(poller.isRunning()).toBe(false)
    expect(poller.getStatus().lastOutcome).toBe("source-gone")
  })

  it("treats a rejecting liveness probe as unknown instead of stopping", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      capture: async () => { calls += 1; return frameLine("https://ok/") },
      isSourceAlive: async () => { throw new Error("probe exploded") },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    expect(poller.getFrame()!.url).toBe("https://ok/")
    poller.stop()
  })

  it("stops itself after maxConsecutiveFailures and keeps the last good frame", async () => {
    let calls = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      maxConsecutiveFailures: 3,
      capture: async () => { calls += 1; return calls === 1 ? frameLine("https://good/") : "Error: no active tab" },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(calls).toBe(4)
    expect(poller.isRunning()).toBe(false)
    expect(poller.getStatus().lastOutcome).toBe("source-failed")
    expect(poller.getFrame()!.url).toBe("https://good/")
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(4)
  })

  it("resets the failure counter on a successful capture", async () => {
    const outputs = [frameLine("https://a/"), "err", "err", frameLine("https://b/"), "err", "err", "err"]
    let i = 0
    const poller = new CliFramePoller({
      intervalMs: 1000,
      maxConsecutiveFailures: 3,
      capture: async () => outputs[Math.min(i++, outputs.length - 1)]!,
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(6000)
    expect(i).toBe(7)
    expect(poller.isRunning()).toBe(false)
    expect(poller.getStatus().lastOutcome).toBe("source-failed")
    expect(poller.getFrame()!.url).toBe("https://b/")
  })
})
