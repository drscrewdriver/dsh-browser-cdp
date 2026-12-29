// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * task_5_3/5_4/5_5 integration: worker OverlayChannel (binding event → state)
 * → client OverlayControl (state poll → action) → pick / record / draft.
 * Everything between the CDP binding and the panel is the real code; only the
 * browser, the recorder and the composer are small fakes.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { OverlayChannel } from '../src/worker/overlay-channel.ts'
import { OverlayControl } from '../src/client/overlay-control.ts'
import { OVERLAY_BINDING, OVERLAY_ID_BALL, OVERLAY_ID_PANEL, OVERLAY_ID_STYLE } from '../src/worker/overlay-ui.ts'

interface Rec { targetId: string; method: string; params: any }

function makeHarness() {
  const calls: Rec[] = []
  const handlers = new Map<string, Set<(params: any, sessionId: string) => void>>()
  const sessions = {
    async ensure(targetId: string) { return { sessionId: 'sess-' + targetId } },
    get(targetId: string) { return targetId ? { sessionId: 'sess-' + targetId } : null },
    async call(targetId: string, method: string, params?: any) {
      calls.push({ targetId, method, params })
      if (method === 'Runtime.evaluate' && params && typeof params.expression === 'string') {
        new Function(params.expression)()
      }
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
  const channel = new OverlayChannel({ cdp: cdp as any, sessions: sessions as any })
  const binding = (action: string) => {
    for (const h of handlers.get('Runtime.bindingCalled') ?? []) {
      h({ name: OVERLAY_BINDING, payload: JSON.stringify({ action }) }, 'sess-T1')
    }
  }
  const record = { state: 'idle' as 'idle' | 'recording', steps: 0 }
  const recordOps: string[] = []
  const postRecord = async (op: string) => {
    recordOps.push(op)
    if (op === 'start') {
      if (record.state === 'recording') return { ok: false, error: { code: 'already-recording', message: 'already' } }
      record.state = 'recording'
      record.steps = 0
      return { ok: true, value: { ok: true, id: 'rec-1', started_at: 'T0' } }
    }
    if (op === 'stop') {
      if (record.state !== 'recording') return { ok: false, error: { code: 'not-recording', message: 'idle' } }
      record.state = 'idle'
      return { ok: true, value: { ok: true, id: 'rec-1', path: 'C:/state/rec-1.json', steps: record.steps, requests: 0, requests_dropped: 0, duration_ms: 5 } }
    }
    return { ok: true, value: { ok: true, state: record.state, steps_so_far: record.steps } }
  }
  const quotes: string[] = []
  const drafts: string[] = []
  const errors: string[] = []
  const control = new OverlayControl({
    async fetchOverlay(method, body) {
      if (method === 'GET') return { ok: true, eligible: true, state: channel.state() }
      const b = body || {}
      if (b.enabled === true) {
        const state = await channel.attach(String(b.targetId), b.labels as any, { recording: b.recording === true, steps: Number(b.steps) || 0, hasTrace: b.hasTrace === true })
        return { ok: state.enabled, state }
      }
      if (b.enabled === false) return { ok: true, state: await channel.detach() }
      return { ok: true, state: await channel.update(b.labels as any, { recording: b.recording === true, steps: Number(b.steps) || 0, hasTrace: b.hasTrace === true }) }
    },
    postRecord,
    labels: () => ({ quote: 'Quote', record: 'Record', stop: 'Stop', send: 'Send', idle: '○ idle', recording: '● rec', steps: ' steps' }),
    onQuote: (tid) => { quotes.push(tid) },
    insertDraft: (text) => { drafts.push(text); return true },
    onError: (m) => { errors.push(m) },
  })
  return { channel, control, binding, record, recordOps, quotes, drafts, errors, calls }
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.querySelectorAll('#' + OVERLAY_ID_BALL + ', #' + OVERLAY_ID_PANEL + ', #' + OVERLAY_ID_STYLE).forEach((el) => el.remove())
})

describe('overlay integration: worker channel ↔ client control', () => {
  it('attach injects the real DOM; a binding action reaches the client and drives the real record flow', async () => {
    const h = makeHarness()
    await h.control.tick('T1', true)
    expect(h.channel.state()).toMatchObject({ enabled: true, targetId: 'T1' })
    const ball = document.getElementById(OVERLAY_ID_BALL)!
    expect(ball).not.toBeNull()
    expect(ball.getAttribute('title')).toBe('Record')

    // page button → bindingCalled → worker state
    h.binding('record')
    expect(h.channel.state()).toMatchObject({ seq: 1, action: 'record' })
    await h.control.tick('T1', true)
    expect(h.recordOps[0]).toBe('start')
    expect(h.recordOps.filter((op) => op === 'stop')).toEqual([])
    expect(h.control.view()).toMatchObject({ recording: true, steps: 0 })
    const status = () => document.querySelector('#' + OVERLAY_ID_PANEL + ' .dsh-ov-status')!.textContent
    expect(status()).toBe('● rec · 0 steps')

    // a recorded step shows up on the page through the status poll
    h.record.steps = 5
    await h.control.tick('T1', true)
    expect(status()).toBe('● rec · 5 steps')

    // stop → send button appears; "send" writes the summary into the draft
    h.binding('record')
    await h.control.tick('T1', true)
    expect(h.recordOps[0]).toBe('start')
    expect(h.recordOps[h.recordOps.length - 1]).toBe('stop')
    expect(h.recordOps.filter((op) => op === 'stop').length).toBe(1)
    expect(h.control.view()).toMatchObject({ recording: false, steps: 5, hasTrace: true })
    const sendBtn = document.querySelector('#' + OVERLAY_ID_PANEL + ' button[data-act="send"]') as HTMLButtonElement
    expect(sendBtn.style.display).toBe('')

    h.binding('send')
    await h.control.tick('T1', true)
    expect(h.drafts.length).toBe(1)
    expect(h.drafts[0]).toContain('[bcdp_record] rec-1')
    expect(h.drafts[0]).toContain('steps: 5')
    expect(h.drafts[0]).toContain('C:/state/rec-1.json')
    expect(h.errors).toEqual([])
  })

  it('quote reaches the client as a pick-enable on the same target', async () => {
    const h = makeHarness()
    await h.control.tick('T1', true)
    h.binding('quote')
    await h.control.tick('T1', true)
    expect(h.quotes).toEqual(['T1'])
    expect(h.control.view().enabled).toBe(true)
  })

  it('detach removes every injected trace (ball + panel + style)', async () => {
    const h = makeHarness()
    await h.control.tick('T1', true)
    expect(document.getElementById(OVERLAY_ID_BALL)).not.toBeNull()
    await h.control.sync(null, true)
    expect(document.getElementById(OVERLAY_ID_BALL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_PANEL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_STYLE)).toBeNull()
    expect(h.channel.state().enabled).toBe(false)
  })

  it('switch of active tab moves the single overlay to the new target', async () => {
    const h = makeHarness()
    await h.control.tick('T1', true)
    await h.control.tick('T2', true)
    expect(h.channel.state()).toMatchObject({ enabled: true, targetId: 'T2' })
    expect(document.querySelectorAll('#' + OVERLAY_ID_BALL).length).toBe(1)
    expect(h.channel.state().ui.recording).toBe(false)
  })
})
