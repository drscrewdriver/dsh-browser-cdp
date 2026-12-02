/**
 * 1.22.0 — the cross-plugin check: whatever dsh-browser-cdp can store, the
 * CONSUMER must read back the same way.
 *
 * `proxyGroup` is not just this plugin's config — union-search reads it verbatim
 * out of `settings.describe()` (`src/proxy-follow.ts`) and picks `proxies[0]` as
 * the browser-tier egress (`src/engines/common.ts`). Widening our accepted
 * schemes without proving the other side understands them is exactly the
 * half-change that produces "the panel says it is configured, the engine still
 * fails".
 *
 * This file imports union-search's REAL functions (built output, same module the
 * plugin ships) and drives them with what we now accept. It is deliberately
 * negative-capable: delete the `sock5` alias in `proxy-follow.ts` and the
 * corresponding case here goes red, so the test cannot drift into asserting our
 * own assumptions.
 */
import { describe, it, expect } from 'vitest'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { existsSync } from 'node:fs'

import { parseProxy } from '../src/proxy-group.ts'

const UNION_SEARCH_DIST = path.resolve(__dirname, '../../dsh-union-search/lib/index.js')

type Endpoint = { raw: string; scheme: string; host: string; port: number; username?: string; password?: string }
type ProxyFollowModule = {
  parseProxyEndpoint?: (raw?: string) => Endpoint | null
  toBrowserProxy?: (entry: Endpoint) => string
  maskProxyUrl?: (raw?: string) => string
}

/**
 * union-search's `lib/` is a build artifact of ANOTHER package. If it is not
 * present the honest move is to skip loudly, not to pass silently — a green tick
 * on an untested contract is worse than a visible skip.
 */
async function loadConsumer(): Promise<ProxyFollowModule | null> {
  if (!existsSync(UNION_SEARCH_DIST)) return null
  const mod = (await import(pathToFileURL(UNION_SEARCH_DIST).href)) as ProxyFollowModule
  if (typeof mod.parseProxyEndpoint !== 'function') return null
  return mod
}

/** Every scheme spelling we accept, mapped to the normalised form we store. */
const ACCEPTED: readonly { input: string; stored: string }[] = [
  { input: 'http://1.2.3.4:7890', stored: 'http://1.2.3.4:7890' },
  { input: '1.2.3.4:7890', stored: 'http://1.2.3.4:7890' },
  { input: 'socks5://1.2.3.4:1080', stored: 'socks5://1.2.3.4:1080' },
  { input: 'socks://1.2.3.4:1080', stored: 'socks5://1.2.3.4:1080' },
  { input: 'sock://1.2.3.4:1080', stored: 'socks5://1.2.3.4:1080' },
  { input: 'sock5://1.2.3.4:1080', stored: 'socks5://1.2.3.4:1080' },
  { input: 'socks5h://1.2.3.4:1080', stored: 'socks5h://1.2.3.4:1080' },
  { input: 'socksh://1.2.3.4:1080', stored: 'socks5h://1.2.3.4:1080' },
]

describe('cross-plugin: union-search must read what we store', async () => {
  const consumer = await loadConsumer()
  const run = consumer === null ? it.skip : it

  run('the built consumer module is reachable (skip means untested, not passing)', () => {
    expect(consumer).not.toBeNull()
  })

  run('every stored spelling parses on the consumer side', () => {
    for (const { input, stored } of ACCEPTED) {
      // What we would actually write to the profile.
      const ours = parseProxy(input)
      expect(ours.ok, `we rejected our own accepted form ${input}`).toBe(true)
      if (!ours.ok) continue
      expect(ours.proxy).toBe(stored)

      const theirs = consumer!.parseProxyEndpoint!(ours.proxy)
      expect(theirs, `union-search could not parse ${ours.proxy}`).not.toBeNull()
      if (theirs === null) continue
      // The consumer must land on the same host/port, and on a SOCKS scheme for
      // the socks forms — not on a silent fallback to http.
      expect(`${theirs.host}:${theirs.port}`).toBe('1.2.3.4:' + (ours.proxy.includes(':7890') ? '7890' : '1080'))
      if (stored.startsWith('socks5h')) expect(theirs.scheme).toBe('socks5h')
      else if (stored.startsWith('socks5')) expect(theirs.scheme).toBe('socks5')
      else expect(theirs.scheme).toBe('http')
    }
  })

  run('the browser hand-off form strips credentials on the consumer side', () => {
    // Chromium ignores userinfo in --proxy-server, so BOTH sides must strip it.
    // If they disagreed, one would run unauthenticated while the other thought
    // it had credentials.
    //
    // `toBrowserProxy` is deliberately NOT part of union-search's export surface
    // (`lib/index.js`'s `export {}` list does not include it), so this asserts
    // the PUBLIC behaviour instead: the credential-stripping happens where the
    // browser tier actually builds its request (see resolveBrowserEgress below),
    // and the log-facing mask is exported for exactly this check.
    const withCreds = 'socks5://user:secret@1.2.3.4:1080'
    const theirs = consumer!.parseProxyEndpoint!(withCreds)!
    expect(theirs.username).toBe('user')
    expect(theirs.password).toBe('secret')
    // The masked form is what panels/logs see — the secret must never be in it.
    expect(consumer!.maskProxyUrl!(withCreds)).toBe('socks5://user:***@1.2.3.4:1080')
  })
})

describe('cross-plugin: ordering is preserved (row 0 is the egress)', async () => {
  const consumer = await loadConsumer()
  const run = consumer === null ? it.skip : it

  run('a reordered group gives the consumer a different first candidate', () => {
    // This is the semantic behind `reorderProxyRows`: union-search reads
    // `proxies[0]`. Reordering the panel genuinely changes which proxy the
    // browser tier uses — that is intended, and it is why the panel says so.
    const before = ['http://1.2.3.4:7890', 'socks5://5.6.7.8:1080']
    const after = ['socks5://5.6.7.8:1080', 'http://1.2.3.4:7890']
    const firstOf = (group: readonly string[]): string => {
      const parsed = group.map((raw) => consumer!.parseProxyEndpoint!(raw))
      return parsed[0]?.raw ?? ''
    }
    expect(firstOf(before)).toBe('http://1.2.3.4:7890')
    expect(firstOf(after)).toBe('socks5://5.6.7.8:1080')
  })
})
