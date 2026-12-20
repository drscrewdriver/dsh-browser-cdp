import { describe, expect, it } from 'vitest'
import {
  WINDOW_FORMS,
  coerceWindowForms,
  commonForms,
  defaultFormsOfKind,
  formLabel,
  formsOfLink,
  isWindowForm,
  supportsForm,
} from '../src/cdp/window-form.ts'

/** Six link kinds (spec P1-A table); each row is the DEFAULT derivation. */
const KIND_TABLE: readonly [Parameters<typeof defaultFormsOfKind>[0], readonly string[]][] = [
  ['cdp', ['headed', 'headless']],
  ['ego-cli', ['headed']],
  ['tabbit-cli', ['headed']],
  ['lightpanda', ['headless']],
  ['obscura', ['headless']],
  ['moli', ['headless']],
]

describe('formsOfLink - six-kind derivation table', () => {
  it.each(KIND_TABLE)('%s derives %j', (kind, expected) => {
    expect(formsOfLink({ kind })).toEqual(expected)
    expect(defaultFormsOfKind(kind)).toEqual(expected)
  })

  it('cdp backed by a managed chrome-headless-shell is headless only', () => {
    expect(formsOfLink({ kind: 'cdp' }, { headlessShell: true })).toEqual(['headless'])
    expect(supportsForm({ kind: 'cdp' }, 'headed', { headlessShell: true })).toBe(false)
  })

  it('a kind it does not recognize claims nothing', () => {
    expect(defaultFormsOfKind('future-kind' as never)).toEqual([])
    expect(formsOfLink({ kind: 'future-kind' as never })).toEqual([])
  })
})

describe('legacy rows (no windows field)', () => {
  it('derives from kind, same as a row that never had the field', () => {
    const legacy = { kind: 'cdp' as const }
    expect(formsOfLink(legacy)).toEqual(['headed', 'headless'])
    expect(formsOfLink({ kind: 'cdp', windows: undefined })).toEqual(['headed', 'headless'])
  })

  it('treats an empty or all-invalid override as no override', () => {
    expect(formsOfLink({ kind: 'moli', windows: [] })).toEqual(['headless'])
    expect(formsOfLink({ kind: 'cdp', windows: ['nope', ''] })).toEqual(['headed', 'headless'])
  })
})

describe('explicit override', () => {
  it('wins over the derivation (a CDP endpoint pinned to headless)', () => {
    expect(formsOfLink({ kind: 'cdp', windows: ['headless'] })).toEqual(['headless'])
    expect(supportsForm({ kind: 'cdp', windows: ['headless'] }, 'headed')).toBe(false)
  })

  it('is the user statement, whatever the kind', () => {
    expect(formsOfLink({ kind: 'obscura', windows: ['headed'] })).toEqual(['headed'])
  })

  it('normalizes order and duplicates to WINDOW_FORMS', () => {
    expect(formsOfLink({ kind: 'cdp', windows: ['headless', 'headed', 'headless'] })).toEqual(['headed', 'headless'])
    expect(coerceWindowForms(['headless-shell', 'bogus', 'headed'])).toEqual(['headed', 'headless-shell'])
  })
})

describe('predicates and helpers', () => {
  it('isWindowForm is exact', () => {
    for (const form of WINDOW_FORMS) expect(isWindowForm(form)).toBe(true)
    expect(isWindowForm('')).toBe(false)
    expect(isWindowForm('head')).toBe(false)
    expect(isWindowForm(null)).toBe(false)
  })

  it('commonForms intersects in WINDOW_FORMS order', () => {
    expect(commonForms([])).toEqual([])
    expect(commonForms([{ kind: 'cdp' }, { kind: 'ego-cli' }])).toEqual(['headed'])
    expect(commonForms([{ kind: 'cdp' }, { kind: 'moli' }])).toEqual(['headless'])
    expect(commonForms([{ kind: 'ego-cli' }, { kind: 'moli' }])).toEqual([])
  })

  it('formLabel keeps the wire value', () => {
    expect(WINDOW_FORMS.map(formLabel)).toEqual(['headed', 'headless', 'headless-shell'])
  })
})
