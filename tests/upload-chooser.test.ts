// upload-chooser.test.ts -- the no-dialog upload lane: host-side preflight (zero side effects on
// refusal) and the exact page-side runner source executed against fake pages via node:vm.
import { describe, expect, it, vi, afterEach } from 'vitest'
import vm from 'node:vm'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.ts'
import type { EgoContext } from '../src/types.ts'
import { SENTINEL } from '../src/util.ts'
import {
  UPLOAD_CHOOSER_SOURCE,
  UPLOAD_DIRECT_SOURCE,
  UPLOAD_INVALID_ARGUMENT,
  UPLOAD_INVALID_PATH,
  normalizeUploadArgs,
  preflightUploadArgs,
} from '../src/upload-file-chooser.ts'

afterEach(() => { vi.useRealTimers() })

const isAbsWin = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}/.test(p)
const dir = mkdtempSync(join(tmpdir(), 'bcdp-upload-'))
const fileA = join(dir, 'a.txt')
const fileB = join(dir, 'b.txt')
const sub = join(dir, 'folder')
writeFileSync(fileA, 'aaa')
writeFileSync(fileB, 'bb')
mkdirSync(sub)
const winAbs = (p: string) => (process.platform === 'win32' ? p : 'C:\\work\\' + p)
const paths = { fileA: process.platform === 'win32' ? fileA : winAbs('a.txt'), fileB: process.platform === 'win32' ? fileB : winAbs('b.txt'), dir: process.platform === 'win32' ? sub : winAbs('folder') }

describe('normalizeUploadArgs (pure)', () => {
  const N = (args: Record<string, unknown>) => normalizeUploadArgs(args, isAbsWin)
  it('accepts the legacy selector + path call', () => {
    expect(N({ selector: '#f', path: 'C:\\work\\a.txt' })).toEqual({ ok: true, plan: { selector: '#f', paths: ['C:\\work\\a.txt'], directory: false } })
  })
  it('accepts triggerSelector + paths[] and directory:true', () => {
    expect(N({ triggerSelector: '#btn', paths: ['C:\\a', 'C:\\b'] })).toMatchObject({ ok: true, plan: { triggerSelector: '#btn', paths: ['C:\\a', 'C:\\b'], directory: false } })
    expect(N({ selector: '#dir', path: 'C:\\folder', directory: true })).toMatchObject({ ok: true, plan: { directory: true } })
  })
  it('rejects both selector and triggerSelector, or neither', () => {
    expect(N({ selector: '#f', triggerSelector: '#b', path: 'C:\\a' })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
    expect(N({ path: 'C:\\a' })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
  })
  it('rejects empty lists, both path shapes, and neither', () => {
    expect(N({ selector: '#f', paths: [] })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
    expect(N({ selector: '#f', path: 'C:\\a', paths: ['C:\\b'] })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
    expect(N({ selector: '#f' })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
    expect(N({ selector: '#f', paths: ['C:\\a', ''] })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
  })
  it('rejects relative paths and multi-path directory mode', () => {
    expect(N({ selector: '#f', path: 'relative/a.txt' })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
    expect(N({ selector: '#f', paths: ['C:\\a', 'b.txt'] })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
    expect(N({ selector: '#dir', paths: ['C:\\a', 'C:\\b'], directory: true })).toMatchObject({ ok: false, code: UPLOAD_INVALID_ARGUMENT })
  })
})

describe('preflightUploadArgs (Node stat, before any page action)', () => {
  const real = (args: Record<string, unknown>) => preflightUploadArgs(args)
  it('accepts existing files and an existing directory only with directory:true', async () => {
    expect(await real({ selector: '#f', path: fileA })).toMatchObject({ ok: true, plan: { paths: [fileA] } })
    expect(await real({ selector: '#f', paths: [fileA, fileB] })).toMatchObject({ ok: true, plan: { paths: [fileA, fileB] } })
    expect(await real({ selector: '#d', path: sub, directory: true })).toMatchObject({ ok: true, plan: { directory: true } })
  })
  it('refuses a directory sent to an ordinary input, before any click', async () => {
    expect(await real({ selector: '#f', path: sub })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
  })
  it('refuses directory:true with a file, nonexistent, and relative paths', async () => {
    expect(await real({ selector: '#d', path: fileA, directory: true })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
    expect(await real({ selector: '#f', path: join(dir, 'missing.txt') })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
    expect(await real({ selector: '#f', path: 'relative.txt' })).toMatchObject({ ok: false, code: UPLOAD_INVALID_PATH })
  })
})

function mountCapturing() {
  let lastScript = ''
  let spawns = 0
  const handles = new Map<string, { parameters?: Record<string, unknown>; execute: (a: Record<string, unknown>, e?: Record<string, unknown>) => Promise<Record<string, unknown>> }>()
  const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) })
  const ctx = {
    tools: { register: (tool: { name: string; parameters?: Record<string, unknown>; execute: (a: Record<string, unknown>, e?: Record<string, unknown>) => Promise<Record<string, unknown>> }) => { handles.set(tool.name, tool); return () => {} } },
    subprocess: { spawn: (req: { stdio?: { stdin?: { data?: string } } }) => { spawns += 1; lastScript = req?.stdio?.stdin?.data ?? ''; const text = SENTINEL + JSON.stringify({ ok: true, captured: true }); return { done: Promise.resolve({ exitCode: 0, signal: null }), collected: { stdout: reader(text), stderr: reader('') } } } },
    on: () => () => {},
    effect: (fn: () => unknown) => { try { fn() } catch { /* fake host */ } },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as EgoContext
  apply(ctx, { toolInjection: 'always', layaKey: 'k' } as never)
  const run = async (name: string, args: Record<string, unknown>) => { const before = spawns; const value = await handles.get(name)!.execute(args, {}); return { script: lastScript, value, spawned: spawns > before } }
  return { handles, run }
}

describe('bcdp_upload refusals happen before any spawn/page action', () => {
  it.each([
    ['relative path', { selector: '#f', path: 'relative.txt' }],
    ['empty list', { selector: '#f', paths: [] }],
    ['both selectors', { selector: '#f', triggerSelector: '#b', path: 'PLACEHOLDER' }],
    ['directory to ordinary input', { selector: '#f', path: 'DIR' }],
    ['nonexistent path', { selector: '#f', path: 'MISSING' }],
  ] as Array<[string, Record<string, unknown>]>)('%s -> ok:false with zero spawn', async (_label, raw) => {
    const args: Record<string, unknown> = { ...raw }
    if (args.path === 'PLACEHOLDER') args.path = process.platform === 'win32' ? fileA : winAbs('a.txt')
    if (args.path === 'DIR') args.path = process.platform === 'win32' ? sub : winAbs('folder')
    if (args.path === 'MISSING') args.path = process.platform === 'win32' ? join(dir, 'nope.txt') : winAbs('nope.txt')
    const { run } = mountCapturing()
    const { value, spawned, script } = await run('bcdp_upload', args)
    expect(value.ok).toBe(false)
    expect(value.code).toBe('INVALID_ARGS')
    expect(String(value.reason)).toMatch(/invalid_argument|invalid_path/)
    expect(value.retry).toBe('never')
    expect(value.actionSent).toBe(false)
    expect(spawned).toBe(false)
    expect(script).toBe('')
  })
  it('exposes the new parameters and builds the direct multi-file script', async () => {
    const { handles, run } = mountCapturing()
    const params = (handles.get('bcdp_upload')!.parameters ?? {}) as { properties?: Record<string, Record<string, unknown>> }
    for (const key of ['selector', 'path', 'paths', 'directory', 'triggerSelector', 'space']) expect(params.properties?.[key], key).toBeDefined()
    const args = process.platform === 'win32' ? { selector: '#f', paths: [fileA, fileB] } : { selector: '#f', paths: ['C:\\a', 'C:\\b'] }
    const { script, spawned } = await run('bcdp_upload', args)
    expect(spawned).toBe(true)
    expect(script).toContain('page.locator(selector).setInputFiles(arg)')
    expect(script).toContain('webkitdirectory')
    expect(script).not.toContain('wpm_')
  })
  it('builds the triggerSelector FileChooser script', async () => {
    const args = process.platform === 'win32' ? { triggerSelector: '#btn', path: fileA } : { triggerSelector: '#btn', path: 'C:\\a' }
    const { run, handles } = mountCapturing()
    const { script, spawned, value } = await run('bcdp_upload', args)
    expect(spawned).toBe(true)
    expect(script).toContain('waitForFileChooser')
    expect(script).toContain('page.click(triggerSelector)')
    expect(script).toContain('chooser.setFiles(arg)')
    expect(script).toContain('filechooser')
    expect(script).not.toContain('wpm_')
    expect(handles.get('bcdp_upload')).toBeTruthy()
    void value
  })
})

const load = (source: string) => vm.runInNewContext('(' + source + ')', { setTimeout, clearTimeout }) as (page: unknown, opts: Record<string, unknown>) => Promise<Record<string, unknown>>

function fakeDirect(attrs: { exists?: boolean; multiple?: boolean; directory?: boolean } = {}) {
  const calls: Array<{ selector: string; arg: unknown }> = []
  const page = {
    async evaluate(expr: string) {
      if (expr.includes('multiple: !!el.multiple')) return { exists: attrs.exists ?? true, multiple: attrs.multiple ?? false, directory: attrs.directory ?? false }
      if (expr.includes('Array.prototype.slice.call(el.files')) return { files: [{ name: 'file-1', size: 3 }, { name: 'file-2', size: 2 }] }
      throw new Error('unexpected evaluate expression: ' + expr.slice(0, 80))
    },
    locator(selector: string) {
      return { async setInputFiles(arg: unknown) { calls.push({ selector, arg }) } }
    },
  }
  return { page, calls }
}

describe('direct upload runner (exact shipped source)', () => {
  it('sets a single file as a string and returns page-side proof', async () => {
    const { page, calls } = fakeDirect()
    const out = await load(UPLOAD_DIRECT_SOURCE)(page, { selector: '#f', files: ['C:\\a.txt'], directory: false })
    expect(calls).toEqual([{ selector: '#f', arg: 'C:\\a.txt' }])
    expect(out).toMatchObject({ ok: true, upload: '#f', directory: false })
    expect(Array.isArray(out.files)).toBe(true)
  })
  it('sets paths[] as an array for a multiple input', async () => {
    const { page, calls } = fakeDirect({ multiple: true })
    const out = await load(UPLOAD_DIRECT_SOURCE)(page, { selector: '#m', files: ['C:\\a', 'C:\\b'], directory: false })
    expect(calls[0].arg).toEqual(['C:\\a', 'C:\\b'])
    expect(out.ok).toBe(true)
  })
  it('refuses several files on an input without multiple, zero setInputFiles', async () => {
    const { page, calls } = fakeDirect({ multiple: false })
    const out = await load(UPLOAD_DIRECT_SOURCE)(page, { selector: '#f', files: ['C:\\a', 'C:\\b'], directory: false })
    expect(out).toMatchObject({ ok: false, stage: 'probe' })
    expect(String(out.error)).toContain('multiple')
    expect(calls.length).toBe(0)
  })
  it('sets a directory string only when the input is webkitdirectory', async () => {
    const good = fakeDirect({ directory: true, multiple: true })
    const ok = await load(UPLOAD_DIRECT_SOURCE)(good.page, { selector: '#d', files: ['C:\\folder'], directory: true })
    expect(ok.ok).toBe(true)
    expect(good.calls[0].arg).toBe('C:\\folder')
    const bad = fakeDirect({ directory: false })
    const refused = await load(UPLOAD_DIRECT_SOURCE)(bad.page, { selector: '#f', files: ['C:\\folder'], directory: true })
    expect(refused).toMatchObject({ ok: false, stage: 'probe' })
    expect(bad.calls.length).toBe(0)
  })
  it('refuses a missing element and a directory input used without directory:true', async () => {
    const missing = fakeDirect({ exists: false })
    expect(await load(UPLOAD_DIRECT_SOURCE)(missing.page, { selector: '#none', files: ['C:\\a'], directory: false })).toMatchObject({ ok: false, stage: 'probe' })
    const wrong = fakeDirect({ directory: true })
    const out = await load(UPLOAD_DIRECT_SOURCE)(wrong.page, { selector: '#d', files: ['C:\\a'], directory: false })
    expect(out).toMatchObject({ ok: false, stage: 'probe' })
    expect(wrong.calls.length).toBe(0)
  })
})

function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej }); return { promise, resolve, reject } }

describe('triggerSelector FileChooser runner (exact shipped source)', () => {
  it('arms interception before clicking, then setFiles with the awaited chooser', async () => {
    const order: string[] = []
    const d = deferred<{ setFiles: (arg: unknown) => Promise<unknown> }>()
    const setArgs: unknown[] = []
    const page = {
      waitForFileChooser(opts: unknown) { order.push('arm'); return d.promise },
      async click(sel: string) { order.push('click:' + sel); d.resolve({ async setFiles(arg: unknown) { setArgs.push(arg); return { dialog: null } } }) },
    }
    const out = await load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: ['C:\\a'], directory: false, timeoutMs: 5000 })
    expect(order).toEqual(['arm', 'click:#btn'])
    expect(setArgs).toEqual(['C:\\a'])
    expect(out).toMatchObject({ ok: true, trigger: '#btn', upload: null, files: 1 })
  })
  it('passes an array for multi-file and a string for directory chooser', async () => {
    for (const [files, directory, expected] of [[['C:\\a', 'C:\\b'], false, ['C:\\a', 'C:\\b']], [['C:\\dir'], true, 'C:\\dir']] as const) {
      const setArgs: unknown[] = []
      const page = {
        waitForFileChooser() { return Promise.resolve({ async setFiles(arg: unknown) { setArgs.push(arg) } }) },
        async click() {},
      }
      const out = await load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: [...files], directory, timeoutMs: 1000 })
      expect(out.ok).toBe(true)
      expect(setArgs[0]).toEqual(expected)
    }
  })
  it('click failure returns a refusal, swallows a late chooser rejection, and clears the timer', async () => {
    vi.useFakeTimers()
    const d = deferred<{ setFiles: (arg: unknown) => Promise<unknown> }>()
    const page = { waitForFileChooser() { return d.promise }, async click() { throw new Error('trigger missing') } }
    const out = await load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: ['C:\\a'], directory: false, timeoutMs: 1000 })
    expect(out).toMatchObject({ ok: false, stage: 'chooser' })
    expect(String(out.error)).toContain('trigger missing')
    expect(vi.getTimerCount()).toBe(0)
    d.reject(new Error('late rejection'))
    await Promise.resolve()
    await Promise.resolve()
  })
  it('times out without a chooser, clears the timer, and does not throw out', async () => {
    vi.useFakeTimers()
    const d = deferred<{ setFiles: (arg: unknown) => Promise<unknown> }>()
    let clicked = false
    const page = { waitForFileChooser() { return d.promise }, async click() { clicked = true } }
    const pending = load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: ['C:\\a'], directory: false, timeoutMs: 1000 })
    await vi.advanceTimersByTimeAsync(1000)
    const out = await pending
    expect(clicked).toBe(true)
    expect(out).toMatchObject({ ok: false, stage: 'chooser' })
    expect(vi.getTimerCount()).toBe(0)
    d.reject(new Error('too late'))
    await Promise.resolve()
    await Promise.resolve()
  })
  it('setFiles rejection and missing interception API are honest refusals', async () => {
    const pageReject = { waitForFileChooser() { return Promise.resolve({ async setFiles() { throw new Error('not a directory input') } }) }, async click() {} }
    const rejected = await load(UPLOAD_CHOOSER_SOURCE)(pageReject, { triggerSelector: '#btn', files: ['C:\\dir'], directory: true, timeoutMs: 1000 })
    expect(rejected).toMatchObject({ ok: false, stage: 'setFiles' })
    const noApi = { async click() { throw new Error('must not click') } }
    const none = await load(UPLOAD_CHOOSER_SOURCE)(noApi, { triggerSelector: '#btn', files: ['C:\\a'], directory: false, timeoutMs: 1000 })
    expect(none).toMatchObject({ ok: false, stage: 'arm' })
    expect(String(none.error)).toContain('FileChooser')
  })
  it('falls back to waitForEvent(filechooser) when waitForFileChooser is absent', async () => {
    const events: string[] = []
    const page = {
      waitForEvent(event: string) { events.push(event); return Promise.resolve({ async setFiles() {} }) },
      async click() {},
    }
    const out = await load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: ['C:\\a'], directory: false, timeoutMs: 1000 })
    expect(events).toEqual(['filechooser', 'filechooser'])
    expect(out.ok).toBe(true)
  })
  it('uses browser-side input interception when waitForEvent only supports download (vendored Ego)', async () => {
    const calls: string[] = []
    const setArgs: unknown[] = []
    const page = {
      waitForEvent(event: string) {
        calls.push('arm:' + event)
        return Promise.reject(new Error('page.waitForEvent currently supports only "download", got "filechooser"'))
      },
      async evaluate(expr: string) {
        if (expr.includes('window.__bcdpChooserCap = {}')) return { ok: true, token: 'bcdp-chooser-1' }
        if (expr.includes('c.triggered')) return { selector: '[data-bcdp-chooser-target=bcdp-chooser-1]', by: 'input.click' }
        if (expr.includes('Array.prototype.slice.call(el.files')) return { files: [{ name: 'a.txt', size: 3 }] }
        throw new Error('unexpected evaluate: ' + expr.slice(0, 60))
      },
      locator(selector: string) {
        return {
          async click() { calls.push('click:' + selector) },
          async setInputFiles(arg: unknown) { calls.push('setFiles:' + selector); setArgs.push(arg) },
        }
      },
    }
    const out = await load(UPLOAD_CHOOSER_SOURCE)(page, { triggerSelector: '#btn', files: ['C:\\a.txt'], directory: false, timeoutMs: 1000 })
    expect(calls).toEqual(['arm:filechooser', 'click:#btn', 'setFiles:[data-bcdp-chooser-target=bcdp-chooser-1]'])
    expect(setArgs).toEqual(['C:\\a.txt'])
    expect(out).toMatchObject({ ok: true, mode: 'dom-intercept', files: [{ name: 'a.txt', size: 3 }] })
  })
})
