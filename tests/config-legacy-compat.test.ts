/**
 * Legacy read-compat regression (1.22.9). Locks that a config written in the
 * ≤1.21.6-rc.1 era still reads on 1.22.9 without throwing and with the right
 * values. Pure local import of `../src/config.ts` only — no host / cross-repo
 * import (CI ban, see the `quicksearch-e2e.test.ts` precedent).
 *
 * Rows already pinned by `config.test.ts` (empty-config defaults, castFpsCap:60
 * clamp, cdpTargets→links kind=cdp, localHeadless boolean passthrough) are NOT
 * duplicated here; this file adds only the genuine gaps from spec §改动 5.
 */
import { describe, it, expect } from 'vitest'
import { Config, resolveConfig } from '../src/config.ts'

describe('config legacy read-compat (1.22.9 regression lock)', () => {
  it('legacy boolean localHeadless:true folds to headless MODE (normalizeHeadlessMode)', () => {
    // config.test.ts only pins the resolved boolean; this pins the three-state
    // the settings card and launcher share, i.e. the legacy→mode normalization.
    const c = resolveConfig({ localHeadless: true } as never)
    expect(c.headlessMode).toBe('headless')
    expect(c.localHeadless).toBe(true)
  })

  it('legacy boolean localHeadless:false folds to headed MODE', () => {
    const c = resolveConfig({ localHeadless: false } as never)
    expect(c.headlessMode).toBe('headed')
    expect(c.localHeadless).toBe(false)
  })

  it('legacy castFpsCap:20 with no cdpFps resolves cdpFps to 20 (fallback still live)', () => {
    // config.test.ts clamps castFpsCap:60→30; this pins the in-range pass-through.
    expect(resolveConfig({ castFpsCap: 20 } as never).cdpFps).toBe(20)
  })

  it('heals a stored ego-cli useSdkPath:false row back to true on read', () => {
    // v1.7.1-rc.5: useSdkPath is always-on; an old profile that persisted false
    // must be repaired, not rejected (cdp-targets.ts coerceLink).
    const c = resolveConfig({
      links: [{ kind: 'ego-cli', id: 'cli', label: '', cliPath: '/x/ego-browser', useSdkPath: false, enabled: true, note: '' }],
    } as never)
    expect(c.links).toHaveLength(1)
    expect((c.links[0] as { useSdkPath?: boolean }).useSdkPath).toBe(true)
  })

  it('reads an old-style cdpTargets array without a kind discriminator into links', () => {
    const c = resolveConfig({
      cdpTargets: [{ id: 'old', label: 'Legacy', endpoint: 'http://legacy:9222', enabled: true, note: '' }],
    } as never)
    expect(c.links).toHaveLength(1)
    expect(c.links[0]!.kind).toBe('cdp')
  })

  it('tolerates unknown keys without throwing (no .strict() anywhere)', () => {
    // The real compat guarantee is "a removed/stale key never breaks the read".
    // There is no .strict()/.passthrough() in the repo, so decode must not throw
    // and resolveConfig (which only reads known keys) must ignore the stray one.
    const decoded = (Config as unknown as (v: unknown) => Record<string, unknown>)({ someRemovedKey: 1, anotherGone: 'x', proxyMode: 'auto' })
    expect(() => decoded).not.toThrow()
    expect(() => (Config as unknown as (v: unknown) => unknown)({ someRemovedKey: 1 })).not.toThrow()
    const c = resolveConfig({ someRemovedKey: 1 } as never)
    expect('someRemovedKey' in c).toBe(false)
    expect(() => resolveConfig({ someRemovedKey: 1 } as never)).not.toThrow()
  })

  it('resolves the 1.22.x new keys to their documented defaults when all absent', () => {
    const c = resolveConfig({})
    expect(c.entryGateOff).toBe(false)
    expect(c.subagentAllow).toEqual([])
    expect(c.guideSection).toBe(true)
    expect(c.autoHeadedOnHuman).toBe(true)
  })

  it('reads the user real profile section (no localUserDataDir) without throwing', () => {
    // Verbatim shape from cordis.patch.yml: proxy group + 4 links + tier flags,
    // localUserDataDir intentionally absent — that IS the real profile state.
    const SECTION = {
      isolateSpaces: true,
      tabTracking: 'active',
      proxyGroup: ['http://127.0.0.1:30987'],
      links: [
        { kind: 'ego-cli', id: 'a', label: 'T', cliPath: '', enabled: true, note: '' },
        { kind: 'cdp', id: 'b', label: 'B', endpoint: 'http://127.0.0.1:9222', enabled: true, note: '' },
        { kind: 'lightpanda', id: 'c', label: 'C', servePath: '', enabled: true, note: '' },
        { kind: 'obscura', id: 'd', label: 'D', servePath: '', enabled: true, note: '' },
      ],
      activeTargetId: 'a',
      toolBrowse: true, toolExtended: true, toolJudge: false,
      allowProbeColdStart: false,
      localHeadless: true,
    }
    const c = resolveConfig(SECTION as never)
    expect(c.proxyGroup).toEqual(['http://127.0.0.1:30987'])
    expect(c.links.length).toBeGreaterThan(0)
    expect(c.localUserDataDir).toBe('')
  })
})
