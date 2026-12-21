/**
 * browser-fetch — the plugin's first CROSS-PLUGIN service surface (1.15.0).
 *
 * What it offers: `fetchRenderedHtml({ url })` — navigate a BACKGROUND tab of the
 * agent browser the user already logged into, wait for load, and return the
 * rendered `documentElement.outerHTML` plus the main-document status code. The
 * consumer (dsh-union-search >= 0.13.0) owns all conversion/formatting; this
 * module is transport only.
 *
 * Why a dedicated CDP connection instead of the ego-cli heredoc facade: the
 * facade has `page.evaluate` but no background-tab primitive, and going through
 * the facade would serialize behind the tool/poller lock (a fetch would stall
 * live tool calls). `login-import.ts` already proved the main process can open
 * its own short-lived connection: endpoint authority files (browser.json /
 * launcher.json) → /json/version probe → webSocketDebuggerUrl. One connection
 * per call, tab closed + socket closed in finally — a browser restart between
 * calls is picked up naturally (no stale long-lived socket).
 *
 * Security stance (server-side, no bypass knobs):
 *  - http(s) only; loopback/private/link-local/metadata targets are refused at
 *    both URL literal and DNS-resolution level (rebinding guarded best effort,
 *    same acceptance as union-search's advance_fetch);
 *  - maxBytes clamped to 2MB, html truncated server-side;
 *  - the tab is created with `background: true` and never activated.
 */
import dns from 'node:dns'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createEndpointResolver, type EndpointIO } from './worker/endpoint-authority.ts'
import { defaultLauncherStatePath } from './cdp/launcher.ts'
import { resolveEgoStateDir } from './login-import.ts'
import { CdpClient } from './worker/cdp-client.ts'
import { HUMAN_CHECK_PROBE } from './captcha.ts'
import { detectVerificationPage, saveAntibotEvidence, verificationRecord, type VerificationRecord } from './antibot-evidence.ts'
import { ensureQuickSearchChrome, escalateQuickSearchChromeToHeaded, noteQuickSearchSuccess, normalizeQuickSearchWindowMode, type ChromeSlotKey, type QuickSearchWindowMode } from './search-chrome.ts'

// ── contract ─────────────────────────────────────────────────────────────────

export interface FetchRenderedRequest {
  url: string
  /** 'load' (default) waits for Page.loadEventFired; 'idle' adds a settle window. */
  waitUntil?: 'load' | 'idle'
  /**
   * 等地址真的变了再收工（1.20.0-rc.17）。
   *
   * 为什么必须有它：Network.responseReceived 报的 Document URL **永远不含 fragment**
   * （fragment 不发给服务器）。而 Brave 的跳转壳恰恰把载荷放在 fragment 里，且重定向发生在
   * load **之后**（页面 JS 解密完才 location.replace）——只用 docUrl 会抓到壳本身，
   * 看起来「没有跳转」。开启后改为轮询 location.href 直到它与请求地址不同。
   */
  waitForUrlChange?: boolean
  /** Server-side truncation budget; clamped to [1024, MAX_BYTES_LIMIT]. */
  maxBytes?: number
  /** Navigation+wait budget. Clamped to [1000, 60000]. */
  timeoutMs?: number
  /**
   * 1.17.0: optional extra request headers. Whitelist only — anything outside
   * {referer, user-agent, accept-language} is silently dropped; a `cookie`
   * key is rejected outright (bad-request) so the transport can never be
   * used to smuggle login-state across profiles.
   */
  headers?: Record<string, string>
  /**
   * 1.17.0: opt-in call trace. Default false = zero disk writes. When true,
   * each finished call appends one JSON line to
   * `<egoStateDir>/browser-fetch.log`, capped at 200 lines (ring, oldest
   * evicted). Lines carry: ts, port, pid, targetId, url, statusCode, bytes,
   * ms, humanCheck. URL may contain search terms — the file stays local and
   * the ring self-overwrites; keep trace off in steady state.
   */
  trace?: boolean
  /**
   * 1.18.0: 端点不可达时，按需拉起一个**独立 profile 的临时 Chrome** 来跑这次抓取
   * （`src/search-chrome.ts`），用完按 keepAlive 自毁。
   *
   * 为什么需要：ego-cli 通道（1.16+ 默认激活）不暴露 CDP、不写 browser.json，
   * 而本服务的架构前提是「有一个可 CDP 连的浏览器」——两者不是同一条路。实测
   * ego-cli 本身完全能取到 1MB 完整 SERP DOM，所以这是**连接层缺通路**，不是
   * 能力不足。此 flag 就是补上那条通路的开关。
   *
   * 代价（刻意接受）：临时 Chrome 用独立 profile，**不带用户登录态**——
   * 搜索 SERP 不需要登录，且避免把自动化指纹挂到用户账号上。
   * 默认 false：不主动起进程，只在用户显式要求快速搜索时启用。
   */
  quickSearch?: boolean
  /**
   * quickSearch 的额外参数（chromePath / chromeArgs / headless / keepAliveMs +
   * 1.20.0 的实例池出口）。
   *
   * `slotKey` / `proxy` 由上层（union-search 的 `resolveBrowserEgress`）决定：
   * 同一个出口的请求复用同一个槽，换出口就换槽——`--proxy-server` 是进程级参数，
   * 想「这次直连、下次走代理」只能换实例。
   */
  quickSearchOptions?: {
    chromePath?: string
    chromeArgs?: string
    /**
     * 窗口形态，**可选，缺省 `auto`**（1.22.0）。
     *
     * - `'auto'` / 不传 = 无头起步，撞上人机验证才升级成可见窗口（1.20.0 起的既有行为）；
     * - `'headless'` = 钉死无头，撞墙直接报 `bot-wall`，绝不弹窗（无人值守/批量场景）；
     * - `'headed'` = 一上来就有头（外网档的既有做法，现在可以直说）。
     *
     * legacy 布尔照读：`true` → `headless`、`false` → `headed`。注意 `false` 的语义
     * 一直是「一上来就有头」，不是「绝不弹窗」——要后者请用 `'headless'`。
     */
    headless?: QuickSearchWindowMode | boolean
    keepAliveMs?: number
    /** 池键（`'direct'` / `'proxy'` / `` `engine:${string}` ``）；缺省 `'direct'`。 */
    slotKey?: ChromeSlotKey
    /** 该槽的出口代理（`''` = 直连）；换值会在下次取用时杀旧建新。 */
    proxy?: string
    /**
     * 撞人机验证时是否允许升级成有头窗口重试。**默认 true**。
     * 设 false = 只返回 `bot-wall` 错误，绝不弹窗（无人值守/批量场景用）。
     *
     * 与 `headless: 'headless'` 的区别：这个只关「撞墙后的升级」，`'headless'` 连
     * 一上来就有头这条路也关掉；两者同时给出时 `'headless'` 更严。
     */
    allowHeadedTakeover?: boolean
  }
}

/** Ring capacity for the opt-in browser-fetch trace log (1.17.0). */
export const TRACE_MAX_LINES = 200

/** 1.17.0 trace helper: best-effort pid from browser.json (stale is fine). */
function readBrowserIdentity(): { pid: number | null; profileDir: string } {
  const dir = resolveEgoStateDir()
  try {
    const raw = fs.readFileSync(path.join(dir, 'browser.json'), 'utf8')
    const j = JSON.parse(raw) as { pid?: unknown; profileDir?: unknown }
    return {
      pid: typeof j.pid === 'number' ? j.pid : null,
      profileDir: typeof j.profileDir === 'string' ? j.profileDir : path.join(dir, 'profile'),
    }
  } catch {
    return { pid: null, profileDir: path.join(dir, 'profile') }
  }
}

export interface FetchRenderedOk {
  ok: true
  finalUrl: string
  /** Main-document status; null when Network events never surfaced one. */
  statusCode: number | null
  html: string
  truncated: boolean
  /**
   * 1.17.0: human-verification probe run in the page context right before the
   * DOM grab. Optional so union-search >= 0.13.0 consumers stay no-op safe.
   * kind comes from worker/human-check.ts (one source for every probe):
   * recaptcha | hcaptcha | turnstile | cloudflare | geetest | slider | text | null.
   */
  humanCheck?: { detected: boolean; kind: string | null }
  /**
   * Anti-bot evidence (1.35.0): present when the landed page carried verification signals
   * (URL/title/body hints or humanCheck.detected). Holds the signal list, the saved evidence
   * location (or why it failed) and a one-line note. Consumers decide whether to stop.
   */
  verification?: VerificationRecord
  /**
   * 1.17.0: which browser runtime actually served this fetch. THIS IS NOT
   * the user's ego app — it is the ego-LITE CLI runtime (a system Chrome
   * with --class=ego-lite-linux and its own profile dir). kind is 'ego-lite'
   * here; consumers must surface it so users stop mistaking the popup window
   * for their logged-in ego app (two separate cookie stores).
   */
  runtime?: { kind: 'ego-lite'; profileDir: string; pid: number | null; port: number | null }
}

export type BrowserFetchErrorCode =
  | 'bad-request'
  | 'blocked-target'
  | 'no-browser'
  | 'nav-failed'
  | 'timeout'
  /** 人机验证墙：接管重试之后仍然撞上（或接管被显式关掉）。文案里带 URL 与下一步指引。 */
  | 'bot-wall'
  /** resolveUrl 专用：页面加载完但地址没变（不是跳转壳，或者跳转没发生）。 */
  | 'no-redirect'

export interface FetchRenderedErr {
  ok: false
  error: { code: BrowserFetchErrorCode; message: string }
  /** Anti-bot evidence for bot-wall errors (same shape as on FetchRenderedOk). */
  verification?: VerificationRecord
}

/**
 * 「跟着跳转壳走一趟，只回答最终地址」（1.20.0-rc.17）。
 *
 * 为什么要单开一个方法，而不是让调用方自己拿 finalUrl：抓一页的契约是「给我 HTML」，
 * 而这类调用方**只要地址**——它连正文都不该落进内存，更不该被当成结果喂给模型。
 * 典型场景：Brave 的搜索结果 href 是 `/go/v1#<密文>`，真链由页面 JS 解密后 location.replace，
 * 服务端拿不到（fragment 不发给服务器），只能让浏览器走一趟。
 */
export interface ResolveUrlRequest {
  url: string
  /** 单次预算，默认 10s，夹在 1s–30s。 */
  timeoutMs?: number
  /** 与 fetchRenderedHtml 同义：没有可连端点时拉起临时 Chrome。 */
  quickSearch?: boolean
  /** 与 fetchRenderedHtml 同义：实例池出口（代理/槽/有头）。 */
  quickSearchOptions?: FetchRenderedRequest['quickSearchOptions']
}

export type ResolveUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: { code: BrowserFetchErrorCode; message: string } }

export interface BrowserFetchService {
  fetchRenderedHtml(req: FetchRenderedRequest, signal?: AbortSignal): Promise<FetchRenderedOk | FetchRenderedErr>
  /**
   * 可选方法（≥1.20.0-rc.17）。消费方必须用 `typeof svc.resolveUrl === 'function'`
   * 探测——老版本 transport 没有它，而「没有它」是常态而不是错误。
   */
  resolveUrl(req: ResolveUrlRequest, signal?: AbortSignal): Promise<ResolveUrlResult>
}

export const BROWSER_FETCH_SERVICE_NAME = 'browser-fetch'
export const MAX_BYTES_LIMIT = 2 * 1024 * 1024
const DEFAULT_MAX_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 20000
/** settle window for waitUntil:'idle' after load fired. */
const IDLE_SETTLE_MS = 800

// ── target gate ──────────────────────────────────────────────────────────────

/** Loopback/private/reserved literals + well-known internal names → true (refuse). */
export function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '')
  if (h === '') return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localdomain') || h.endsWith('.onion')) return true
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return isPrivateIpV4(h)
  if (h.includes(':')) {
    if (h === '::1' || h === '::') return true
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
    if (mapped) return isPrivateIpV4(mapped[1]!)
    const head = h.replace(/[^0-9a-f]/g, '').slice(0, 4)
    const hi = parseInt(head.padEnd(4, '0'), 16)
    if (!Number.isFinite(hi)) return true
    if ((hi & 0xfe00) === 0xfc00) return true // ULA fc00::/7
    if ((hi & 0xffc0) === 0xfe80) return true // link-local fe80::/10
    return false
  }
  return false
}

function isPrivateIpV4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a = 0, b = 0] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

/** Returns an explanation when blocked, '' when allowed. */
export async function blockedTargetReason(urlObj: URL): Promise<string> {
  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') return `unsupported protocol "${urlObj.protocol}"`
  if (isBlockedHost(urlObj.hostname)) return `${urlObj.hostname} is a loopback/private/reserved target`
  try {
    const addrs = await dns.promises.lookup(urlObj.hostname, { all: true })
    for (const a of addrs) {
      if (a.family === 4 ? isPrivateIpV4(a.address) : isBlockedHost(a.address)) {
        return `${urlObj.hostname} resolves to private/reserved address ${a.address}`
      }
    }
  } catch {
    return `cannot resolve ${urlObj.hostname}`
  }
  return ''
}

// ── minimal CDP websocket connect (same shape as login-import's) ────────────

interface WsLike {
  addEventListener(type: string, fn: (...args: unknown[]) => void, opts?: unknown): void
  send(data: string): void
  close(): void
}

export type CdpConn = { client: CdpClient; close: () => void }
export type ConnectFn = (wsUrl: string, timeoutMs: number) => Promise<CdpConn>

export const defaultConnect: ConnectFn = async (wsUrl, timeoutMs) => {
  const WsImpl = (globalThis as { WebSocket?: new (url: string) => WsLike }).WebSocket
  if (!WsImpl) throw new Error('global WebSocket is unavailable (Node >= 22 required)')
  const ws = new WsImpl(wsUrl)
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP websocket open timed out: ${wsUrl}`)), timeoutMs)
    ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`CDP websocket connect failed: ${wsUrl}`)) }, { once: true })
  })
  return { client: new CdpClient(ws as never), close: () => { try { ws.close() } catch { /* ignore */ } } }
}

// ── endpoint resolver (main-process assembly of the worker-side factory) ────

export function createMainEndpointResolver(env: NodeJS.ProcessEnv = process.env): () => Promise<string | null> {
  const io: EndpointIO = {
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
    env: env as Record<string, string | undefined>,
  }
  const stateDir = resolveEgoStateDir(env)
  const resolver = createEndpointResolver(io, {
    browserStatePath: path.join(stateDir, 'browser.json'),
    launcherStatePath: defaultLauncherStatePath(),
  })
  return async () => {
    try {
      const hit = await resolver.resolve()
      return hit?.wsUrl ?? null
    } catch {
      return null
    }
  }
}

// ── service ──────────────────────────────────────────────────────────────────

export interface BrowserFetchDeps {
  resolveEndpoint?: () => Promise<string | null>
  connect?: ConnectFn
  /** 1.18.0：quickSearch 的临时 Chrome 状态目录（测试隔离用）；默认 resolveEgoStateDir()。 */
  stateDir?: string
}

export function createBrowserFetchService(deps: BrowserFetchDeps = {}): BrowserFetchService {
  const resolveEndpoint = deps.resolveEndpoint ?? createMainEndpointResolver()
  const connect = deps.connect ?? defaultConnect

  async function fetchOnce(wsUrl: string, req: FetchRenderedRequest, budgetMs: number, byteCap: number, signal?: AbortSignal, onTarget?: (pid: number | null, targetId: string | null) => void): Promise<FetchRenderedOk | FetchRenderedErr> {
    let conn: CdpConn | null = null
    let targetId: string | null = null
    let sessionId: string | null = null
    // 1.17.0 trace: pid comes from browser.json via the resolver-provided
    // state snapshot; parse best-effort from the wsUrl host port is already
    // done by the caller, pid is carried through browser.json by resolve.
    const bjIdentity = readBrowserIdentity()
    try {
      conn = await connect(wsUrl, 5000)
      const client = conn.client
      const created = await client.call('Target.createTarget', { url: 'about:blank', background: true }, undefined, 8000) as { targetId?: string }
      targetId = typeof created?.targetId === 'string' ? created.targetId : null
      if (!targetId) return err('nav-failed', 'Target.createTarget returned no targetId')
      onTarget?.(bjIdentity.pid, targetId)
      const attached = await client.call('Target.attachToTarget', { targetId, flatten: true }, undefined, 8000) as { sessionId?: string }
      sessionId = typeof attached?.sessionId === 'string' ? attached.sessionId : null
      if (!sessionId) return err('nav-failed', 'Target.attachToTarget returned no sessionId')

      await client.call('Page.enable', {}, sessionId, 5000)
      await client.call('Network.enable', {}, sessionId, 5000)

      // 1.17.0: pre-validated headers reach the target here.
      if (req.headers && Object.keys(req.headers).length > 0) {
        await client.call('Network.setExtraHTTPHeaders', { headers: req.headers }, sessionId, 5000)
      }

      let statusCode: number | null = null
      let docUrl: string | null = null
      const offResponse = client.on('Network.responseReceived', (params, sid) => {
        if (sid !== sessionId) return
        const p = params as { type?: string; response?: { status?: number; url?: string } }
        if (p?.type === 'Document' && typeof p.response?.status === 'number') {
          statusCode = p.response.status
          if (typeof p.response.url === 'string') docUrl = p.response.url
        }
      })
      // One-shot load wait, armed BEFORE navigate so a fast load cannot be missed.
      const loadWait = new Promise<'loaded' | 'timeout' | 'aborted'>((resolve) => {
        const t = setTimeout(() => resolve('timeout'), budgetMs)
        const off = client.on('Page.loadEventFired', (_params, sid) => {
          if (sid !== sessionId) return
          clearTimeout(t); off(); resolve('loaded')
        })
        const onAb = () => { clearTimeout(t); off(); resolve('aborted') }
        if (signal?.aborted) { onAb(); return }
        signal?.addEventListener('abort', onAb, { once: true })
      })

      await client.call('Page.navigate', { url: req.url }, sessionId, Math.min(budgetMs, 15000))
      const waited = await loadWait
      offResponse()
      if (waited === 'aborted') return err('timeout', 'aborted while waiting for page load')
      if (waited === 'timeout') return err('timeout', `page load exceeded ${budgetMs}ms`)
      if (req.waitUntil === 'idle') await sleep(IDLE_SETTLE_MS)

      // 1.20.0-rc.17：跳转壳专用——load 之后再等地址变化（见 waitForUrlChange 注释）。
      let settledUrl: string | null = null
      if (req.waitForUrlChange === true) {
        const deadline = Date.now() + Math.min(budgetMs, 15_000)
        while (Date.now() < deadline) {
          const cur = await client.call('Runtime.evaluate', { expression: 'location.href', returnByValue: true }, sessionId, 5000) as { result?: { value?: unknown } }
          const href = typeof cur?.result?.value === 'string' ? cur.result.value : ''
          if (href !== '' && !href.startsWith('about:') && href !== req.url) { settledUrl = href; break }
          await sleep(150)
        }
      }

      const evaluated = await client.call('Runtime.evaluate', {
        // 1.17.0: single round-trip grabs both the DOM and the humanCheck
        // probe result — no extra latency vs 1.16.0 (one evaluate, two values).
        expression: `(() => { const html = document.documentElement ? document.documentElement.outerHTML : ""; let hc = { detected: false, kind: null }; try { hc = ${HUMAN_CHECK_PROBE} } catch {} ; return { html, hc } })()`,
        returnByValue: true,
      }, sessionId, 10000) as { result?: { value?: { html?: unknown; hc?: { detected?: unknown; kind?: unknown } } } }
      const payload = evaluated?.result?.value
      // Legacy shape (pre-1.17.0 side or downgraded runtime): bare string.
      const html = typeof payload?.html === 'string'
        ? payload.html
        : typeof payload === 'string' ? payload : ''
      const humanCheck = {
        detected: payload?.hc?.detected === true,
        kind: typeof payload?.hc?.kind === 'string' ? payload.hc.kind : null,
      }
      if (!html) return err('nav-failed', 'rendered page produced empty DOM')
      const truncated = Buffer.byteLength(html, 'utf8') > byteCap
      const pageHtml = truncated ? clipUtf8(html, byteCap) : html
      const pageUrl = settledUrl ?? docUrl ?? req.url
      // Anti-bot evidence at the transport layer: any caller's page (not only search) can
      // land on a captcha/slider/consent wall. Record the raw page once per fetch.
      const detection = detectVerificationPage(pageUrl, html)
      const hcSignals = humanCheck.detected ? [`humanCheck:${humanCheck.kind ?? 'generic'}`] : []
      const signals = [...new Set([...detection.signals, ...hcSignals])]
      let verification: VerificationRecord | undefined
      if (signals.length > 0) {
        const evidence = saveAntibotEvidence({
          url: req.url,
          finalUrl: pageUrl,
          statusCode,
          html: pageHtml,
          humanCheck,
          htmlTruncated: truncated,
          signals,
          rootDir: path.join(deps.stateDir !== undefined ? deps.stateDir : resolveEgoStateDir(), 'anti-bot-evidence'),
        })
        verification = verificationRecord(signals, evidence)
      }
      return {
        ok: true,
        finalUrl: pageUrl,
        statusCode,
        html: pageHtml,
        truncated,
        humanCheck,
        ...(verification ? { verification } : {}),
      }
    } catch (error) {
      return err('nav-failed', error instanceof Error ? error.message : String(error))
    } finally {
      if (conn) {
        if (targetId) { try { await conn.client.call('Target.closeTarget', { targetId }, undefined, 3000) } catch { /* tab may be gone */ } }
        try { conn.close() } catch { /* ignore */ }
      }
    }
  }

  const service: BrowserFetchService = {
    async fetchRenderedHtml(req, signal) {
      const t0 = Date.now()
      let urlObj: URL
      try {
        urlObj = new URL(String(req?.url ?? ''))
      } catch {
        return err('bad-request', `invalid url: ${String(req?.url).slice(0, 120)}`)
      }
      const blocked = await blockedTargetReason(urlObj)
      if (blocked !== '') return err('blocked-target', blocked)
      const byteCap = Math.min(Math.max(Number(req.maxBytes) || DEFAULT_MAX_BYTES, 1024), MAX_BYTES_LIMIT)
      const budgetMs = Math.min(Math.max(Number(req.timeoutMs) || DEFAULT_TIMEOUT_MS, 1000), 60000)

      // 1.17.0: whitelist extra headers. cookie is refused HERE — before any
      // endpoint resolve / target creation — so nothing can leak into the
      // shared login context even on a half-open connection.
      const headerWhitelist = ['referer', 'user-agent', 'accept-language']
      for (const key of Object.keys(req.headers ?? {})) {
        if (key.toLowerCase() === 'cookie') return err('bad-request', 'headers.cookie is refused: the transport never writes login-state')
        if (!headerWhitelist.includes(key.toLowerCase())) delete (req.headers as Record<string, string>)[key]
      }

      // Resolve + connect fresh every call; one endpoint-refresh retry when the
      // first attempt failed at connection level (browser restart, R6).
      let last: FetchRenderedOk | FetchRenderedErr = err('no-browser', 'no endpoint attempt made')
      let lastPort: number | null = null
      let lastPid: number | null = null
      let lastTargetId: string | null = null
      /** 1.18.0：本次调用若由 quickSearch 起浏览器，记下它以便 runtime 如实上报。 */
      let quickEndpoint: { pid: number; port: number; profileDir: string } | null = null
      /** 本次调用是否已经为过人机验证做过一次有头接管（决定 bot-wall 的文案）。 */
      let tookOver = false
      for (let attempt = 0; attempt < 2; attempt++) {
        let wsUrl = await resolveEndpoint()
        if (wsUrl === null && req.quickSearch) {
          // 1.18.0：ego-cli 通道下没有可连的 CDP 端点。按 flag 拉起独立临时 Chrome。
          try {
            const ep = await ensureQuickSearchChrome({
              ...(req.quickSearchOptions ?? {}),
              ...(deps.stateDir !== undefined ? { stateDir: deps.stateDir } : {}),
            })
            wsUrl = ep.wsUrl
            lastPid = ep.pid
            lastPort = ep.port
            quickEndpoint = { pid: ep.pid, port: ep.port, profileDir: ep.profileDir }
          } catch (error) {
            return finish(err('no-browser', `quick-search chrome could not start: ${error instanceof Error ? error.message : String(error)}`))
          }
        }
        if (wsUrl === null) return err('no-browser', 'no live browser endpoint (state files unprobed) — start the agent browser first, or pass quickSearch:true to let the transport launch a temporary Chrome')
        const portMatch = wsUrl.match(/127\.0\.0\.1:(\d+)/)
        lastPort = portMatch ? Number(portMatch[1]) : null
        try {
          last = await fetchOnce(wsUrl, req, budgetMs, byteCap, signal, (pid, targetId) => { lastPid = pid; lastTargetId = targetId })
        } catch (error) {
          last = err('nav-failed', error instanceof Error ? error.message : String(error))
        }
        if (last.ok === true) {
          // 1.20.0（rc.10）：默认无头起步；撞上人机验证就**换有头窗口重来一次**。
          // 无头是根本过不去验证码的——不是重试能解决的事，必须换个可见窗口让人点。
          //
          // 1.22.0：升级与否由形态决定（三态）——
          //   `'headless'` = 钉死无头，**连升级都不允许**（无人值守场景要的就是这个）；
          //   `'auto'`     = 允许升级（既有行为，默认）；
          //   `'headed'`   = 本来就有头，没有可升级的。
          // `allowHeadedTakeover:false` 仍然是否决升级的另一个口径（老调用方在用）。
          const wallKind = last.humanCheck?.detected === true ? (last.humanCheck.kind ?? 'captcha') : null
          if (wallKind !== null && req.quickSearch === true) {
            const qsOpts = req.quickSearchOptions ?? {}
            const windowMode = normalizeQuickSearchWindowMode(qsOpts.headless)
            const pinnedHeadless = windowMode === 'headless'
            const allowTakeover = qsOpts.allowHeadedTakeover !== false && !pinnedHeadless
            if (attempt === 0 && allowTakeover && quickEndpoint !== null) {
              const escalated = await escalateQuickSearchChromeToHeaded(deps.stateDir, qsOpts.slotKey, {
                ...(qsOpts.keepAliveMs !== undefined ? { keepAliveMs: qsOpts.keepAliveMs } : {}),
                ...(qsOpts.chromePath !== undefined ? { chromePath: qsOpts.chromePath } : {}),
              })
              if (escalated.ok) {
                tookOver = true
                lastPid = escalated.pid ?? lastPid
                lastPort = escalated.port ?? lastPort
                quickEndpoint = {
                  pid: escalated.pid ?? -1,
                  port: escalated.port ?? -1,
                  profileDir: escalated.profileDir ?? '',
                }
                // 下一轮重连：quickSearch 分支会复用刚升级好的有头实例
                continue
              }
            }
            const wall = err('bot-wall', botWallMessage(req.url, wallKind, allowTakeover, tookOver, windowMode) + (last.verification?.note ?? ''))
            if (last.verification) wall.verification = last.verification
            return finish(wall)
          }
          return finish(last)
        }
        const code = last.error.code
        // nav-failed covers connect-level deaths; retry once with a fresh endpoint.
        if (code !== 'nav-failed' || attempt === 1 || signal?.aborted) return finish(last)
      }
      return finish(last)

      /** 1.17.0: single exit records the trace line when req.trace is on. */
      async function finish(result: FetchRenderedOk | FetchRenderedErr): Promise<FetchRenderedOk | FetchRenderedErr> {
        if (result.ok) {
          // 1.17.0: runtime identity on every success — consumers surface it
          // so users know this was the ego-LITE Chrome, not their ego app.
          // 1.18.0: quickSearch 起的是**独立临时 Chrome**（自己的 profile），
          // 与 ego-LITE 也是两回事——必须如实区分，否则又会误导用户。
          if (quickEndpoint) {
            result.runtime = {
              kind: 'ego-lite',
              profileDir: quickEndpoint.profileDir,
              pid: quickEndpoint.pid,
              port: quickEndpoint.port,
            }
          } else {
            const id = readBrowserIdentity()
            result.runtime = { kind: 'ego-lite', profileDir: id.profileDir, pid: id.pid ?? lastPid, port: lastPort }
          }
          // 1.20.0（rc.11）：接管态下连续 N 次成功 → 自动切回无头。有头窗口只是「人过验证码」
          // 的临时手段，过了就该收摊（省资源，也别把自动化指纹一直挂在用户桌面上）。
          // 回落属维护性动作：失败只留日志级别的影响，绝不能把这次成功的抓取变成失败。
          if (req.quickSearch === true) {
            const qsOpts = req.quickSearchOptions ?? {}
            try {
              await noteQuickSearchSuccess(deps.stateDir, qsOpts.slotKey, {
                ...(qsOpts.keepAliveMs !== undefined ? { keepAliveMs: qsOpts.keepAliveMs } : {}),
                ...(qsOpts.chromePath !== undefined ? { chromePath: qsOpts.chromePath } : {}),
              })
            } catch { /* 见上：维护性动作，不参与本次结果 */ }
          }
        }
        if (req.trace) {
          const okLine = result.ok
            ? { statusCode: result.statusCode, bytes: Buffer.byteLength(result.html, 'utf8'), humanCheck: result.humanCheck ?? null }
            : { statusCode: null, bytes: 0, humanCheck: null, errorCode: result.error.code }
          await appendTrace({
            ts: new Date(t0).toISOString(),
            port: lastPort,
            pid: lastPid,
            targetId: lastTargetId,
            url: String(urlObj.href).slice(0, 500),
            ms: Date.now() - t0,
            ...okLine,
          })
        }
        return result
      }
    },

    /**
     * 跟着跳转壳走一趟，返回最终地址（1.20.0-rc.17）。
     *
     * 实现刻意**复用 fetchRenderedHtml**，而不是另写一条 CDP 路径：端点解析、实例池出口、
     * 人机验证接管、trace ——这些行为全都长在 fetchRenderedHtml 里，复制一份就等于把
     * 两个版本慢慢拉开。代价是会把落地页的 HTML 也取回来；这里用 4 KB 上限压掉，
     * 反正调用方只要地址。
     *
     * 三种「解析不出来」都要**明确失败**，不能返回请求地址糊弄调用方：
     *   · finalUrl 与请求相同 → `no-redirect`（它不是壳，或者 JS 跳转没发生）；
     *   · 落在 chrome-error / 空地址 → `no-redirect`；
     *   · 落地页撞人机验证 → `bot-wall`（此时 finalUrl 也没法确认是结果页）。
     */
    async resolveUrl(req, signal) {
      const url = String(req?.url ?? '').trim()
      if (url === '') return err('bad-request', 'url is required')
      const timeoutMs = Math.min(Math.max(Number(req?.timeoutMs) || 10_000, 1000), 30_000)
      const res = await service.fetchRenderedHtml({
        url,
        // 只需要地址：等 load 是因为 location 在 load 之前一定已经变过，稳。
        waitUntil: 'load',
        waitForUrlChange: true,
        maxBytes: 4096,
        timeoutMs,
        quickSearch: req.quickSearch === true,
        ...(req.quickSearchOptions ? { quickSearchOptions: req.quickSearchOptions } : {}),
      }, signal)
      if (res.ok !== true) return err(res.error.code, res.error.message)
      const final = String(res.finalUrl ?? '').trim()
      if (final === '' || final === url || final.startsWith('chrome-error:')) {
        return err('no-redirect', `${url} did not resolve to a new address (final: ${final || '(empty)'})`)
      }
      if (res.humanCheck?.detected === true) {
        const wall = err('bot-wall', botWallMessage(final, res.humanCheck.kind ?? 'captcha', req.quickSearchOptions?.allowHeadedTakeover !== false, false) + (res.verification?.note ?? ''))
        if (res.verification) wall.verification = res.verification
        return wall
      }
      return { ok: true, url: final }
    },
  }
  return service
}

/** 1.17.0: opt-in ring trace; never called when req.trace is falsy. */
async function appendTrace(line: Record<string, unknown>): Promise<void> {
    try {
      const logPath = path.join(resolveEgoStateDir(), 'browser-fetch.log')
      let lines: string[] = []
      try {
        const raw = await fsp.readFile(logPath, 'utf8')
        lines = raw.split('\n').filter((l) => l.trim() !== '')
      } catch { /* first write */ }
      lines.push(JSON.stringify(line))
      if (lines.length > TRACE_MAX_LINES) lines = lines.slice(lines.length - TRACE_MAX_LINES)
      await fsp.writeFile(logPath, lines.join('\n') + '\n', 'utf8')
    } catch { /* tracing must never break the fetch */ }
  }

/**
 * 人机验证墙的失败文案。
 *
 * 必须带三样：命中的 URL（用户要知道是哪个引擎/页面卡住）、验证类型（决定是拖滑块还是点复选框）、
 * 以及**下一步该做什么**。这条文案会原样进 union-search 的引擎失败原因，是用户唯一能看到的东西。
 */
function botWallMessage(url: string, kind: string, takeoverAllowed: boolean, tookOver: boolean, windowMode: QuickSearchWindowMode = 'auto'): string {
  const where = String(url).slice(0, 120)
  if (windowMode === 'headless') {
    // 1.22.0：形态是**钉死无头**，不是「开关没开」。文案要说清这是刻意配置，
    // 否则用户会去翻 allowHeadedTakeover 找一个根本没被读的开关。
    return `人机验证（${kind}）拦住了 ${where}：本次窗口形态是 headless（钉死无头），不会弹出可见窗口。`
      + '想让人工过验证码就把 quickSearchOptions.headless 改成 "auto"（撞墙才升级）或 "headed"（一上来就有头），然后重试。'
  }
  if (!takeoverAllowed) {
    return `人机验证（${kind}）拦住了 ${where}：allowHeadedTakeover=false，未切换到可见窗口。`
      + '想让人工过验证码就把该开关打开（默认开），或在本机浏览器里访问该页面后再重试。'
  }
  if (tookOver) {
    return `人机验证（${kind}）拦住了 ${where}：已换成有头窗口重试仍未通过。`
      + '请在弹出的浏览器窗口里完成验证（点复选框/拖滑块），然后重新发起这次搜索。'
  }
  return `人机验证（${kind}）拦住了 ${where}：无法切换到有头窗口（没有可升级的 quick-search 实例）。`
    + '检查 quickSearch 是否启用、代理是否可用，或在本机浏览器里人工过验证后重试。'
}

function err(code: BrowserFetchErrorCode, message: string): FetchRenderedErr {
  return { ok: false, error: { code, message: message.slice(0, 300) } }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** UTF-8 safe clip at byteCap without splitting a multi-byte character. */
export function clipUtf8(text: string, byteCap: number): string {
  const buf = Buffer.from(text, 'utf8')
  if (buf.length <= byteCap) return text
  let end = byteCap
  // walk back over continuation bytes (0b10xxxxxx)
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--
  return buf.subarray(0, end).toString('utf8')
}
