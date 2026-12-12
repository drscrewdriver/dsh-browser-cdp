import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  FAILURE_CODES,
  FAILURE_HINTS,
  FAILURE_PROPS,
  MUTATING_TOOLS,
  classifyFailure,
  normalizeFailure,
  retryAdvice,
  withFailureProps,
} from '../src/errors.ts'

describe('classifyFailure', () => {
  const cases: Array<[string, string]> = [
    ['this op is not supported on tabbit backend', 'BACKEND_UNSUPPORTED'],
    ['locator l-12 not found in the current snapshot', 'LOCATOR_NOT_FOUND'],
    ['page.waitForSelector timed out after 5000ms', 'TIMEOUT'],
    ['a native dialog is blocking the page', 'DIALOG_BLOCKING'],
    ['captcha detected, hand off to a human', 'CAPTCHA'],
    ['the user is controlling this space (handoff)', 'USER_CONTROLLING'],
    ['stale space: the task space was reset', 'SPACE_STALE'],
    ['browser is not reachable: CDP channel is closed', 'BROWSER_DOWN'],
    ['navigation failed: net::ERR_NAME_NOT_RESOLVED', 'NAVIGATION_FAILED'],
    ['panel action produced no result (sentinel missing)', 'NO_PAYLOAD'],
    ['url is required for op=response', 'INVALID_ARGS'],
    ['stale ref: @7 belongs to an older snapshot', 'STALE_REF'],
    ['the click target is covered by another element', 'COVERED'],
    ['something nobody has seen before', 'UNKNOWN'],
  ]

  it.each(cases)('maps %j to %s', (message, expected) => {
    expect(classifyFailure(message)).toBe(expected)
  })

  it('covers every declared code', () => {
    const produced = new Set(cases.map(([, code]) => code))
    expect([...produced].sort()).toEqual([...FAILURE_CODES].sort())
  })
})

describe('retryAdvice', () => {
  it('marks the four terminal codes never', () => {
    for (const code of ['CAPTCHA', 'USER_CONTROLLING', 'BACKEND_UNSUPPORTED', 'INVALID_ARGS'] as const) {
      expect(retryAdvice(code)).toBe('never')
    }
  })

  it('asks for a fresh observation when the old locator/state is suspect', () => {
    // STALE_REF belongs here and nowhere else: the ref now names a DIFFERENT
    // element, so retrying it is worse than not retrying at all.
    for (const code of ['TIMEOUT', 'LOCATOR_NOT_FOUND', 'NO_PAYLOAD', 'STALE_REF', 'COVERED'] as const) {
      expect(retryAdvice(code)).toBe('reobserve')
    }
  })

  it('keeps retry for transient transport failures', () => {
    for (const code of ['BROWSER_DOWN', 'NAVIGATION_FAILED', 'SPACE_STALE', 'DIALOG_BLOCKING', 'UNKNOWN'] as const) {
      expect(retryAdvice(code)).toBe('retry')
    }
  })
})

describe('FAILURE_HINTS', () => {
  it('has one actionable hint per code, short enough to read', () => {
    for (const code of FAILURE_CODES) {
      const hint = FAILURE_HINTS[code]
      expect(typeof hint).toBe('string')
      expect(hint.length).toBeGreaterThan(4)
      expect(hint.length).toBeLessThanOrEqual(60)
    }
  })
})

describe('normalizeFailure', () => {
  it('leaves a success value byte-identical', () => {
    const ok = { ok: true, text: 'done' }
    expect(normalizeFailure('bcdp_click', ok)).toBe(ok)
  })

  it('leaves non-objects alone', () => {
    expect(normalizeFailure('bcdp_click', 'boom')).toBe('boom')
    expect(normalizeFailure('bcdp_click', null)).toBe(null)
  })

  it('adds the four fields to an action failure', () => {
    const value = normalizeFailure('bcdp_click', { ok: false, error: 'locator #go not found' })
    expect(value).toMatchObject({
      ok: false,
      code: 'LOCATOR_NOT_FOUND',
      retry: 'reobserve',
      actionSent: true,
      hint: FAILURE_HINTS.LOCATOR_NOT_FOUND,
    })
  })

  it('keeps actionSent false for observers', () => {
    const value = normalizeFailure('bcdp_snapshot', { ok: false, text: 'browser is not reachable' })
    expect(value).toMatchObject({ code: 'BROWSER_DOWN', actionSent: false })
  })

  it('is idempotent once a code is present', () => {
    const explicit = { ok: false, error: 'x', code: 'TIMEOUT', retry: 'never', actionSent: false, hint: 'h' }
    expect(normalizeFailure('bcdp_click', explicit)).toBe(explicit)
  })

  it('treats every mutating tool name as actionSent-capable', () => {
    for (const tool of MUTATING_TOOLS) {
      const value = normalizeFailure(tool, { ok: false, error: 'timed out' }) as {
        actionSent: boolean
      }
      expect(value.actionSent).toBe(true)
    }
  })
})

describe('output schema wiring', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/index.ts', import.meta.url)), 'utf8')

  it('registers the four failure props on every strict tool schema', () => {
    // 12 single/top-level tool schemas spread FAILURE_PROPS; the nested
    // additionalProperties:false objects (live / taskSpaces / ...) do not.
    const spreads = (source.match(/\.\.\.FAILURE_PROPS/g) ?? []).length
    expect(spreads).toBeGreaterThanOrEqual(12)
  })

  it('declares the same four keys in the shared fragment', () => {
    expect(Object.keys(FAILURE_PROPS).sort()).toEqual(['actionSent', 'code', 'hint', 'retry'])
  })

  it('never marks a failure field as required (success results omit them)', () => {
    for (const fragment of Object.values(FAILURE_PROPS)) {
      expect(fragment).not.toHaveProperty('required')
    }
  })

  it('routes every registered tool through the schema declaration helper', () => {
    // The fix for #30 is not per-schema: registerTool() must declare the props on
    // the handle it actually registers, so a tool defined without them (and every
    // legacy ego_* alias) cannot ship a schema that rejects its own failure.
    expect(source).toContain('const declared = declareFailureProps(tool)')
    expect(source).toContain('...declared,')
  })
})

describe('withFailureProps (issue #30)', () => {
  // bcdp_script's schema as it shipped in 1.27.6: strict, declared `hint` but not
  // code / retry / actionSent — so every script failure came back as
  // `"value.code" is not a declared property` with the real error swallowed.
  const bcdpScriptBefore: { type: string; additionalProperties: boolean; properties: Record<string, unknown> } = {
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', required: true },
      stdout: { type: 'string', required: true },
      error: { type: 'string' },
      hint: { type: 'string' },
    },
  }

  /** The host's `additionalProperties: false` complaint, reduced to its rule. */
  const undeclaredKeys = (schema: typeof bcdpScriptBefore, value: Record<string, unknown>): string[] => {
    if (schema.additionalProperties !== false) return []
    return Object.keys(value).filter((key) => !(key in schema.properties))
  }

  it('rejects a normalized failure before the fix and accepts it after', () => {
    const failure = normalizeFailure('bcdp_script', { ok: false, error: 'boom' }) as Record<string, unknown>
    expect(undeclaredKeys(bcdpScriptBefore, failure).sort()).toEqual(['actionSent', 'code', 'retry'])
    expect(undeclaredKeys(withFailureProps(bcdpScriptBefore), failure)).toEqual([])
  })

  it('accepts the failure shape of every declared code', () => {
    const patched = withFailureProps(bcdpScriptBefore)
    for (const code of FAILURE_CODES) {
      const failure = {
        ok: false,
        stdout: '',
        error: 'x',
        ...(normalizeFailure('bcdp_script', { ok: false, error: 'x', code }) as Record<string, unknown>),
      } as Record<string, unknown>
      expect(undeclaredKeys(patched, failure)).toEqual([])
    }
  })

  it('keeps the schema strict and its required markers intact', () => {
    const patched = withFailureProps(bcdpScriptBefore)
    expect(patched.additionalProperties).toBe(false)
    expect(patched.properties.ok).toEqual({ type: 'boolean', required: true })
    expect(Object.keys(patched.properties).sort()).toEqual(['actionSent', 'code', 'error', 'hint', 'ok', 'retry', 'stdout'])
  })

  it('returns the same schema when there is nothing to declare', () => {
    const loose = { type: 'object', additionalProperties: true, properties: {} }
    expect(withFailureProps(loose)).toBe(loose)
    const json = { type: 'json' }
    expect(withFailureProps(json)).toBe(json)
    const already = { type: 'object', additionalProperties: false, properties: { ...FAILURE_PROPS } }
    expect(withFailureProps(already)).toBe(already)
  })

  it('is idempotent', () => {
    const once = withFailureProps(bcdpScriptBefore)
    expect(withFailureProps(once)).toBe(once)
  })
})
