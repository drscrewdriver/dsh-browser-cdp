// native-dialog-plan.test.ts -- metadata-first UIA planning, locale-independent, refuses ambiguity.
import { describe, expect, it } from 'vitest'
import { planNativeDialog, planOverwriteConfirm, looksLikeOverwriteConfirm, readSnapshot } from '../src/support/native-dialog-plan.ts'

const rect = { left: 10, top: 10, right: 110, bottom: 40 }
type El = Record<string, unknown>
const el = (label: number, controlType: string, name: string, automationId: string, extra: El = {}): El => ({
  label, controlType, name, automationId, enabled: true, offscreen: false, rect, patterns: ['ValuePattern'], ...extra,
})

const localizedDialogs = {
  en: [
    el(1, 'Text', 'File name:', ''),
    el(2, 'Edit', 'File name:', '1148'),
    el(3, 'Button', 'Open', '1'),
    el(4, 'Button', 'Cancel', '2'),
    el(5, 'Button', 'Help', '9'),
  ],
  zh: [
    el(1, 'Text', '文件名(N):', ''),
    el(2, 'Edit', '文件名(N):', '1148'),
    el(3, 'Button', '打开(O)', '1'),
    el(4, 'Button', '取消', '2'),
    el(5, 'Button', '帮助(H)', '9'),
  ],
  ja: [
    el(1, 'Text', 'ファイル名(N):', ''),
    el(2, 'Edit', 'ファイル名(N):', '1148'),
    el(3, 'Button', '開く(O)', '1'),
    el(4, 'Button', 'キャンセル', '2'),
    el(5, 'Button', 'ヘルプ(H)', '9'),
  ],
} as const

describe('planNativeDialog: metadata beats localized text', () => {
  it('picks the same controls for en / zh / ja fixtures (open-picker)', () => {
    const plans = Object.fromEntries(Object.entries(localizedDialogs).map(([lang, elements]) => [lang, planNativeDialog({ snapId: 'snap-1', elements }, 'open-picker')])) as Record<string, ReturnType<typeof planNativeDialog>>
    for (const lang of ['en', 'zh', 'ja']) {
      const p = plans[lang]
      expect(p.ok, lang).toBe(true)
      if (!p.ok) continue
      expect(p.plan.kind).toBe('open-picker')
      expect(p.plan.snapId).toBe('snap-1')
      expect(p.plan.field).toMatchObject({ role: 'filename', label: 2, controlType: 'edit', automationId: '1148', snapId: 'snap-1' })
      expect(p.plan.primary).toMatchObject({ role: 'primary', label: 3, automationId: '1' })
      expect(p.plan.cancel).toMatchObject({ role: 'cancel', label: 4, automationId: '2' })
    }
  })

  it('ignores misleading localized names when AutomationId decides', () => {
    const elements = [
      el(1, 'Button', 'Open', '9'), // wrong id + matching name
      el(2, 'Edit', 'Address', 'FileNameControlHost'),
      el(3, 'Button', 'Save', '1'), // id 1 is IDOK; name localized for something else
      el(4, 'Button', 'Cancel', '2'),
    ]
    const p = planNativeDialog({ snapId: 's', elements }, 'open-picker')
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.plan.field.label).toBe(2)
    expect(p.plan.primary.label).toBe(3)
  })

  it('save-picker uses the same field + structural primary id 1', () => {
    const elements = [el(7, 'Edit', '文件名:', '1148'), el(8, 'Button', '保存(S)', '1'), el(9, 'Button', '取消', '2')]
    const p = planNativeDialog({ elements, snapId: 's2' }, 'save-picker')
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.plan.kind).toBe('save-picker')
    expect(p.plan.primary.label).toBe(8)
  })
})

describe('planNativeDialog: localized text is only a fallback', () => {
  it('falls back to names when no structural id exists, still same roles for en / zh / ja', () => {
    const names = {
      en: ['File name:', 'Open', 'Cancel'],
      zh: ['文件名(N):', '打开(O)', '取消'],
      ja: ['ファイル名(N):', '開く(O)', 'キャンセル'],
    } as const
    for (const lang of ['en', 'zh', 'ja'] as const) {
      const [f, o, c] = names[lang]
      const elements = [el(11, 'Edit', f, ''), el(12, 'Button', o, ''), el(13, 'Button', c, '')]
      const p = planNativeDialog({ elements, snapId: 't' }, 'open-picker')
      expect(p.ok, lang).toBe(true)
      if (!p.ok) continue
      expect(p.plan.field.label, lang).toBe(11)
      expect(p.plan.primary.label, lang).toBe(12)
      expect(p.plan.cancel?.label, lang).toBe(13)
    }
  })
})

describe('planNativeDialog: refusals instead of guessing', () => {
  it('accepts Win11 modern dialog Pane controls by AutomationId metadata / localized command text', () => {
    const pane = (label: number, controlType: string, name: string, automationId: string) => ({ label, controlType, name, automationId, rect, patterns: [] })
    const p = planNativeDialog({ snapId: 'win11', elements: [
      pane(77, 'Pane', '文件夹:', '1090'),
      pane(78, 'Pane', '', '1152'),
      pane(79, 'Pane', '选择文件夹', '1'),
      pane(80, 'Pane', '取消', '2'),
    ] }, 'folder-picker')
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.plan.field).toMatchObject({ label: 78, controlType: 'pane', automationId: '1152' })
    expect(p.plan.primary).toMatchObject({ label: 79, automationId: '1' })
    expect(p.plan.cancel).toMatchObject({ label: 80, automationId: '2' })
  })
  it('collapses repeated Win11 proxy Panes of one control to the innermost rect, still refusing different controls', () => {
    const pane = (label: number, name: string, automationId: string, r: { left: number; top: number; right: number; bottom: number }) => ({ label, controlType: 'Pane', name, automationId, rect: r, patterns: [] })
    const outer = { left: 218, top: 468, right: 753, bottom: 494 }
    const inner = { left: 222, top: 473, right: 733, bottom: 490 }
    const p = planNativeDialog({ snapId: 'dup', elements: [
      pane(79, '', '1148', outer), pane(80, '', '1148', outer), pane(81, '', '1148', inner),
      pane(83, '打开(O)', '1', { left: 765, top: 499, right: 853, bottom: 525 }),
      pane(84, '取消', '2', { left: 865, top: 499, right: 953, bottom: 525 }),
    ] }, 'open-picker')
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.plan.field).toMatchObject({ label: 81, automationId: '1148', patterns: [] })
    expect(p.plan.primary).toMatchObject({ label: 83, automationId: '1', patterns: [] })
  })
  it('two Edit controls with the same name are ambiguous (no first-match)', () => {
    const elements = [el(1, 'Edit', 'File name:', ''), el(2, 'Edit', 'File name:', ''), el(3, 'Button', 'Open', '1'), el(4, 'Button', 'Cancel', '2')]
    const p = planNativeDialog({ snapId: 'a', elements }, 'open-picker')
    expect(p.ok).toBe(false)
    if (p.ok) return
    expect(p).toMatchObject({ code: 'control_ambiguous', retry: 'never', actionSent: false })
    expect(p.text).toContain('labels 1, 2')
  })

  it('two controls with the same structural AutomationId are ambiguous too', () => {
    const elements = [el(1, 'Edit', 'File name:', '1148'), el(2, 'Edit', 'Folder:', '1148'), el(3, 'Button', 'Open', '1')]
    const p = planNativeDialog({ snapId: 'a2', elements }, 'open-picker')
    expect(p.ok).toBe(false)
    if (!p.ok) expect(p.code).toBe('control_ambiguous')
  })

  it('a disabled primary button is refused, not skipped in favour of another button', () => {
    const elements = [el(1, 'Edit', 'File name:', '1148'), el(2, 'Button', 'Open', '1', { enabled: false }), el(3, 'Button', 'Cancel', '2'), el(4, 'Button', 'Open', '9')]
    const p = planNativeDialog({ snapId: 'd', elements }, 'open-picker')
    expect(p.ok).toBe(false)
    if (p.ok) return
    expect(p.code).toBe('control_disabled')
    expect(p.text).toContain('label 2')
  })

  it('an offscreen-only primary control is unusable', () => {
    const elements = [el(1, 'Edit', 'File name:', '1148'), el(2, 'Button', 'Open', '1', { offscreen: true }), el(3, 'Button', 'Cancel', '2')]
    const p = planNativeDialog({ snapId: 'o', elements }, 'open-picker')
    expect(p.ok).toBe(false)
    if (!p.ok) expect(p.code).toBe('control_disabled')
  })

  it('coordinates-only elements (no UIA controlType) are refused as control_not_found', () => {
    const elements = [{ label: 1, x: 10, y: 10, width: 100, height: 30 }, { label: 2, x: 200, y: 20 }]
    const p = planNativeDialog({ snapId: 'c', elements }, 'open-picker')
    expect(p.ok).toBe(false)
    if (p.ok) return
    expect(p).toMatchObject({ code: 'control_not_found', actionSent: false })
  })

  it('missing filename field or missing primary button is control_not_found', () => {
    const noField = [el(1, 'Button', 'Open', '1'), el(2, 'Button', 'Cancel', '2')]
    const a = planNativeDialog({ snapId: 'n', elements: noField }, 'open-picker')
    expect(a.ok).toBe(false)
    if (!a.ok) expect(a.code).toBe('control_not_found')
    const noPrimary = [el(1, 'Edit', 'File name:', '1148'), el(2, 'Button', 'Cancel', '2')]
    const b = planNativeDialog({ snapId: 'n2', elements: noPrimary }, 'open-picker')
    expect(b.ok).toBe(false)
    if (!b.ok) expect(b.code).toBe('control_not_found')
  })

  it('an empty or malformed snapshot is a refusal, not a crash', () => {
    for (const bad of [{}, { elements: 'nope' }, null, undefined, { result: { elements: [] } }]) {
      const p = planNativeDialog(bad, 'save-picker')
      expect(p.ok).toBe(false)
      if (!p.ok) expect(p.code).toBe('control_not_found')
    }
  })
})

describe('planOverwriteConfirm: same metadata-first rule', () => {
  const fixtures = {
    en: ['Yes', 'No'],
    zh: ['是(Y)', '否(N)'],
    ja: ['はい(Y)', 'いいえ(N)'],
  } as const
  it('picks confirm/cancel for en / zh / ja by AutomationId 6/7', () => {
    for (const lang of ['en', 'zh', 'ja'] as const) {
      const [yes, no] = fixtures[lang]
      const elements = [el(21, 'Text', 'Confirm Save As', ''), el(22, 'Button', yes, '6'), el(23, 'Button', no, '7')]
      const p = planOverwriteConfirm({ snapId: 'ov-' + lang, elements })
      expect(p.ok, lang).toBe(true)
      if (!p.ok) continue
      expect(p.plan.confirm).toMatchObject({ role: 'confirm', label: 22, automationId: '6', snapId: 'ov-' + lang })
      expect(p.plan.cancel).toMatchObject({ role: 'confirm-cancel', label: 23, automationId: '7' })
      expect(looksLikeOverwriteConfirm({ snapId: 'ov-' + lang, elements })).toBe(true)
    }
  })

  it('falls back to localized Yes/No names when ids are absent', () => {
    for (const lang of ['en', 'zh', 'ja'] as const) {
      const [yes, no] = fixtures[lang]
      const p = planOverwriteConfirm({ snapId: 't', elements: [el(31, 'Button', yes, ''), el(32, 'Button', no, '')] })
      expect(p.ok, lang).toBe(true)
      if (!p.ok) continue
      expect(p.plan.confirm.label, lang).toBe(31)
      expect(p.plan.cancel?.label, lang).toBe(32)
    }
  })

  it('refuses ambiguous, missing and disabled overwrite controls', () => {
    const amb = planOverwriteConfirm({ snapId: 'a', elements: [el(1, 'Button', 'Yes', '6'), el(2, 'Button', 'Oui', '6'), el(3, 'Button', 'No', '7')] })
    expect(amb.ok).toBe(false)
    if (!amb.ok) expect(amb.code).toBe('control_ambiguous')
    const missing = planOverwriteConfirm({ snapId: 'm', elements: [el(1, 'Button', 'No', '7')] })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.code).toBe('control_not_found')
    const disabled = planOverwriteConfirm({ snapId: 'd', elements: [el(1, 'Button', 'Yes', '6', { enabled: false }), el(2, 'Button', 'No', '7')] })
    expect(disabled.ok).toBe(false)
    if (!disabled.ok) expect(disabled.code).toBe('control_disabled')
    expect(looksLikeOverwriteConfirm({ snapId: 'x', elements: [el(1, 'Button', 'OK', '1')] })).toBe(false)
  })
})

describe('readSnapshot tolerance', () => {
  it('reads {snapId,elements} and the wrapped {result:{...}} shape', () => {
    expect(readSnapshot({ snapId: 's', elements: [{ label: 1 }] })).toEqual({ snapId: 's', elements: [{ label: 1 }] })
    expect(readSnapshot({ result: { snapId: 'r', elements: [{ label: 2 }] } })).toEqual({ snapId: 'r', elements: [{ label: 2 }] })
    expect(readSnapshot(null)).toEqual({ snapId: '', elements: [] })
  })
})
