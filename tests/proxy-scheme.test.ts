/**
 * 1.22.0 — the proxy scheme widening, tested as a PAIR.
 *
 * Why both implementations in one file: `parseProxy` (host, src/proxy-group.ts)
 * and `normalizeProxyEntry` (client, src/client/proxy-locale.ts) are two
 * hand-written parsers by design — the client bundle cannot import node:net. The
 * mitigation for that duplication is this test: the SAME input list is fed to
 * both, and the `ok` verdict plus the normalised output must match exactly.
 * Change one side alone and this file goes red, which is the whole point.
 *
 * The disagreement that matters in practice is not cosmetic: if the client is
 * stricter than the host, the panel refuses to save a proxy the launcher would
 * happily run ("it says invalid but it works"); if it is looser, the panel saves
 * something the probe then calls unsupported.
 */
import { describe, it, expect } from 'vitest'

import { parseProxy, proxySchemeOf } from '../src/proxy-group.ts'
import { normalizeProxyEntry, proxyEntryErrorKey } from '../src/client/proxy-locale.ts'

/** The shared input list — every case is asserted against BOTH parsers. */
const CASES: readonly { input: string; ok: boolean; proxy?: string }[] = [
  // http family: the historical shape, must stay byte-identical
  { input: '127.0.0.1:30987', ok: true, proxy: 'http://127.0.0.1:30987' },
  { input: ' http://127.0.0.1:30987 ', ok: true, proxy: 'http://127.0.0.1:30987' },
  { input: 'http://example.com:8080', ok: true, proxy: 'http://example.com:8080' },
  // socks family: every alias collapses onto socks5://
  { input: 'socks5://1.2.3.4:1080', ok: true, proxy: 'socks5://1.2.3.4:1080' },
  { input: 'socks://1.2.3.4:1080', ok: true, proxy: 'socks5://1.2.3.4:1080' },
  { input: 'sock://1.2.3.4:1080', ok: true, proxy: 'socks5://1.2.3.4:1080' },
  { input: 'sock5://1.2.3.4:1080', ok: true, proxy: 'socks5://1.2.3.4:1080' },
  // socks5h keeps its own spelling: "resolve DNS at the proxy" is a real choice
  { input: 'socks5h://1.2.3.4:1080', ok: true, proxy: 'socks5h://1.2.3.4:1080' },
  { input: 'socksh://1.2.3.4:1080', ok: true, proxy: 'socks5h://1.2.3.4:1080' },
  // rejected shapes
  { input: 'https://1.2.3.4:1080', ok: false },
  { input: 'socks4://1.2.3.4:1080', ok: false },
  { input: '127.0.0.1', ok: false },
  { input: '   ', ok: false },
]

describe('parseProxy × normalizeProxyEntry: the two parsers must agree', () => {
  for (const testCase of CASES) {
    it(`${JSON.stringify(testCase.input)} → ${testCase.ok ? testCase.proxy : 'rejected'}`, () => {
      const host = parseProxy(testCase.input)
      const client = normalizeProxyEntry(testCase.input)

      expect(host.ok, `host disagreed on ${testCase.input}`).toBe(testCase.ok)
      expect(client.ok, `client disagreed on ${testCase.input}`).toBe(testCase.ok)

      if (testCase.ok) {
        // Same normalised output, character for character: the stored value is
        // what union-search later reads and what the duplicate check compares.
        expect(host.ok && host.proxy).toBe(testCase.proxy)
        expect(client.ok && client.proxy).toBe(testCase.proxy)
      }
    })
  }
})

describe('socks aliases collapse to ONE entry', () => {
  it('four spellings of the same socks5 proxy normalise to the same string', () => {
    const forms = ['socks5://1.2.3.4:1080', 'socks://1.2.3.4:1080', 'sock://1.2.3.4:1080', 'sock5://1.2.3.4:1080']
    const normalised = new Set(forms.map((raw) => {
      const parsed = parseProxy(raw)
      return parsed.ok ? parsed.proxy : 'REJECTED'
    }))
    // One value ⇒ the panel's sameProxyEntry de-dupe sees one candidate, not four.
    expect(normalised.size).toBe(1)
  })

  it('socks5h is NOT collapsed into socks5 — remote DNS is a distinct request', () => {
    expect(parseProxy('socks5h://1.2.3.4:1080')).toEqual({ ok: true, proxy: 'socks5h://1.2.3.4:1080' })
  })
})

describe('the default scheme is still http', () => {
  it('a bare host:port stays http — widening the set must not change the default', () => {
    expect(parseProxy('10.0.0.1:7890')).toEqual({ ok: true, proxy: 'http://10.0.0.1:7890' })
    expect(proxySchemeOf('10.0.0.1:7890')).toBe('http')
  })
})

describe('proxySchemeOf', () => {
  it('reads the family back out of a normalised entry', () => {
    expect(proxySchemeOf('http://1.2.3.4:1')).toBe('http')
    expect(proxySchemeOf('socks5://1.2.3.4:1')).toBe('socks5')
    expect(proxySchemeOf('socks5h://1.2.3.4:1')).toBe('socks5h')
  })

  it('treats anything unrecognised as http (never as "some proxy we cannot name")', () => {
    expect(proxySchemeOf('whatever:1')).toBe('http')
    expect(proxySchemeOf('')).toBe('http')
  })
})

describe('rejections are actionable, not generic', () => {
  it('https mentions the two protocols that ARE supported', () => {
    const result = parseProxy('https://1.2.3.4:1080')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('http://')
      expect(result.error).toContain('socks5://')
    }
  })

  it('socks4 says SOCKS5 only — that is the thing a user can act on', () => {
    const result = parseProxy('socks4://1.2.3.4:1080')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('SOCKS5')
  })

  it('the client maps socks4 to its own copy key, not the generic scheme error', () => {
    // A distinct code matters: "unsupported scheme" sends the user hunting;
    // "only SOCKS5" tells them the fix.
    expect(proxyEntryErrorKey('socks4')).toBe('errSocks4')
    expect(normalizeProxyEntry('socks4://1.2.3.4:1080')).toEqual({ ok: false, error: 'socks4' })
  })
})
