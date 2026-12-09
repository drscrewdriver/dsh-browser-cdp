import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchUrlBytes, type DownloadConnectFn } from '../src/download-source.ts'
import { makeHarness } from './_mount-harness.ts'

const PDF = Buffer.from('%PDF-1.4\nfixture\n%%EOF\n', 'latin1')

interface Recorded {
  method: string
  params: Record<string, unknown>
  sessionId?: string
}

const SESSION = 'SESSION-1'
const TARGET = 'TARGET-1'
const STREAM = 'STREAM-1'
const FRAME = 'FRAME-1'

type Handler = (params: unknown) => void

/** A CDP client double: records the call sequence, answers from a script table. */
const makeClient = (answers: Record<string, (params: Record<string, unknown>) => unknown>) => {
  const calls: Recorded[] = []
  const handlers = new Map<string, Set<Handler>>()
  const client = {
    calls,
    async call(method: string, params: Record<string, unknown> = {}, sessionId?: string) {
      calls.push({ method, params, ...(sessionId === undefined ? {} : { sessionId }) })
      const answer = answers[method]
      if (!answer) throw new Error("'" + method + "' wasn't found")
      return answer(params)
    },
    on(method: string, handler: Handler) {
      if (!handlers.has(method)) handlers.set(method, new Set())
      handlers.get(method)!.add(handler)
      return () => handlers.get(method)?.delete(handler)
    },
    fire(method: string) {
      for (const handler of handlers.get(method) ?? []) handler({})
    },
  }
  return client
}

const connectWith = (client: unknown, onClose: () => void = () => {}): DownloadConnectFn => async () => ({
  client: client as never,
  close: onClose,
})

const baseAnswers = (extra: Record<string, (params: Record<string, unknown>) => unknown> = {}) => ({
  'Target.createTarget': () => ({ targetId: TARGET }),
  'Target.attachToTarget': () => ({ sessionId: SESSION }),
  'Target.closeTarget': () => ({}),
  'Page.getFrameTree': () => ({ frameTree: { frame: { id: FRAME, url: 'http://127.0.0.1:18997/inline' } } }),
  ...extra,
})

describe('fetchUrlBytes — the CDP fetch lane', () => {
  it('loads the resource with credentials in a background tab, then closes it', async () => {
    let closed = false
    const client = makeClient(
      baseAnswers({
        'Network.loadNetworkResource': () => ({
          resource: { success: true, httpStatusCode: 200, stream: STREAM },
        }),
        'IO.read': () => ({ data: PDF.toString('base64'), base64Encoded: true, eof: true }),
        'IO.close': () => ({}),
      }),
    )
    const out = await fetchUrlBytes({
      wsUrl: 'ws://127.0.0.1:9555/devtools/browser/x',
      url: 'http://127.0.0.1:18997/inline',
      connect: connectWith(client, () => { closed = true }),
    })
    expect(out).toMatchObject({ ok: true, status: 200, contentType: 'application/pdf', via: 'load-resource' })
    if (out.ok) expect(out.bytes.equals(PDF)).toBe(true)

    const methods = client.calls.map((c) => c.method)
    expect(methods).toEqual([
      'Target.createTarget',
      'Target.attachToTarget',
      'Page.getFrameTree',
      'Network.loadNetworkResource',
      'IO.read',
      'IO.close',
      'Target.closeTarget',
    ])
    // The login state is the whole point: the request must carry the profile jar.
    const load = client.calls.find((c) => c.method === 'Network.loadNetworkResource')!
    expect(load.params.options).toEqual({ includeCredentials: true, disableCache: true })
    expect(load.params.frameId).toBe(FRAME)
    expect(load.sessionId).toBe(SESSION)
    expect(client.calls.find((c) => c.method === 'Target.createTarget')!.params).toMatchObject({ background: true })
    expect(closed).toBe(true)
  })

  it('reports http-status (with the code) instead of writing an error page', async () => {
    const client = makeClient(
      baseAnswers({
        'Network.loadNetworkResource': () => ({ resource: { success: true, httpStatusCode: 500 } }),
      }),
    )
    const out = await fetchUrlBytes({ wsUrl: 'ws://x', url: 'http://127.0.0.1:1/a.pdf', connect: connectWith(client) })
    expect(out).toMatchObject({ ok: false, code: 'http-status', retry: 'retry' })
    if (out.ok === false) expect(out.message).toContain('500')
    // A failed fetch must still release the tab.
    expect(client.calls.some((c) => c.method === 'Target.closeTarget')).toBe(true)
  })

  it('reports a login wall as fetch-failed with the net error, not as success', async () => {
    const client = makeClient(
      baseAnswers({
        'Network.loadNetworkResource': () => ({ resource: { success: false, netErrorName: 'net::ERR_ABORTED' } }),
      }),
    )
    const out = await fetchUrlBytes({ wsUrl: 'ws://x', url: 'http://127.0.0.1:1/a.pdf', connect: connectWith(client) })
    expect(out).toMatchObject({ ok: false, code: 'fetch-failed' })
    if (out.ok === false) expect(out.message).toContain('net::ERR_ABORTED')
  })

  it('falls back to navigate + getResourceContent when the command is absent', async () => {
    const client = makeClient(
      baseAnswers({
        'Page.enable': () => ({}),
        'Page.navigate': () => {
          client.fire('Page.loadEventFired')
          return {}
        },
        'Page.getResourceContent': () => ({ content: PDF.toString('base64'), base64Encoded: true }),
      }),
    )
    const out = await fetchUrlBytes({ wsUrl: 'ws://x', url: 'http://127.0.0.1:18997/inline', connect: connectWith(client) })
    expect(out).toMatchObject({ ok: true, via: 'navigate', contentType: 'application/pdf' })
    const methods = client.calls.map((c) => c.method)
    expect(methods).toContain('Page.navigate')
    expect(methods).toContain('Page.getResourceContent')
  })

  it('is honest when neither route exists: fetch-unsupported, terminal', async () => {
    const client = makeClient(baseAnswers({ 'Page.enable': () => ({}) }))
    const out = await fetchUrlBytes({ wsUrl: 'ws://x', url: 'http://127.0.0.1:18997/inline', connect: connectWith(client) })
    expect(out).toMatchObject({ ok: false, code: 'fetch-unsupported', retry: 'never' })
  })

  it('a dead websocket is a fetch-failed with the next step, never a hang', async () => {
    const out = await fetchUrlBytes({
      wsUrl: 'ws://127.0.0.1:1/devtools/browser/x',
      url: 'http://x.test/a',
      connect: async () => {
        throw new Error('CDP websocket connect failed: ws://127.0.0.1:1')
      },
    })
    expect(out).toMatchObject({ ok: false, code: 'fetch-failed' })
    if (out.ok === false) expect(out.message).toContain('bcdp_status')
  })

  it('a refused background tab is explained instead of surfacing as a raw CDP error', async () => {
    const client = makeClient({ 'Target.createTarget': () => ({}) })
    const out = await fetchUrlBytes({ wsUrl: 'ws://x', url: 'http://x.test/a', connect: connectWith(client) })
    expect(out).toMatchObject({ ok: false, code: 'fetch-failed' })
    if (out.ok === false) expect(out.message).toContain('bcdp_tab')
  })
})

describe('bcdp_download tool surface (host half)', () => {
  let dir = ''
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'bcdp-dl-tool-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const surface = async () => {
    const { apply } = await import('../src/index.ts')
    const h = makeHarness()
    apply(h.ctx, { toolInjection: 'lazy' } as never)
    return h
  }

  it('declares the fetch-lane parameters next to the event-lane ones', async () => {
    const h = await surface()
    const props = (h.handles.get('bcdp_download')?.parameters ?? {}) as { properties?: Record<string, { description?: string }> }
    const names = Object.keys(props.properties ?? {})
    expect(names).toEqual(expect.arrayContaining(['triggerSelector', 'triggerScript', 'linkSelector', 'url', 'savePath', 'timeout']))
    expect(String(props.properties?.linkSelector?.description)).toContain('Exclusive with url')
    expect(String(props.properties?.url?.description)).toContain('Exclusive with linkSelector')
    expect(String(props.properties?.linkSelector?.description)).toContain('savePath')
  })

  it('wires both lanes into the one tool definition (revert would drop it)', async () => {
    // defineTool keeps only the host-facing fields, so the wiring is pinned in
    // the source: the event script comes from the module and the fetch lane is
    // answered by hostExecute. The MODULE behaviour is covered by
    // tests/download-script.test.ts and tests/download-source.test.ts.
    const source = readFileSync(path.join(import.meta.dirname, '..', 'src', 'index.ts'), 'utf8')
    const start = source.indexOf("name: 'bcdp_download',")
    expect(start).toBeGreaterThan(0)
    const end = source.indexOf('\n  reg(', start)
    const block = source.slice(start, end === -1 ? undefined : end)
    expect(block).toContain('hostExecute: async (args, exec)')
    expect(block).toContain('buildEventDownloadScript({')
    expect(block).toContain('buildHrefProbeScript({')
    expect(block).toContain('fetchUrlBytes({')
    expect(block).toContain('saveBytes({')
    expect(block).not.toContain('.catch(()=>null)')
    // The fetch lane must run before the launch gate: hostExecute is a field of
    // defineEgoTool, which answers it ahead of shouldLaunchOnCall.
    expect(block.indexOf('hostExecute')).toBeLessThan(block.indexOf('buildScript'))
  })

  it('answers engine-unsupported (not a hang) when the active channel has no CDP endpoint', async () => {
    const h = await surface()
    const out = (await h.handles.get('bcdp_download')!.execute({ url: 'http://127.0.0.1:18997/inline', savePath: path.join(dir, 'a.pdf') }, {})) as Record<string, unknown>
    expect(out).toMatchObject({ ok: false, code: 'engine-unsupported', retry: 'never' })
    expect(String(out.error)).toContain('CDP endpoint')
  })

  it('refuses a fetch lane mixed with a click trigger before touching the browser', async () => {
    const h = await surface()
    const out = (await h.handles.get('bcdp_download')!.execute(
      { url: 'http://127.0.0.1:18997/inline', triggerSelector: '#go', savePath: path.join(dir, 'a.pdf') },
      {},
    )) as Record<string, unknown>
    expect(out).toMatchObject({ ok: false, code: 'bad-args', retry: 'never' })
  })
})
