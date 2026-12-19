import { afterEach, describe, expect, it, vi } from 'vitest'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import {
  buildMoliServeArgs,
  defaultMoliStorageDir,
  discoverMoliBinary,
  launchMoliServe,
  MOLI_BLOCKED_ARGS,
  moliBinaryVersion,
} from '../src/cdp/launcher.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

/**
 * The managed `moli serve` argv is a contract, not a preference list: the port
 * is how the plugin finds the serve again, `--profile-dir` is what stops Moli
 * from putting state in `%TEMP%` (measured: `os error 5` under this machine's
 * ACL), and the layout switch is a capability switch (mock cannot screenshot).
 * So every one of them is plugin-owned and a user `moliArgs` may not touch it.
 */
describe('moli serve argv', () => {
  it('builds the managed base: serve + loopback host + assigned port + managed profile', () => {
    const args = buildMoliServeArgs({ port: 9333, profileDir: 'C:/prof' })
    expect(args).toEqual(['serve', '--host', '127.0.0.1', '--port', '9333', '--profile-dir', 'C:/prof'])
    expect(args).toContain('--host')
    expect(args).toContain('--profile-dir')
  })

  it('rejects --port / --host injection from moliArgs', () => {
    const args = buildMoliServeArgs({ port: 9333, profileDir: 'C:/prof', extra: '--port 1 --host 0.0.0.0 --user-agent x' })
    expect(args.filter((a) => a === '--host')).toHaveLength(1)
    expect(args.filter((a) => a === '--port')).toHaveLength(1)
    expect(args).toContain('--user-agent')
    expect(args).toContain('x')
    expect(args.join(' ')).not.toContain('0.0.0.0')
    expect(args).not.toContain('1')
  })

  it('rejects the short spellings (-p, -P) and the managed profile dir', () => {
    const args = buildMoliServeArgs({ port: 9333, profileDir: 'C:/prof', extra: '-p 1 -P C:/evil --profile-dir C:/evil2 --cookie-jar out.txt' })
    expect(args).toEqual(['serve', '--host', '127.0.0.1', '--port', '9333', '--profile-dir', 'C:/prof'])
  })

  it('rejects layout flags in moliArgs: the setting owns the layout', () => {
    const args = buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'mock', extra: '--lazy -l --realtime --mock --scrollbars' })
    expect(args).toEqual(['serve', '--host', '127.0.0.1', '--port', '1', '--profile-dir', 'p'])
  })

  it('maps the layout setting onto the real switches (there is no --layout flag)', () => {
    expect(buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'mock' })).not.toContain('--lazy')
    expect(buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'lazy' })).toContain('--lazy')
    expect(buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'realtime' })).toContain('--realtime')
    expect(buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'realtime' })).not.toContain('--lazy')
    // The default is mock, and mock is the serve default — no flag at all.
    expect(buildMoliServeArgs({ port: 1, profileDir: 'p' })).toEqual(
      buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'mock' }),
    )
  })

  it('drops --screencast-interval-ms: it only makes sense with a layout the plugin owns', () => {
    const args = buildMoliServeArgs({ port: 1, profileDir: 'p', layout: 'lazy', extra: '--screencast-interval-ms 500 --user-agent ua' })
    expect(args).toContain('--lazy')
    expect(args).not.toContain('--screencast-interval-ms')
    expect(args).toContain('ua')
  })

  it('keeps the blocked table non-empty and reason-bearing (one filter serves both serves)', () => {
    expect(MOLI_BLOCKED_ARGS).toContain('--host')
    expect(MOLI_BLOCKED_ARGS).toContain('--port')
    expect(MOLI_BLOCKED_ARGS).toContain('--profile-dir')
  })
})

/** Discovery is probe-only: an empty answer is the honest "not installed" state. */
describe('moli binary discovery', () => {
  const existsFor = (present: readonly string[]) => (p: string) => present.includes(p)

  it('lets the explicit path win unconditionally', () => {
    expect(discoverMoliBinary('C:/x/moli.exe', 'win32', existsFor(['C:/other/moli.exe']), 'C:\\other')).toBe('C:/x/moli.exe')
  })

  it('walks PATH before the platform install roots', () => {
    const onPath = join('C:\\tools', 'moli.exe')
    expect(discoverMoliBinary('', 'win32', existsFor([onPath, 'C:/Program Files/moli/moli.exe']), 'C:\\Windows;C:\\tools')).toBe(onPath)
  })

  it('falls back to the platform roots when PATH misses', () => {
    const local = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'moli', 'moli.exe')
    expect(discoverMoliBinary('', 'win32', existsFor([local]), '')).toBe(local)
    expect(discoverMoliBinary('', 'linux', existsFor(['/opt/homebrew/bin/moli']), '')).toBe('/opt/homebrew/bin/moli')
  })

  it('returns empty (never a bare PATH name) when nothing is installed — no download, no guess', () => {
    expect(discoverMoliBinary('', 'win32', existsFor([]), '')).toBe('')
    expect(discoverMoliBinary('', 'linux', existsFor([]), '')).toBe('')
  })

  it('uses the managed profile dir by default, never a user profile', () => {
    vi.stubEnv('DSH_HOME', undefined)
    expect(defaultMoliStorageDir()).toBe(join(homedir(), '.dsh', 'cache', 'dsh-browser-cdp', 'moli-profile'))
  })

  it('follows $DSH_HOME for the managed profile and the cached binary', () => {
    vi.stubEnv('DSH_HOME', '/srv/dsh')
    const cache = join(resolve('/srv/dsh'), 'cache', 'dsh-browser-cdp')
    expect(defaultMoliStorageDir()).toBe(join(cache, 'moli-profile'))
    const cached = join(cache, 'bin', process.platform === 'win32' ? 'moli.exe' : 'moli')
    expect(discoverMoliBinary('', process.platform, existsFor([cached]), '')).toBe(cached)
  })
})

/** `launchMoliServe` reuses like obscura, except the layout is part of identity. */
describe('launchMoliServe', () => {
  interface Rec { pid: number; port: number; userDataDir: string; endpoint: string; startedAt: number; engine?: string; storageDir?: string; layout?: string }

  function moliIo(options: { bin?: string; ready?: boolean; spawnPid?: number } = {}) {
    const state: Record<string, string> = {}
    const alive = new Set<number>()
    const spawned: Array<{ bin: string; args: readonly string[] }> = []
    const killed: number[] = []
    const bin = options.bin ?? 'C:/tools/moli.exe'
    const spawnPid = options.spawnPid ?? 4242
    const io = {
      exists: (p: string) => p === bin || p in state,
      readFile: (p: string) => state[p]!,
      writeFile: (p: string, d: string) => { state[p] = d },
      removeFile: (p: string) => { delete state[p] },
      isAlive: (pid: number) => alive.has(pid),
      killTree: (pid: number) => { alive.delete(pid); killed.push(pid) },
      spawn: (spawnedBin: string, args: readonly string[]) => {
        spawned.push({ bin: spawnedBin, args })
        alive.add(spawnPid)
        return { pid: spawnPid }
      },
      fetchVersion: async () => ({ ok: options.ready !== false }),
      now: (() => { let t = 1000; return () => (t += 300) })(),
      sleep: async () => undefined,
      makePort: async () => 9333,
    }
    const read = () => JSON.parse(state['launcher.json'] ?? 'null') as Rec | null
    const seed = (rec: Rec) => { state['launcher.json'] = JSON.stringify(rec) }
    return { io, spawned, killed, read, seed }
  }

  const seedRecord = (over: Partial<Rec>): Rec => ({
    pid: 111,
    port: 9333,
    userDataDir: 'C:/prof',
    endpoint: 'http://127.0.0.1:9333',
    startedAt: 1,
    engine: 'moli',
    storageDir: 'C:/prof',
    layout: 'mock',
    ...over,
  })

  it('launches with the managed profile dir and records engine + layout', async () => {
    const h = moliIo()
    const out = await launchMoliServe({ servePath: 'C:/tools/moli.exe', layout: 'lazy', statePath: 'launcher.json', platform: 'win32' }, h.io)
    expect(out.ok).toBe(true)
    expect(h.spawned[0]!.args).toContain('--profile-dir')
    expect(h.spawned[0]!.args).toContain('--lazy')
    expect(h.read()).toMatchObject({ engine: 'moli', layout: 'lazy' })
  })

  it('reuses a live serve with the same layout', async () => {
    const h = moliIo()
    h.seed(seedRecord({ layout: 'lazy' }))
    const out = await launchMoliServe({ layout: 'lazy', statePath: 'launcher.json', platform: 'win32' }, { ...h.io, isAlive: (p: number) => p === 111 })
    expect(out).toMatchObject({ ok: true, reused: true, pid: 111 })
    expect(h.spawned).toHaveLength(0)
  })

  it('relaunches when the recorded layout differs (mock cannot screenshot)', async () => {
    const h = moliIo()
    h.seed(seedRecord({ layout: 'mock' }))
    const out = await launchMoliServe({ servePath: 'C:/tools/moli.exe', layout: 'realtime', statePath: 'launcher.json', platform: 'win32' }, { ...h.io, isAlive: (p: number) => p === 111 })
    expect(out).toMatchObject({ ok: true, reused: false })
    expect(h.killed).toContain(111)
    expect(h.spawned[0]!.args).toContain('--realtime')
    expect(h.read()).toMatchObject({ engine: 'moli', layout: 'realtime' })
  })

  it('displaces a live non-moli record (engine singleton)', async () => {
    const h = moliIo()
    h.seed(seedRecord({ engine: 'obscura', layout: undefined }))
    const out = await launchMoliServe({ servePath: 'C:/tools/moli.exe', statePath: 'launcher.json', platform: 'win32' }, { ...h.io, isAlive: (p: number) => p === 111 })
    expect(out).toMatchObject({ ok: true, reused: false })
    expect(h.killed).toContain(111)
  })

  it('answers binary-not-found (no download attempt) when moli is absent', async () => {
    const h = moliIo({ bin: 'C:/nope/moli.exe' })
    const out = await launchMoliServe({ statePath: 'launcher.json', platform: 'win32' }, h.io)
    expect(out).toMatchObject({ ok: false, code: 'binary-not-found' })
    expect(h.spawned).toHaveLength(0)
  })

  it('reports not-ready without throwing when the serve never answers', async () => {
    const h = moliIo({ ready: false })
    const out = await launchMoliServe({ servePath: 'C:/tools/moli.exe', statePath: 'launcher.json', platform: 'win32', timeoutMs: 10 }, h.io)
    expect(out).toMatchObject({ ok: false, code: 'not-ready' })
    expect(h.read()).toBeNull()
  })
})

/**
 * The doctor's moli identity line asks the binary for its version instead of
 * guessing from the file name: "does this flag exist in my build?" is otherwise
 * unanswerable from inside the panel.
 */
describe('moli binary version probe', () => {
  it('reads the version token out of `moli --version`', () => {
    expect(moliBinaryVersion('C:/moli.exe', () => ({ status: 0, stdout: 'moli 1.1.31\n' }))).toBe('1.1.31')
    expect(moliBinaryVersion('C:/moli.exe', () => ({ status: 0, stdout: 'moli.exe 1.1.31 (rusty_v8)\n' }))).toBe('1.1.31')
  })

  it('answers empty (never a guess) when the binary is missing or fails', () => {
    expect(moliBinaryVersion('')).toBe('')
    expect(moliBinaryVersion('C:/moli.exe', () => ({ status: 1, stdout: '' }))).toBe('')
    expect(moliBinaryVersion('C:/moli.exe', () => ({ status: null, stdout: '', error: new Error('spawn ENOENT') }))).toBe('')
    expect(moliBinaryVersion('C:/moli.exe', () => ({ status: 0, stdout: 'no version here' }))).toBe('')
    expect(moliBinaryVersion('C:/moli.exe', () => { throw new Error('boom') })).toBe('')
  })
})
