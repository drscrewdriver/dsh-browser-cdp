/**
 * src/record/record-tool.ts — `bcdp_record` tool face (plan record-replay-cdp,
 * tasks 3_1 / 4_3).
 *
 * One op switch, template vault-tool.ts:
 *   start  { capture_network?=false, targetId? }   begin a recording
 *   stop                                            write trace.json, return its path
 *   status                                          live counters
 *   list                                            stored traces (summaries)
 *   show   { id }                                   sanitised trace
 *   replay { id|path, stop_on_error?=true }        re-run steps through the tool layer
 *
 * Channel gate (task_3_5): every op answers a structured `backend-unsupported`
 * on any channel other than the persistent CDP one (`cdpMode === 'local'`).
 * Nothing here is silent: unknown ops and missing arguments are structured
 * failures with the valid choices.
 */
import { readFile } from 'node:fs/promises'
import { Recorder, getRecorder } from './record-recorder.ts'
import { replayTrace } from './record-replay.ts'
import { startNetworkCapture, type NetworkCaptureHandle } from './record-network.ts'
import type { TraceV3 } from './record-trace.ts'

export type RecordOp = 'start' | 'stop' | 'status' | 'list' | 'show' | 'replay'

export const RECORD_OPS: readonly RecordOp[] = ['start', 'stop', 'status', 'list', 'show', 'replay']
export const RECORD_BACKEND_UNSUPPORTED = 'backend-unsupported'

export interface StartNetworkFn {
  (targetId: string): Promise<{ ok: true; handle: NetworkCaptureHandle } | { ok: false; code: string; message: string }>
}

export interface RecordToolDeps {
  /** Channel mode from the resolved config (defaults to 'local' for pure unit use). */
  cdpMode?: string
  /** Recorder override (tests); defaults to the process-wide singleton. */
  recorder?: Recorder
  /** Network capture seam (tests); default opens a host-side connection. */
  startNetwork?: StartNetworkFn
  /** Replay executor — index.ts passes the tool layer's own execute. */
  execute?: (tool: string, args: Record<string, unknown>) => Promise<unknown>
  /** Replay from an explicit path (tests). */
  readTraceFile?: (path: string) => Promise<string>
}

/** Live network handles, one per recorder instance (cleared on stop/failure). */
const activeNetworks = new WeakMap<Recorder, NetworkCaptureHandle>()

/** The default host-side capture: own connection, attach to targetId. */
const defaultStartNetwork: StartNetworkFn = async (targetId) => {
  const started = await startNetworkCapture({ targetId })
  if (!started.ok) return started
  return { ok: true, handle: started.handle }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function runRecordOp(
  op: string,
  args: Record<string, unknown> = {},
  deps: RecordToolDeps = {},
): Promise<Record<string, unknown>> {
  const mode = deps.cdpMode ?? 'local'
  if (mode !== 'local') {
    return {
      ok: false,
      code: RECORD_BACKEND_UNSUPPORTED,
      error: `bcdp_record is only available on the persistent CDP channel (cdpMode=local, current: ${mode}); this backend does not support recording or replay.`,
    }
  }
  const recorder = deps.recorder ?? getRecorder()
  switch (op) {
    case 'start': {
      const status = recorder.status()
      if (status.state === 'recording') {
        return { ok: false, code: 'already-recording', error: `recording ${status.id} is already running — stop it first`, id: status.id }
      }
      const capture = args.capture_network === true
      const target = text(args.targetId) || recorder.activeTargetId()
      if (capture && target === '') {
        return { ok: false, code: 'target-required', error: 'capture_network needs a target: pass targetId (the tab the agent is driving) or run an action tool first so the recorder learns the active tab' }
      }
      const started = recorder.start({ capture_network: capture, target_id: target })
      if (!started.ok) return started
      if (capture) {
        const network = await (deps.startNetwork ?? defaultStartNetwork)(target)
        if (!network.ok) {
          recorder.discard()
          return { ok: false, code: network.code, error: network.message }
        }
        activeNetworks.set(recorder, network.handle)
      }
      return { ok: true, id: started.id, started_at: started.started_at, capture_network: capture, target_id: target }
    }
    case 'stop': {
      const status = recorder.status()
      if (status.state !== 'recording') {
        return { ok: false, code: 'not-recording', error: 'no recording is running' }
      }
      const network = activeNetworks.get(recorder)
      if (network !== undefined) {
        activeNetworks.delete(recorder)
        await network.stop()
        const buffer = network.state()
        recorder.mergeRequests(buffer.requests, buffer.dropped)
      }
      const stopped = await recorder.stop()
      if (!stopped.ok) return { ...stopped }
      const trace = stopped.trace
      return {
        ok: true,
        id: trace.id,
        path: stopped.path,
        started_at: trace.started_at,
        stopped_at: trace.stopped_at,
        duration_ms: recorder.status().duration_ms,
        capture_network: trace.capture_network,
        steps: trace.steps.length,
        requests: trace.requests.length,
        requests_dropped: trace.requests_dropped,
      }
    }
    case 'status': {
      return { ok: true, ...recorder.status() }
    }
    case 'list': {
      const traces = await recorder.list()
      return { ok: true, traces, total: traces.length }
    }
    case 'show': {
      const id = text(args.id)
      if (id === '') return { ok: false, code: 'id-required', error: 'show needs id' }
      const shown = await recorder.show(id)
      if (!shown.ok) return { ok: false, code: shown.code, error: shown.error }
      return { ok: true, id: shown.trace.id, path: shown.path, trace: shown.trace }
    }
    case 'replay': {
      const id = text(args.id)
      const path = text(args.path)
      if (id === '' && path === '') return { ok: false, code: 'id-required', error: 'replay needs id or path' }
      let loaded: { ok: true; trace: TraceV3 } | { ok: false; code: string; error: string }
      if (path !== '') {
        try {
          const content = await (deps.readTraceFile ?? ((p: string) => readFile(p, 'utf8')))(path)
          const { parseTrace } = await import('./record-trace.ts')
          const parsed = parseTrace(content)
          loaded = parsed.ok ? { ok: true, trace: parsed.trace } : { ok: false, code: 'bad-trace', error: parsed.error }
        } catch (error) {
          loaded = { ok: false, code: 'not-found', error: `could not read ${path}: ${error instanceof Error ? error.message : String(error)}` }
        }
      } else {
        const shown = await recorder.show(id)
        loaded = shown.ok ? { ok: true, trace: shown.trace } : { ok: false, code: shown.code, error: shown.error }
      }
      if (!loaded.ok) return { ok: false, code: loaded.code, error: loaded.error }
      if (typeof deps.execute !== 'function') {
        return { ok: false, code: 'no-executor', error: 'replay needs the tool-layer executor (index wiring)' }
      }
      const result = await replayTrace(loaded.trace, {
        execute: deps.execute,
        stopOnError: args.stop_on_error !== false,
        pause: () => { recorder.pause() },
        resume: () => { recorder.resume() },
      })
      return { ...result }
    }
    default:
      return { ok: false, code: 'bad-op', error: `unsupported op "${String(op)}" — use one of ${RECORD_OPS.join('|')}` }
  }
}
