/**
 * src/obscura/tools.ts — the `bcdp_*` → obscura CDP translation layer.
 *
 * obscura answers the same DevTools protocol a Chrome does (findings §2.3 is the
 * measured matrix), so this module is mostly the existing CDP helpers
 * (`cdp/dom.ts`, `cdp/input.ts`, `cdp/page.ts`) wired to ONE long-lived
 * connection from `obscura/session.ts`.
 *
 * Two rules are structural, not stylistic:
 *
 *  1. A tool this channel cannot answer returns an EXPLICIT error. It never
 *     returns null, and nothing here falls through to the ego runtime — that
 *     path would drive the user's own browser (findings §4.3).
 *  2. Nothing here claims a capability the windowless engine lacks. No captcha
 *     can be solved (no window), cookies survive a PROCESS restart only (not a
 *     connection), and the watch panel's frames are activity-driven.
 */
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { flattenAxTree } from '../cdp/dom.ts'
import { boxModel, nodeAtPoint } from '../cdp/dom.ts'
import { clickAt, fillText, insertText, wheel } from '../cdp/input.ts'
import { captureScreenshot, type PageCall } from '../cdp/page.ts'
import { OBSCURA_SUPPORTED } from '../toolKinds.ts'
import { push as pushConsole, drain as drainConsole, snapshot as snapshotConsole, renderConsole } from '../console-buffer.ts'
import { ObscuraSession, isStaleTargetError, type ObscuraTarget } from './session.ts'

/** Tool names this channel answers (the single source of truth lives in toolKinds.ts). */
export { OBSCURA_SUPPORTED }

/**
 * Tools this channel does NOT answer, with the reason stated in the error.
 *
 * Kept as data so the refusal message, the sealed tool list and the tests all
 * read the same table.
 */
export const OBSCURA_UNSUPPORTED_REASONS: Readonly<Record<string, string>> = {
  bcdp_upload: 'it needs a host-side file input channel the headless serve does not expose',
  bcdp_download: 'it needs a browser download UI, and a headless serve has none',
  bcdp_dialog: 'native browser dialogs only exist when there is a browser UI to attach to',
  bcdp_captcha: 'the serve runs windowless, so a detected challenge could never be completed — use a headed link (cdp / ego-cli) for that',
  wait_for_human: 'the serve runs windowless, so no human can act on its page — use a headed link for that',
  auth_flush: 'cookies are only reloaded from disk when the serve process restarts, so flushing them mid-session would promise something the engine cannot deliver',
  login_import: 'importing a system-browser profile needs the engine\'s own profile format; restart the serve with a copied storage-dir instead',
  bcdp_drag: 'a windowless serve has no verifiable drop target for a synthetic drag sequence',
  bcdp_cdp: 'raw protocol frames would bypass this channel\'s single-connection contract',
}

/** Explicitly refused tool families (matched by prefix, e.g. `bcdp_jev_*`). */
const UNSUPPORTED_PREFIXES: ReadonlyArray<{ prefix: string; reason: string }> = [
  { prefix: 'bcdp_jev_', reason: 'the judgement tools need a review key and are unrelated to the transport' },
]

export interface ObscuraToolMeta {
  /** Managed profile dir (`--storage-dir`), reported by the doctor. */
  storageDir?: string
  /** Resolved binary path, reported by the doctor. */
  servePath?: string
}

type Payload = Record<string, unknown>

// ── small arg helpers (the tool layer receives unknown-shaped JSON) ─────────

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function j(value: unknown): string {
  return JSON.stringify(value)
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (isStaleTargetError(message) || isStaleTargetError(error)) {
    return `${message} — the page belonged to a previous connection. obscura scopes state per websocket, so re-run the call and a fresh page is created.`
  }
  return message
}

// ── session registry (one managed serve = one connection) ───────────────────

let active: { key: string; session: ObscuraSession } | null = null

/** The session for `endpoint` (dialled lazily; a changed endpoint replaces it). */
export function obscuraSessionFor(endpoint: string, wsUrl?: string): ObscuraSession {
  const key = `${endpoint}\u0000${wsUrl ?? ''}`
  if (active !== null && active.key === key) return active.session
  if (active !== null) void active.session.dispose()
  const session = new ObscuraSession({ endpoint, ...(wsUrl === undefined || wsUrl === '' ? {} : { wsUrl }) })
  active = { key, session }
  return session
}

/** Drop the live session (plugin unmount / serve stop). */
export async function disposeObscuraSession(): Promise<void> {
  const current = active
  active = null
  if (current !== null) await current.session.dispose()
}

// ── CDP plumbing ────────────────────────────────────────────────────────────

function pageCall(session: ObscuraSession): PageCall {
  return async (method, params, options) => session.call(method, params, options?.sessionId, options?.timeoutMs)
}

interface EvaluateResult {
  value?: unknown
  description?: string
}

async function evaluate(
  session: ObscuraSession,
  sessionId: string,
  expression: string,
  options: { awaitPromise?: boolean; returnByValue?: boolean } = {},
): Promise<unknown> {
  const result = (await session.call('Runtime.evaluate', {
    expression,
    returnByValue: options.returnByValue !== false,
    awaitPromise: options.awaitPromise === true,
    userGesture: true,
  }, sessionId)) as {
    result?: EvaluateResult
    exceptionDetails?: { text?: string; exception?: { description?: string } }
  }
  if (result?.exceptionDetails !== undefined) {
    const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'evaluation threw'
    throw new Error(detail)
  }
  return result?.result?.value
}

async function pageIdentity(session: ObscuraSession, sessionId: string): Promise<{ url: string; title: string }> {
  const value = (await evaluate(session, sessionId, '({ url: location.href, title: document.title })')) as { url?: unknown; title?: unknown } | undefined
  return {
    url: typeof value?.url === 'string' ? value.url : '',
    title: typeof value?.title === 'string' ? value.title : '',
  }
}

/** `nodeId` + `backendNodeId` for a CSS selector. */
async function nodeFor(session: ObscuraSession, sessionId: string, selector: string): Promise<{ nodeId: number; backendNodeId: number }> {
  const doc = (await session.call('DOM.getDocument', { depth: 0, pierce: false }, sessionId)) as { root?: { nodeId?: number } }
  const rootId = doc?.root?.nodeId
  if (typeof rootId !== 'number') throw new Error('DOM.getDocument returned no root node')
  const found = (await session.call('DOM.querySelector', { nodeId: rootId, selector }, sessionId)) as { nodeId?: number }
  const nodeId = typeof found?.nodeId === 'number' ? found.nodeId : 0
  if (nodeId === 0) throw new Error(`no element matches "${selector}"`)
  const described = (await session.call('DOM.describeNode', { nodeId, depth: 0 }, sessionId)) as { node?: { backendNodeId?: number } }
  const backendNodeId = described?.node?.backendNodeId
  if (typeof backendNodeId !== 'number') throw new Error(`DOM.describeNode carried no backendNodeId for "${selector}"`)
  return { nodeId, backendNodeId }
}

async function scrollOffset(session: ObscuraSession, sessionId: string): Promise<{ x: number; y: number }> {
  const value = (await evaluate(session, sessionId, '({ x: window.scrollX || 0, y: window.scrollY || 0 })')) as { x?: unknown; y?: unknown } | undefined
  return { x: num(value?.x, 0), y: num(value?.y, 0) }
}

/** Viewport-space centre of an element (what Input.* expects). */
async function centreOf(session: ObscuraSession, sessionId: string, selector: string): Promise<{ x: number; y: number; backendNodeId: number }> {
  const ref = await nodeFor(session, sessionId, selector)
  const box = await boxModel(pageCall(session), sessionId, { backendNodeId: ref.backendNodeId }, { scroll: await scrollOffset(session, sessionId) })
  if (!box.ok) throw new Error(`element "${selector}" has no box model: ${box.message}`)
  return { x: box.rect.x + box.rect.width / 2, y: box.rect.y + box.rect.height / 2, backendNodeId: ref.backendNodeId }
}

async function waitForLoad(session: ObscuraSession, sessionId: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const state = await evaluate(session, sessionId, 'document.readyState').catch(() => 'loading')
    if (state === 'complete' || state === 'interactive') return
    if (Date.now() >= deadline) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/**
 * R5 — subscribe the session to console/exception events, once.
 *
 * CDP pushes these events; there is no "read the past" call. So the
 * subscription has to be made before the failure that will be read, and the
 * tool therefore enables it on FIRST USE and never disables it. The alternative
 * — enabling it only inside bcdp_console — would make every first call answer
 * "nothing captured", which is the exact wrong answer.
 *
 * Returns whether the subscription is in place, so the reply can say so rather
 * than implying a clean page.
 */
const consoleSubscribed = new WeakSet<object>()

async function ensureConsoleSubscription(session: ObscuraSession, sessionId: string): Promise<boolean> {
  if (consoleSubscribed.has(session as unknown as object)) return true
  try {
    const sink = session as unknown as {
      on?: (event: string, handler: (payload: unknown) => void) => void
      subscribe?: (event: string, handler: (payload: unknown) => void) => void
    }
    const subscribe = sink.on ?? sink.subscribe
    if (typeof subscribe !== 'function') return false
    subscribe.call(session, 'Runtime.consoleAPICalled', (payload) => {
      const event = payload as { type?: unknown; args?: unknown[] }
      const level = consoleLevelOf(event.type)
      const text = (Array.isArray(event.args) ? event.args : [])
        .map((arg) => consoleArgText(arg))
        .filter((part) => part !== '')
        .join(' ')
      pushConsole(level, text)
    })
    subscribe.call(session, 'Runtime.exceptionThrown', (payload) => {
      const event = payload as { exceptionDetails?: { exception?: { description?: unknown }; text?: unknown } }
      const details = event.exceptionDetails ?? {}
      const description = details.exception?.description ?? details.text ?? ''
      pushConsole('exception', description)
    })
    await session.call('Runtime.enable', {}, sessionId)
    consoleSubscribed.add(session as unknown as object)
    return true
  } catch {
    // A session that cannot subscribe must not fail the tool: the honest answer
    // is "not subscribed", which the caller can act on.
    return false
  }
}

/** CDP console types → our four-ish levels. */
function consoleLevelOf(type: unknown): 'log' | 'info' | 'warn' | 'error' | 'debug' | 'exception' {
  switch (String(type ?? '').toLowerCase()) {
    case 'warning':
    case 'warn':
      return 'warn'
    case 'error':
    case 'assert':
      return 'error'
    case 'info':
      return 'info'
    case 'debug':
      return 'debug'
    default:
      return 'log'
  }
}

/** A RemoteObject's printable form: value first, description for objects/errors. */
function consoleArgText(arg: unknown): string {
  const remote = (arg ?? {}) as { value?: unknown; description?: unknown; unserializableValue?: unknown }
  if (typeof remote.value === 'string') return remote.value
  if (remote.value !== undefined && remote.value !== null) return String(remote.value)
  if (typeof remote.unserializableValue === 'string') return remote.unserializableValue
  if (typeof remote.description === 'string') return remote.description
  return ''
}

async function navigate(session: ObscuraSession, url: string, timeoutMs: number): Promise<{ targetId: string; url: string; title: string }> {
  const { targetId, sessionId } = await session.ensureTarget()
  await session.call('Page.navigate', { url }, sessionId, Math.max(timeoutMs, 15000))
  await waitForLoad(session, sessionId, timeoutMs)
  const identity = await pageIdentity(session, sessionId)
  return { targetId, url: identity.url === '' ? url : identity.url, title: identity.title }
}

/**
 * R6 decision, extracted so it can be asserted without a live session: given the
 * element the selector resolved to and the element actually under the click
 * point, is this a covered target? `null` = proceed.
 *
 * Kept pure and exported on purpose — the interesting part of "covered must
 * fail" is the decision, and a decision that can only be tested by driving a
 * real browser is a decision that stops being tested.
 */
export function coveredFailure(input: {
  selector: string
  expectedBackendNodeId: number
  underPoint: { ok: boolean; backendNodeId?: number }
  point: { x: number; y: number }
}): Payload | null {
  const { selector, expectedBackendNodeId, underPoint, point } = input
  if (!underPoint.ok) return null
  if (underPoint.backendNodeId === expectedBackendNodeId) return null
  return {
    ok: false,
    code: 'COVERED',
    retry: 'reobserve',
    actionSent: false,
    selector,
    expectedBackendNodeId,
    underPointBackendNodeId: underPoint.backendNodeId,
    text:
      `click target is covered: the point (${point.x}, ${point.y}) belongs to element ${underPoint.backendNodeId}, ` +
      `not element ${expectedBackendNodeId} which this selector resolved to. No input was dispatched. ` +
      'An overlay, a modal or a sticky header is in the way - dismiss it, or target what is actually on top.',
    hint: 'Find and close the overlay first (bcdp_snapshot shows it), then click again.',
  }
}

async function clickSelector(session: ObscuraSession, sessionId: string, selector: string): Promise<Payload> {
  const centre = await centreOf(session, sessionId, selector)
  // The hit test runs BEFORE the click, not after it.
  //
  // `clickAt` can re-check the point once the events were dispatched, but a
  // click that NAVIGATES makes that re-check meaningless: the fresh document
  // has different backendNodeIds (measured: the next-page link reported "6, not
  // the expected 21" on a click that had in fact worked). So the pre-check
  // answers "what is under this point now" and the post-check answers nothing.
  const before = await nodeAtPoint(pageCall(session), sessionId, centre.x, centre.y)
  // R6 - a covered target FAILS, it does not "succeed with a field".
  //
  // `covered` used to be a boolean in an ok:true payload: the click went out
  // anyway and the caller was told, in a field nobody reads, that the point
  // belonged to another element. A click that lands on an overlay is worse than
  // a click that fails, because the agent then reasons from a state change that
  // never happened - measured on a page with a login mask, 41 clicks silently
  // did nothing while every call reported ok.
  //
  // Only the obscura path enables this: ego goes through Playwright, whose
  // actionability check already waits for and reports interception, and tabbit
  // clicks through page.locator().click(), which does the same. Guarding those
  // again here would refuse clicks their own runtimes have already cleared.
  // (findings F6: the three channels disagreed; this makes the one channel that
  // CAN answer the question answer it honestly.)
  const covered = coveredFailure({ selector, expectedBackendNodeId: centre.backendNodeId, underPoint: before, point: centre })
  if (covered) return covered
  const clicked = await clickAt(pageCall(session), sessionId, { point: { x: centre.x, y: centre.y } })
  if (!clicked.ok) return { ok: false, text: `click failed: ${clicked.message}` }
  return {
    ok: true,
    selector,
    point: clicked.point,
    expectedBackendNodeId: centre.backendNodeId,
    ...(before.ok ? { underPointBackendNodeId: before.backendNodeId } : {}),
  }
}

async function fillSelector(session: ObscuraSession, sessionId: string, selector: string, text: string): Promise<Payload> {
  const ref = await nodeFor(session, sessionId, selector)
  const filled = await fillText(pageCall(session), sessionId, ref.backendNodeId, text)
  if (!filled.ok) return { ok: false, text: `fill failed: ${filled.message}` }
  return { ok: true, selector, text }
}

const KEY_CODES: Readonly<Record<string, number>> = {
  Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, ' ': 32,
}

/** Parse `Control+a` / `Shift+Tab` into a key plus the CDP modifier bitmask. */
function parseKeyCombo(combo: string): { key: string; modifiers: number; windowsVirtualKeyCode?: number } {
  const parts = combo.split('+').filter((part) => part !== '')
  const key = parts.pop() ?? combo
  let modifiers = 0
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'alt') modifiers |= 1
    else if (lower === 'ctrl' || lower === 'control') modifiers |= 2
    else if (lower === 'meta' || lower === 'cmd') modifiers |= 4
    else if (lower === 'shift') modifiers |= 8
  }
  const code = KEY_CODES[key]
  return { key: key === 'Space' ? ' ' : key, modifiers, ...(code === undefined ? {} : { windowsVirtualKeyCode: code }) }
}

async function pressKey(session: ObscuraSession, sessionId: string, combo: string): Promise<Payload> {
  const parsed = parseKeyCombo(combo)
  const base = {
    key: parsed.key,
    modifiers: parsed.modifiers,
    ...(parsed.windowsVirtualKeyCode === undefined ? {} : { windowsVirtualKeyCode: parsed.windowsVirtualKeyCode, nativeVirtualKeyCode: parsed.windowsVirtualKeyCode }),
  }
  await session.call('Input.dispatchKeyEvent', { type: 'keyDown', ...base }, sessionId)
  await session.call('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, sessionId)
  return { ok: true, key: combo }
}

// ── the dispatcher ──────────────────────────────────────────────────────────

/**
 * Run ONE `bcdp_*` call against the obscura serve. Never returns null: an
 * unknown or refused tool answers with an explicit error payload.
 */
export async function executeObscuraTool(
  session: ObscuraSession,
  toolName: string,
  args: Record<string, unknown>,
  meta: ObscuraToolMeta = {},
): Promise<Payload> {
  try {
    return await dispatch(session, toolName, args, meta)
  } catch (error) {
    return { ok: false, text: `${toolName}: ${errorText(error)}`, backend: 'obscura' }
  }
}

async function dispatch(session: ObscuraSession, toolName: string, args: Record<string, unknown>, meta: ObscuraToolMeta): Promise<Payload> {
  switch (toolName) {
    case 'bcdp_status': {
      // `bcdp_status` declares a STRICT output schema (it is the always-resident
      // tool), so the target inventory rides in `raw` rather than as a new
      // property — a new property would cost schema budget on every turn.
      const version = await session.version()
      const targets = await session.listTargets()
      return {
        ok: true,
        available: true,
        backend: 'obscura',
        path: session.endpoint,
        backendKind: 'obscura',
        raw: `${version.product || 'obscura'}; targets=${JSON.stringify(targets)}`,
        guidance: 'obscura is a windowless managed serve: pages render JS, cookies survive a serve RESTART only, and captchas cannot be completed here.',
        overlay: 'activity-driven screencast: the watch panel refreshes when the page changes, not on a fixed clock',
      }
    }
    case 'bcdp_help': {
      return {
        ok: true,
        backend: 'obscura',
        text: [
          `obscura backend active (${session.endpoint}).`,
          `Supported tools (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(', ')}.`,
          'Not available here: upload, download, dialog, captcha, wait_for_human, auth_flush, login_import, drag, cdp, jev_*. For those, activate a headed link (cdp / ego-cli).',
          'One connection = one browser context: tabs and cookies stay coherent within this session, and the connection is rebuilt on demand after a drop.',
        ].join('\n'),
      }
    }
    case 'bcdp_doctor': {
      const version = await session.version()
      const { localBrowserInfo } = await import('../cdp/launcher.ts')
      const live = await localBrowserInfo()
      const storageDir = meta.storageDir !== undefined && meta.storageDir !== '' ? meta.storageDir : ''
      return {
        ok: true,
        backend: 'obscura',
        text: [
          'backend: obscura (managed headless serve)',
          `endpoint: ${session.endpoint}`,
          `product: ${version.product || 'unknown'}`,
          `userAgent: ${version.userAgent || 'unknown'}`,
          `servePath: ${meta.servePath !== undefined && meta.servePath !== '' ? meta.servePath : '(auto-resolved)'}`,
          `pid: ${live?.pid ?? 'not recorded'}`,
          `storageDir: ${storageDir === '' ? '(default <stateDir>/obscura-profile)' : storageDir}`,
          'distinct from lightpanda (no JS) and from the ego links (those drive a real window)',
        ].join('\n'),
      }
    }
    case 'bcdp_space': {
      const op = str(args.op, 'open')
      if (op === 'list') {
        const targets = await session.listTargets()
        return { ok: true, backend: 'obscura', spaces: targets.map((target) => ({ targetId: target.targetId, url: target.url, title: target.title })) }
      }
      // One implicit space: an obscura serve is a single browser context, so
      // "open a space" already exists the moment a page does.
      if (op === 'open') return { ok: true, space: 'obscura', note: 'one implicit space — this connecton owns a single browser context' }
      if (op === 'close') {
        const targets = await session.listTargets()
        for (const target of targets) await session.closeTarget(target.targetId)
        return { ok: true, released: true, closed: targets.length }
      }
      return { ok: false, text: `bcdp_space: unsupported op=${op} on the obscura backend` }
    }
    case 'bcdp_navigate': {
      const url = str(args.url, '')
      if (url === '') return { ok: false, text: 'bcdp_navigate: url is required' }
      const timeoutMs = num(args.timeoutMs, 30000)
      const result = await navigate(session, url, timeoutMs)
      return { ok: true, url: result.url, title: result.title, targetId: result.targetId, backend: 'obscura' }
    }
    case 'bcdp_snapshot': {
      const requested = num(args.maxChars, 8000)
      const maxChars = Math.min(20000, Math.max(256, Math.trunc(requested)))
      const { sessionId, targetId } = await session.ensureTarget()
      const identity = await pageIdentity(session, sessionId)
      const ax = (await session.call('Accessibility.getFullAXTree', {}, sessionId)) as { nodes?: unknown[] }
      const nodes = flattenAxTree((Array.isArray(ax?.nodes) ? ax.nodes : []) as never[])
      const lines: string[] = []
      for (const node of nodes) {
        if (node.ignored) continue
        const name = node.name.trim()
        const role = node.role.trim()
        if (role === '' && name === '') continue
        if (role === 'StaticText' && name === '') continue
        lines.push(name === '' ? role : `${role}: ${name}`)
      }
      const header = [`url: ${identity.url}`, `title: ${identity.title}`, `targetId: ${targetId}`]
      const body = lines.join('\n')
      const text = `${header.join('\n')}\n\n${body}`
      const clipped = text.length > maxChars ? `${text.slice(0, maxChars)}\n... (truncated)` : text
      return {
        ok: true,
        text: clipped,
        format: 'plaintext',
        url: identity.url,
        title: identity.title,
        targetId,
        ...(text.length > maxChars ? { truncated: true, maxCharsUsed: maxChars } : {}),
        backend: 'obscura',
      }
    }
    case 'bcdp_page_info': {
      const { sessionId, targetId } = await session.ensureTarget()
      const value = (await evaluate(session, sessionId, `({
        url: location.href, title: document.title,
        w: window.innerWidth, h: window.innerHeight,
        sx: window.scrollX || 0, sy: window.scrollY || 0,
        pw: document.documentElement ? document.documentElement.scrollWidth : 0,
        ph: document.documentElement ? document.documentElement.scrollHeight : 0,
      })`)) as Record<string, unknown> | undefined
      const detected = /captcha|security verification|安全验证|unusual traffic/i.test(`${str(value?.url)}${str(value?.title)}`)
      return {
        ok: true,
        page: { ...value, targetId },
        humanCheck: { detected, kind: detected ? 'domestic-bot-wall' : null },
        backend: 'obscura',
      }
    }
    case 'bcdp_read_element': {
      const selector = str(args.selector, '')
      if (selector === '') return { ok: false, text: 'bcdp_read_element: selector is required' }
      const what = str(args.what, 'text')
      const { sessionId } = await session.ensureTarget()
      const sel = j(selector)
      const expression = what === 'count'
        ? `document.querySelectorAll(${sel}).length`
        : `(() => {
            const el = document.querySelector(${sel});
            if (!el) return null;
            switch (${j(what)}) {
              case 'html': return el.outerHTML;
              case 'value': return 'value' in el ? el.value : null;
              case 'attribute': return el.getAttribute(${j(str(args.attribute, ''))});
              case 'visible': {
                const style = window.getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return style.visibility !== 'hidden' && style.display !== 'none' && (rect.width > 0 || rect.height > 0);
              }
              case 'enabled': return !('disabled' in el) || el.disabled !== true;
              default: return el.innerText !== undefined ? el.innerText : el.textContent;
            }
          })()`
      const value = await evaluate(session, sessionId, expression)
      if (value === null && what !== 'count') return { ok: false, text: `bcdp_read_element: no element matches "${selector}"` }
      return { ok: true, selector, what, [what === 'count' ? 'count' : 'value']: value, backend: 'obscura' }
    }
    case 'bcdp_js': {
      const expression = str(args.expression, '')
      if (expression === '') return { ok: false, text: 'bcdp_js: expression is required', backend: 'obscura' }
      const { sessionId } = await session.ensureTarget()
      const result = await evaluate(session, sessionId, expression, { awaitPromise: true })
      return { ok: true, result: result ?? null, backend: 'obscura' }
    }
    case 'bcdp_click': {
      const { sessionId } = await session.ensureTarget()
      const selector = str(args.selector, str(args.loc, ''))
      if (selector === '') {
        const x = num(args.x, Number.NaN)
        const y = num(args.y, Number.NaN)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, text: 'bcdp_click: pass a selector (or x and y viewport coordinates)' }
        const clicked = await clickAt(pageCall(session), sessionId, { point: { x, y }, ...(args.double === true ? { clickCount: 2 } : {}) })
        if (!clicked.ok) return { ok: false, text: `click failed: ${clicked.message}` }
        return { ok: true, point: clicked.point, hit: clicked.hit, backend: 'obscura' }
      }
      const result = await clickSelector(session, sessionId, selector)
      return { ...result, backend: 'obscura' }
    }
    case 'bcdp_fill': {
      const selector = str(args.selector, str(args.loc, ''))
      if (selector === '') return { ok: false, text: 'bcdp_fill: selector is required' }
      const text = str(args.text, str(args.value, ''))
      const { sessionId } = await session.ensureTarget()
      const result = await fillSelector(session, sessionId, selector, text)
      return { ...result, backend: 'obscura' }
    }
    case 'bcdp_key': {
      const { sessionId } = await session.ensureTarget()
      const text = str(args.text, '')
      if (text !== '') {
        const inserted = await insertText(pageCall(session), sessionId, text)
        if (!inserted.ok) return { ok: false, text: `bcdp_key: ${inserted.message}` }
        return { ok: true, text: text.length, backend: 'obscura' }
      }
      const key = str(args.key, '')
      if (key === '') return { ok: false, text: 'bcdp_key: pass key (e.g. Enter, Control+a) or text' }
      const pressed = await pressKey(session, sessionId, key)
      return { ...pressed, backend: 'obscura' }
    }
    case 'bcdp_hover': {
      const { sessionId } = await session.ensureTarget()
      const selector = str(args.selector, '')
      let point: { x: number; y: number }
      if (selector === '') {
        point = { x: num(args.x, 0), y: num(args.y, 0) }
      } else {
        const centre = await centreOf(session, sessionId, selector)
        point = { x: centre.x, y: centre.y }
      }
      await session.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y }, sessionId)
      return { ok: true, point, backend: 'obscura' }
    }
    case 'bcdp_select': {
      const selector = str(args.selector, '')
      if (selector === '') return { ok: false, text: 'bcdp_select: selector is required' }
      const values = args.value === undefined ? [] : Array.isArray(args.value) ? args.value : [args.value]
      const { sessionId } = await session.ensureTarget()
      const wanted = values.map((entry) => {
        if (typeof entry === 'object' && entry !== null) {
          const rec = entry as Record<string, unknown>
          return str(rec.value, str(rec.label, ''))
        }
        return String(entry)
      })
      const value = await evaluate(session, sessionId, `(() => {
        const el = document.querySelector(${j(selector)});
        if (!el) return null;
        const wanted = ${j(wanted)};
        let chosen = '';
        for (const option of Array.from(el.options || [])) {
          if (wanted.includes(option.value) || wanted.includes(option.text)) {
            option.selected = true;
            chosen = option.value;
            if (!el.multiple) break;
          }
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { chosen, value: el.value };
      })()`)
      if (value === null) return { ok: false, text: `bcdp_select: no element matches "${selector}"` }
      return { ok: true, selector, ...(value as object), backend: 'obscura' }
    }
    case 'bcdp_check': {
      const selector = str(args.selector, '')
      if (selector === '') return { ok: false, text: 'bcdp_check: selector is required' }
      const want = args.checked !== false
      const { sessionId } = await session.ensureTarget()
      const value = await evaluate(session, sessionId, `(() => {
        const el = document.querySelector(${j(selector)});
        if (!el) return null;
        const want = ${j(want)};
        if (el.checked !== want) el.click();
        return { checked: el.checked === true, changed: el.checked === want };
      })()`)
      if (value === null) return { ok: false, text: `bcdp_check: no element matches "${selector}"` }
      return { ok: true, selector, ...(value as object), backend: 'obscura' }
    }
    case 'bcdp_scroll': {
      const { sessionId } = await session.ensureTarget()
      const selector = str(args.selector, '')
      if (selector !== '') {
        const done = await evaluate(session, sessionId, `(() => {
          const el = document.querySelector(${j(selector)});
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          return true;
        })()`)
        if (done !== true) return { ok: false, text: `bcdp_scroll: no element matches "${selector}"` }
        return { ok: true, selector, scrolledIntoView: true, backend: 'obscura' }
      }
      const deltaX = num(args.deltaX, 0)
      const deltaY = num(args.deltaY, 0)
      const scroll = await scrollOffset(session, sessionId)
      const viewport = (await evaluate(session, sessionId, '({ w: window.innerWidth, h: window.innerHeight })')) as { w?: unknown; h?: unknown } | undefined
      const centre = { x: num(viewport?.w, 1280) / 2, y: num(viewport?.h, 720) / 2 }
      const wheeled = await wheel(pageCall(session), sessionId, { x: centre.x, y: centre.y, deltaX, deltaY })
      if (!wheeled.ok) return { ok: false, text: `bcdp_scroll: ${wheeled.message}` }
      const after = await scrollOffset(session, sessionId)
      return { ok: true, from: scroll, to: after, backend: 'obscura' }
    }
    case 'bcdp_console': {
      // R5 — the page's own voice.
      //
      // Runtime.consoleAPICalled / Runtime.exceptionThrown are pushed events, so
      // the subscription has to exist BEFORE the failure we want to read. It is
      // enabled on the first bcdp_console call and never disabled: a tool that
      // only started listening when you asked it what happened would always
      // answer "nothing". That is also why the ego path refuses honestly
      // instead of pretending — see the host-side gate.
      const { sessionId } = await session.ensureTarget()
      const op = str(args.op, 'drain')
      const subscribed = await ensureConsoleSubscription(session, sessionId)
      const taken = op === 'peek' ? snapshotConsole() : drainConsole()
      return {
        ok: true,
        op,
        subscribed,
        count: taken.entries.length,
        truncated: taken.truncated,
        ...(taken.dropped > 0 ? { dropped: taken.dropped } : {}),
        text: renderConsole(taken.entries, taken.dropped),
      }
    }
    case 'bcdp_screenshot': {
      const { sessionId } = await session.ensureTarget()
      const format = str(args.format, 'png') === 'jpeg' ? 'jpeg' : 'png'
      const shot = await captureScreenshot(pageCall(session), sessionId, {
        format,
        ...(format === 'jpeg' ? { quality: num(args.quality, 80) } : {}),
      })
      if (!shot.ok) return { ok: false, text: `bcdp_screenshot: ${shot.message}` }
      const requested = str(args.path, '')
      const path = requested !== '' ? requested : join(tmpdir(), `dsh-browser-cdp-obscura-shot-${Date.now()}.${format === 'jpeg' ? 'jpg' : 'png'}`)
      try {
        writeFileSync(path, Buffer.from(shot.data, 'base64'))
      } catch (error) {
        return { ok: false, text: `bcdp_screenshot: cannot write ${path}: ${errorText(error)}` }
      }
      const identity = await pageIdentity(session, sessionId).catch(() => ({ url: '', title: '' }))
      return { ok: true, path, base64: shot.data, bytes: shot.bytes, url: identity.url, title: identity.title, backend: 'obscura' }
    }
    case 'bcdp_tab': {
      const op = str(args.op, 'list')
      if (op === 'list') {
        const targets = await session.listTargets()
        return {
          ok: true,
          tabs: targets.map((target) => ({ ...target, active: target.targetId === session.current })),
          total: targets.length,
          complete: true,
          backend: 'obscura',
        }
      }
      if (op === 'current') {
        const { targetId } = await session.ensureTarget()
        const targets = await session.listTargets()
        const current = targets.find((target) => target.targetId === targetId) ?? { targetId, url: '', title: '' }
        return { ok: true, tab: current, backend: 'obscura' }
      }
      if (op === 'new') {
        const url = str(args.url, '')
        if (url !== '') {
          const navigated = await navigate(session, url, num(args.timeoutMs, 30000))
          return { ok: true, tab: navigated, backend: 'obscura' }
        }
        const created = (await session.call('Target.createTarget', { url: 'about:blank' })) as { targetId?: string }
        const targetId = typeof created?.targetId === 'string' ? created.targetId : ''
        await session.use(targetId)
        return { ok: true, tab: { targetId, url: 'about:blank', title: '' }, backend: 'obscura' }
      }
      if (op === 'switch') {
        const wanted = str(args.target, '')
        if (wanted === '') return { ok: false, text: 'bcdp_tab op=switch: pass target (targetId or a URL substring)' }
        const targets = await session.listTargets()
        const match = targets.find((target) => target.targetId === wanted)
          ?? targets.find((target) => target.url.includes(wanted) || target.title.includes(wanted))
        if (match === undefined) return { ok: false, text: `bcdp_tab op=switch: no tab matches "${wanted}"` }
        await session.use(match.targetId)
        return { ok: true, tab: match, backend: 'obscura' }
      }
      if (op === 'close') {
        const wanted = str(args.target, session.current ?? '')
        const targets = await session.listTargets()
        if (targets.length <= 1) return { ok: false, text: 'bcdp_tab op=close: this is the last page, and it is not closed (obscura keeps one page per space)' }
        const match = targets.find((target) => target.targetId === wanted)
          ?? targets.find((target) => target.url.includes(wanted) || target.title.includes(wanted))
        if (match === undefined) return { ok: false, text: `bcdp_tab op=close: no tab matches "${wanted}"` }
        await session.closeTarget(match.targetId)
        const after = await session.listTargets()
        return { ok: true, closed: match, remaining: after.length, backend: 'obscura' }
      }
      return { ok: false, text: `bcdp_tab: unsupported op=${op} on the obscura backend` }
    }
    case 'bcdp_http': {
      if (str(args.mode, 'browser') === 'server') {
        return { ok: false, text: 'bcdp_http: mode=server needs Node-side fetch, which this channel does not provide; use mode=browser (the serve sends the request with its own cookies/CORS rules)' }
      }
      const url = str(args.url, '')
      if (url === '') return { ok: false, text: 'bcdp_http: url is required' }
      const { sessionId } = await session.ensureTarget()
      const init: Record<string, unknown> = { method: str(args.method, 'GET').toUpperCase() }
      if (args.headers !== undefined) init.headers = args.headers
      if (args.body !== undefined) init.body = str(args.body, '')
      const expression = `(async () => {
        const response = await fetch(${j(url)}, ${j(init)});
        const body = await response.text();
        return { ok: response.ok, status: response.status, headers: Array.from(response.headers.entries()), body: body.slice(0, 200000) };
      })()`
      const value = (await evaluate(session, sessionId, expression, { awaitPromise: true })) as Record<string, unknown> | undefined
      return { ok: true, ...(value ?? {}), backend: 'obscura' }
    }
    case 'bcdp_wait': {
      const op = str(args.op, 'duration')
      const timeoutMs = num(args.timeoutMs, 10000)
      const { sessionId } = await session.ensureTarget()
      if (op === 'duration') {
        const ms = num(args.ms, 1000)
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(ms, timeoutMs))))
        return { ok: true, waitedMs: ms, backend: 'obscura' }
      }
      if (op === 'selector') {
        const selector = str(args.selector, '')
        if (selector === '') return { ok: false, text: 'bcdp_wait op=selector: selector is required' }
        const state = str(args.state, 'visible')
        const deadline = Date.now() + timeoutMs
        for (;;) {
          const present = await evaluate(session, sessionId, `(() => {
            const el = document.querySelector(${j(selector)});
            if (!el) return false;
            if (${j(state)} === 'attached') return true;
            if (${j(state)} === 'hidden') return false;
            if (${j(state)} === 'detached') return false;
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.visibility !== 'hidden' && style.display !== 'none' && (rect.width > 0 || rect.height > 0);
          })()`)
          if (present === true) return { ok: true, selector, state, backend: 'obscura' }
          if (Date.now() >= deadline) return { ok: false, text: `bcdp_wait op=selector: "${selector}" did not reach state "${state}" within ${timeoutMs} ms` }
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      }
      if (op === 'function') {
        const expression = str(args.expression, '')
        if (expression === '') return { ok: false, text: 'bcdp_wait op=function: expression is required' }
        const deadline = Date.now() + timeoutMs
        for (;;) {
          const truthy = await evaluate(session, sessionId, `Boolean(${expression})`, { awaitPromise: true })
          if (truthy === true) return { ok: true, expression, backend: 'obscura' }
          if (Date.now() >= deadline) return { ok: false, text: `bcdp_wait op=function: expression stayed falsy for ${timeoutMs} ms` }
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      }
      if (op === 'load') {
        await waitForLoad(session, sessionId, timeoutMs)
        return { ok: true, state: str(args.state, 'load'), backend: 'obscura' }
      }
      if (op === 'url') {
        const pattern = str(args.pattern, '')
        const deadline = Date.now() + timeoutMs
        for (;;) {
          const current = str(await evaluate(session, sessionId, 'location.href'))
          if (pattern === '' || current.includes(pattern)) return { ok: true, url: current, backend: 'obscura' }
          if (Date.now() >= deadline) return { ok: false, text: `bcdp_wait op=url: "${pattern}" not reached within ${timeoutMs} ms (still at ${current})` }
          await new Promise((resolve) => setTimeout(resolve, 150))
        }
      }
      return { ok: false, text: `bcdp_wait: op=${op} is not available on the obscura backend (supported: duration, selector, function, load, url)` }
    }
    case 'bcdp_script': {
      const script = str(args.script, '')
      if (script === '') return { ok: false, text: 'bcdp_script: script is required', backend: 'obscura' }
      if (args.verbatim === true) {
        return { ok: false, text: 'bcdp_script: verbatim:true promises a bare ego heredoc, which has no equivalent here. Drop verbatim, or activate an ego-cli/CDP link.', backend: 'obscura' }
      }
      const timeoutMs = num(args.timeoutMs, 120000)
      const { sessionId } = await session.ensureTarget()
      return await runScript(session, sessionId, script, timeoutMs)
    }
    default: {
      const prefixReason = UNSUPPORTED_PREFIXES.find((entry) => toolName.startsWith(entry.prefix))
      const reason = prefixReason?.reason ?? OBSCURA_UNSUPPORTED_REASONS[toolName]
      if (reason !== undefined) {
        return {
          ok: false,
          backend: 'obscura',
          text: `${toolName} is not available on the obscura backend: ${reason}. Available here (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(', ')}.`,
        }
      }
      return {
        ok: false,
        backend: 'obscura',
        text: `${toolName} is not available on the obscura backend. Available here (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(', ')}.`,
      }
    }
  }
}

/**
 * `bcdp_script` on obscura: the body runs in the HOST process, and every page
 * operation is a CDP round trip on the one live connection.
 *
 * The preloaded surface is deliberately page-shaped (`page.goto` /
 * `page.evaluate` / `page.click` …) rather than the ego SDK's task-space
 * facade: there are no task spaces on a single-context serve, and pretending
 * otherwise would break the first line of every script written for ego.
 */
async function runScript(session: ObscuraSession, sessionId: string, body: string, timeoutMs: number): Promise<Payload> {
  const logs: string[] = []
  const format = (value: unknown): string => (typeof value === 'string' ? value : (() => { try { return JSON.stringify(value) } catch { return String(value) } })())
  const record = (...values: unknown[]): void => { logs.push(values.map(format).join(' ')) }
  const shimConsole = { log: record, info: record, warn: record, error: record, debug: record }

  const page = {
    goto: async (url: string): Promise<{ url: string; title: string }> => navigate(session, url, Math.min(timeoutMs, 30000)),
    url: async (): Promise<string> => String(await evaluate(session, sessionId, 'location.href')),
    title: async (): Promise<string> => String(await evaluate(session, sessionId, 'document.title')),
    evaluate: async (fnOrExpression: unknown, ...rest: unknown[]): Promise<unknown> => {
      const expression = typeof fnOrExpression === 'function'
        ? `(${fnOrExpression.toString()})(${rest.map((value) => j(value)).join(', ')})`
        : String(fnOrExpression)
      return await evaluate(session, sessionId, expression, { awaitPromise: true })
    },
    text: async (selector: string): Promise<string | null> => (await evaluate(session, sessionId, `document.querySelector(${j(selector)})?.innerText ?? null`)) as string | null,
    content: async (): Promise<string> => String(await evaluate(session, sessionId, 'document.documentElement ? document.documentElement.outerHTML : ""')),
    click: async (selector: string): Promise<Payload> => await clickSelector(session, sessionId, selector),
    fill: async (selector: string, text: string): Promise<Payload> => await fillSelector(session, sessionId, selector, text),
    press: async (key: string): Promise<Payload> => await pressKey(session, sessionId, key),
    screenshot: async (path?: string): Promise<string> => {
      const shot = await captureScreenshot(pageCall(session), sessionId, { format: 'png' })
      if (!shot.ok) throw new Error(shot.message)
      const target = path !== undefined && path !== '' ? path : join(tmpdir(), `dsh-browser-cdp-obscura-script-${Date.now()}.png`)
      writeFileSync(target, Buffer.from(shot.data, 'base64'))
      return target
    },
    waitForSelector: async (selector: string, waitMs = 10000): Promise<boolean> => {
      const deadline = Date.now() + waitMs
      for (;;) {
        const present = await evaluate(session, sessionId, `Boolean(document.querySelector(${j(selector)}))`)
        if (present === true) return true
        if (Date.now() >= deadline) return false
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    },
    sleep: async (ms: number): Promise<void> => { await new Promise((resolve) => setTimeout(resolve, ms)) },
    waitForTimeout: async (ms: number): Promise<void> => { await new Promise((resolve) => setTimeout(resolve, ms)) },
  }

  let timer: NodeJS.Timeout | undefined
  try {
    const factory = new Function('page', 'console', 'browser', 'cdp', `return (async () => { ${body}\n })()`)
    const result = await Promise.race([
      Promise.resolve(factory(page, shimConsole, undefined, undefined)),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`script timed out after ${timeoutMs} ms`)), timeoutMs) }),
    ])
    return { ok: true, stdout: logs.join('\n'), result: result ?? null, backend: 'obscura' }
  } catch (error) {
    const message = errorText(error)
    const hint = /is not defined/.test(message) && /taskSpaces|\bcdp\(/.test(message)
      ? ' (bcdp_script on obscura runs in the host process with page/console preloaded: there are no taskSpaces and no global cdp() on a single-context serve.)'
      : ''
    return { ok: false, stdout: logs.join('\n'), stderr: message + hint, output: message + hint, result: null, error: message + hint, backend: 'obscura' }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Exported for tests: the geometry helper used by click/hover. */
export { centreOf, parseKeyCombo }

/** Page inventory helper for the host's doctor/status paths. */
export async function obscuraTargets(session: ObscuraSession): Promise<ObscuraTarget[]> {
  return session.listTargets()
}

/** Re-exported so the host half can type the session without a second import. */
export type { ObscuraSession }
