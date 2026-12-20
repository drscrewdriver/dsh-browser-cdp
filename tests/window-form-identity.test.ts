// P1-C (T9) — identity observability: the form a channel answers for must be
// readable from attach/status/help/doctor WITHOUT changing any behaviour. The
// line is asserted as a fact (which form, does a window exist), not as wording.
import { describe, expect, it } from 'vitest'
import { describeWindowForm } from '../src/cdp/window-form.ts'
import { windowFormOf } from '../src/index.ts'
import type { ResolvedConfig } from '../src/types.ts'

/** Tests only assert the observability projection — a partial config is the input. */
type Cfg = Partial<ResolvedConfig>

describe('describeWindowForm — the identity line (T9)', () => {
  it('spells out what the form means for a human', () => {
    expect(describeWindowForm('headed')).toBe('headed (window)')
    expect(describeWindowForm('headless')).toBe('headless (no window)')
    expect(describeWindowForm('headless-shell')).toBe('headless-shell (no window)')
  })

  it('says unset instead of inventing a form', () => {
    expect(describeWindowForm(null)).toBe('unset')
    expect(describeWindowForm(undefined)).toBe('unset')
  })
})

describe('windowFormOf — which form routing answers for (T9)', () => {
  const cdp = (id: string) => ({ kind: 'cdp' as const, id, label: id, endpoint: 'http://127.0.0.1:9222', enabled: true, note: '' })

  it('names the form the resolution chose, from the split reservation', () => {
    const cfg = { links: [cdp('a')], activeTargetIdHeaded: 'a', activeTargetIdHeadless: '' }
    expect(windowFormOf(cfg as Cfg)).toBe('headed')
    const headlessCfg = { links: [cdp('a')], headlessMode: 'headless' as const, activeTargetIdHeaded: '', activeTargetIdHeadless: 'a' }
    expect(windowFormOf(headlessCfg as Cfg)).toBe('headless')
  })

  it('reports nothing when nothing resolves (never a guessed form)', () => {
    expect(windowFormOf({ links: [] } as Cfg)).toBe(null)
  })

  it('local mode derives the form from the launch shape', () => {
    expect(windowFormOf({ cdpMode: 'local', headlessMode: 'headed', links: [] } as Cfg)).toBe('headed')
    expect(windowFormOf({ cdpMode: 'local', headlessMode: 'headless', links: [] } as Cfg)).toBe('headless')
    // the kernel form needs the opt-in: headless alone does not name headless-shell
    expect(windowFormOf({ cdpMode: 'local', headlessMode: 'headless', headlessShell: true, links: [] } as Cfg)).toBe('headless-shell')
    // auto is decided at spawn time by display detection → honest null
    expect(windowFormOf({ cdpMode: 'local', headlessMode: 'auto', headlessShell: true, links: [] } as Cfg)).toBe(null)
  })
})