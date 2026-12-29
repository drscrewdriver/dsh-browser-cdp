/**
 * src/client/overlay-control.ts — task_5_4 / 5_5 / 5_6: panel-side controller
 * for the resident in-page overlay.
 *
 * Transport is the same one the picker uses (worker state polling):
 *   GET  /api/bcdp/overlay          → { eligible, state: { events, ui, ... } }
 *   POST /api/bcdp/overlay { ... }  → { ok, state }
 *   POST /bcdp/api/record-{start|stop|status} → { ok, value | error }
 *
 * Actions arrive through `state.events` (monotonic seq); each seq is delivered
 * exactly once:
 *   quote  → onQuote(targetId) — the panel enables the existing pick flow,
 *            whose M1.6 delivery archives picks/ and inserts the @-chip;
 *   record → bcdp_record start/stop, then refresh the overlay status line;
 *   send   → insert the last stopped trace summary into the composer draft
 *            (plain draft text, never auto-sent).
 *
 * The controller holds no DOM and takes every side effect as a dependency so
 * the whole state machine is testable without a browser.
 */

export interface OverlayLabels {
  quote: string
  record: string
  stop: string
  send: string
  idle: string
  recording: string
  steps: string
}

export interface OverlayUiView {
  recording: boolean
  steps: number
  hasTrace: boolean
}

export interface OverlayEvent {
  seq: number
  action: string
  at?: number
}

export interface OverlayRemoteState {
  enabled?: boolean
  targetId?: string
  code?: string
  message?: string
  seq?: number
  action?: string | null
  events?: OverlayEvent[]
  ui?: Partial<OverlayUiView>
}

export interface OverlayResponse {
  ok?: boolean
  eligible?: boolean
  state?: OverlayRemoteState | null
  code?: string
  error?: string
}

export interface Envelope {
  ok?: boolean
  value?: unknown
  error?: { code?: string; message?: string } | string
  code?: string
}

export interface OverlayControlDeps {
  /** GET/POST /api/bcdp/overlay; resolves to parsed JSON (null on failure). */
  fetchOverlay: (method: 'GET' | 'POST', body?: Record<string, unknown>) => Promise<OverlayResponse | null>
  /** Call bcdp_record's host-side ops through /bcdp/api/record-<op>. */
  postRecord: (op: 'start' | 'stop' | 'status', args?: Record<string, unknown>) => Promise<Envelope | null>
  labels: () => OverlayLabels
  onQuote: (targetId: string) => void | Promise<void>
  insertDraft: (text: string) => boolean | Promise<boolean>
  onError?: (message: string) => void
}

export function summarizeTrace(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const v = value as Record<string, unknown>
  const id = typeof v.id === 'string' && v.id !== '' ? v.id : 'trace'
  const steps = Number.isFinite(Number(v.steps)) ? Number(v.steps) : 0
  const requests = Number.isFinite(Number(v.requests)) ? Number(v.requests) : 0
  const dropped = Number.isFinite(Number(v.requests_dropped)) ? Number(v.requests_dropped) : 0
  const lines = ['[bcdp_record] ' + id]
  lines.push('steps: ' + steps + ' · requests: ' + requests + (dropped > 0 ? ' (dropped ' + dropped + ')' : ''))
  if (typeof v.duration_ms === 'number' && Number.isFinite(v.duration_ms)) lines.push('duration_ms: ' + Math.round(v.duration_ms))
  if (typeof v.path === 'string' && v.path !== '') lines.push('trace: ' + v.path)
  return lines.join('\n')
}

/** The op's value object, or the envelope itself when it is flat. */
function recordValue(res: Envelope): Record<string, unknown> {
  return res.value !== null && typeof res.value === 'object' ? res.value as Record<string, unknown> : res as unknown as Record<string, unknown>
}

export class OverlayControl {
  #deps: OverlayControlDeps
  #enabled = false
  #ineligible = false
  #targetId = ''
  #seenSeq = 0
  #recording = false
  #steps = 0
  #hasTrace = false
  #lastTrace: Record<string, unknown> | null = null
  #busy = false

  constructor(deps: OverlayControlDeps) {
    this.#deps = deps
  }

  view(): OverlayUiView & { enabled: boolean; targetId: string; ineligible: boolean } {
    return { enabled: this.#enabled, targetId: this.#targetId, ineligible: this.#ineligible, recording: this.#recording, steps: this.#steps, hasTrace: this.#hasTrace }
  }

  /** The worker rejected the channel: stop polling/re-injecting until reset. */
  isIneligible(): boolean {
    return this.#ineligible
  }

  resetGate(): void {
    this.#ineligible = false
  }

  #payload(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      targetId: this.#targetId,
      labels: this.#deps.labels(),
      recording: this.#recording,
      steps: this.#steps,
      hasTrace: this.#hasTrace,
      ...extra,
    }
  }

  /** Inject the overlay on a target (or update it in place if already there). */
  async enable(targetId: string): Promise<boolean> {
    if (!targetId) return false
    const res = await this.#deps.fetchOverlay('POST', this.#payload({ enabled: true, targetId }))
    if (res && res.ok !== false && typeof res.state === 'object' && res.state !== null) {
      this.#enabled = true
      this.#targetId = targetId
      this.#ineligible = false
      this.#adoptUi(res.state.ui)
      return true
    }
    if (res && typeof res.code === 'string' && (res.code === 'backend-unsupported' || res.code === 'overlay-unsupported')) {
      this.#ineligible = true
      this.#enabled = false
      this.#targetId = ''
      return false
    }
    this.#enabled = false
    this.#targetId = ''
    this.#deps.onError?.((res && (res.error || res.code)) || 'overlay enable failed')
    return false
  }

  /** Strip the overlay (disable / tab gone / unmount). */
  async detach(): Promise<void> {
    if (!this.#enabled && this.#targetId === '') return
    await this.#deps.fetchOverlay('POST', { enabled: false, targetId: this.#targetId })
    this.#enabled = false
    this.#targetId = ''
  }

  /** Push the current labels + status line to the page. */
  async refresh(): Promise<void> {
    if (!this.#enabled) return
    await this.#deps.fetchOverlay('POST', this.#payload())
  }

  /**
   * Keep the overlay on the tab the panel is currently showing. Off for
   * non-persistent channels (eligible=false) and for a missing target.
   */
  async sync(targetId: string | null, eligible: boolean): Promise<void> {
    if (!eligible || !targetId) {
      await this.detach()
      return
    }
    if (this.#ineligible) return
    if (this.#enabled && this.#targetId === targetId) return
    await this.enable(targetId)
  }

  /** One poll tick: deliver unseen actions, refresh live status, follow tab. */
  async tick(targetId: string | null, eligible: boolean): Promise<void> {
    if (!eligible) {
      await this.detach()
      return
    }
    if (this.#ineligible) {
      // Re-probe eligibility when a target exists again (mode may have been
      // switched back to local): a GET is cheap and authoritative.
      if (!targetId) return
      const probe = await this.#deps.fetchOverlay('GET')
      if (!probe || probe.eligible === false) return
      this.#ineligible = false
    }
    await this.sync(targetId, eligible)
    if (this.#busy) return
    this.#busy = true
    try {
      const res = await this.#deps.fetchOverlay('GET')
      if (res && res.eligible === false) {
        this.#ineligible = true
        this.#enabled = false
        this.#targetId = ''
        return
      }
      const state: OverlayRemoteState | null = res && typeof res.state === 'object' ? res.state : null
      if (state === null) return
      const events = this.#eventsOf(state)
      for (const ev of events) {
        if (!(ev.seq > this.#seenSeq)) continue
        this.#seenSeq = ev.seq
        await this.#handle(ev.action, typeof state.targetId === 'string' && state.targetId !== '' ? state.targetId : this.#targetId)
      }
      if (this.#recording) await this.#pollRecordStatus()
    } finally {
      this.#busy = false
    }
  }

  #eventsOf(state: OverlayRemoteState): OverlayEvent[] {
    if (Array.isArray(state.events)) {
      return state.events.filter((e) => e && typeof e.seq === 'number' && typeof e.action === 'string') as OverlayEvent[]
    }
    if (typeof state.seq === 'number' && state.seq > 0 && typeof state.action === 'string') {
      return [{ seq: state.seq, action: state.action }]
    }
    return []
  }

  #adoptUi(ui: Partial<OverlayUiView> | undefined): void {
    if (!ui || typeof ui !== 'object') return
    // While a local action is in flight, local truth wins; the remote snapshot
    // is only the last state we pushed.
    if (typeof ui.recording === 'boolean') this.#recording = ui.recording
    if (typeof ui.steps === 'number' && Number.isFinite(ui.steps) && ui.steps >= 0) this.#steps = Math.floor(ui.steps)
    if (typeof ui.hasTrace === 'boolean') this.#hasTrace = ui.hasTrace
  }

  async #handle(action: string, targetId: string): Promise<void> {
    if (action === 'quote') {
      if (!targetId) return
      try {
        await this.#deps.onQuote(targetId)
      } catch (error) {
        this.#deps.onError?.(String((error as Error)?.message || error))
      }
      return
    }
    if (action === 'record') {
      await this.#toggleRecord()
      return
    }
    if (action === 'send') {
      await this.#sendSummary()
    }
  }

  async #toggleRecord(): Promise<void> {
    if (!this.#recording) {
      const res = await this.#deps.postRecord('start', {})
      if (!res || res.ok === false) {
        this.#deps.onError?.(errorText(res, 'record start failed'))
        return
      }
      this.#recording = true
      this.#steps = 0
      this.#hasTrace = false
      this.#lastTrace = null
      await this.refresh()
      return
    }
    const res = await this.#deps.postRecord('stop', {})
    if (!res || res.ok === false) {
      const code = errorCode(res)
      if (code === 'not-recording') this.#recording = false
      else this.#deps.onError?.(errorText(res, 'record stop failed'))
      await this.refresh()
      return
    }
    const v = recordValue(res)
    this.#recording = false
    if (Number.isFinite(Number(v.steps))) this.#steps = Number(v.steps)
    this.#hasTrace = true
    this.#lastTrace = v
    await this.refresh()
  }

  async #pollRecordStatus(): Promise<void> {
    const res = await this.#deps.postRecord('status', {})
    if (!res || res.ok === false) return
    const v = recordValue(res)
    const steps = Number(v.steps_so_far)
    if (Number.isFinite(steps) && steps !== this.#steps) {
      this.#steps = Math.max(0, Math.floor(steps))
      await this.refresh()
    }
  }

  async #sendSummary(): Promise<boolean> {
    if (!this.#hasTrace || this.#lastTrace === null) return false
    const text = summarizeTrace(this.#lastTrace)
    if (text === '') return false
    const ok = await this.#deps.insertDraft(text)
    return ok === true
  }
}

function errorCode(res: Envelope | null): string {
  if (!res) return ''
  if (typeof res.error === 'string') return res.error
  if (res.error && typeof res.error === 'object' && typeof res.error.code === 'string') return res.error.code
  return typeof res.code === 'string' ? res.code : ''
}

function errorText(res: Envelope | null, fallback: string): string {
  if (!res) return fallback
  if (res.error && typeof res.error === 'object' && typeof res.error.message === 'string') return res.error.message
  if (typeof res.error === 'string') return res.error
  return typeof res.code === 'string' ? res.code : fallback
}
