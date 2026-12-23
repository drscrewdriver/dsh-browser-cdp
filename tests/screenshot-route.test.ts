import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { EgoContext } from '../src/types.ts'
import { initCastServer, EGO_SCREENSHOT_ROUTE } from '../src/cast-server.ts'

type CastCfg = Parameters<typeof initCastServer>[1]
type CastBridge = Parameters<typeof initCastServer>[2]

const here = dirname(fileURLToPath(import.meta.url))
const workerSrc = readFileSync(join(here, '../src/worker/cdp-cast-worker.ts'), 'utf8')

const rootDir = join(tmpdir(), 'bcdp-screenshot-route-' + Date.now() + '-' + Math.random().toString(36).slice(2))
const stateDir = join(rootDir, 'ego-lite-linux')
const stateFile = join(stateDir, 'dsh-browser-cdp.cast.json')
const previousStateDir = process.env.EGO_LINUX_STATE_DIR
process.env.EGO_LINUX_STATE_DIR = stateDir

const TRUST = { headers: { cookie: 'dsh-auth-abc=1' } }

class MockRes {
  statusCode = 0
  headers: Record<string, unknown> = {}
  body: unknown = null
  writeHead(code: number, hs?: Record<string, unknown>) { this.statusCode = code; Object.assign(this.headers, hs ?? {}); return this }
  setHeader(k: string, v: unknown) { this.headers[k] = v }
  end(chunk?: unknown) { if (chunk !== undefined) this.body = chunk }
  json() { return JSON.parse(String(this.body)) as Record<string, unknown> }
}

interface Handlers { [path: string]: (req: unknown, res: unknown) => Promise<void> }

function mount(): Handlers {
  const handlers: Handlers = {}
  const webServer = {
    register: (opts: { path: string; handler: (req: unknown, res: unknown) => Promise<void> }) => {
      handlers[opts.path] = opts.handler
      return () => {}
    },
  }
  const ctx = {
    get: (name: string) => (name === 'webServer' ? webServer : undefined),
    subprocess: { spawn: () => { throw new Error('no subprocess under test') } },
    effect: () => {},
    logger: { info: () => {}, warn: () => {} },
  } as unknown as EgoContext
  const cfg = { captureBackend: 'auto', streamProfile: 'balanced' } as unknown as CastCfg
  const bridge = { onChange: () => () => {}, source: () => ({}) } as unknown as CastBridge
  initCastServer(ctx, cfg, bridge, null, undefined, undefined, null)
  return handlers
}

function request(payload: unknown): Readable & { headers: Record<string, string> } {
  return Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { headers: { cookie: 'dsh-auth-abc=1' } })
}

let fake: Server
let port = 0
let screenshotRequests: Record<string, unknown>[] = []
let replyStatus = 200
let replyBody: Record<string, unknown> = { ok: true, mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }

function writeState(): void {
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(stateFile, JSON.stringify({ port, pid: process.pid }), 'utf8')
}
function clearState(): void { rmSync(stateDir, { recursive: true, force: true }) }

beforeAll(async () => {
  mkdirSync(stateDir, { recursive: true })
  fake = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/screenshot') {
      const chunks: Buffer[] = []
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk as Uint8Array)))
      req.on('end', () => {
        try { screenshotRequests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>) } catch { screenshotRequests.push({}) }
        res.writeHead(replyStatus, { 'content-type': 'application/json' })
        res.end(JSON.stringify(replyBody))
      })
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: false }))
  })
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', () => resolve()))
  port = (fake.address() as AddressInfo).port
})

beforeEach(() => {
  screenshotRequests = []
  replyStatus = 200
  replyBody = { ok: true, mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }
  clearState()
  mkdirSync(stateDir, { recursive: true })
})

afterAll(async () => {
  await new Promise<void>((resolve) => fake.close(() => resolve()))
  clearState()
  rmSync(rootDir, { recursive: true, force: true })
  if (previousStateDir === undefined) delete process.env.EGO_LINUX_STATE_DIR
  else process.env.EGO_LINUX_STATE_DIR = previousStateDir
})

describe('POST /api/bcdp/screenshot — host screenshot proxy', () => {
  it('exports the route and rejects a missing targetId with 400 before touching the worker', async () => {
    expect(EGO_SCREENSHOT_ROUTE).toBe('/api/bcdp/screenshot')
    const h = mount()
    const res = new MockRes()
    await h[EGO_SCREENSHOT_ROUTE](request({}), res)
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ ok: false, error: 'targetId required' })
  })

  it('returns 501 when no worker can be ensured', async () => {
    const h = mount()
    const res = new MockRes()
    await h[EGO_SCREENSHOT_ROUTE](request({ targetId: 'tab-1' }), res)
    expect(res.statusCode).toBe(501)
    expect(res.json()).toMatchObject({ ok: false })
  })

  it('proxies the targetId to the worker and passes through a 200 PNG data URL', async () => {
    writeState()
    const h = mount()
    const res = new MockRes()
    await h[EGO_SCREENSHOT_ROUTE](request({ targetId: 'tab-1' }), res)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true, mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA' })
    expect(screenshotRequests).toEqual([{ targetId: 'tab-1' }])
  })

  it('maps a worker 502 to host 502 and preserves the error body', async () => {
    writeState()
    replyStatus = 502
    replyBody = { ok: false, error: 'no live browser' }
    const h = mount()
    const res = new MockRes()
    await h[EGO_SCREENSHOT_ROUTE](request({ targetId: 'tab-1' }), res)
    expect(res.statusCode).toBe(502)
    expect(res.json()).toEqual({ ok: false, error: 'no live browser' })
  })
})

describe('worker /api/screenshot source contract', () => {
  it('captures a full-surface PNG and keeps the route error branches', () => {
    for (const fragment of [
      '/api/screenshot', 'Page.captureScreenshot', "format: 'png'", 'fromSurface: true',
      'no live browser', 'targetId required', 'empty screenshot', 'data:image/png;base64,',
    ]) {
      expect(workerSrc).toContain(fragment)
    }
  })
})
