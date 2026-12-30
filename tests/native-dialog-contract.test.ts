// native-dialog-contract.test.ts -- every refusal code has a minimal deterministic output, and
// ok:true is reserved for two independent proofs (never a dispatch receipt).
import { describe, expect, it } from 'vitest'
import {
  NATIVE_DIALOG_CODES,
  NATIVE_DIALOG_HINTS,
  actionPossiblySent,
  finalizeNativeDialog,
  isNativeDialogComplete,
  nativeDialogRefusal,
  retryForNativeDialogCode,
} from '../src/support/native-dialog-contract.ts'

describe('native dialog refusal vocabulary', () => {
  it('covers the plan-required stable codes', () => {
    for (const required of ['invalid_path', 'would_overwrite', 'dialog_not_owned', 'control_ambiguous', 'desktop_unavailable', 'desktop_policy', 'dialog_left_open', 'not_verified']) {
      expect(NATIVE_DIALOG_CODES).toContain(required)
    }
  })

  it('builds a stable minimal refusal for EVERY code', () => {
    for (const code of NATIVE_DIALOG_CODES) {
      const a = nativeDialogRefusal(code, 'minimal detail')
      const b = nativeDialogRefusal(code, 'minimal detail')
      expect(a).toEqual(b)
      expect(a).toEqual({
        ok: false,
        code,
        retry: retryForNativeDialogCode(code),
        actionSent: actionPossiblySent(code),
        text: code + ': minimal detail',
        hint: NATIVE_DIALOG_HINTS[code],
      })
      expect(a.hint.length).toBeGreaterThan(10)
      expect(['never', 'retry', 'reobserve']).toContain(a.retry)
    }
  })

  it('keeps pre-action refusals actionSent:false and effect-possible ones true by default', () => {
    for (const code of ['invalid_path', 'invalid_request', 'dialog_not_owned', 'control_ambiguous', 'control_not_found', 'control_disabled', 'desktop_unavailable', 'desktop_policy', 'unsupported_scenario'] as const) {
      expect(nativeDialogRefusal(code, 'x').actionSent, code).toBe(false)
    }
    for (const code of ['would_overwrite', 'dialog_left_open', 'not_verified', 'page_rejected', 'cancelled', 'timeout'] as const) {
      expect(nativeDialogRefusal(code, 'x').actionSent, code).toBe(true)
    }
  })

  it('retry hints are code-specific, never retry for unsafe codes', () => {
    expect(retryForNativeDialogCode('would_overwrite')).toBe('never')
    expect(retryForNativeDialogCode('dialog_not_owned')).toBe('never')
    expect(retryForNativeDialogCode('control_ambiguous')).toBe('never')
    expect(retryForNativeDialogCode('desktop_policy')).toBe('never')
    expect(retryForNativeDialogCode('not_verified')).toBe('reobserve')
    expect(retryForNativeDialogCode('dialog_left_open')).toBe('reobserve')
  })

  it('carries optional evidence/steps/hwnd through unchanged', () => {
    const r = nativeDialogRefusal('dialog_left_open', 'still there', { hwnd: '0x77', operationId: 'op-1', kind: 'save-picker', steps: [{ tool: 'wpm_click', ok: true }], actionSent: true })
    expect(r).toMatchObject({ ok: false, code: 'dialog_left_open', hwnd: '0x77', operationId: 'op-1', kind: 'save-picker', steps: [{ tool: 'wpm_click', ok: true }] })
  })
})

describe('finalizeNativeDialog: completion needs independent proofs', () => {
  const base = {
    operationId: 'op-9',
    kind: 'open-picker' as const,
    hwnd: '0x1234',
    pid: 42,
    steps: [{ tool: 'wpm_type', ok: true }, { tool: 'wpm_click', ok: true }],
    dialogClosed: true,
    page: { verified: true, detail: { files: [{ name: 'a.txt', size: 3 }] } },
  }

  it('returns ok:true with the evidence when dialog closed + page verified', () => {
    const r = finalizeNativeDialog(base)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r).toMatchObject({ ok: true, via: 'support', operationId: 'op-9', kind: 'open-picker', hwnd: '0x1234', pid: 42 })
    expect(r.evidence).toMatchObject({ dialogClosed: true, page: { verified: true } })
    expect(isNativeDialogComplete(r)).toBe(true)
  })

  it('a dispatched-and-clicked run whose dialog is still open is dialog_left_open, not ok', () => {
    const r = finalizeNativeDialog({ ...base, dialogClosed: false, page: { verified: false } })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.code).toBe('dialog_left_open')
    expect(r.hwnd).toBe('0x1234')
    expect(r.steps).toHaveLength(2)
    expect(isNativeDialogComplete(r)).toBe(false)
  })

  it('a closed dialog without page proof is not_verified, not ok', () => {
    const r = finalizeNativeDialog({ ...base, page: { verified: false, reason: 'no files' } })
    expect(r).toMatchObject({ ok: false, code: 'not_verified', retry: 'reobserve' })
    expect(isNativeDialogComplete(r)).toBe(false)
  })

  it('a save with page success but no verified disk file is not_verified, not ok', () => {
    const saveBase = { ...base, kind: 'save-picker' as const, page: { verified: true } }
    const missing = finalizeNativeDialog(saveBase)
    expect(missing).toMatchObject({ ok: false, code: 'not_verified' })
    const unverified = finalizeNativeDialog({ ...saveBase, disk: { name: 'out.bin', pathLength: 10, existedBefore: false, existsAfter: false, verified: false, reason: 'missing' } })
    expect(unverified).toMatchObject({ ok: false, code: 'not_verified' })
    const good = finalizeNativeDialog({ ...saveBase, disk: { name: 'out.bin', pathLength: 10, existedBefore: false, existsAfter: true, verified: true, size: 3 } })
    expect(good.ok).toBe(true)
    if (!good.ok) return
    expect(good.evidence.disk?.verified).toBe(true)
    expect(isNativeDialogComplete(good)).toBe(true)
  })
})
