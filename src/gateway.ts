// src/gateway.ts — host-side HTTP gateway exposing the `ego-browser` config
// to the browser through a self-hosted `/bcdp/api` route.
//
// The DSH typertGateway `/api` RPC dispatch was the original channel
// (TypertRemoteService + @Remote), but the host's SRC discovery
// (ctx.reflect.props enumeration) is not claiming plugin-owned service
// endpoints on the current dsh snapshot. The self-hosted HTTP route
// mirrors the better-sidebar / dsh-plugin-interpreters pattern:
// `ctx.webServer.register` claims a prefix route, the handler reads/writes
// the settings seam in-process (no wire-layer allowlist gate), and the
// browser reaches it through `fetch('/bcdp/api/<method>')`.
//
// Route shape:
//   POST /bcdp/api/get  → { ok: true, value: { config: ResolvedConfig } }
//   POST /bcdp/api/set  body: { patch: Partial<Config> }
//                        → { ok: true, value: { config: ResolvedConfig } }
// Errors carry { ok: false, error: { code, message } }.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { resolveConfig } from './config.ts'
import type { EgoContext, WebServerLike } from './types.ts'
import type { FfmpegInstallationManager, FfmpegStatus } from './ffmpeg-installation.ts'
import type { RawConfig, ResolvedConfig } from './types.ts'
import {
  defaultAttachCache,
  refreshAttach,
  refreshLocalProbe,
  probeEndpoint,
} from './cdp-targets.ts'
import { createSubprocessCliIo } from './cdp/cli-link.ts'
import { resolveTabbitCli } from './cdp/tabbit-cli-link.ts'
import { setAttachEndpoint, recycleWorker } from './cast-server.ts'
import { captureTabReport, TAB_REPORT_FILE_PREFIX, type TabAnchorReport } from './tab-report.ts'

export interface PicksStoreDeps {
  /** Workspace picks dir for one session (undefined = none registered). */
  resolveDir(sessionId: string | undefined): string | undefined
  /**
   * Routes with no CDP websocket (ego CLI / Tabbit) build the same report from
   * an in-page DOM scan instead. Absent = those routes keep answering 409.
   */
  fallbackTabReport?(input: { targetId: string; urlHint: string; titleHint: string }): Promise<TabAnchorReport>
}

export interface SettingsBridge {
  source(): Record<string, unknown>
  onChange(cb: () => void): () => void
}

/** HTTP route prefix owning every ego-browser API request. */
const API_PREFIX = '/bcdp/api'

/**
 * Archive dir for CDP-PICKS blocks: the composer holds a one-line reference
 * and the raw JSON lives here (the dsh-paste-dock content model — the raw
 * expanded text must not flood the input). Plugin-namespaced subdir under
 * the same state root the cast worker uses.
 */
function picksDir(): string {
  const e = process.env
  const isWin = process.platform === 'win32'
  const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || '' : '/root')
  const stateHome = e.EGO_LINUX_STATE_DIR || (isWin
    ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`)
    : (e.XDG_STATE_HOME || `${home}/.local/state`))
  return stateHome.endsWith('ego-lite-linux')
    ? resolve(stateHome, 'picks')
    : resolve(stateHome, 'ego-lite-linux', 'picks')
}

/** Config keys the `set` endpoint accepts (allow-list; unknown keys are dropped). */
const ALLOWED_KEYS = new Set<string>([
  'isolateSpaces', 'idleTimeoutMin',
  'chromePath', 'captureBackend', 'streamProfile', 'cdpFps', 'cdpQuality',
  'cdpMaxWidth', 'cdpBackstopIntervalMs', 'ffmpegFps', 'ffmpegMaxWidth', 'ffmpegBitrateKbps',
  'ffmpegEncoder', 'ffmpegPath', 'githubMirror', 'runtimeArgs', 'chromeArgs',
  // egress Phase 4: the managed-browser proxy is a settings field, so the panel's
  // `set` endpoint must accept it (unknown keys are dropped silently otherwise).
  'browserProxy',
  // 1.22.6 — the proxy GROUP block. Three keys, one bug: the group editor has
  // shipped with every one of them missing here since the list was introduced,
  // so on bridge-track hosts the panel reported "宿主拒绝了这次修改" for any
  // valid row (reported with http://127.0.0.1:30987). The allow-list is the only
  // gate on that path, and it drops unknown keys silently — hence a settings row
  // that rendered fine but could never be saved. tests/gateway-allowlist.test.ts
  // now asserts every panel-writable field is on this list.
  'proxyGroup', 'proxyMode', 'proxyProbeTimeoutMs',
  // ── R1/R7: connection sequence + activation ─────────────────────────────
  // `links` is canonical; `cdpTargets` stays writable for one version so an
  // older cached panel cannot be locked out of saving the sequence.
  'links', 'cdpTargets', 'activeTargetId', 'cdpMode', 'cdpProbeTimeoutMs', 'remoteEnabled',
  'cursorHud', 'cursorName', 'allowLocalFallback', 'localHeadless', 'localUserDataDir',
  // 1.22.0 — `localHeadless` became a three-state value and gained a companion
  // switch; both are settings-panel fields, so the `set` endpoint must accept
  // them or the card would silently discard the write.
  'autoHeadedOnHuman',
  // ── Lightpanda backend: managed-serve extra args (the link row carries its
  // own servePath; --host/--port stay managed). ──
  'lightpandaArgs',
  // ── 阶段 10: JEV/Laya judge ─────────────────────────────────────────────
  // The two key fields are writable here for the same reason `links` is: the
  // panel is where a user configures them, and a key that cannot be saved is a
  // hop that can never be enabled.
  'jevUrl', 'jevKey', 'jevModel', 'layaUrl', 'layaKey', 'layaModel',
  'judgePrefer', 'jevChunkSize', 'jevMaxImageBytes', 'jevHistoryLimit',
  'jevArchiveImage', 'jevEvaluate', 'jevStepBudget', 'jevWallMs',
])

/**
 * Is this settings key writable through the panel's `set` endpoint?
 *
 * Exported so a test can pin the list: a key the panel renders but this list
 * omits fails SILENTLY (the write is dropped, the UI reverts on the next
 * poll), which is far harder to notice than an outright error. `browserProxy`
 * joined the list with egress task_4.1 for exactly that reason.
 */
export function isWritableConfigKey(key: string): boolean {
  return ALLOWED_KEYS.has(key)
}

interface EnvelopeOk<T> { ok: true; value: T }
interface EnvelopeError { ok: false; error: { code: string; message: string } }
type Envelope<T> = EnvelopeOk<T> | EnvelopeError

interface SetResult {
  config: ResolvedConfig
  ffmpegStatus: FfmpegStatus | null
}

interface GetResult {
  config: ResolvedConfig
  ffmpegStatus: FfmpegStatus | null
}

interface CodedErrorLike extends Error {
  code?: string
}

/**
 * Register the `/bcdp/api` HTTP route on the host's web server.
 *
 * The route reads/writes the `ego-browser` settings namespace in-process
 * through the bridge + `ctx.settings`. The settings service is optional:
 * when absent, `get` degrades to the entry source and `set` returns a
 * clear error.
 */
export function registerEgoBrowserGateway(
  ctx: EgoContext,
  bridge: SettingsBridge,
  ffmpegManager: FfmpegInstallationManager | null,
  picks?: PicksStoreDeps,
): void {
  ctx.effect?.(() => {
    const webServer = (ctx as EgoContext).get?.('webServer') as WebServerLike | undefined
    if (!webServer || typeof webServer.register !== 'function') return
    return webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler: async (reqRaw: unknown, resRaw: unknown) => {
        const req = reqRaw as IncomingMessage
        const res = resRaw as ServerResponse
        if (req.method !== 'POST') {
          writeJson(res, 405, envelopeError('method-not-allowed', 'POST only'))
          return
        }
        const origin = req.headers.origin
        if (origin) {
          let originHost: string
          try {
            originHost = new URL(origin).host
          } catch {
            writeJson(res, 400, envelopeError('invalid-origin', 'invalid Origin header'))
            return
          }
          if (!req.headers.host || originHost !== req.headers.host) {
            writeJson(res, 403, envelopeError('origin-not-allowed', 'same-origin requests only'))
            return
          }
        }
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
          writeJson(res, 415, envelopeError('content-type-not-supported', 'application/json required'))
          return
        }
        const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
        const method = pathname.startsWith(`${API_PREFIX}/`)
          ? pathname.slice(`${API_PREFIX}/`.length)
          : undefined
        if (method === undefined || method.includes('/')) {
          writeJson(res, 404, envelopeError('not-found', 'unknown ego-browser API method'))
          return
        }
        try {
          const body = await readJsonBody(req)
          if (method === 'get') {
            const config = resolveConfig(bridge.source() as RawConfig)
            const ffmpegStatus = ffmpegManager ? await ffmpegManager.check({ configuredPath: config.ffmpegPath, requestedEncoder: config.ffmpegEncoder }) : null
            writeJson(res, 200, envelopeOk<GetResult>({ config, ffmpegStatus }))
          } else if (method === 'set') {
            // 0.1.7: config writes belong to the declarative settings form
            // (configForms). The gateway only serves runtime capability routes.
            writeJson(res, 410, { ok: false, error: { code: 'GONE', message: 'config writes moved to the 0.1.7 settings form' } })
          } else if (method === 'ffmpeg-status') {
            writeJson(res, 200, envelopeOk({ ffmpegStatus: ffmpegManager?.status() || null }))
          } else if (method === 'ffmpeg-check') {
            const config = resolveConfig(bridge.source() as RawConfig)
            const ffmpegStatus = await ffmpegManager?.check({ configuredPath: config.ffmpegPath, requestedEncoder: config.ffmpegEncoder })
            writeJson(res, 200, envelopeOk({ ffmpegStatus: ffmpegStatus || null }))
          } else if (method === 'ffmpeg-install') {
            const config = resolveConfig(bridge.source() as RawConfig)
            const githubMirror = typeof body.githubMirror === 'string' ? body.githubMirror : config.githubMirror
            const ffmpegStatus = ffmpegManager?.startInstall({ githubMirror, configuredPath: config.ffmpegPath, requestedEncoder: config.ffmpegEncoder })
            writeJson(res, 200, envelopeOk({ ffmpegStatus: ffmpegStatus || null }))
          } else if (method === 'cdp-status') {
            // Live attach state for the panel badge (read-only; no re-probe).
            writeJson(res, 200, envelopeOk({ attach: defaultAttachCache.get() }))
          } else if (method === 'cdp-refresh') {
            // Re-probe the ACTIVATED target and push the outcome into the attach
            // cache + cast worker. Mirror of triggerCdpRefresh() in index.ts so
            // a manual refresh from the panel has the same effect as a settings
            // change.
            const cfg = resolveConfig(bridge.source() as RawConfig)
            // local mode: refresh means "re-read what the launcher already has",
            // NEVER "start one". Routing this through refreshAttach with
            // useLauncher would make the panel's ⟳ a second launch path that
            // silently defeats localLaunchPolicy — and it would also clobber the
            // launcher's ready row with a bare `status:'local'`, so a browser
            // that WAS up would vanish from the badge.
            const attach = cfg.cdpMode === 'local'
              ? await refreshLocalProbe({ cache: defaultAttachCache, timeoutMs: cfg.cdpProbeTimeoutMs })
              : await refreshAttach({
                  targets: cfg.links,
                  activeTargetId: cfg.activeTargetId,
                  mode: cfg.cdpMode,
                  timeoutMs: cfg.cdpProbeTimeoutMs,
                  cache: defaultAttachCache,
                  // R7 — same wiring as triggerCdpRefresh(): a local ego CLI link
                  // is probed through the host subprocess service.
                  cliIo: createSubprocessCliIo(ctx.subprocess),
                  sdkPath: fileURLToPath(new URL('../runtime/ego-browser/dist/out/index.js', import.meta.url)),
                  bundledCli: fileURLToPath(new URL('../runtime/ego-linux/bin/ego-browser.mjs', import.meta.url)),
                  // Lightpanda backend — managed-serve extra args for `lightpanda` rows.
                  lightpandaArgs: cfg.lightpandaArgs,
                  // Same cold-start gate as triggerCdpRefresh(): leaving this
                  // undefined let an undefined value mean "cold start allowed",
                  // so a panel refresh could pop a browser window that a settings
                  // change would not. Both paths must read the same switch.
                  cliProbeColdStart: cfg.allowProbeColdStart === true,
                  tabbitProbe: (link) => {
                    const cli = resolveTabbitCli(link.cliPath)
                    return cli.found
                      ? { ok: true, cliPath: cli.cliPath }
                      : { ok: false, cliPath: cli.cliPath, code: 'tabbit-cli-missing', message: cli.error }
                  },
                })
            const ws = attach.status === 'ready' && attach.wsUrl !== '' ? attach.wsUrl : null
            if (setAttachEndpoint(ws, attach.status === 'ready' ? attach.engine ?? 'unknown' : null)) {
              void recycleWorker('cdp manual refresh').catch(() => null)
            }
            writeJson(res, 200, envelopeOk({ attach }))
          } else if (method === 'cdp-probe') {
            // One-shot probe of an arbitrary endpoint (used by the per-target
            // "probe" button). Returns the raw outcome; the panel writes it back
            // into the target's probe* fields and persists on save.
            const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
            if (endpoint === '') {
              writeJson(res, 400, envelopeError('invalid-endpoint', 'endpoint is required'))
              return
            }
            const timeoutMs = typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs) ? body.timeoutMs : undefined
            const outcome = await probeEndpoint(endpoint, { timeoutMs })
            writeJson(res, 200, envelopeOk({ outcome }))
          } else if (method === 'picks-save') {
            const picksSession = typeof (body as { session?: unknown }).session === 'string' ? (body as { session: string }).session : undefined
            const picksDir0 = picks ? picks.resolveDir(picksSession) : undefined
            if (!picksDir0) {
              writeJson(res, 409, envelopeError('no-workspace', 'no registered workspace resolves for this session'))
              return
            }
            // Archive one CDP-PICKS block under <picksDir>; the composer holds
            // only the one-line reference. A client-supplied file name is
            // honored ONLY when it passes the strict name check (overwrite =
            // same-page merge), otherwise a fresh timestamped file is created.
            const saveBody = body as { block?: unknown; file?: unknown }
            const block = typeof saveBody.block === 'string' ? saveBody.block : ''
            if (block === '') {
              writeJson(res, 400, envelopeError('invalid-block', 'block is required'))
              return
            }
            const file = typeof saveBody.file === 'string' && /^[A-Za-z0-9._-]+\.json$/.test(saveBody.file)
              ? saveBody.file
              : `picks-${Date.now()}.json`
            const dir = picksDir0
            await mkdir(dir, { recursive: true })
            const target = resolve(dir, file)
            if (!target.startsWith(resolve(dir))) {
              writeJson(res, 400, envelopeError('invalid-path', 'path escapes the picks dir'))
              return
            }
            await writeFile(target, block, 'utf8')
            writeJson(res, 200, envelopeOk({ path: target, file }))
          } else if (method === 'picks-load') {
            const loadSession = typeof (body as { session?: unknown }).session === 'string' ? (body as { session: string }).session : undefined
            const loadDir0 = picks ? picks.resolveDir(loadSession) : undefined
            if (!loadDir0) {
              writeJson(res, 409, envelopeError('no-workspace', 'no registered workspace resolves for this session'))
              return
            }
            // Read one archived CDP-PICKS block back (dock card rendering).
            const loadBody = body as { file?: unknown }
            const file = typeof loadBody.file === 'string' && /^[A-Za-z0-9._-]+\.json$/.test(loadBody.file)
              ? loadBody.file
              : ''
            if (file === '') {
              writeJson(res, 400, envelopeError('invalid-file', 'file is required'))
              return
            }
            try {
              const content = await readFile(resolve(loadDir0, file), 'utf8')
              writeJson(res, 200, envelopeOk({ content }))
            } catch (error) {
              writeJson(res, 404, envelopeError('not-found', error instanceof Error ? error.message : String(error)))
            }
          } else if (method === 'tab-anchor-report') {
            // Whole-page anchor report: one click → one archived JSON carrying
            // the page's interactive candidates + snapshot-scoped anchors, and
            // the composer holds only a `@"picks/<file>.json"` reference. It
            // reuses the picks store/dock/badge machinery (findings §1) — only
            // the capture differs from the element-pick path.
            const repSession = typeof (body as { session?: unknown }).session === 'string' ? (body as { session: string }).session : undefined
            const repDir = picks ? picks.resolveDir(repSession) : undefined
            if (!repDir) {
              writeJson(res, 409, envelopeError('no-workspace', 'no registered workspace resolves for this session'))
              return
            }
            const repTargetId = typeof (body as { targetId?: unknown }).targetId === 'string' ? (body as { targetId: string }).targetId : ''
            if (repTargetId === '') {
              writeJson(res, 400, envelopeError('invalid-target', 'targetId is required'))
              return
            }
            const attach = defaultAttachCache.get()
            const urlHint = typeof (body as { url?: unknown }).url === 'string' ? (body as { url: string }).url : ''
            const titleHint = typeof (body as { title?: unknown }).title === 'string' ? (body as { title: string }).title : ''
            // CDP routes read the Accessibility tree over a websocket. ego-cli and
            // Tabbit have no websocket in the host, so they answer through the
            // injected fallback (in-page DOM scan) — same report shape, same
            // numbering/anchors. Neither available = the honest 409.
            let report: TabAnchorReport | null = null
            try {
              if (attach.status === 'ready' && attach.wsUrl !== '') {
                report = await captureTabReport({ wsUrl: attach.wsUrl, targetId: repTargetId, engine: attach.engine, urlHint, titleHint })
              } else if (picks?.fallbackTabReport) {
                report = await picks.fallbackTabReport({ targetId: repTargetId, urlHint, titleHint })
              }
            } catch (error) {
              const code = (error as { code?: string })?.code || 'capture-failed'
              writeJson(res, code === 'invalid-target' ? 409 : 502, envelopeError(code, error instanceof Error ? error.message : String(error)))
              return
            }
            if (report === null) {
              writeJson(res, 409, envelopeError('attach-not-ready', 'no live CDP attach and no CLI fallback; activate a target and let the probe finish first'))
              return
            }
            // A client-supplied file name is honored ONLY when it passes the
            // strict check (re-quote the same tab = overwrite); otherwise a
            // fresh `tab-…` name. Prefix never collides with `picks-…`.
            const repFile = typeof (body as { file?: unknown }).file === 'string' && /^[A-Za-z0-9._-]+\.json$/.test((body as { file: string }).file)
              ? (body as { file: string }).file
              : `${TAB_REPORT_FILE_PREFIX}${(report.targetId || repTargetId).slice(0, 8)}-${Date.now()}.json`
            await mkdir(repDir, { recursive: true })
            const repTargetPath = resolve(repDir, repFile)
            if (!repTargetPath.startsWith(resolve(repDir))) {
              writeJson(res, 400, envelopeError('invalid-path', 'path escapes the picks dir'))
              return
            }
            await writeFile(repTargetPath, JSON.stringify(report, null, 2), 'utf8')
            writeJson(res, 200, envelopeOk({ file: repFile, token: `@"picks/${repFile}"`, count: report.elements.length, truncated: report.truncated, degraded: report.degraded ?? null }))
          } else {
            writeJson(res, 404, envelopeError('not-found', `unknown ego-browser API method "${method}"`))
          }
        } catch (error) {
          const e = error as CodedErrorLike
          const message = e instanceof Error ? e.message : String(error)
          const status = e?.code === 'ffmpeg-unavailable' ? 409 : e?.code === 'ffmpeg-mirror-invalid' ? 400 : 500
          writeJson(res, status, envelopeError(e?.code || 'internal', message))
        }
      },
    })
  }, 'ego-browser: /bcdp/api routes')
}


/**
 * Extract and validate the patch from the request body.
 *
 * JSON wire boundary: null = "delete" (filtered), undefined never crosses
 * JSON. Unknown keys are dropped (the settings service is non-strict and
 * would otherwise store them). String keys (chromePath) are accepted.
 */
export function extractPatch(body: unknown): Record<string, unknown> {
  if (!isObject(body)) return {}
  const raw = Reflect.get(body as object, 'patch')
  if (!isObject(raw)) return {}
  const normalized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isWritableConfigKey(key)) continue
    if (value === null || value === undefined) continue
    if (typeof value === 'string') {
      normalized[key] = value
    } else if (typeof value === 'boolean') {
      normalized[key] = value
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      normalized[key] = value
    } else if (Array.isArray(value)) {
      // CDP target sequence (and any other array field) is persisted verbatim
      // after a JSON-safety pass so a hand-corrupted row cannot inject a
      // function/class into the settings layer.
      const safe = sanitizeJsonArray(value)
      if (safe !== null) normalized[key] = safe
    }
  }
  return normalized
}

/**
 * Keep only JSON-safe primitives (string/number/boolean), arrays, and plain
 * objects. Anything else (functions, undefined, class instances) is dropped so
 * the value is safe to hand to the settings service. Returns null for a value
 * that could not be made safe.
 */
function sanitizeJsonArray(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null
  const out: unknown[] = []
  for (const item of value) {
    if (item === null || item === undefined) {
      out.push(null)
    } else if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      out.push(item)
    } else if (Array.isArray(item)) {
      const inner = sanitizeJsonArray(item)
      if (inner === null) return null
      out.push(inner)
    } else if (isObject(item)) {
      const obj: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(item)) {
        if (v === null || v === undefined) {
          obj[k] = null
        } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          obj[k] = v
        } else if (Array.isArray(v)) {
          const inner = sanitizeJsonArray(v)
          if (inner === null) return null
          obj[k] = inner
        } else if (isObject(v)) {
          const innerObj = sanitizeJsonArray([v])
          if (innerObj === null) return null
          obj[k] = innerObj[0]
        } else {
          // drop unsafe leaf (function, etc.)
          obj[k] = null
        }
      }
      out.push(obj)
    } else {
      return null
    }
  }
  return out
}

/** Read and parse a JSON body from a node:http request. */
async function readJsonBody(req: IncomingMessage, maxBytes = 16384): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    bytes += buffer.length
    if (bytes > maxBytes) throw new Error('request body too large')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text === '') return {}
  return JSON.parse(text) as Record<string, unknown>
}

/** Write a JSON response envelope. */
function writeJson(res: ServerResponse, status: number, body: Envelope<unknown>): void {
  const json = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(json)
}

/** Build a success envelope. */
function envelopeOk<T>(value: T): EnvelopeOk<T> {
  return { ok: true, value }
}

/** Build an error envelope. */
function envelopeError(code: string, message: string): EnvelopeError {
  return { ok: false, error: { code, message } }
}

/** Narrow unknown to a non-null object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
