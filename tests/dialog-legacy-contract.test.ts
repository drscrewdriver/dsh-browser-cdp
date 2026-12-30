// dialog-legacy-contract.test.ts -- the file-dialog bridge is an EXTENSION, not a rewrite of the old call shapes.
//
// Why these assertions exist: the plan adds multi-path upload, triggerSelector, directory, folder/save pickers
// and new dialog fields. The old calls (bcdp_upload(selector,path), bcdp_download(triggerSelector/url/savePath),
// bcdp_space op=dialog with scenario/value) must keep being accepted and their result fields must not be renamed.
// Reverting the new feature may leave the new tests untouched; deleting an old field or parameter fails HERE.
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.ts'
import type { EgoContext } from '../src/types.ts'
import { SENTINEL } from '../src/util.ts'
import { dialogRecipe, DIALOG_RECIPES } from '../src/support/dialog-recipes.ts'

type Handle = {
  name: string
  parameters?: Record<string, unknown>
  description?: string
  execute: (args: Record<string, unknown>, extra?: Record<string, unknown>) => Promise<Record<string, unknown>>
}

function mountCapturing() {
  let lastScript = ''
  const handles = new Map<string, Handle>()
  const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) })
  const ctx = {
    tools: {
      register: (tool: Handle) => {
        handles.set(tool.name, tool)
        return () => {}
      },
    },
    subprocess: {
      spawn: (req: { stdio?: { stdin?: { data?: string } } }) => {
        lastScript = req?.stdio?.stdin?.data ?? ''
        const text = SENTINEL + JSON.stringify({ ok: true, captured: true })
        return {
          done: Promise.resolve({ exitCode: 0, signal: null }),
          collected: { stdout: reader(text), stderr: reader('') },
        }
      },
    },
    on: () => () => {},
    effect: (fn: () => unknown) => { try { fn() } catch { /* fake host */ } },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as EgoContext
  apply(ctx, { toolInjection: 'always', layaKey: 'k' } as never)
  const run = async (name: string, args: Record<string, unknown>) => {
    const value = await handles.get(name)!.execute(args, {})
    return { script: lastScript, value }
  }
  return { handles, run }
}

const props = (h: Handle) => ((h.parameters ?? {}) as { properties?: Record<string, Record<string, unknown>> }).properties ?? {}

describe('legacy bcdp_upload(selector, path) contract', () => {
  it('keeps selector/path as strings and space, and still uploads via setInputFiles for the old call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-legacy-'))
    const file = join(dir, 'report.txt')
    writeFileSync(file, 'legacy payload')
    const { handles, run } = mountCapturing()
    const p = props(handles.get('bcdp_upload')!)
    // Since the dialog-bridge plan, selector/path are still string parameters but no longer the only
    // shape (triggerSelector / paths / directory are alternatives); the old call must keep working.
    expect(p.selector).toMatchObject({ type: 'string' })
    expect(p.path).toMatchObject({ type: 'string' })
    expect(p.space).toBeDefined()
    const { script } = await run('bcdp_upload', { selector: '#file', path: file })
    expect(script).toContain('setInputFiles(arg)')
    expect(script).toContain('"selector":"#file"')
    expect(script).toContain(JSON.stringify(file))
    // Old result field: upload carries the selector on the direct-input lane.
    expect(script).toContain('upload: selector')
  })
})

describe('legacy bcdp_download contract', () => {
  it('keeps both lanes\' parameter names and types', () => {
    const { handles } = mountCapturing()
    const p = props(handles.get('bcdp_download')!)
    for (const key of ['triggerSelector', 'triggerScript', 'linkSelector', 'url', 'savePath', 'space']) {
      expect(p[key], `bcdp_download.${key} must remain a parameter`).toBeDefined()
    }
    expect(p.timeout).toMatchObject({ type: 'number' })
    expect(p.savePath).toMatchObject({ type: 'string' })
  })

  it('still builds the event-lane script from triggerSelector + savePath', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-dl-legacy-'))
    const out = join(dir, 'out.bin')
    const { run } = mountCapturing()
    const { script } = await run('bcdp_download', { triggerSelector: '#dl', savePath: out, timeout: 1234 })
    expect(script).toContain('#dl')
    expect(script).toContain(JSON.stringify(out))
    expect(script).toContain('1234')
  })

  it('keeps the fetch-lane failure result fields (ok/error/code/retry) for an old url+savePath call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-dl-fetch-legacy-'))
    const out = join(dir, 'out.bin')
    const { run } = mountCapturing()
    const { value } = await run('bcdp_download', { url: 'http://127.0.0.1:1/never', savePath: out, timeout: 400 })
    expect(value.ok).toBe(false)
    expect(typeof value.error).toBe('string')
    expect(typeof value.code).toBe('string')
    expect(typeof value.retry).toBe('string')
  })
})

describe('legacy bcdp_space op=dialog contract', () => {
  it('keeps op/scenario/value/space in the schema and the old scenario names discoverable', () => {
    const { handles } = mountCapturing()
    const p = props(handles.get('bcdp_space')!)
    for (const key of ['op', 'scenario', 'value', 'space']) {
      expect(p[key], `bcdp_space.${key} must remain a parameter`).toBeDefined()
    }
    expect(String(p.op.description ?? '')).toContain('dialog')
    for (const id of ['file-picker', 'client-certificate', 'permission-bubble']) {
      expect(dialogRecipe(id), `legacy scenario ${id} must stay discoverable`).not.toBeNull()
      expect(DIALOG_RECIPES[id as keyof typeof DIALOG_RECIPES]).toBeTruthy()
    }
  })

  it('keeps the dialogue result envelope: ok/scenario/via/text/steps/refusal', async () => {
    const { run } = mountCapturing()
    const { value } = await run('bcdp_space', { op: 'dialog', scenario: 'definitely-not-a-recipe' })
    expect(value).toMatchObject({
      op: 'dialog',
      ok: false,
      scenario: 'definitely-not-a-recipe',
      via: 'support',
      refusal: 'dialog_unknown',
    })
    expect(typeof value.text).toBe('string')
    expect(Array.isArray(value.steps)).toBe(true)
  })
})
