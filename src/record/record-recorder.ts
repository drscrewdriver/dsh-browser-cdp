/**
 * src/record/record-recorder.ts — the session Recorder (plan
 * record-replay-cdp, task_1_3).
 *
 * A plain state machine — idle → recording → stopped — that buffers action
 * steps (begin/end around a tool call) and network requests (fed by
 * record-network.ts), correlates them on stop and writes ONE TraceV3 file.
 * Everything time- or IO-shaped is injectable, so the tests drive it with a
 * fake clock and a temp state dir.
 *
 * Single source of truth for the live recording is this module-level
 * singleton (`getRecorder()`); index.ts only ever calls into it.
 */
import { mkdir as fsMkdir, readdir as fsReaddir, readFile as fsReadFile, writeFile as fsWriteFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { resolveEgoStateDir } from '../login-import.ts'
import {
  TRACE_CHANNEL,
  TRACE_REQUEST_CAP,
  TRACE_VERSION,
  capRequests,
  correlateRequests,
  parseTrace,
  redactUrl,
  serializeTrace,
  type RequestEntry,
  type Step,
  type TraceSummary,
  type TraceV3,
} from './record-trace.ts'

export type RecorderState = 'idle' | 'recording' | 'stopped'

export interface RecorderDeps {
  /** Clock in epoch milliseconds (tests inject a fake one). */
  now?: () => number
  /** State dir override; defaults to resolveEgoStateDir() (resolved per call). */
  stateDir?: string | (() => string)
  idGen?: (now: number) => string
  readFile?: (path: string) => Promise<string>
  writeFile?: (path: string, data: string) => Promise<void>
  readdir?: (path: string) => Promise<string[]>
  mkdir?: (path: string) => Promise<void>
  requestCap?: number
}

export interface RecorderStartOptions {
  capture_network?: boolean
  target_id?: string
}

export interface RecorderStatus {
  state: RecorderState
  recording: boolean
  paused: boolean
  id: string
  started_at: string
  capture_network: boolean
  target_id: string
  steps_so_far: number
  requests_so_far: number
  requests_dropped: number
  duration_ms: number
}

export interface StepOutcome {
  ok: boolean
  error?: string
  /** Redacted page URL the step ran on (optional). */
  frame?: string
}

export interface StopOk {
  ok: true
  trace: TraceV3
  path: string
}

export interface StopErr {
  ok: false
  code: string
  error: string
}

const TRACE_ID_SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export class Recorder {
  #deps: RecorderDeps
  #now: () => number
  #state: RecorderState = 'idle'
  #paused = false
  #id = ''
  #startedAt = 0
  #startedIso = ''
  #stoppedAt = 0
  #captureNetwork = false
  #targetId = ''
  #lastTargetId = ''
  #steps: Step[] = []
  #pending = new Map<number, Step>()
  #nextStepId = 1
  #requests: RequestEntry[] = []
  #requestsDropped = 0
  #requestCap: number
  #lastTrace: TraceV3 | null = null
  #lastPath = ''

  constructor(deps: RecorderDeps = {}) {
    this.#deps = deps
    this.#now = deps.now ?? (() => Date.now())
    this.#requestCap = Math.max(0, Math.floor(deps.requestCap ?? TRACE_REQUEST_CAP))
  }

  // ── paths ────────────────────────────────────────────────────────────────
  stateDir(): string {
    const dir = this.#deps.stateDir
    if (typeof dir === 'function') return dir()
    if (typeof dir === 'string' && dir !== '') return dir
    return resolveEgoStateDir()
  }

  tracesDir(): string {
    return join(this.stateDir(), 'traces')
  }

  // ── state machine ────────────────────────────────────────────────────────
  /** True while a recording is running and not paused (replay pauses it). */
  isActive(): boolean {
    return this.#state === 'recording' && !this.#paused
  }

  state(): RecorderState {
    return this.#state
  }

  paused(): boolean {
    return this.#paused
  }

  start(options: RecorderStartOptions = {}): { ok: true; id: string; started_at: string } | { ok: false; code: string; error: string } {
    if (this.#state === 'recording') {
      return { ok: false, code: 'already-recording', error: `recording ${this.#id} is already running — stop it first` }
    }
    const started = this.#now()
    const id = this.#deps.idGen ? this.#deps.idGen(started) : `rec-${started}-${randomBytes(3).toString('hex')}`
    this.#id = id
    this.#startedAt = started
    this.#startedIso = new Date(started).toISOString()
    this.#stoppedAt = 0
    this.#captureNetwork = options.capture_network === true
    this.#targetId = typeof options.target_id === 'string' ? options.target_id : ''
    this.#steps = []
    this.#pending.clear()
    this.#nextStepId = 1
    this.#requests = []
    this.#requestsDropped = 0
    this.#paused = false
    this.#lastTrace = null
    this.#lastPath = ''
    this.#state = 'recording'
    return { ok: true, id, started_at: this.#startedIso }
  }

  /**
   * Pause capture (replay calls this so replayed actions never enter the
   * trace). Only a running recording can pause; returns false otherwise.
   */
  pause(): boolean {
    if (this.#state !== 'recording') return false
    this.#paused = true
    return true
  }

  resume(): boolean {
    if (this.#state !== 'recording' || !this.#paused) return false
    this.#paused = false
    return true
  }

  /** Abandon the current recording without writing anything (start failed). */
  discard(): void {
    this.#state = 'idle'
    this.#paused = false
    this.#id = ''
    this.#steps = []
    this.#pending.clear()
    this.#requests = []
    this.#requestsDropped = 0
  }

  /**
   * Stop, correlate, and write `<stateDir>/traces/<id>.json` in one go. A
   * write failure is reported and the recording stays stoppable (retry stop).
   */
  async stop(): Promise<StopOk | StopErr> {
    if (this.#state !== 'recording') {
      return { ok: false, code: 'not-recording', error: 'no recording is running' }
    }
    const stopped = this.#now()
    const steps = this.#steps.map((item) => ({ ...item }))
    const capped = capRequests(this.#requests, this.#requestsDropped, this.#requestCap)
    const requests = correlateRequests(steps, capped.requests)
    const trace: TraceV3 = {
      version: TRACE_VERSION,
      id: this.#id,
      started_at: this.#startedIso,
      stopped_at: new Date(stopped).toISOString(),
      channel: TRACE_CHANNEL,
      capture_network: this.#captureNetwork,
      steps,
      requests,
      requests_dropped: capped.requests_dropped,
    }
    const dir = this.tracesDir()
    const path = join(dir, `${this.#id}.json`)
    try {
      await (this.#deps.mkdir ?? (async (d: string) => { await fsMkdir(d, { recursive: true }) }))(dir)
      await (this.#deps.writeFile ?? (async (p: string, data: string) => { await fsWriteFile(p, data, 'utf8') }))(path, serializeTrace(trace))
    } catch (error) {
      return { ok: false, code: 'write-failed', error: `could not write ${path}: ${error instanceof Error ? error.message : String(error)}` }
    }
    this.#stoppedAt = stopped
    this.#paused = false
    this.#state = 'stopped'
    this.#pending.clear()
    this.#lastTrace = trace
    this.#lastPath = path
    return { ok: true, trace, path }
  }

  /** The trace produced by the most recent stop() in this process. */
  lastTrace(): TraceV3 | null {
    return this.#lastTrace
  }

  lastPath(): string {
    return this.#lastPath
  }

  status(): RecorderStatus {
    const running = this.#state === 'recording'
    const duration = running
      ? Math.max(0, this.#now() - this.#startedAt)
      : this.#state === 'stopped' ? Math.max(0, this.#stoppedAt - this.#startedAt) : 0
    return {
      state: this.#state,
      recording: running,
      paused: this.#paused,
      id: this.#id,
      started_at: this.#startedIso,
      capture_network: this.#captureNetwork,
      target_id: this.#targetId || this.#lastTargetId,
      steps_so_far: this.#steps.length + this.#pending.size,
      requests_so_far: this.#requests.length,
      requests_dropped: this.#requestsDropped,
      duration_ms: duration,
    }
  }

  // ── steps ────────────────────────────────────────────────────────────────
  /** Open a step for an action-tool call; null when not actively recording. */
  beginStep(tool: string, args: Record<string, unknown>, frame?: string): number | null {
    if (!this.isActive()) return null
    const stepId = this.#nextStepId++
    const step: Step = { step_id: stepId, tool, args, at: this.#now(), ok: false }
    if (typeof frame === 'string' && frame !== '') step.frame = redactUrl(frame)
    this.#pending.set(stepId, step)
    return stepId
  }

  /** Close a step opened by beginStep; unknown ids are ignored (null). */
  endStep(stepId: number, outcome: StepOutcome): Step | null {
    const step = this.#pending.get(stepId)
    if (step === undefined) return null
    this.#pending.delete(stepId)
    step.ok = outcome.ok === true
    if (typeof outcome.error === 'string' && outcome.error !== '') step.error = outcome.error
    if (typeof outcome.frame === 'string' && outcome.frame !== '') step.frame = redactUrl(outcome.frame)
    this.#steps.push(step)
    return step
  }

  /** Convenience for tests / synchronous bookkeeping. */
  recordStep(tool: string, args: Record<string, unknown>, outcome: StepOutcome): Step | null {
    const id = this.beginStep(tool, args, outcome.frame)
    return id === null ? null : this.endStep(id, outcome)
  }

  // ── network ──────────────────────────────────────────────────────────────
  /** Remember the tab the agent is driving (used when capture_network starts). */
  noteTarget(targetId: string): void {
    const id = String(targetId ?? '').trim()
    if (id !== '') this.#lastTargetId = id
  }

  /** Target to attach network capture to: explicit start target, else last noted. */
  activeTargetId(): string {
    return this.#targetId || this.#lastTargetId
  }

  /**
   * Merge the final buffer of a network capture (called by the record tool on
   * stop, before `stop()` correlates). Earlier live adds are kept; the cap and
   * the dropped count cover the union.
   */
  mergeRequests(entries: readonly RequestEntry[], dropped = 0): void {
    const merged = [
      ...this.#requests,
      ...entries.map((entry) => ({
        step_id: null,
        method: String(entry.method ?? ''),
        url: redactUrl(entry.url),
        status: typeof entry.status === 'number' ? entry.status : null,
        frame: redactUrl(entry.frame ?? ''),
        at: Number.isFinite(entry.at) ? entry.at : this.#now(),
      })),
    ]
    const capped = capRequests(merged, this.#requestsDropped + Math.max(0, Math.floor(dropped)), this.#requestCap)
    this.#requests = capped.requests
    this.#requestsDropped = capped.requests_dropped
  }

  /** Append one captured request (redacted, capped). Null when not recording. */
  addRequest(entry: { method: string; url: string; status?: number | null; frame?: string; at?: number }): RequestEntry | null {
    if (!this.isActive()) return null
    if (this.#requests.length >= this.#requestCap) {
      this.#requestsDropped += 1
      return null
    }
    const clean: RequestEntry = {
      step_id: null,
      method: String(entry.method ?? ''),
      url: redactUrl(entry.url),
      status: typeof entry.status === 'number' ? entry.status : null,
      frame: redactUrl(entry.frame ?? ''),
      at: typeof entry.at === 'number' ? entry.at : this.#now(),
    }
    this.#requests.push(clean)
    return clean
  }

  // ── stored traces ────────────────────────────────────────────────────────
  #readFile(path: string): Promise<string> {
    return (this.#deps.readFile ?? ((p: string) => fsReadFile(p, 'utf8')))(path)
  }

  #readdir(path: string): Promise<string[]> {
    return (this.#deps.readdir ?? ((p: string) => fsReaddir(p)))(path)
  }

  async list(): Promise<TraceSummary[]> {
    const dir = this.tracesDir()
    let names: string[]
    try {
      names = await this.#readdir(dir)
    } catch {
      return []
    }
    const out: TraceSummary[] = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const path = join(dir, name)
      try {
        const parsed = parseTrace(await this.#readFile(path))
        if (!parsed.ok) continue
        out.push({ ...summarizeTrace(parsed.trace), path })
      } catch {
        /* unreadable files are skipped, not fatal */
      }
    }
    out.sort((a, b) => (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : 0))
    return out
  }

  async show(idOrFile: string): Promise<{ ok: true; trace: TraceV3; path: string } | { ok: false; code: string; error: string }> {
    const raw = String(idOrFile ?? '').trim()
    const id = raw.endsWith('.json') ? raw.slice(0, -'.json'.length) : raw
    if (id === '' || !TRACE_ID_SAFE.test(id)) return { ok: false, code: 'bad-id', error: 'show needs a trace id (letters, digits, . _ -)' }
    const path = join(this.tracesDir(), `${id}.json`)
    let text: string
    try {
      text = await this.#readFile(path)
    } catch {
      return { ok: false, code: 'not-found', error: `no trace ${id} under ${this.tracesDir()}` }
    }
    const parsed = parseTrace(text)
    if (!parsed.ok) return { ok: false, code: 'bad-trace', error: parsed.error }
    return { ok: true, trace: parsed.trace, path }
  }
}

export function summarizeTrace(trace: TraceV3): Omit<TraceSummary, 'path'> {
  return {
    id: trace.id,
    started_at: trace.started_at,
    stopped_at: trace.stopped_at,
    capture_network: trace.capture_network,
    steps: trace.steps.length,
    requests: trace.requests.length,
    requests_dropped: trace.requests_dropped,
  }
}

let singleton: Recorder | null = null

/** Process-wide recorder shared by the tool face and the step hook. */
export function getRecorder(): Recorder {
  if (singleton === null) singleton = new Recorder()
  return singleton
}

/** Test seam: swap (or clear) the singleton. */
export function setRecorderForTests(recorder: Recorder | null): void {
  singleton = recorder
}
