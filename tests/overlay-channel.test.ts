// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest'
import { OverlayChannel } from '../src/worker/overlay-channel.ts'
import { OVERLAY_BINDING, OVERLAY_ID_BALL, OVERLAY_ID_PANEL, OVERLAY_ID_STYLE } from '../src/worker/overlay-ui.ts'

interface Rec { targetId: string; method: string; params: any }

function makeWorld() {
  const calls: Rec[] = []
  const handlers = new Map<string, Set<(params: any, sessionId: string) => void>>()
  const sessions = {
    async ensure(targetId: string) { return { sessionId: 'sess-' + targetId } },
    get(targetId: string) { return targetId.startsWith('T') ? { sessionId: 'sess-' + targetId } : null },
    async call(targetId: string, method: string, params?: any) {
      calls.push({ targetId, method, params })
      if (method === 'Runtime.evaluate') {
        new Function(params.expression)()
        return { result: { value: undefined } }
      }
      if (method === 'Runtime.addBinding') return {}
      return {}
    },
  }
  const cdp = {
    on(event: string, handler: (params: any, sessionId: string) => void) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(handler)
      return () => handlers.get(event)!.delete(handler)
    },
  }
  function emit(event: string, params: any, sessionId: string) {
    for (const h of handlers.get(event) ?? []) h(params, sessionId)
  }
  return { calls, sessions, cdp, emit }
}

function binding(emit: ReturnType<typeof makeWorld>['emit'], sessionId: string, payload: unknown, name = OVERLAY_BINDING) {
  emit('Runtime.bindingCalled', { name, payload: typeof payload === 'string' ? payload : JSON.stringify(payload) }, sessionId)
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.querySelectorAll('#' + OVERLAY_ID_BALL + ', #' + OVERLAY_ID_PANEL + ', #' + OVERLAY_ID_STYLE).forEach((el) => el.remove())
  delete (window as any).__dshOverlay
})

describe('OverlayChannel attach', () => {
  it('injects on the resident connection: enable + addBinding + evaluate, state ready', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    const st = await ch.attach('T1', { quote: 'Quote' }, { recording: false })
    expect(st.enabled).toBe(true)
    expect(st.targetId).toBe('T1')
    expect(st.code).toBe('ready')
    expect(st.ui).toEqual({ recording: false, steps: 0, hasTrace: false })
    expect(w.calls.map((c) => c.method)).toEqual(['Runtime.enable', 'Runtime.addBinding', 'Runtime.evaluate'])
    expect(w.calls[1].params).toEqual({ name: OVERLAY_BINDING })
    expect(document.querySelectorAll('#' + OVERLAY_ID_BALL).length).toBe(1)
  })

  it('refuses an empty target without touching the page', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    const st = await ch.attach('')
    expect(st.enabled).toBe(false)
    expect(st.code).toBe('target-required')
    expect(w.calls.length).toBe(0)
  })

  it('is idempotent: a second attach to the same target updates in place', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    await ch.attach('T1', { record: 'Rec' }, { recording: true, steps: 3 })
    expect(document.querySelectorAll('#' + OVERLAY_ID_BALL).length).toBe(1)
    expect(document.querySelectorAll('#' + OVERLAY_ID_PANEL).length).toBe(1)
    expect(document.querySelectorAll('#' + OVERLAY_ID_STYLE).length).toBe(1)
    expect(ch.state().ui.steps).toBe(3)
  })

  it('reports a show failure as a structured state, never enabled', async () => {
    const calls: string[] = []
    const w = makeWorld()
    const bad = {
      ...w.sessions,
      async call(_t: string, method: string) {
        calls.push(method)
        if (method === 'Runtime.addBinding') throw Object.assign(new Error('no binding'), { code: 'binding-failed' })
        return {}
      },
    }
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: bad as any })
    const st = await ch.attach('T1')
    expect(st.enabled).toBe(false)
    expect(st.code).toBe('binding-failed')
    expect(st.message).toContain('no binding')
  })
})

describe('OverlayChannel actions', () => {
  it('records a strictly parsed action with a monotonic seq and fires onAction', async () => {
    const w = makeWorld()
    const seen: Array<[string, number]> = []
    let t = 100
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any, now: () => t, onAction: (a, s) => seen.push([a, s]) })
    await ch.attach('T1')
    binding(w.emit, 'sess-T1', { action: 'quote' })
    expect(ch.state()).toMatchObject({ seq: 1, action: 'quote', at: 100 })
    t = 200
    binding(w.emit, 'sess-T1', { action: 'record' })
    binding(w.emit, 'sess-T1', { action: 'send' })
    expect(ch.state()).toMatchObject({ seq: 3, action: 'send', at: 200 })
    expect(seen).toEqual([['quote', 1], ['record', 2], ['send', 3]])
  })

  it('ignores other sessions, other bindings, and events while disabled', async () => {
    const w = makeWorld()
    const errors: string[] = []
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any, onError: (c) => errors.push(c) })
    binding(w.emit, 'sess-T1', { action: 'quote' }) // disabled
    await ch.attach('T1')
    binding(w.emit, 'sess-T2', { action: 'quote' })
    binding(w.emit, 'sess-T1', { action: 'quote' }, '__dshPickAction')
    expect(ch.state().seq).toBe(0)
    expect(ch.state().action).toBeNull()
    expect(errors).toEqual([])
  })

  it('rejects malformed payloads through onError without advancing seq', async () => {
    const w = makeWorld()
    const errors: string[] = []
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any, onError: (c) => errors.push(c) })
    await ch.attach('T1')
    binding(w.emit, 'sess-T1', 'not json')
    binding(w.emit, 'sess-T1', { action: 'bogus' })
    binding(w.emit, 'sess-T1', { action: 'quote', extra: 1 })
    expect(ch.state().seq).toBe(0)
    expect(errors).toEqual(['bad-payload', 'bad-action', 'bad-shape'])
  })
})

describe('OverlayChannel lifecycle', () => {
  it('update() re-renders state without re-arming the binding', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1', { recording: 'REC' }, { recording: false })
    w.calls.length = 0
    const st = await ch.update(undefined, { recording: true, steps: 5, hasTrace: true })
    expect(st.ui).toEqual({ recording: true, steps: 5, hasTrace: true })
    expect(w.calls.map((c) => c.method)).toEqual(['Runtime.evaluate'])
  })

  it('switching target removes from the old target and injects into the new one', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    w.calls.length = 0
    const st = await ch.attach('T2', undefined, { recording: false })
    expect(st.targetId).toBe('T2')
    expect(w.calls.filter((c) => c.method === 'Runtime.evaluate').map((c) => c.targetId)).toEqual(['T1', 'T2'])
    expect(w.calls.some((c) => c.targetId === 'T1' && c.params.expression.includes('__dsh-overlay-style'))).toBe(true)
  })

  it('retarget is a no-op when disabled and moves the overlay when enabled', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    expect((await ch.retarget('T2')).enabled).toBe(false)
    await ch.attach('T1')
    const st = await ch.retarget('T2')
    expect(st.enabled).toBe(true)
    expect(st.targetId).toBe('T2')
    expect((await ch.retarget('T2')).targetId).toBe('T2')
  })

  it('suspend removes all three ids; resume re-injects on the same target', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    await ch.suspend()
    expect(ch.isSuspended()).toBe(true)
    expect(ch.state().enabled).toBe(false)
    expect(ch.state().code).toBe('suspended')
    expect(document.getElementById(OVERLAY_ID_BALL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_PANEL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_STYLE)).toBeNull()
    const st = await ch.resume()
    expect(st.enabled).toBe(true)
    expect(st.targetId).toBe('T1')
    expect(document.getElementById(OVERLAY_ID_BALL)).not.toBeNull()
  })

  it('detach strips the DOM and resets state; repeated detach is safe', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    const st = await ch.detach()
    expect(st).toMatchObject({ enabled: false, targetId: '', code: 'idle' })
    expect(document.getElementById(OVERLAY_ID_BALL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_PANEL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_STYLE)).toBeNull()
    expect((await ch.detach()).enabled).toBe(false)
  })

  it('detach on a vanished target still resets without throwing', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    w.calls.length = 0
    w.sessions.get = () => null
    const st = await ch.detach()
    expect(st.enabled).toBe(false)
    expect(w.calls.length).toBe(0)
  })

  it('dispose drops the binding subscription', async () => {
    const w = makeWorld()
    const ch = new OverlayChannel({ cdp: w.cdp as any, sessions: w.sessions as any })
    await ch.attach('T1')
    ch.dispose()
    binding(w.emit, 'sess-T1', { action: 'quote' })
    expect(ch.state().seq).toBe(0)
  })
})
