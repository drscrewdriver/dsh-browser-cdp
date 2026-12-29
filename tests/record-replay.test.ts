import { describe, expect, it } from 'vitest'
import { replayTrace } from '../src/record/record-replay.ts'
import { TRACE_VERSION, type Step, type TraceV3 } from '../src/record/record-trace.ts'

function step(stepId: number, tool: string, args: Record<string, unknown> = {}): Step {
  return { step_id: stepId, tool, args, at: 1000 + stepId, ok: true }
}

function trace(steps: Step[]): TraceV3 {
  return {
    version: TRACE_VERSION,
    id: 'rec-1-a',
    started_at: '2026-12-30T00:00:00.000Z',
    stopped_at: '2026-12-30T00:00:01.000Z',
    channel: 'cdp-local',
    capture_network: false,
    steps,
    requests: [],
    requests_dropped: 0,
  }
}

const SIMPLE = trace([
  step(1, 'bcdp_navigate', { url: 'https://example.com/' }),
  step(2, 'bcdp_click', { selector: '#search' }),
  step(3, 'bcdp_fill', { selector: '#q', text: 'hello' }),
])

describe('replayTrace', () => {
  it('executes steps in order through the injected executor and reports each result', async () => {
    const calls: Array<[string, Record<string, unknown>]> = []
    const result = await replayTrace(SIMPLE, {
      execute: async (tool, args) => { calls.push([tool, args]); return { ok: true } },
    })
    expect(calls).toEqual([
      ['bcdp_navigate', { url: 'https://example.com/' }],
      ['bcdp_click', { selector: '#search' }],
      ['bcdp_fill', { selector: '#q', text: 'hello' }],
    ])
    expect(result).toMatchObject({ id: 'rec-1-a', ok: true, total: 3, executed: 3, stopped: false })
    expect(result.steps).toEqual([
      { step_id: 1, tool: 'bcdp_navigate', ok: true },
      { step_id: 2, tool: 'bcdp_click', ok: true },
      { step_id: 3, tool: 'bcdp_fill', ok: true },
    ])
  })

  it('stops on the first failed step by default and reports the error', async () => {
    const calls: string[] = []
    const result = await replayTrace(SIMPLE, {
      execute: async (tool) => {
        calls.push(tool)
        if (tool === 'bcdp_click') return { ok: false, error: 'element not found' }
        return { ok: true }
      },
    })
    expect(calls).toEqual(['bcdp_navigate', 'bcdp_click'])
    expect(result).toMatchObject({ ok: false, total: 3, executed: 2, stopped: true })
    expect(result.steps[1]).toEqual({ step_id: 2, tool: 'bcdp_click', ok: false, error: 'element not found' })
  })

  it('continues past failures when stop_on_error is false and still answers ok:false', async () => {
    const calls: string[] = []
    const result = await replayTrace(SIMPLE, {
      stopOnError: false,
      execute: async (tool) => { calls.push(tool); return tool === 'bcdp_click' ? { ok: false, text: 'no node' } : { ok: true } },
    })
    expect(calls).toEqual(['bcdp_navigate', 'bcdp_click', 'bcdp_fill'])
    expect(result).toMatchObject({ ok: false, total: 3, executed: 3, stopped: false })
    expect(result.steps.map((s) => s.ok)).toEqual([true, false, true])
    expect(result.steps[1]!.error).toBe('no node')
  })

  it('turns a thrown executor error into a failed step result, not a rejected replay', async () => {
    const result = await replayTrace(SIMPLE, {
      execute: async () => { throw new Error('handoff lease active') },
    })
    expect(result).toMatchObject({ ok: false, executed: 1, stopped: true })
    expect(result.steps[0]).toEqual({ step_id: 1, tool: 'bcdp_navigate', ok: false, error: 'handoff lease active' })
  })

  it('pauses recording for the whole replay and resumes afterwards, even after a throw', async () => {
    const events: string[] = []
    await replayTrace(SIMPLE, {
      pause: () => events.push('pause'),
      resume: () => events.push('resume'),
      execute: async () => { events.push('execute'); return { ok: true } },
    })
    expect(events).toEqual(['pause', 'execute', 'execute', 'execute', 'resume'])

    const failed: string[] = []
    await replayTrace(SIMPLE, {
      pause: () => failed.push('pause'),
      resume: () => failed.push('resume'),
      execute: async () => { failed.push('execute'); throw new Error('boom') },
    })
    expect(failed).toEqual(['pause', 'execute', 'resume'])
  })

  it('never replays bcdp_record bookkeeping steps', async () => {
    const calls: string[] = []
    const withRecord = trace([
      step(1, 'bcdp_record', { op: 'start' }),
      step(2, 'bcdp_click', { selector: '#go' }),
      step(3, 'bcdp_record', { op: 'stop' }),
    ])
    const result = await replayTrace(withRecord, { execute: async (tool) => { calls.push(tool); return { ok: true } } })
    expect(calls).toEqual(['bcdp_click'])
    expect(result).toMatchObject({ ok: true, total: 1, executed: 1 })
    expect(result.steps[0]!.step_id).toBe(2)
  })

  it('handles an empty trace as a successful no-op', async () => {
    const result = await replayTrace(trace([]), { execute: async () => ({ ok: true }) })
    expect(result).toMatchObject({ ok: true, total: 0, executed: 0, stopped: false, steps: [] })
  })
})
