import { afterEach, describe, expect, it, vi } from 'vitest'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { dshHomePath, pluginCacheRoot, resolveDshHome } from '../src/dsh-home.ts'

/**
 * The plugin's on-disk state must follow the harness home, which DSH lets a
 * user relocate with `$DSH_HOME` (the Desktop app sets it on every launch).
 * These pin the precedence: the variable when it names a path, `~/.dsh`
 * otherwise — and never the working directory for a blank value.
 *
 * The variable is stubbed for every assertion: a developer machine may itself
 * run DSH from a relocated home, and the harness-facing default is what the
 * suite must pin, not whatever this process inherited.
 */
const DEFAULT_HOME = join(homedir(), '.dsh')
const DEFAULT_CACHE = join(DEFAULT_HOME, 'cache', 'dsh-browser-cdp')

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('resolveDshHome', () => {
  it('defaults to <os home>/.dsh when the variable is unset', () => {
    vi.stubEnv('DSH_HOME', '')
    vi.stubEnv('DSH_HOME', undefined)
    expect(resolveDshHome({})).toBe(DEFAULT_HOME)
    expect(resolveDshHome()).toBe(DEFAULT_HOME)
  })

  it('treats an empty or whitespace-only variable as unset', () => {
    expect(resolveDshHome({ DSH_HOME: '' })).toBe(DEFAULT_HOME)
    expect(resolveDshHome({ DSH_HOME: '   ' })).toBe(DEFAULT_HOME)
  })

  it('resolves the variable to an absolute path', () => {
    expect(resolveDshHome({ DSH_HOME: '/srv/dsh' })).toBe(resolve('/srv/dsh'))
    expect(resolveDshHome({ DSH_HOME: join('relative', 'dsh') })).toBe(resolve(join('relative', 'dsh')))
  })

  it('expands a leading ~ against the os home', () => {
    expect(resolveDshHome({ DSH_HOME: '~/dsh-home' })).toBe(join(homedir(), 'dsh-home'))
  })

  it('reads the variable from the process environment by default', () => {
    vi.stubEnv('DSH_HOME', '/srv/dsh')
    expect(resolveDshHome()).toBe(resolve('/srv/dsh'))
  })
})

describe('dshHomePath', () => {
  it('joins segments onto the default home', () => {
    vi.stubEnv('DSH_HOME', undefined)
    expect(dshHomePath('cache', 'dsh-browser-cdp', 'launcher.json')).toBe(
      join(DEFAULT_CACHE, 'launcher.json'),
    )
  })

  it('returns the home itself for no segments', () => {
    vi.stubEnv('DSH_HOME', undefined)
    expect(dshHomePath()).toBe(DEFAULT_HOME)
  })

  it('follows a relocated home', () => {
    // resolve() rather than join(): on Windows an absolute POSIX path resolves
    // against the current drive, so '/srv/dsh' is '<drive>:\srv\dsh'.
    vi.stubEnv('DSH_HOME', '/srv/dsh')
    expect(dshHomePath('cache', 'dsh-browser-cdp', 'launcher.json')).toBe(
      join(resolve('/srv/dsh'), 'cache', 'dsh-browser-cdp', 'launcher.json'),
    )
  })
})

describe('pluginCacheRoot', () => {
  it('is <home>/cache/dsh-browser-cdp by default', () => {
    vi.stubEnv('DSH_HOME', undefined)
    expect(pluginCacheRoot()).toBe(DEFAULT_CACHE)
  })

  it('keeps an explicit cache root', () => {
    expect(pluginCacheRoot('/tmp/ffmpeg-cache')).toBe('/tmp/ffmpeg-cache')
  })

  it('ignores an empty explicit root the way the ffmpeg manager always has', () => {
    vi.stubEnv('DSH_HOME', undefined)
    expect(pluginCacheRoot('')).toBe(DEFAULT_CACHE)
  })

  it('follows a relocated home', () => {
    vi.stubEnv('DSH_HOME', '/srv/dsh')
    expect(pluginCacheRoot()).toBe(join(resolve('/srv/dsh'), 'cache', 'dsh-browser-cdp'))
  })
})
