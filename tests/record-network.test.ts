import { describe, expect, it } from 'vitest'
import { startNetworkCapture, type NetworkCdpClient, type NetworkConn } from '../src/record/record-network.ts'
import type { RequestEntry } from '../src/record/record-trace.ts'

interface FakeClient extends NetworkCdpClient {
  calls: Array<{ method: string; params: unknown; sessionId?: string }>
  emit(method: string, params: unknown, sessionId?: string): void
  listenerCount(method: string): number
}

function fakeClient(over: {
  attach?: (params: unknown) => unknown
  enableError?: Error
} = {}): FakeClient {
  const calls: Array<{ method: string; params: unknown; sessionId?: string }> = []
  const handlers = new Map<string, Set<(params: unknown, sessionId?: string) => void>>()
  const fake: FakeClient = {
    calls,
    call: async (method, params, sessionId) => {
      calls.push({ method, params, sessionId })
      if (method === 'Target.attachToTarget') return over.attach ? over.attach(params) : { sessionId: 'S1' }
      if (method === 'Network.enable' && over.enableError) throw over.enableError
      return {}
    },
    on: (method, handler) => {
      if (!handlers.has(method)) handlers.set(method, new Set())
      handlers.get(method)!.add(handler)
      return () => { handlers.get(method)?.delete(handler) }
    },
    emit: (method, params, sessionId) => {
      for (const handler of [...(handlers.get(method) ?? [])]) handler(params, sessionId)
    },
    listenerCount: (method) => handlers.get(method)?.size ?? 0,
  }
  return fake
}

function harness(over: { targetId?: string; cap?: number; attach?: (p: unknown) => unknown; enableError?: Error; wsUrl?: string } = {}) {
  const client = fakeClient(over)
  const events: { connects: string[]; closes: number; requests: RequestEntry[]; responses: RequestEntry[] } = { connects: [], closes: 0, requests: [], responses: [] }
  const connect = async (wsUrl: string): Promise<NetworkConn> => {
    events.connects.push(wsUrl)
    return { client, close: () => { events.closes += 1 } }
  }
  const run = (extra: { resolveEndpoint?: () => Promise<string | null> } = {}) => startNetworkCapture({
    targetId: over.targetId ?? 'T1',
    wsUrl: over.wsUrl ?? 'ws://127.0.0.1:9222/devtools/browser/abc',
    connect,
    now: () => 5000,
    ...(over.cap !== undefined ? { cap: over.cap } : {}),
    onRequest: (entry) => events.requests.push({ ...entry }),
    onResponse: (entry) => events.responses.push({ ...entry }),
    ...(extra.resolveEndpoint ? { resolveEndpoint: extra.resolveEndpoint } : {}),
  })
  return { client, events, run }
}

describe('startNetworkCapture', () => {
  it('requires a targetId before touching any connection', async () => {
    const { events, run } = harness({ targetId: '' })
    const res = await run()
    expect(res).toMatchObject({ ok: false, code: 'target-required' })
    expect(events.connects).toHaveLength(0)
  })

  it('reports no-endpoint when the resolver has nothing to attach to', async () => {
    const { run } = harness({ wsUrl: '' })
    const res = await run({ resolveEndpoint: async () => null })
    expect(res).toMatchObject({ ok: false, code: 'no-endpoint' })
  })

  it('connects, attaches with flatten:true, enables Network on that session and subscribes to three events', async () => {
    const { client, events, run } = harness()
    const res = await run()
    expect(res.ok).toBe(true)
    expect(events.connects).toEqual(['ws://127.0.0.1:9222/devtools/browser/abc'])
    expect(client.calls).toEqual([
      { method: 'Target.attachToTarget', params: { targetId: 'T1', flatten: true }, sessionId: undefined },
      { method: 'Network.enable', params: {}, sessionId: 'S1' },
    ])
    expect(client.listenerCount('Network.requestWillBeSent')).toBe(1)
    expect(client.listenerCount('Network.responseReceived')).toBe(1)
    expect(client.listenerCount('Network.loadingFailed')).toBe(1)
    if (res.ok) await res.handle.stop()
  })

  it('resolves the endpoint through resolveEndpoint when no wsUrl is given', async () => {
    const { events, run } = harness({ wsUrl: '' })
    const res = await run({ resolveEndpoint: async () => 'ws://127.0.0.1:9333/devtools/browser/xyz' })
    expect(res.ok).toBe(true)
    expect(events.connects).toEqual(['ws://127.0.0.1:9333/devtools/browser/xyz'])
  })

  it('turns connect / attach / enable failures into structured codes and closes what it opened', async () => {
    const connectFail = await startNetworkCapture({
      targetId: 'T1', wsUrl: 'ws://x', connect: async () => { throw new Error('refused') },
    })
    expect(connectFail).toMatchObject({ ok: false, code: 'connect-failed' })

    const attachHarness = harness({ attach: () => ({}) })
    const attachFail = await attachHarness.run()
    expect(attachFail).toMatchObject({ ok: false, code: 'attach-failed' })
    expect(attachHarness.events.closes).toBe(1)

    const enableHarness = harness({ enableError: new Error('domain unavailable') })
    const enableFail = await enableHarness.run()
    expect(enableFail).toMatchObject({ ok: false, code: 'enable-failed' })
    expect(enableHarness.events.closes).toBe(1)
  })
})

describe('network event buffering', () => {
  it('buffers requestWillBeSent from its own session only and redacts the URL', async () => {
    const { client, events, run } = harness()
    const res = await run()
    if (!res.ok) throw new Error('expected start')
    const CANARY = 'CANARY-net-token'
    client.emit('Network.requestWillBeSent', { requestId: 'r1', request: { method: 'GET', url: `https://example.com/a?token=${CANARY}&page=1` }, documentURL: `https://example.com/?sid=${CANARY}` }, 'S1')
    client.emit('Network.requestWillBeSent', { requestId: 'r2', request: { method: 'GET', url: 'https://other-session.example/' } }, 'OTHER')
    const state = res.handle.state()
    expect(state.requests).toHaveLength(1)
    expect(state.requests[0]).toEqual({ step_id: null, method: 'GET', url: 'https://example.com/a?token=REDACTED&page=1', status: null, frame: 'https://example.com/?sid=REDACTED', at: 5000 })
    expect(JSON.stringify(state)).not.toContain(CANARY)
    expect(events.requests).toHaveLength(1)
  })

  it('updates the status from responseReceived and keeps failed requests with null status', async () => {
    const { client, events, run } = harness()
    const res = await run()
    if (!res.ok) throw new Error('expected start')
    client.emit('Network.requestWillBeSent', { requestId: 'r1', request: { method: 'POST', url: 'https://example.com/api' } }, 'S1')
    client.emit('Network.responseReceived', { requestId: 'r1', response: { status: 201 } }, 'S1')
    client.emit('Network.requestWillBeSent', { requestId: 'r2', request: { method: 'GET', url: 'https://example.com/broken' } }, 'S1')
    client.emit('Network.loadingFailed', { requestId: 'r2', errorText: 'net::ERR_FAILED' }, 'S1')
    client.emit('Network.loadingFailed', { requestId: 'unknown', errorText: 'net::ERR_FAILED' }, 'S1')
    const state = res.handle.state()
    expect(state.requests.map((r) => [r.url, r.status])).toEqual([['https://example.com/api', 201], ['https://example.com/broken', null]])
    expect(events.responses).toHaveLength(1)
    expect(events.responses[0]!.status).toBe(201)
  })

  it('caps the buffer and counts dropped requests', async () => {
    const { client, run } = harness({ cap: 2 })
    const res = await run()
    if (!res.ok) throw new Error('expected start')
    for (let i = 0; i < 5; i++) {
      client.emit('Network.requestWillBeSent', { requestId: `r${i}`, request: { method: 'GET', url: `https://example.com/${i}` } }, 'S1')
    }
    const state = res.handle.state()
    expect(state.requests.map((r) => r.url)).toEqual(['https://example.com/0', 'https://example.com/1'])
    expect(state.dropped).toBe(3)
  })

  it('ignores empty URLs', async () => {
    const { client, run } = harness()
    const res = await run()
    if (!res.ok) throw new Error('expected start')
    client.emit('Network.requestWillBeSent', { requestId: 'r1', request: { method: 'GET', url: '' } }, 'S1')
    expect(res.handle.state().requests).toHaveLength(0)
  })
})

describe('stop', () => {
  it('unsubscribes, disables Network on the session, closes once, and ignores later events', async () => {
    const { client, events, run } = harness()
    const res = await run()
    if (!res.ok) throw new Error('expected start')
    await res.handle.stop()
    expect(client.listenerCount('Network.requestWillBeSent')).toBe(0)
    expect(client.listenerCount('Network.responseReceived')).toBe(0)
    expect(client.listenerCount('Network.loadingFailed')).toBe(0)
    expect(client.calls.at(-1)).toEqual({ method: 'Network.disable', params: {}, sessionId: 'S1' })
    expect(events.closes).toBe(1)
    expect(res.handle.state().active).toBe(false)
    client.emit('Network.requestWillBeSent', { requestId: 'r9', request: { method: 'GET', url: 'https://late.example/' } }, 'S1')
    expect(res.handle.state().requests).toHaveLength(0)
    await res.handle.stop()
    expect(events.closes).toBe(1)
  })

  it('still closes the connection when Network.disable fails', async () => {
    const client = fakeClient()
    client.call = async (method, params, sessionId) => {
      client.calls.push({ method, params, sessionId })
      if (method === 'Target.attachToTarget') return { sessionId: 'S1' }
      if (method === 'Network.disable') throw new Error('gone')
      return {}
    }
    let closes = 0
    const res = await startNetworkCapture({ targetId: 'T1', wsUrl: 'ws://x', connect: async () => ({ client, close: () => { closes += 1 } }) })
    if (!res.ok) throw new Error('expected start')
    await expect(res.handle.stop()).resolves.toBeUndefined()
    expect(closes).toBe(1)
  })
})
