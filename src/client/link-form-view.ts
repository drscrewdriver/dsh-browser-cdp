/**
 * src/client/link-form-view.ts — the panel's projection of the window-form
 * dimension (T6): per-row form badges and the two activation reservations.
 *
 * Two rules keep the panel honest:
 *   1. It never invents a claim. Every form answer comes from the SAME pure
 *      module the router uses (../cdp/window-form.ts), so a badge can only
 *      show what resolution would accept.
 *   2. It projects the legacy alias exactly as config.ts does (alias -> both
 *      slots, but only for the forms its link can serve) and, on any write,
 *      migrates the row to split mode by clearing that alias — a stale alias
 *      outranks the slots in every single-id consumer.
 *
 * No React, no I/O, no clock: every function is total and returns new values.
 */

import { formsOfLink, type WindowForm } from '../cdp/window-form.ts'
import type { BrowserLinkKind } from '../types.ts'

/** A raw settings row (what the panel holds), not a ResolvedConfig link. */
export interface PanelLinkRow {
  readonly id?: string
  readonly kind?: string
  readonly windows?: readonly string[]
  readonly label?: string
  readonly enabled?: boolean
}

/** The two reservations the config can name (headless also covers the shell). */
export type Reservation = 'headed' | 'headless'

export type SlotField = 'activeTargetIdHeaded' | 'activeTargetIdHeadless'

/** One write the panel must perform; `activeTargetId` is the legacy alias. */
export interface ActivationPatch {
  readonly field: SlotField | 'activeTargetId'
  readonly value: string
}

export interface RawActivation {
  readonly headed: string
  readonly headless: string
  readonly legacy: string
}

export interface ActivationState {
  readonly headed: string
  readonly headless: string
  readonly source: 'split' | 'legacy'
}

export interface ActivationChoice {
  readonly id: string
  readonly label: string
  readonly disabled: boolean
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Forms this row claims, in display order (WINDOW_FORMS). */
export function formsOfRow(row: PanelLinkRow): WindowForm[] {
  const kind = text(row.kind)
  if (kind === '') return []
  return [...formsOfLink({ kind: kind as BrowserLinkKind, windows: row.windows })]
}

/**
 * True when the row can serve the reservation. 'headless' deliberately covers
 * 'headless-shell': the config carries one headless slot for both, so the
 * dropdown that writes it must offer both instead of hiding shell-only rows.
 */
export function servesReservation(row: PanelLinkRow, reservation: Reservation): boolean {
  const forms = formsOfRow(row)
  return reservation === 'headed'
    ? forms.includes('headed')
    : forms.includes('headless') || forms.includes('headless-shell')
}

function rowLabel(row: PanelLinkRow): string {
  const label = text(row.label)
  if (label !== '') return label
  const kind = text(row.kind)
  return kind !== '' ? kind : text(row.id)
}

/** Options for one reservation dropdown: only rows that can actually serve it. */
export function activationChoices(rows: readonly PanelLinkRow[], reservation: Reservation): ActivationChoice[] {
  const out: ActivationChoice[] = []
  for (const row of rows) {
    const id = text(row.id)
    if (id === '') continue
    if (!servesReservation(row, reservation)) continue
    out.push({ id, label: rowLabel(row), disabled: row.enabled === false })
  }
  return out
}

function findRow(rows: readonly PanelLinkRow[], id: string): PanelLinkRow | null {
  if (id === '') return null
  for (const row of rows) if (text(row.id) === id) return row
  return null
}

/** A slot id that no longer names a row is shown as unset (never a dead value). */
function liveSlot(rows: readonly PanelLinkRow[], id: string): string {
  return findRow(rows, id) === null ? '' : id
}

/**
 * What the router would use right now, projected for two <select> elements.
 * Mirrors config.ts: an empty slot is derived from the alias, and the alias
 * claims a reservation only when its own row can serve that form.
 */
export function readActivation(rows: readonly PanelLinkRow[], raw: RawActivation): ActivationState {
  const headedRaw = liveSlot(rows, text(raw.headed))
  const headlessRaw = liveSlot(rows, text(raw.headless))
  const legacyId = text(raw.legacy)
  const legacyRow = findRow(rows, legacyId)
  const headed = headedRaw !== ''
    ? headedRaw
    : legacyRow !== null && servesReservation(legacyRow, 'headed') ? legacyId : ''
  const headless = headlessRaw !== ''
    ? headlessRaw
    : legacyRow !== null && servesReservation(legacyRow, 'headless') ? legacyId : ''
  return { headed, headless, source: headedRaw !== '' || headlessRaw !== '' ? 'split' : 'legacy' }
}

/** State after the user picks `id` (empty = unset) in one dropdown. */
export function withReservation(state: ActivationState, reservation: Reservation, id: string): ActivationState {
  return {
    headed: reservation === 'headed' ? id : state.headed,
    headless: reservation === 'headless' ? id : state.headless,
    source: 'split',
  }
}

/** State after activating a row: every reservation the row can serve points at it. */
export function withRow(state: ActivationState, row: PanelLinkRow): ActivationState {
  const id = text(row.id)
  return {
    headed: servesReservation(row, 'headed') ? id : state.headed,
    headless: servesReservation(row, 'headless') ? id : state.headless,
    source: 'split',
  }
}

/**
 * The writes that move persisted settings from `before` to `next`.
 * Both slots are pinned explicitly (so the untouched reservation cannot be
 * re-derived from a link that just changed), and the legacy alias is cleared
 * whenever it was set — that is the migration off legacy mode.
 */
export function patchFor(raw: RawActivation, before: ActivationState, next: ActivationState): ActivationPatch[] {
  const patch: ActivationPatch[] = []
  if (next.headed !== before.headed || next.headed !== text(raw.headed)) {
    patch.push({ field: 'activeTargetIdHeaded', value: next.headed })
  }
  if (next.headless !== before.headless || next.headless !== text(raw.headless)) {
    patch.push({ field: 'activeTargetIdHeadless', value: next.headless })
  }
  if (text(raw.legacy) !== '') patch.push({ field: 'activeTargetId', value: '' })
  return patch
}

/** One-line summary of the split (used by the section header note). */
export function activationSummary(state: ActivationState): { source: 'split' | 'legacy'; headed: string; headless: string } {
  return { source: state.source, headed: state.headed, headless: state.headless }
}
