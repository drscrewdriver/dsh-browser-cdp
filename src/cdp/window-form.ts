/**
 * src/cdp/window-form.ts — the WINDOW FORM dimension of a link (P1-A).
 *
 * A link kind says WHICH engine we talk to (cdp, ego-cli, lightpanda, ...).
 * The form says whether that engine can put a window in front of a human:
 *
 *   headed        there is a real window (human login / captcha possible)
 *   headless      same engine, no window (protocol only)
 *   headless-shell  Chrome's own no-UI kernel: headless implementation, no window
 *
 * Why a dimension instead of a new kind (findings F1): chrome-headless-shell has
 * no separate CLI, protocol or lifecycle, so adding a kind would make kind and
 * form fight over the same fact. kind keeps its meaning; the form is DERIVED
 * from it, with an optional explicit override per link.
 *
 * Hard rule (spec P1-B): resolution never crosses forms. An empty headed
 * reservation must report no-link-for-form, never silently hand over a
 * windowless engine - that would be a false success at the moment a human is
 * needed. Everything here is pure and total: no I/O, no clock, and an
 * unrecognized kind yields NO forms instead of a guess.
 */

import type { BrowserLinkKind } from '../types.ts'

export type WindowForm = 'headed' | 'headless' | 'headless-shell'

/** The three forms a link can offer. Order is the display/priority order. */
export const WINDOW_FORMS: readonly WindowForm[] = ['headed', 'headless', 'headless-shell']

/** True when value is one of the three forms (exact match, never a prefix). */
export function isWindowForm(value: unknown): value is WindowForm {
  return typeof value === 'string' && (WINDOW_FORMS as readonly string[]).includes(value)
}

/**
 * Structural input: anything shaped like a link row. Deliberately NOT
 * BrowserLink - the form module is also used by the panel/client projection,
 * which only carries { kind, windows }.
 */
export interface LinkFormSource {
  readonly kind: BrowserLinkKind
  /** Explicit override written by the user; absent on every pre-1.34 row. */
  readonly windows?: readonly string[]
}

/** Facts the call site knows but the persisted row cannot express. */
export interface FormDerivation {
  /**
   * kind 'cdp' + the locally managed binary is chrome-headless-shell. A local
   * launch endpoint is derived state and never persisted, so the row alone
   * cannot tell; the launcher passes this in (it owns the binary probe).
   */
  readonly headlessShell?: boolean
}

/**
 * The forms a kind offers BY CONSTRUCTION (no override applied). The panel uses
 * this for the what-could-this-row-do view; formsOfLink uses the claim view.
 */
export function defaultFormsOfKind(kind: BrowserLinkKind, derivation: FormDerivation = {}): readonly WindowForm[] {
  switch (kind) {
    case 'cdp':
      // Desktop Chrome / attach endpoint: one engine, both forms (a headed
      // browser can be driven headlessly, so it covers the whole column).
      // chrome-headless-shell: windowless BY CONSTRUCTION, never the reverse.
      return derivation.headlessShell === true ? ['headless'] : ['headed', 'headless']
    case 'ego-cli':
    case 'tabbit-cli':
      // Local browser CLIs drive their own windowed app; there is no headless
      // switch to flip, so they must NOT be offered as headless candidates.
      return ['headed']
    case 'lightpanda':
    case 'obscura':
    case 'moli':
      // Managed serves: protocol-only engines. No window, ever.
      return ['headless']
    default:
      // Unrecognized kind (a newer host wrote a row we do not know yet): claim
      // nothing rather than inventing a form that could never be served.
      return []
  }
}

/**
 * Normalize an explicit windows value from config/panel input: keep only real
 * forms, drop duplicates, and re-order to WINDOW_FORMS so a round-trip never
 * re-orders the array (['headless','headed'] and ['headed','headless'] are the
 * same claim). Invalid entries are DROPPED here, never up-cast.
 */
export function coerceWindowForms(raw: unknown): WindowForm[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<WindowForm>()
  for (const entry of raw) if (isWindowForm(entry)) seen.add(entry)
  return WINDOW_FORMS.filter((form) => seen.has(form))
}

/**
 * The forms a link actually offers: explicit windows when it names any, the
 * kind default otherwise. An empty / all-invalid override falls back to the
 * derivation, so a partially written row still behaves like its kind.
 */
export function formsOfLink(link: LinkFormSource, derivation: FormDerivation = {}): readonly WindowForm[] {
  const explicit = coerceWindowForms(link.windows)
  return explicit.length > 0 ? explicit : defaultFormsOfKind(link.kind, derivation)
}

/** True when the link can serve form. The single predicate every caller uses. */
export function supportsForm(link: LinkFormSource, form: WindowForm, derivation: FormDerivation = {}): boolean {
  return formsOfLink(link, derivation).includes(form)
}

/**
 * Intersection of several links' forms - used by the panel badge that
 * summarises a reservation (both rows can be headed). WINDOW_FORMS order.
 */
export function commonForms(links: readonly LinkFormSource[], derivation: FormDerivation = {}): WindowForm[] {
  if (links.length === 0) return []
  const shared = new Set(formsOfLink(links[0]!, derivation))
  for (const link of links.slice(1)) {
    const own = new Set(formsOfLink(link, derivation))
    for (const form of [...shared]) if (!own.has(form)) shared.delete(form)
  }
  return WINDOW_FORMS.filter((form) => shared.has(form))
}

/** Short label for a badge / doctor line (CLI output is English). */
export function formLabel(form: WindowForm): string {
  return form
}

/**
 * One-line identity for status / help / doctor (P1-C / T9). The form alone is
 * not enough for a human: `headed` and `headless` name the same engine, so the
 * line spells out what the form means for a window. `null` = nothing resolved,
 * reported as `unset` instead of guessing a form that could never be served.
 */
export function describeWindowForm(form: WindowForm | null | undefined): string {
  if (form === null || form === undefined) return 'unset'
  return `${form} (${form === 'headed' ? 'window' : 'no window'})`
}
