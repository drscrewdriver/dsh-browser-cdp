/**
 * src/record/record-step.ts — the thin step-capture hook (plan
 * record-replay-cdp, task_3_4).
 *
 * defineEgoTool wraps every bcdp_* tool call in `runRecordedStep(tool, args,
 * run)`. The hook:
 *   - opens a step only while a recording is active and the tool is an
 *     ACTION_TOOL (src/record/action-tools.ts);
 *   - learns the driven tab from every action result so a later
 *     `capture_network` start can attach to it without an explicit targetId;
 *   - closes the step as ok / failed (object result with ok:false, or a thrown
 *     error — which is re-thrown unchanged).
 *
 * All state lives in the Recorder singleton; this file holds no buffers.
 */
import { focusIdFrom } from '../runtime/focus.ts'
import { isActionTool } from './action-tools.ts'
import { getRecorder } from './record-recorder.ts'

/** The failure text of a tool result, or undefined when the call succeeded. */
export function failureTextOf(value: unknown): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const row = value as { ok?: unknown; error?: unknown; text?: unknown; code?: unknown }
  if (row.ok !== false) return undefined
  if (typeof row.error === 'string' && row.error !== '') return row.error
  if (typeof row.text === 'string' && row.text !== '') return row.text
  if (typeof row.code === 'string' && row.code !== '') return row.code
  return 'tool reported ok:false'
}

export async function runRecordedStep<T>(tool: string, args: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const recorder = getRecorder()
  const stepId = recorder.isActive() && isActionTool(tool) ? recorder.beginStep(tool, args) : null
  let ok = false
  let error: string | undefined
  try {
    const value = await run()
    const target = focusIdFrom(value)
    if (target !== null) recorder.noteTarget(target)
    error = failureTextOf(value)
    ok = error === undefined
    return value
  } catch (err) {
    error = err instanceof Error ? err.message : String(err)
    throw err
  } finally {
    if (stepId !== null) recorder.endStep(stepId, error !== undefined ? { ok: false, error } : { ok })
  }
}
