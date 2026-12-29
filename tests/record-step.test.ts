import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Recorder, setRecorderForTests } from '../src/record/record-recorder.ts'
import { failureTextOf, runRecordedStep } from '../src/record/record-step.ts'

let recorder: Recorder | null = null

function setup(): Recorder {
  recorder = new Recorder({ stateDir: mkdtempSync(join(tmpdir(), 'record-step-')), idGen: () => 'rec-step-1' })
  setRecorderForTests(recorder)
  return recorder
}

afterEach(() => {
  setRecorderForTests(null)
  recorder = null
})

describe('runRecordedStep hook', () => {
  it('records an action tool call as a step while a recording is active', async () => {
    const rec = setup()
    rec.start()
    const value = await runRecordedStep('bcdp_click', { selector: '#go' }, async () => ({ ok: true, targetId: 'T1' }))
    expect(value).toEqual({ ok: true, targetId: 'T1' })
    expect(rec.status().steps_so_far).toBe(1)
    // the target of the action result is learned for later network capture
    expect(rec.activeTargetId()).toBe('T1')
    const stopped = await rec.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.steps[0]).toMatchObject({ step_id: 1, tool: 'bcdp_click', args: { selector: '#go' }, ok: true })
    expect(stopped.trace.steps[0]!.error).toBeUndefined()
  })

  it('does not record non-action tools (observation / control / record itself)', async () => {
    const rec = setup()
    rec.start()
    for (const tool of ['bcdp_snapshot', 'bcdp_status', 'bcdp_help', 'bcdp_record', 'bcdp_space', 'bcdp_cdp']) {
      await runRecordedStep(tool, {}, async () => ({ ok: true }))
    }
    expect(rec.status().steps_so_far).toBe(0)
    const stopped = await rec.stop()
    expect(stopped.ok && stopped.trace.steps.length).toBe(0)
  })

  it('marks a step failed when the tool result reports ok:false, keeping the error', async () => {
    const rec = setup()
    rec.start()
    await runRecordedStep('bcdp_click', { selector: '#missing' }, async () => ({ ok: false, code: 'no-node', text: 'element not found' }))
    const stopped = await rec.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.steps[0]).toMatchObject({ tool: 'bcdp_click', ok: false, error: 'element not found' })
  })

  it('marks a step failed and rethrows when the tool throws', async () => {
    const rec = setup()
    rec.start()
    await expect(runRecordedStep('bcdp_navigate', { url: 'https://example.com/' }, async () => { throw new Error('navigation crashed') })).rejects.toThrow('navigation crashed')
    expect(rec.status().steps_so_far).toBe(1)
    const stopped = await rec.stop()
    expect(stopped.ok).toBe(true)
    if (!stopped.ok) return
    expect(stopped.trace.steps[0]).toMatchObject({ tool: 'bcdp_navigate', ok: false, error: 'navigation crashed' })
  })

  it('records nothing when idle or paused, but still runs the tool and learns its target', async () => {
    const rec = setup()
    const ran = await runRecordedStep('bcdp_click', {}, async () => ({ ok: true, targetId: 'T9' }))
    expect(ran).toEqual({ ok: true, targetId: 'T9' })
    expect(rec.status().steps_so_far).toBe(0)
    expect(rec.activeTargetId()).toBe('T9')

    rec.start()
    rec.pause()
    await runRecordedStep('bcdp_click', {}, async () => ({ ok: true, targetId: 'T10' }))
    expect(rec.status().steps_so_far).toBe(0)
    expect(rec.activeTargetId()).toBe('T10')
    rec.resume()
    await runRecordedStep('bcdp_click', {}, async () => ({ ok: true }))
    expect(rec.status().steps_so_far).toBe(1)
  })

  it('failureTextOf prefers error, then text, then code', () => {
    expect(failureTextOf({ ok: true })).toBeUndefined()
    expect(failureTextOf(null)).toBeUndefined()
    expect(failureTextOf({ ok: false, error: 'E', text: 'T', code: 'C' })).toBe('E')
    expect(failureTextOf({ ok: false, text: 'T', code: 'C' })).toBe('T')
    expect(failureTextOf({ ok: false, code: 'C' })).toBe('C')
    expect(failureTextOf({ ok: false })).toBe('tool reported ok:false')
  })
})
