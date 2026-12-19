// panel-audit-wire.test.ts -- the wiring that makes a hand action leave a record.
//
// Two layers, because the failure they guard against is the same one:
//   1. the MAPPING (a panel intention -> one line's fields), tested without HTTP;
//   2. the ENTRY POINTS (the real initCastServer handlers), tested through the
//      mounted routes so deleting a `recordPanelAction` call turns a test red.
// The third branch is the honest-degradation one: a write that CANNOT land must
// still let the action through and say `audit: "unlogged"` in the response.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EgoContext } from "../src/types.ts";
type CastCfg = Parameters<typeof initCastServer>[1];
type CastBridge = Parameters<typeof initCastServer>[2];
type CastPanelActions = Parameters<typeof initCastServer>[7];
import { join } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  classifyInputType,
  PANEL_ACTIONS,
  payloadLength,
  recordPanelAction,
  refusalReason,
  withAudit,
} from '../src/cast/panel-audit-wire.ts'
import { initCastServer, EGO_CLOSE_ROUTE, EGO_INPUT_ROUTE } from '../src/cast-server.ts'

// Hermeticity: ensureWorker() reads a real worker-state file; point the state dir
// somewhere that can never hold one so a live worker cannot answer for the test.
process.env.EGO_LINUX_STATE_DIR = join(tmpdir(), `bcdp-panel-audit-state-${Date.now()}`)

// The audit root is resolved from `$DSH_HOME` (blank = unset) by src/dsh-home.ts,
// so it has to move too: inheriting the developer's or CI runner's real DSH_HOME
// would leave the log outside the temp home and make every read below ENOENT.
const ORIGINAL = {
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  DSH_HOME: process.env.DSH_HOME,
}
let home = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'bcdp-panel-audit-'))
  process.env.USERPROFILE = home
  process.env.HOME = home
  process.env.DSH_HOME = join(home, '.dsh')
})

afterEach(() => {
  for (const [key, original] of Object.entries(ORIGINAL) as Array<['HOME' | 'USERPROFILE' | 'DSH_HOME', string | undefined]>) {
    if (original === undefined) delete process.env[key]
    else process.env[key] = original
  }
})

function auditLines(): Array<Record<string, unknown>> {
  const file = join(home, '.dsh', 'cache', 'dsh-browser-cdp', 'panel-audit.log')
  return readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
}

// ── layer 1: the mapping ────────────────────────────────────────────────────

describe('classifyInputType', () => {
  it('maps the pointer/IME types onto the four declared classes', () => {
    expect(classifyInputType('mousePressed')).toBe('click')
    expect(classifyInputType('mouseReleased')).toBe('click')
    expect(classifyInputType('mouseWheel')).toBe('scroll')
    expect(classifyInputType('insertText')).toBe('type')
    expect(classifyInputType('keyDown')).toBe('type')
    expect(classifyInputType('keyUp')).toBe('type')
  })

  it('leaves a hover and an unknown type unclassified (no line, no noise)', () => {
    expect(classifyInputType('mouseMoved')).toBeNull()
    expect(classifyInputType('clipboardRead')).toBeNull()
    expect(classifyInputType(undefined)).toBeNull()
  })
})

describe('payloadLength / refusalReason', () => {
  it('reports the length of typed text and never the text itself', () => {
    expect(payloadLength({ text: 'hunter2' })).toBe(7)
    expect(payloadLength({ key: 'Enter' })).toBe(5)
    expect(payloadLength({ x: 1, y: 2 })).toBe(0)
  })

  it('prefers reason over code over error, and ignores non-strings', () => {
    expect(refusalReason({ error: 'e', code: 'c', reason: 'r' })).toBe('r')
    expect(refusalReason({ error: 'e', code: 'c' })).toBe('c')
    expect(refusalReason({ error: { nested: true } })).toBe('')
    expect(refusalReason(null)).toBe('')
  })
})

describe('recordPanelAction', () => {
  it('writes one human/panel line with the site fields', () => {
    const outcome = recordPanelAction({
      kind: 'type',
      action: PANEL_ACTIONS.type,
      target: 'tab-7',
      ok: true,
      door: 'worker',
      payloadLen: 6,
    })
    expect(outcome).toBe('logged')
    const [line] = auditLines()
    expect(line.actor).toBe('human')
    expect(line.tool).toBe('panel')
    expect(line.action).toBe('type')
    expect(line.door).toBe('worker')
    expect(line.effect).toBe('dispatched')
    expect(line.target).toBe('tab-7')
    expect(line.payloadLen).toBe(6)
    expect(typeof line.ts).toBe('number')
  })

  it('marks a refused action as such and keeps the reason', () => {
    recordPanelAction({ kind: 'tab', action: PANEL_ACTIONS.tabClose, target: 't1', ok: false, door: 'http', reason: 'last-tab' })
    const [line] = auditLines()
    expect(line.effect).toBe('refused')
    expect(line.reason).toBe('last-tab')
  })
})

describe('withAudit', () => {
  it('returns the body untouched when the line exists', () => {
    const body = { ok: true, value: 1 }
    expect(withAudit(body, 'logged')).toBe(body)
  })

  it('adds the marker when no line exists, without dropping the body', () => {
    expect(withAudit({ ok: false, error: 'x' }, 'unlogged')).toEqual({ ok: false, error: 'x', audit: 'unlogged' })
  })

  it('still answers an object when the body was not one', () => {
    expect(withAudit(undefined, 'unlogged')).toEqual({ ok: false, audit: 'unlogged' })
  })
})

// ── layer 2: the mounted entry points ───────────────────────────────────────

class MockRes {
  statusCode = 0
  headers: Record<string, unknown> = {}
  body: unknown = null
  writeHead(code: number, hs?: Record<string, unknown>) { this.statusCode = code; Object.assign(this.headers, hs ?? {}); return this }
  setHeader(k: string, v: unknown) { this.headers[k] = v }
  end(chunk?: unknown) { if (chunk !== undefined) this.body = chunk }
  json() { return JSON.parse(String(this.body)) as Record<string, unknown> }
}

interface Handlers { [path: string]: (req: unknown, res: unknown) => Promise<void> }

/** A request whose body reads like a real IncomingMessage. */
function reqOf(body: unknown) {
  return {
    headers: { cookie: 'dsh-auth-abc=1' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body))
    },
  }
}

function mount(opts: { closeCliTab?: (targetId: string) => Promise<{ ok: boolean; reason: string }>; panelActions?: unknown }): Handlers {
  const handlers: Handlers = {}
  const webServer = {
    register: (o: { path: string; handler: (req: unknown, res: unknown) => Promise<void> }) => {
      handlers[o.path] = o.handler
      return () => {}
    },
  }
  const ctx = {
    get: (name: string) => (name === 'webServer' ? webServer : undefined),
    subprocess: { spawn: () => { throw new Error('no subprocess under test') } },
    effect: () => {},
    logger: { info: () => {}, warn: () => {} },
  } as unknown as EgoContext
  initCastServer(
    ctx,
    { captureBackend: 'auto', streamProfile: 'balanced' } as unknown as CastCfg,
    { onChange: () => () => {}, source: () => ({}) } as unknown as CastBridge,
    null,
    undefined,
    undefined,
    null,
    (opts.panelActions ?? null) as unknown as CastPanelActions,
    null,
    opts.closeCliTab,
  )
  return handlers
}

describe('a mounted panel route writes the line', () => {
  it('a panel click with no live browser is still recorded, and the answer says so', async () => {
    const h = mount({})
    const res = new MockRes()
    await h[EGO_INPUT_ROUTE](reqOf({ type: 'mousePressed', x: 10, y: 20, targetId: 'tab-3' }), res)
    expect(res.statusCode).toBe(400)
    const [line] = auditLines()
    expect(line.action).toBe('click')
    expect(line.effect).toBe('refused')
    expect(line.target).toBe('tab-3')
    expect(line.door).toBe('http')
  })

  it('a scroll and a type each produce their own line', async () => {
    const h = mount({})
    await h[EGO_INPUT_ROUTE](reqOf({ type: 'mouseWheel', deltaY: 120, targetId: 'tab-3' }), new MockRes())
    await h[EGO_INPUT_ROUTE](reqOf({ type: 'insertText', text: 'hello', targetId: 'tab-3' }), new MockRes())
    const lines = auditLines()
    expect(lines.map((l) => l.action)).toEqual(['scroll', 'type'])
    expect(lines[1].payloadLen).toBe(5)
    // The text itself never reaches the log.
    expect(JSON.stringify(lines)).not.toContain('hello')
  })

  it('a hover is not an action and writes nothing', async () => {
    const h = mount({})
    await h[EGO_INPUT_ROUTE](reqOf({ type: 'mouseMoved', x: 3, y: 4, targetId: 'tab-3' }), new MockRes())
    expect(() => auditLines()).toThrow()
  })

  it('closing a tab records tab-close with the refusal reason', async () => {
    const h = mount({ closeCliTab: async () => ({ ok: false, reason: 'last-tab' }) })
    const res = new MockRes()
    await h[EGO_CLOSE_ROUTE](reqOf({ targetId: 'tab-9' }), res)
    expect(res.statusCode).toBe(409)
    const [line] = auditLines()
    expect(line.action).toBe('tab-close')
    expect(line.effect).toBe('refused')
    expect(line.reason).toBe('last-tab')
    expect(line.target).toBe('tab-9')
  })

  it('switching a tab records tab-switch', async () => {
    const h = mount({ panelActions: { switchTab: async () => ({ ok: true }) } })
    const res = new MockRes()
    await h['/api/bcdp/switch-tab'](reqOf({ targetId: 'tab-4' }), res)
    expect(res.statusCode).toBe(200)
    const [line] = auditLines()
    expect(line.action).toBe('tab-switch')
    expect(line.effect).toBe('dispatched')
  })
})

describe('a failed write degrades honestly', () => {
  it('the action still happens and the answer carries audit:"unlogged"', async () => {
    // Point the home at a FILE: mkdir of `file/.dsh/cache/...` must fail.
    const blocker = join(home, 'not-a-directory')
    mkdirSync(home, { recursive: true })
    writeFileSync(blocker, 'x')
    process.env.USERPROFILE = blocker
    process.env.HOME = blocker
    process.env.DSH_HOME = join(blocker, '.dsh')

    const h = mount({ closeCliTab: async () => ({ ok: true, reason: 'closed' }) })
    const res = new MockRes()
    await h[EGO_CLOSE_ROUTE](reqOf({ targetId: 'tab-1' }), res)
    expect(res.statusCode).toBe(200)
    expect(res.json().ok).toBe(true)
    expect(res.json().audit).toBe('unlogged')
  })
})
