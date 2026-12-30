// dialog-runner.test.ts -- the legacy facade: only the permission bubble still uses element-text;
// certificate is refused instead of key injection; file pickers moved to runNativeDialog.
import { describe, expect, it } from 'vitest'
import { DIALOG_UNKNOWN, runDialogScenario, type DialogSupport, type DialogPage } from '../src/support/dialog-runner.ts'
import { bindStep, DIALOG_RECIPES, dialogRecipe } from '../src/support/dialog-recipes.ts'
import { DEFAULT_CEILING, policyVerdict, SUPPORT_TOOLS } from '../src/support/desktop-support.ts'

const noSleep = async () => {}

describe('the recipes are metadata; no default L1 path remains', () => {
  it('covers exactly the three legacy dialog names and keeps them discoverable', () => {
    expect(Object.keys(DIALOG_RECIPES).sort()).toEqual(['client-certificate', 'file-picker', 'permission-bubble'])
    for (const id of ['file-picker', 'client-certificate', 'permission-bubble']) expect(dialogRecipe(id)).not.toBeNull()
    expect(dialogRecipe('uac')).toBeNull()
    expect(dialogRecipe('constructor')).toBeNull()
  })

  it('every step of every recipe passes policy at the default ceiling 2', () => {
    for (const [id, recipe] of Object.entries(DIALOG_RECIPES)) {
      for (const step of recipe.steps) {
        expect(policyVerdict(step.tool, DEFAULT_CEILING).ok, id + ':' + step.tool).toBe(true)
      }
    }
  })

  it('file-picker and client-certificate carry NO executable steps (no wpm_key/clipboard)', () => {
    expect(DIALOG_RECIPES['file-picker'].steps).toEqual([])
    expect(DIALOG_RECIPES['client-certificate'].steps).toEqual([])
    for (const recipe of Object.values(DIALOG_RECIPES)) {
      for (const step of recipe.steps) {
        expect(['wpm_key', 'wpm_clipboard', 'wpm_launch', 'wpm_drag', 'wpm_mouse', 'wpm_sequence'], recipe.id).not.toContain(step.tool)
      }
    }
    expect(DIALOG_RECIPES['permission-bubble'].steps.map((s) => s.tool)).toEqual(['wpm_click'])
    expect(SUPPORT_TOOLS.wpm_click.worstLevel).toBe(2)
  })

  it('binding still substitutes $names and refuses a missing value', () => {
    const out = bindStep({ tool: 'wpm_click', args: { hwnd: '$hwnd', x: 10, label: 'Allow' } }, { hwnd: '0x99' })
    expect(out).toEqual({ ok: true, args: { hwnd: '0x99', x: 10, label: 'Allow' } })
    expect(bindStep({ tool: 'wpm_clipboard', args: { op: 'write', text: '$value' } }, {})).toEqual({ ok: false, missing: 'value' })
  })
})

function fakePage(answers: { trigger?: unknown; verify?: unknown; throwOnTrigger?: boolean }): DialogPage & { scripts: string[] } {
  const scripts: string[] = []
  return {
    scripts,
    async evaluate(script: string) {
      scripts.push(script)
      if (answers.throwOnTrigger) throw new Error('CDP detached')
      return scripts.length === 1 ? answers.trigger : answers.verify
    },
  }
}

function fakeSupport(script: { windows?: unknown[]; elements?: unknown[]; calls?: Record<string, { ok: boolean; refusal?: string; text?: string }> }) {
  const calls: Array<{ tool: string; args?: Record<string, unknown> }> = []
  const support: DialogSupport & { calls: typeof calls } = {
    calls,
    async call(call) {
      calls.push(call)
      if (call.tool === 'wpm_windows') return { ok: true, tool: call.tool, data: { windows: script.windows ?? [] } }
      if (call.tool === 'wpm_snapshot') return { ok: true, tool: call.tool, data: { elements: script.elements ?? [] } }
      const preset = script.calls?.[call.tool]
      return preset ? { ...preset, tool: call.tool } : { ok: true, tool: call.tool, text: 'ok' }
    },
  }
  return support
}

describe('the compatibility facade', () => {
  it('permission-bubble still finds an element label inside another window and clicks BY LABEL', async () => {
    const page = fakePage({ trigger: { ok: true }, verify: { ok: true } })
    const support = fakeSupport({ windows: [{ hwnd: '0x55' }], elements: [{ label: 'Allow', name: 'Allow' }] })
    const out = await runDialogScenario('permission-bubble', page, support, { sleep: noSleep })
    expect(out.ok).toBe(true)
    expect(out.detectedBy).toBe('element-text')
    expect(support.calls.map((c) => c.tool)).toEqual(['wpm_windows', 'wpm_snapshot', 'wpm_click'])
    expect(support.calls[2].args).toMatchObject({ hwnd: '0x55', label: 'Allow' })
  })

  it('permission-bubble page that cannot raise the dialog or cannot confirm is never ok', async () => {
    const p1 = fakePage({ trigger: { ok: false, why: 'no API' } })
    const a = await runDialogScenario('permission-bubble', p1, fakeSupport({ windows: [] }), { sleep: noSleep })
    expect(a).toMatchObject({ ok: false, refusal: 'dialog_trigger_failed' })
    const p2 = fakePage({ trigger: { ok: true }, verify: { ok: false, why: 'still prompt' } })
    const b = await runDialogScenario('permission-bubble', p2, fakeSupport({ windows: [{ hwnd: '1' }], elements: [{ label: 'Allow' }] }), { sleep: noSleep })
    expect(b).toMatchObject({ ok: false, refusal: 'dialog_unverified' })
  })

  it('client-certificate is explicitly refused instead of injecting keys', async () => {
    let supportCalls = 0
    const support: DialogSupport = { async call() { supportCalls += 1; return { ok: true, tool: 'x' } } }
    const out = await runDialogScenario('client-certificate', fakePage({}), support)
    expect(out).toMatchObject({ ok: false, scenario: 'client-certificate', refusal: 'unsupported_scenario' })
    expect(supportCalls).toBe(0)
  })

  it('file-picker/open-picker/folder-picker/save-picker are handled by the host orchestrator, not this facade', async () => {
    for (const id of ['file-picker', 'open-picker', 'folder-picker', 'save-picker']) {
      const out = await runDialogScenario(id, fakePage({}), fakeSupport({}))
      expect(out.ok, id).toBe(false)
      expect(out.refusal, id).toBe('invalid_request')
    }
  })

  it('unknown names answer dialog_unknown with the discoverable names', async () => {
    const out = await runDialogScenario('uac-elevation', fakePage({}), fakeSupport({}))
    expect(out).toMatchObject({ ok: false, refusal: DIALOG_UNKNOWN })
    expect(out.text).toContain('permission-bubble')
    expect(out.text).toContain('save-picker')
  })
})
