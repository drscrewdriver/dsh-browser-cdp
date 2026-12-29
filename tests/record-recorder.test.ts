import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Recorder, getRecorder, setRecorderForTests } from '../src/record/record-recorder.ts'
import { parseTrace } from '../src/record/record-trace.ts'

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'record-recorder-'))
}

function makeRecorder(over: { stateDir?: string; requestCap?: number; writeFile?: (p: string, d: string) => Promise<void> } = {}) {
  let t = 1_700_000_000_000
  const clock = { now: () => t, set: (v: number) => { t = v }, tick: (n: number) => { t += n } }
  const recorder = new Recorder({
    now: clock.now,
    stateDir: over.stateDir ?? tempDir(),
    idGen: (now) => `rec-${now}-fixed`,
    ...(over.requestCap !== undefined ? { requestCap: over.requestCap } : {}),
    ...(over.writeFile !== undefined ? { writeFile: over.writeFile } : {}),
  })
  return { recorder, clock }
}

describe('Recorder state machine', () => {
  it('idle → recording → stopped with start/stop status', async () => {
    const { recorder, clock } = makeRecorder()
    expect(recorder.state()).toBe('idle')
    expect(recorder.isActive()).toBe(false)
    expect(recorder.beginStep('bcdp_click', { selector: '#a' })).toBeNull()
    expect((await recorder.stop()).ok).toBe(false)
    expect((await recorder.stop())).toMatchObject({ ok: false, code: 'not-recording' })

    const started = recorder.start()
    expect(started).toMatchObject({ ok: true, id: 'rec-1700000000000-fixed' })
    expect(recorder.state()).toBe('recording')
    expect(recorder.isActive()).toBe(true)
    expect(recorder.start()).toMatchObject({ ok: false, code: 'already-recording' })

    clock.tick(250)
    const status = recorder.status()
    expect(status).toMatchObject({ state: 'recording', recording: true, paused: false, duration_ms: 250, steps_so_far: 0 })

    clock.tick(500)
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.path).toBe(join(recorder.tracesDir(), 'rec-1700000000000-fixed.json'))
    expect(existsSync(stopped.path)).toBe(true)
    expect(stopped.trace.version).toBe(3)
    expect(stopped.trace.id).toBe('rec-1700000000000-fixed')
    expect(stopped.trace.channel).toBe('cdp-local')
    expect(stopped.trace.started_at).toBe('2023-11-14T22:13:20.000Z')
    expect(stopped.trace.stopped_at).toBe('2023-11-14T22:13:20.750Z')
    expect(recorder.state()).toBe('stopped')
    expect(recorder.isActive()).toBe(false)
    expect(recorder.status()).toMatchObject({ state: 'stopped', recording: false, duration_ms: 750 })
    expect((await recorder.stop()).ok).toBe(false)
  })

  it('starts a fresh recording from stopped and clears the previous buffers', async () => {
    const { recorder } = makeRecorder()
    recorder.start()
    recorder.recordStep('bcdp_click', { selector: '#a' }, { ok: true })
    await recorder.stop()
    const again = recorder.start()
    expect(again.ok).toBe(true)
    expect(recorder.status().steps_so_far).toBe(0)
    const stopped = await recorder.stop()
    expect(stopped.ok && stopped.trace.steps.length).toBe(0)
  })
})

describe('Recorder step buffers', () => {
  it('records tool / args / at / ok and an error only when provided', async () => {
    const { recorder, clock } = makeRecorder()
    recorder.start()
    const okId = recorder.beginStep('bcdp_navigate', { url: 'https://example.com/' })
    expect(okId).toBe(1)
    clock.tick(10)
    expect(recorder.endStep(okId!, { ok: true })).toMatchObject({ step_id: 1, tool: 'bcdp_navigate', ok: true })
    clock.tick(10)
    const badId = recorder.beginStep('bcdp_click', { selector: '#missing' })
    expect(badId).toBe(2)
    expect(recorder.endStep(badId!, { ok: false, error: 'element not found', frame: 'https://example.com/?token=CANARY-r' })).toMatchObject({
      step_id: 2, ok: false, error: 'element not found', frame: 'https://example.com/?token=REDACTED',
    })
    expect(recorder.endStep(999, { ok: true })).toBeNull()
    expect(recorder.status().steps_so_far).toBe(2)
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.steps.map((s) => [s.step_id, s.tool, s.ok])).toEqual([[1, 'bcdp_navigate', true], [2, 'bcdp_click', false]])
    expect(stopped.trace.steps[0]!.error).toBeUndefined()
    expect(stopped.trace.steps[1]!.at).toBe(1_700_000_000_020)
  })

  it('ignores step openings and requests while paused, and works again after resume', async () => {
    const { recorder } = makeRecorder()
    recorder.start()
    expect(recorder.pause()).toBe(true)
    expect(recorder.isActive()).toBe(false)
    expect(recorder.status().paused).toBe(true)
    expect(recorder.beginStep('bcdp_click', {})).toBeNull()
    expect(recorder.addRequest({ method: 'GET', url: 'https://example.com/x' })).toBeNull()
    expect(recorder.resume()).toBe(true)
    expect(recorder.isActive()).toBe(true)
    expect(recorder.beginStep('bcdp_click', {})).toBe(1)
  })

  it('discard drops the recording and returns to idle', () => {
    const { recorder } = makeRecorder()
    recorder.start()
    recorder.beginStep('bcdp_click', {})
    recorder.discard()
    expect(recorder.state()).toBe('idle')
    expect(recorder.status().steps_so_far).toBe(0)
  })
})

describe('Recorder network buffer and correlation', () => {
  it('correlates each request to the latest preceding step and redacts URLs', async () => {
    const { recorder, clock } = makeRecorder()
    recorder.start({ capture_network: true })
    recorder.addRequest({ method: 'GET', url: 'https://example.com/early' })
    clock.tick(100)
    recorder.beginStep('bcdp_navigate', { url: 'https://example.com/' }, 'https://example.com/')
    clock.tick(50)
    recorder.endStep(1, { ok: true })
    clock.tick(25)
    recorder.addRequest({ method: 'POST', url: 'https://example.com/api?token=CANARY-q&x=1', status: 201, frame: 'https://example.com/' })
    clock.tick(25)
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    const [early, later] = stopped.trace.requests
    expect(early!.step_id).toBeNull()
    expect(later).toMatchObject({ step_id: 1, method: 'POST', status: 201, url: 'https://example.com/api?token=REDACTED&x=1' })
    expect(JSON.stringify(stopped.trace)).not.toContain('CANARY-q')
  })

  it('prefers the same-frame step when one exists before the request', async () => {
    const { recorder, clock } = makeRecorder()
    recorder.start({ capture_network: true })
    recorder.recordStep('bcdp_tab', { op: 'select' }, { ok: true, frame: 'https://a.example/' })
    clock.tick(5)
    recorder.recordStep('bcdp_tab', { op: 'select' }, { ok: true, frame: 'https://b.example/' })
    clock.tick(5)
    recorder.addRequest({ method: 'GET', url: 'https://a.example/x', frame: 'https://a.example/' })
    recorder.addRequest({ method: 'GET', url: 'https://b.example/x', frame: 'https://b.example/' })
    recorder.addRequest({ method: 'GET', url: 'https://c.example/x', frame: 'https://c.example/' })
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.requests.map((r) => r.step_id)).toEqual([1, 2, 2])
  })

  it('merges a capture buffer at stop and correlates the merged requests', async () => {
    const { recorder, clock } = makeRecorder({ requestCap: 3 })
    recorder.start({ capture_network: true, target_id: 'T9' })
    expect(recorder.activeTargetId()).toBe('T9')
    clock.tick(10)
    recorder.recordStep('bcdp_click', { selector: '#go' }, { ok: true })
    clock.tick(10)
    recorder.addRequest({ method: 'GET', url: 'https://example.com/live?token=CANARY-l' })
    recorder.mergeRequests([
      { step_id: null, method: 'GET', url: 'https://example.com/a?sid=CANARY-m', status: 200, frame: 'https://example.com/', at: 1_700_000_000_005 },
      { step_id: null, method: 'POST', url: 'https://example.com/b', status: 500, frame: '', at: 1_700_000_000_015 },
    ], 4)
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.requests_dropped).toBe(4)
    expect(stopped.trace.requests.map((r) => r.status)).toEqual([null, 200, 500])
    expect(JSON.stringify(stopped.trace)).not.toContain('CANARY-')
    // the merged entries follow the same "latest preceding step" rule
    expect(stopped.trace.requests.map((r) => r.step_id)).toEqual([1, null, 1])
  })

  it('caps the request buffer and counts the overflow in requests_dropped', async () => {
    const { recorder } = makeRecorder({ requestCap: 2 })
    recorder.start({ capture_network: true })
    for (let i = 0; i < 5; i++) recorder.addRequest({ method: 'GET', url: `https://example.com/${i}` })
    expect(recorder.status()).toMatchObject({ requests_so_far: 2, requests_dropped: 3 })
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.requests.map((r) => r.url)).toEqual(['https://example.com/0', 'https://example.com/1'])
    expect(stopped.trace.requests_dropped).toBe(3)
  })
})

describe('Recorder persistence', () => {
  it('keeps the recording retryable when the write fails', async () => {
    let fail = true
    const dir = tempDir()
    const { recorder } = makeRecorder({
      stateDir: dir,
      writeFile: async (path, data) => {
        if (fail) throw new Error('disk full')
        const { writeFileSync } = await import('node:fs')
        writeFileSync(path, data, 'utf8')
      },
    })
    recorder.start()
    recorder.recordStep('bcdp_click', { selector: '#a' }, { ok: true })
    const failed = await recorder.stop()
    expect(failed).toMatchObject({ ok: false, code: 'write-failed' })
    expect(recorder.state()).toBe('recording')
    fail = false
    const retried = await recorder.stop()
    expect(retried.ok).toBe(true)
    if (!retried.ok) return
    expect(existsSync(retried.path)).toBe(true)
    expect(retried.trace.steps).toHaveLength(1)
    expect(failed.ok === false && failed.error).toContain('disk full')
  })

  it('list() summarises stored traces and show() returns the sanitised trace', async () => {
    const dir = tempDir()
    const { recorder } = makeRecorder({ stateDir: dir })
    recorder.start()
    recorder.recordStep('bcdp_click', { selector: '#a' }, { ok: true })
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)

    const listed = await recorder.list()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ id: 'rec-1700000000000-fixed', steps: 1, requests: 0, capture_network: false })
    expect(listed[0]!.path).toBe(join(dir, 'traces', 'rec-1700000000000-fixed.json'))

    const shown = await recorder.show('rec-1700000000000-fixed')
    expect(shown.ok).toBe(true)
    if (shown.ok) expect(shown.trace.steps[0]!.tool).toBe('bcdp_click')
    await expect(recorder.show('nope')).resolves.toMatchObject({ ok: false, code: 'not-found' })
    await expect(recorder.show('../outside')).resolves.toMatchObject({ ok: false, code: 'bad-id' })
  })

  it('writes a file that parses back to the same trace', async () => {
    const { recorder } = makeRecorder()
    recorder.start({ capture_network: true })
    const id = recorder.beginStep('bcdp_fill', { selector: '#q', text: 'hello' })!
    recorder.endStep(id, { ok: true })
    recorder.addRequest({ method: 'GET', url: 'https://example.com/s?q=hello' })
    const stopped = await recorder.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    const parsed = parseTrace(readFileSync(stopped.path, 'utf8'))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.trace).toEqual(stopped.trace)
  })
})

describe('getRecorder singleton', () => {
  it('returns the same instance until swapped for tests', () => {
    const first = getRecorder()
    expect(getRecorder()).toBe(first)
    const custom = new Recorder({ stateDir: tempDir() })
    setRecorderForTests(custom)
    expect(getRecorder()).toBe(custom)
    setRecorderForTests(null)
    expect(getRecorder()).not.toBe(custom)
  })
})
