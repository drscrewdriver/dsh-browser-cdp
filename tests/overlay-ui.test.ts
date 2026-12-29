// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest'
import {
  OVERLAY_BINDING,
  OVERLAY_ID_BALL,
  OVERLAY_ID_PANEL,
  OVERLAY_ID_STYLE,
  OVERLAY_ACTIONS,
  overlayExpression,
  overlayRemoveExpression,
  showOverlay,
  updateOverlay,
  removeOverlay,
  parseOverlayAction,
  type OverlayUiLabels,
} from '../src/worker/overlay-ui.ts'

function makeCall(opts: { failEval?: boolean } = {}) {
  const calls: Array<{ method: string; params: any; options: any }> = []
  const call = (async (method: string, params: any, options: any) => {
    calls.push({ method, params, options })
    if (method === 'Runtime.evaluate') {
      if (opts.failEval) return { exceptionDetails: { text: 'boom' } }
      // Run the page-side program against the jsdom document.
      new Function(params.expression)()
      return { result: { value: undefined } }
    }
    return {}
  }) as any
  return { call, calls }
}

function run(expr: string): void {
  new Function(expr)()
}

function fire(el: Element, type: string, init: Record<string, unknown> = {}): void {
  const ev = new window.Event(type, { bubbles: true, cancelable: true })
  for (const [k, v] of Object.entries(init)) Object.defineProperty(ev, k, { value: v })
  el.dispatchEvent(ev)
}

beforeEach(() => {
  run(overlayRemoveExpression())
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  delete (window as any).__dshOverlayAction
  delete (window as any).__dshOverlay
  window.localStorage.clear()
})

describe('overlay-ui: injection via PageCall', () => {
  it('arms Runtime.enable + Runtime.addBinding, then evaluates the IIFE', async () => {
    const { call, calls } = makeCall()
    const res = await showOverlay(call, 'S1', { quote: 'Quote' }, { recording: false, steps: 0 })
    expect(res).toEqual({ ok: true, code: 'ok', message: '' })
    expect(calls.map((c) => c.method)).toEqual(['Runtime.enable', 'Runtime.addBinding', 'Runtime.evaluate'])
    expect(calls[1].params).toEqual({ name: OVERLAY_BINDING })
    expect(calls[2].options.sessionId).toBe('S1')
    expect(calls[2].params.returnByValue).toBe(true)
  })

  it('reports a Runtime.evaluate exception as a structured failure', async () => {
    const { call } = makeCall({ failEval: true })
    const res = await showOverlay(call, 'S1')
    expect(res.ok).toBe(false)
    expect(res.code).toBe('ui-eval-failed')
    expect(res.message).toContain('boom')
  })

  it('reports a binding failure and never evaluates', async () => {
    const calls: string[] = []
    const call = (async (method: string) => {
      calls.push(method)
      if (method === 'Runtime.addBinding') throw Object.assign(new Error('nope'), { code: 'binding-failed' })
      return {}
    }) as any
    const res = await showOverlay(call, 'S1')
    expect(res.ok).toBe(false)
    expect(res.code).toBe('binding-failed')
    expect(calls).toEqual(['Runtime.enable', 'Runtime.addBinding'])
  })
})

describe('overlay-ui: page program', () => {
  it('renders exactly one ball, panel and style; re-running is idempotent', () => {
    run(overlayExpression({ quote: 'Quote', record: 'Rec', stop: 'Stop', send: 'Send', idle: 'IDLE' }, {}))
    run(overlayExpression({ quote: 'Quote2' }, { recording: true, steps: 4 }))
    expect(document.querySelectorAll('#' + OVERLAY_ID_BALL).length).toBe(1)
    expect(document.querySelectorAll('#' + OVERLAY_ID_PANEL).length).toBe(1)
    expect(document.querySelectorAll('#' + OVERLAY_ID_STYLE).length).toBe(1)
    expect(document.getElementById(OVERLAY_ID_BALL)!.textContent).toBe('◉')
  })

  it('applies localized labels and the idle/recording status line', () => {
    const labels: OverlayUiLabels = { quote: 'Quote', record: 'Record', stop: 'Stop rec', send: 'Send it', idle: '○ idle', recording: '● rec', steps: ' steps' }
    run(overlayExpression(labels, { recording: false, steps: 0, hasTrace: false }))
    const panel = document.getElementById(OVERLAY_ID_PANEL)!
    const btn = (act: string) => panel.querySelector('button[data-act="' + act + '"]') as HTMLButtonElement
    expect(btn('quote').textContent).toBe('Quote')
    expect(btn('record').textContent).toBe('Record')
    expect(btn('send').textContent).toBe('Send it')
    expect(btn('send').style.display).toBe('none')
    expect(panel.querySelector('.dsh-ov-status')!.textContent).toBe('○ idle')

    run(overlayExpression(labels, { recording: true, steps: 7, hasTrace: true }))
    expect(btn('record').textContent).toBe('Stop rec')
    expect(btn('send').style.display).toBe('')
    expect(panel.querySelector('.dsh-ov-status')!.textContent).toBe('● rec · 7 steps')
  })

  it('falls back to built-in labels when none are supplied', () => {
    run(overlayExpression(undefined, undefined))
    const panel = document.getElementById(OVERLAY_ID_PANEL)!
    expect(panel.querySelector('button[data-act="quote"]')!.textContent).toBe('引用')
    expect(panel.querySelector('.dsh-ov-status')!.textContent).toBe('○ 空闲')
  })

  it('reports quote / record / send through the dedicated binding', () => {
    const seen: string[] = []
    ;(window as any)[OVERLAY_BINDING] = (payload: string) => { seen.push(payload) }
    run(overlayExpression())
    const panel = document.getElementById(OVERLAY_ID_PANEL)!
    for (const act of OVERLAY_ACTIONS) {
      ;(panel.querySelector('button[data-act="' + act + '"]') as HTMLButtonElement).click()
    }
    expect(seen).toEqual(['{"action":"quote"}', '{"action":"record"}', '{"action":"send"}'])
  })

  it('toggles the panel on a click (no drag) and drags the ball with position persisted', () => {
    window.localStorage.setItem('__dsh-overlay-pos', JSON.stringify({ left: 300, top: 200 }))
    run(overlayExpression())
    const ball = document.getElementById(OVERLAY_ID_BALL) as HTMLElement
    const panel = document.getElementById(OVERLAY_ID_PANEL) as HTMLElement
    expect(panel.style.display).toBe('none')
    expect(ball.style.left).toBe('300px')

    // jsdom has no PointerEvent: a plain Event carrying the fields we read works.
    fire(ball, 'pointerdown', { clientX: 310, clientY: 210, pointerId: 1 })
    fire(ball, 'pointermove', { clientX: 340, clientY: 240, pointerId: 1 })
    fire(ball, 'pointerup', { clientX: 340, clientY: 240, pointerId: 1 })
    expect(ball.style.left).toBe('330px')
    expect(ball.style.top).toBe('230px')
    // A drag must not toggle the panel.
    expect(panel.style.display).toBe('none')
    expect(JSON.parse(window.localStorage.getItem('__dsh-overlay-pos') || 'null')).toEqual({ left: 330, top: 230 })

    fire(ball, 'pointerdown', { clientX: 340, clientY: 240, pointerId: 1 })
    fire(ball, 'pointerup', { clientX: 340, clientY: 240, pointerId: 1 })
    expect(panel.style.display).toBe('flex')
    fire(ball, 'pointerdown', { clientX: 340, clientY: 240, pointerId: 1 })
    fire(ball, 'pointerup', { clientX: 340, clientY: 240, pointerId: 1 })
    expect(panel.style.display).toBe('none')
  })

  it('restores a saved position on inject (same-session memory)', () => {
    window.localStorage.setItem('__dsh-overlay-pos', JSON.stringify({ left: 55, top: 66 }))
    run(overlayExpression())
    const ball = document.getElementById(OVERLAY_ID_BALL) as HTMLElement
    expect(ball.style.left).toBe('55px')
    expect(ball.style.top).toBe('66px')
  })

  it('updateOverlay re-renders without re-arming the binding', async () => {
    const { call, calls } = makeCall()
    await showOverlay(call, 'S1', { quote: 'Q' }, { recording: false })
    const res = await updateOverlay(call, 'S1', { quote: 'Q' }, { recording: true, steps: 2 })
    expect(res.ok).toBe(true)
    expect(calls.map((c) => c.method)).toEqual(['Runtime.enable', 'Runtime.addBinding', 'Runtime.evaluate', 'Runtime.evaluate'])
    expect(document.querySelectorAll('#' + OVERLAY_ID_BALL).length).toBe(1)
  })

  it('removeOverlay clears all three ids and the controller, and is idempotent', async () => {
    const { call } = makeCall()
    await showOverlay(call, 'S1')
    expect(document.getElementById(OVERLAY_ID_BALL)).not.toBeNull()
    expect(document.getElementById(OVERLAY_ID_PANEL)).not.toBeNull()
    expect(document.getElementById(OVERLAY_ID_STYLE)).not.toBeNull()
    const res = await removeOverlay(call, 'S1')
    expect(res.ok).toBe(true)
    expect(document.getElementById(OVERLAY_ID_BALL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_PANEL)).toBeNull()
    expect(document.getElementById(OVERLAY_ID_STYLE)).toBeNull()
    expect((window as any).__dshOverlay).toBeUndefined()
    expect((await removeOverlay(call, 'S1')).ok).toBe(true)
  })

  it('remove expression only names the three overlay ids', () => {
    const expr = overlayRemoveExpression()
    expect(expr).toContain('__dsh-overlay-ball')
    expect(expr).toContain('__dsh-overlay-panel')
    expect(expr).toContain('__dsh-overlay-style')
    expect(expr).not.toContain('__dsh-pick')
  })
})

describe('overlay-ui: parseOverlayAction is strict', () => {
  it('accepts exactly the three known actions', () => {
    expect(parseOverlayAction('{"action":"quote"}')).toEqual({ ok: true, action: 'quote' })
    expect(parseOverlayAction('{"action":"record"}')).toEqual({ ok: true, action: 'record' })
    expect(parseOverlayAction('{"action":"send"}')).toEqual({ ok: true, action: 'send' })
  })

  it.each([
    ['not json', 'bad-payload'],
    ['', 'bad-payload'],
    ['null', 'bad-payload'],
    ['[]', 'bad-payload'],
    ['"quote"', 'bad-payload'],
    ['123', 'bad-payload'],
    ['{}', 'bad-shape'],
    ['{"action":"quote","extra":1}', 'bad-shape'],
    ['{"action":"bogus"}', 'bad-action'],
    ['{"action":1}', 'bad-action'],
    ['{"action":null}', 'bad-action'],
    ['{"action":"QUOTE"}', 'bad-action'],
  ])('rejects %s with %s', (payload, code) => {
    const res = parseOverlayAction(payload)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe(code)
  })

  it('fuzz: never throws on arbitrary strings', () => {
    for (const s of ['{', '}', '[]', '{"action":', '\u0000', '{"action":"quote" ', '{"ACTION":"quote"}']) {
      expect(() => parseOverlayAction(s)).not.toThrow()
    }
  })
})
