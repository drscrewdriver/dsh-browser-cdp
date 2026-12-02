/**
 * Regression: the proxy-group panel could not save ANY row.
 *
 * Reported as "http://127.0.0.1:30987 被拒绝写入" — the panel showed
 * `errWrite` ("宿主拒绝了这次修改") for a perfectly valid proxy.
 *
 * Root cause: `gateway.ts` keeps an allow-list of config keys its `set` endpoint
 * accepts (`isWritableConfigKey`). `proxyGroup`, `proxyMode` and
 * `proxyProbeTimeoutMs` were never added, so on hosts that route the settings
 * card through the bridge track (no `configForms` service) every write was
 * silently dropped and `commitField` correctly reported failure. The socks work
 * in 1.22.4 made this far more visible (users actually started configuring
 * proxies), but the hole predates it: the group editor shipped earlier with the
 * same missing keys.
 *
 * The test asserts the allow-list contains every field the panel writes. It is
 * deliberately a list-of-fields check rather than a one-off assertion for
 * `proxyGroup`: the bug class is "panel writes a key the gateway drops", and it
 * recurs every time a new settings row is added.
 */
import { describe, it, expect } from 'vitest'

import { extractPatch, isWritableConfigKey } from '../src/gateway.ts'
import { Config, resolveConfig } from '../src/config.ts'

/** Every field the settings panel can write, with the component that writes it. */
const PANEL_WRITABLE_FIELDS: readonly string[] = [
  // proxy group block (FamProxyBlock)
  'proxyGroup',
  'proxyMode',
  'proxyProbeTimeoutMs',
  // egress
  'browserProxy',
  // three-state headless (1.22.0)
  'localHeadless',
  'autoHeadedOnHuman',
]

describe('gateway allow-list covers every panel-writable field', () => {
  for (const field of PANEL_WRITABLE_FIELDS) {
    it(`${field} is writable`, () => {
      expect(isWritableConfigKey(field)).toBe(true)
    })
  }

  it('every allow-listed proxy/headless field actually exists in the Config schema', () => {
    // The other direction of the same bug: an allow-list entry with no schema
    // field means the panel would accept a write the config then ignores.
    // Probe via resolveConfig's output shape rather than Config.toJSON() — the
    // schemastery JSON dump returns {} for this schema shape, which would make
    // this assertion vacuously pass.
    const resolved = resolveConfig({} as never)
    for (const field of PANEL_WRITABLE_FIELDS) {
      expect(Object.keys(resolved), `${field} is allow-listed but not resolved`).toContain(field)
    }
  })

  it('still rejects keys that are not config fields (the allow-list is not open)', () => {
    expect(isWritableConfigKey('__proto__')).toBe(false)
    expect(isWritableConfigKey('definitelyNotAField')).toBe(false)
  })
})

describe('the reported case', () => {
  it('a loopback http proxy row is writable', () => {
    // Exactly what the screenshot showed being refused.
    expect(isWritableConfigKey('proxyGroup')).toBe(true)
  })

  it('the whole array survives extractPatch (not just the key check)', () => {
    // The allow-list test above proves the key passes the gate; this proves the
    // VALUE does too. A string-only patch handler would pass the first test and
    // still drop the array, so both directions need pinning.
    const patch = extractPatch({
      patch: {
        proxyGroup: ['http://127.0.0.1:30987'],
        proxyMode: 'proxy',
        proxyProbeTimeoutMs: 3000,
      },
    })
    expect(patch.proxyGroup).toEqual(['http://127.0.0.1:30987'])
    expect(patch.proxyMode).toBe('proxy')
    expect(patch.proxyProbeTimeoutMs).toBe(3000)
  })

  it('a multi-row group keeps its order through the wire', () => {
    // Order is priority (row 0 = the browser-tier egress), so a handler that
    // reordered or deduped here would silently change which proxy is used.
    const rows = ['socks5://10.0.0.1:1080', 'http://127.0.0.1:30987', 'socks5h://10.0.0.2:1080']
    const patch = extractPatch({ patch: { proxyGroup: rows } })
    expect(patch.proxyGroup).toEqual(rows)
  })
})
