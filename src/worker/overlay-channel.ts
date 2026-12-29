/**
 * src/worker/overlay-channel.ts — task_5_3: the resident overlay channel.
 *
 * Rides the cast worker's long-lived CDP connection (same as PickChannel):
 * injects the overlay into the ACTIVE target, arms the dedicated
 * `__dshOverlayAction` binding, and records one action per binding event so
 * the panel can poll it (the same state-polling transport pick uses — the
 * worker↔client path is `/api/bcdp/overlay` → `/api/overlay`).
 *
 * Lifecycle:
 *   - attach(targetId, labels, ui)  inject/update on that target
 *   - update(labels, ui)            refresh labels/state only
 *   - detach()                      strip every trace (disable / watch stop)
 *   - retarget(targetId)            tab switch while the overlay is on
 *   - suspend()/resume()            hide during Overlay inspect picking and
 *                                   restore once inspect mode has exited
 */

import type { CdpClient } from './cdp-client.ts'
import type { TargetSessions } from './capture-cdp.ts'
import {
  OVERLAY_BINDING,
  parseOverlayAction,
  removeOverlay,
  showOverlay,
  updateOverlay,
  type OverlayAction,
  type OverlayUiLabels,
  type OverlayUiState,
} from './overlay-ui.ts'

/**
 * task_5_6 — the resident overlay exists only on the persistent local CDP
 * channel. This is the ONE policy predicate: the host proxy uses it to refuse
 * injection on every other mode/backend before the worker is reached.
 */
export function overlayEligibleMode(cdpMode: string | undefined): boolean {
  return cdpMode === 'local'
}

export interface OverlayState {
  enabled: boolean
  targetId: string
  code: string
  message: string
  /** Monotonic action counter; the panel delivers each seq exactly once. */
  seq: number
  action: OverlayAction | null
  at: number
  /** Recent actions in order (capped) so a slow poll cannot lose one. */
  events: Array<{ seq: number; action: OverlayAction; at: number }>
  ui: Required<OverlayUiState>
}

export interface OverlayChannelOptions {
  cdp: CdpClient
  sessions: TargetSessions
  onAction?: (action: OverlayAction, seq: number) => void
  onError?: (code: string, message: string) => void
  now?: () => number
}

function normalizeUi(ui?: OverlayUiState): Required<OverlayUiState> {
  const steps = typeof ui?.steps === 'number' && Number.isFinite(ui.steps) && ui.steps > 0 ? Math.floor(ui.steps) : 0
  return { recording: ui?.recording === true, steps, hasTrace: ui?.hasTrace === true }
}

function normalizeLabels(labels?: OverlayUiLabels): OverlayUiLabels {
  if (labels === null || typeof labels !== 'object') return {}
  const out: OverlayUiLabels = {}
  for (const key of ['quote', 'record', 'stop', 'send', 'idle', 'recording', 'steps'] as const) {
    const value = (labels as Record<string, unknown>)[key]
    if (typeof value === 'string') out[key] = value
  }
  return out
}

export class OverlayChannel {
  #cdp: CdpClient
  #sessions: TargetSessions
  #onAction?: (action: OverlayAction, seq: number) => void
  #onError?: (code: string, message: string) => void
  #now: () => number
  #state: OverlayState = {
    enabled: false,
    targetId: '',
    code: 'idle',
    message: '',
    seq: 0,
    action: null,
    at: 0,
    events: [],
    ui: { recording: false, steps: 0, hasTrace: false },
  }
  #labels: OverlayUiLabels = {}
  #sessionId = ''
  #suspended = false
  #suspendedTarget = ''
  #detachBinding: (() => void) | null = null

  constructor(options: OverlayChannelOptions) {
    this.#cdp = options.cdp
    this.#sessions = options.sessions
    this.#onAction = options.onAction
    this.#onError = options.onError
    this.#now = options.now ?? (() => Date.now())
    // One subscription for the channel's lifetime: events for other targets'
    // sessions (or while disabled) are ignored.
    this.#detachBinding = this.#cdp.on('Runtime.bindingCalled', (params: unknown, eventSessionId?: string) => {
      if (!this.#state.enabled || eventSessionId !== this.#sessionId) return
      const payload = params as { name?: unknown; payload?: unknown }
      if (payload?.name !== OVERLAY_BINDING || typeof payload.payload !== 'string') return
      const parsed = parseOverlayAction(payload.payload)
      if (!parsed.ok) {
        this.#onError?.(parsed.code, `unusable ${OVERLAY_BINDING} payload`)
        return
      }
      const seq = this.#state.seq + 1
      const at = this.#now()
      this.#state = { ...this.#state, seq, action: parsed.action, at, events: [...this.#state.events, { seq, action: parsed.action, at }].slice(-50) }
      this.#onAction?.(parsed.action, seq)
    })
  }

  state(): OverlayState {
    return { ...this.#state, ui: { ...this.#state.ui }, events: this.#state.events.map((e) => ({ ...e })) }
  }

  isSuspended(): boolean {
    return this.#suspended
  }

  /** Inject (or update in place) on one target and arm the binding. */
  async attach(targetId: string, labels?: OverlayUiLabels, ui?: OverlayUiState): Promise<OverlayState> {
    if (typeof targetId !== 'string' || targetId === '') {
      return this.#fail('target-required', 'a targetId is required to show the overlay')
    }
    if (this.#state.enabled && this.#state.targetId !== '' && this.#state.targetId !== targetId) {
      await this.#removeFromCurrent()
    }
    const nextLabels = labels === undefined ? this.#labels : normalizeLabels(labels)
    const nextUi = ui === undefined ? this.#state.ui : normalizeUi(ui)
    this.#labels = nextLabels
    try {
      const session = await this.#sessions.ensure(targetId)
      const call = (method: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }) =>
        this.#sessions.call(targetId, method, params, options?.timeoutMs ?? 6000)
      const shown = await showOverlay(call as never, session.sessionId, nextLabels, nextUi)
      if (!shown.ok) {
        this.#onError?.(shown.code, shown.message)
        return this.#fail(shown.code, shown.message)
      }
      this.#sessionId = session.sessionId
      this.#suspended = false
      this.#suspendedTarget = ''
      this.#state = { ...this.#state, enabled: true, targetId, code: 'ready', message: '', ui: nextUi }
      return this.state()
    } catch (error) {
      const err = error as { code?: string; message?: string }
      return this.#fail(err?.code ?? 'overlay-failed', err?.message ?? String(error))
    }
  }

  /** Refresh labels/status without re-arming the binding. */
  async update(labels?: OverlayUiLabels, ui?: OverlayUiState): Promise<OverlayState> {
    if (!this.#state.enabled || this.#state.targetId === '') return this.state()
    const nextLabels = labels === undefined ? this.#labels : normalizeLabels(labels)
    const nextUi = ui === undefined ? this.#state.ui : normalizeUi(ui)
    try {
      const session = this.#sessions.get(this.#state.targetId)
      if (session === null) return this.#fail('target-gone', 'the overlay target is no longer available')
      const call = (method: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }) =>
        this.#sessions.call(this.#state.targetId, method, params, options?.timeoutMs ?? 6000)
      const res = await updateOverlay(call as never, session.sessionId, nextLabels, nextUi)
      if (!res.ok) {
        this.#onError?.(res.code, res.message)
        return this.#fail(res.code, res.message)
      }
      this.#labels = nextLabels
      this.#state = { ...this.#state, ui: nextUi, code: 'ready', message: '' }
      return this.state()
    } catch (error) {
      const err = error as { code?: string; message?: string }
      return this.#fail(err?.code ?? 'overlay-failed', err?.message ?? String(error))
    }
  }

  /** Strip the overlay; safe to call when already off. */
  async detach(): Promise<OverlayState> {
    await this.#removeFromCurrent()
    this.#suspended = false
    this.#suspendedTarget = ''
    this.#state = { ...this.#state, enabled: false, targetId: '', code: 'idle', message: '' }
    return this.state()
  }

  /** A tab switch: move the overlay to the new target (and clean the old). */
  async retarget(targetId: string): Promise<OverlayState> {
    if (this.#suspended) {
      this.#suspendedTarget = targetId
      return this.state()
    }
    if (!this.#state.enabled) return this.state()
    if (targetId === '' || targetId === this.#state.targetId) return this.state()
    return this.attach(targetId)
  }

  /**
   * Hide while Overlay inspect mode is active: a visible ball would win the
   * hit test and the picker would select our own DOM (spike task_0_3).
   */
  async suspend(): Promise<void> {
    if (!this.#state.enabled) return
    this.#suspendedTarget = this.#state.targetId
    this.#suspended = true
    await this.#removeFromCurrent()
    this.#state = { ...this.#state, enabled: false, code: 'suspended', message: '' }
  }

  /** Restore the overlay after inspect mode exits (or picking is cancelled). */
  async resume(): Promise<OverlayState> {
    if (!this.#suspended) return this.state()
    const targetId = this.#suspendedTarget
    this.#suspended = false
    this.#suspendedTarget = ''
    if (targetId === '') return this.state()
    return this.attach(targetId)
  }

  async #removeFromCurrent(): Promise<void> {
    const targetId = this.#state.targetId
    if (targetId === '') return
    try {
      const session = this.#sessions.get(targetId)
      if (session === null) return
      const call = (method: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }) =>
        this.#sessions.call(targetId, method, params, options?.timeoutMs ?? 6000)
      const res = await removeOverlay(call as never, session.sessionId)
      if (!res.ok) this.#onError?.(res.code, res.message)
    } catch (error) {
      const err = error as { code?: string; message?: string }
      this.#onError?.(err?.code ?? 'overlay-remove-failed', err?.message ?? String(error))
    }
  }

  #fail(code: string, message: string): OverlayState {
    this.#state = { ...this.#state, enabled: false, code, message }
    return this.state()
  }

  dispose(): void {
    this.#detachBinding?.()
    this.#detachBinding = null
  }
}
