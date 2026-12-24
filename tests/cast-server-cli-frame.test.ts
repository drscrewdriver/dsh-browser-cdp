import { describe, it, expect } from "vitest";
import type { EgoContext } from "../src/types.ts";
type CastCfg = Parameters<typeof initCastServer>[1];
type CastBridge = Parameters<typeof initCastServer>[2];
import { join } from "node:path";
import { tmpdir } from "node:os";
import { initCastServer, EGO_SPACES_ROUTE, EGO_CLI_FRAME_ROUTE, CLI_FRAME_TARGET_ID } from "../src/cast-server.ts";
import type { CliFramePoller } from "../src/cast/cli-frame-poller.ts"

// Hermeticity: ensureWorker() reads a real worker-state file (castStatePath) and
// may find a LIVE cast worker from an actual DSH session, which would make it
// return a real port instead of null and bypass the cli-frame synthesis branch.
// Point the state dir at a path that can never hold our state file, so
// knownWorkerState() finds nothing and ensureWorker falls to the (throwing)
// subprocess mock → null.
process.env.EGO_LINUX_STATE_DIR = join(tmpdir(), `bcdp-cli-frame-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)

// Integration evidence for the ego-cli degraded frame source: drives the real
// initCastServer with a fake webServer (captures the trust-fence-guarded
// handlers) + a controlled poller, then invokes the two new behaviours — the
// cli-frame route (200 PNG / 204) and the /spaces cliFrameMode synthesis.
// subprocess.spawn throws so ensureWorker resolves null fast (no 8s deadline).

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const TRUST = { headers: { cookie: "dsh-auth-abc=1" } }
const UNTRUST = { headers: { cookie: "" } }

class MockRes {
  statusCode = 0
  headers: Record<string, unknown> = {}
  body: unknown = null
  ended = false
  writeHead(code: number, hs?: Record<string, unknown>) { this.statusCode = code; Object.assign(this.headers, hs ?? {}); return this }
  setHeader(k: string, v: unknown) { this.headers[k] = v }
  end(chunk?: unknown) { this.ended = true; if (chunk !== undefined) this.body = chunk }
  json() { return JSON.parse(String(this.body)) as Record<string, unknown> }
}

interface Handlers { [path: string]: (req: unknown, res: unknown) => Promise<void> }
function mount(poller: CliFramePoller | null): Handlers {
  const handlers: Handlers = {}
  const webServer = {
    register: (opts: { path: string; handler: (req: unknown, res: unknown) => Promise<void> }) => {
      handlers[opts.path] = opts.handler
      return () => {}
    },
  }
  const ctx = {
    get: (name: string) => (name === "webServer" ? webServer : undefined),
    subprocess: { spawn: () => { throw new Error("no subprocess under test") } },
    effect: () => {},
    logger: { info: () => {}, warn: () => {} },
  } as unknown as EgoContext
  const cfg = { captureBackend: "auto", streamProfile: "balanced" } as unknown as CastCfg
  const bridge = { onChange: () => () => {}, source: () => ({}) } as unknown as CastBridge
  initCastServer(ctx, cfg, bridge, null, undefined, undefined, poller)
  return handlers
}

const framePoller = {
  isRunning: () => true,
  getFrame: () => ({ png: PNG, url: "https://agent.test/page", title: "Agent Page", seq: 7, updatedAt: 1234 }),
} as unknown as CliFramePoller
const emptyPoller = { isRunning: () => true, getFrame: () => null } as unknown as CliFramePoller
const offPoller = { isRunning: () => false, getFrame: () => ({ png: PNG, url: "", title: "", seq: 1, updatedAt: 1 }) } as unknown as CliFramePoller

describe("cli-frame route (ego-cli degraded source)", () => {
  it("serves the newest frame as image/png", async () => {
    const h = mount(framePoller)
    const res = new MockRes()
    await h[EGO_CLI_FRAME_ROUTE](TRUST, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers["content-type"]).toBe("image/png")
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(res.headers["x-cli-frame-seq"]).toBe("7")
    expect((res.body as Buffer).equals(PNG)).toBe(true)
  })

  it("returns 204 when the running poller has no frame yet", async () => {
    const h = mount(emptyPoller)
    const res = new MockRes()
    await h[EGO_CLI_FRAME_ROUTE](TRUST, res)
    expect(res.statusCode).toBe(204)
    expect(res.body).toBeNull()
  })

  it("returns 204 when the poller is not running (switch off / cdp link)", async () => {
    const h = mount(offPoller)
    const res = new MockRes()
    await h[EGO_CLI_FRAME_ROUTE](TRUST, res)
    expect(res.statusCode).toBe(204)
  })

  it("trust fence rejects an unauthenticated frame request", async () => {
    const h = mount(framePoller)
    const res = new MockRes()
    await h[EGO_CLI_FRAME_ROUTE](UNTRUST, res)
    expect(res.statusCode).toBe(401)
  })
})

describe("spaces cliFrameMode synthesis", () => {
  it("synthesizes one synthetic space when no worker but the poller has a frame", async () => {
    const h = mount(framePoller)
    const res = new MockRes()
    await h[EGO_SPACES_ROUTE](TRUST, res)
    const data = res.json()
    expect(data.ok).toBe(true)
    expect(data.cliFrameMode).toBe(true)
    expect(data.cliFrameIntervalMs).toBe(3000)
    const spaces = data.spaces as Array<Record<string, unknown>>
    expect(spaces).toHaveLength(1)
    expect(spaces[0].targetId).toBe(CLI_FRAME_TARGET_ID)
    expect(spaces[0].url).toBe("https://agent.test/page")
    expect(spaces[0].title).toBe("Agent Page")
    expect(spaces[0].active).toBe(true)
  })

  it("falls back to the empty 'no live agent browser' state when the poller has no frame", async () => {
    const h = mount(emptyPoller)
    const res = new MockRes()
    await h[EGO_SPACES_ROUTE](TRUST, res)
    const data = res.json()
    expect(data.ok).toBe(false)
    expect(data.cliFrameMode).toBeUndefined()
    expect(data.spaces).toEqual([])
    expect(data.reason).toBe("no live agent browser")
  })
})

// ── Issue #60: watcher-count change notifications + index wiring ──────────────
import { readFileSync } from "node:fs";
import { onPanelWatcherChange, panelWatcherCount, proxyWorkerStream } from "../src/cast-server.ts";

class FakeSseRes {
  handlers: Record<string, Array<() => void>> = {}
  writeHead() { return this }
  write() { return true }
  end() {}
  on(ev: string, fn: () => void) { (this.handlers[ev] ||= []).push(fn); return this }
}

describe("panel watcher change notifications (#60)", () => {
  it("fires only when the watcher set size actually changes", () => {
    const seen: number[] = []
    const off = onPanelWatcherChange((n) => seen.push(n))
    const before = panelWatcherCount()
    const a = new FakeSseRes()
    const b = new FakeSseRes()
    const dropA = proxyWorkerStream(-1, a as never, "/api/bcdp/stream")
    const dropB = proxyWorkerStream(-1, b as never, "/api/bcdp/stream")
    expect(panelWatcherCount()).toBe(before + 2)
    expect(seen).toEqual([before + 1, before + 2])
    dropA()
    dropA() // idempotent: removing an already-removed client must not notify again
    expect(panelWatcherCount()).toBe(before + 1)
    expect(seen).toEqual([before + 1, before + 2, before + 1])
    dropB()
    expect(panelWatcherCount()).toBe(before)
    expect(seen).toEqual([before + 1, before + 2, before + 1, before])
    off()
    const c = new FakeSseRes()
    const dropC = proxyWorkerStream(-1, c as never, "/api/bcdp/stream")
    dropC()
    expect(seen).toHaveLength(4) // unsubscribed listener no longer fires
  })

  it("a throwing listener does not break client registration or other listeners", () => {
    const seen: number[] = []
    const offBad = onPanelWatcherChange(() => { throw new Error("bad listener") })
    const offGood = onPanelWatcherChange((n) => seen.push(n))
    const before = panelWatcherCount()
    const a = new FakeSseRes()
    const drop = proxyWorkerStream(-1, a as never, "/api/bcdp/stream")
    expect(panelWatcherCount()).toBe(before + 1)
    expect(seen).toEqual([before + 1])
    drop()
    offBad()
    offGood()
  })
})

describe("index.ts cli-poll gate wiring (#60)", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8")
  it("drives the poller from the shared predicate with the watcher term", () => {
    expect(src).toContain("cliFramePollActive({ ...cliPollGate, watchers: panelWatcherCount(), fakeWatcher })")
    expect(src).toContain("onPanelWatcherChange(() => syncCliPoller())")
    expect(src).toContain("isSourceAlive: probeCliSourceAlive")
    expect(src).toContain("probeCliBrowserRunning({")
    expect(src).not.toContain("const cliFrameActive =")
  })
})
