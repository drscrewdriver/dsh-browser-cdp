import { describe, expect, it } from 'vitest'
import {
  PROXY_COPY,
  PROXY_GROUP_MAX,
  normalizeProxyEntry,
  proxyEntryErrorKey,
  proxyGroupFromText,
  proxyGroupToText,
  proxyRowsOf,
  sameProxyEntry,
} from '../src/client/proxy-locale.ts'

/**
 * Panel copy + the proxy-group conversions the panel needs (plans
 * browser-cookie-proxy rc.20 and cookie-proxy-panel-polish 1.21.3). Key parity
 * matters: a missing en key renders undefined in the UI, and a missing zh key
 * silently falls back to English in a Chinese panel.
 */
describe('proxy panel copy', () => {
  it('has the same keys in both languages', () => {
    expect(Object.keys(PROXY_COPY.zh).sort()).toEqual(Object.keys(PROXY_COPY.en).sort())
  })

  it('has no empty string', () => {
    for (const [key, text] of Object.entries(PROXY_COPY.zh)) expect(text.trim(), key).not.toBe('')
    for (const [key, text] of Object.entries(PROXY_COPY.en)) expect(text.trim(), key).not.toBe('')
  })

  it('warns that the vault is plain text', () => {
    expect(PROXY_COPY.zh.plaintext).toContain('明文')
    expect(PROXY_COPY.en.plaintext.toLowerCase()).toContain('plain-text')
  })

  it('names the tool that shows the probe matrix', () => {
    expect(PROXY_COPY.zh.probeHint).toContain('bcdp_proxy')
    expect(PROXY_COPY.en.probeHint).toContain('bcdp_proxy')
  })

  it('carries the list-editor copy (add / remove / count / three errors)', () => {
    for (const key of ['addPlaceholder', 'addButton', 'removeLabel', 'itemCount', 'emptyList',
      'errScheme', 'errHostPort', 'errFormat', 'errDuplicate', 'errMax', 'errWrite']) {
      expect(PROXY_COPY.zh[key], 'zh.' + key).toBeTruthy()
      expect(PROXY_COPY.en[key], 'en.' + key).toBeTruthy()
    }
    // The count placeholder is substituted by the caller, so both dictionaries
    // must keep it — otherwise the number silently disappears from the panel.
    expect(PROXY_COPY.zh.itemCount).toContain('{n}')
    expect(PROXY_COPY.en.itemCount).toContain('{n}')
    expect(PROXY_COPY.zh.errMax).toContain('{n}')
    expect(PROXY_COPY.en.errMax).toContain('{n}')
  })

  it('says https:// is not usable, in both languages', () => {
    expect(PROXY_COPY.zh.errScheme).toContain('https://')
    // 1.22.0: the copy now points at the two supported protocols instead of
    // claiming "HTTP CONNECT only" — SOCKS5 is supported too.
    expect(PROXY_COPY.zh.errScheme).toContain('socks5://')
    expect(PROXY_COPY.en.errScheme).toContain('https://')
    expect(PROXY_COPY.en.errScheme).toContain('socks5://')
    // SOCKS4 has its own key so the message can say "only SOCKS5 is implemented".
    expect(PROXY_COPY.zh.errSocks4).toContain('SOCKS5')
    expect(PROXY_COPY.en.errSocks4).toContain('SOCKS5')
  })
})

describe('normalizeProxyEntry (client mirror of the host parseProxy)', () => {
  it('normalises host:port to http://host:port', () => {
    expect(normalizeProxyEntry('127.0.0.1:30987')).toEqual({ ok: true, proxy: 'http://127.0.0.1:30987' })
  })

  it('keeps an explicit http:// prefix, trimming whitespace', () => {
    expect(normalizeProxyEntry('  http://127.0.0.1:7890  ')).toEqual({ ok: true, proxy: 'http://127.0.0.1:7890' })
  })

  it('rejects https:// as an explicit scheme error — these are CONNECT/SOCKS5 proxies', () => {
    expect(normalizeProxyEntry('https://127.0.0.1:30987')).toEqual({ ok: false, error: 'scheme' })
  })

  it('accepts the SOCKS family (1.22.0) and normalises every alias to socks5', () => {
    expect(normalizeProxyEntry('socks5://1.2.3.4:1080')).toEqual({ ok: true, proxy: 'socks5://1.2.3.4:1080' })
    expect(normalizeProxyEntry('socks://1.2.3.4:1080')).toEqual({ ok: true, proxy: 'socks5://1.2.3.4:1080' })
    expect(normalizeProxyEntry('socks5h://1.2.3.4:1080')).toEqual({ ok: true, proxy: 'socks5h://1.2.3.4:1080' })
  })

  it('gives SOCKS4 its own error code (only SOCKS5 is implemented)', () => {
    expect(normalizeProxyEntry('socks4://1.2.3.4:1080')).toEqual({ ok: false, error: 'socks4' })
  })

  it('rejects a missing port', () => {
    expect(normalizeProxyEntry('127.0.0.1')).toEqual({ ok: false, error: 'host-port' })
    expect(normalizeProxyEntry('http://127.0.0.1')).toEqual({ ok: false, error: 'host-port' })
  })

  it('rejects blanks and unparseable addresses', () => {
    expect(normalizeProxyEntry('   ')).toEqual({ ok: false, error: 'empty' })
    expect(normalizeProxyEntry(undefined)).toEqual({ ok: false, error: 'empty' })
    expect(normalizeProxyEntry('http://')).toEqual({ ok: false, error: 'format' })
  })

  it('maps each error to a dictionary key, never an inline sentence', () => {
    expect(proxyEntryErrorKey('scheme')).toBe('errScheme')
    expect(proxyEntryErrorKey('socks4')).toBe('errSocks4')
    expect(proxyEntryErrorKey('host-port')).toBe('errHostPort')
    expect(proxyEntryErrorKey('format')).toBe('errFormat')
    expect(proxyEntryErrorKey('empty')).toBe('errFormat')
  })
})

describe('proxyRowsOf (stored array → display rows)', () => {
  it('trims, drops blanks and keeps order', () => {
    expect(proxyRowsOf(['http://a:1', '  http://b:2  ', '', '   '])).toEqual(['http://a:1', 'http://b:2'])
  })

  it('de-duplicates after normalisation (hand-typed vs stored form)', () => {
    expect(proxyRowsOf(['127.0.0.1:30987', 'http://127.0.0.1:30987', '127.0.0.1:7890']))
      .toEqual(['127.0.0.1:30987', '127.0.0.1:7890'])
  })

  it('tolerates a non-array stored value', () => {
    expect(proxyRowsOf(undefined)).toEqual([])
    expect(proxyRowsOf('nope')).toEqual([])
  })

  it('caps the group at 16', () => {
    expect(PROXY_GROUP_MAX).toBe(16)
  })
})

describe('sameProxyEntry', () => {
  it('treats the two spellings of one proxy as equal', () => {
    expect(sameProxyEntry('127.0.0.1:30987', 'http://127.0.0.1:30987')).toBe(true)
    expect(sameProxyEntry('127.0.0.1:30987', '127.0.0.1:30988')).toBe(false)
  })

  it('falls back to literal equality for entries the URL parser rejects', () => {
    expect(sameProxyEntry('https://a:1', 'https://a:1')).toBe(true)
    expect(sameProxyEntry('https://a:1', 'https://b:1')).toBe(false)
  })
})

describe('proxy group text conversion (legacy comma form)', () => {
  it('round-trips a group', () => {
    const text = proxyGroupToText(['127.0.0.1:30987', 'http://127.0.0.1:7890'])
    expect(text).toBe('127.0.0.1:30987, http://127.0.0.1:7890')
    expect(proxyGroupFromText(text)).toEqual(['127.0.0.1:30987', 'http://127.0.0.1:7890'])
  })

  it('drops blanks and trims', () => {
    expect(proxyGroupFromText('  a:1 , ,b:2,  ')).toEqual(['a:1', 'b:2'])
    expect(proxyGroupFromText('')).toEqual([])
    expect(proxyGroupFromText(undefined as never)).toEqual([])
    expect(proxyGroupToText(undefined)).toBe('')
  })
})
