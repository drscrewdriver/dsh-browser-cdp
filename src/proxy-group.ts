/**
 * Proxy group with dual-endpoint probing (plan browser-cookie-proxy, F2).
 *
 * Two endpoints, because one cannot answer the question: Google alone says "no
 * proxy can reach it" from inside China, Baidu alone says "every proxy works"
 * even when nothing can leave the country. A candidate is judged on both.
 *
 * The hard part is not the request, it is the verdict. Measured 2026-06-21:
 *
 *   dead port            → http_code 000, < 10 ms, "Could not connect to server"
 *   alive, CONNECT 500   → http_code 000, < 10 ms, "CONNECT tunnel failed, response 500"
 *   alive, target hangs  → http_code 000, ≈ timeoutMs, "Operation timed out"
 *   healthy              → 2xx/3xx
 *
 * "000" is therefore not one state: a refused port and a timing-out tunnel need
 * different fixes, so the elapsed time and the error text are both load-bearing.
 */
import { request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'

/** The six states a probe can end in. */
export type ProbeVerdict =
  | 'ok'
  | 'overseas-only'
  | 'domestic-only'
  | 'proxy-unreachable'
  | 'proxy-tunnel-failed'
  | 'target-timeout'
  | 'none'

/** One endpoint's answer. `code` is the HTTP status, 0 when nothing came back. */
export interface ProbeAttempt {
  code: number
  ms: number
  error?: string
}

export interface ProxyCandidate {
  /** Exactly what the user typed (normalised to http://host:port). */
  raw: string
  /** The proxy port answered on TCP (false for proxy-unreachable). */
  reachable: boolean
  overseas: ProbeAttempt & { verdict: ProbeVerdict }
  domestic: ProbeAttempt & { verdict: ProbeVerdict }
  verdict: ProbeVerdict
  checkedAt: number
}

/** The two fixed endpoints. Overridable only for tests / offline hosts. */
export const OVERSEAS_ENDPOINT = 'https://www.google.com/'
export const DOMESTIC_ENDPOINT = 'https://www.baidu.com/'

const DEFAULT_TIMEOUT_MS = 3000
const REFUSED_MS = 1000

export interface ProbeDeps {
  /** Raw request through a proxy; defaults to a CONNECT + TLS handshake. */
  probe?: (proxy: string, target: string, timeoutMs: number) => Promise<ProbeAttempt>
  now?: () => number
  overseas?: string
  domestic?: string
}

/**
 * Accept `host:port`, `http://host:port`, or a SOCKS5 address.
 *
 * Anything else is an explicit error. The proxies people run here are HTTP
 * CONNECT and SOCKS5; `https://` silently fails with a bare 000 that looks
 * exactly like a dead proxy, so it is refused with its own message.
 *
 * 1.22.0: the SOCKS family was previously refused outright, which meant a
 * perfectly good `socks5://` proxy could be configured in union-search but not
 * here — and `proxyGroup` is the ORDER SOURCE that union-search follows. The
 * aliases below are deliberately the same list union-search's
 * `parseProxyEndpoint` (dsh-union-search/src/proxy-follow.ts, SCHEME_ALIASES)
 * accepts, because that plugin reads these strings verbatim out of
 * `settings.describe()`. Widening one side without the other produces either
 * "the panel rejects what the host can run" or "the panel saves what the host
 * calls unsupported" — see tests/proxy-scheme.test.ts, which drives both
 * implementations with the same inputs.
 */
export function parseProxy(raw: string): { ok: true; proxy: string } | { ok: false; error: string } {
  const parsed = parseProxyEndpointLoose(raw)
  if (!parsed.ok) return parsed
  return parsed
}

/** The protocols the probe layer can actually speak. */
export type ProxyScheme = 'http' | 'https' | 'socks5' | 'socks5h'

/**
 * Canonical scheme → the spelling we store.
 *
 * Aliases all collapse onto `socks5://`, so the same proxy typed as `sock:`,
 * `socks:` or `socks5:` is ONE entry: the panel de-duplicates by normalised
 * value (`sameProxyEntry`), and three spellings of one proxy would otherwise
 * look like three candidates in doctor output and the probe matrix.
 * `socks5h` keeps its own spelling because "resolve DNS at the proxy" is a
 * real semantic difference the user may have asked for.
 */
const PROXY_SCHEMES: Record<string, ProxyScheme> = {
  'http:': 'http',
  'socks:': 'socks5',
  'sock:': 'socks5',
  'socks5:': 'socks5',
  'sock5:': 'socks5',
  'socks5h:': 'socks5h',
  'socksh:': 'socks5h',
}

/**
 * Which protocol a proxy string speaks. Everything unknown/unschemed reads as
 * `http` — that is the historical default and must not change, or every
 * existing `host:port` entry silently becomes something else.
 */
export function proxySchemeOf(raw: string): ProxyScheme {
  const text = String(raw ?? '').trim()
  const matched = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)
  if (matched === null) return 'http'
  return PROXY_SCHEMES[`${matched[1]!.toLowerCase()}:`] ?? 'http'
}

function parseProxyEndpointLoose(raw: string): { ok: true; proxy: string } | { ok: false; error: string } {
  const text = String(raw ?? '').trim()
  if (text === '') return { ok: false, error: 'empty proxy' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, error: `not a proxy address: ${text}` }
  }
  if (url.protocol === 'https:') {
    return { ok: false, error: 'https is not a proxy protocol — these proxies are HTTP CONNECT or SOCKS5, use http://host:port or socks5://host:port' }
  }
  if (url.protocol === 'socks4:' || url.protocol === 'socks4a:') {
    return { ok: false, error: `${url.protocol.replace(':', '')} is not supported — only SOCKS5 is implemented (the probe handshake and union-search have no SOCKS4 path), use socks5://host:port` }
  }
  const scheme = PROXY_SCHEMES[url.protocol]
  if (scheme === undefined) {
    return { ok: false, error: `${url.protocol.replace(':', '')} is not supported — use http://host:port or socks5://host:port` }
  }
  if (url.hostname === '' || url.port === '') return { ok: false, error: `proxy needs host and port: ${text}` }
  // `socks5h` keeps its own spelling; every other alias collapses to socks5.
  const canonical = scheme === 'socks5h' ? 'socks5h' : scheme
  return { ok: true, proxy: `${canonical}://${url.hostname}:${url.port}` }
}


/** One CONNECT tunnel, then a minimal GET. Never throws; failures come back as `code: 0`. */
export async function getThroughProxy(proxy: string, target: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProbeAttempt> {
  const started = Date.now()
  const proxyUrl = new URL(proxy)
  const targetUrl = new URL(target)
  const authority = `${targetUrl.hostname}:${targetUrl.port || '443'}`
  return await new Promise<ProbeAttempt>((resolve) => {
    let settled = false
    const finish = (attempt: ProbeAttempt) => {
      if (settled) return
      settled = true
      resolve({ ...attempt, ms: attempt.ms > 0 ? attempt.ms : Date.now() - started })
    }
    const req = httpRequest({
      host: proxyUrl.hostname,
      port: Number(proxyUrl.port || '80'),
      method: 'CONNECT',
      path: authority,
      headers: { host: authority },
      timeout: timeoutMs,
    })
    // Hard watchdog. Every event this probe waits on can go silent: a tunnel can
    // answer 200 and then close without a single byte of response, which fires
    // neither `data` nor `error` nor a socket timeout. Real case 2026-12-01:
    // baidu through 127.0.0.1:30987 did exactly that — the promise never settled,
    // so `probeProxyGroup` hung and slot resolution never returned. A probe MUST
    // settle, so the watchdog destroys the tunnel and reports a timeout.
    // Held in an object so the closures below never re-narrow it to `null`.
    const tunnelRef: { current: { destroy: () => void } | null } = { current: null }
    const hardTimer = setTimeout(() => {
      try { tunnelRef.current?.destroy() } catch { /* ignore */ }
      finish({ code: 0, ms: Date.now() - started, error: 'Operation timed out' })
    }, timeoutMs + 250)
    const settle = (attempt: ProbeAttempt) => {
      clearTimeout(hardTimer)
      finish(attempt)
    }
    // NOTE: `req` emits 'close' the moment the tunnel is established and the socket
    // is handed over, so a close BEFORE 'connect' means "no tunnel", and a close
    // after it means nothing at all — the tunnel's own events take over from there.
    let connected = false
    req.on('connect', (res, socket) => {
      connected = true
      tunnelRef.current = socket
      if (res.statusCode !== 200) {
        settle({ code: 0, ms: Date.now() - started, error: `CONNECT tunnel failed, response ${res.statusCode}` })
        socket.destroy()
        return
      }
      const tls = tlsConnect({ socket, servername: targetUrl.hostname })
      tls.setTimeout(timeoutMs, () => {
        tls.destroy()
        settle({ code: 0, ms: Date.now() - started, error: 'Operation timed out' })
      })
      tls.on('secureConnect', () => {
        tls.write(`GET ${targetUrl.pathname || '/'} HTTP/1.1\r\nHost: ${targetUrl.host}\r\nUser-Agent: dsh-browser-cdp proxy probe\r\nAccept: */*\r\nConnection: close\r\n\r\n`)
      })
      tls.on('data', (chunk) => {
        const matched = /^HTTP\/1\.[01] (\d{3})/.exec(chunk.toString('latin1'))
        if (matched) settle({ code: Number(matched[1]), ms: Date.now() - started })
      })
      tls.on('error', (error) => settle({ code: 0, ms: Date.now() - started, error: error.message }))
      // A tunnel that ends without a parseable status line must still settle.
      tls.on('end', () => settle({ code: 0, ms: Date.now() - started, error: 'tunnel closed before a response' }))
      tls.on('close', () => settle({ code: 0, ms: Date.now() - started, error: 'tunnel closed before a response' }))
    })
    req.on('timeout', () => {
      req.destroy()
      finish({ code: 0, ms: Date.now() - started, error: 'Operation timed out' })
    })
    req.on('error', (error) => settle({ code: 0, ms: Date.now() - started, error: error.message }))
    req.on('close', () => { if (!connected) settle({ code: 0, ms: Date.now() - started, error: 'connection closed before CONNECT response' }) })
    req.end()
  })
}

/** HTTP status + elapsed time + error text → one verdict. The order matters. */
export function classifyAttempt(attempt: ProbeAttempt, timeoutMs = DEFAULT_TIMEOUT_MS): ProbeVerdict {
  if (attempt.code >= 200 && attempt.code < 400) return 'ok'
  const error = String(attempt.error || '')
  if (/CONNECT tunnel failed/i.test(error)) return 'proxy-tunnel-failed'
  // 1.22.0: a SOCKS5 proxy that answers but cannot reach the target is the same
  // class of failure as a CONNECT 500 — the proxy is alive, the path is not.
  if (/socks5|socks handshake|proxy could not reach the target/i.test(error)) return 'proxy-tunnel-failed'
  if (attempt.code === 0) {
    if (/could not connect|ECONNREFUSED|ECONNRESET|connect failed|EHOSTUNREACH|ENOTFOUND/i.test(error)) return 'proxy-unreachable'
    if (/timed out|ETIMEDOUT|timeout/i.test(error) || attempt.ms >= timeoutMs * 0.8) return 'target-timeout'
    return 'none'
  }
  if (attempt.ms < REFUSED_MS && (attempt.code === 0 || attempt.code >= 500)) return 'proxy-unreachable'
  return 'none'
}

/**
 * Probe through whichever protocol the proxy speaks.
 *
 * 1.22.0: HTTP CONNECT and SOCKS5 are two different handshakes, so the probe
 * dispatch is by scheme and the HTTP path is left byte-for-byte untouched.
 * Widening `getThroughProxy` itself would have put the existing, working http
 * path at regression risk for no gain.
 */
export async function probeThrough(proxy: string, target: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProbeAttempt> {
  return proxySchemeOf(proxy) === 'http'
    ? getThroughProxy(proxy, target, timeoutMs)
    : getThroughSocks5(proxy, target, timeoutMs)
}

/**
 * One SOCKS5 probe: handshake (with optional user/pass auth), then an HTTPS GET
 * over the resulting tunnel. Never throws; failures come back as `code: 0`.
 *
 * Why undici first: `Socks5ProxyAgent` is the same SOCKS implementation
 * union-search's HTTP layer uses, so both plugins agree on what "this proxy
 * works" means. It is NOT a declared dependency of this package, though, so the
 * import is optional and the handshake below is the fallback — a missing
 * optional module must not turn every socks proxy into "unreachable".
 *
 * `forceHandshake` exists so the fallback is testable at all: without it the
 * hand-written path only runs on hosts where undici happens to be missing, i.e.
 * exactly nowhere in CI. Both paths must produce the same verdicts; only the
 * wording of a failure differs (undici surfaces its own error codes).
 */
export async function getThroughSocks5(
  proxy: string,
  target: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  options: { forceHandshake?: boolean } = {},
): Promise<ProbeAttempt> {
  if (options.forceHandshake !== true) {
    const viaUndici = await probeSocks5WithUndici(proxy, target, timeoutMs)
    if (viaUndici !== null) return viaUndici
  }
  return await probeSocks5ByHand(proxy, target, timeoutMs)
}

/** undici path. Returns null when the module (or the agent class) is unavailable. */
async function probeSocks5WithUndici(proxy: string, target: string, timeoutMs: number): Promise<ProbeAttempt | null> {
  let undici: typeof import('undici') | null = null
  try {
    undici = (await import('undici')) as typeof import('undici')
  } catch {
    return null
  }
  const Agent = (undici as unknown as { Socks5ProxyAgent?: unknown }).Socks5ProxyAgent
  if (typeof Agent !== 'function') return null
  const started = Date.now()
  let dispatcher: { close?: () => Promise<void> } | null = null
  // The abort signal alone is NOT enough: `Socks5ProxyAgent` performs its
  // handshake outside the request's abort path, so a proxy that accepts the TCP
  // connection and then says nothing leaves the fetch pending forever (measured
  // here: 5s+ with signal=400ms). A deadline race is what actually guarantees
  // this function returns — the same reason the CONNECT probe carries a hard
  // watchdog.
  let deadlineTimer: NodeJS.Timeout | undefined
  const deadline = new Promise<ProbeAttempt>((resolve) => {
    deadlineTimer = setTimeout(
      () => resolve({ code: 0, ms: Date.now() - started, error: 'Operation timed out' }),
      timeoutMs + 250,
    )
  })
  const attempt = async (): Promise<ProbeAttempt> => {
    dispatcher = new (Agent as new (uri: string) => { close?: () => Promise<void> })(proxy)
    const response = await undici!.fetch(target, {
      dispatcher: dispatcher as never,
      method: 'GET',
      redirect: 'manual',
      headers: { 'user-agent': 'dsh-browser-cdp proxy probe', accept: '*/*' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    try { await response.body?.cancel() } catch { /* ignore */ }
    return { code: response.status, ms: Date.now() - started }
  }
  try {
    return await Promise.race([attempt(), deadline])
  } catch (error) {
    const message = describeFetchFailure(error)
    const timedOut = (error as { name?: string })?.name === 'TimeoutError' || /timed out|timeout/i.test(message)
    return { code: 0, ms: Date.now() - started, error: timedOut ? 'Operation timed out' : `socks5 probe failed: ${message}` }
  } finally {
    clearTimeout(deadlineTimer)
    // NEVER await close(): a dispatcher stuck in a handshake does not settle its
    // own teardown either, and awaiting it here re-introduces the hang the race
    // above just removed. Best-effort, fire-and-forget. (The cast keeps this
    // legal: after the race, TS has narrowed the variable to `never` because it
    // is only assigned inside `attempt()` and never read directly.)
    try { void (dispatcher as { close?: () => Promise<void> } | null)?.close?.() } catch { /* ignore */ }
  }
}

/**
 * undici's `fetch failed` hides the reason one level down in `cause`. Each of
 * them is a different user action (wrong port vs. proxy refused vs. DNS), so
 * flattening them to one string loses the whole point of probing.
 */
function describeFetchFailure(error: unknown): string {
  const parts: string[] = []
  let cursor: unknown = error
  for (let depth = 0; depth < 4 && cursor !== null && cursor !== undefined; depth += 1) {
    const node = cursor as { message?: unknown; code?: unknown; cause?: unknown }
    const message = typeof node.message === 'string' ? node.message : ''
    const code = typeof node.code === 'string' ? node.code : ''
    const piece = [message, code].filter((value) => value !== '').join(' / ')
    if (piece !== '' && !parts.includes(piece)) parts.push(piece)
    cursor = node.cause
  }
  return parts.length === 0 ? String(error) : parts.join(': ')
}

/** RFC 1928 (SOCKS5) + RFC 1929 (user/pass) handshake over a raw socket. */
async function probeSocks5ByHand(proxy: string, target: string, timeoutMs: number): Promise<ProbeAttempt> {
  const started = Date.now()
  const proxyUrl = new URL(proxy)
  const targetUrl = new URL(target)
  const username = decodeURIComponent(proxyUrl.username ?? '')
  const password = decodeURIComponent(proxyUrl.password ?? '')
  const host = targetUrl.hostname
  const port = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? '443' : '80'))
  const wantTls = targetUrl.protocol === 'https:'
  return await new Promise<ProbeAttempt>((resolve) => {
    let settled = false
    const finish = (attempt: ProbeAttempt) => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      resolve({ ...attempt, ms: attempt.ms > 0 ? attempt.ms : Date.now() - started })
    }
    // Same lesson as the CONNECT probe: every event can go silent, so a hard
    // watchdog is the only thing that guarantees the promise settles.
    const hardTimer = setTimeout(() => finish({ code: 0, ms: Date.now() - started, error: 'Operation timed out' }), timeoutMs + 250)
    let socket: import('node:net').Socket
    try {
      socket = netConnect({ host: proxyUrl.hostname, port: Number(proxyUrl.port || '1080') })
    } catch (error) {
      finish({ code: 0, ms: Date.now() - started, error: `socks5 connect failed: ${(error as Error).message}` })
      return
    }
    socket.setTimeout(timeoutMs, () => {
      socket.destroy()
      finish({ code: 0, ms: Date.now() - started, error: 'Operation timed out' })
    })
    socket.on('error', (error) => finish({ code: 0, ms: Date.now() - started, error: `socks5 connect failed: ${error.message}` }))

    /** Buffered reader: SOCKS replies arrive in small, differently-sized frames. */
    let buffer = Buffer.alloc(0)
    const waiters: Array<() => void> = []
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      for (const wake of waiters.splice(0)) wake()
    }
    socket.on('data', onData)
    const read = async (n: number): Promise<Buffer | null> => {
      while (buffer.length < n) {
        if (settled) return null
        await new Promise<void>((wake) => waiters.push(wake))
      }
      const head = buffer.subarray(0, n)
      buffer = buffer.subarray(n)
      return head
    }
    const write = (bytes: number[]): void => { socket.write(Buffer.from(bytes)) }

    void (async () => {
      // ① greeting: offer no-auth, plus user/pass when the URL carries credentials.
      const methods = username === '' && password === '' ? [0x00] : [0x00, 0x02]
      write([0x05, methods.length, ...methods])
      const greeting = await read(2)
      if (greeting === null) return
      if (greeting[0] !== 0x05) return finish({ code: 0, ms: Date.now() - started, error: 'socks5 proxy answered with a non-5 version' })
      const method = greeting[1]!
      if (method === 0xff) return finish({ code: 0, ms: Date.now() - started, error: 'socks5 proxy rejected every offered auth method' })
      if (method === 0x02) {
        if (username === '') return finish({ code: 0, ms: Date.now() - started, error: 'socks5 proxy requires username/password but none was configured' })
        const user = Buffer.from(username, 'utf8')
        const pass = Buffer.from(password, 'utf8')
        write([0x01, user.length, ...user, pass.length, ...pass])
        const auth = await read(2)
        if (auth === null) return
        if (auth[1] !== 0x00) return finish({ code: 0, ms: Date.now() - started, error: 'socks5 username/password authentication failed' })
      } else if (method !== 0x00) {
        return finish({ code: 0, ms: Date.now() - started, error: `socks5 proxy chose unsupported auth method 0x${method.toString(16)}` })
      }
      // ② CONNECT: domain name type (0x03) so the proxy resolves it — the same
      // remote-DNS semantics Chromium uses for socks5.
      const name = Buffer.from(host, 'utf8')
      write([0x05, 0x01, 0x00, 0x03, name.length, ...name, (port >> 8) & 0xff, port & 0xff])
      const replyHead = await read(4)
      if (replyHead === null) return
      if (replyHead[0] !== 0x05) return finish({ code: 0, ms: Date.now() - started, error: 'socks5 reply with a non-5 version' })
      if (replyHead[1] !== 0x00) {
        const reason: Record<number, string> = {
          1: 'general failure', 2: 'connection not allowed', 3: 'network unreachable',
          4: 'host unreachable', 5: 'connection refused', 6: 'TTL expired',
          7: 'command not supported', 8: 'address type not supported',
        }
        return finish({ code: 0, ms: Date.now() - started, error: `socks5 proxy could not reach the target: ${reason[replyHead[1]!] ?? `error 0x${replyHead[1]!.toString(16)}`}` })
      }
      // Drain the bound address so the tunnel is clean before we speak HTTP.
      if (replyHead[3] === 0x01) { if ((await read(4 + 2)) === null) return }
      else if (replyHead[3] === 0x04) { if ((await read(16 + 2)) === null) return }
      else if (replyHead[3] === 0x03) {
        const lenByte = await read(1)
        if (lenByte === null) return
        if ((await read(lenByte[0]! + 2)) === null) return
      } else return finish({ code: 0, ms: Date.now() - started, error: 'socks5 reply used an unknown address type' })

      // ③ speak HTTP over the tunnel (TLS when the target is https).
      const request = `GET ${targetUrl.pathname || '/'} HTTP/1.1\r\nHost: ${targetUrl.host}\r\nUser-Agent: dsh-browser-cdp proxy probe\r\nAccept: */*\r\nConnection: close\r\n\r\n`
      let stream: import('node:net').Socket | import('node:tls').TLSSocket = socket
      if (wantTls) {
        const tls = tlsConnect({ socket, servername: host })
        stream = tls
        tls.on('error', (error) => finish({ code: 0, ms: Date.now() - started, error: `socks5 tunnel tls failed: ${error.message}` }))
        tls.once('secureConnect', () => tls.write(request))
      } else {
        socket.write(request)
      }
      let response = ''
      stream.on('data', (chunk: Buffer) => {
        response += chunk.toString('latin1')
        const matched = /^HTTP\/1\.[01] (\d{3})/.exec(response)
        if (matched !== null) finish({ code: Number(matched[1]), ms: Date.now() - started })
      })
      stream.on('close', () => finish({ code: 0, ms: Date.now() - started, error: 'socks5 tunnel closed before a response' }))
    })().catch((error) => finish({ code: 0, ms: Date.now() - started, error: `socks5 handshake failed: ${(error as Error)?.message ?? String(error)}` }))
  })
}


/** Both endpoints for one candidate. Never throws. */
export async function probeProxy(raw: string, opts: { timeoutMs?: number; deps?: ProbeDeps } = {}): Promise<ProxyCandidate> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const deps = opts.deps ?? {}
  const now = deps.now ?? Date.now
  const parsed = parseProxy(raw)
  if (!parsed.ok) {
    const failure: ProbeAttempt & { verdict: ProbeVerdict } = { code: 0, ms: 0, error: parsed.error, verdict: 'none' }
    return { raw: String(raw ?? ''), reachable: false, overseas: failure, domestic: failure, verdict: 'none', checkedAt: now() }
  }
  // 1.22.0: dispatch by protocol, so a `socks5://` candidate gets a SOCKS5
  // handshake and an http one keeps the CONNECT path it always had.
  const probe = deps.probe ?? probeThrough
  const [overseasRaw, domesticRaw] = await Promise.all([
    probe(parsed.proxy, deps.overseas ?? OVERSEAS_ENDPOINT, timeoutMs),
    probe(parsed.proxy, deps.domestic ?? DOMESTIC_ENDPOINT, timeoutMs),
  ])
  const overseas = { ...overseasRaw, verdict: classifyAttempt(overseasRaw, timeoutMs) }
  const domestic = { ...domesticRaw, verdict: classifyAttempt(domesticRaw, timeoutMs) }
  return {
    raw: parsed.proxy,
    reachable: !(overseas.verdict === 'proxy-unreachable' && domestic.verdict === 'proxy-unreachable'),
    overseas,
    domestic,
    verdict: combine(overseas.verdict, domestic.verdict),
    checkedAt: now(),
  }
}

function combine(overseas: ProbeVerdict, domestic: ProbeVerdict): ProbeVerdict {
  if (overseas === 'ok' && domestic === 'ok') return 'ok'
  if (overseas === 'ok') return 'overseas-only'
  if (domestic === 'ok') return 'domestic-only'
  for (const verdict of ['proxy-unreachable', 'proxy-tunnel-failed', 'target-timeout'] as const) {
    if (overseas === verdict || domestic === verdict) return verdict
  }
  return 'none'
}

/** Probe every candidate, in group order. */
export async function probeProxyGroup(
  group: readonly string[],
  opts: { timeoutMs?: number; deps?: ProbeDeps } = {},
): Promise<ProxyCandidate[]> {
  return await Promise.all((group || []).map((raw) => probeProxy(raw, opts)))
}
/** One selection answer. `proxy: null` means "go direct". */
export interface ProxySelection {
  proxy: string | null
  candidate: ProxyCandidate | null
  degraded: boolean
  degradedReason: string
}

const DEFAULT_CACHE_MS = 30_000

/**
 * Probe results are cached per (group, timeout) for 30 s. Without it every tool
 * call would run four CONNECT tunnels against Google and Baidu, which is both
 * slow and a good way to get rate-limited while debugging.
 */
const probeCache = new Map<string, { at: number; candidates: ProxyCandidate[] }>()

/** Drop the cache — what the panel's manual "探测" button does before it re-probes. */
export function clearProxyProbeCache(): void {
  probeCache.clear()
}

function groupKey(group: readonly string[], timeoutMs: number): string {
  return `${timeoutMs}|${group.join(',')}`
}

async function cachedProbeGroup(
  group: readonly string[],
  timeoutMs: number,
  cacheMs: number,
  deps: ProbeDeps | undefined,
  nowMs: number,
): Promise<ProxyCandidate[]> {
  const key = groupKey(group, timeoutMs)
  const hit = probeCache.get(key)
  if (hit && nowMs - hit.at < cacheMs) return hit.candidates
  const candidates = await probeProxyGroup(group, { timeoutMs, deps })
  probeCache.set(key, { at: nowMs, candidates })
  return candidates
}

/**
 * Pick a proxy for one purpose. `overseas` needs a candidate that actually
 * reached Google; `domestic` needs one that reached Baidu.
 *
 * Selection is by capability, not "first that answers": a domestic-only proxy is
 * perfectly alive and completely useless for an offshore engine, so the plain
 * "first reachable" rule would hand back a proxy that fails on first use.
 */
export async function selectProxyFor(
  purpose: 'domestic' | 'overseas',
  group: readonly string[],
  opts: { timeoutMs?: number; cacheMs?: number; deps?: ProbeDeps; nowMs?: number } = {},
): Promise<ProxySelection> {
  const clean = (group || []).map((raw) => String(raw ?? '').trim()).filter((raw) => raw !== '')
  if (clean.length === 0) {
    return { proxy: null, candidate: null, degraded: false, degradedReason: 'proxy group is empty' }
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const nowMs = opts.nowMs ?? Date.now()
  const candidates = await cachedProbeGroup(clean, timeoutMs, opts.cacheMs ?? DEFAULT_CACHE_MS, opts.deps, nowMs)
  const usable = (candidate: ProxyCandidate) =>
    purpose === 'overseas' ? candidate.overseas.verdict === 'ok' : candidate.domestic.verdict === 'ok'
  const chosen = candidates.find(usable) ?? null
  if (chosen) return { proxy: chosen.raw, candidate: chosen, degraded: false, degradedReason: '' }
  return {
    proxy: null,
    candidate: null,
    degraded: true,
    degradedReason: `no proxy can reach the ${purpose} endpoint (${candidates.map((c) => `${c.raw}: ${c.verdict}`).join('; ')})`,
  }
}
/** The three fields F2 adds to the config, as the selection code wants them. */
export interface EgressProxyConfig {
  proxyMode?: 'auto' | 'proxy' | 'direct'
  proxyGroup?: readonly string[]
  proxyProbeTimeoutMs?: number
}

/** What the caller needs to decide: a proxy (or direct), and whether that was a compromise. */
export interface EgressProxyDecision {
  ok: boolean
  proxy: string | null
  degraded: boolean
  reason: string
  candidate: ProxyCandidate | null
}

/**
 * Apply `proxyMode` on top of `selectProxyFor`.
 *
 *   direct → never a proxy, no probe, never degraded (it is what was asked for)
 *   auto   → use one when it works; degrade to direct WITH a reason
 *   proxy  → a candidate is mandatory: `ok: false` when none works, never silent
 *
 * The hard gate (baidu/360 families) and the engine default table live upstream
 * in `browserEgress`; this function only decides within the group it is given.
 */
export async function selectEgressProxy(
  config: EgressProxyConfig,
  purpose: 'domestic' | 'overseas',
  opts: { timeoutMs?: number; cacheMs?: number; deps?: ProbeDeps; nowMs?: number } = {},
): Promise<EgressProxyDecision> {
  const mode = config?.proxyMode === 'proxy' || config?.proxyMode === 'direct' ? config.proxyMode : 'auto'
  if (mode === 'direct') {
    return { ok: true, proxy: null, degraded: false, reason: 'proxyMode=direct: never use a proxy', candidate: null }
  }
  const selection = await selectProxyFor(purpose, config?.proxyGroup ?? [], {
    ...opts,
    timeoutMs: opts.timeoutMs ?? config?.proxyProbeTimeoutMs ?? DEFAULT_TIMEOUT_MS,
  })
  if (selection.proxy !== null) {
    return { ok: true, proxy: selection.proxy, degraded: false, reason: '', candidate: selection.candidate }
  }
  if (mode === 'proxy') {
    return {
      ok: false,
      proxy: null,
      degraded: true,
      reason: `proxyMode=proxy but no usable proxy: ${selection.degradedReason}`,
      candidate: null,
    }
  }
  return {
    ok: true,
    proxy: null,
    degraded: selection.degraded,
    reason: selection.degraded ? `degraded to direct: ${selection.degradedReason}` : selection.degradedReason,
    candidate: null,
  }
}
/**
 * Read the cache WITHOUT probing. `op=status` must never fire a network request
 * (it is what the panel polls), so it asks here and reports "not probed yet"
 * instead of quietly turning into a probe.
 */
export function peekProxyProbeCache(group: readonly string[], timeoutMs = DEFAULT_TIMEOUT_MS): ProxyCandidate[] | null {
  const hit = probeCache.get(groupKey((group || []).map((raw) => String(raw ?? '').trim()).filter((raw) => raw !== ''), timeoutMs))
  return hit ? hit.candidates : null
}
