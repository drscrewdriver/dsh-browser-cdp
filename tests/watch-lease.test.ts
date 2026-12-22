import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWatchLease, WATCH_DEFAULTS, type WatchLease, type WatchLeaseOptions, type WatchLeaseReply, type WatchTransport } from '../src/client/watch-lease.ts'

// 浮窗观察租约的状态机。每一条都对应一个真实故障：黄条闪动（续约丢失）、重连假装成功
// （只重开 SSE 不重新拿租约）、挂死的端口拖死整个面板（无超时单飞）、永久 latch（无界退避）。
// 传输层是手写的可控 Promise：什么时候回、回什么、回不回，全由用例决定。

interface Call {
  kind: string
  body: Record<string, unknown>
  signal?: AbortSignal
  settled: boolean
  resolve(reply: WatchLeaseReply): void
  reject(err: unknown): void
}

function makeTransport() {
  const calls: Call[] = []
  const transport: WatchTransport = {
    post(kind, body, signal) {
      return new Promise<WatchLeaseReply>((resolve, reject) => {
        calls.push({ kind, body, signal, settled: false, resolve, reject })
      })
    },
  }
  const api = {
    calls,
    transport,
    of(kind: string) {
      return calls.filter((c) => c.kind === kind)
    },
    last(kind: string): Call | undefined {
      const list = api.of(kind)
      return list[list.length - 1]
    },
    settle(call: Call | undefined, reply: WatchLeaseReply) {
      if (call && !call.settled) {
        call.settled = true
        call.resolve(reply)
      }
    },
    fail(call: Call | undefined, err: unknown) {
      if (call && !call.settled) {
        call.settled = true
        call.reject(err)
      }
    },
  }
  return api
}

let visible = true

function setup(overrides: Partial<WatchLeaseOptions> = {}) {
  const t = makeTransport()
  const events = {
    status: [] as WatchLeaseReply[],
    acquired: [] as Array<{ reply: WatchLeaseReply; targetId: string; kind: string }>,
    errors: [] as Array<{ message: string; willRetry: boolean }>,
  }
  const lease: WatchLease = createWatchLease({
    clientId: 'client-1',
    transport: t.transport,
    visible: () => visible,
    supported: () => true,
    onStatus: (reply) => {
      events.status.push(reply)
    },
    onAcquired: (reply, targetId, kind) => {
      events.acquired.push({ reply, targetId, kind })
    },
    onError: (message, info) => {
      events.errors.push({ message, willRetry: info.willRetry })
    },
    ...overrides,
  })
  return { lease, t, events }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  visible = true
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('watch lease — first start and renewal', () => {
  it('issues one start on first sync and acquires', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    expect(t.of('start')).toHaveLength(1)
    expect(t.last('start')!.body).toEqual({ clientId: 'client-1', targetId: 'tab-1' })
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    expect(events.status).toHaveLength(1)
    expect(events.acquired).toHaveLength(1)
    expect(events.acquired[0].kind).toBe('acquire')
    expect(events.acquired[0].targetId).toBe('tab-1')
  })

  it('renews on the renew interval without re-acquiring', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.renewEveryMs)
    expect(t.of('start')).toHaveLength(2)
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    expect(events.status).toHaveLength(2)
    expect(events.acquired).toHaveLength(1)
  })

  it('does not duplicate a start for the target it already holds', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    lease.sync('tab-1')
    expect(t.of('start')).toHaveLength(1)
  })

  it('sends nothing when hidden, unsupported, or without a target', async () => {
    visible = false
    const a = setup()
    a.lease.sync('tab-1')
    expect(a.t.calls).toHaveLength(0)
    visible = true
    const b = setup({ supported: () => false })
    b.lease.sync('tab-1')
    expect(b.t.calls).toHaveLength(0)
    const c = setup()
    c.lease.sync(null)
    c.lease.sync('')
    expect(c.t.calls).toHaveLength(0)
  })
})

describe('watch lease — reopen within the stop grace', () => {
  it('cancels the delayed stop when reopened within 1500ms', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    lease.deactivate()
    await vi.advanceTimersByTimeAsync(1000)
    expect(t.of('stop')).toHaveLength(0)
    lease.sync('tab-1')
    expect(t.of('start')).toHaveLength(2)
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.of('stop')).toHaveLength(0)
  })

  it('sends the stop after the grace when left deactivated', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    lease.deactivate()
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.stopGraceMs)
    expect(t.of('stop')).toHaveLength(1)
    expect(t.last('stop')!.body).toEqual({ clientId: 'client-1' })
  })

  it('deactivate(true) stops immediately', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    lease.deactivate(true)
    expect(t.of('stop')).toHaveLength(1)
  })
})

describe('watch lease — failure backoff', () => {
  it('retries with bounded backoff and then latches failed', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.fail(t.last('start'), new Error('network down'))
    await flush()
    expect(events.errors).toHaveLength(1)
    expect(events.errors[0].willRetry).toBe(true)
    let expected = 1
    for (const d of WATCH_DEFAULTS.retryDelaysMs) {
      await vi.advanceTimersByTimeAsync(d)
      expected += 1
      expect(t.of('start')).toHaveLength(expected)
      t.fail(t.last('start'), new Error('still down'))
      await flush()
    }
    expect(events.errors).toHaveLength(6)
    expect(events.errors[5].willRetry).toBe(false)
    await vi.advanceTimersByTimeAsync(60000)
    expect(t.of('start')).toHaveLength(6)
  })

  it('treats ok:false as failure and keeps the error message', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: false, error: 'boom' })
    await flush()
    expect(events.errors).toHaveLength(1)
    expect(events.errors[0].message).toBe('boom')
    expect(events.errors[0].willRetry).toBe(true)
  })
})

describe('watch lease — request timeout', () => {
  it('aborts and settles a hung request at the timeout, releasing single-flight', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    const first = t.last('start')!
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.requestTimeoutMs)
    expect(first.signal?.aborted).toBe(true)
    expect(events.errors).toHaveLength(1)
    expect(events.errors[0].message).toContain('timed out')
    expect(events.errors[0].willRetry).toBe(true)
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.retryDelaysMs[0])
    expect(t.of('start')).toHaveLength(2)
  })

  it('discards a late response from a timed-out request', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    const first = t.last('start')!
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.requestTimeoutMs)
    const statusAfterTimeout = events.status.length
    const acquiredAfterTimeout = events.acquired.length
    t.settle(first, { ok: true, targetId: 'tab-1' })
    await flush()
    expect(events.status).toHaveLength(statusAfterTimeout)
    expect(events.acquired).toHaveLength(acquiredAfterTimeout)
  })
})

describe('watch lease — explicit reconnect', () => {
  it('forces an immediate start and resets the retry ladder', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.fail(t.last('start'), new Error('down'))
    await flush()
    expect(events.errors).toHaveLength(1)
    lease.reconnect('tab-1')
    expect(t.of('start')).toHaveLength(2)
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    expect(events.acquired).toHaveLength(1)
    expect(events.acquired[0].kind).toBe('reconnect')
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.renewEveryMs)
    expect(t.of('start')).toHaveLength(3)
    t.fail(t.last('start'), new Error('down again'))
    await flush()
    expect(events.errors).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.retryDelaysMs[0])
    expect(t.of('start')).toHaveLength(4)
  })

  it('aborts an in-flight request when reconnecting', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    const first = t.last('start')!
    lease.reconnect('tab-1')
    expect(first.signal?.aborted).toBe(true)
    expect(t.of('start')).toHaveLength(2)
  })
})

describe('watch lease — target change', () => {
  it('resets the retry ladder and acquires the new target', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.fail(t.last('start'), new Error('down'))
    await flush()
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.retryDelaysMs[0])
    t.fail(t.last('start'), new Error('down'))
    await flush()
    expect(events.errors).toHaveLength(2)
    lease.sync('tab-2')
    expect(t.of('start')).toHaveLength(3)
    expect(t.last('start')!.body).toMatchObject({ targetId: 'tab-2' })
    t.settle(t.last('start'), { ok: true, targetId: 'tab-2' })
    await flush()
    expect(events.acquired).toHaveLength(1)
    // 梯已重置：下一次失败（经续约请求发出）应从 delay[0] 重试，而不是 delay[1]
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.renewEveryMs)
    expect(t.of('start')).toHaveLength(4)
    t.fail(t.last('start'), new Error('down'))
    await flush()
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.retryDelaysMs[0])
    expect(t.of('start')).toHaveLength(5)
  })

  it('aborts the old target request when the target changes mid-flight', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    const first = t.last('start')!
    lease.sync('tab-2')
    expect(first.signal?.aborted).toBe(true)
    expect(t.of('start')).toHaveLength(2)
    expect(t.last('start')!.body).toMatchObject({ targetId: 'tab-2' })
  })

  it('cancels the old target retry timer once the new target is acquired', async () => {
    const { lease, t, events } = setup()
    lease.sync('tab-1')
    t.fail(t.last('start'), new Error('down'))
    await flush()
    // tab-1 的退避梯里挂着一个 1000ms 的重试定时器；此刻切到 tab-2 并成功。
    lease.sync('tab-2')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-2' })
    await flush()
    expect(t.of('start')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.retryDelaysMs[0])
    // 旧重试定时器若没被清掉，会在 t=1000 多打一发 acquire（还会把续约挡在 inFlight 外）。
    expect(t.of('start')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(WATCH_DEFAULTS.renewEveryMs - WATCH_DEFAULTS.retryDelaysMs[0])
    expect(t.of('start')).toHaveLength(3)
    expect(t.last('start')!.body).toMatchObject({ targetId: 'tab-2' })
    expect(events.acquired).toHaveLength(1)
  })
})

describe('watch lease — dispose', () => {
  it('stops best-effort, silences timers, and ignores later syncs', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    t.settle(t.last('start'), { ok: true, targetId: 'tab-1' })
    await flush()
    lease.dispose()
    expect(t.of('stop')).toHaveLength(1)
    expect(t.last('stop')!.body).toEqual({ clientId: 'client-1' })
    await vi.advanceTimersByTimeAsync(60000)
    expect(t.of('start')).toHaveLength(1)
    lease.sync('tab-2')
    expect(t.of('start')).toHaveLength(1)
  })

  it('dispose aborts an in-flight request', async () => {
    const { lease, t } = setup()
    lease.sync('tab-1')
    const first = t.last('start')!
    lease.dispose()
    expect(first.signal?.aborted).toBe(true)
  })
})
