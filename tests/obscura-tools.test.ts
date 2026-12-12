import { describe, expect, it } from 'vitest'
import { OBSCURA_SUPPORTED as KIND_SUPPORTED } from '../src/toolKinds.ts'
import { OBSCURA_SUPPORTED, OBSCURA_UNSUPPORTED_REASONS, executeObscuraTool, parseKeyCombo, coveredFailure } from '../src/obscura/tools.ts'
import { CAPTURE_DEADLINE_MS } from '../src/cdp/page.ts'
import { resetConsoleBuffer } from '../src/console-buffer.ts'
import type { ObscuraSession } from '../src/obscura/session.ts'

/**
 * The refusal table is a contract, not a message: an unsupported tool must
 * answer EXPLICITLY and must never hint at another channel's runtime (the whole
 * point of the exec seam is that nothing falls through to the user's browser).
 */
describe('obscura tool surface', () => {
  it('agrees with the toolKinds table (one source of truth, two readers)', () => {
    expect([...OBSCURA_SUPPORTED].sort()).toEqual([...KIND_SUPPORTED].sort())
  })

  it('keeps supported and refused disjoint', () => {
    const refused = Object.keys(OBSCURA_UNSUPPORTED_REASONS)
    for (const name of refused) expect(OBSCURA_SUPPORTED).not.toContain(name)
    expect(refused.length).toBeGreaterThan(0)
  })

  it('states a reason for every refused tool', () => {
    for (const [name, reason] of Object.entries(OBSCURA_UNSUPPORTED_REASONS)) {
      expect(name.startsWith('bcdp_') || name === 'wait_for_human' || name === 'auth_flush' || name === 'login_import').toBe(true)
      expect(reason.length).toBeGreaterThan(20)
    }
  })
})

/** A session stub: the refusal paths must not touch the wire at all. */
const deadSession = {
  endpoint: 'http://127.0.0.1:1',
  call: async () => { throw new Error('the refusal path must not call CDP') },
} as unknown as ObscuraSession

describe('obscura refusals', () => {
  for (const name of Object.keys(OBSCURA_UNSUPPORTED_REASONS)) {
    it(`${name} answers an explicit error`, async () => {
      const out = await executeObscuraTool(deadSession, name, {})
      expect(out.ok).toBe(false)
      expect(out.backend).toBe('obscura')
      const text = String(out.text)
      // No escape-hatch vocabulary: the model must not go looking for another
      // channel when this one declines.
      expect(text).not.toMatch(/falling back|fallback to|switch to the ego|ego runtime/i)
      expect(text).toContain('not available on the obscura backend')
      expect(text).toContain(name)
    })
  }

  it('refuses the review-key family by prefix', async () => {
    const out = await executeObscuraTool(deadSession, 'bcdp_jev_judge', {})
    expect(out).toMatchObject({ ok: false, backend: 'obscura' })
    expect(String(out.text)).toContain('review key')
  })

  it('refuses an unknown bcdp_* tool instead of guessing', async () => {
    const out = await executeObscuraTool(deadSession, 'bcdp_unheard_of', {})
    expect(out.ok).toBe(false)
    expect(String(out.text)).toContain('not available on the obscura backend')
  })
})

/**
 * R5 — bcdp_console is wired into the obscura executor, and it is honest about
 * whether it is actually subscribed.
 *
 * The subscription is the load-bearing part: Runtime events are pushed, so a
 * tool that only started listening when asked what happened would always answer
 * "nothing captured" — the exact wrong answer for a page that threw.
 */
describe('obscura console tool (R5)', () => {
  const sessionStub = (events: Record<string, (payload: unknown) => void>) =>
    ({
      endpoint: 'http://127.0.0.1:1',
      ensureTarget: async () => ({ targetId: 't1', sessionId: 's1' }),
      call: async () => ({}),
      on: (event: string, handler: (payload: unknown) => void) => {
        events[event] = handler
      },
    }) as unknown as ObscuraSession

  it('subscribes to console + exception events and reads them back', async () => {
    resetConsoleBuffer()
    const events: Record<string, (payload: unknown) => void> = {}
    const session = sessionStub(events)
    expect(OBSCURA_SUPPORTED).toContain('bcdp_console')
    const out = await executeObscuraTool(session, 'bcdp_console', { op: 'drain' })
    expect(out.ok).toBe(true)
    // Subscribing is what makes the next page error visible at all.
    expect(typeof events['Runtime.consoleAPICalled']).toBe('function')
    expect(typeof events['Runtime.exceptionThrown']).toBe('function')
    expect(out.subscribed).toBe(true)

    events['Runtime.consoleAPICalled']!({ type: 'error', args: [{ value: 'boom' }] })
    const read = await executeObscuraTool(session, 'bcdp_console', { op: 'drain' })
    expect(String(read.text)).toContain('[error] boom')
    expect(read.count).toBe(1)
  })

  it('reports NOT subscribed instead of pretending, when the session cannot subscribe', async () => {
    resetConsoleBuffer()
    const session = {
      endpoint: 'http://127.0.0.1:1',
      ensureTarget: async () => ({ targetId: 't1', sessionId: 's1' }),
      call: async () => ({}),
    } as unknown as ObscuraSession
    const out = await executeObscuraTool(session, 'bcdp_console', { op: 'drain' })
    expect(out.ok).toBe(true)
    expect(out.subscribed).toBe(false)
    expect(String(out.text)).toBe('no console output captured')
  })
})

/**
 * R6 — a click whose point belongs to another element must FAIL.
 *
 * It used to return ok:true with a `covered: true` field: the events went out
 * anyway and the caller was told, somewhere nobody reads, that the point was
 * someone else's. On a page with a login mask that produced 41 clicks which all
 * reported success and all did nothing — the most expensive kind of failure,
 * because the agent then reasons from a state change that never happened.
 */
describe('obscura covered click (R6)', () => {
  it('proceeds when the point resolves to the element the selector named', () => {
    expect(
      coveredFailure({ selector: '#save', expectedBackendNodeId: 21, underPoint: { ok: true, backendNodeId: 21 }, point: { x: 5, y: 6 } }),
    ).toBeNull()
  })

  it('fails closed when another element owns the point', () => {
    const failure = coveredFailure({
      selector: '#save',
      expectedBackendNodeId: 21,
      underPoint: { ok: true, backendNodeId: 6 },
      point: { x: 5, y: 6 },
    })
    expect(failure).toMatchObject({ ok: false, code: 'COVERED', retry: 'reobserve', actionSent: false })
    // Both ids in the message: "covered" alone does not tell the model what to
    // dismiss or what it actually hit.
    expect(String(failure!.text)).toContain('6')
    expect(String(failure!.text)).toContain('21')
    expect(String(failure!.text)).toContain('No input was dispatched')
  })

  it('does not refuse when the hit test itself could not answer', () => {
    // An unanswerable probe is not evidence of occlusion — same rule the
    // occlusion policy already applies to an empty hit stack.
    expect(
      coveredFailure({ selector: '#save', expectedBackendNodeId: 21, underPoint: { ok: false }, point: { x: 5, y: 6 } }),
    ).toBeNull()
  })
})

/**
 * #31: a capture that never answers must come back as a bounded, retryable
 * failure — not as a 15 s hang. These fixtures never open a socket: the session
 * stub records the deadline the page layer actually sent.
 */
describe('obscura screenshot deadline', () => {
  interface Recorded {
    method: string
    timeoutMs?: number
  }

  function stuckOnCapture(captures: Recorded[]): ObscuraSession {
    return {
      endpoint: 'http://127.0.0.1:1',
      ensureTarget: async () => ({ targetId: 'T-1', sessionId: 'S-1' }),
      call: async (method: string, _params?: unknown, _sessionId?: string, timeoutMs?: number) => {
        if (method === 'Page.captureScreenshot') {
          captures.push({ method, ...(timeoutMs === undefined ? {} : { timeoutMs }) })
          throw new Error(`CDP ${method} timed out after ${timeoutMs}ms`)
        }
        return {}
      },
    } as unknown as ObscuraSession
  }

  it('sends the shared deadline for bcdp_screenshot and answers a retryable failure', async () => {
    const captures: Recorded[] = []
    const out = await executeObscuraTool(stuckOnCapture(captures), 'bcdp_screenshot', {})
    expect(out.ok).toBe(false)
    expect(captures).toHaveLength(1)
    expect(captures[0]!.timeoutMs).toBe(CAPTURE_DEADLINE_MS)
    expect(CAPTURE_DEADLINE_MS).toBe(3500)
    expect(String(out.text)).toContain('retry')
    // The refusal vocabulary contract: never send the model hunting for another channel.
    expect(String(out.text)).not.toMatch(/falling back|fallback to/i)
  })

  it('sends the same deadline through the bcdp_script page.screenshot shim', async () => {
    const captures: Recorded[] = []
    const out = await executeObscuraTool(stuckOnCapture(captures), 'bcdp_script', {
      script: 'await page.screenshot()',
    })
    expect(out.ok).toBe(false)
    expect(captures).toHaveLength(1)
    expect(captures[0]!.timeoutMs).toBe(CAPTURE_DEADLINE_MS)
  })
})

describe('obscura key parsing', () => {
  it('maps combos to the CDP modifier bitmask', () => {
    expect(parseKeyCombo('Enter')).toMatchObject({ key: 'Enter', modifiers: 0, windowsVirtualKeyCode: 13 })
    expect(parseKeyCombo('Control+a')).toMatchObject({ key: 'a', modifiers: 2 })
    expect(parseKeyCombo('Shift+Tab')).toMatchObject({ key: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 })
    expect(parseKeyCombo('Alt+Control+Delete')).toMatchObject({ key: 'Delete', modifiers: 3 })
  })
})
