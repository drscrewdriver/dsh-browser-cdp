/**
 * src/record/record-trace.ts — the TraceV3 data model (plan record-replay-cdp,
 * task_1_1).
 *
 * Pure data: no I/O, no clocks, no CDP. TraceV3 mirrors the step↔request
 * shape validated upstream (Tencent/BrowserSkill#140 / PR#728):
 *   steps[]    one per action-tool call   (tool/args/at/ok)
 *   requests[] one per network request    (step_id/method/url/status/frame/at)
 *
 * The security contract lives HERE, not only at capture time: every URL that
 * enters a TraceV3 goes through `redactUrl`, and `parseTrace` re-projects only
 * the known fields — a hand-edited trace file cannot smuggle headers, bodies
 * or cookie values back into the tool answer.
 */

export const TRACE_VERSION = 3
export const TRACE_REQUEST_CAP = 1000
export const TRACE_CHANNEL = 'cdp-local'

/** One action-tool call. `args` is the tool input as the model sent it. */
export interface Step {
  step_id: number
  tool: string
  args: Record<string, unknown>
  /** Epoch milliseconds at which the call began. */
  at: number
  ok: boolean
  error?: string
  /** Redacted page URL the step ran on; lets correlation prefer the same frame. */
  frame?: string
}

/** One captured network request. Never carries headers or bodies. */
export interface RequestEntry {
  step_id: number | null
  method: string
  /** Redacted URL (sensitive query parameters replaced by REDACTED). */
  url: string
  status: number | null
  /** Redacted URL of the document that issued the request (may be ''). */
  frame: string
  /** Epoch milliseconds at which requestWillBeSent arrived. */
  at: number
}

export interface TraceV3 {
  version: typeof TRACE_VERSION
  id: string
  started_at: string
  stopped_at: string
  channel: typeof TRACE_CHANNEL
  capture_network: boolean
  steps: Step[]
  requests: RequestEntry[]
  requests_dropped: number
}

/** The shape `op=list` answers with (no step/request bodies). */
export interface TraceSummary {
  id: string
  started_at: string
  stopped_at: string
  capture_network: boolean
  steps: number
  requests: number
  requests_dropped: number
  path: string
}

const SENSITIVE_QUERY = /token|auth|key|sign|secret|password|passwd|pwd|sid|session|cookie|credential/i

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Strip credential-bearing query parameters, userinfo and the fragment.
 * The replacement is a constant (`REDACTED`), never a length-revealing mask.
 */
export function redactUrl(raw: string): string {
  const text = String(raw ?? '')
  if (text === '') return ''
  try {
    const url = new URL(text)
    let changed = false
    for (const name of [...url.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(safeDecode(name))) {
        url.searchParams.set(name, 'REDACTED')
        changed = true
      }
    }
    if (url.username !== '' || url.password !== '') {
      url.username = ''
      url.password = ''
      changed = true
    }
    if (url.hash !== '') {
      url.hash = ''
      changed = true
    }
    // Unchanged URLs keep their original spelling (no URL normalisation drift).
    return changed ? url.toString() : text
  } catch {
    // Not an absolute URL: fall back to a textual pass over its query string.
    return text.replace(/([?&]([^=&#]+)=)[^&#]*/g, (whole, pair: string, key: string) =>
      SENSITIVE_QUERY.test(safeDecode(key)) ? `${pair}REDACTED` : whole,
    )
  }
}

/** True when a query parameter name looks credential-bearing. */
export function isSensitiveParam(name: string): boolean {
  return SENSITIVE_QUERY.test(safeDecode(name))
}

function sanitizeRequest(entry: RequestEntry): RequestEntry {
  const status = entry.status
  return {
    step_id: typeof entry.step_id === 'number' && Number.isFinite(entry.step_id) ? entry.step_id : null,
    method: String(entry.method ?? ''),
    url: redactUrl(entry.url),
    status: typeof status === 'number' && Number.isFinite(status) ? status : null,
    frame: redactUrl(entry.frame ?? ''),
    at: Number.isFinite(entry.at) ? entry.at : 0,
  }
}

function sanitizeStep(step: Step): Step {
  const out: Step = {
    step_id: step.step_id,
    tool: String(step.tool ?? ''),
    args: step.args && typeof step.args === 'object' && !Array.isArray(step.args) ? step.args : {},
    at: Number.isFinite(step.at) ? step.at : 0,
    ok: step.ok === true,
  }
  if (typeof step.error === 'string' && step.error !== '') out.error = step.error
  if (typeof step.frame === 'string' && step.frame !== '') out.frame = redactUrl(step.frame)
  return out
}

/**
 * Bound the request buffer. The cap keeps the FIRST `cap` entries (chronological
 * order) and reports every entry beyond it in `requests_dropped` — the caller
 * may already have counted earlier drops.
 */
export function capRequests(
  requests: readonly RequestEntry[],
  dropped = 0,
  cap: number = TRACE_REQUEST_CAP,
): { requests: RequestEntry[]; requests_dropped: number } {
  const limit = Math.max(0, Math.floor(cap))
  const before = Math.max(0, Math.floor(dropped))
  const kept = requests.slice(0, limit).map(sanitizeRequest)
  return {
    requests: kept,
    requests_dropped: before + Math.max(0, requests.length - limit),
  }
}

/**
 * Attach `step_id` to every request: the most recent step at or before the
 * request's timestamp. When the step recorded a frame URL, a candidate on the
 * SAME frame wins (latest same-frame candidate at or before `at`); requests
 * with no preceding step stay unmatched (`step_id: null`).
 */
export function correlateRequests(steps: readonly Step[], requests: readonly RequestEntry[]): RequestEntry[] {
  const ordered = [...steps].sort((a, b) => a.at - b.at || a.step_id - b.step_id)
  return requests.map((request) => {
    let sameFrame: Step | null = null
    let latest: Step | null = null
    for (const step of ordered) {
      if (step.at > request.at) break
      latest = step
      if (request.frame !== '' && step.frame !== undefined && step.frame === request.frame) sameFrame = step
    }
    const chosen = sameFrame ?? latest
    return { ...request, step_id: chosen === null ? null : chosen.step_id }
  })
}

/** Project to the known TraceV3 fields (drops anything else). */
export function projectTrace(trace: TraceV3): TraceV3 {
  return {
    version: TRACE_VERSION,
    id: trace.id,
    started_at: trace.started_at,
    stopped_at: trace.stopped_at,
    channel: TRACE_CHANNEL,
    capture_network: trace.capture_network === true,
    steps: (Array.isArray(trace.steps) ? trace.steps : []).map(sanitizeStep),
    requests: (Array.isArray(trace.requests) ? trace.requests : []).map(sanitizeRequest),
    requests_dropped: Number.isFinite(trace.requests_dropped) ? Math.max(0, Math.floor(trace.requests_dropped)) : 0,
  }
}

/** JSON text of a trace on disk (2-space indent, human-readable). */
export function serializeTrace(trace: TraceV3): string {
  return JSON.stringify(projectTrace(trace), null, 2)
}

export type ParseTraceResult = { ok: true; trace: TraceV3 } | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Parse and validate trace JSON text (or an already-parsed value). Malformed
 * input is a structured error, never a guess; unknown fields are discarded by
 * the projection.
 */
export function parseTrace(raw: unknown): ParseTraceResult {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'trace is not valid JSON' }
    }
  }
  if (!isRecord(value)) return { ok: false, error: 'trace must be a JSON object' }
  if (value.version !== TRACE_VERSION) {
    return { ok: false, error: `unsupported trace version ${String(value.version)} (expected ${TRACE_VERSION})` }
  }
  if (typeof value.id !== 'string' || value.id === '') return { ok: false, error: 'trace.id must be a non-empty string' }
  if (!Array.isArray(value.steps)) return { ok: false, error: 'trace.steps must be an array' }
  if (!Array.isArray(value.requests)) return { ok: false, error: 'trace.requests must be an array' }

  const steps: Step[] = []
  for (const item of value.steps) {
    if (!isRecord(item)) return { ok: false, error: 'trace.steps entries must be objects' }
    if (typeof item.step_id !== 'number' || typeof item.tool !== 'string') {
      return { ok: false, error: 'trace.steps entries need a numeric step_id and a string tool' }
    }
    if (!isRecord(item.args)) return { ok: false, error: 'trace.steps entries need an args object' }
    steps.push(sanitizeStep({
      step_id: item.step_id,
      tool: item.tool,
      args: item.args,
      at: typeof item.at === 'number' ? item.at : 0,
      ok: item.ok === true,
      ...(typeof item.error === 'string' && item.error !== '' ? { error: item.error } : {}),
      ...(typeof item.frame === 'string' && item.frame !== '' ? { frame: item.frame } : {}),
    }))
  }

  const requests: RequestEntry[] = []
  for (const item of value.requests) {
    if (!isRecord(item)) return { ok: false, error: 'trace.requests entries must be objects' }
    if (typeof item.url !== 'string' || typeof item.method !== 'string') {
      return { ok: false, error: 'trace.requests entries need string method and url' }
    }
    requests.push(sanitizeRequest({
      step_id: typeof item.step_id === 'number' ? item.step_id : null,
      method: item.method,
      url: item.url,
      status: typeof item.status === 'number' ? item.status : null,
      frame: typeof item.frame === 'string' ? item.frame : '',
      at: typeof item.at === 'number' ? item.at : 0,
    }))
  }

  return {
    ok: true,
    trace: {
      version: TRACE_VERSION,
      id: value.id,
      started_at: typeof value.started_at === 'string' ? value.started_at : '',
      stopped_at: typeof value.stopped_at === 'string' ? value.stopped_at : '',
      channel: TRACE_CHANNEL,
      capture_network: value.capture_network === true,
      steps,
      requests,
      requests_dropped: typeof value.requests_dropped === 'number' ? Math.max(0, Math.floor(value.requests_dropped)) : 0,
    },
  }
}
