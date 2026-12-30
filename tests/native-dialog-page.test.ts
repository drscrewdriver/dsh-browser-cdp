// native-dialog-page.test.ts -- the exact page scripts executed in a vm with a fake DOM/FSA.
import { describe, expect, it } from 'vitest'
import vm from 'node:vm'
import {
  buildNativeDialogArmScript,
  buildNativeDialogFinishScript,
  buildNativeDialogSettleScript,
  createNativeDialogPagePort,
} from '../src/support/native-dialog-page.ts'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function runPage(script: string, ctx: Record<string, unknown>) {
  ctx.window = ctx
  return vm.runInNewContext(script, ctx)
}

const microtasks = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }

describe('page arm/settle scripts (FSA save picker)', () => {
  it('arms WITHOUT awaiting showSaveFilePicker; promise stays pending then settles to a handle', async () => {
    const d = deferred<{ kind: string; name: string }>()
    const apiCalls: unknown[] = []
    const ctx: Record<string, unknown> = {
      showSaveFilePicker: (...args: unknown[]) => { apiCalls.push(args); return d.promise },
      showOpenFilePicker: () => Promise.resolve([]),
      showDirectoryPicker: () => Promise.resolve({ kind: 'directory', name: 'x' }),
      document: { querySelectorAll: () => [], querySelector: () => null },
    }
    const arm = buildNativeDialogArmScript({ id: 'op1', kind: 'save-picker', trigger: { via: 'script', script: 'showSaveFilePicker({ suggestedName: "out.bin" })' }, alreadyOpen: false })
    const armed = runPage(arm, ctx) as { ok: boolean; state: string }
    expect(armed).toMatchObject({ ok: true })
    expect(armed.state).toBe('pending')
    expect(apiCalls.length).toBe(1) // the trigger called the original API, wrapper installed
    // Still pending BEFORE the desktop confirmation resolves the promise.
    const settle = (): unknown => runPage(buildNativeDialogSettleScript({ id: 'op1', kind: 'save-picker' }), ctx)
    expect(settle()).toMatchObject({ state: 'pending' })
    d.resolve({ kind: 'file', name: 'out.bin' })
    await microtasks()
    expect(settle()).toMatchObject({ state: 'fulfilled', detail: { handle: { kind: 'file', name: 'out.bin' } } })
  })

  it('records an AbortError rejection as rejected (cancelled in the page)', async () => {
    const d = deferred<{ kind: string; name: string }>()
    const ctx: Record<string, unknown> = {
      showSaveFilePicker: () => d.promise,
      document: { querySelectorAll: () => [], querySelector: () => null },
    }
    runPage(buildNativeDialogArmScript({ id: 'op2', kind: 'save-picker', trigger: { via: 'script', script: 'showSaveFilePicker()' }, alreadyOpen: false }), ctx)
    d.reject({ name: 'AbortError', message: 'The user aborted a request.' })
    await microtasks()
    const out = runPage(buildNativeDialogSettleScript({ id: 'op2', kind: 'save-picker' }), ctx) as { state: string; error?: { name?: string } }
    expect(out.state).toBe('rejected')
    expect(out.error?.name).toBe('AbortError')
  })
})

describe('page arm/setttle scripts (directory and input pickers)', () => {
  it('showDirectoryPicker resolves to a directory handle kind/name', async () => {
    const d = deferred<{ kind: string; name: string }>()
    const ctx: Record<string, unknown> = {
      showDirectoryPicker: () => d.promise,
      document: { querySelectorAll: () => [], querySelector: () => null },
    }
    runPage(buildNativeDialogArmScript({ id: 'opd', kind: 'folder-picker', trigger: { via: 'script', script: 'showDirectoryPicker()' }, alreadyOpen: false }), ctx)
    expect(runPage(buildNativeDialogSettleScript({ id: 'opd', kind: 'folder-picker' }), ctx)).toMatchObject({ state: 'pending' })
    d.resolve({ kind: 'directory', name: 'folder' })
    await microtasks()
    expect(runPage(buildNativeDialogSettleScript({ id: 'opd', kind: 'folder-picker' }), ctx)).toMatchObject({ state: 'fulfilled', detail: { handle: { kind: 'directory', name: 'folder' } } })
  })

  it('triggerSelector click: settle reads input.files name+size from the page', () => {
    const inputEl: Record<string, unknown> = { files: [], matches: (sel: string) => sel === '#file', click() { inputEl.files = [{ name: 'a.txt', size: 3 }] } }
    const buttonEl = { click() { inputEl.files = [{ name: 'a.txt', size: 3 }] }, matches: () => false }
    const ctx: Record<string, unknown> = {
      document: {
        querySelector: (sel: string) => (sel === '#file' ? inputEl : sel === '#btn' ? buttonEl : null),
        querySelectorAll: (sel: string) => (sel === 'input[type=file]' ? [inputEl] : []),
      },
    }
    const arm = runPage(buildNativeDialogArmScript({ id: 'opo', kind: 'open-picker', trigger: { via: 'selector', selector: '#btn' }, alreadyOpen: false }), ctx) as { ok: boolean }
    expect(arm.ok).toBe(true)
    expect(runPage(buildNativeDialogSettleScript({ id: 'opo', kind: 'open-picker' }), ctx)).toMatchObject({ state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } })
    // missing selector is an honest arm refusal
    const bad = runPage(buildNativeDialogArmScript({ id: 'opx', kind: 'open-picker', trigger: { via: 'selector', selector: '#missing' }, alreadyOpen: false }), ctx) as { ok: boolean; error?: string }
    expect(bad.ok).toBe(false)
    expect(String(bad.error)).toContain('triggerSelector')
  })

  it('a non-empty error from a page arm is not treated as success; finish marks the entry and settles missing', async () => {
    const port = createNativeDialogPagePort(async () => ({ ok: true, state: 'pending' }))
    expect(await port.arm({ id: 'z', kind: 'open-picker', trigger: { via: 'none' }, alreadyOpen: true })).toEqual({ ok: true, state: 'pending' })
    const errorPort = createNativeDialogPagePort(async () => { throw new Error('page detached') })
    expect(await errorPort.arm({ id: 'z', kind: 'open-picker', trigger: { via: 'selector', selector: '#b' }, alreadyOpen: false })).toMatchObject({ ok: false })
    expect(await errorPort.settle({ id: 'z', kind: 'open-picker' })).toEqual({ state: 'missing' })
    await port.finish?.('z')
  })

  it('defers selector clicks to the trusted CDP click port and falls back only when that click fails', async () => {
    let clicks = 0
    const button = { matches: () => false, click: () => { clicks += 1 } }
    const ctx: Record<string, unknown> = {
      document: { querySelector: (sel: string) => (sel === '#btn' ? button : sel === '#hidden' ? button : null), querySelectorAll: () => [] },
      showOpenFilePicker: () => Promise.resolve([]),
    }
    const trusted: string[] = []
    const port = createNativeDialogPagePort(
      async (script) => runPage(script, ctx),
      async (selector) => { trusted.push(selector); return selector === '#btn' ? { ok: true } : { ok: false, error: 'not visible' } },
    )
    const arm1 = await port.arm({ id: 'op-trusted', kind: 'open-picker', trigger: { via: 'selector', selector: '#btn' }, alreadyOpen: false })
    expect(arm1.ok).toBe(true)
    expect(trusted).toEqual(['#btn'])
    expect(clicks).toBe(0)
    const arm2 = await port.arm({ id: 'op-fallback', kind: 'open-picker', trigger: { via: 'selector', selector: '#hidden' }, alreadyOpen: false })
    expect(arm2.ok).toBe(true)
    expect(trusted).toEqual(['#btn', '#hidden'])
    expect(clicks).toBe(1)
    const state = runPage(buildNativeDialogSettleScript({ id: 'op-trusted', kind: 'open-picker' }), ctx) as { state: string }
    expect(state.state).toBe('pending')
  })

  it('finish marks the id finished and clears activeId; a missing entry settles as missing', () => {
    const calls: string[] = []
    const ctx: Record<string, unknown> = {
      showSaveFilePicker: () => new Promise(() => {}),
      document: { querySelectorAll: () => [], querySelector: () => null },
    }
    runPage(buildNativeDialogArmScript({ id: 'opf', kind: 'save-picker', trigger: { via: 'script', script: 'showSaveFilePicker()' }, alreadyOpen: false }), ctx)
    runPage(buildNativeDialogFinishScript('opf'), ctx)
    const root = ctx.__bcdpNativeDialog as { entries: Record<string, { finished?: boolean }>; activeId: string }
    expect(root.entries.opf.finished).toBe(true)
    expect(root.activeId).toBe('')
    expect(runPage(buildNativeDialogSettleScript({ id: 'nope', kind: 'open-picker' }), ctx)).toMatchObject({ state: 'missing' })
    void calls
  })
})
