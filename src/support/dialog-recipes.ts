// dialog-recipes.ts -- the three native dialogs a browsing session meets, written down as DATA.
//
// WHY DATA AND NOT THREE FUNCTIONS. The interesting part of "answer a native dialog" is not the
// clicking; it is the four facts that decide whether a click is the right one: how the page MAKES the
// dialog appear, how the desktop side RECOGNISES it among every other window, what the operator's
// steps are in order, and how the PAGE proves the outcome landed. Three hand-written flows would drift
// on the fourth fact -- every one of them would find a window and click something, and only the happy
// path would ever be checked. As records, the same assertions run over all three, and a new dialog is
// a new record rather than a new branch.
//
// WHAT IS DELIBERATELY NOT HERE. No file paths, no certificate names, no URLs: the recipe says which
// WINDOW and which STEP, the caller supplies the value (a path it already has, a certificate it names).
// A recipe with a baked-in path would be a recipe that only works on one machine.
//
// DETECTION HAS TWO MODES, because Windows does not present these dialogs the same way:
//   `window-title`  -- a real top-level window (`#32770` file pickers, certificate pickers);
//   `element-text`  -- a surface inside the browser's own window (Chrome's permission prompt), where
//                      there is no hwnd to target and the decision is an element label.
// A recipe that claimed one mode for all three would "work" on two of them and quietly mis-target the
// third, which is the failure this file's structure is meant to make impossible.

/** The three dialogs the plan names. */
export type DialogId = 'file-picker' | 'client-certificate' | 'permission-bubble'

/** One desktop step. `$hwnd` is replaced with the dialog's window handle when the recipe runs. */
export interface DialogStep {
  tool: string
  args: Record<string, unknown>
}

export interface DialogDetect {
  /**
   * `window-title`: a top-level window whose title matches. `element-text`: an element INSIDE another
   * window whose label matches (the browser's own bubble).
   */
  mode: 'window-title' | 'element-text'
  /** Window title (or element label) pattern. Windows localises these, so both spellings are listed. */
  pattern: RegExp
  /** Window class, when the title alone is ambiguous (`#32770` is the common dialog class). */
  className?: string
}

export interface DialogRecipe {
  id: DialogId
  /** One line a human reads in the panel; the model reads the same words. */
  title: string
  /** Page-side script that makes the dialog appear. JSON-serialisable so it can ride CDP. */
  trigger: string
  detect: DialogDetect
  /** Desktop steps, in order. `$hwnd` is substituted; `$value` is the caller's value. */
  steps: DialogStep[]
  /** Page-side script that reports the outcome. Must return `{ ok: boolean, ... }`. */
  verify: string
  /** How long the dialog may take to appear (ms). */
  waitMs: number
  /** What to tell a human when the dialog never appears or the outcome cannot be proved. */
  hint: string
}

/**
 * THE FILE PICKER. The page clicks a file input; Windows opens the common dialog (`#32770`) owned by
 * the browser's process. The path is put on the clipboard and pasted, because typing a long path
 * keystroke by keystroke is both slower and more fragile than one paste.
 */
const FILE_PICKER: DialogRecipe = {
  id: 'file-picker',
  title: 'Native file picker (the page asked for a file)',
  trigger: `(() => {
    const el = document.querySelector('input[type=file]');
    if (!el) return { ok: false, why: 'no input[type=file] on the page' };
    el.click();
    return { ok: true };
  })()`,
  detect: { mode: 'window-title', pattern: /^(open|打开|開|abrir|ouvrir|öffnen|открыть|열기)\b/i, className: '#32770' },
  // No executable L1 steps: the file picker is driven by the five-stage UIA orchestrator
  // (native-dialog-plan + runNativeDialog: wpm_type replace -> wpm_get readback -> wpm_click).
  // Keeping the old clipboard+Ctrl+V / Enter sequence here would reintroduce the default-policy
  // refusal the plan removes; the record stays as discoverable scenario metadata only.
  steps: [],
  verify: `(() => {
    const el = document.querySelector('input[type=file]');
    return { ok: !!el && el.files && el.files.length > 0, count: el && el.files ? el.files.length : 0 };
  })()`,
  waitMs: 6000,
  hint: 'If the picker never appeared, the page may ask without a user gesture, which Windows refuses to show.',
}

/**
 * THE CLIENT-CERTIFICATE PICKER. Same common-dialog class, different title, and the outcome is proven by
 * the PAGE moving on (a client certificate is what lets the navigation complete), not by a field.
 */
const CLIENT_CERTIFICATE: DialogRecipe = {
  id: 'client-certificate',
  title: 'Native certificate picker (the site asked for a certificate)',
  trigger: `(() => {
    const el = document.querySelector('input[type=file]');
    // A certificate prompt is raised by the SERVER during navigation, not by a page element: the
    // trigger here is the navigation itself. Reported so the caller knows nothing was clicked.
    return { ok: true, note: 'navigation raises this dialog; no page click is involved', hadInput: !!el };
  })()`,
  detect: { mode: 'window-title', pattern: /(certificate|证书|証明書|인증서)/i, className: '#32770' },
  // No default L1 step. A certificate picker has no safe UIA selection plan in v1; the runner
  // refuses it explicitly (unsupported_scenario) instead of injecting Enter/clipboard input.
  steps: [],
  verify: `(() => ({ ok: document.readyState === 'complete' && !/certificate|证书/i.test(document.title) }))()`,
  waitMs: 8000,
  hint: 'A certificate picker that cannot be answered leaves the navigation hanging; hand the window to a person.',
}

/**
 * THE PERMISSION BUBBLE. Chrome draws this itself, inside its own window -- there is no second hwnd, so
 * the "window" in `element-text` mode is the browser window and the decision is an element label. Note
 * it is answered by an element NAME, not a coordinate: the same bubble sits in a different place on
 * every profile, and a coordinate would be a click on whatever else moved there.
 */
const PERMISSION_BUBBLE: DialogRecipe = {
  id: 'permission-bubble',
  title: 'Browser permission bubble (location / camera / notifications)',
  trigger: `(() => {
    try {
      if (navigator.geolocation && navigator.geolocation.getCurrentPosition) {
        navigator.geolocation.getCurrentPosition(() => {}, () => {}, { timeout: 1000 });
      }
      return { ok: true };
    } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
  })()`,
  detect: { mode: 'element-text', pattern: /^(allow|block|允许|阻止|許可|차단)/i },
  steps: [
    { tool: 'wpm_click', args: { hwnd: '$hwnd', label: '$label' } },
  ],
  verify: `(() => {
    if (!navigator.permissions || !navigator.permissions.query) return { ok: false, why: 'no permissions API' };
    return navigator.permissions.query({ name: 'geolocation' })
      .then((s) => ({ ok: s.state !== 'prompt', state: s.state }))
      .catch((e) => ({ ok: false, why: String(e && e.message || e) }));
  })()`,
  waitMs: 6000,
  hint: 'If the bubble is absent, the profile may already have decided this permission; check the site settings.',
}

export const DIALOG_RECIPES: Record<DialogId, DialogRecipe> = {
  'file-picker': FILE_PICKER,
  'client-certificate': CLIENT_CERTIFICATE,
  'permission-bubble': PERMISSION_BUBBLE,
}

/** Resolve a recipe id; unknown ids answer null so the caller can refuse instead of guessing. */
export function dialogRecipe(id: string): DialogRecipe | null {
  return Object.prototype.hasOwnProperty.call(DIALOG_RECIPES, id)
    ? DIALOG_RECIPES[id as DialogId]
    : null
}

/**
 * Substitute the runtime values into one step.
 *
 * A step whose value is still missing refuses the WHOLE scenario rather than running with `undefined`:
 * a paste of the string "undefined" into a file picker is worse than no attempt, because it looks like
 * an answer.
 */
export function bindStep(
  step: DialogStep,
  values: { hwnd?: string; value?: string; accept?: string; label?: string },
): { ok: true; args: Record<string, unknown> } | { ok: false; missing: string } {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(step.args)) {
    if (typeof v !== 'string' || !v.startsWith('$')) {
      out[k] = v
      continue
    }
    const name = v.slice(1)
    const filled = (values as Record<string, string | undefined>)[name]
    if (filled === undefined || filled === '') return { ok: false, missing: name }
    out[k] = filled
  }
  return { ok: true, args: out }
}
