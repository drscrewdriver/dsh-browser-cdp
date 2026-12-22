// dsh-browser-cdp#58 — quick-search concurrent ensure must serialize per slot.
//
// The child process is a FakeChild whose pid is a real sleeper, so isAlive()
// and endpointAnswers() follow the production reuse path instead of stubs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  ensureQuickSearchChrome,
  quickSearchChromeStatus,
  shutdownAllQuickSearchChrome,
  type ChromeSlotKey,
} from '../src/search-chrome.ts'

const captured = vi.hoisted(() => ({
  calls: [] as Array<{ command: string; args: string[]; pid: number }>,
  victims: [] as Array<import('node:child_process').ChildProcess>,
  announce: { wsUrl: '' },
  failNext: false,
  delayMs: 60,
}))

vi.mock('node:child_process', async () => {
  const { EventEmitter } = await import('node:events')
  const real = await vi.importActual<typeof import('node:child_process')>('node:child_process')
  class FakeChild extends EventEmitter {
    pid = 0
    stderr = new EventEmitter()
    stdout = new EventEmitter()
    stdin = null
    killed = false
    private victim: import('node:child_process').ChildProcess | null = null
    adopt(victim: import('node:child_process').ChildProcess, pid: number): void {
      this.victim = victim
      this.pid = pid
    }
    kill(): boolean {
      this.killed = true
      try { this.victim?.kill('SIGKILL') } catch { /* ignore */ }
      return true
    }
  }
  return {
    ...real,
    spawn: (command: string, args: string[]) => {
      const child = new FakeChild()
      const victim = real.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      child.adopt(victim, victim.pid ?? 0)
      captured.calls.push({ command, args, pid: child.pid })
      captured.victims.push(victim)
      if (captured.failNext) {
        captured.failNext = false
        setTimeout(() => { child.emit('exit', 1, null) }, 25)
        return child
      }
      setTimeout(() => {
        child.stderr.emit('data', Buffer.from('DevTools listening on ' + captured.announce.wsUrl + '\n'))
      }, captured.delayMs)
      return child
    },
  }
})

const dirs: string[] = []
const servers: Server[] = []
let currentDir = ''

beforeEach(() => {
  captured.calls.length = 0
  captured.failNext = false
  captured.delayMs = 60
})

afterEach(async () => {
  for (const victim of captured.victims.splice(0)) { try { victim.kill('SIGKILL') } catch { /* ignore */ } }
  if (currentDir !== '') await shutdownAllQuickSearchChrome(currentDir).catch(() => {})
  currentDir = ''
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }).catch(() => {})
  for (const server of servers.splice(0)) server.close()
})

async function tempStateDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'qs-concurrency-'))
  dirs.push(dir)
  currentDir = dir
  return dir
}

async function fakeCdp(): Promise<string> {
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/json/version') === true) {
      const port = (server.address() as { port: number }).port
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + port + '/devtools/browser/fake' }))
      return
    }
    res.statusCode = 404
    res.end('nope')
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  return 'ws://127.0.0.1:' + port + '/devtools/browser/fake'
}

const opts = (dir: string, key: ChromeSlotKey, headless: boolean | 'headless' | 'headed') => ({
  stateDir: dir,
  slotKey: key,
  proxy: '',
  headless,
  keepAliveMs: 0,
})

describe('quick-search slot serialization (#58)', () => {
  it('T1 cold-start race: one spawn, same endpoint, one fresh and one reused', async () => {
    const dir = await tempStateDir()
    captured.announce.wsUrl = await fakeCdp()
    captured.delayMs = 80
    const key: ChromeSlotKey = 'engine:t1'

    const [first, second] = await Promise.all([
      ensureQuickSearchChrome(opts(dir, key, true)),
      ensureQuickSearchChrome(opts(dir, key, true)),
    ])

    expect(captured.calls).toHaveLength(1)
    expect(first.pid).toBe(second.pid)
    expect(first.wsUrl).toBe(second.wsUrl)
    expect(first.reused).toBe(false)
    expect(second.reused).toBe(true)
  })

  it('T2 waiter re-evaluates headless mode and respawns instead of sharing the in-flight result', async () => {
    const dir = await tempStateDir()
    captured.announce.wsUrl = await fakeCdp()
    captured.delayMs = 80
    const key: ChromeSlotKey = 'engine:t2'

    const first = ensureQuickSearchChrome(opts(dir, key, 'headless'))
    const second = ensureQuickSearchChrome(opts(dir, key, 'headed'))
    const [firstEndpoint, secondEndpoint] = await Promise.all([first, second])

    expect(captured.calls).toHaveLength(2)
    expect(firstEndpoint.reused).toBe(false)
    expect(secondEndpoint.reused).toBe(false)
    expect(captured.calls[0]!.args).toContain('--headless=new')
    expect(captured.calls[1]!.args.some((arg) => arg.startsWith('--headless'))).toBe(false)
    const slot = quickSearchChromeStatus(dir).slots.find((entry) => entry.key === key)
    expect(slot?.headless).toBe(false)
  })

  it('T3 a failed first spawn releases the lock and the next ensure succeeds', async () => {
    const dir = await tempStateDir()
    captured.announce.wsUrl = await fakeCdp()
    captured.failNext = true
    const key: ChromeSlotKey = 'engine:t3'

    await expect(ensureQuickSearchChrome(opts(dir, key, true))).rejects.toThrow(/exited before announcing/)
    const retried = await ensureQuickSearchChrome(opts(dir, key, true))

    expect(captured.calls).toHaveLength(2)
    expect(retried.reused).toBe(false)
    const slot = quickSearchChromeStatus(dir).slots.find((entry) => entry.key === key)
    expect(slot?.running).toBe(true)
  })
})
