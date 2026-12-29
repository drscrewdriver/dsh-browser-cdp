/**
 * src/record/record-replay.ts — replay engine (plan record-replay-cdp, task_4_1).
 *
 * Reads a stored TraceV3 and runs its steps, in order, through the injected
 * executor (index.ts passes the tool layer's own execute so handoff/capability
 * gates, tab revival and stale-space retry all apply). Recording is paused for
 * the whole replay: replayed calls must not land in the live trace, and the
 * replay itself is never recorded.
 *
 * No timing simulation: steps run as fast as the executor answers.
 * Truthful reporting: every step result says ok or carries an error; the
 * overall `ok` is true only when no executed step failed and none were skipped
 * by stop_on_error.
 */
import type { TraceV3 } from './record-trace.ts'

export interface ReplayOptions {
  execute: (tool: string, args: Record<string, unknown>) => Promise<unknown>
  /** Default true: the first failed step stops the replay. */
  stopOnError?: boolean
  /** Pause the live recorder (recorder.pause). */
  pause?: () => void
  /** Resume it (recorder.resume), always called after a pause. */
  resume?: () => void
  /** Tools that are bookkeeping and must never be replayed. */
  skip?: readonly string[]
}

export interface ReplayStepResult {
  step_id: number
  tool: string
  ok: boolean
  error?: string
}

export interface ReplayResult {
  id: string
  ok: boolean
  /** Steps in the trace that were eligible for replay. */
  total: number
  /** Steps actually attempted. */
  executed: number
  steps: ReplayStepResult[]
  /** True when stop_on_error cut the replay short. */
  stopped: boolean
}

const DEFAULT_SKIP: readonly string[] = ['bcdp_record']

/** A tool result counts as failure when it is an object with ok === false. */
function failureOf(result: unknown): string | null {
  if (result === null || typeof result !== 'object') return null
  const row = result as { ok?: unknown; error?: unknown; text?: unknown }
  if (row.ok !== false) return null
  if (typeof row.error === 'string' && row.error !== '') return row.error
  if (typeof row.text === 'string' && row.text !== '') return row.text
  return 'tool reported ok:false'
}

export async function replayTrace(trace: TraceV3, options: ReplayOptions): Promise<ReplayResult> {
  const stopOnError = options.stopOnError !== false
  const skip = new Set(options.skip ?? DEFAULT_SKIP)
  const eligible = trace.steps.filter((step) => !skip.has(step.tool))
  const results: ReplayStepResult[] = []
  let stopped = false
  let paused = false
  if (typeof options.pause === 'function') {
    options.pause()
    paused = true
  }
  try {
    for (const step of eligible) {
      let ok = true
      let error: string | undefined
      try {
        const result = await options.execute(step.tool, step.args)
        const failure = failureOf(result)
        if (failure !== null) {
          ok = false
          error = failure
        }
      } catch (err) {
        ok = false
        error = err instanceof Error ? err.message : String(err)
      }
      const row: ReplayStepResult = { step_id: step.step_id, tool: step.tool, ok }
      if (!ok && error !== undefined) row.error = error
      results.push(row)
      if (!ok && stopOnError) {
        stopped = true
        break
      }
    }
  } finally {
    if (paused && typeof options.resume === 'function') options.resume()
  }
  return {
    id: trace.id,
    ok: !stopped && results.every((row) => row.ok),
    total: eligible.length,
    executed: results.length,
    steps: results,
    stopped,
  }
}
