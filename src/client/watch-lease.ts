/**
 * src/client/watch-lease.ts — 浮窗观察租约的生命周期控制器（纯模块，无 DOM、无 DSH 依赖）。
 *
 * 为什么单独一个模块：旧实现把租约状态散在 index.ts 闭包里（watchStarted/watchTargetId/
 * watchRenewTimer/watchStopTimer/watchRequest/watchUnsupported/...），停更黄条因此会在
 * 「租约失效 + spaces 每秒到达」时闪动，重连按钮也只重开 SSE 不重新确保租约。把状态机
 * 收进一个可被假时钟驱动的纯对象，才能逐条钉住：单飞、超时 Abort、有界退避、1.5s 内
 * 重开不丢续约、显式重连清失败态、dispose 立即 stop。
 *
 * 协议面：获取/续约/切换/重连统一 POST watch/start（worker 的 startWatch 按 clientId
 * upsert 且幂等，不再用租约不存在会 500 的 switch）；停止 POST watch/stop。本文件只
 * 经注入的 transport 说话，不猜路由、不碰 fetch。
 */

/** watch/start、watch/stop 的回包；ok===false 时按失败处理。 */
export interface WatchLeaseReply {
  ok?: boolean
  targetId?: string
  error?: string
  [key: string]: unknown
}

/** 线路层 kind：只有 start 与 stop 两个路由。 */
export type WatchWireKind = 'start' | 'stop'

/** 语义层 kind：onAcquired 只会在非 renew 的成功上发出。 */
export type WatchAcquireKind = 'acquire' | 'reconnect'

export interface WatchTransport {
  post(kind: WatchWireKind, body: Record<string, unknown>, signal?: AbortSignal): Promise<WatchLeaseReply>
}

export interface WatchLeaseOptions {
  clientId: string
  transport: WatchTransport
  visible: () => boolean
  supported: () => boolean
  onStatus: (reply: WatchLeaseReply) => void
  onAcquired: (reply: WatchLeaseReply, targetId: string, kind: WatchAcquireKind) => void
  onError: (message: string, info: { willRetry: boolean }) => void
  requestTimeoutMs?: number
  renewEveryMs?: number
  retryDelaysMs?: number[]
  stopGraceMs?: number
}

export interface WatchLease {
  /** 表达「现在想观察 t」；不可见/不支持/无目标直接返回，并取消待发的延迟 stop。 */
  sync(targetId: string | null | undefined): void
  /** 显式重连：清定时器与失败态、abort 在途请求，立即重新 start。 */
  reconnect(targetId: string | null | undefined): void
  /** 关闭观察：立即清本地状态并 abort 在途；延迟 stopGraceMs（或立即）发一次 /stop。 */
  deactivate(immediate?: boolean): void
  /** 卸载：清全部定时器、abort，并立即 best-effort /stop；此后一切调用无效。 */
  dispose(): void
}

export const WATCH_DEFAULTS = {
  requestTimeoutMs: 10000,
  renewEveryMs: 5000,
  retryDelaysMs: [1000, 2000, 4000, 8000, 10000],
  stopGraceMs: 1500,
}

type RequestKind = 'acquire' | 'renew' | 'reconnect'

interface InFlight {
  token: number
  controller: AbortController
  kind: RequestKind
  target: string
  timeout?: ReturnType<typeof setTimeout>
}

function normalizeTarget(raw: string | null | undefined): string | null {
  return typeof raw === 'string' && raw !== '' ? raw : null
}

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'watch request failed'
}

export function createWatchLease(options: WatchLeaseOptions): WatchLease {
  const clientId = options.clientId
  const transport = options.transport
  const requestTimeoutMs = options.requestTimeoutMs ?? WATCH_DEFAULTS.requestTimeoutMs
  const renewEveryMs = options.renewEveryMs ?? WATCH_DEFAULTS.renewEveryMs
  const retryDelaysMs = options.retryDelaysMs ?? WATCH_DEFAULTS.retryDelaysMs
  const stopGraceMs = options.stopGraceMs ?? WATCH_DEFAULTS.stopGraceMs

  let desiredTarget: string | null = null
  let heldTarget: string | null = null
  let inFlight: InFlight | null = null
  let renewTimer: ReturnType<typeof setInterval> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryIndex = 0
  let stopTimer: ReturnType<typeof setTimeout> | null = null
  let failed = false
  let disposed = false
  let tokenSeq = 0

  function clearRetry() {
    if (retryTimer != null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  }

  function clearRenew() {
    if (renewTimer != null) {
      clearInterval(renewTimer)
      renewTimer = null
    }
  }

  function cancelStop() {
    if (stopTimer != null) {
      clearTimeout(stopTimer)
      stopTimer = null
    }
  }

  function abortInFlight() {
    if (!inFlight) return
    if (inFlight.timeout !== undefined) clearTimeout(inFlight.timeout)
    inFlight.controller.abort()
    tokenSeq += 1
    inFlight = null
  }

  function ensureRenew() {
    if (renewTimer != null) return
    renewTimer = setInterval(() => {
      if (disposed) return
      if (!options.visible() || !options.supported()) return
      if (heldTarget == null || inFlight) return
      issue('renew', heldTarget)
    }, renewEveryMs)
  }

  function sendStop() {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
    transport.post('stop', { clientId }, controller.signal).then(
      () => clearTimeout(timeout),
      () => clearTimeout(timeout),
    )
  }

  function issue(kind: RequestKind, target: string) {
    const token = ++tokenSeq
    const controller = new AbortController()
    const flight: InFlight = { token, controller, kind, target }
    flight.timeout = setTimeout(() => {
      controller.abort()
      settle(token, { ok: false, error: 'watch request timed out' })
    }, requestTimeoutMs)
    inFlight = flight
    transport.post('start', { clientId, targetId: target }, controller.signal).then(
      (reply) => settle(token, reply),
      (err) => settle(token, { ok: false, error: errorMessage(err) }),
    )
  }

  function settle(token: number, reply: WatchLeaseReply) {
    if (disposed) return
    // 晚到的响应（已超时/已 abort/已被新请求顶替）一律丢弃：token 对不上就不是我们的。
    if (!inFlight || inFlight.token !== token) return
    if (inFlight.timeout !== undefined) clearTimeout(inFlight.timeout)
    const kind = inFlight.kind
    const target = inFlight.target
    inFlight = null
    if (reply && reply.ok !== false) {
      clearRetry()
      heldTarget = (typeof reply.targetId === 'string' && reply.targetId) || target
      failed = false
      retryIndex = 0
      options.onStatus(reply)
      // 普通续约不触发 onAcquired：那会把停更基线每 5 秒重置一次，黄条永远不亮。
      if (kind !== 'renew') options.onAcquired(reply, heldTarget, kind === 'reconnect' ? 'reconnect' : 'acquire')
      ensureRenew()
      return
    }
    clearRenew()
    heldTarget = null
    const message = (reply && typeof reply.error === 'string' && reply.error) || 'watch request failed'
    const willRetry = options.visible() && desiredTarget != null && retryIndex < retryDelaysMs.length
    options.onError(message, { willRetry })
    if (willRetry) {
      const delay = retryDelaysMs[retryIndex]
      retryIndex += 1
      clearRetry()
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (disposed) return
        if (!options.visible() || !options.supported() || desiredTarget == null) return
        issue('acquire', desiredTarget)
      }, delay)
    } else {
      // 退避用完：进入 failed，保留错误，等 reconnect()/目标变化/重新可见再试。
      failed = true
    }
  }

  function sync(raw: string | null | undefined) {
    if (disposed) return
    cancelStop()
    const t = normalizeTarget(raw)
    if (!t || !options.visible() || !options.supported()) return
    if (heldTarget === t) {
      ensureRenew()
      return
    }
    if (inFlight && inFlight.target === t) return
    if (retryTimer != null && desiredTarget === t) return
    // 新意图（目标变化或失败态后再 sync）重置退避梯：latch 不应把一次 sync 也挡死。
    if (desiredTarget !== t || failed) {
      retryIndex = 0
      failed = false
      // 旧目标留下的重试定时器必须一起取消：否则它稍后会为当前目标再发一次 acquire，
      // 既重复请求，又会占住 inFlight 把下一次续约挡掉（issue #55 复核）。
      clearRetry()
    }
    desiredTarget = t
    if (inFlight) abortInFlight()
    issue('acquire', t)
  }

  function reconnect(raw: string | null | undefined) {
    if (disposed) return
    cancelStop()
    const t = normalizeTarget(raw)
    if (!t || !options.visible() || !options.supported()) return
    clearRetry()
    clearRenew()
    abortInFlight()
    failed = false
    retryIndex = 0
    desiredTarget = t
    heldTarget = null
    issue('reconnect', t)
  }

  function deactivate(immediate?: boolean) {
    if (disposed) return
    clearRetry()
    clearRenew()
    abortInFlight()
    heldTarget = null
    desiredTarget = null
    failed = false
    retryIndex = 0
    if (immediate) {
      sendStop()
      return
    }
    cancelStop()
    stopTimer = setTimeout(() => {
      stopTimer = null
      sendStop()
    }, stopGraceMs)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearRetry()
    clearRenew()
    cancelStop()
    abortInFlight()
    heldTarget = null
    desiredTarget = null
    sendStop()
  }

  return { sync, reconnect, deactivate, dispose }
}
