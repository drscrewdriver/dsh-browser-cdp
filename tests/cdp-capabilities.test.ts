import { describe, expect, it } from 'vitest'
import { capabilitiesFor, capabilitiesForBrowser, capabilitiesFromEnvValue, engineOf } from '../src/cdp/capabilities.ts'

/**
 * Lightpanda backend acceptance: `engineOf` recognizes engines from the
 * `/json/version` `Browser` field, and `capabilitiesFor` projects per engine.
 * Regression red line: `chrome` / `unknown` project FULL capabilities —
 * bit-for-bit today's behavior for every endpoint we cannot positively
 * identify as Lightpanda.
 */

describe('engineOf — /json/version Browser field prefixes', () => {
  it('recognizes Lightpanda by its prefix', () => {
    expect(engineOf('Lightpanda/0.4.1')).toBe('lightpanda')
    expect(engineOf('Lightpanda/nightly+6fbbeee')).toBe('lightpanda')
    expect(engineOf('  Lightpanda/0.4.1  ')).toBe('lightpanda') // tolerant of padding
  })

  it('recognizes the Chrome family', () => {
    expect(engineOf('Chrome/153.0.0.0')).toBe('chrome')
    expect(engineOf('Chromium/120.0')).toBe('chrome')
    expect(engineOf('Edg/153.0.0.0')).toBe('chrome')
    expect(engineOf('Microsoft Edge 153.0.0.0')).toBe('chrome')
  })

  it('classifies chrome-headless-shell as chrome, not unknown', () => {
    // The official headless shell reports `HeadlessChrome/<ver>`; it is the
    // same engine (same CDP surface), only without a window.
    expect(engineOf('HeadlessChrome/153.0.0.0')).toBe('chrome')
    expect(capabilitiesForBrowser('HeadlessChrome/153.0.0.0')).toEqual(capabilitiesFor('chrome'))
  })

  it('returns unknown for empty, non-string, forged, and foreign values', () => {
    expect(engineOf('')).toBe('unknown')
    expect(engineOf('   ')).toBe('unknown')
    expect(engineOf(undefined as unknown as string)).toBe('unknown')
    expect(engineOf('LightpandaImpostor/1.0')).toBe('unknown') // prefix must include the slash
    expect(engineOf('Firefox/130.0')).toBe('unknown')
    expect(engineOf('WebKit/610.1')).toBe('unknown')
  })
})

describe('capabilitiesFor — projection matrix', () => {
  it('projects lightpanda with every degraded bit off and png', () => {
    const caps = capabilitiesFor('lightpanda')
    expect(caps).toEqual({
      engine: 'lightpanda',
      screencast: false,
      overlay: false,
      bindingCalled: false,
      imageFormat: 'png',
      loadEvent: false,
      downloadEvents: false,
      browserClose: false,
      hasWindow: false,
    })
  })

  it('projects FULL capabilities for chrome AND unknown (regression red line)', () => {
    const full = {
      screencast: true,
      overlay: true,
      bindingCalled: true,
      imageFormat: 'jpeg',
      loadEvent: true,
      downloadEvents: true,
      browserClose: true,
      hasWindow: true,
    }
    expect(capabilitiesFor('chrome')).toEqual({ engine: 'chrome', ...full })
    expect(capabilitiesFor('unknown')).toEqual({ engine: 'unknown', ...full })
  })

  it('keeps the engine field in sync when projected from a Browser string', () => {
    expect(capabilitiesForBrowser('Lightpanda/0.4.1').engine).toBe('lightpanda')
    expect(capabilitiesForBrowser('Lightpanda/0.4.1').imageFormat).toBe('png')
    expect(capabilitiesForBrowser('Chrome/153').imageFormat).toBe('jpeg')
    expect(capabilitiesForBrowser('').engine).toBe('unknown')
    expect(capabilitiesForBrowser('').screencast).toBe(true) // unknown = full, never conservative
  })
})

describe('capabilitiesFor — moli projection is layout-dependent (P0 measurements)', () => {
  it('mock (serve default) has no pixel path: screencast off, EverythingElse real', () => {
    const caps = capabilitiesFor('moli')
    expect(caps).toEqual({
      engine: 'moli',
      screencast: false, // -32000 "renderer layout is disabled"
      overlay: true, // DOM.enable → Overlay.enable works
      bindingCalled: true,
      imageFormat: 'jpeg',
      loadEvent: true,
      downloadEvents: true, // downloadWillBegin/downloadProgress fired
      browserClose: false, // managed stop = killTree
      hasWindow: false,
    })
  })

  it('lazy and realtime enable screencast (frames measured)', () => {
    expect(capabilitiesFor('moli', 'lazy').screencast).toBe(true)
    expect(capabilitiesFor('moli', 'realtime').screencast).toBe(true)
    // everything else is layout-independent
    expect(capabilitiesFor('moli', 'realtime')).toEqual({ ...capabilitiesFor('moli'), screencast: true })
  })

  it('projects moli from the spawn-env engine id (never from a Browser string)', () => {
    expect(capabilitiesFromEnvValue('moli').engine).toBe('moli')
    // Moli reports Chrome/…, so the string path can only ever see chrome:
    expect(capabilitiesForBrowser('Chrome/156.0.8078.74').engine).toBe('chrome')
  })
})

describe('capabilitiesFromEnvValue — spawn-env projection', () => {
  it('projects lightpanda only for the exact engine id; everything else is full', () => {
    expect(capabilitiesFromEnvValue('lightpanda').imageFormat).toBe('png')
    expect(capabilitiesFromEnvValue('lightpanda').screencast).toBe(false)
    expect(capabilitiesFromEnvValue('chrome')).toEqual(capabilitiesFor('unknown'))
    expect(capabilitiesFromEnvValue('Chrome/153')).toEqual(capabilitiesFor('unknown')) // env is an id, not a Browser field
    expect(capabilitiesFromEnvValue(undefined)).toEqual(capabilitiesFor('unknown'))
  })
})

describe('hasWindow - the human-visibility axis (T9)', () => {
  it('never claims a window for a protocol-only engine', () => {
    expect(capabilitiesFor('lightpanda').hasWindow).toBe(false)
    expect(capabilitiesFor('obscura').hasWindow).toBe(false)
    expect(capabilitiesFor('moli', 'realtime').hasWindow).toBe(false) // layout is not a UI
  })

  it('a windowed engine keeps its window unless the form is windowless', () => {
    expect(capabilitiesFor('chrome').hasWindow).toBe(true)
    expect(capabilitiesFor('chrome', 'mock', 'headed').hasWindow).toBe(true)
    expect(capabilitiesFor('chrome', 'mock', 'headless').hasWindow).toBe(false)
    expect(capabilitiesFor('chrome', 'mock', 'headless-shell').hasWindow).toBe(false)
    expect(capabilitiesFor('tabbit').hasWindow).toBe(true)
  })

  it('the form never widens a windowless engine', () => {
    expect(capabilitiesFor('lightpanda', 'mock', 'headed').hasWindow).toBe(false)
  })

  it('carries the form through both projections', () => {
    expect(capabilitiesForBrowser('HeadlessChrome/153', 'headless-shell').hasWindow).toBe(false)
    expect(capabilitiesForBrowser('Chrome/153', 'headed').hasWindow).toBe(true)
    expect(capabilitiesFromEnvValue('lightpanda', 'headed').hasWindow).toBe(false)
    expect(capabilitiesFromEnvValue('moli', 'headless').hasWindow).toBe(false)
  })
})
