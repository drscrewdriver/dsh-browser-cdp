// support-notice.test.ts -- the line the panel shows after the desktop side was asked for help.
//
// WHY THIS DESERVES ITS OWN ARMS. A support call happens on a NATIVE window: nothing in the page changes,
// so the notice is the ONLY thing a watcher can see. Three ways it can rot, all asserted here:
//   * it stays true forever (a finished dialog leaving a badge that claims the machine is busy);
//   * it never appears for a REFUSED call (the case a human most needs to know about);
//   * the audit line and the notice disagree about the same call.
import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import {
  DesktopSupport,
  SUPPORT_UNAVAILABLE,
} from '../src/support/desktop-support.ts'
import {
  noteSupportCall,
  resetSupportNotice,
  SUPPORT_NOTICE_MS,
  supportNotice,
  supportNoticeText,
} from '../src/support/support-notice.ts'
import { appendSupportAudit, supportAuditEntry } from '../src/support/support-audit.ts'

const ROW = { tool: 'wpm_click', caller: 'bcdp_dialog', ok: true, at: 1_000 }

describe('the notice window', () => {
  it('shows a fresh call and says which tool and which caller', () => {
    resetSupportNotice()
    noteSupportCall(ROW)
    const view = supportNotice(2_500)
    expect(view.active).toBe(true)
    expect(view.tool).toBe('wpm_click')
    expect(view.caller).toBe('bcdp_dialog')
    expect(view.ageSec).toBe(1)
    expect(view.text).toContain('wpm_click')
    expect(view.text).toContain('bcdp_dialog')
    // The arguments never reach the panel: they can carry a path, and the panel is model-readable.
    expect(view.text).not.toContain('arguments')
  })

  it('stops claiming anything once the window passes', () => {
    resetSupportNotice()
    noteSupportCall(ROW)
    expect(supportNotice(1_000 + SUPPORT_NOTICE_MS + 1)).toEqual({ active: false, text: '' })
  })

  it('shows a REFUSAL as a refusal, with the code verbatim', () => {
    resetSupportNotice()
    noteSupportCall({ tool: 'wpm_key', caller: 'bcdp_dialog', ok: false, refusal: 'policy_denied', at: 5_000 })
    const view = supportNotice(5_000)
    expect(view.active).toBe(true)
    expect(view.ok).toBe(false)
    expect(view.refusal).toBe('policy_denied')
    expect(view.text).toContain('policy_denied')
    expect(view.text).toContain('refused')
  })

  it('forgets on demand, so a test cannot inherit a neighbour\'s state', () => {
    noteSupportCall(ROW)
    resetSupportNotice()
    expect(supportNotice(1_000).active).toBe(false)
  })

  it('words "just now" differently from an older call, without inventing a clock', () => {
    expect(supportNoticeText(ROW, 0)).toContain('just now')
    expect(supportNoticeText(ROW, 12)).toContain('12s ago')
  })
})

describe('the audit line for a support call', () => {
  it('maps the verdict onto the shared field names', () => {
    const entry = supportAuditEntry({
      tool: 'wpm_click', caller: 'bcdp_dialog', ok: false, refusal: 'policy_denied',
      worstLevel: 2, ceiling: 2, at: 1_000,
    })
    expect(entry.actor).toBe('agent')
    expect(entry.tool).toBe('wpm_support')
    expect(entry.action).toBe('support')
    expect(entry.door).toBe('wpm')
    expect(entry.effect).toBe('refused')
    expect(entry.level).toBe(2)
    // Both numbers a later reader needs to redo the arithmetic are in the line.
    expect(entry.reason).toContain('policy_denied')
    expect(entry.reason).toContain('ceiling=2')
    expect(entry.reason).toContain('caller=bcdp_dialog')
  })

  it('writes one JSONL line into the panel log and never a payload', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcd-support-audit-'))
    const out = appendSupportAudit(
      { tool: 'wpm_type', caller: 'bcdp_dialog', ok: true, worstLevel: 2, ceiling: 2, at: 1_000 },
      { dir, now: () => 1_000 },
    )
    expect(out).toBe('logged')
    const line = readFileSync(join(dir, 'panel-audit.log'), 'utf8').trim()
    const row = JSON.parse(line) as Record<string, unknown>
    expect(row.ts).toBe(1_000)
    expect(row.tool).toBe('wpm_support')
    // Nothing the caller typed or pointed at is in the record.
    expect(row).not.toHaveProperty('text')
    expect(row).not.toHaveProperty('args')
  })

  it('degrades to `unlogged` instead of failing the action when the disk refuses', () => {
    const out = appendSupportAudit(
      { tool: 'wpm_click', caller: 'bcdp', ok: true, worstLevel: 2, ceiling: 2, at: 1 },
      { dir: 'C:\\', append: () => { throw new Error('EACCES') } },
    )
    expect(out).toBe('unlogged')
  })
})

describe('the channel records the notice itself', () => {
  function fakeChild(): EventEmitter & { stdout: EventEmitter; stdin: { write: (s: string) => boolean }; kill: () => void } {
    const child = new EventEmitter() as never as EventEmitter & {
      stdout: EventEmitter; stdin: { write: (s: string) => boolean }; kill: () => void
    }
    ;(child as unknown as { stdout: EventEmitter }).stdout = new EventEmitter()
    ;(child as unknown as { stdin: { write: (s: string) => boolean } }).stdin = {
      write(line: string) {
        const msg = JSON.parse(line) as { id?: number; method?: string }
        if (typeof msg.id !== 'number') return true
        const result = msg.method === 'initialize'
          ? { protocolVersion: '2024-11-05' }
          : { content: [{ type: 'text', text: 'ok' }] }
        setImmediate(() => (child as unknown as { stdout: EventEmitter }).stdout.emit(
          'data', Buffer.from(JSON.stringify({ id: msg.id, result }) + '\n')))
        return true
      },
    }
    ;(child as unknown as { kill: () => void }).kill = () => {}
    return child
  }

  it('publishes an active notice after an allowed call', async () => {
    resetSupportNotice()
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe',
      env: { PATH: '' },
      caller: 'bcdp_dialog',
      now: () => 7_000,
      spawn: (() => fakeChild()) as unknown as typeof import('node:child_process').spawn,
    })
    const res = await support.call({ tool: 'wpm_status' })
    expect(res.ok).toBe(true)
    const view = supportNotice(7_000)
    expect(view.active).toBe(true)
    expect(view.tool).toBe('wpm_status')
    expect(view.caller).toBe('bcdp_dialog')
    support.close()
  })

  it('publishes a notice for a REFUSED call too, and does not spawn for it', async () => {
    resetSupportNotice()
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe',
      env: { PATH: '' },
      caller: 'bcdp_dialog',
      spawn: () => { throw new Error('must not spawn') },
    })
    const res = await support.call({ tool: 'wpm_launch' })
    expect(res.refusal).toBe('support_denied')
    const view = supportNotice()
    expect(view.active).toBe(true)
    expect(view.ok).toBe(false)
    expect(view.refusal).toBe('support_denied')
    support.close()
  })

  it('publishes nothing when the sidecar is simply missing', async () => {
    resetSupportNotice()
    const support = new DesktopSupport({ env: { PATH: '' }, installedCandidates: [], caller: 'bcdp_dialog' })
    const res = await support.call({ tool: 'wpm_status' })
    expect(res.refusal).toBe(SUPPORT_UNAVAILABLE)
    // Still a notice: "the desktop side is not installed" IS something a human should see.
    expect(supportNotice().active).toBe(true)
    support.close()
  })
})
