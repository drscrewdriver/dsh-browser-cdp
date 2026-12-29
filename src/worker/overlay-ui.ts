/**
 * src/worker/overlay-ui.ts — task_5_1 / task_5_2: the resident in-page overlay.
 *
 * Same paradigm as pick-ui.ts: a self-contained IIFE drawn with
 * `Runtime.evaluate`, reporting through a `Runtime.addBinding` channel
 * (`OVERLAY_BINDING`) — no page-side polling. The overlay is a draggable
 * floating ball plus an expandable panel with three actions (quote / record /
 * send) and a live status line.
 *
 * Everything is idempotent: re-running `showOverlay` replaces the previous
 * stale nodes and updates the existing ones in place, so a state refresh never
 * leaves two balls behind. `removeOverlay` strips all three ids (ball, panel,
 * style) and the page-side controller.
 *
 * Locale: labels are passed in by the caller (the panel knows the user's
 * locale); the zh strings below are only last-resort fallbacks.
 */

import type { PageCall } from '../cdp/page.ts'

export const OVERLAY_BINDING = '__dshOverlayAction'
export const OVERLAY_ID_BALL = '__dsh-overlay-ball'
export const OVERLAY_ID_PANEL = '__dsh-overlay-panel'
export const OVERLAY_ID_STYLE = '__dsh-overlay-style'

export const OVERLAY_ACTIONS = ['quote', 'record', 'send'] as const
export type OverlayAction = (typeof OVERLAY_ACTIONS)[number]

export interface OverlayUiLabels {
  quote?: string
  record?: string
  stop?: string
  send?: string
  idle?: string
  recording?: string
  steps?: string
}

export interface OverlayUiState {
  recording?: boolean
  steps?: number
  hasTrace?: boolean
}

export interface OverlayUiOutcome {
  ok: boolean
  code: string
  message: string
}

const FALLBACK: Required<OverlayUiLabels> = {
  quote: '引用',
  record: '录制',
  stop: '停止录制',
  send: '送入对话',
  idle: '○ 空闲',
  recording: '● 录制中',
  steps: ' 步',
}

function resolvedLabels(labels?: OverlayUiLabels): Required<OverlayUiLabels> {
  return {
    quote: labels?.quote || FALLBACK.quote,
    record: labels?.record || FALLBACK.record,
    stop: labels?.stop || FALLBACK.stop,
    send: labels?.send || FALLBACK.send,
    idle: labels?.idle || FALLBACK.idle,
    recording: labels?.recording || FALLBACK.recording,
    steps: labels?.steps || FALLBACK.steps,
  }
}

function resolvedState(state?: OverlayUiState): Required<OverlayUiState> {
  const steps = typeof state?.steps === 'number' && Number.isFinite(state.steps) && state.steps > 0 ? Math.floor(state.steps) : 0
  return { recording: state?.recording === true, steps, hasTrace: state?.hasTrace === true }
}

async function evaluate(call: PageCall, sessionId: string, expression: string): Promise<OverlayUiOutcome> {
  try {
    const result = (await call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: false,
    }, { sessionId, timeoutMs: 6000 })) as { exceptionDetails?: { text?: string; exception?: { description?: string } } }
    if (result && typeof result === 'object' && result.exceptionDetails) {
      const detail = result.exceptionDetails
      return {
        ok: false,
        code: 'ui-eval-failed',
        message: detail.exception?.description || detail.text || 'Runtime.evaluate threw',
      }
    }
    return { ok: true, code: 'ok', message: '' }
  } catch (error) {
    const err = error as { code?: string; message?: string }
    return { ok: false, code: err?.code ?? 'ui-eval-failed', message: err?.message ?? String(error) }
  }
}

/**
 * The page-side program. One IIFE, no bundler. If a live overlay already
 * exists it is updated in place (labels/status/panel) instead of duplicated;
 * stale nodes from an older controller are cleared before rebuilding.
 */
export function overlayExpression(labels?: OverlayUiLabels, state?: OverlayUiState): string {
  const payload = JSON.stringify({
    binding: OVERLAY_BINDING,
    ids: { ball: OVERLAY_ID_BALL, panel: OVERLAY_ID_PANEL, style: OVERLAY_ID_STYLE },
    ui: resolvedLabels(labels),
    state: resolvedState(state),
  })
  return `(() => {
const data = ${payload};
const ID_BALL = data.ids.ball, ID_PANEL = data.ids.panel, ID_STYLE = data.ids.style;
if (!document.getElementById(ID_STYLE)) {
  const style = document.createElement('style');
  style.id = ID_STYLE;
  style.textContent = [
    '#' + ID_BALL + ' { position: fixed; z-index: 2147483647; width: 44px; height: 44px; border-radius: 50%;',
    '  border: 1px solid rgba(148,163,184,0.6); background: rgba(15,23,42,0.92); color: #e2e8f0;',
    '  font: 16px/1 system-ui, sans-serif; cursor: grab; user-select: none; box-sizing: border-box;',
    '  display: flex; align-items: center; justify-content: center; box-shadow: 0 6px 20px rgba(0,0,0,0.35); }',
    '#' + ID_BALL + ':active { cursor: grabbing; }',
    '#' + ID_PANEL + ' { position: fixed; z-index: 2147483647; min-width: 172px; padding: 8px; border-radius: 10px;',
    '  background: rgba(15,23,42,0.96); color: #e2e8f0; font: 12px/1.5 system-ui, sans-serif;',
    '  box-shadow: 0 10px 28px rgba(0,0,0,0.4); display: flex; flex-direction: column; gap: 6px; box-sizing: border-box; }',
    '#' + ID_PANEL + ' .dsh-ov-status { opacity: 0.85; white-space: nowrap; }',
    '#' + ID_PANEL + ' .dsh-ov-row { display: flex; flex-direction: column; gap: 4px; }',
    '#' + ID_PANEL + ' button { cursor: pointer; border: 1px solid #475569; border-radius: 6px; background: #1e293b;',
    '  color: #e2e8f0; padding: 5px 8px; font: inherit; text-align: left; }',
    '#' + ID_PANEL + ' button:hover { background: #334155; }',
    '#' + ID_PANEL + ' button[data-act="record"] { border-color: #f59e0b; }',
  ].join('\\n');
  (document.head || document.documentElement).appendChild(style);
}
const oldBall = document.getElementById(ID_BALL);
if (oldBall && oldBall.__dshOverlayUpdate) {
  oldBall.__dshOverlayUpdate(data.ui, data.state);
  return;
}
if (oldBall) oldBall.remove();
const oldPanel = document.getElementById(ID_PANEL); if (oldPanel) oldPanel.remove();
let pos = { left: Math.max(16, innerWidth - 68), top: Math.max(16, innerHeight - 140) };
try {
  const saved = JSON.parse(localStorage.getItem('__dsh-overlay-pos') || 'null');
  if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
    pos = { left: Math.min(Math.max(0, saved.left), Math.max(0, innerWidth - 44)), top: Math.min(Math.max(0, saved.top), Math.max(0, innerHeight - 44)) };
  }
} catch (e) {}
const ball = document.createElement('div');
ball.id = ID_BALL;
ball.textContent = '◉';
ball.title = data.ui.record;
ball.style.left = pos.left + 'px';
ball.style.top = pos.top + 'px';
const panel = document.createElement('div');
panel.id = ID_PANEL;
panel.style.display = 'none';
const status = document.createElement('div');
status.className = 'dsh-ov-status';
const row = document.createElement('div');
row.className = 'dsh-ov-row';
const btnQuote = document.createElement('button');
btnQuote.dataset.act = 'quote';
const btnRecord = document.createElement('button');
btnRecord.dataset.act = 'record';
const btnSend = document.createElement('button');
btnSend.dataset.act = 'send';
row.appendChild(btnQuote); row.appendChild(btnRecord); row.appendChild(btnSend);
panel.appendChild(status); panel.appendChild(row);
document.documentElement.appendChild(ball);
document.documentElement.appendChild(panel);
function report(action) {
  try { window[data.binding] && window[data.binding](JSON.stringify({ action: action })); } catch (e) {}
}
function render(ui, state) {
  btnQuote.textContent = ui.quote;
  btnRecord.textContent = state.recording ? ui.stop : ui.record;
  btnSend.textContent = ui.send;
  btnSend.style.display = state.hasTrace ? '' : 'none';
  status.textContent = state.recording ? (ui.recording + ' · ' + state.steps + ui.steps) : ui.idle;
  ball.title = ui.record;
}
render(data.ui, data.state);
function placePanel() {
  const left = Math.min(Math.max(4, pos.left + 44), Math.max(4, innerWidth - 190));
  const top = Math.min(Math.max(4, pos.top), Math.max(4, innerHeight - 140));
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
}
function setPos(left, top) {
  pos.left = Math.min(Math.max(0, left), Math.max(0, innerWidth - 44));
  pos.top = Math.min(Math.max(0, top), Math.max(0, innerHeight - 44));
  ball.style.left = pos.left + 'px';
  ball.style.top = pos.top + 'px';
  placePanel();
}
let drag = null;
ball.addEventListener('pointerdown', function (ev) {
  ev.preventDefault();
  drag = { x: ev.clientX, y: ev.clientY, left: pos.left, top: pos.top, moved: false };
  try { ball.setPointerCapture && ball.setPointerCapture(ev.pointerId); } catch (e) {}
});
ball.addEventListener('pointermove', function (ev) {
  if (!drag) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
  if (drag.moved) setPos(drag.left + dx, drag.top + dy);
});
ball.addEventListener('pointerup', function (ev) {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  if (moved) {
    try { localStorage.setItem('__dsh-overlay-pos', JSON.stringify({ left: pos.left, top: pos.top })); } catch (e) {}
    return;
  }
  const open = panel.style.display === 'none';
  panel.style.display = open ? 'flex' : 'none';
  if (open) placePanel();
  try { ball.releasePointerCapture && ball.releasePointerCapture(ev.pointerId); } catch (e) {}
});
btnQuote.addEventListener('click', function () { report('quote'); });
btnRecord.addEventListener('click', function () { report('record'); });
btnSend.addEventListener('click', function () { report('send'); });
ball.__dshOverlayUpdate = render;
window.__dshOverlay = { ball: ball, panel: panel, render: render, report: report };
})()`
}

function removeExpression(): string {
  return `(() => {
const ids = ${JSON.stringify([OVERLAY_ID_BALL, OVERLAY_ID_PANEL, OVERLAY_ID_STYLE])};
for (const id of ids) {
  let el = document.getElementById(id);
  while (el) { el.remove(); el = document.getElementById(id); }
}
try { delete window.__dshOverlay; } catch (e) { window.__dshOverlay = undefined; }
})()`
}

/** Arm the dedicated binding. Runtime.enable is required for bindingCalled. */
export async function armOverlayBinding(call: PageCall, sessionId: string): Promise<OverlayUiOutcome> {
  try {
    await call('Runtime.enable', {}, { sessionId, timeoutMs: 6000 })
    await call('Runtime.addBinding', { name: OVERLAY_BINDING }, { sessionId, timeoutMs: 6000 })
    return { ok: true, code: 'ok', message: '' }
  } catch (error) {
    const err = error as { code?: string; message?: string }
    return { ok: false, code: err?.code ?? 'binding-failed', message: err?.message ?? String(error) }
  }
}

/**
 * Draw (or update in place) the overlay and arm the action binding. Safe to
 * call repeatedly: the existing ball is updated, never duplicated.
 */
export async function showOverlay(
  call: PageCall,
  sessionId: string,
  labels?: OverlayUiLabels,
  state?: OverlayUiState,
): Promise<OverlayUiOutcome> {
  const armed = await armOverlayBinding(call, sessionId)
  if (!armed.ok) return armed
  return evaluate(call, sessionId, overlayExpression(labels, state))
}

/** Re-render labels/status without re-arming the binding. */
export async function updateOverlay(
  call: PageCall,
  sessionId: string,
  labels?: OverlayUiLabels,
  state?: OverlayUiState,
): Promise<OverlayUiOutcome> {
  return evaluate(call, sessionId, overlayExpression(labels, state))
}

/** Remove every trace of the overlay (ball + panel + style). Idempotent. */
export async function removeOverlay(call: PageCall, sessionId: string): Promise<OverlayUiOutcome> {
  return evaluate(call, sessionId, removeExpression())
}

export { removeExpression as overlayRemoveExpression }

/** Parse one binding payload. Anything malformed or unexpected is refused. */
export function parseOverlayAction(payload: string): { ok: true; action: OverlayAction } | { ok: false; code: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return { ok: false, code: 'bad-payload' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, code: 'bad-payload' }
  const keys = Object.keys(parsed as Record<string, unknown>)
  if (keys.length !== 1 || keys[0] !== 'action') return { ok: false, code: 'bad-shape' }
  const action = (parsed as { action?: unknown }).action
  if (typeof action !== 'string' || !(OVERLAY_ACTIONS as readonly string[]).includes(action)) return { ok: false, code: 'bad-action' }
  return { ok: true, action: action as OverlayAction }
}
