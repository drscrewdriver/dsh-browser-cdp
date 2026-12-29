import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Recorder } from '../src/record/record-recorder.ts'
import { RECORD_BACKEND_UNSUPPORTED, RECORD_OPS, runRecordOp, type StartNetworkFn } from '../src/record/record-tool.ts'
import { TRACE_VERSION, serializeTrace, type RequestEntry, type TraceV3 } from '../src/record/record-trace.ts'
import type { NetworkCaptureHandle } from '../src/record/record-network.ts'

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'record-tool-'))
}

function makeRecorder() {
  let t = 1_700_000_000_000
  const clock = { now: () => t, tick: (n: number) => { t += n } }
  const recorder = new Recorder({ now: clock.now, stateDir: tempDir(), idGen: (now) => `rec-${now}-t` })
  return { recorder, clock }
}

function fakeNetwork(buffer: { requests: RequestEntry[]; dropped?: number }) {
  const calls: string[] = []
  let stopped = false
  const handle: NetworkCaptureHandle = {
    targetId: 'T1',
    sessionId: 'S1',
    state: () => ({ active: !stopped, targetId: 'T1', sessionId: 'S1', requests: buffer.requests, dropped: buffer.dropped ?? 0 }),
    stop: async () => { stopped = true; calls.push('stop') },
  }
  const startNetwork: StartNetworkFn = async (targetId) => { calls.push(`start:${targetId}`); return { ok: true, handle } }
  return { calls, handle, startNetwork, isStopped: () => stopped }
}

const GATE_MODES = ['ego-cli', 'tabbit-cli', 'lightpanda', 'obscura', 'moli', 'none']

describe('bcdp_record channel gate', () => {
  it('answers backend-unsupported for every op on non-local channels', async () => {
    for (const cdpMode of GATE_MODES) {
      for (const op of RECORD_OPS) {
        const res = await runRecordOp(op, {}, { cdpMode, recorder: makeRecorder().recorder })
        expect(res).toMatchObject({ ok: false, code: RECORD_BACKEND_UNSUPPORTED })
        expect(String(res.error)).toContain('cdpMode=local')
      }
    }
  })

  it('lets local mode through to op validation', async () => {
    const res = await runRecordOp('bogus', {}, { cdpMode: 'local', recorder: makeRecorder().recorder })
    expect(res).toMatchObject({ ok: false, code: 'bad-op' })
  })
})

describe('runRecordOp start/status/stop', () => {
  it('starts, reports live status, records steps and stops into a stored trace', async () => {
    const { recorder, clock } = makeRecorder()
    const started = await runRecordOp('start', {}, { recorder })
    expect(started).toMatchObject({ ok: true, id: 'rec-1700000000000-t', capture_network: false })
    expect((await runRecordOp('start', {}, { recorder })).code).toBe('already-recording')

    clock.tick(100)
    recorder.beginStep('bcdp_click', { selector: '#go' }, 'https://example.com/')
    clock.tick(50)
    recorder.endStep(1, { ok: true })

    const status = await runRecordOp('status', {}, { recorder })
    expect(status).toMatchObject({ ok: true, state: 'recording', recording: true, steps_so_far: 1, requests_so_far: 0, capture_network: false })

    const stopped = await runRecordOp('stop', {}, { recorder })
    expect(stopped).toMatchObject({ ok: true, id: 'rec-1700000000000-t', capture_network: false, steps: 1, requests: 0, requests_dropped: 0 })
    expect(String(stopped.path)).toBe(join(recorder.tracesDir(), 'rec-1700000000000-t.json'))
    expect((await runRecordOp('stop', {}, { recorder })).code).toBe('not-recording')

    const listed = await runRecordOp('list', {}, { recorder })
    expect(listed.ok).toBe(true)
    expect(listed.total).toBe(1)
    expect((listed.traces as Array<{ id: string; steps: number }>)[0]).toMatchObject({ id: 'rec-1700000000000-t', steps: 1 })

    const shown = await runRecordOp('show', { id: 'rec-1700000000000-t' }, { recorder })
    expect(shown.ok).toBe(true)
    expect((shown.trace as TraceV3).steps[0]!.tool).toBe('bcdp_click')
    expect((await runRecordOp('show', {}, { recorder })).code).toBe('id-required')
    expect((await runRecordOp('show', { id: 'missing' }, { recorder })).code).toBe('not-found')
  })

  it('rejects an unknown op with the valid list', async () => {
    const res = await runRecordOp('export', {}, { recorder: makeRecorder().recorder })
    expect(res).toMatchObject({ ok: false, code: 'bad-op' })
    for (const op of RECORD_OPS) expect(String(res.error)).toContain(op)
  })
})

describe('capture_network wiring', () => {
  it('refuses capture_network without a target and leaves the recorder idle', async () => {
    const { recorder } = makeRecorder()
    let called = false
    const res = await runRecordOp('start', { capture_network: true }, { recorder, startNetwork: async () => { called = true; throw new Error('must not run') } })
    expect(res).toMatchObject({ ok: false, code: 'target-required' })
    expect(called).toBe(false)
    expect(recorder.state()).toBe('idle')
  })

  it('starts capture on the explicit target, merges its buffer on stop, and correlates each request', async () => {
    const { recorder, clock } = makeRecorder()
    const network = fakeNetwork({
      requests: [
        { step_id: null, method: 'GET', url: 'https://example.com/api?token=REDACTED', status: 200, frame: 'https://example.com/', at: 1_700_000_000_050 },
        { step_id: null, method: 'GET', url: 'https://example.com/early', status: null, frame: 'https://example.com/', at: 1_700_000_000_010 },
      ],
    })
    const started = await runRecordOp('start', { capture_network: true, targetId: 'T1' }, { recorder, startNetwork: network.startNetwork })
    expect(started).toMatchObject({ ok: true, capture_network: true, target_id: 'T1' })
    expect(network.calls).toEqual(['start:T1'])

    clock.tick(20)
    recorder.beginStep('bcdp_click', { selector: '#go' })
    clock.tick(20)
    recorder.endStep(1, { ok: true })
    const status = await runRecordOp('status', {}, { recorder })
    expect(status).toMatchObject({ capture_network: true, target_id: 'T1', requests_so_far: 0 })

    const stopped = await runRecordOp('stop', {}, { recorder })
    expect(stopped).toMatchObject({ ok: true, steps: 1, requests: 2, capture_network: true })
    expect(network.isStopped()).toBe(true)
    const shown = await runRecordOp('show', { id: 'rec-1700000000000-t' }, { recorder })
    const trace = shown.trace as TraceV3
    expect(trace.requests.map((r) => r.status)).toEqual([200, null])
    expect(trace.requests.map((r) => r.step_id)).toEqual([1, null])
  })

  it('uses the target learned from earlier steps when none is passed', async () => {
    const { recorder } = makeRecorder()
    recorder.noteTarget('LEARNED')
    const network = fakeNetwork({ requests: [] })
    const started = await runRecordOp('start', { capture_network: true }, { recorder, startNetwork: network.startNetwork })
    expect(started).toMatchObject({ ok: true, target_id: 'LEARNED' })
    expect(network.calls).toEqual(['start:LEARNED'])
    await runRecordOp('stop', {}, { recorder })
  })

  it('discards the recording when network capture cannot start', async () => {
    const { recorder } = makeRecorder()
    const res = await runRecordOp('start', { capture_network: true, targetId: 'T1' }, {
      recorder,
      startNetwork: async () => ({ ok: false, code: 'enable-failed', message: 'Network.enable failed' }),
    })
    expect(res).toMatchObject({ ok: false, code: 'enable-failed' })
    expect(recorder.state()).toBe('idle')
    expect((await runRecordOp('status', {}, { recorder })).state).toBe('idle')
  })
})

function seedTrace(): TraceV3 {
  return {
    version: TRACE_VERSION,
    id: 'rec-seed-1',
    started_at: '2026-12-30T00:00:00.000Z',
    stopped_at: '2026-12-30T00:00:01.000Z',
    channel: 'cdp-local',
    capture_network: false,
    steps: [
      { step_id: 1, tool: 'bcdp_navigate', args: { url: 'https://example.com/' }, at: 1, ok: true },
      { step_id: 2, tool: 'bcdp_click', args: { selector: '#go' }, at: 2, ok: true },
      { step_id: 3, tool: 'bcdp_fill', args: { selector: '#q', text: 'hi' }, at: 3, ok: true },
    ],
    requests: [],
    requests_dropped: 0,
  }
}

describe('op=replay', () => {
  it('replays a stored trace in order, pausing the live recording for the whole run', async () => {
    const { recorder, clock } = makeRecorder()
    // store a trace to replay
    recorder.start()
    recorder.recordStep('bcdp_click', { selector: '#live' }, { ok: true })
    const seeded = await recorder.stop()
    expect(seeded.ok).toBe(true)
    if (!seeded.ok) return
    // overwrite the stored file with our deterministic trace
    const dir = recorder.tracesDir()
    const seedPath = join(dir, 'rec-seed-1.json')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(seedPath, serializeTrace(seedTrace()), 'utf8')

    // now run a live recording and replay while it is active
    await runRecordOp('start', {}, { recorder })
    const calls: string[] = []
    const pausedSeen: boolean[] = []
    const res = await runRecordOp('replay', { id: 'rec-seed-1' }, {
      recorder,
      execute: async (tool, args) => {
        calls.push(tool)
        pausedSeen.push(!recorder.isActive() && recorder.paused())
        return { ok: true, args }
      },
    })
    expect(calls).toEqual(['bcdp_navigate', 'bcdp_click', 'bcdp_fill'])
    expect(pausedSeen).toEqual([true, true, true])
    expect(res).toMatchObject({ ok: true, id: 'rec-seed-1', total: 3, executed: 3, stopped: false })
    // live recording resumed, and the replay itself was not recorded
    expect(recorder.isActive()).toBe(true)
    await runRecordOp('status', {}, { recorder })
    clock.tick(5)
    recorder.recordStep('bcdp_scroll', {}, { ok: true })
    const stopped = await runRecordOp('stop', {}, { recorder })
    expect(stopped).toMatchObject({ ok: true, steps: 1 })
  })

  it('stop_on_error defaults to true and can be turned off', async () => {
    const { recorder } = makeRecorder()
    const { writeFileSync } = await import('node:fs')
    const path = join(recorder.tracesDir(), 'rec-seed-1.json')
    const { mkdirSync } = await import('node:fs')
    mkdirSync(recorder.tracesDir(), { recursive: true })
    writeFileSync(path, serializeTrace(seedTrace()), 'utf8')

    const stopped = await runRecordOp('replay', { id: 'rec-seed-1' }, {
      recorder,
      execute: async (tool) => (tool === 'bcdp_click' ? { ok: false, error: 'stale selector' } : { ok: true }),
    })
    expect(stopped).toMatchObject({ ok: false, total: 3, executed: 2, stopped: true })
    expect((stopped.steps as Array<{ error?: string }>)[1]!.error).toBe('stale selector')

    const continued = await runRecordOp('replay', { id: 'rec-seed-1', stop_on_error: false }, {
      recorder,
      execute: async (tool) => (tool === 'bcdp_click' ? { ok: false, error: 'stale selector' } : { ok: true }),
    })
    expect(continued).toMatchObject({ ok: false, total: 3, executed: 3, stopped: false })
  })

  it('accepts an explicit path and reports missing ids / executors / traces structurally', async () => {
    const { recorder } = makeRecorder()
    expect((await runRecordOp('replay', {}, { recorder })).code).toBe('id-required')
    expect((await runRecordOp('replay', { id: 'nope' }, { recorder, execute: async () => ({ ok: true }) })).code).toBe('not-found')
    expect((await runRecordOp('replay', { path: 'C:/traces/x.json' }, { recorder, readTraceFile: async () => JSON.stringify(seedTrace()) })).code).toBe('no-executor')
    const res = await runRecordOp('replay', { path: 'C:/traces/x.json' }, {
      recorder,
      readTraceFile: async () => JSON.stringify(seedTrace()),
      execute: async () => ({ ok: true }),
    })
    expect(res).toMatchObject({ ok: true, id: 'rec-seed-1', executed: 3 })
    const bad = await runRecordOp('replay', { path: 'C:/traces/bad.json' }, {
      recorder,
      readTraceFile: async () => '{oops',
      execute: async () => ({ ok: true }),
    })
    expect(bad).toMatchObject({ ok: false, code: 'bad-trace' })
  })
})
