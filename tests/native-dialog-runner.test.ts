// native-dialog-runner.test.ts -- five stages against fake ports: no real desktop is touched.
import { describe, expect, it } from 'vitest'
import { runNativeDialog, type NativeDialogClock, type NativeDialogFsInfo, type NativeDialogFsPort, type NativeDialogPorts, type NativeDialogSupportPort, type NativeDialogSupportReply } from '../src/support/dialog-runner.ts'
import type { NativeDialogKind, NativeDialogRequest, NativeDialogResult, NativeDialogTrigger } from '../src/support/native-dialog-contract.ts'
import type { NativeDialogArmInput, NativeDialogPagePort, NativeDialogPagePort as PagePort, NativeDialogSettlement } from '../src/support/native-dialog-page.ts'

const WIN = process.platform === 'win32'
const root = WIN ? 'C:\\work' : '/work'
const joinp = (a: string, ...rest: string[]): string => rest.reduce((acc, b) => acc + (acc.endsWith(WIN ? '\\' : '/') ? '' : WIN ? '\\' : '/') + b, a)
const fileA = joinp(root, 'a.txt')
const fileB = joinp(root, 'b.txt')
const folder = joinp(root, 'folder')
const saveTarget = joinp(root, 'out.bin')
const missingTarget = joinp(root, 'missing', 'out.bin')
const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() as string

interface FakeWindow {
  hwnd: string
  pid: number
  title?: string
  className?: string
  elements: unknown[]
  confirm?: boolean
}

const el = (label: number, controlType: string, name: string, automationId: string, extra: Record<string, unknown> = {}) => ({
  label, controlType, name, automationId, enabled: true, offscreen: false,
  rect: { left: 10, top: 10, right: 110, bottom: 40 }, patterns: ['ValuePattern'], ...extra,
})

function dialogElements(kind: NativeDialogKind): unknown[] {
  const primary = kind === 'save-picker' ? 'Save' : kind === 'folder-picker' ? 'Select Folder' : 'Open'
  return [el(1, 'Text', 'File name:', ''), el(2, 'Edit', 'File name:', '1148'), el(3, 'Button', primary, '1'), el(4, 'Button', 'Cancel', '2')]
}
function confirmElements(): unknown[] {
  return [el(10, 'Text', 'Confirm Save As', ''), el(11, 'Button', 'Yes', '6'), el(12, 'Button', 'No', '7')]
}

class FakeEnv {
  t = 0
  ownerPid: number | null = 42
  files = new Map<string, { isDir: boolean; size?: number; mtimeMs?: number }>()
  windows: FakeWindow[] = []
  pending: Array<{ at: number; win: FakeWindow }> = []
  calls: Array<{ tool: string; args: Record<string, unknown> }> = []
  snapCounter = 0
  fieldValue = ''
  readbackOverride: string | null | undefined = undefined
  typeRefused = false
  getRefused = false
  clickRefused = false
  snapshots: string[] = []
  failures: Record<string, { refusal?: string; text?: string }> = {}
  precheckResult: { ok: boolean; refusal?: string; text?: string } | null = null
  precheckCalls: unknown[] = []
  armCalls: NativeDialogArmInput[] = []
  ownedPidCalls: number[] = []
  armResult: { ok: boolean; error?: string } | null = null
  pageState: NativeDialogSettlement = { state: 'pending' }
  settleCalls: Array<{ id: string; kind: NativeDialogKind }> = []
  finishCalls: string[] = []
  onPrimary: ((env: FakeEnv, hwnd: string) => void) | null = null
  onCancel: ((env: FakeEnv, hwnd: string) => void) | null = null
  onConfirmYes: ((env: FakeEnv, hwnd: string, mainHwnd: string) => void) | null = null
  onConfirmNo: ((env: FakeEnv, hwnd: string) => void) | null = null
  confirmHwndOf = new Map<string, string>()
  maskedMessageTypeBug = true
  messageClickRequiresForeground = true
  foreground = ''
  mouseDownAt: string | null = null

  addDir(p: string): void { this.files.set(p, { isDir: true }) }
  addFile(p: string, size: number, mtimeMs = 100): void { this.files.set(p, { isDir: false, size, mtimeMs }) }
  addWindow(win: FakeWindow): void { this.windows.push(win) }
  removeWindow(hwnd: string): void { this.windows = this.windows.filter((w) => w.hwnd !== hwnd) }
  dialog(hwnd = '0x100', pid = this.ownerPid ?? 42, kind: NativeDialogKind = 'open-picker'): FakeWindow {
    return { hwnd, pid, title: 'Open', className: '#32770', elements: dialogElements(kind) }
  }
  appear(win: FakeWindow, at = 0): void {
    // The dialog materialises only after the page has been armed AND the fake clock reaches 'at',
    // so the baseline windows list (taken before arming) never includes it.
    this.pending.push({ at, win })
  }

  private maybeAppear(): void {
    if (this.armCalls.length === 0) return
    const due = this.pending.filter((p) => this.t >= p.at)
    this.pending = this.pending.filter((p) => this.t < p.at)
    for (const p of due) this.windows.push(p.win)
  }

  fsPort(): NativeDialogFsPort {
    return {
      stat: async (p: string): Promise<NativeDialogFsInfo> => {
        const f = this.files.get(p)
        if (!f) return { exists: false, isFile: false, isDirectory: false }
        return f.isDir
          ? { exists: true, isFile: false, isDirectory: true }
          : { exists: true, isFile: true, isDirectory: false, size: f.size, mtimeMs: f.mtimeMs }
      },
    }
  }

  clock(): NativeDialogClock {
    return { now: () => this.t, sleep: async (ms: number) => { this.t += ms } }
  }

  private emit(out: NativeDialogSupportReply): NativeDialogSupportReply { return out }

  async handle(tool: string, args: Record<string, unknown>): Promise<NativeDialogSupportReply> {
    this.calls.push({ tool, args })
    const f = this.failures[tool]
    if (f) return { ok: false, tool, refusal: f.refusal ?? 'support_failed', text: f.text ?? 'configured failure' }
    if (tool === 'wpm_windows') {
      this.maybeAppear()
      return { ok: true, tool, data: { windows: this.windows.map((w) => ({ hwnd: w.hwnd, pid: w.pid, title: w.title ?? '', className: w.className ?? '#32770' })) } }
    }
    if (tool === 'wpm_snapshot') {
      const h = String(args.hwnd)
      this.snapshots.push(h)
      const w = this.windows.find((x) => x.hwnd === h)
      if (!w) return { ok: false, tool, refusal: 'support_failed', text: 'window_unavailable' }
      const snapId = 'snap-' + h + '-' + (++this.snapCounter)
      return { ok: true, tool, data: { snapId, elements: w.elements } }
    }
    if (tool === 'wpm_type') {
      if (args.label === undefined) {
        this.fieldValue = String(args.text)
        for (const w of this.windows) {
          for (const raw of w.elements) {
            const e = raw as { controlType?: string; automationId?: string; name?: string }
            if (e.controlType === 'Pane' && e.automationId === '') e.name = this.fieldValue
          }
        }
        if (this.maskedMessageTypeBug) {
          return { ok: false, tool, refusal: 'support_failed', text: 'action_failed: worker error: property masked was not found' }
        }
        return { ok: true, tool, text: 'message type ok', data: { ok: true, effect: 'reported-by-send' } }
      }
      if (this.typeRefused) return { ok: false, tool, refusal: 'support_failed', text: 'type was refused by the engine' }
      this.fieldValue = String(args.text)
      return { ok: true, tool, text: 'type ok', data: { ok: true, effect: 'readback-verified' } }
    }
    if (tool === 'wpm_get') {
      if (this.getRefused) return { ok: false, tool, refusal: 'support_failed', text: 'get was refused' }
      const value = this.readbackOverride !== undefined ? this.readbackOverride : this.fieldValue
      return { ok: true, tool, data: { property: 'value', value } }
    }
    if (tool === 'wpm_click') {
      if (this.clickRefused) return { ok: false, tool, refusal: 'support_failed', text: 'click was refused' }
      const h = String(args.hwnd)
      const w = this.windows.find((x) => x.hwnd === h)
      if (!w) return { ok: false, tool, refusal: 'support_failed', text: 'window_unavailable' }
      if (args.label === undefined) {
        if (this.messageClickRequiresForeground && this.foreground !== h) return { ok: false, tool, refusal: 'unreachable', text: 'window is in the background' }
        const hit = (w.elements as Array<{ label?: number; rect?: { left: number; right: number; top: number; bottom: number }; automationId?: string }>).find((e) => e.rect && Number(args.x) >= e.rect.left && Number(args.x) <= e.rect.right && Number(args.y) >= e.rect.top && Number(args.y) <= e.rect.bottom)
        const aid = String(hit?.automationId ?? '')
        if (w.confirm) {
          const main = [...this.confirmHwndOf.entries()].find(([, c]) => c === h)?.[0] ?? ''
          if (aid === '6') this.onConfirmYes?.(this, h, main)
          else if (aid === '7') this.onConfirmNo?.(this, h)
        } else if (aid === '1') this.onPrimary?.(this, h)
        else if (aid === '2') this.onCancel?.(this, h)
        return { ok: true, tool, text: 'message click ok', data: { ok: true } }
      }
      const label = Number(args.label)
      if (w.confirm) {
        const main = [...this.confirmHwndOf.entries()].find(([, c]) => c === h)?.[0] ?? ''
        if (label === 11) this.onConfirmYes?.(this, h, main)
        else if (label === 12) this.onConfirmNo?.(this, h)
      } else {
        if (label === 3) this.onPrimary?.(this, h)
        else if (label === 4) this.onCancel?.(this, h)
      }
      return { ok: true, tool, text: 'click ok', data: { ok: true } }
    }
    if (tool === 'wpm_window') {
      if (args.op === 'restore') this.foreground = String(args.hwnd)
      return { ok: true, tool, text: 'window ok', data: { ok: true, op: args.op } }
    }
    if (tool === 'wpm_mouse') {
      if (this.clickRefused) return { ok: false, tool, refusal: 'support_failed', text: 'mouse was refused' }
      const h = String(args.hwnd)
      const w = this.windows.find((x) => x.hwnd === h)
      if (!w) return { ok: false, tool, refusal: 'support_failed', text: 'window_unavailable' }
      if (this.messageClickRequiresForeground && this.foreground !== h) return { ok: false, tool, refusal: 'unreachable', text: 'window is in the background' }
      if (args.direction === 'down') {
        this.mouseDownAt = h + ':' + String(args.x) + ':' + String(args.y)
        return { ok: true, tool, text: 'mouse down ok', data: { ok: true, level: 1, takeover: 'true' }, level: 1, takeover: true, foregroundTaken: false }
      }
      if (args.direction === 'up') {
        if (this.mouseDownAt !== h + ':' + String(args.x) + ':' + String(args.y)) return { ok: false, tool, refusal: 'support_failed', text: 'mouse up without matching down' }
        this.mouseDownAt = null
      }
      const hit = (w.elements as Array<{ rect?: { left: number; right: number; top: number; bottom: number }; automationId?: string }>).find((e) => e.rect && Number(args.x) >= e.rect.left && Number(args.x) <= e.rect.right && Number(args.y) >= e.rect.top && Number(args.y) <= e.rect.bottom)
      const aid = String(hit?.automationId ?? '')
      if (w.confirm) {
        const main = [...this.confirmHwndOf.entries()].find(([, c]) => c === h)?.[0] ?? ''
        if (aid === '6') this.onConfirmYes?.(this, h, main)
        else if (aid === '7') this.onConfirmNo?.(this, h)
      } else if (aid === '1') this.onPrimary?.(this, h)
      else if (aid === '2') this.onCancel?.(this, h)
      return { ok: true, tool, text: 'mouse click ok', data: { ok: true, level: 1, takeover: 'true' }, level: 1, takeover: true, foregroundTaken: false }
    }
    return { ok: false, tool, refusal: 'support_failed', text: 'unknown fake tool ' + tool }
  }

  supportPort(): NativeDialogSupportPort {
    return {
      call: (c) => this.handle(c.tool, c.args ?? {}),
      precheck: (calls) => {
        this.precheckCalls.push(calls)
        return this.precheckResult ?? { ok: true, worstLevel: 4 }
      },
    }
  }

  pagePort(): NativeDialogPagePort {
    return {
      arm: async (input) => { this.armCalls.push(input); return this.armResult ?? { ok: true, state: 'pending' } },
      settle: async (input) => { this.settleCalls.push(input); return this.pageState },
      finish: async (id) => { this.finishCalls.push(id) },
    }
  }

  ports(): NativeDialogPorts {
    return { support: this.supportPort(), page: this.pagePort(), fs: this.fsPort(), clock: this.clock(), pollMs: 100, ownedPids: (pid) => { this.ownedPidCalls.push(pid); return [43] } }
  }
}

function req(over: Partial<NativeDialogRequest> = {}): NativeDialogRequest {
  return {
    id: 'op-1',
    kind: 'open-picker',
    paths: [fileA],
    overwrite: false,
    timeoutMs: 1000,
    alreadyOpen: false,
    trigger: { via: 'selector', selector: '#open' } as NativeDialogTrigger,
    ownerPid: 42,
    ...over,
  }
}

function openSuccessEnv(): FakeEnv {
  const env = new FakeEnv()
  env.addDir(root)
  env.addFile(fileA, 3)
  env.addFile(fileB, 2)
  env.appear(env.dialog('0x100', 42, 'open-picker'), 0)
  env.onPrimary = (e) => {
    e.removeWindow('0x100')
    e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } }
  }
  env.onCancel = (e) => {
    e.removeWindow('0x100')
    e.pageState = { state: 'rejected', error: { name: 'AbortError', message: 'The user aborted a request.' } }
  }
  return env
}

const toolNames = (env: FakeEnv): string[] => env.calls.map((c) => c.tool)

describe('runNativeDialog: happy paths with independent proofs', () => {
  it('open-picker: preflight batch -> arm -> recognize -> type/readback/click -> dialog closed + page names/sizes', async () => {
    const env = openSuccessEnv()
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out).toMatchObject({ operationId: 'op-1', kind: 'open-picker', via: 'support', hwnd: '0x100', pid: 42 })
    expect(out.evidence).toMatchObject({ dialogClosed: true, page: { verified: true } })
    expect(out.evidence.page.detail).toEqual({ files: [{ name: 'a.txt', size: 3 }] })
    // Stage order: baseline windows -> arm -> new windows poll -> snapshot -> type -> get -> click -> close poll -> settle.
    expect(env.precheckCalls).toHaveLength(1)
    expect((env.precheckCalls[0] as string[]).sort()).toEqual(['wpm_click', 'wpm_get', 'wpm_snapshot', 'wpm_type', 'wpm_window', 'wpm_windows'])
    expect(env.armCalls).toHaveLength(1)
    expect(env.armCalls[0]).toMatchObject({ id: 'op-1', kind: 'open-picker', alreadyOpen: false, trigger: { via: 'selector', selector: '#open' } })
    const firstSnap = env.calls.findIndex((c) => c.tool === 'wpm_snapshot')
    const firstWin = env.calls.findIndex((c) => c.tool === 'wpm_windows')
    expect(firstWin).toBeLessThan(firstSnap)
    const typeCall = env.calls.find((c) => c.tool === 'wpm_type')!
    expect(typeCall.args).toMatchObject({ hwnd: '0x100', label: 2, text: fileA, replace: true })
    expect(env.calls.find((c) => c.tool === 'wpm_get')!.args).toMatchObject({ hwnd: '0x100', label: 2, property: 'value' })
    const clickLabels = env.calls.filter((c) => c.tool === 'wpm_click').map((c) => c.args.label)
    expect(clickLabels).toEqual([3])
    expect(env.finishCalls).toEqual(['op-1'])
    expect(env.ownedPidCalls).toEqual([42])
    // Privacy: the full absolute path never appears in the result/evidence.
    expect(JSON.stringify(out)).not.toContain(root)
    // No forbidden tools ever travel.
    for (const forbidden of ['wpm_key', 'wpm_clipboard', 'wpm_launch', 'wpm_drag', 'wpm_mouse', 'wpm_sequence']) expect(toolNames(env)).not.toContain(forbidden)
  })

  it('starts async ownedPids once after arm and awaits it only for candidate ownership', async () => {
    const env = openSuccessEnv()
    const ports = env.ports()
    let ownedCalls = 0
    ports.ownedPids = async () => { ownedCalls += 1; await new Promise((r) => setTimeout(r, 5)); return [43] }
    const out = await runNativeDialog(req(), ports)
    expect(out.ok).toBe(true)
    expect(ownedCalls).toBe(1)
  })

  it('reports multiple input files by name+size and rejects a size mismatch', async () => {
    // exact two files in selection order -> ok
    const env2 = openSuccessEnv()
    env2.onPrimary = (e) => { e.removeWindow('0x100'); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }, { name: 'b.txt', size: 2 }] } } }
    const two = await runNativeDialog(req({ paths: [fileA, fileB] }), env2.ports())
    expect(two.ok).toBe(true)
    if (two.ok) expect(two.evidence.page.detail).toEqual({ files: [{ name: 'a.txt', size: 3 }, { name: 'b.txt', size: 2 }] })
    const bad = openSuccessEnv()
    bad.onPrimary = (e) => { e.removeWindow('0x100'); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 999 }] } } }
    const mismatch = await runNativeDialog(req(), bad.ports())
    expect(mismatch).toMatchObject({ ok: false, code: 'not_verified' })
  })

  it('pattern-less Win11 Pane uses message-door type/readback/click after foreground restore, tolerating WPM 0.40 masked error', async () => {
    const env = new FakeEnv()
    env.addDir(root)
    env.addFile(fileA, 3)
    const win: FakeWindow = {
      hwnd: '0x200', pid: 42, title: 'Open', className: '#32770',
      elements: [
        { label: 1, controlType: 'Pane', name: 'File name:', automationId: 'FileNameControlHost', enabled: true, offscreen: false, patterns: [], rect: { left: 10, top: 60, right: 210, bottom: 90 } },
        { label: 2, controlType: 'Pane', name: '', automationId: '', enabled: true, offscreen: false, patterns: [], rect: { left: 12, top: 62, right: 208, bottom: 88 } },
        { label: 3, controlType: 'Pane', name: 'Open', automationId: '1', enabled: true, offscreen: false, patterns: [], rect: { left: 220, top: 60, right: 300, bottom: 90 } },
        { label: 4, controlType: 'Pane', name: 'Cancel', automationId: '2', enabled: true, offscreen: false, patterns: [], rect: { left: 310, top: 60, right: 390, bottom: 90 } },
      ],
    }
    env.appear(win, 0)
    env.onPrimary = (e) => {
      e.removeWindow('0x200')
      e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } }
    }
    const out = await runNativeDialog(req({ paths: [fileA], timeoutMs: 1000 }), env.ports())
    expect(out.ok).toBe(true)
    const typeCall = env.calls.find((c) => c.tool === 'wpm_type')!
    expect(typeCall.args).toMatchObject({ hwnd: '0x200', text: fileA, replace: true })
    expect(typeCall.args.label).toBeUndefined()
    expect(env.calls.some((c) => c.tool === 'wpm_get')).toBe(false)
    expect(env.calls.filter((c) => c.tool === 'wpm_window').map((c) => c.args.op)).toEqual(['minimize', 'restore'])
    const clickCall = env.calls.find((c) => c.tool === 'wpm_click')!
    expect(clickCall.args).toEqual({ hwnd: '0x200', x: 260, y: 75 })
    expect((env.calls.find((c) => c.tool === 'wpm_snapshot')!.args as Record<string, unknown>).interactableOnly).toBe(false)
  })

  it('adds postClick to pattern-less message-door clicks only when BCDP_WPM_POST_CLICK=1 is opted in', async () => {
    const make = () => {
      const env = new FakeEnv()
      env.addFile(fileA, 3)
      const win: FakeWindow = {
        hwnd: '0x200', pid: 42, title: 'Open', className: '#32770',
        elements: [
          { label: 1, controlType: 'Pane', name: 'File name:', automationId: 'FileNameControlHost', enabled: true, offscreen: false, patterns: [], rect: { left: 10, top: 60, right: 210, bottom: 90 } },
          { label: 2, controlType: 'Pane', name: '', automationId: '', enabled: true, offscreen: false, patterns: [], rect: { left: 12, top: 62, right: 208, bottom: 88 } },
          { label: 3, controlType: 'Pane', name: 'Open', automationId: '1', enabled: true, offscreen: false, patterns: [], rect: { left: 220, top: 60, right: 300, bottom: 90 } },
          { label: 4, controlType: 'Pane', name: 'Cancel', automationId: '2', enabled: true, offscreen: false, patterns: [], rect: { left: 310, top: 60, right: 390, bottom: 90 } },
        ],
      }
      env.appear(win, 0)
      env.onPrimary = (e) => { e.removeWindow('0x200'); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } } }
      return env
    }
    const prev = process.env.BCDP_WPM_POST_CLICK
    try {
      delete process.env.BCDP_WPM_POST_CLICK
      const envDefault = make()
      expect((await runNativeDialog(req({ paths: [fileA], timeoutMs: 1000 }), envDefault.ports())).ok).toBe(true)
      expect(envDefault.calls.find((c) => c.tool === 'wpm_click')!.args.postClick).toBeUndefined()
      process.env.BCDP_WPM_POST_CLICK = '1'
      const envPost = make()
      expect((await runNativeDialog(req({ paths: [fileA], timeoutMs: 1000 }), envPost.ports())).ok).toBe(true)
      expect(envPost.calls.find((c) => c.tool === 'wpm_click')!.args.postClick).toBe(true)
    } finally {
      if (prev === undefined) delete process.env.BCDP_WPM_POST_CLICK
      else process.env.BCDP_WPM_POST_CLICK = prev
    }
  })

  it('explicit opt-in L1 uses one atomic wpm_mouse click for pattern-less buttons and carries level metadata', async () => {
    const make = () => {
      const env = new FakeEnv()
      env.addDir(root)
      env.addFile(fileA, 3)
      const win: FakeWindow = {
        hwnd: '0x200', pid: 42, title: 'Open', className: '#32770',
        elements: [
          { label: 1, controlType: 'Pane', name: 'File name:', automationId: 'FileNameControlHost', enabled: true, offscreen: false, patterns: [], rect: { left: 10, top: 60, right: 210, bottom: 90 } },
          { label: 2, controlType: 'Pane', name: '', automationId: '', enabled: true, offscreen: false, patterns: [], rect: { left: 12, top: 62, right: 208, bottom: 88 } },
          { label: 3, controlType: 'Pane', name: 'Open', automationId: '1', enabled: true, offscreen: false, patterns: [], rect: { left: 220, top: 60, right: 300, bottom: 90 } },
          { label: 4, controlType: 'Pane', name: 'Cancel', automationId: '2', enabled: true, offscreen: false, patterns: [], rect: { left: 310, top: 60, right: 390, bottom: 90 } },
        ],
      }
      env.appear(win, 0)
      env.onPrimary = (e) => { e.removeWindow('0x200'); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } } }
      return env
    }
    const envDefault = make()
    expect((await runNativeDialog(req({ paths: [fileA], timeoutMs: 1000 }), envDefault.ports())).ok).toBe(true)
    expect(envDefault.calls.some((c) => c.tool === 'wpm_mouse')).toBe(false)
    expect(JSON.stringify(envDefault.precheckCalls[0])).not.toContain('wpm_mouse')
    const env = make()
    const out = await runNativeDialog(req({ paths: [fileA], timeoutMs: 1000 }), { ...env.ports(), allowSystemInput: true })
    expect(out.ok).toBe(true)
    expect(env.calls.some((c) => c.tool === 'wpm_click')).toBe(false)
    const mice = env.calls.filter((c) => c.tool === 'wpm_mouse')
    expect(mice.map((c) => c.args.direction)).toEqual(['click'])
    for (const m of mice) expect(m.args).toMatchObject({ hwnd: '0x200', x: 260, y: 75, mouseButton: 'left', direction: 'click', takeover: true, forceUserActive: true })
    expect(JSON.stringify(env.precheckCalls[0])).toContain('wpm_mouse')
    if (!out.ok) return
    const mouseSteps = out.steps.filter((s: { tool: string }) => s.tool === 'wpm_mouse')
    expect(mouseSteps.length).toBeGreaterThanOrEqual(1)
    expect(mouseSteps.at(-1)).toMatchObject({ level: 1, takeover: true, foregroundTaken: false })
  })

  it('folder-picker completes with a directory handle matching the chosen folder name', async () => {
    const env = new FakeEnv()
    env.addDir(root)
    env.addDir(folder)
    env.appear({ hwnd: '0x200', pid: 42, confirm: false, elements: dialogElements('folder-picker') }, 0)
    const envT = env as unknown as { onPrimary?: (e: FakeEnv, h: string) => void }
    env.onPrimary = (e) => { e.removeWindow('0x200'); e.pageState = { state: 'fulfilled', detail: { handle: { kind: 'directory', name: 'folder' } } } }
    void envT
    const out = await runNativeDialog(req({ id: 'op-folder', kind: 'folder-picker', paths: [folder], trigger: { via: 'script', script: 'showDirectoryPicker()' } }), env.ports())
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.evidence.page.detail).toEqual({ kind: 'directory', name: 'folder' })
    expect(env.armCalls[0].trigger).toEqual({ via: 'script', script: 'showDirectoryPicker()' })
  })

  it('save-picker new target: disk proof is required and verified', async () => {
    const env = new FakeEnv()
    env.addDir(root)
    env.appear({ hwnd: '0x300', pid: 42, elements: dialogElements('save-picker') }, 0)
    env.onPrimary = (e) => { e.removeWindow('0x300'); e.files.set(saveTarget, { isDir: false, size: 7, mtimeMs: 250 }); e.pageState = { state: 'fulfilled', detail: { handle: { kind: 'file', name: 'out.bin' } } } }
    const out = await runNativeDialog(req({ id: 'op-save', kind: 'save-picker', paths: [saveTarget], trigger: { via: 'script', script: 'showSaveFilePicker()' } }), env.ports())
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.evidence.page).toEqual({ verified: true, detail: { kind: 'file', name: 'out.bin' } })
    expect(out.evidence.disk).toMatchObject({ name: 'out.bin', pathLength: saveTarget.length, existedBefore: false, existsAfter: true, verified: true, size: 7 })
    expect(JSON.stringify(out)).not.toContain(saveTarget)
  })

  it('save-picker: page success without disk change is not_verified, never ok', async () => {
    const env = new FakeEnv()
    env.addDir(root)
    env.appear({ hwnd: '0x301', pid: 42, elements: dialogElements('save-picker') }, 0)
    env.onPrimary = (e) => { e.removeWindow('0x301'); e.pageState = { state: 'fulfilled', detail: { handle: { kind: 'file', name: 'out.bin' } } } }
    const out = await runNativeDialog(req({ id: 'op-save2', kind: 'save-picker', paths: [saveTarget] }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('not_verified')
    expect(out.evidence?.disk?.verified).toBe(false)
  })

  it('save-picker: disk written but page rejected is not success', async () => {
    const env = new FakeEnv()
    env.addDir(root)
    env.appear({ hwnd: '0x302', pid: 42, elements: dialogElements('save-picker') }, 0)
    env.onPrimary = (e) => { e.removeWindow('0x302'); e.files.set(saveTarget, { isDir: false, size: 7, mtimeMs: 250 }); e.pageState = { state: 'rejected', error: { name: 'NotAllowedError', message: 'permission denied' } } }
    const out = await runNativeDialog(req({ id: 'op-save3', kind: 'save-picker', paths: [saveTarget] }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('page_rejected')
  })
})

describe('runNativeDialog: overwrite safety', () => {
  function existingEnv(overwrite: boolean, actuallyChange: boolean): FakeEnv {
    const env = new FakeEnv()
    env.addDir(root)
    env.addFile(saveTarget, 4, 100)
    env.appear({ hwnd: '0x310', pid: 42, elements: dialogElements('save-picker') }, 0)
    env.onPrimary = (e) => {
      const confirm: FakeWindow = { hwnd: '0xc1', pid: 42, confirm: true, elements: confirmElements() }
      e.confirmHwndOf.set('0x310', '0xc1')
      e.addWindow(confirm)
    }
    env.onConfirmYes = (e, h, main) => {
      e.removeWindow(h); e.removeWindow(main)
      if (actuallyChange) e.files.set(saveTarget, { isDir: false, size: 9, mtimeMs: 300 })
      e.pageState = { state: 'fulfilled', detail: { handle: { kind: 'file', name: 'out.bin' } } }
    }
    env.onConfirmNo = (e, h) => { e.removeWindow(h) }
    env.onCancel = (e, h) => { e.removeWindow(h) }
    void overwrite
    return env
  }

  it('overwrite:false + existing target -> answers the confirmation with No, cancels, keeps bytes, returns would_overwrite', async () => {
    const env = existingEnv(false, false)
    const before = env.files.get(saveTarget)!
    const out = await runNativeDialog(req({ kind: 'save-picker', paths: [saveTarget], overwrite: false, trigger: { via: 'script', script: 'showSaveFilePicker()' } }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out).toMatchObject({ code: 'would_overwrite', retry: 'never', actionSent: true })
    expect(out.evidence).toMatchObject({ dialogClosed: true })
    expect(env.files.get(saveTarget)).toEqual(before)
    const clicks = env.calls.filter((c) => c.tool === 'wpm_click')
    // primary(Save) on main, then No (label 12) on the confirm window, then Cancel (label 4) on main.
    expect(clicks.map((c) => [c.args.hwnd, c.args.label])).toEqual([['0x310', 3], ['0xc1', 12], ['0x310', 4]])
    expect(clicks.some((c) => c.args.hwnd === '0xc1' && c.args.label === 11)).toBe(false)
  })

  it('overwrite:true + existing target -> presses Yes only then, verifies replacement on disk', async () => {
    const env = existingEnv(true, true)
    const out = await runNativeDialog(req({ kind: 'save-picker', paths: [saveTarget], overwrite: true, trigger: { via: 'script', script: 'showSaveFilePicker()' } }), env.ports())
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.evidence.disk).toMatchObject({ existedBefore: true, existsAfter: true, verified: true, replaced: true, size: 9 })
    const clicks = env.calls.filter((c) => c.tool === 'wpm_click')
    expect(clicks.map((c) => [c.args.hwnd, c.args.label])).toEqual([['0x310', 3], ['0xc1', 11]])
  })

  it('overwrite:true but the disk file did not change -> not_verified', async () => {
    const env = existingEnv(true, false)
    const out = await runNativeDialog(req({ kind: 'save-picker', paths: [saveTarget], overwrite: true, trigger: { via: 'script', script: 'showSaveFilePicker()' } }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('not_verified')
    expect(out.evidence?.disk?.verified).toBe(false)
  })
})

describe('runNativeDialog: refusals happen at the right stage with zero side effects', () => {
  it('owner PID unknown -> dialog_not_owned, before precheck, arm or any WPM call', async () => {
    const env = openSuccessEnv()
    env.ownerPid = null
    const out = await runNativeDialog(req({ ownerPid: null }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out).toMatchObject({ code: 'dialog_not_owned', retry: 'never', actionSent: false })
    expect(env.precheckCalls).toHaveLength(0)
    expect(env.calls).toHaveLength(0)
    expect(env.armCalls).toHaveLength(0)
  })

  it('batch precheck refusal -> desktop_policy, arm not called, zero spawn/calls', async () => {
    const env = openSuccessEnv()
    env.precheckResult = { ok: false, refusal: 'policy_denied', text: 'wpm_key worstLevel 1 is louder than ceiling 2' }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('desktop_policy')
    expect(out.actionSent).toBe(false)
    expect(env.precheckCalls).toHaveLength(1)
    expect(env.armCalls).toHaveLength(0)
    expect(env.calls).toHaveLength(0)
  })

  it('invalid paths / exclusivity refuse before baseline, arm or clicks', async () => {
    const cases: Array<[Partial<NativeDialogRequest>, string]> = [
      [{ paths: ['relative.txt'] }, 'invalid_path'],
      [{ paths: [joinp(root, 'nope.txt')] }, 'invalid_path'],
      [{ paths: [folder] }, 'invalid_path'], // dir to open picker
      [{ kind: 'folder-picker', paths: [fileA] }, 'invalid_path'],
      [{ kind: 'folder-picker', paths: [fileA, folder] }, 'invalid_request'],
      [{ kind: 'save-picker', paths: [missingTarget] }, 'invalid_path'], // parent missing
      [{ alreadyOpen: true, trigger: { via: 'script', script: 'x()' } }, 'invalid_request'],
      [{ trigger: undefined }, 'invalid_request'],
      [{ overwrite: true }, 'invalid_request'],
    ]
    for (const [over, code] of cases) {
      const env = openSuccessEnv()
      const out = await runNativeDialog(req(over), env.ports())
      expect(out.ok, JSON.stringify(over)).toBe(false)
      if (out.ok) continue
      expect(out.code, JSON.stringify(over)).toBe(code)
      expect(out.actionSent, JSON.stringify(over)).toBe(false)
      expect(env.armCalls, JSON.stringify(over)).toHaveLength(0)
      expect(env.calls.filter((c) => c.tool !== 'wpm_windows'), JSON.stringify(over)).toHaveLength(0)
      // baseline windows is only reached after path/arg validation; for path failures even that is skipped.
      if (code === 'invalid_path' || code === 'invalid_request') expect(env.calls, JSON.stringify(over)).toHaveLength(0)
    }
  })

  it('desktop unavailable on baseline windows -> desktop_unavailable, page never armed', async () => {
    const env = openSuccessEnv()
    env.failures.wpm_windows = { refusal: 'support_unavailable', text: 'no wpm-mcp found' }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('desktop_unavailable')
    expect(out.actionSent).toBe(false)
    expect(env.armCalls).toHaveLength(0)
  })

  it('page arm failure -> page_rejected with actionSent:false and no snapshot/type/click', async () => {
    const env = openSuccessEnv()
    env.armResult = { ok: false, error: 'no element matches triggerSelector' }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out).toMatchObject({ code: 'page_rejected', actionSent: false })
    expect(env.armCalls).toHaveLength(1)
    expect(env.calls.map((c) => c.tool)).toEqual(['wpm_windows'])
  })
})

describe('runNativeDialog: window ownership and control selection', () => {
  it('ignores windows with a different PID even if they look like the picker', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.appear(env.dialog('0x999', 99, 'open-picker'), 0)
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('timeout')
    expect(env.snapshots).toEqual([])
    expect(env.calls.filter((c) => c.tool === 'wpm_click')).toHaveLength(0)
    expect(env.armCalls).toHaveLength(1)
  })

  it('drives only the NEW window owned by the PID; an older same-PID window is ignored', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    const old = env.dialog('0xold', 42, 'open-picker')
    env.addWindow(old)
    env.appear(env.dialog('0xnew', 42, 'open-picker'), 100)
    env.onPrimary = (e, h) => { expect(h).toBe('0xnew'); e.removeWindow('0xnew'); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } } }
    const out = await runNativeDialog(req({ timeoutMs: 500 }), env.ports())
    expect(out.ok).toBe(true)
    if (out.ok) expect(out.hwnd).toBe('0xnew')
    expect(env.snapshots.every((h) => h === '0xnew')).toBe(true)
    expect(env.calls.filter((c) => c.tool === 'wpm_click').every((c) => c.args.hwnd === '0xnew')).toBe(true)
  })

  it('two new same-PID candidate picker windows -> dialog_not_owned, zero type/click', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.appear(env.dialog('0xa', 42, 'open-picker'), 0)
    env.appear(env.dialog('0xb', 42, 'open-picker'), 0)
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('dialog_not_owned')
    expect(String(out.text)).toContain('0xa')
    expect(String(out.text)).toContain('0xb')
    expect(env.calls.some((c) => c.tool === 'wpm_type' || c.tool === 'wpm_click')).toBe(false)
  })

  it('alreadyOpen uses the existing unique owned picker without triggering', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.addWindow(env.dialog('0xopen', 42, 'open-picker'))
    env.onPrimary = (e, h) => { e.removeWindow(h); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } } }
    const out = await runNativeDialog(req({ alreadyOpen: true, trigger: undefined, timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(true)
    expect(env.armCalls[0]).toMatchObject({ alreadyOpen: true, trigger: { via: 'none' } })
    if (out.ok) expect(out.hwnd).toBe('0xopen')
  })

  it('alreadyOpen with two same-PID picker windows refuses instead of picking one', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.addWindow(env.dialog('0xopen1', 42, 'open-picker'))
    env.addWindow(env.dialog('0xopen2', 42, 'open-picker'))
    const out = await runNativeDialog(req({ alreadyOpen: true, trigger: undefined, timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.code).toBe('dialog_not_owned')
  })

  it('disabled primary or ambiguous controls refuse at recognition, before type/click', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    const elements = dialogElements('open-picker')
    ;(elements[2] as Record<string, unknown>).enabled = false
    env.appear({ hwnd: '0xd', pid: 42, elements }, 0)
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('control_disabled')
    expect(out.hwnd).toBe('0xd')
    expect(env.calls.some((c) => c.tool === 'wpm_type' || c.tool === 'wpm_click')).toBe(false)
    expect(env.armCalls).toHaveLength(1)
  })

  it('custom-drawn window without usable UIA controls -> control_not_found, no blind clicks', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.appear({ hwnd: '0xcoords', pid: 42, elements: [{ label: 1, x: 10, y: 10 }] }, 0)
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('control_not_found')
    expect(env.calls.some((c) => c.tool === 'wpm_type' || c.tool === 'wpm_click')).toBe(false)
  })

  it('polls until a late dialog appears instead of giving up on the first poll', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.appear(env.dialog('0xlate', 42, 'open-picker'), 400)
    env.onPrimary = (e, h) => { e.removeWindow(h); e.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } } }
    const out = await runNativeDialog(req({ timeoutMs: 1000 }), env.ports())
    expect(out.ok).toBe(true)
    if (out.ok) expect(out.hwnd).toBe('0xlate')
    const windowsPollsBeforeSnapshot = env.calls.findIndex((c) => c.tool === 'wpm_snapshot')
    expect(windowsPollsBeforeSnapshot).toBeGreaterThanOrEqual(3) // baseline + at least two polls
  })
})

describe('runNativeDialog: readback, cancel and honest failure', () => {
  it('readback mismatch stops before clicking primary and reports not_verified', async () => {
    const env = openSuccessEnv()
    env.readbackOverride = 'C:\\somewhere\\else.txt'
    env.onCancel = (e) => { e.removeWindow('0x100') }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('not_verified')
    expect(String(out.text)).toContain('readback')
    expect(out.actionSent).toBe(true)
    const clicks = env.calls.filter((c) => c.tool === 'wpm_click')
    expect(clicks.some((c) => c.args.label === 3)).toBe(false)
    expect(clicks.some((c) => c.args.label === 4)).toBe(true) // safe cancel attempted
    expect(out.evidence).toMatchObject({ dialogClosed: true })
  })

  it('wpm_type refusal never clicks primary and attempts a safe cancel', async () => {
    const env = openSuccessEnv()
    env.typeRefused = true
    env.onCancel = (e) => { e.removeWindow('0x100') }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('not_verified')
    expect(env.calls.some((c) => c.tool === 'wpm_click' && c.args.label === 3)).toBe(false)
  })

  it('dialog that never closes and cannot be cancelled -> dialog_left_open + hwnd, ok:false', async () => {
    const env = openSuccessEnv()
    env.onPrimary = () => { /* dialog stays open */ }
    env.onCancel = () => { /* cancel cannot close it either */ }
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out).toMatchObject({ code: 'dialog_left_open', hwnd: '0x100', actionSent: true })
    expect(out.evidence).toMatchObject({ dialogClosed: false })
    expect(String(out.text)).toContain('0x100')
  })

  it('dialog that closes only after timeout cancellation returns timeout, not ok', async () => {
    const env = openSuccessEnv()
    env.onPrimary = () => { /* stays open */ }
    env.onCancel = (e, h) => { e.removeWindow(h) }
    const out = await runNativeDialog(req({ timeoutMs: 300 }), env.ports())
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.code).toBe('timeout')
    expect(out.evidence?.dialogClosed).toBe(true)
  })

  it('page promise still pending at timeout -> timeout; late settlement is readable under the same id but not reused', async () => {
    const env = new FakeEnv()
    env.addDir(root); env.addFile(fileA, 3)
    env.appear(env.dialog('0x100', 42, 'open-picker'), 0)
    env.onPrimary = (e) => { e.removeWindow('0x100') } // dialog closes, page stays pending
    env.pageState = { state: 'pending' }
    const pending = await runNativeDialog(req({ id: 'op-pending', timeoutMs: 400 }), env.ports())
    expect(pending.ok).toBe(false)
    if (pending.ok) return
    expect(pending.code).toBe('timeout')
    expect(String(pending.text)).toContain('still pending')
    expect(env.settleCalls.length).toBeGreaterThanOrEqual(2)
    // The late result can still be settled for the same id by the page adapter (not treated as success).
    env.pageState = { state: 'fulfilled', detail: { inputFiles: [{ name: 'a.txt', size: 3 }] } }
    const late = await env.ports().page.settle({ id: 'op-pending', kind: 'open-picker' })
    expect(late.state).toBe('fulfilled')
    // A new request uses a distinct generated id when none is supplied; finishing the old one did not reuse it.
    const env2 = openSuccessEnv()
    const out2 = await runNativeDialog({ ...req(), id: '' }, env2.ports())
    expect(out2.ok).toBe(true)
    if (out2.ok) {
      expect(out2.operationId).not.toBe('op-pending')
      expect(out2.operationId.length).toBeGreaterThan(0)
    }
  })

  it('page AbortError after dialog closes is reported as cancelled, never ok', async () => {
    const env = openSuccessEnv()
    env.onPrimary = (e) => { e.removeWindow('0x100'); e.pageState = { state: 'rejected', error: { name: 'AbortError', message: 'The user aborted a request.' } } }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.code).toBe('cancelled')
  })

  it('missing page settlement record after close is not_verified, never ok', async () => {
    const env = openSuccessEnv()
    env.onPrimary = (e) => { e.removeWindow('0x100'); e.pageState = { state: 'missing' } }
    const out = await runNativeDialog(req(), env.ports())
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.code).toBe('not_verified')
  })
})
