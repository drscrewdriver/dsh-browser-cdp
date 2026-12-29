/**
 * src/record/record-network.ts — host-side network capture (plan
 * record-replay-cdp, task_2_1).
 *
 * CDP's enabled-domain state lives on the CONNECTION, not in the page
 * (src/cdp/events.ts F10). The runtime opens a short-lived connection per
 * tool call, so this module opens its OWN connection to the same endpoint,
 * attaches to the target the agent is driving (`Target.attachToTarget` with
 * flatten: true → sessionId) and enables Network only on that session. The
 * runtime's per-call connections are untouched.
 *
 * The buffer holds redacted, body-less RequestEntry rows only. Callers either
 * subscribe per request (`onRequest`) or pull the final buffer on stop
 * (`handle.state()`), which is how the Recorder merges them and correlates.
 */
import { createMainEndpointResolver, defaultConnect, type ConnectFn } from '../browser-fetch.ts'
import { TRACE_REQUEST_CAP, redactUrl, type RequestEntry } from './record-trace.ts'

export interface NetworkCdpClient {
  call(method: string, params?: unknown, sessionId?: string, timeoutMs?: number): Promise<unknown>
  on(method: string, handler: (params: unknown, sessionId?: string) => void): () => void
}

export interface NetworkConn {
  client: NetworkCdpClient
  close: () => void
}

export type NetworkConnectFn = (wsUrl: string, timeoutMs: number) => Promise<NetworkConn>

export interface NetworkCaptureOptions {
  /** The tab the agent is driving (targetId from a tool result / explicit start arg). */
  targetId: string
  /** Explicit CDP ws endpoint; defaults to the main endpoint resolver. */
  wsUrl?: string
  resolveEndpoint?: () => Promise<string | null>
  connect?: NetworkConnectFn
  now?: () => number
  cap?: number
  /** Called once per requestWillBeSent (already redacted). */
  onRequest?: (entry: RequestEntry) => void
  /** Called once per request matched by responseReceived (same object mutated). */
  onResponse?: (entry: RequestEntry) => void
  onError?: (code: string, message: string) => void
}

export interface NetworkCaptureState {
  active: boolean
  targetId: string
  sessionId: string
  requests: RequestEntry[]
  dropped: number
}

export interface NetworkCaptureHandle {
  targetId: string
  sessionId: string
  state(): NetworkCaptureState
  stop(): Promise<void>
}

export type StartNetworkResult = { ok: true; handle: NetworkCaptureHandle } | { ok: false; code: string; message: string }

/**
 * Connect → attach to the active target → Network.enable → subscribe.
 * Any failure returns a structured code and closes whatever was opened.
 */
export async function startNetworkCapture(options: NetworkCaptureOptions): Promise<StartNetworkResult> {
  const targetId = String(options.targetId ?? '').trim()
  if (targetId === '') return { ok: false, code: 'target-required', message: 'network capture needs a targetId (the tab the agent is driving)' }

  let wsUrl = String(options.wsUrl ?? '').trim()
  if (wsUrl === '') {
    const resolve = options.resolveEndpoint ?? createMainEndpointResolver()
    try {
      wsUrl = (await resolve()) ?? ''
    } catch {
      wsUrl = ''
    }
  }
  if (wsUrl === '') return { ok: false, code: 'no-endpoint', message: 'no live CDP endpoint to attach network capture to (start the browser first)' }

  const connect: NetworkConnectFn = options.connect ?? (defaultConnect as unknown as ConnectFn)
  let conn: NetworkConn
  try {
    conn = await connect(wsUrl, 5000)
  } catch (error) {
    return { ok: false, code: 'connect-failed', message: `could not open the capture connection: ${error instanceof Error ? error.message : String(error)}` }
  }

  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    try { conn.close() } catch { /* ignore */ }
  }

  let sessionId = ''
  try {
    const attached = (await conn.client.call('Target.attachToTarget', { targetId, flatten: true }, undefined, 8000)) as { sessionId?: unknown }
    sessionId = typeof attached?.sessionId === 'string' ? attached.sessionId : ''
    if (sessionId === '') {
      close()
      return { ok: false, code: 'attach-failed', message: `Target.attachToTarget returned no sessionId for ${targetId}` }
    }
    await conn.client.call('Network.enable', {}, sessionId, 8000)
  } catch (error) {
    close()
    return { ok: false, code: 'enable-failed', message: `Network.enable failed: ${error instanceof Error ? error.message : String(error)}` }
  }

  const now = options.now ?? (() => Date.now())
  const cap = Math.max(0, Math.floor(options.cap ?? TRACE_REQUEST_CAP))
  const requests: RequestEntry[] = []
  const byRequestId = new Map<string, RequestEntry | null>()
  let dropped = 0
  let active = true
  const offs: Array<() => void> = []

  offs.push(conn.client.on('Network.requestWillBeSent', (raw, sid) => {
    if (!active || sid !== sessionId) return
    const params = raw as { requestId?: unknown; request?: { method?: unknown; url?: unknown }; documentURL?: unknown }
    const requestId = typeof params?.requestId === 'string' ? params.requestId : ''
    const method = typeof params?.request?.method === 'string' ? params.request.method : ''
    const url = typeof params?.request?.url === 'string' ? params.request.url : ''
    if (url === '') return
    if (requests.length >= cap) {
      dropped += 1
      if (requestId !== '') byRequestId.set(requestId, null)
      return
    }
    const entry: RequestEntry = {
      step_id: null,
      method,
      url: redactUrl(url),
      status: null,
      frame: redactUrl(typeof params?.documentURL === 'string' ? params.documentURL : ''),
      at: now(),
    }
    requests.push(entry)
    if (requestId !== '') byRequestId.set(requestId, entry)
    try { options.onRequest?.(entry) } catch { /* a sink error must not break event dispatch */ }
  }))

  offs.push(conn.client.on('Network.responseReceived', (raw, sid) => {
    if (!active || sid !== sessionId) return
    const params = raw as { requestId?: unknown; response?: { status?: unknown } }
    const requestId = typeof params?.requestId === 'string' ? params.requestId : ''
    const entry = byRequestId.get(requestId)
    if (entry === null || entry === undefined) return
    if (typeof params?.response?.status === 'number') entry.status = params.response.status
    try { options.onResponse?.(entry) } catch { /* ignore */ }
  }))

  // A failed request stays in the buffer with status null — the request was
  // made even though no response arrived.
  offs.push(conn.client.on('Network.loadingFailed', (raw, sid) => {
    if (!active || sid !== sessionId) return
    const params = raw as { requestId?: unknown }
    const requestId = typeof params?.requestId === 'string' ? params.requestId : ''
    if (requestId !== '' && !byRequestId.has(requestId)) byRequestId.set(requestId, null)
  }))

  const handle: NetworkCaptureHandle = {
    targetId,
    sessionId,
    state(): NetworkCaptureState {
      return { active, targetId, sessionId, requests: requests.map((item) => ({ ...item })), dropped }
    },
    async stop(): Promise<void> {
      if (!active) return
      active = false
      for (const off of offs) {
        try { off() } catch { /* ignore */ }
      }
      offs.length = 0
      try { await conn.client.call('Network.disable', {}, sessionId, 2000) } catch { /* best effort */ }
      close()
    },
  }
  return { ok: true, handle }
}
