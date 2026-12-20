/**
 * tests/link-form-view.test.ts — T6: the panel's form badges and the two
 * activation reservations must show exactly what resolution would accept.
 */
import { describe, expect, test } from 'vitest'
import {
  activationChoices,
  formsOfRow,
  patchFor,
  readActivation,
  servesReservation,
  withReservation,
  withRow,
} from '../src/client/link-form-view.ts'

const cdpRow = { id: 'a', kind: 'cdp', label: 'desktop' }
const cliRow = { id: 'b', kind: 'ego-cli', label: 'ego' }
const lpRow = { id: 'c', kind: 'lightpanda', label: 'lp' }
const shellRow = { id: 'd', kind: 'cdp', windows: ['headless-shell'], label: 'shell' }

describe('formsOfRow — the badge table', () => {
  test('one row per kind, derived from the router module', () => {
    expect(formsOfRow(cdpRow)).toEqual(['headed', 'headless'])
    expect(formsOfRow(cliRow)).toEqual(['headed'])
    expect(formsOfRow(lpRow)).toEqual(['headless'])
    expect(formsOfRow({ id: 'e', kind: 'moli' })).toEqual(['headless'])
  })
  test('an explicit windows override wins, an unknown kind claims nothing', () => {
    expect(formsOfRow(shellRow)).toEqual(['headless-shell'])
    expect(formsOfRow({ id: 'x', kind: 'future-engine' })).toEqual([])
    expect(formsOfRow({ id: 'y' })).toEqual([])
  })
})

describe('servesReservation — which dropdown may offer a row', () => {
  test('the headless reservation covers shell-only rows', () => {
    expect(servesReservation(shellRow, 'headless')).toBe(true)
    expect(servesReservation(shellRow, 'headed')).toBe(false)
  })
  test('a headed-only CLI is never offered as a headless candidate', () => {
    expect(servesReservation(cliRow, 'headless')).toBe(false)
    expect(activationChoices([cdpRow, cliRow, lpRow, shellRow], 'headless').map((c) => c.id)).toEqual(['a', 'c', 'd'])
    expect(activationChoices([cdpRow, cliRow, lpRow, shellRow], 'headed').map((c) => c.id)).toEqual(['a', 'b'])
  })
})

describe('readActivation — the legacy alias projects per form', () => {
  test('a headed-only alias claims only the headed slot', () => {
    const state = readActivation([cdpRow, cliRow], { headed: '', headless: '', legacy: 'b' })
    expect(state).toEqual({ headed: 'b', headless: '', source: 'legacy' })
  })
  test('an alias that serves both fills both slots', () => {
    const state = readActivation([cdpRow, cliRow], { headed: '', headless: '', legacy: 'a' })
    expect(state.headed).toBe('a')
    expect(state.headless).toBe('a')
    expect(state.source).toBe('legacy')
  })
  test('explicit slots win and report split; a dead slot id reads as unset', () => {
    // An explicit slot wins for its own form; the empty one is still derived
    // from the alias (exactly like config.ts), so the panel cannot show a
    // reservation the router would fill by itself.
    const state = readActivation([cdpRow, cliRow], { headed: 'b', headless: '', legacy: 'a' })
    expect(state).toEqual({ headed: 'b', headless: 'a', source: 'split' })
    expect(readActivation([cdpRow], { headed: 'gone', headless: 'gone', legacy: '' }))
      .toEqual({ headed: '', headless: '', source: 'legacy' })
  })
})

describe('withReservation / withRow', () => {
  test('picking a dropdown pins only that reservation', () => {
    const before = readActivation([cdpRow, cliRow, lpRow], { headed: 'a', headless: 'c', legacy: '' })
    const next = withReservation(before, 'headless', 'c')
    expect(next).toEqual({ headed: 'a', headless: 'c', source: 'split' })
    expect(withReservation(before, 'headed', '')).toEqual({ headed: '', headless: 'c', source: 'split' })
  })
  test('activating a row fills every reservation it can serve, and only those', () => {
    const before = readActivation([cdpRow, cliRow, lpRow], { headed: 'b', headless: 'c', legacy: '' })
    expect(withRow(before, cdpRow)).toEqual({ headed: 'a', headless: 'a', source: 'split' })
    expect(withRow(before, cliRow)).toEqual({ headed: 'b', headless: 'c', source: 'split' })
    expect(withRow(before, lpRow)).toEqual({ headed: 'b', headless: 'c', source: 'split' })
  })
})

describe('patchFor — writes and the legacy migration', () => {
  test('a legacy panel migrates to split: both slots pinned, alias cleared', () => {
    const raw = { headed: '', headless: '', legacy: 'a' }
    const before = readActivation([cdpRow], raw)
    const patch = patchFor(raw, before, withReservation(before, 'headless', 'a'))
    expect(patch).toEqual([
      { field: 'activeTargetIdHeaded', value: 'a' },
      { field: 'activeTargetIdHeadless', value: 'a' },
      { field: 'activeTargetId', value: '' },
    ])
  })
  test('an unchanged split write emits nothing', () => {
    const raw = { headed: 'a', headless: 'c', legacy: '' }
    const before = readActivation([cdpRow, lpRow], raw)
    expect(patchFor(raw, before, withReservation(before, 'headless', 'c'))).toEqual([])
  })
  test('writing one slot keeps the other slot pinned instead of re-deriving it', () => {
    const raw = { headed: 'a', headless: '', legacy: '' }
    const before = readActivation([cdpRow, cliRow], raw)
    expect(before.headless).toBe('')
    const patch = patchFor(raw, before, withReservation(before, 'headless', 'a'))
    expect(patch).toEqual([{ field: 'activeTargetIdHeadless', value: 'a' }])
  })
})
