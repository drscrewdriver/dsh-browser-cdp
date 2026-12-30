/**
 * download-source — the "fetch it yourself" lane of bcdp_download (issue #35).
 *
 * Why this exists: an inline resource (Content-Type: application/pdf +
 * Content-Disposition: inline) never fires a Page download event, so the event
 * lane (page.waitForEvent('download')) waits the timeout out and the caller
 * learns nothing — which is exactly how a caller ends up guessing URLs and
 * re-navigating. Here the plugin asks the browser for the BYTES over CDP
 * instead: the same cookie jar (includeCredentials), no navigation, no click, a
 * background tab that is closed in finally.
 *
 * The second half of #35 is the swallowed failure: saveAs(...).catch(()=>null)
 * turned an ENOENT (missing parent directory) into ok:true, path:null. The
 * event script built here throws a coded message instead, and path() returning
 * empty is a failure too, so the tool can never report a silent success.
 *
 * Kept out of src/index.ts so both halves are testable without a browser: every
 * function below is either pure or takes its connect as a parameter. The CDP
 * connection helper is a local copy of browser-fetch.ts defaultConnect on
 * purpose — importing browser-fetch would drag the quick-search/Chrome-launcher
 * stack into every test that only wants the save rules.
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { CdpClient } from './worker/cdp-client.ts'

/** Generated heredocs are line-oriented; one constant keeps the builders readable. */
const NL = '\n'

/** Hard ceiling for one fetched body. A bigger answer is a bug, not a download. */
export const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024

/** Every failure code this lane can answer. */
export const DOWNLOAD_FETCH_CODES = [
  'bad-args',
  'no-match',
  'multiple-match',
  'bad-href',
  'probe-failed',
  'non-http-url',
  'http-status',
  'html-response',
  'empty-body',
  'not-pdf',
  'save-exists',
  'save-failed',
  'engine-unsupported',
  'fetch-unsupported',
  'fetch-failed',
  'too-large',
  'timeout',
] as const

export type DownloadFetchCode = (typeof DOWNLOAD_FETCH_CODES)[number]

export interface DownloadFetchError {
  ok: false
  code: DownloadFetchCode
  message: string
  retry: 'never' | 'retry' | 'reobserve'
}

const TERMINAL_CODES: ReadonlySet<DownloadFetchCode> = new Set([
  'bad-args',
  'no-match',
  'multiple-match',
  'bad-href',
  'non-http-url',
  'html-response',
  'not-pdf',
  'save-exists',
  'engine-unsupported',
  'fetch-unsupported',
])

/** The next-step advice that rides with the code (mirrors errors.ts vocabulary). */
export function retryForDownloadCode(code: DownloadFetchCode): 'never' | 'retry' | 'reobserve' {
  if (TERMINAL_CODES.has(code)) return 'never'
  if (code === 'timeout') return 'reobserve'
  return 'retry'
}

export function downloadError(code: DownloadFetchCode, message: string): DownloadFetchError {
  return { ok: false, code, message, retry: retryForDownloadCode(code) }
}

/** Event-lane savePath preflight: never silently overwrite an existing target. */
export function preflightEventDownloadSavePath(savePath: string, exists: (p: string) => boolean): DownloadFetchError | null {
  if (savePath === '' || !exists(savePath)) return null
  return downloadError('save-exists', 'download target already exists and will not be overwritten: ' + savePath + ' — choose another savePath')
}

// ── A lane: the download-event script (issue #35, half 2) ────────────────────

export interface EventDownloadScriptInput {
  /** useSpace(...) + ensureRealTab() preamble, composed by the caller. */
  pre: string
  sentinel: string
  triggerSelector: string
  triggerScript: string
  savePath: string
  timeoutMs: number
}

/**
 * The event lane heredoc. The save step is NOT allowed to swallow: a failed
 * saveAs throws a message that names the path and says the file arrived but was
 * not written, and an empty path() is a failure instead of a null result.
 */
export function buildEventDownloadScript(input: EventDownloadScriptInput): string {
  const j = (value: string): string => JSON.stringify(value)
  const trigger =
    input.triggerSelector !== ''
      ? 'await page.locator(' + j(input.triggerSelector) + ').click()' + NL
      : input.triggerScript !== ''
        ? 'await page.evaluate(() => { ' + input.triggerScript + ' })' + NL
        : '/* no trigger given - the download may be started by an earlier navigation */' + NL
  const save =
    input.savePath !== ''
      ? 'let __final = null' + NL +
        'try { __final = await __dl.saveAs(' + j(input.savePath) + ') }' + NL +
        'catch (__e) { throw new Error("download save-failed: could not write " + ' + j(input.savePath) +
        ' + " — " + (__e && __e.message ? __e.message : String(__e)) + " (the file was downloaded but not saved; check the parent directory and permissions, then retry with savePath)") }' + NL
      : 'let __final = null' + NL +
        'try { __final = await __dl.path() }' + NL +
        'catch (__e) { throw new Error("download path-failed: " + (__e && __e.message ? __e.message : String(__e))) }' + NL +
        'if (!__final) throw new Error("download path-failed: the runtime reported no local path and no error — treat the file as unavailable and re-trigger the download")' + NL
  return (
    input.pre +
    'const __dlPromise = page.waitForEvent("download", { timeout: ' + input.timeoutMs + ' })' + NL +
    trigger +
    'const __dl = await __dlPromise' + NL +
    'const __name = typeof __dl.suggestedFilename === "function" ? __dl.suggestedFilename() : null' + NL +
    'const __url = typeof __dl.url === "function" ? __dl.url() : null' + NL +
    save +
    "console.log('" + input.sentinel + "' + JSON.stringify({ ok: true, path: __final, suggestedFilename: __name, url: __url }))" + NL
  )
}

// ── B lane: argument surface ─────────────────────────────────────────────────

export type FetchSourceParse =
  | { ok: true; enabled: false }
  | { ok: true; enabled: true; mode: 'url'; url: string; savePath: string }
  | { ok: true; enabled: true; mode: 'link'; linkSelector: string; savePath: string }
  | DownloadFetchError

export interface FetchSourceArgs {
  url?: unknown
  linkSelector?: unknown
  triggerSelector?: unknown
  triggerScript?: unknown
  savePath?: unknown
}

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * Decide which lane this call takes. The two fetch params are mutually
 * exclusive with each other AND with the click-trigger params: one contract
 * clicks and waits, the other reads bytes — merging them would let a caller ask
 * for two different things in one call.
 */
export function parseFetchSource(args: FetchSourceArgs): FetchSourceParse {
  const url = asText(args.url)
  const linkSelector = asText(args.linkSelector)
  const savePath = asText(args.savePath)
  if (url === '' && linkSelector === '') return { ok: true, enabled: false }
  if (url !== '' && linkSelector !== '') {
    return downloadError(
      'bad-args',
      'give either url (a fetch target) or linkSelector (read an anchor href from the page), not both — they are two different lanes',
    )
  }
  const lane = url !== '' ? 'url' : 'linkSelector'
  if (asText(args.triggerSelector) !== '' || asText(args.triggerScript) !== '') {
    return downloadError(
      'bad-args',
      lane + ' reads the resource directly; it cannot be combined with triggerSelector/triggerScript (that is the click-and-wait lane). Drop the trigger params.',
    )
  }
  if (savePath === '') {
    return downloadError(
      'bad-args',
      lane + ' mode has no download temp file to fall back on, so savePath is required (absolute path to write).',
    )
  }
  if (url !== '') {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return downloadError(
        'bad-args',
        'url must be an absolute http(s) URL; for a relative link on the page use linkSelector, which resolves it against the page location (got: ' + url + ')',
      )
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return downloadError(
        'non-http-url',
        'url must be http(s) — ' + parsed.protocol + ' cannot be fetched from the browser network stack',
      )
    }
    return { ok: true, enabled: true, mode: 'url', url: parsed.href, savePath }
  }
  return { ok: true, enabled: true, mode: 'link', linkSelector, savePath }
}

// ── B lane: href probe (read the anchor CURRENT href, never guess) ───────────

export interface HrefProbeInput {
  pre: string
  selector: string
  sentinel: string
}

export function buildHrefProbeScript(input: HrefProbeInput): string {
  return (
    input.pre +
    'const __probe = await page.evaluate((sel) => {' + NL +
    '  const list = Array.from(document.querySelectorAll(sel))' + NL +
    '  const first = list.length === 1 ? list[0] : null' + NL +
    '  const attr = first ? first.getAttribute("href") : null' + NL +
    '  let href = null' + NL +
    '  if (attr) { try { href = new URL(attr, location.href).href } catch (e) { href = null } }' + NL +
    '  return { n: list.length, attr: attr, href: href }' + NL +
    '}, ' + JSON.stringify(input.selector) + ')' + NL +
    "console.log('" + input.sentinel + "' + JSON.stringify({ ok: true, n: __probe.n, attr: __probe.attr, href: __probe.href }))" + NL
  )
}

export type HrefProbeResult = { ok: true; href: string } | DownloadFetchError

/** Turn the probe payload into one absolute href or a coded refusal. */
export function parseHrefProbe(value: unknown): HrefProbeResult {
  if (value === null || typeof value !== 'object') {
    return downloadError(
      'probe-failed',
      'the page did not answer the href probe (no result line). Re-run bcdp_page_info to confirm a page is open, then retry.',
    )
  }
  const payload = value as Record<string, unknown>
  const n = typeof payload.n === 'number' ? payload.n : Number(payload.n)
  if (!Number.isFinite(n)) {
    return downloadError(
      'probe-failed',
      'the href probe result carried no match count — the page script was replaced or blocked. Reload the page and retry.',
    )
  }
  if (n === 0) {
    return downloadError(
      'no-match',
      'linkSelector matched nothing on the current page. Read the real href from the page: bcdp_snapshot to find the current element, or pass the absolute url instead.',
    )
  }
  if (n > 1) {
    return downloadError(
      'multiple-match',
      'linkSelector matched ' + n + ' elements; bcdp_download needs exactly one. Read the real href from the page (bcdp_snapshot) and narrow the selector, or pass the absolute url instead.',
    )
  }
  const href = typeof payload.href === 'string' ? payload.href.trim() : ''
  const attr = typeof payload.attr === 'string' ? payload.attr.trim().toLowerCase() : ''
  if (href === '' || attr.startsWith('javascript:') || attr.startsWith('#')) {
    return downloadError(
      'bad-href',
      'the matched element has no fetchable href (' + (attr === '' ? 'no href attribute' : attr) +
        '). Read the real href from the page: it may be a JS-only button — use bcdp_script to fetch from the page, or pass an absolute url.',
    )
  }
  if (!/^https?:/i.test(href)) {
    return downloadError(
      'non-http-url',
      'the matched href resolves to ' + href + ', which is not http(s) and cannot be fetched from the browser network stack',
    )
  }
  return { ok: true, href }
}

// ── B lane: endpoint resolution ──────────────────────────────────────────────

export interface DownloadLinkLike {
  kind?: string
  endpoint?: string
}

const ENDPOINT_TIMEOUT_MS = 2000

async function probeWebSocketDebuggerUrl(base: string): Promise<string | null> {
  try {
    const response = await fetch(base.replace(/\/+$/, '') + '/json/version', { signal: AbortSignal.timeout(ENDPOINT_TIMEOUT_MS) })
    if (!response.ok) return null
    const payload = (await response.json()) as { webSocketDebuggerUrl?: unknown }
    return typeof payload.webSocketDebuggerUrl === 'string' ? payload.webSocketDebuggerUrl : null
  } catch {
    return null
  }
}

/**
 * Which CDP websocket this call may use. Only an ACTIVE cdp link has one: the
 * ego-cli / tabbit / lightpanda / obscura channels speak their own protocol and
 * expose no browser endpoint, so they answer engine-unsupported instead of
 * pretending.
 */
export async function resolveDownloadEndpoint(
  link: DownloadLinkLike | null,
  probe: (base: string) => Promise<string | null> = probeWebSocketDebuggerUrl,
): Promise<{ ok: true; wsUrl: string } | DownloadFetchError> {
  const kind = typeof link?.kind === 'string' ? link.kind : ''
  if (!link || kind !== 'cdp') {
    return downloadError(
      'engine-unsupported',
      'the active channel is ' + (kind === '' ? 'not a CDP endpoint' : kind) +
        '; there is no CDP endpoint to fetch the bytes from. Switch the active link to a cdp target, or read the resource in-page with bcdp_script (page.fetch).',
    )
  }
  const raw = typeof link.endpoint === 'string' ? link.endpoint.trim() : ''
  if (raw === '') {
    return downloadError(
      'engine-unsupported',
      'the active cdp link has an empty endpoint; open the browser or re-point the link, then retry.',
    )
  }
  if (/^wss?:/i.test(raw)) return { ok: true, wsUrl: raw }
  if (!/^https?:/i.test(raw)) {
    return downloadError(
      'engine-unsupported',
      'the cdp endpoint ' + raw + ' is neither http(s) nor ws(s); cannot derive a debugger websocket from it.',
    )
  }
  const wsUrl = await probe(raw)
  if (wsUrl === null) {
    return downloadError(
      'fetch-failed',
      'the cdp endpoint ' + raw + ' did not answer /json/version, so there is no live browser to fetch from. Start the browser (bcdp_status) and retry.',
    )
  }
  return { ok: true, wsUrl }
}
// ── B lane: bytes over CDP ──────────────────────────────────────────────────

interface WsLike {
  addEventListener(type: string, fn: (...args: unknown[]) => void, opts?: unknown): void
  send(data: string): void
  close(): void
}

export type DownloadConnectFn = (wsUrl: string, timeoutMs: number) => Promise<{ client: CdpClient; close: () => void }>

/** Same shape as browser-fetch defaultConnect (kept local: see the file header). */
export const defaultDownloadConnect: DownloadConnectFn = async (wsUrl, timeoutMs) => {
  const WsImpl = (globalThis as { WebSocket?: new (url: string) => WsLike }).WebSocket
  if (!WsImpl) throw new Error('global WebSocket is unavailable (Node >= 22 required)')
  const ws = new WsImpl(wsUrl)
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP websocket open timed out: ' + wsUrl)), timeoutMs)
    ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP websocket connect failed: ' + wsUrl)) }, { once: true })
  })
  return { client: new CdpClient(ws as never), close: () => { try { ws.close() } catch { /* ignore */ } } }
}

export interface FetchBytesOk {
  ok: true
  status: number
  contentType: string
  bytes: Buffer
  finalUrl: string
  /** Which CDP route answered: the direct resource load, or the navigate fallback. */
  via: 'load-resource' | 'navigate'
}

export interface FetchBytesInput {
  wsUrl: string
  url: string
  timeoutMs?: number
  connect?: DownloadConnectFn
}

/** %PDF- magic, else an HTML sniff, else opaque binary. */
export function sniffContentType(bytes: Buffer): string {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  const head = bytes.subarray(0, 1024).toString('latin1').replace(/^\uFEFF/, '').trimStart().toLowerCase()
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || (head.startsWith('<') && /<(head|body|title|meta)\b/.test(head))) {
    return 'text/html'
  }
  return 'application/octet-stream'
}

const isCommandMissing = (error: unknown): boolean =>
  /wasn't found|was not found|method not found|not supported/i.test(String((error as { message?: string } | null)?.message ?? error))

/**
 * Fetch url as bytes through the browser's own network stack.
 *
 * The primary route is Network.loadNetworkResource: it reads the resource with
 * the profile cookie jar (includeCredentials: true), does NOT navigate, and
 * hands back a stream we drain in chunks so a large body never materializes as
 * one string. Only when that command does not exist does it fall back to
 * navigate + Page.getResourceContent; a real failure is reported as-is, never
 * silently downgraded.
 */
export async function fetchUrlBytes(input: FetchBytesInput): Promise<FetchBytesOk | DownloadFetchError> {
  const timeoutMs = Math.max(1000, Math.min(input.timeoutMs ?? 30000, 120000))
  const connect = input.connect ?? defaultDownloadConnect
  let conn: { client: CdpClient; close: () => void } | null = null
  let targetId = ''
  try {
    try {
      conn = await connect(input.wsUrl, 5000)
    } catch (error) {
      return downloadError(
        'fetch-failed',
        'could not open the CDP connection (' + String((error as Error)?.message ?? error) + '). Start the browser (bcdp_status) and retry.',
      )
    }
    const client = conn.client
    const created = (await client.call('Target.createTarget', { url: 'about:blank', background: true }, undefined, Math.min(timeoutMs, 15000))) as { targetId?: unknown }
    targetId = typeof created?.targetId === 'string' ? created.targetId : ''
    if (targetId === '') {
      return downloadError(
        'fetch-failed',
        'the browser refused to open a background tab (Target.createTarget returned no targetId). Use bcdp_tab op=list to see whether the tab limit is reached.',
      )
    }
    const attached = (await client.call('Target.attachToTarget', { targetId, flatten: true }, undefined, Math.min(timeoutMs, 15000))) as { sessionId?: unknown }
    const sessionId = typeof attached?.sessionId === 'string' ? attached.sessionId : ''
    if (sessionId === '') {
      return downloadError('fetch-failed', 'the browser opened a tab but refused to attach a CDP session to it.')
    }
    let primary: FetchBytesOk | DownloadFetchError | null = null
    try {
      primary = await loadResource(client, sessionId, input.url, timeoutMs)
      if (primary.ok) return primary
    } catch (error) {
      if (!isCommandMissing(error)) {
        return downloadError('fetch-failed', 'Network.loadNetworkResource failed: ' + String((error as Error)?.message ?? error))
      }
    }
    // Only a MISSING command (or a build that hands back no stream) earns the
    // navigate fallback. A real answer — 5xx, net error, login wall — is
    // reported as-is; silently re-attempting it behind the caller's back would
    // hide the reason the fetch failed.
    if (primary !== null && primary.ok === false && primary.code !== 'fetch-unsupported') return primary
    return await navigateResource(client, sessionId, input.url, timeoutMs)
  } catch (error) {
    const message = String((error as Error)?.message ?? error)
    return downloadError(/timed out|timeout/i.test(message) ? 'timeout' : 'fetch-failed', 'fetch failed: ' + message)
  } finally {
    if (conn !== null) {
      if (targetId !== '') await conn.client.call('Target.closeTarget', { targetId }, undefined, 5000).catch(() => null)
      conn.close()
    }
  }
}

async function readStream(client: CdpClient, sessionId: string, handle: string, timeoutMs: number): Promise<Buffer | DownloadFetchError> {
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const chunk = (await client.call('IO.read', { handle }, sessionId, timeoutMs)) as { data?: unknown; base64Encoded?: unknown; eof?: unknown }
    const data = typeof chunk?.data === 'string' ? chunk.data : ''
    const buffer = chunk?.base64Encoded === false ? Buffer.from(data, 'utf8') : Buffer.from(data, 'base64')
    total += buffer.length
    if (total > MAX_DOWNLOAD_BYTES) {
      await client.call('IO.close', { handle }, sessionId, 5000).catch(() => null)
      return downloadError(
        'too-large',
        'the resource is larger than ' + Math.round(MAX_DOWNLOAD_BYTES / 1024 / 1024) +
          'MB; bcdp_download will not buffer it in memory. Fetch it with curl or your own tool instead.',
      )
    }
    chunks.push(buffer)
    if (chunk?.eof === true) break
  }
  await client.call('IO.close', { handle }, sessionId, 5000).catch(() => null)
  return Buffer.concat(chunks, total)
}

async function loadResource(client: CdpClient, sessionId: string, url: string, timeoutMs: number): Promise<FetchBytesOk | DownloadFetchError> {
  const tree = (await client.call('Page.getFrameTree', {}, sessionId, timeoutMs)) as { frameTree?: { frame?: { id?: unknown } } }
  const frameId = typeof tree?.frameTree?.frame?.id === 'string' ? tree.frameTree.frame.id : ''
  if (frameId === '') return downloadError('fetch-unsupported', 'the background tab reported no main frame; cannot load the resource.')
  const result = (await client.call(
    'Network.loadNetworkResource',
    { frameId, url, options: { includeCredentials: true, disableCache: true } },
    sessionId,
    timeoutMs,
  )) as { resource?: { success?: unknown; httpStatusCode?: unknown; netErrorName?: unknown; stream?: unknown } }
  const resource = result?.resource ?? {}
  if (resource.success !== true) {
    const reason = typeof resource.netErrorName === 'string' && resource.netErrorName !== '' ? resource.netErrorName : 'unknown network error'
    return downloadError('fetch-failed', 'the browser could not load ' + url + ' (' + reason + '). Check the URL and the login state, then retry.')
  }
  const status = typeof resource.httpStatusCode === 'number' ? resource.httpStatusCode : 200
  if (status < 200 || status >= 300) {
    return downloadError(
      'http-status',
      'the server answered ' + status + ' for ' + url +
        '. A login wall or a moved resource looks like this: open the page in the browser, confirm you are signed in, then retry.',
    )
  }
  const handle = typeof resource.stream === 'string' ? resource.stream : ''
  if (handle === '') return downloadError('fetch-unsupported', 'Network.loadNetworkResource returned no stream handle on this build; the navigate fallback will be tried.')
  const bytes = await readStream(client, sessionId, handle, timeoutMs).catch((error: unknown) =>
    downloadError('fetch-failed', 'could not drain the resource stream: ' + String((error as Error)?.message ?? error)),
  )
  if (!Buffer.isBuffer(bytes)) return bytes
  return { ok: true, status, contentType: sniffContentType(bytes), bytes, finalUrl: url, via: 'load-resource' }
}

async function navigateResource(client: CdpClient, sessionId: string, url: string, timeoutMs: number): Promise<FetchBytesOk | DownloadFetchError> {
  try {
    await client.call('Page.enable', {}, sessionId, timeoutMs)
    const loaded = new Promise<void>((resolve) => {
      const off = client.on('Page.loadEventFired', () => { off(); resolve() })
      setTimeout(() => { off(); resolve() }, Math.min(timeoutMs, 15000)).unref?.()
    })
    const nav = (await client.call('Page.navigate', { url }, sessionId, timeoutMs)) as { errorText?: unknown }
    if (typeof nav?.errorText === 'string' && nav.errorText !== '') {
      return downloadError('fetch-failed', 'the browser refused to navigate to ' + url + ' (' + nav.errorText + ').')
    }
    await loaded
    const tree = (await client.call('Page.getFrameTree', {}, sessionId, timeoutMs)) as { frameTree?: { frame?: { id?: unknown; url?: unknown } } }
    const frameId = typeof tree?.frameTree?.frame?.id === 'string' ? tree.frameTree.frame.id : ''
    const finalUrl = typeof tree?.frameTree?.frame?.url === 'string' && tree.frameTree.frame.url !== '' ? tree.frameTree.frame.url : url
    if (frameId === '') return downloadError('fetch-unsupported', 'the navigated tab reported no main frame; cannot read the resource body.')
    const got = (await client.call('Page.getResourceContent', { frameId, url: finalUrl }, sessionId, timeoutMs)) as { content?: unknown; base64Encoded?: unknown }
    const content = typeof got?.content === 'string' ? got.content : ''
    if (content === '') {
      return downloadError(
        'fetch-unsupported',
        'this browser build supports neither Network.loadNetworkResource nor a readable Page.getResourceContent for ' +
          finalUrl + '. Read it in-page with bcdp_script (page.fetch) instead.',
      )
    }
    const bytes = got?.base64Encoded === true ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8')
    return { ok: true, status: 200, contentType: sniffContentType(bytes), bytes, finalUrl, via: 'navigate' }
  } catch (error) {
    if (isCommandMissing(error)) {
      return downloadError(
        'fetch-unsupported',
        'this browser build supports neither Network.loadNetworkResource nor Page.getResourceContent, so bcdp_download cannot fetch ' +
          url + ' directly. Use bcdp_script with page.fetch instead.',
      )
    }
    return downloadError('fetch-failed', 'the navigate fallback failed: ' + String((error as Error)?.message ?? error))
  }
}

// ── B lane: on-disk discipline ──────────────────────────────────────────────

export interface SaveBytesInput {
  savePath: string
  bytes: Buffer
  /** From the transport when known; sniffed from the bytes otherwise. */
  contentType?: string
}

export interface SaveBytesOk {
  ok: true
  path: string
  bytes: number
}

/**
 * Write the fetched body without ever leaving a half file or clobbering one.
 *
 * Order matters and is asserted by tests: content checks first (a refusal
 * writes nothing), then the no-overwrite guard, then the parent directory is
 * created, then the body lands in a temp sibling and is renamed into place. The
 * mkdir is issue #35 root cause — saveAs only copies and never created the
 * parent, so a missing directory surfaced as ENOENT.
 */
export async function saveBytes(input: SaveBytesInput): Promise<SaveBytesOk | DownloadFetchError> {
  const savePath = input.savePath.trim()
  if (savePath === '') return downloadError('bad-args', 'savePath is required.')
  const bytes = input.bytes
  if (bytes.length === 0) {
    return downloadError('empty-body', 'the server answered with an empty body for this request — nothing was written to ' + savePath + '.')
  }
  const contentType = input.contentType ?? sniffContentType(bytes)
  if (contentType.toLowerCase().includes('text/html')) {
    const preview = bytes.subarray(0, 200).toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 120)
    return downloadError(
      'html-response',
      'the server answered with an HTML page instead of a file — usually a login wall or a redirect gateway. Sign in in the browser (bcdp_wait_for_human), confirm the link needs no session, then retry. Nothing was written to ' +
        savePath + '. Page starts with: ' + preview,
    )
  }
  if (/\.pdf$/i.test(savePath) && !(bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-')) {
    const preview = bytes.subarray(0, 24).toString('hex')
    return downloadError(
      'not-pdf',
      'savePath ends in .pdf but the body is not a PDF (first bytes: ' + preview +
        '). The server may be returning an error document or a different file; nothing was written to ' + savePath + '.',
    )
  }
  const exists = await fsp.stat(savePath).then(() => true, () => false)
  if (exists) {
    return downloadError(
      'save-exists',
      savePath + ' already exists; bcdp_download never overwrites a file. Pick another savePath (or delete the old file) and retry.',
    )
  }
  const temp = savePath + '.part-' + process.pid + '-' + Math.random().toString(36).slice(2, 8)
  try {
    await fsp.mkdir(path.dirname(savePath), { recursive: true })
    await fsp.writeFile(temp, bytes)
    await fsp.rename(temp, savePath)
    return { ok: true, path: savePath, bytes: bytes.length }
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => null)
    const message = String((error as Error)?.message ?? error)
    return downloadError(
      'save-failed',
      'could not write ' + savePath + ': ' + message +
        '. Check the directory permissions and that the path is on a writable volume, then retry.',
    )
  }
}
