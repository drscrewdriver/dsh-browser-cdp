/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest'
import { OverlayControl, summarizeTrace, type OverlayControlDeps, type Envelope } from '../src/client/overlay-control.ts'

const LABELS = { quote: 'Quote', record: 'Record', stop: 'Stop', send: 'Send', idle: '○ idle', recording: '● rec', steps: ' steps' }

interface World {
  eligible: boolean
  localMode: boolean
  overlay: { enabled: boolean; targetId: string; seq: number; events: Array<{ seq: number; action: string }>; ui: { recording: boolean; steps: number; hasTrace: boolean } }
  posts: Array<Record<string, any>>
  gets: number
  record: { state: 'idle' | 'recording'; steps: number; requests: number; path: string }
  recordOps: Array<[string, Record<string, unknown> | undefined]>
  failStart?: boolean
  getFails?: boolean
  quotes: string[]
  drafts: string[]
  errors: string[]
  control: OverlayControl
  emit(action: string): void
  setSteps(n: number): void
}

function makeWorld(): World {
  const w: World = {
    eligible: true,
    localMode: true,
    overlay: { enabled: false, targetId: '', seq: 0, events: [], ui: { recording: false, steps: 0, hasTrace: false } },
    posts: [],
    gets: 0,
    record: { state: 'idle', steps: 0, requests: 0, path: 'C:/state/record/rec-1.json' },
    recordOps: [],
    quotes: [],
    drafts: [],
    errors: [],
    control: null as any,
    emit(action: string) {
      w.overlay.seq += 1
      w.overlay.events.push({ seq: w.overlay.seq, action })
    },
    setSteps(n: number) { w.record.steps = n },
  }
  const deps: OverlayControlDeps = {
    async fetchOverlay(method, body) {
      if (method === 'GET') {
        w.gets += 1
        if (w.getFails) return null
        const ok = w.eligible && w.localMode
        return { ok: true, eligible: ok, state: ok ? JSON.parse(JSON.stringify(w.overlay)) : null }
      }
      w.posts.push(body || {})
      if (body?.enabled === true) {
        if (!w.eligible || !w.localMode) return { ok: false, code: 'backend-unsupported', error: 'overlay requires cdpMode=local' }
        w.overlay.enabled = true
        w.overlay.targetId = String(body.targetId || '')
        w.overlay.ui = { recording: body.recording === true, steps: Number(body.steps) || 0, hasTrace: body.hasTrace === true }
        return { ok: true, state: JSON.parse(JSON.stringify(w.overlay)) }
      }
      if (body?.enabled === false) {
        w.overlay.enabled = false
        w.overlay.targetId = ''
        return { ok: true, state: JSON.parse(JSON.stringify(w.overlay)) }
      }
      w.overlay.ui = { recording: body?.recording === true, steps: Number(body?.steps) || 0, hasTrace: body?.hasTrace === true }
      return { ok: true, state: JSON.parse(JSON.stringify(w.overlay)) }
    },
    async postRecord(op, args): Promise<Envelope> {
      w.recordOps.push([op, args])
      if (op === 'start') {
        if (w.failStart) return { ok: false, error: { code: 'already-recording', message: 'already running' } }
        if (w.record.state === 'recording') return { ok: false, error: { code: 'already-recording', message: 'already running' } }
        w.record.state = 'recording'
        w.record.steps = 0
        return { ok: true, value: { ok: true, id: 'rec-1', started_at: 'T0', capture_network: false, target_id: 'T1' } }
      }
      if (op === 'stop') {
        if (w.record.state !== 'recording') return { ok: false, error: { code: 'not-recording', message: 'no recording is running' } }
        w.record.state = 'idle'
        return { ok: true, value: { ok: true, id: 'rec-1', path: w.record.path, steps: w.record.steps, requests: w.record.requests, requests_dropped: 0, duration_ms: 42 } }
      }
      return { ok: true, value: { ok: true, state: w.record.state, steps_so_far: w.record.steps, requests_so_far: w.record.requests } }
    },
    labels: () => LABELS,
    onQuote: (tid) => { w.quotes.push(tid) },
    insertDraft: (text) => { w.drafts.push(text); return true },
    onError: (m) => { w.errors.push(m) },
  }
  w.control = new OverlayControl(deps)
  return w
}

let w: World
beforeEach(() => { w = makeWorld() })

describe('overlay control: attach / gate', () => {
  it('injects on the eligible active target with localized labels and current status', async () => {
    await w.control.tick('T1', true)
    expect(w.posts[0]).toMatchObject({ enabled: true, targetId: 'T1', labels: LABELS, recording: false, steps: 0, hasTrace: false })
    expect(w.control.view()).toMatchObject({ enabled: true, targetId: 'T1', ineligible: false })
    expect(w.overlay.enabled).toBe(true)
  })

  it('never injects and detaches when the channel is ineligible (non-cdp link)', async () => {
    await w.control.tick('T1', false)
    expect(w.posts).toEqual([])
    expect(w.control.view().enabled).toBe(false)
    await w.control.sync('T1', false)
    expect(w.posts).toEqual([])
  })

  it('host gate refusing backend-unsupported marks the control ineligible until reset', async () => {
    w.localMode = false
    const ok = await w.control.enable('T1')
    expect(ok).toBe(false)
    expect(w.control.view()).toMatchObject({ enabled: false, ineligible: true })
    expect(w.posts.length).toBe(1)
    // further ticks do not hammer the host
    await w.control.tick('T1', true)
    expect(w.posts.length).toBe(1)
    // mode switched back to local: next tick re-probes and re-enables
    w.localMode = true
    await w.control.tick('T1', true)
    expect(w.control.view()).toMatchObject({ enabled: true, targetId: 'T1', ineligible: false })
  })

  it('a GET reporting eligible:false flips the control off', async () => {
    await w.control.tick('T1', true)
    w.eligible = false
    await w.control.tick('T1', true)
    expect(w.control.view().ineligible).toBe(true)
    expect(w.control.view().enabled).toBe(false)
  })

  it('sync follows a tab switch: the new target is enabled; same target is a no-op', async () => {
    await w.control.sync('T1', true)
    await w.control.sync('T1', true)
    expect(w.posts.length).toBe(1)
    await w.control.sync('T2', true)
    expect(w.posts.length).toBe(2)
    expect(w.posts[1]).toMatchObject({ enabled: true, targetId: 'T2' })
    expect(w.control.view().targetId).toBe('T2')
  })

  it('sync(null) detaches with enabled:false and strips the target', async () => {
    await w.control.sync('T1', true)
    await w.control.sync(null, true)
    expect(w.posts[w.posts.length - 1]).toMatchObject({ enabled: false })
    expect(w.control.view()).toMatchObject({ enabled: false, targetId: '' })
    expect(w.overlay.enabled).toBe(false)
  })

  it('a transient host GET failure is not treated as a command to disable', async () => {
    await w.control.tick('T1', true)
    w.getFails = true
    await w.control.tick('T1', true)
    expect(w.control.view()).toMatchObject({ enabled: true, targetId: 'T1' })
    w.getFails = false
    await w.control.tick('T1', true)
    expect(w.control.view().enabled).toBe(true)
  })
})

describe('overlay control: quote → pick (M1.6 entry)', () => {
  it('a quote event enables picking on the overlay target, exactly once per seq', async () => {
    await w.control.tick('T1', true)
    w.emit('quote')
    await w.control.tick('T1', true)
    expect(w.quotes).toEqual(['T1'])
    expect(w.control.view().enabled).toBe(true) // worker suspends during inspect; client keeps its intent
    await w.control.tick('T1', true)
    expect(w.quotes).toEqual(['T1'])
  })

  it('uses the target from the worker state when the panel target is stale', async () => {
    await w.control.tick('T1', true)
    w.overlay.targetId = 'T9'
    w.emit('quote')
    await w.control.tick('T1', true)
    expect(w.quotes).toEqual(['T9'])
  })
})

describe('overlay control: record → status → send', () => {
  it('record toggles bcdp_record start/stop and updates the overlay status line', async () => {
    await w.control.tick('T1', true)
    w.emit('record')
    await w.control.tick('T1', true)
    expect(w.recordOps[0]).toEqual(['start', {}])
    expect(w.control.view()).toMatchObject({ recording: true, steps: 0, hasTrace: false })
    expect(w.posts[w.posts.length - 1]).toMatchObject({ recording: true, steps: 0, hasTrace: false })
    expect(w.overlay.ui).toMatchObject({ recording: true, steps: 0, hasTrace: false })

    // live steps: each status poll that reports a new count refreshes the page
    w.setSteps(3)
    await w.control.tick('T1', true)
    expect(w.recordOps.some(([op]) => op === 'status')).toBe(true)
    expect(w.control.view().steps).toBe(3)
    expect(w.overlay.ui.steps).toBe(3)
    const postsBefore = w.posts.length
    await w.control.tick('T1', true) // same count → no redundant refresh
    expect(w.posts.length).toBe(postsBefore)

    w.emit('record')
    await w.control.tick('T1', true)
    expect(w.recordOps.filter(([op]) => op === 'stop').length).toBe(1)
    expect(w.control.view()).toMatchObject({ recording: false, steps: 3, hasTrace: true })
    expect(w.overlay.ui).toMatchObject({ recording: false, steps: 3, hasTrace: true })
  })

  it('a failed start stays idle and reports the error', async () => {
    await w.control.tick('T1', true)
    w.failStart = true
    w.emit('record')
    await w.control.tick('T1', true)
    expect(w.control.view()).toMatchObject({ recording: false, hasTrace: false })
    expect(w.errors.join(' ')).toContain('already running')
  })

  it('two actions arriving between two polls are both delivered in order', async () => {
    await w.control.tick('T1', true)
    w.setSteps(2)
    w.emit('record') // start
    w.emit('record') // stop
    w.emit('send')
    await w.control.tick('T1', true)
    expect(w.recordOps.map(([op]) => op)).toEqual(['start', 'stop'])
    expect(w.drafts.length).toBe(1)
  })

  it('send before any stopped trace does nothing', async () => {
    await w.control.tick('T1', true)
    w.emit('send')
    await w.control.tick('T1', true)
    expect(w.drafts).toEqual([])
  })

  it('send appends the trace summary to the draft (no auto-send hook exists)', async () => {
    await w.control.tick('T1', true)
    w.emit('record')
    await w.control.tick('T1', true)
    w.setSteps(4)
    w.emit('record')
    w.emit('send')
    await w.control.tick('T1', true)
    expect(w.drafts.length).toBe(1)
    const text = w.drafts[0]
    expect(text).toContain('[bcdp_record] rec-1')
    expect(text).toContain('steps: 4')
    expect(text).toContain('requests: 0')
    expect(text).toContain('trace: C:/state/record/rec-1.json')
  })

  it('stop answering not-recording resets the local recording flag without an error', async () => {
    await w.control.tick('T1', true)
    w.emit('record')
    await w.control.tick('T1', true)
    w.record.state = 'idle' // host lost it
    w.emit('record')
    await w.control.tick('T1', true)
    expect(w.control.view().recording).toBe(false)
    expect(w.errors).toEqual([])
  })
})

describe('summarizeTrace', () => {
  it('formats id/steps/requests/dropped/duration/path', () => {
    const s = summarizeTrace({ id: 'rec-9', steps: 5, requests: 2, requests_dropped: 1, duration_ms: 12.6, path: '/t.json' })
    expect(s).toContain('[bcdp_record] rec-9')
    expect(s).toContain('steps: 5 · requests: 2 (dropped 1)')
    expect(s).toContain('duration_ms: 13')
    expect(s).toContain('trace: /t.json')
  })

  it('returns an empty string for non-objects', () => {
    expect(summarizeTrace(null)).toBe('')
    expect(summarizeTrace('x')).toBe('')
  })
})
