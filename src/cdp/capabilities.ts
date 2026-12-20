/**
 * src/cdp/capabilities.ts — engine detection + capability projection.
 *
 * The single point of decision for "what can this CDP endpoint do". The engine
 * is recognized once per probe/attach from `/json/version`'s `Browser` field;
 * every consumer (enable-domain filtering, screenshot format, capture / pick /
 * download gates) reads the projection instead of catching UnknownMethod or
 * -32000 errors after the fact.
 *
 * Zero I/O: pure functions over the discovery string, fixture-testable with no
 * socket and no clock (same discipline as events.ts).
 *
 * Degradation discipline: an UNRECOGNIZED endpoint keeps FULL capabilities —
 * misidentification must only ever withhold, never invent. Recognition only
 * ever downgrades.
 */

import type { MoliLayout } from '../types.ts'
import type { WindowForm } from './window-form.ts'

export type EngineId = 'chrome' | 'lightpanda' | 'tabbit' | 'obscura' | 'moli' | 'unknown'

/**
 * Recognize the engine from `/json/version`'s `Browser` field
 * (`"Lightpanda/0.4.1"`, `"Chrome/153.0.0.0"`, `"Edg/153.0.0.0"`, …).
 * Empty or unrecognized → `'unknown'` (never guesses).
 *
 * `chrome-headless-shell` (Chrome 官方的无 UI 真内核) is not a separate engine:
 * it reports `HeadlessChrome/<ver>` and speaks the same CDP surface, so it
 * belongs to the `chrome` family. Without this branch the panel shows
 * `unknown`; the FULL capability fallback keeps it working, but an
 * engine-directed narrowing added later would silently miss it.
 *
 * **Moli cannot be recognized here** (P0 Q2): its `/json/version` says
 * `Chrome/156.0.8078.74` and only adds a side field `Moli-Version`. The moli
 * engine id is therefore derived from the link kind, never from this string.
 */
export function engineOf(browserField: string): EngineId {
  const value = typeof browserField === 'string' ? browserField.trim() : ''
  if (value === '') return 'unknown'
  if (value.startsWith('Lightpanda/')) return 'lightpanda'
  if (value.startsWith('Chrome/') || value.startsWith('Chromium')) return 'chrome'
  if (value.startsWith('HeadlessChrome/')) return 'chrome'
  if (value.startsWith('Edg/') || value.startsWith('Microsoft Edge ')) return 'chrome'
  return 'unknown'
}

export interface BackendCapabilities {
  engine: EngineId
  /** `Page.startScreencast` / `screencastFrame` exist (live view). */
  screencast: boolean
  /** The `Overlay` domain exists (pick highlight, inspect mode, marks). */
  overlay: boolean
  /** `Runtime.bindingCalled` fires after `addBinding` (pick event path). */
  bindingCalled: boolean
  /** The only wire format `Page.captureScreenshot` accepts. */
  imageFormat: 'jpeg' | 'png'
  /** `Page.loadEventFired` fires (false → `Page.lifecycleEvent name="load"` instead). */
  loadEvent: boolean
  /** `Page.downloadWillBegin` / `downloadProgress` fire (bcdp_download). */
  downloadEvents: boolean
  /**
   * Documentation bit: whether sending `Browser.close` to this endpoint would
   * be meaningful. The plugin NEVER closes the target browser over CDP today
   * (managed stop is killTree; remote stop is WS close). The one `Browser.close`
   * call site (login-import's temp Chrome) targets a LOCALLY spawned process
   * and must not consult this flag — see the regression note there.
   */
  browserClose: boolean
  /**
   * P1-C (T9) - the WINDOW axis: whether this endpoint can put a window in
   * front of a human. Engine fact first (a managed serve has no UI at all),
   * then narrowed by the form the caller asked for: `headless` and
   * `headless-shell` are windowless BY CONSTRUCTION. Never widens - an
   * unrecognized engine keeps the full answer.
   */
  hasWindow: boolean
}

const FULL: BackendCapabilities = {
  engine: 'chrome',
  screencast: true,
  overlay: true,
  bindingCalled: true,
  imageFormat: 'jpeg',
  loadEvent: true,
  downloadEvents: true,
  browserClose: true,
  hasWindow: true,
}

/**
 * The capability projection per engine. `chrome` / `unknown` → full
 * capabilities (bit-for-bit today's behavior); `lightpanda` → the analysis
 * (docs/plans/2026-10-04-lightpanda-backend-analysis.md §7) projection;
 * `tabbit` → CLI-protocol limitations (no download events, no overlay pick,
 * no raw CDP screencast through the plugin's usual path).
 *
 * `moli` is the one engine whose projection depends on a second axis: its
 * layout mode (P0 measurements, findings §4). `mock` (the serve default) has
 * no renderer layout at all, so screenshot / screencast / coordinate input
 * answer `-32000`; `lazy` and `realtime` do real layout and all three work.
 * The optional `moliLayout` defaults to `'mock'` - the conservative side, and
 * the mode a serve with no layout flag actually runs in.
 *
 * The optional `form` axis narrows `hasWindow` ONLY (P1-C / T9): a caller that
 * asked for a windowless form must never be told a window exists. Every other
 * capability is form-independent - the same engine keeps the same surface.
 */
export function capabilitiesFor(engine: EngineId, moliLayout: MoliLayout = 'mock', form?: WindowForm): BackendCapabilities {
  const windowless = form === 'headless' || form === 'headless-shell'
  if (engine === 'lightpanda') {
    return {
      engine: 'lightpanda',
      screencast: false, // no screencast methods at all
      overlay: false, // no Overlay domain (UnknownMethod on enable)
      bindingCalled: false, // addBinding exists, the event never fires
      imageFormat: 'png', // captureScreenshot rejects other formats (-32000)
      loadEvent: false, // lifecycleEvent(load) replaces loadEventFired
      downloadEvents: false, // no downloadWillBegin / downloadProgress
      browserClose: false,
      hasWindow: false, // protocol-only engine: no UI to put in front of a human
    }
  }
  if (engine === 'tabbit') {
    // Tabbit browser IS Chromium (CDP fully present), but the tabbit-cli
    // connection model restricts what the plugin can reach:
    //   - Browser.* and Target.* domains rejected (no tab enumeration)
    //   - Playwright download events unavailable (connection-mode limit)
    //   - Overlay/bindingCalled work only via newCDPSession (page-scoped)
    //   - Screencast available (Page domain allowed) but needs 2nd CDP session
    // The plugin gate uses these flags to skip tools that would hang/fail.
    return {
      engine: 'tabbit',
      screencast: true,       // Page.startScreencast allowed via newCDPSession
      overlay: false,         // Overlay domain works but plugin pick path needs Browser.*
      bindingCalled: false,   // Runtime.addBinding not reliably reachable
      imageFormat: 'jpeg',    // Tabbit is Chromium, jpeg native
      loadEvent: true,        // Playwright handles load waiting
      downloadEvents: false,  // SKILL.md: "download events unavailable"
      browserClose: false,    // Browser.* rejected
      hasWindow: !windowless, // tabbit drives its own windowed app
    }
  }
  if (engine === 'moli') {
    const pixels = moliLayout !== 'mock'
    return {
      engine: 'moli',
      screencast: pixels, // mock: -32000 "renderer layout is disabled"; lazy/realtime: frames arrive
      overlay: true, // Overlay.enable works once DOM.enable ran (measured)
      bindingCalled: true, // Runtime.addBinding accepted (measured)
      imageFormat: 'jpeg', // png and jpeg both accepted with layout on; jpeg is the CDP default
      loadEvent: true, // real DOM: load navigation completes normally
      downloadEvents: true, // Page.downloadWillBegin + downloadProgress fired and the file landed
      browserClose: false, // managed serve: killTree is the stop path (same as obscura)
      hasWindow: false, // mock serve has no real window unless layout is on, and never a UI
    }
  }
  if (engine === 'obscura') {
    // Managed serve: a full renderer (screencast / overlay work), but no
    // window. hasWindow is the one flag that differs from FULL.
    return { ...FULL, engine, hasWindow: false }
  }
  return { ...FULL, engine, hasWindow: !windowless }
}

/** Convenience: project straight from a discovery `Browser` string. */
export function capabilitiesForBrowser(browserField: string, form?: WindowForm): BackendCapabilities {
  return capabilitiesFor(engineOf(browserField), 'mock', form)
}

/**
 * Env key the host half sets when spawning the cast / render workers
 * (mirrors `EGO_LINUX_CDP_URL`'s injection pattern in cast-server). The child
 * processes cannot see the host's attach cache, so the projected engine id
 * travels as data — the host decides once, children only read.
 */
export const BCDP_CDP_ENGINE = 'BCDP_CDP_ENGINE'

/**
 * Project capabilities from the spawn-env value. Anything absent or
 * unrecognized means FULL capabilities — an unknown engine must never
 * conservatively break a Chrome endpoint.
 */
export function capabilitiesFromEnvValue(value: string | undefined, form?: WindowForm): BackendCapabilities {
  const v = (value ?? '').trim()
  if (v === 'lightpanda') return capabilitiesFor('lightpanda', 'mock', form)
  if (v === 'tabbit') return capabilitiesFor('tabbit', 'mock', form)
  if (v === 'moli') return capabilitiesFor('moli', 'mock', form)
  return capabilitiesFor('unknown', 'mock', form)
}
