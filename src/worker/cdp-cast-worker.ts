#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import { proxyBase } from '../cdp/proxy-base.ts'
import { WebSocket } from 'ws'
import { CdpClient } from './cdp-client.ts'
import { TargetSessions, CdpCaptureBackend } from './capture-cdp.ts'
import { CaptureManager } from './capture-manager.ts'
import { shouldIdleExit, parentGone } from './worker-lifecycle.ts'
import { FfmpegCaptureBackend } from './capture-ffmpeg.ts'
import { PickChannel } from './pick-channel.ts'
import { OverlayChannel } from './overlay-channel.ts'
import type { OverlayUiLabels, OverlayUiState } from './overlay-ui.ts'
import { captureMarked } from '../cdp/marks.ts'
import { BCDP_CDP_ENGINE, capabilitiesFromEnvValue } from '../cdp/capabilities.ts'
import { clampViewportSize, widthWithDelta, computeWindowBounds, aspectHeight } from './window-size.ts'
import { createEndpointResolver, pickForegroundId, type EndpointIO } from './endpoint-authority.ts'
import { defaultLauncherStatePath } from '../cdp/launcher.ts'
import { buildSsrHumanProbe } from './human-check.ts'

const SENTINEL = '@@DSH_RESULT@@'
/**
 * Lightpanda backend — capability projection for THIS connection. The host
 * decides once (probe → attach cache → spawn env); the worker only reads.
 * Absent env = full capabilities = pre-Lightpanda behavior.
 */
const CAPS = capabilitiesFromEnvValue(process.env[BCDP_CDP_ENGINE])
const HOME = homedir() || process.env.HOME || process.env.USERPROFILE || '/root'
const IS_WIN = platform() === 'win32'
const STATE_HOME = IS_WIN ? process.env.LOCALAPPDATA || join(HOME, 'AppData', 'Local') : process.env.XDG_STATE_HOME || join(HOME, '.local', 'state')
const STATE_DIR = process.env.EGO_LINUX_STATE_DIR || join(STATE_HOME, 'ego-lite-linux')
const BROWSER_STATE_FILE = join(STATE_DIR, 'browser.json')
// Plugin-namespaced: the upstream dsh-ego-browser worker writes
// ego-cast.json in the SAME state dir; sharing the file let whichever
// worker wrote last hijack the other panel's bridge (its /api/pick
// would 404 → 点选失败). Never bridge to a file we did not write.
const CAST_STATE_FILE = join(STATE_DIR, 'dsh-browser-cdp.cast.json')

interface CastConfig {
  captureBackend: string
  streamProfile: string
  ffmpegFallbackReason: string
  cdpFps: number
  cdpQuality: number
  cdpMaxWidth: number
  cdpBackstopIntervalMs: number
  cdpBackstopScreenshot: boolean
  ffmpegFps: number
  ffmpegMaxWidth: number
  ffmpegBitrateKbps: number
  ffmpegEncoder: string
  ffmpegPath: string
  ffmpegResolvedPath: string
}

const DEFAULT_CONFIG: CastConfig = {
  captureBackend: 'auto', streamProfile: 'balanced', ffmpegFallbackReason: '',
  cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 3000, cdpBackstopScreenshot: false,
  ffmpegFps: 20, ffmpegMaxWidth: 1280, ffmpegBitrateKbps: 4000, ffmpegEncoder: 'auto', ffmpegPath: '', ffmpegResolvedPath: '',
}
let castConfig: CastConfig = { ...DEFAULT_CONFIG }
try { castConfig = { ...castConfig, ...JSON.parse(process.argv[2] || '{}') } as CastConfig } catch { /* ignore */ }

/**
 * One Runtime.evaluate answers four questions the panel used to guess at:
 * `humanCheck` (unchanged), `readyState` (a page still loading looks dead in a
 * screenshot), `dpr` (a 1.25 phone-preview layout explains "why is the text
 * smaller") and — #20 — `visibilityState` (a background tab reports 'hidden',
 * which is the only reliable "which tab is the user actually looking at").
 * All four ride the SAME 5s-throttled probe — no extra CDP call.
 */
const HUMAN_PROBE_JS = buildSsrHumanProbe()

interface SseClient {
  res: ServerResponse
  blocked: boolean
  pendingFrame: unknown | null
  pendingEvents: Map<string, unknown>
}
interface VideoClient {
  res: ServerResponse
  generation: number
  blocked: boolean
  queue: Buffer[]
}
interface CachedFrame {
  frame: string
  lastActive: number
  viewportW: number | null
  viewportH: number | null
}
interface ActiveBrowser {
  wsUrl: string
  port: number | null
  ws: WebSocket
  cdp: CdpClient
  sessions: TargetSessions
  pid?: number | null
  /** #20 — identity of the instance this connection belongs to. */
  instanceKey?: string
}
interface JpegFrame {
  targetId: string
  data: string
  vw: number | null
  vh: number | null
  ts: number
  backstop?: boolean
  /** Lightpanda backend — actual wire format of `data`, so the panel builds the right data URL. Absent = jpeg (pre-Lightpanda). */
  fmt?: 'jpeg' | 'png'
}

const sseClients = new Set<SseClient>()
const videoClients = new Set<VideoClient>()
const probeCache = new Map<string, { at: number; human: unknown; visibility?: string; readyState?: string; dpr?: number }>()
/**
 * Page zoom per target, kept apart from `probeCache` on purpose: the two are
 * written by different round-trips and must not overwrite each other.
 * `zoom: null` = "asked and could not know" (a backend without
 * Page.getLayoutMetrics) — the panel then shows nothing rather than a guess.
 */
const zoomCache = new Map<string, { at: number; zoom: number | null }>()
const frameCache = new Map<string, CachedFrame>()
// Panel size-sync caches: a CDP round-trip for the windowId/bounds/chrome-frame
// on every drag step is ~5 round-trips; cache them so each step is one
// setWindowBounds. Short TTLs keep them fresh without stalling the drag.
const winCache = new Map<string, { windowId: number; bounds: { left?: number; top?: number; width?: number; height?: number }; at: number }>()
const chromeFrameCache = new Map<string, { width: number; height: number; viewport: { width: number; height: number }; at: number }>()
let active: ActiveBrowser | null = null

/**
 * M1.4 / T5.1c — the pick channel rides the worker's RESIDENT connection.
 *
 * `Overlay`'s enabled state belongs to a CONNECTION, not to the page, so
 * inspect mode cannot live in a per-call process (F10). The cast worker is
 * already one long-lived browser connection with per-target page sessions, so
 * the picker is built on `active` and rebuilt whenever that connection is.
 */
let pickChannel: PickChannel | null = null
let pickChannelWsUrl = ''
function ensurePickChannel(): PickChannel | null {
  if (active === null) return null
  if (pickChannel !== null && pickChannelWsUrl !== active.wsUrl) {
    pickChannel.dispose()
    pickChannel = null
  }
  if (pickChannel === null) {
    pickChannel = new PickChannel({
      cdp: active.cdp,
      sessions: active.sessions,
      getEndpoint: () => (active ? active.wsUrl.replace(/\/devtools\/.*$/, '') : ''),
      onError: (code, message) => process.stderr.write(`[cdp-cast-worker] pick ${code}: ${message}\n`),
    })
    pickChannelWsUrl = active.wsUrl
  }
  return pickChannel
}
/**
 * task_5_3 — the resident overlay channel, built on the same connection as
 * the picker. Its action transport is `/api/overlay` (polled by the panel
 * through the host proxy `/api/bcdp/overlay`), mirroring `/api/pick`.
 */
let overlayChannel: OverlayChannel | null = null
let overlayChannelWsUrl = ''
const IDLE_OVERLAY_STATE = { enabled: false, targetId: '', code: 'idle', message: '', seq: 0, action: null, at: 0, events: [], ui: { recording: false, steps: 0, hasTrace: false } }
function ensureOverlayChannel(): OverlayChannel | null {
  if (active === null) return null
  if (overlayChannel !== null && overlayChannelWsUrl !== active.wsUrl) {
    overlayChannel.dispose()
    overlayChannel = null
  }
  if (overlayChannel === null) {
    overlayChannel = new OverlayChannel({
      cdp: active.cdp,
      sessions: active.sessions,
      onError: (code, message) => process.stderr.write(`[cdp-cast-worker] overlay ${code}: ${message}\n`),
    })
    overlayChannelWsUrl = active.wsUrl
  }
  return overlayChannel
}
let currentStatus: Record<string, unknown> = { backend: 'cdp', state: 'idle', targetId: null, generation: 0, watchers: 0 }
/**
 * The tab the OPERATION side owns (`POST /api/focus`), or null when nobody owns
 * one yet. Deliberately NOT the capture lease: `currentStatus.targetId` answers
 * "what is being screencast", which is a consequence of a watch, not a choice
 * the user made. Keeping them apart is what stops the panel highlight from
 * snapping back after a tab click (see src/runtime/focus.ts).
 */
let focusTargetGlobal: string | null = null
/** #15 — per-session focus slots: session id → target id it last drove. */
const focusTargetBySession = new Map<string, string>()
let videoInit: { generation: number; mime: string; buffer: Buffer } | null = null

function normalizeConfig(input: Record<string, unknown>): CastConfig {
  const next: CastConfig = { ...castConfig }
  const enumValue = (key: keyof CastConfig, values: readonly unknown[]): void => {
    if (values.includes(input[key])) (next as unknown as Record<string, unknown>)[key as string] = input[key]
  }
  const numberValue = (key: keyof CastConfig, min: number, max: number): void => {
    const v = input[key]
    if (Number.isFinite(v) && (v as number) >= min && (v as number) <= max) (next as unknown as Record<string, unknown>)[key as string] = v
  }
  enumValue('captureBackend', ['auto', 'cdp', 'ffmpeg'])
  if (typeof input.ffmpegFallbackReason === 'string') next.ffmpegFallbackReason = input.ffmpegFallbackReason
  enumValue('streamProfile', ['low', 'balanced', 'high'])
  enumValue('ffmpegEncoder', ['auto', 'software', 'h264_mf', 'h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'h264_vaapi'])
  numberValue('cdpFps', 5, 30); numberValue('cdpQuality', 1, 100); numberValue('cdpMaxWidth', 320, 1920); numberValue('cdpBackstopIntervalMs', 1000, 10000)
  if (typeof input.cdpBackstopScreenshot === 'boolean') next.cdpBackstopScreenshot = input.cdpBackstopScreenshot
  numberValue('ffmpegFps', 5, 30); numberValue('ffmpegMaxWidth', 320, 1920); numberValue('ffmpegBitrateKbps', 500, 20000)
  if (typeof input.ffmpegPath === 'string') next.ffmpegPath = input.ffmpegPath
  if (typeof input.ffmpegResolvedPath === 'string') next.ffmpegResolvedPath = input.ffmpegResolvedPath
  return next
}
castConfig = normalizeConfig(castConfig as unknown as Record<string, unknown>)

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'cache-control': 'no-store' })
  res.end(payload)
}

async function readJson(req: IncomingMessage, maxBytes = 8192): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) throw new Error('body too large')
    chunks.push(Buffer.from(chunk as Uint8Array))
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>
}

function writeSse(res: ServerResponse, event: string, payload: unknown): boolean {
  return res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
}

function queueSse(client: SseClient, event: string, payload: unknown): void {
  if (event === 'frame') client.pendingFrame = payload
  else client.pendingEvents.set(event, payload)
}

function sendSse(client: SseClient, event: string, payload: unknown): void {
  if (client.blocked) { queueSse(client, event, payload); return }
  try {
    if (!writeSse(client.res, event, payload)) {
      client.blocked = true
      client.res.once('drain', () => {
        client.blocked = false
        const pendingEvents = [...client.pendingEvents]
        const pendingFrame = client.pendingFrame
        client.pendingEvents.clear()
        client.pendingFrame = null
        for (const [pendingEvent, pendingPayload] of pendingEvents) sendSse(client, pendingEvent, pendingPayload)
        if (pendingFrame) sendSse(client, 'frame', pendingFrame)
      })
    }
  } catch { sseClients.delete(client) }
}

function broadcast(event: string, payload: unknown): void {
  for (const client of sseClients) sendSse(client, event, payload)
}

function publishStatus(status: Record<string, unknown>): void {
  currentStatus = { ...currentStatus, ...status }
  broadcast('capture-status', currentStatus)
}

function publishJpeg(frame: JpegFrame): void {
  frameCache.delete(frame.targetId)
  frameCache.set(frame.targetId, { frame: frame.data, lastActive: frame.ts, viewportW: frame.vw, viewportH: frame.vh })
  while (frameCache.size > 30) frameCache.delete(frameCache.keys().next().value as string)
  // Lightpanda backend — label the wire format so the panel builds the right
  // data URL (a png frame prefixed image/jpeg renders as a broken image).
  broadcast('frame', frame.data !== undefined && CAPS.imageFormat === 'png' ? { ...frame, fmt: 'png' } : frame)
}

function publishVideoInit(event: { generation: number; buffer: Buffer }): void {
  videoInit = { generation: event.generation, mime: '', buffer: event.buffer }
  for (const client of videoClients) {
    if (client.generation === event.generation) writeVideo(client, event.buffer)
  }
}

function publishVideoChunk(event: { generation: number; buffer: Buffer }): void {
  for (const client of videoClients) {
    if (client.generation === event.generation) writeVideo(client, event.buffer)
  }
}

function writeVideo(client: VideoClient, buffer: Buffer): void {
  if (client.blocked) {
    client.queue.push(buffer)
    if (client.queue.length > 8) {
      videoClients.delete(client)
      try { client.res.destroy(new Error('video client is too slow')) } catch { /* ignore */ }
    }
    return
  }
  try {
    if (!client.res.write(buffer)) {
      client.blocked = true
      client.res.once('drain', () => {
        client.blocked = false
        const pending = client.queue.shift()
        if (pending) writeVideo(client, pending)
      })
    } else if (client.queue.length > 0) writeVideo(client, client.queue.shift()!)
  } catch { videoClients.delete(client) }
}

function endVideo({ generation }: { generation?: number } = {}): void {
  for (const client of [...videoClients]) {
    if (generation === undefined || client.generation === generation) {
      videoClients.delete(client)
      try { client.res.end() } catch { /* ignore */ }
    }
  }
}

const manager = new CaptureManager({
  getConfig: () => castConfig,
  onStatus: publishStatus,
  // Lightpanda backend — no screencast methods and no window: neither backend
  // can produce pixels, so the manager refuses to start a capture loop.
  screencastSupported: CAPS.screencast,
  backendFactories: {
    cdp: ({ onStatus }) => {
      if (!active) throw new Error('no live browser')
      return new CdpCaptureBackend({ cdp: active.cdp, sessions: active.sessions, getConfig: () => castConfig, onStatus, onJpegFrame: publishJpeg, imageFormat: CAPS.imageFormat })
    },
    ffmpeg: ({ generation, onStatus }) => {
      if (!active) throw new Error('no live browser')
      return new FfmpegCaptureBackend({ sessions: active.sessions, browserPid: active.pid ?? 0, getConfig: () => castConfig, generation, onStatus, onVideoInit: publishVideoInit, onVideoChunk: publishVideoChunk, onVideoEnd: endVideo })
    },
  },
})

/**
 * #20 — the endpoint resolver. io.fs/net are the only place this worker touches
 * state files or /json/version for AUTHORITY purposes; every function falls
 * back silently (a missing/bad file is "no candidate", never an error).
 */
const fsp = await import('node:fs/promises')
const endpointIO: EndpointIO = {
  statMtime: async (p) => { try { return (await fsp.stat(p)).mtimeMs } catch { return -1 } },
  readJson: async (p) => { try { return JSON.parse(await fsp.readFile(p, 'utf8')) as Record<string, unknown> } catch { return null } },
  fetchVersion: async (u) => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(1000) })
      if (!r.ok) return null
      const j = await r.json() as { webSocketDebuggerUrl?: string }
      return { wsUrl: typeof j.webSocketDebuggerUrl === 'string' ? j.webSocketDebuggerUrl : undefined }
    } catch { return null }
  },
  isAlive: (pid) => { try { process.kill(pid, 0); return true } catch { return false } },
  env: process.env as Record<string, string | undefined>,
}
const endpointResolver = createEndpointResolver(endpointIO, { browserStatePath: BROWSER_STATE_FILE, launcherStatePath: defaultLauncherStatePath() })

async function resolveBrowser(): Promise<{ wsUrl: string; port: number | null; pid: number | null; instanceKey: string } | null> {
  return endpointResolver.resolve()
}

async function listTargets(): Promise<Array<{ targetId: string; url: string; title: string; type: string }>> {
  if (!active) return []
  const result = await active.cdp.call('Target.getTargets') as { targetInfos?: Array<{ targetId: string; url: string; title: string; type: string }> }
  return (result.targetInfos || []).filter((target) => target.type === 'page')
}

/**
 * Where to ask "which page is in front". One code path serves both launches:
 * a local launcher gives a loopback DevTools port, a remote attach gives only a
 * WebSocket URL (and possibly a proxy that speaks `/json/*`).
 */
async function devtoolsBase(browser: Pick<ActiveBrowser, 'port' | 'wsUrl'> | null): Promise<{ base: string; remote: boolean } | null> {
  if (browser === null) return null
  if (browser.port !== null) return { base: `http://127.0.0.1:${browser.port}`, remote: false }
  const base = proxyBase(browser.wsUrl)
  return base === null ? null : { base, remote: true }
}

/**
 * Remote foreground observation, cached.
 *
 * Two things must be cheap here because this runs on the 1s spaces tick: the
 * success answer is reused for a second, and a proxy that does NOT serve
 * `/json/*` is remembered for a while instead of being re-asked every tick
 * (a 404 every second would be noise in the logs for the whole session).
 */
const proxyObserveCache: { at: number; id: string | null; failedUntil: number; base: string } = { at: 0, id: null, failedUntil: 0, base: '' }

/**
 * Which tab is "current", and WHY.
 *
 * This used to be one expression with three competing sources, which is how the
 * panel ended up disagreeing with itself:
 *   - `currentStatus.targetId` — the tab being CAPTURED (a watch lease). Using
 *     it as "active" left every row `active:false` until a watch started, and
 *     the panel (which renders active rows only) then never started one: a
 *     deadlock, not a glitch.
 *   - `/json/list` foreground pick — the tab the USER is looking at. The old
 *     "first page" rule was a wrong assumption (#20 / findings F3): a freshly
 *     opened New Tab usually sorts first, so the panel snapped to it. Locally
 *     the pick now goes visibility → first non-blank → first; through the
 *     remote proxy path (`/json/*` over the proxy) a per-page CDP probe is not
 *     possible, so there the first page stays — #12 semantics unchanged.
 *   - the panel's own selection — belongs to the view focus, not here.
 *
 * Order: per-session focus (validated against the live list) → explicit host
 * focus → foreground observation (local: visibility-ranked list; remote: proxy
 * list) → none. `known` lets the caller pass the target list it already
 * fetched, so a closed tab cannot keep the highlight.
 */
async function activeTargetInfo(known?: readonly string[], sessionId?: string): Promise<{ id: string | null; source: 'focus-session' | 'focus' | 'foreground' | 'foreground-remote' | 'none' }> {
  const inKnown = (id: string): boolean => known === undefined || known.includes(id)
  // #15 — the calling session's own driven tab wins (synchronous Map.get, no
  // new await point on this ~500ms hot path). ego's operation layer already
  // isolates sessions, so this reads an existing fact rather than guessing.
  if (sessionId) {
    const scoped = focusTargetBySession.get(sessionId)
    if (scoped !== undefined && inKnown(scoped)) return { id: scoped, source: 'focus-session' }
  }
  if (focusTargetGlobal !== null && inKnown(focusTargetGlobal)) return { id: focusTargetGlobal, source: 'focus' }
  const target = await devtoolsBase(active)
  if (target === null) return { id: null, source: 'none' }
  const now = Date.now()
  if (target.remote && now < proxyObserveCache.failedUntil) return { id: null, source: 'none' }
  if (target.remote && proxyObserveCache.base === target.base && now - proxyObserveCache.at < 1000) {
    return proxyObserveCache.id === null ? { id: null, source: 'none' } : { id: proxyObserveCache.id, source: 'foreground-remote' }
  }
  try {
    const response = await fetch(`${target.base}/json/list`, { signal: AbortSignal.timeout(1500) })
    if (!response.ok) {
      // Remember the miss: this proxy has no HTTP face, stop asking every tick.
      if (target.remote) { proxyObserveCache.failedUntil = now + 30_000; proxyObserveCache.base = target.base }
      return { id: null, source: 'none' }
    }
    const list = await response.json() as Array<{ id?: string; url?: string; type?: string }>
    const pages = list.filter((entry): entry is { id: string; url?: string } => entry.type === 'page' && typeof entry.id === 'string')
    // #20 (F3): the front tab is picked by visibility instead of list order.
    // The answer rides the HUMAN_PROBE_JS cache the spaces tick already keeps
    // warm (both enumerate the same ≤30 page targets) — a tab with no cached
    // probe yet is treated as unknown, never probed extra here (probe budget).
    const visibilityOf = (id: string): string | undefined => {
      const cached = probeCache.get(id)
      return cached?.visibility !== undefined && now - cached.at <= 5000 ? cached.visibility : undefined
    }
    const id = target.remote
      ? pages.find((p) => p.id !== undefined)?.id ?? null
      : await pickForegroundId(pages.slice(0, 30), visibilityOf)
    if (target.remote) {
      proxyObserveCache.at = now
      proxyObserveCache.id = id
      proxyObserveCache.base = target.base
      proxyObserveCache.failedUntil = 0
    }
    if (id !== null && inKnown(id)) return { id, source: target.remote ? 'foreground-remote' : 'foreground' }
  } catch {
    if (target.remote) { proxyObserveCache.failedUntil = now + 30_000; proxyObserveCache.base = target.base }
  }
  return { id: null, source: 'none' }
}

/** String-only view of `activeTargetInfo` for the single-target routes. */
async function activeTargetId(sessionId?: string): Promise<string | null> {
  return (await activeTargetInfo(undefined, sessionId)).id
}

/** Shape of HUMAN_PROBE_JS's answer (every branch carries all five fields). */
interface ProbeValue {
  detected?: boolean
  kind?: string | null
  readyState?: string
  dpr?: number
  visibilityState?: string
}

/**
 * Page zoom for one target, on the same 5s cadence as the probe.
 *
 * Why the ratio of two viewports: `layoutViewport.clientWidth` is in CSS pixels
 * BEFORE zoom and `cssLayoutViewport.clientWidth` is the visual width, so their
 * ratio IS the zoom factor (1 = 100%). `outerWidth/innerWidth` was rejected — it
 * reports the browser chrome and is wrong for embedded/remote targets.
 *
 * Never throws into the caller: `Page.getLayoutMetrics` is absent on some CDP
 * variants, and a metadata probe must not cost a spaces row.
 */
function probeZoom(browser: ActiveBrowser, targetId: string, now: number): void {
  const cached = zoomCache.get(targetId)
  if (cached !== undefined && now - cached.at <= 5000) return
  browser.sessions.call(targetId, 'Page.getLayoutMetrics', {}, 3000)
    .then((raw: unknown) => {
      const metrics = (raw || {}) as { layoutViewport?: { clientWidth?: number }; cssLayoutViewport?: { clientWidth?: number } }
      const layoutW = Number(metrics.layoutViewport?.clientWidth)
      const cssW = Number(metrics.cssLayoutViewport?.clientWidth)
      const pct = Number.isFinite(layoutW) && Number.isFinite(cssW) && cssW > 0 ? Math.round((layoutW / cssW) * 100) : 0
      zoomCache.set(targetId, { at: Date.now(), zoom: pct > 0 ? pct : null })
    })
    .catch(() => { zoomCache.set(targetId, { at: Date.now(), zoom: null }) })
}

async function snapshotSpaces(sessionId?: string): Promise<Array<Record<string, unknown>>> {
  // Bind the live browser once: the module-level `active` may be replaced by a
  // reconnect between two awaits, and this snapshot must describe one connection.
  const browser = active
  if (browser === null) return []
  const targets = await listTargets()
  const ids = targets.map((target) => target.targetId)
  const activeInfo = await activeTargetInfo(ids, sessionId)
  const activeId = activeInfo.id
  // The capture lease travels separately: the panel outlines `active` while the
  // watch keeps screencasting `capturing` (they are allowed to differ). #15 —
  // multiple targets may be captured at once, so `capturing` is per-row now.
  const capturingIds = new Set((currentStatus.targetIds as string[] | undefined) ?? (currentStatus.targetId ? [currentStatus.targetId as string] : []))
  const spaces: Array<Record<string, unknown>> = []
  const now = Date.now()
  for (const target of targets.slice(0, 30)) {
    const frame = frameCache.get(target.targetId)
    const session = browser.sessions.get(target.targetId)
    const cached = probeCache.get(target.targetId)
    if (!cached || now - cached.at > 5000) {
      browser.sessions.call(target.targetId, 'Runtime.evaluate', { expression: HUMAN_PROBE_JS, returnByValue: true, awaitPromise: false }, 3000)
        .then((result: unknown) => { const r = (result as { result?: { value?: ProbeValue | null } }).result?.value || null; probeCache.set(target.targetId, { at: Date.now(), human: r, visibility: r?.visibilityState, readyState: r?.readyState, dpr: r?.dpr }) }).catch(() => { /* ignore */ })
    }
    // Only the tab the user is looking at pays the extra round-trip; a background
    // tab's zoom cannot change without it becoming active anyway.
    if (target.targetId === activeId) probeZoom(browser, target.targetId, now)
    const probe = (cached?.human ?? null) as ProbeValue | null
    spaces.push({ targetId: target.targetId, url: target.url, title: target.title, active: target.targetId === activeId, activeSource: target.targetId === activeId ? activeInfo.source : '', capturing: capturingIds.has(target.targetId), lastActive: frame?.lastActive || 0, viewportW: frame?.viewportW || session?.viewportW, viewportH: frame?.viewportH || session?.viewportH, humanCheck: probe === null ? null : { detected: probe.detected === true, kind: probe.kind ?? null }, readyState: probe?.readyState, dpr: probe?.dpr, visibility: probe?.visibilityState, zoom: zoomCache.get(target.targetId)?.zoom ?? null })
  }
  // A target id is a runtime handle: a closed tab must not leave a zoom entry behind.
  const liveIds = new Set(targets.map((target) => target.targetId))
  for (const id of [...zoomCache.keys()]) if (!liveIds.has(id)) zoomCache.delete(id)
  spaces.sort((a, b) => Number(b.active) - Number(a.active) || (b.lastActive as number) - (a.lastActive as number))
  return spaces
}

async function connectLoop(): Promise<void> {
  while (true) {
    const browser = await resolveBrowser()
    if (!browser) { await sleep(3000); continue }
    try {
      const ws = new WebSocket(browser.wsUrl)
      await new Promise<void>((resolve, reject) => { ws.addEventListener('open', () => resolve(), { once: true } as AddEventListenerOptions); ws.addEventListener('error', () => reject(new Error('ws error')), { once: true } as AddEventListenerOptions) })
      const cdp = new CdpClient(ws)
      const sessions = new TargetSessions(cdp)
      active = { ...browser, ws, cdp, sessions }
      // #20 — the watcher may only close THIS connection while it is live.
      verifySkips = 0
      publishStatus({ browserConnected: true })
      await manager.browserConnected()
      await new Promise<void>((resolve) => { ws.addEventListener('close', () => resolve(), { once: true } as AddEventListenerOptions); ws.addEventListener('error', () => resolve(), { once: true } as AddEventListenerOptions) })
      await manager.browserDisconnected()
      await sessions.dispose()
    } catch (error) {
      publishStatus({ state: 'failed', code: 'browser-disconnected', message: (error as Error).message, browserConnected: false })
    } finally {
      active = null
      if (overlayChannel) { overlayChannel.dispose(); overlayChannel = null; overlayChannelWsUrl = '' }
      await sleep(2000)
    }
  }
}

/**
 * #20 (F2) — endpoint authority while the socket is ALIVE.
 *
 * `connectLoop` only re-resolves on ws close/error, so a stale snapshot that
 * still reaches a living wrong browser would never be replaced. Every 5s the
 * watcher asks the resolver again; a different `instanceKey` (new browser on a
 * new port, or the state file taking authority over the env snapshot) closes
 * the current socket so the loop swaps to the winner. Hard guards, all from the
 * issue thread's regression list:
 *   - remote env (`#12`) → the watcher never runs, env stays the only authority;
 *   - no live candidate → nothing happens, the connection is never broken on a
 *     probe miss (维持 3s 重试语义);
 *   - unchanged fingerprint AND an answering active port → zero network.
 */
let lastFingerprint = ''
let verifySkips = 0
async function maybeReplaceEndpoint(): Promise<void> {
  if (endpointResolver.remoteAuthoritative()) return
  const fp = await endpointResolver.fingerprint()
  const browser = active
  if (browser === null) return
  const current = browser.instanceKey ?? ''
  if (fp === lastFingerprint) {
    // Reverse check (spec §2): the state files did not move, but the instance
    // we hold may have died without the socket noticing. Throttled to every
    // third tick (~15s) to keep the steady-state network budget small.
    if (verifySkips++ % 3 !== 0 || browser.port === null) return
    const alive = await endpointIO.fetchVersion(`http://127.0.0.1:${browser.port}/json/version`)
    if (alive !== null) return
  } else {
    lastFingerprint = fp
  }
  const next = await resolveBrowser()
  if (!next) return
  if (next.instanceKey === current) return
  process.stderr.write(`[cdp-cast-worker] endpoint replaced: ${current} -> ${next.instanceKey}\n`)
  try { browser.ws.close() } catch { /* ignore */ }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function stopSiblingWorkers(): void {
  const self = process.pid
  // Only match processes where cdp-cast-worker.mjs is the DIRECT script
  // argument of the node executable. The DSH subprocess runner (our parent
  // process tree) merely *mentions* the script path in its command line — the
  // old loose `*cdp-cast-worker.mjs*` substring match plus `taskkill /T` killed
  // the runner and with it our own tree, so the worker died a few hundred ms
  // after spawn, before ever writing ego-cast.json (issues #34 defect 2 / #40;
  // same root cause behind the empty watch panels in #38/#43). Ancestors of
  // self are additionally excluded defensively.
  // (Paths containing spaces inside quotes are not matched — the installed
  // plugin path never has any.)
  const SCRIPT_ARG_RE = /node(?:\.exe)?"?\s+"?[^"\s]*cdp-cast-worker\.mjs(?:["\s]|$)/i
  if (IS_WIN) {
    const ps = [
      `$self = ${self}`,
      `$procs = Get-CimInstance Win32_Process`,
      `$anc = @{}`,
      `$cur = $procs | Where-Object { $_.ProcessId -eq $self } | Select-Object -First 1`,
      `while ($cur) { $anc[[int]$cur.ProcessId] = $true; $cur = $procs | Where-Object { $_.ProcessId -eq $cur.ParentProcessId } | Select-Object -First 1 }`,
      // Issue #62 — relaxed Windows sweep: any process whose command line has
      // cdp-cast-worker.mjs as a DIRECT script argument (node.exe OR the
      // Electron host binary), never a runner.js parent that only mentions the
      // path. Self and ancestors are excluded via $anc.
      `$procs | Where-Object { $_.CommandLine -and $_.CommandLine -match '(^|\\s)"?[^"\\s]*cdp-cast-worker\\.mjs"?(\\s|$)' -and $_.CommandLine -notmatch 'runner\\.js' -and -not $anc[[int]$_.ProcessId] } | Select-Object -ExpandProperty ProcessId`,
    ].join('; ')
    try {
      const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 8000 })
      for (const line of output.split(/\r?\n/)) if (/^\d+$/.test(line.trim())) try { execFileSync('taskkill', ['/PID', line.trim(), '/T', '/F'], { stdio: 'ignore' }) } catch { /* ignore */ }
    } catch { /* ignore */ }
    return
  }
  try {
    const output = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', timeout: 8000 })
    const rows = new Map<number, { ppid: number; args: string }>()
    for (const line of output.split('\n')) {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/)
      if (match) rows.set(Number(match[1]), { ppid: Number(match[2]), args: match[3] })
    }
    const ancestors = new Set<number>([self])
    let pp = rows.get(self)?.ppid
    while (pp !== undefined && pp > 0 && !ancestors.has(pp)) {
      ancestors.add(pp)
      pp = rows.get(pp)?.ppid
    }
    for (const [pid, row] of rows) {
      if (ancestors.has(pid)) continue
      if (SCRIPT_ARG_RE.test(row.args)) try { process.kill(pid, 'SIGTERM') } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

async function main(): Promise<void> {
  stopSiblingWorkers()
  rmSync(CAST_STATE_FILE, { force: true })
  // Issue #62 — idle-exit activity clock: every HTTP request refreshes it.
  let lastActivityAt = Date.now()
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    lastActivityAt = Date.now()
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    try {
      if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { workerOk: true, browserConnected: !!active, capture: manager.status() })
      if (req.method === 'GET' && url.pathname === '/api/spaces') {
        const sid = typeof url.searchParams.get('sessionId') === 'string' ? url.searchParams.get('sessionId')!.trim() : ''
        return sendJson(res, 200, { ok: true, spaces: active ? await snapshotSpaces(sid || undefined) : [], capture: manager.status() })
      }
      if (req.method === 'GET' && url.pathname === '/api/watch/status') return sendJson(res, 200, { ok: true, ...manager.status() })
      if (req.method === 'GET' && url.pathname === '/api/video/status') return sendJson(res, 200, { ok: true, ...manager.status(), mime: videoInit?.mime || null })
      if (req.method === 'POST' && url.pathname === '/api/config') { castConfig = normalizeConfig(await readJson(req)); await manager.updateConfig(); return sendJson(res, 200, { ok: true, config: castConfig }) }
      if (req.method === 'POST' && url.pathname === '/api/watch/start') {
        if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' })
        const body = await readJson(req) as { clientId: string; targetId: string; sessionId?: string }
        const status = await manager.startWatch(body)
        // #15 — the lease remembers its session; agent-driven focus moves to
        // that session's slot so activeTargetInfo can prefer it later.
        const sid = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
        if (sid !== '' && typeof body.targetId === 'string' && body.targetId !== '') focusTargetBySession.set(sid, body.targetId)
        return sendJson(res, 200, { ok: true, ...status })
      }
      if (req.method === 'POST' && url.pathname === '/api/watch/switch') {
        const body = await readJson(req) as { clientId: string; targetId: string; sessionId?: string }
        const status = await manager.switchWatch(body)
        const sid = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
        if (sid !== '' && typeof body.targetId === 'string' && body.targetId !== '') focusTargetBySession.set(sid, body.targetId)
        // task_5_6 — a tab switch moves the overlay with the active target in
        // the same request; the old target is stripped before the new one is
        // injected (OverlayChannel.attach removes first).
        if ((status as { ok?: boolean }).ok !== false && overlayChannel && typeof body.targetId === 'string') {
          await overlayChannel.retarget(body.targetId)
        }
        return sendJson(res, 200, { ok: true, ...status })
      }
      if (req.method === 'POST' && url.pathname === '/api/watch/stop') {
        const stopped = await manager.stopWatch(await readJson(req) as { clientId: string })
        // Leaving the live view ends the overlay: nothing may stay injected.
        if (overlayChannel) await overlayChannel.detach()
        return sendJson(res, 200, { ok: true, ...stopped })
      }
      if (req.method === 'POST' && url.pathname === '/api/input') {
        const body = await readJson(req)
        if (!active) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        if (!body.targetId) return sendJson(res, 400, { ok: false, code: 'target-required', error: 'targetId required' })
        const targets = await listTargets()
        if (!targets.some((target) => target.targetId === body.targetId)) {
          return sendJson(res, 409, { ok: false, code: 'capture-target-stale', error: 'target is no longer available' })
        }
        try {
          return sendJson(res, 200, await active.sessions.sendInput(body.targetId as string, body))
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'input-dispatch-failed', error: (error as Error).message || String(error) })
        }
      }
      // M1.4 / T5.20 — toggle the picker on the resident connection. `DOM` and
      // `Overlay` are enabled in canonical order and pinned to this connection;
      // `highlightConfig` is always sent (M0.7 enforces it in-process).
      if (req.method === 'POST' && url.pathname === '/api/pick') {
        const body = await readJson(req)
        if (!active) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        // Lightpanda backend — the Overlay domain and Runtime.bindingCalled do
        // not exist on this engine, so the inspect-mode pick path cannot work.
        // Gated HERE with an engine-aware code (the panel maps it to i18n);
        // `/api/pick/click` stays available: its hit-test path needs neither.
        if (body.enabled === true && (!CAPS.overlay || !CAPS.bindingCalled)) {
          return sendJson(res, 503, { ok: false, code: 'engine-unsupported', error: 'this engine does not support Overlay-based picking' })
        }
        const channel = ensurePickChannel()
        if (channel === null) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const targetId = typeof body.targetId === 'string' ? body.targetId : ''
        // The panel knows the user's locale; pass its bar labels through so
        // the injected page overlay is not stuck on the zh fallbacks.
        const rawLabels = (body as { labels?: unknown }).labels
        const uiLabels = rawLabels !== null && typeof rawLabels === 'object'
          ? {
              quote: typeof (rawLabels as { quote?: unknown }).quote === 'string' ? (rawLabels as { quote: string }).quote : undefined,
              quoted: typeof (rawLabels as { quoted?: unknown }).quoted === 'string' ? (rawLabels as { quoted: string }).quoted : undefined,
            }
          : undefined
        try {
          const enabling = body.enabled === true
          // task_0_3 spike: inspect mode's hit test hits the overlay ball first,
          // so hide the overlay while inspect mode is armed and restore it once
          // inspect mode has exited (the picker disarms on pick / disable).
          if (enabling && overlayChannel) await overlayChannel.suspend()
          const state = await channel.setEnabled(enabling, targetId, uiLabels)
          if (overlayChannel && overlayChannel.isSuspended() && (enabling ? !state.enabled : true)) await overlayChannel.resume()
          return sendJson(res, 200, { ok: true, state })
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'pick-failed', error: (error as Error).message || String(error) })
        }
      }
      // T5.1b fallback — panel-sent viewport coordinates resolve through a hit
      // test instead of an Overlay inspect event. Same describe/measure/UI
      // pipeline as the event path.
      if (req.method === 'POST' && url.pathname === '/api/pick/click') {
        const body = await readJson(req)
        if (!active) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const channel = ensurePickChannel()
        if (channel === null) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const targetId = typeof body.targetId === 'string' ? body.targetId : ''
        const x = typeof body.x === 'number' ? body.x : NaN
        const y = typeof body.y === 'number' ? body.y : NaN
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          return sendJson(res, 400, { ok: false, code: 'invalid-point', error: 'x/y must be finite numbers' })
        }
        try {
          return sendJson(res, 200, { ok: true, state: await channel.pickAt(targetId, x, y) })
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'pick-failed', error: (error as Error).message || String(error) })
        }
      }
      // The panel polls this to observe a pick; `POST /api/pick` only changes
      // the mode. No page-side polling is involved — the event arrives on the
      // resident connection.
      if (req.method === 'GET' && url.pathname === '/api/pick') {
        const channel = pickChannel
        if (channel === null) {
          return sendJson(res, 200, {
            ok: true,
            state: { enabled: false, targetId: '', code: 'idle', message: '', errorClass: '', lastPick: null, lastAction: null, picks: 0, enabledDomains: [] },
          })
        }
        const pickState = channel.state()
        // Inspect mode has exited (picked / disabled): bring the overlay back.
        if (!pickState.enabled && overlayChannel?.isSuspended()) await overlayChannel.resume()
        return sendJson(res, 200, { ok: true, state: pickState })
      }
      // task_5_3 — resident overlay on the cast worker's long-lived connection.
      // POST {enabled:true, targetId, labels, recording, steps, hasTrace} injects
      // (or updates in place); {enabled:false} strips every trace; omitted
      // enabled refreshes the status line without re-arming. GET is the panel's
      // poll: the state carries the last action and its monotonic seq.
      if (req.method === 'GET' && url.pathname === '/api/overlay') {
        return sendJson(res, 200, { ok: true, state: overlayChannel ? overlayChannel.state() : IDLE_OVERLAY_STATE })
      }
      if (req.method === 'POST' && url.pathname === '/api/overlay') {
        const body = await readJson(req) as Record<string, unknown>
        if (!active) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const channel = ensureOverlayChannel()
        if (channel === null) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const rawLabels = body.labels
        const labels: OverlayUiLabels | undefined = rawLabels !== null && typeof rawLabels === 'object' ? rawLabels as OverlayUiLabels : undefined
        const ui: OverlayUiState = { recording: body.recording === true, steps: typeof body.steps === 'number' ? body.steps : 0, hasTrace: body.hasTrace === true }
        try {
          if (body.enabled === false) return sendJson(res, 200, { ok: true, state: await channel.detach() })
          if (body.enabled === true) {
            const targetId = typeof body.targetId === 'string' && body.targetId !== '' ? body.targetId : (await activeTargetId()) || ''
            const state = await channel.attach(targetId, labels, ui)
            return sendJson(res, 200, { ok: state.enabled, state, ...(state.enabled ? {} : { code: state.code, error: state.message }) })
          }
          return sendJson(res, 200, { ok: true, state: await channel.update(labels, ui) })
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'overlay-failed', error: (error as Error).message || String(error) })
        }
      }
      // 阶段 3 / R4 (T3.2) — set-of-marks capture on the resident connection:
      // one call returns the shot AND the numbered element map, with no page
      // injection. `captureMarked` scopes every call to the target's page
      // session, so no sessionId is passed here.
      if (req.method === 'POST' && url.pathname === '/api/marks') {
        const body = await readJson(req)
        if (!active) return sendJson(res, 409, { ok: false, code: 'browser-disconnected', error: 'no live browser' })
        const targetId = typeof body.targetId === 'string' ? body.targetId : ''
        if (!targetId) return sendJson(res, 400, { ok: false, code: 'target-required', error: 'targetId required' })
        const targets = await listTargets()
        if (!targets.some((target) => target.targetId === targetId)) {
          return sendJson(res, 409, { ok: false, code: 'capture-target-stale', error: 'target is no longer available' })
        }
        try {
          const result = await captureMarked(
            (method, params, options) => active!.sessions.call(targetId, method, params, options?.timeoutMs ?? 15000),
            undefined,
            {
              limit: typeof body.limit === 'number' ? body.limit : 20,
              highlightIndex: typeof body.highlightIndex === 'number' ? body.highlightIndex : undefined,
              measureRects: body.measureRects !== false,
              // Lightpanda backend — the engine only accepts png; a jpeg request
              // is rewritten by the projection instead of failing with -32000.
              format: CAPS.imageFormat === 'png' ? 'png' : body.format === 'jpeg' ? 'jpeg' : 'png',
              quality: CAPS.imageFormat === 'png' ? undefined : typeof body.quality === 'number' ? body.quality : undefined,
              timeoutMs: 15000,
            },
          )
          return sendJson(res, result.ok ? 200 : 502, result)
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'marks-failed', error: (error as Error).message || String(error) })
        }
      }
      // POST /api/focus — the host owns "which tab is current". Body:
      // { targetId }. An id that is no longer live answers `focus-stale` so the
      // host can drop it instead of highlighting a tab that is gone; an empty id
      // clears the focus. This route never activates anything: activating is a
      // side effect of a deliberate user action (switch-tab), and doing it from
      // a sync path is what makes Windows raise the window on every poll.
      if (req.method === 'POST' && url.pathname === '/api/focus') {
        if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' })
        const body = await readJson(req)
        const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : ''
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
        if (targetId === '') {
          focusTargetGlobal = null
          if (sessionId !== '') focusTargetBySession.delete(sessionId)
          else focusTargetBySession.clear()
          return sendJson(res, 200, { ok: true, cleared: true })
        }
        const ids = (await listTargets()).map((target) => target.targetId)
        if (!ids.includes(targetId)) {
          return sendJson(res, 409, { ok: false, code: 'focus-stale', error: 'that target is gone', targetId })
        }
        // #15 — agent-driven writes carry a session id: slot per session. The
        // global slot stays for operator clicks (switch-tab below) and old
        // clients, which preserves 1.13.x behavior when no session is given.
        if (sessionId !== '') focusTargetBySession.set(sessionId, targetId)
        else focusTargetGlobal = targetId
        // task_5_6 — the overlay follows the tab the user is driving.
        if (overlayChannel) await overlayChannel.retarget(targetId)
        return sendJson(res, 200, { ok: true, targetId })
      }
      if (req.method === 'POST' && url.pathname === '/api/close') {
        const body = await readJson(req)
        const targetId = typeof body?.targetId === 'string' ? body.targetId : ''
        if (!active || !targetId) return sendJson(res, 400, { ok: false, error: 'targetId required' })
        if (overlayChannel && overlayChannel.state().targetId === targetId) await overlayChannel.detach()
        await active.cdp.call('Target.closeTarget', { targetId })
        // A closed tab must not keep owning the focus, or every later snapshot
        // would either highlight nothing or highlight the wrong row.
        if (focusTargetGlobal === targetId) focusTargetGlobal = null
        for (const [sid, tid] of focusTargetBySession) if (tid === targetId) focusTargetBySession.delete(sid)
        return sendJson(res, 200, { ok: true })
      }
      // POST /api/screenshot — fresh high-resolution PNG of one tab. Unlike the
      // screencast frames (capped width/JPEG), this asks the page directly for
      // its real pixels so the fullscreen preview stays crisp when zoomed.
      if (req.method === 'POST' && url.pathname === '/api/screenshot') {
        if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' })
        const body = await readJson(req)
        const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : ''
        if (targetId === '') return sendJson(res, 400, { ok: false, error: 'targetId required' })
        try {
          const shot = await active.sessions.call(targetId, 'Page.captureScreenshot', { format: 'png', fromSurface: true }, 15000) as { data?: string } | null
          if (!shot || typeof shot.data !== 'string' || shot.data === '') {
            return sendJson(res, 502, { ok: false, error: 'empty screenshot' })
          }
          return sendJson(res, 200, { ok: true, mime: 'image/png', dataUrl: 'data:image/png;base64,' + shot.data })
        } catch (error) {
          return sendJson(res, 502, { ok: false, error: (error as Error).message || String(error) })
        }
      }
      // POST /api/switch-tab — make one tab the browser's active target. Unlike
      // the passive frame capture, a user clicking a tab in the panel MEANS
      // "show me that tab", so activating it is the intended side effect; the
      // screencast follows the active target on its own.
      if (req.method === 'POST' && url.pathname === '/api/switch-tab') {
        const body = await readJson(req)
        const targetId = typeof body?.targetId === 'string' ? body.targetId : ''
        if (!active || targetId === '') return sendJson(res, 400, { ok: false, error: 'targetId required' })
        try {
          await active.cdp.call('Target.activateTarget', { targetId })
          // Remember the choice: this is the one place where activating and
          // focusing are the same intent (the operator asked for it).
          focusTargetGlobal = targetId
          return sendJson(res, 200, { ok: true, targetId })
        } catch (error) {
          return sendJson(res, 502, { ok: false, error: (error as Error).message || String(error) })
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/flush') { if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' }); let total = 0; try { const jar = await active.cdp.call('Storage.getCookies') as { cookies?: unknown[] }; total = Array.isArray(jar?.cookies) ? jar.cookies.length : 0 } catch { total = 0 } const flushed = await active.cdp.call('Storage.flushCookies').then(() => total).catch(() => 0); return sendJson(res, 200, { ok: true, total, flushed }) }
      // POST /api/window-size — panel size-sync drives the REAL Chrome window.
      // Body: { width?, height?, delta?, dy?, aspect?, maximize? }. The client's
      // live-image box maps to a window viewport, plus Chrome's own frame delta
      // (outer-inner), via Browser.setWindowBounds. windowId/chrome-frame are
      // cached so each drag step is a single round-trip.
      if (req.method === 'POST' && url.pathname === '/api/window-size') {
        if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' })
        const body = await readJson(req)
        const targetId = await activeTargetId()
        if (!targetId) return sendJson(res, 409, { ok: false, error: 'no active page target' })
        try {
          let win = winCache.get(targetId)
          if (!win || Date.now() - win.at > 10_000) {
            const r = await active.cdp.call('Browser.getWindowForTarget', { targetId }) as { windowId: number; bounds?: { left?: number; top?: number; width?: number; height?: number } }
            win = { windowId: r.windowId, bounds: r.bounds || {}, at: Date.now() }
            winCache.set(targetId, win)
          }
          if (body.maximize === true) {
            await active.cdp.call('Browser.setWindowBounds', { windowId: win.windowId, bounds: { windowState: 'maximized' } })
            return sendJson(res, 200, { ok: true, maximized: true, windowId: win.windowId })
          }
          let cf = chromeFrameCache.get(targetId)
          if (!cf || Date.now() - cf.at > 2_000) {
            const ev = await active.sessions.call(targetId, 'Runtime.evaluate', { expression: '({ow:outerWidth,oh:outerHeight,iw:innerWidth,ih:innerHeight})', returnByValue: true }, 3000) as { result?: { value?: { ow?: number; oh?: number; iw?: number; ih?: number } } }
            const v = ev?.result?.value || {}
            cf = {
              width: Math.max(0, (v.ow || 0) - (v.iw || 0)),
              height: Math.max(0, (v.oh || 0) - (v.ih || 0)),
              viewport: { width: v.iw || 0, height: v.ih || 0 },
              at: Date.now(),
            }
            chromeFrameCache.set(targetId, cf)
          }
          const cur = cf.viewport
          const width = typeof body.width === 'number' && Number.isFinite(body.width) ? body.width : (typeof body.delta === 'number' && Number.isFinite(body.delta) ? widthWithDelta(cur.width, body.delta) : cur.width)
          let height = typeof body.height === 'number' && Number.isFinite(body.height) ? body.height : (typeof body.dy === 'number' && Number.isFinite(body.dy) ? cur.height + body.dy : cur.height)
          if (typeof body.aspect === 'string' && body.aspect !== '') height = aspectHeight(width, body.aspect, height)
          const clamped = clampViewportSize(width, height)
          const bounds = computeWindowBounds(clamped, { width: cf.width, height: cf.height }, { left: win.bounds.left, top: win.bounds.top })
          await active.cdp.call('Browser.setWindowBounds', { windowId: win.windowId, bounds })
          cf.viewport = { width: clamped.width, height: clamped.height }
          cf.at = Date.now()
          return sendJson(res, 200, { ok: true, windowId: win.windowId, viewport: { width: clamped.width, height: clamped.height } })
        } catch (error) {
          return sendJson(res, 502, { ok: false, error: (error as Error).message || String(error) })
        }
      }
      // POST /api/navigate — panel refresh / manual URL. Body: { reload?, ignoreCache?, url? }.
      if (req.method === 'POST' && url.pathname === '/api/navigate') {
        if (!active) return sendJson(res, 409, { ok: false, error: 'no live browser' })
        const body = await readJson(req)
        const targetId = await activeTargetId()
        if (!targetId) return sendJson(res, 409, { ok: false, error: 'no active page target' })
        try {
          if (body.reload === true) {
            await active.sessions.call(targetId, 'Page.reload', { ignoreCache: body.ignoreCache === true }, 15000)
            return sendJson(res, 200, { ok: true, reloaded: true, targetId })
          }
          const navUrl = typeof body.url === 'string' ? body.url.trim() : ''
          if (navUrl === '') return sendJson(res, 400, { ok: false, error: 'url required' })
          await active.sessions.call(targetId, 'Page.navigate', { url: navUrl }, 15000)
          return sendJson(res, 200, { ok: true, url: navUrl, targetId })
        } catch (error) {
          return sendJson(res, 502, { ok: false, error: (error as Error).message || String(error) })
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' })
        res.write(':ok\n\n')
        const client: SseClient = { res, blocked: false, pendingFrame: null, pendingEvents: new Map() }
        sseClients.add(client)
        writeSse(res, 'capture-status', manager.status())
        snapshotSpaces().then((spaces) => { if (sseClients.has(client)) writeSse(res, 'spaces', spaces) }).catch(() => { /* ignore */ })
        const close = (): void => { sseClients.delete(client) }; req.on('close', close); res.on('close', close); return
      }
      if (req.method === 'GET' && url.pathname === '/api/video/stream') {
        const generation = Number(url.searchParams.get('generation'))
        if (!videoInit || generation !== currentStatus.generation || generation !== videoInit.generation) return sendJson(res, 409, { ok: false, error: 'stale video generation', generation: currentStatus.generation })
        res.writeHead(200, { 'content-type': 'video/mp4', 'cache-control': 'no-store', 'x-ego-generation': String(generation), 'x-ego-backend': 'ffmpeg' })
        const client: VideoClient = { res, generation, blocked: false, queue: [] }
        videoClients.add(client); writeVideo(client, videoInit.buffer)
        const close = (): void => { videoClients.delete(client) }; req.on('close', close); res.on('close', close); return
      }
      sendJson(res, 404, { ok: false, error: 'not found' })
    } catch (error) { sendJson(res, 500, { ok: false, error: (error as Error).message || String(error) }) }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  mkdirSync(STATE_DIR, { recursive: true })
  // Issue #62 — atomic state write: temp file + rename, so a concurrent reader
  // never sees a half-written `{ port, pid }`.
  const stateJson = JSON.stringify({ port, pid: process.pid }, null, 2)
  try {
    const tmpState = `${CAST_STATE_FILE}.${process.pid}.tmp`
    writeFileSync(tmpState, stateJson)
    renameSync(tmpState, CAST_STATE_FILE)
  } catch {
    try { writeFileSync(CAST_STATE_FILE, stateJson) } catch { /* ignore */ }
  }
  const metadataTimer = setInterval(() => {
    if (!active || sseClients.size === 0) return
    snapshotSpaces().then((spaces) => broadcast('spaces', spaces)).catch(() => { /* ignore */ })
  }, 1000)
  // #20 — endpoint watcher; independent of the SSE tick so it also runs while
  // nobody is watching (the next panel open must not meet a stale endpoint).
  const endpointTimer = setInterval(() => { maybeReplaceEndpoint().catch(() => { /* ignore */ }) }, 5000)
  // Issue #62 — idle exit / parent watchdog timers (assigned after shutdown).
  let idleTimer: NodeJS.Timeout | null = null
  let parentTimer: NodeJS.Timeout | null = null
  const shutdown = async (): Promise<void> => {
    clearInterval(metadataTimer)
    clearInterval(endpointTimer)
    if (idleTimer !== null) clearInterval(idleTimer)
    if (parentTimer !== null) clearInterval(parentTimer)
    await manager.dispose().catch(() => { /* ignore */ })
    try { active?.ws?.close() } catch { /* ignore */ }
    try { const state = JSON.parse(await import('node:fs/promises').then((fs) => fs.readFile(CAST_STATE_FILE, 'utf8'))) as { pid?: number }; if (state.pid === process.pid) rmSync(CAST_STATE_FILE, { force: true }) } catch { /* ignore */ }
    server.close()
    process.exit(0)
  }
  // Issue #62 — a worker nobody watches and that holds no capture target exits
  // after the idle budget (default 120s; DSH_BCDP_WORKER_IDLE_EXIT_MS overrides,
  // 0 disables). This is the server-side reaper for orphaned generations.
  const idleEnv = process.env.DSH_BCDP_WORKER_IDLE_EXIT_MS
  const idleParsed = idleEnv === undefined || idleEnv === '' ? NaN : Number(idleEnv)
  const idleMs = Number.isFinite(idleParsed) && idleParsed >= 0 ? idleParsed : 120_000
  idleTimer = setInterval(() => {
    const st = manager.status() as { watchers?: unknown; targetIds?: unknown }
    const leases = typeof st.watchers === 'number' ? st.watchers : 0
    const targets = Array.isArray(st.targetIds) ? st.targetIds.length : 0
    if (shouldIdleExit({ watchers: sseClients.size, activeTargets: leases + targets, idleMs, now: Date.now(), lastActivityAt })) void shutdown()
  }, 5000)
  idleTimer.unref?.()
  // Issue #62 — parent-death watchdog: an orphan whose runner parent vanished
  // must not stay resident. DSH_BCDP_WORKER_PARENT_WATCH=0 disables it.
  if (process.env.DSH_BCDP_WORKER_PARENT_WATCH !== '0') {
    parentTimer = setInterval(() => {
      if (parentGone(process.ppid)) void shutdown()
    }, 5000)
    parentTimer.unref?.()
  }
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown)
  console.log(`${SENTINEL}${JSON.stringify({ ok: true, port, pid: process.pid })}`)
  connectLoop().catch((error: Error) => console.error('cdp-cast-worker: connect loop failed', error))
}

main().catch((error: Error) => { console.error('cdp-cast-worker failed:', error.stack || error.message); process.exit(1) })
