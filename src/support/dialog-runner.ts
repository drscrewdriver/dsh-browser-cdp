// dialog-runner.ts -- the five-stage native-dialog orchestrator (O-layer bridge).
//
// STAGES, IN THIS ORDER, NO SHORTCUTS:
//   1. preflight: absolute paths, kind/type, parent dir, trigger exclusivity, owner PID, batch policy
//      (every WPM tool the scenario may use is checked under THIS call's ceiling before any spawn).
//   2. arm: install/trigger the page-side picker promise WITHOUT awaiting its final settlement.
//   3. recognise: only a window owned by the browser PID, newly appeared (or unique for alreadyOpen),
//      whose UIA snapshot plans for the requested kind is driven. Multiple candidates = refuse.
//   4. type + readback + click: wpm_type(replace:true) -> wpm_get(value) must equal -> wpm_click.
//      Save on an existing target: overwrite:false answers the confirmation with No and cancels;
//      only overwrite:true may press Yes. No wpm_key / clipboard / coordinate-only calls.
//   5. two proofs: dialog gone AND page result (handles/files names+sizes); save also stats disk.
//      finalizeNativeDialog is the only source of ok:true. A failure after a window is claimed
//      tries a safe cancel; if the window stays open the answer is dialog_left_open + hwnd.
import { stat as fsStat } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import {
  finalizeNativeDialog,
  nativeDialogRefusal,
  NATIVE_DIALOG_DEFAULT_TIMEOUT_MS,
  type NativeDialogCode,
  type NativeDialogDiskProof,
  type NativeDialogKind,
  type NativeDialogPageProof,
  type NativeDialogRequest,
  type NativeDialogResult,
  type NativeDialogStep,
} from './native-dialog-contract.ts'
import {
  planNativeDialog,
  planOverwriteConfirm,
  readSnapshot,
  type NativeControlRef,
  type NativeDialogPlan,
} from './native-dialog-plan.ts'
import {
  createNativeDialogPagePort,
  type NativeDialogArmInput,
  type NativeDialogPagePort,
  type NativeDialogSettlement,
} from './native-dialog-page.ts'
import { DIALOG_RECIPES, dialogRecipe, type DialogRecipe } from './dialog-recipes.ts'

export interface NativeDialogSupportReply {
  ok: boolean
  tool: string
  refusal?: string
  text?: string
  data?: unknown
  level?: number
  takeover?: boolean
  foregroundTaken?: boolean
}

export interface NativeDialogSupportPort {
  call(call: { tool: string; args?: Record<string, unknown> }): Promise<NativeDialogSupportReply>
  precheck?(calls: readonly (string | { tool: string; args?: Record<string, unknown> })[]):
    | { ok: true; worstLevel?: number }
    | { ok: false; refusal?: string; tool?: string; text?: string }
}

export interface NativeDialogFsInfo {
  exists: boolean
  isFile: boolean
  isDirectory: boolean
  size?: number
  mtimeMs?: number
}

export interface NativeDialogFsPort {
  stat(path: string): Promise<NativeDialogFsInfo>
}

export interface NativeDialogClock {
  now(): number
  sleep(ms: number): Promise<void>
}

export interface NativeDialogPorts {
  support: NativeDialogSupportPort
  page: NativeDialogPagePort
  fs?: NativeDialogFsPort
  clock?: NativeDialogClock
  pollMs?: number
  generateId?: () => string
  /** Descendant pids of the owner browser process (Chrome brokers native pickers in child
   *  processes on Windows). Defaults to exact-pid equality. */
  ownedPids?: (ownerPid: number) => readonly number[] | Promise<readonly number[]>
  /** Explicit L1 opt-in (bcdp config dialogSystemInput): patternless dialog buttons may use wpm_mouse. */
  allowSystemInput?: boolean
}

const DEFAULT_FS: NativeDialogFsPort = {
  async stat(p) {
    try {
      const s = await fsStat(p)
      return { exists: true, isFile: s.isFile(), isDirectory: s.isDirectory(), size: s.size, mtimeMs: s.mtimeMs }
    } catch {
      return { exists: false, isFile: false, isDirectory: false }
    }
  },
}

const REAL_CLOCK: NativeDialogClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
}

let opSeq = 0
const nextOpId = (): string => 'nd-' + Date.now().toString(36) + '-' + (++opSeq)
/** Every WPM tool the orchestrator may invoke. wpm_key / clipboard / launch / drag / mouse / sequence are absent. */
export const NATIVE_DIALOG_TOOL_BATCH = [
  'wpm_windows',
  'wpm_snapshot',
  'wpm_type',
  'wpm_get',
  'wpm_click',
  'wpm_window',
] as const

const basenameAny = (p: string): string => {
  const parts = p.split(/[\\/]/).filter((s) => s.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : p
}

const pathLength = (p: string): number => p.length

function middleOf(ref: NativeControlRef): { x: number; y: number } | null {
  const rc = ref.rect
  if (!rc) return null
  const l = Number(rc.left)
  const t = Number(rc.top)
  const r = Number(rc.right)
  const b = Number(rc.bottom)
  if (![l, t, r, b].every((n) => Number.isFinite(n)) || r <= l || b <= t) return null
  return { x: Math.round((l + r) / 2), y: Math.round((t + b) / 2) }
}

interface WindowRow {
  hwnd?: unknown
  title?: unknown
  className?: unknown
  class?: unknown
  pid?: unknown
  processId?: unknown
  ownerPid?: unknown
  process?: unknown
  exe?: unknown
}

function parseWindows(data: unknown): WindowRow[] {
  const d = data as { windows?: unknown; text?: unknown; result?: { windows?: unknown; text?: unknown } } | null
  const list = Array.isArray(d?.windows) ? d.windows : Array.isArray(d?.result?.windows) ? d!.result!.windows : []
  const rows = (list as unknown[]).filter((w): w is WindowRow => !!w && typeof w === 'object')
  if (rows.length > 0) return rows
  // WPM 0.40's structuredContent for action=windows carries the human table in `text` (no
  // `windows` array). Parse that table as the host fact; a malformed line is simply not a row.
  const text = typeof d?.text === 'string' ? d.text : typeof d?.result?.text === 'string' ? d.result.text : ''
  const out: WindowRow[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(.*?)\s+\[([^\]]*)\]\s+pid=(\d+)\b/.exec(line)
    if (!m) continue
    out.push({ hwnd: m[1], title: m[2].trim(), className: m[3], pid: Number(m[4]) })
  }
  return out
}

function hwndOf(row: WindowRow): string {
  return typeof row.hwnd === 'string' ? row.hwnd : typeof row.hwnd === 'number' ? String(row.hwnd) : ''
}

function pidOf(row: WindowRow): number | null {
  const raw = row.pid ?? row.processId ?? row.ownerPid
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw
  if (typeof raw === 'string' && /^[0-9]+$/.test(raw.trim())) return Number(raw.trim())
  return null
}

function supportDetail(r: NativeDialogSupportReply): string {
  return String(r.text ?? r.refusal ?? '').slice(0, 220)
}

function mapSupportReply(r: NativeDialogSupportReply, fallback: NativeDialogCode): NativeDialogCode {
  const ref = String(r.refusal ?? '')
  const text = String(r.text ?? '')
  if (ref === 'policy_denied' || ref === 'support_denied' || /policy_denied|desktop_policy|ceiling/i.test(text)) return 'desktop_policy'
  if (ref === 'support_unavailable' || /support_unavailable|no wpm-mcp|not installed/i.test(text)) return 'desktop_unavailable'
  if (ref === 'support_failed') return fallback
  return fallback
}

function readValueOf(data: unknown): unknown {
  if (typeof data === 'string') return data
  const d = data as { value?: unknown; result?: { value?: unknown } } | null
  if (d && typeof d === 'object') {
    if ('value' in d) return d.value
    if (d.result && typeof d.result === 'object' && 'value' in d.result) return d.result.value
  }
  return null
}

interface PlannedCandidate {
  hwnd: string
  data: unknown
  plan: NativeDialogPlan
}

function expectedBasenames(paths: string[]): string[] {
  return paths.map(basenameAny)
}

function buildPageProof(
  kind: NativeDialogKind,
  paths: string[],
  infos: NativeDialogFsInfo[],
  detail: unknown,
): NativeDialogPageProof {
  const expNames = expectedBasenames(paths)
  const d = detail as { handle?: { kind?: unknown; name?: unknown }; handles?: unknown[]; inputFiles?: unknown[] } | null
  const handleOf = (): { kind: string; name: string } | null => {
    const h = d?.handle ?? (Array.isArray(d?.handles) ? (d!.handles![0] as { kind?: unknown; name?: unknown } | undefined) : undefined)
    if (!h || typeof h !== 'object') return null
    return { kind: String(h.kind ?? ''), name: String(h.name ?? '') }
  }
  if (kind === 'save-picker') {
    const h = handleOf()
    if (!h || h.kind !== 'file' || h.name !== expNames[0]) {
      return { verified: false, reason: 'page returned no file handle matching the requested filename', detail: { expectedName: expNames[0], got: h } }
    }
    return { verified: true, detail: { kind: 'file', name: h.name } }
  }
  if (kind === 'folder-picker') {
    const h = handleOf()
    if (!h || h.kind !== 'directory' || h.name !== expNames[0]) {
      return { verified: false, reason: 'page returned no directory handle matching the requested folder name', detail: { expectedName: expNames[0], got: h } }
    }
    return { verified: true, detail: { kind: 'directory', name: h.name } }
  }
  // open-picker: input.files (name+size) or FSA handles [{kind,name}]
  if (d && Array.isArray(d.inputFiles)) {
    const got = d.inputFiles.map((f) => {
      const o = (f ?? {}) as { name?: unknown; size?: unknown }
      return { name: String(o.name ?? ''), size: Number(o.size) }
    })
    if (got.length !== expNames.length) {
      return { verified: false, reason: 'page input.files has ' + got.length + ' file(s); expected ' + expNames.length, detail: { files: got } }
    }
    for (let i = 0; i < expNames.length; i++) {
      if (got[i].name !== expNames[i]) return { verified: false, reason: 'input.files[' + i + '] name mismatch', detail: { files: got } }
      if (Number.isFinite(infos[i]?.size) && got[i].size !== infos[i].size) {
        return { verified: false, reason: 'input.files[' + i + '] size mismatch', detail: { files: got } }
      }
    }
    return { verified: true, detail: { files: got } }
  }
  if (d && Array.isArray(d.handles)) {
    const got = d.handles.map((h) => {
      const o = (h ?? {}) as { kind?: unknown; name?: unknown }
      return { kind: String(o.kind ?? ''), name: String(o.name ?? '') }
    })
    if (got.length !== expNames.length) {
      return { verified: false, reason: 'page returned ' + got.length + ' handle(s); expected ' + expNames.length, detail: { handles: got } }
    }
    for (let i = 0; i < expNames.length; i++) {
      if (got[i].kind !== 'file' || got[i].name !== expNames[i]) {
        return { verified: false, reason: 'handle[' + i + '] does not match the requested filename', detail: { handles: got } }
      }
    }
    return { verified: true, detail: { handles: got } }
  }
  return { verified: false, reason: 'page settlement carried no handle or file list' }
}
/**
 * Run one native file dialog operation. Never throws: every exit is a NativeDialogResult.
 * Inject fake ports for unit tests; index.ts builds the real ones (DesktopSupport + page.evaluate).
 */
export async function runNativeDialog(request: NativeDialogRequest, ports: NativeDialogPorts): Promise<NativeDialogResult> {
  const support = ports.support
  const page = ports.page
  const fs = ports.fs ?? DEFAULT_FS
  const clock = ports.clock ?? REAL_CLOCK
  const pollMs = Math.max(1, ports.pollMs ?? 80)
  const id = (typeof request.id === 'string' && request.id.trim()) || ports.generateId?.() || nextOpId()
  const kind = request.kind
  const steps: NativeDialogStep[] = []
  const stepRef = (tool: string, ok: boolean, extra?: { refusal?: string; detail?: string; level?: number; takeover?: boolean; foregroundTaken?: boolean }): void => {
    steps.push({ tool, ok,
      ...(extra?.refusal ? { refusal: extra.refusal } : {}),
      ...(extra?.detail ? { detail: extra.detail } : {}),
      ...(extra?.level !== undefined ? { level: extra.level } : {}),
      ...(extra?.takeover !== undefined ? { takeover: extra.takeover } : {}),
      ...(extra?.foregroundTaken !== undefined ? { foregroundTaken: extra.foregroundTaken } : {}),
    })
  }
  const refuse = (code: NativeDialogCode, detail: string, extra: Record<string, unknown> = {}) =>
    nativeDialogRefusal(code, detail, { operationId: id, kind, ...(steps.length ? { steps: [...steps] } : {}), ...extra })
  const sc = async (tool: string, args: Record<string, unknown>): Promise<NativeDialogSupportReply> => {
    let r: NativeDialogSupportReply
    try {
      r = await support.call({ tool, args })
    } catch (err) {
      r = { ok: false, tool, refusal: 'support_failed', text: String((err as Error)?.message ?? err) }
    }
    stepRef(tool, !!r.ok, {
      ...(r.ok ? {} : { refusal: r.refusal ?? 'support_failed', detail: supportDetail(r) }),
      ...(r.level !== undefined ? { level: r.level } : {}),
      ...(r.takeover !== undefined ? { takeover: r.takeover } : {}),
      ...(r.foregroundTaken !== undefined ? { foregroundTaken: r.foregroundTaken } : {}),
    })
    return r
  }

  const startedAt = clock.now()
  const timeoutMs = Number.isFinite(request.timeoutMs) && request.timeoutMs > 0 ? request.timeoutMs : NATIVE_DIALOG_DEFAULT_TIMEOUT_MS
  const deadline = startedAt + timeoutMs
  // ---------- Stage 1: preflight ----------
  if (kind !== 'open-picker' && kind !== 'folder-picker' && kind !== 'save-picker') {
    return refuse('invalid_request', 'unknown picker kind ' + String(kind), { actionSent: false })
  }
  const rawPid = request.ownerPid
  if (typeof rawPid !== 'number' || !Number.isInteger(rawPid) || rawPid <= 0) {
    return refuse('dialog_not_owned', 'the owner browser PID is unknown; refusing to touch any dialog (a dialog without a proven owner is never driven)', { actionSent: false })
  }
  const ownerPid = rawPid
  let ownedCache: Set<number> | null = null
  let ownedLoad: Promise<Set<number>> | null = null
  const startOwnedLoad = (): Promise<Set<number>> => {
    if (ownedCache !== null) return Promise.resolve(ownedCache)
    if (ownedLoad === null) {
      ownedLoad = (async () => {
        let extra: readonly number[] = []
        try { extra = typeof ports.ownedPids === 'function' ? await ports.ownedPids(ownerPid) : [] } catch { extra = [] }
        ownedCache = new Set<number>([ownerPid, ...extra])
        return ownedCache
      })()
    }
    return ownedLoad
  }
  const owned = (candidate: number | null): boolean => {
    if (candidate === null) return false
    if (candidate === ownerPid) return true
    return ownedCache !== null && ownedCache.has(candidate)
  }
  const paths = Array.isArray(request.paths) ? request.paths.map((p) => (typeof p === 'string' ? p.trim() : '')) : []
  if (paths.length === 0 || paths.some((p) => p === '')) {
    return refuse('invalid_path', 'paths must be a non-empty list of absolute path strings', { actionSent: false })
  }
  if ((kind === 'folder-picker' || kind === 'save-picker') && paths.length !== 1) {
    return refuse('invalid_request', kind + ' takes exactly one path', { actionSent: false })
  }
  for (let i = 0; i < paths.length; i++) {
    if (!isAbsolute(paths[i])) {
      return refuse('invalid_path', 'path[' + i + '] is relative; pass an absolute path from the caller (path length ' + pathLength(paths[i]) + ')', { actionSent: false })
    }
  }
  const trigger = request.trigger && request.trigger.via !== 'none' ? request.trigger : undefined
  if (request.alreadyOpen === true && trigger) {
    return refuse('invalid_request', 'alreadyOpen:true cannot be combined with triggerSelector/triggerScript', { actionSent: false })
  }
  if (request.alreadyOpen !== true) {
    if (!trigger) return refuse('invalid_request', 'provide triggerSelector, triggerScript, or alreadyOpen:true', { actionSent: false })
    if (trigger.via === 'selector' && !trigger.selector.trim()) return refuse('invalid_request', 'triggerSelector is empty', { actionSent: false })
    if (trigger.via === 'script' && !trigger.script.trim()) return refuse('invalid_request', 'triggerScript is empty', { actionSent: false })
  }
  if (request.overwrite === true && kind !== 'save-picker') {
    return refuse('invalid_request', 'overwrite:true only applies to save-picker', { actionSent: false })
  }
  if (typeof support.precheck === 'function') {
    let pre: ReturnType<NonNullable<NativeDialogSupportPort['precheck']>>
    try {
      pre = support.precheck(ports.allowSystemInput === true ? [...NATIVE_DIALOG_TOOL_BATCH, 'wpm_mouse'] : NATIVE_DIALOG_TOOL_BATCH)
    } catch (err) {
      pre = { ok: false, refusal: 'support_failed', text: String((err as Error)?.message ?? err) }
    }
    if (!pre.ok) {
      const preRef = pre as { ok: false; refusal?: string; tool?: string; text?: string }
      const code = mapSupportReply({ ok: false, tool: 'precheck', refusal: preRef.refusal, text: preRef.text }, 'desktop_policy')
      return refuse(code, 'batch precheck refused before any spawn or UI action: ' + String(preRef.text ?? preRef.refusal ?? '').slice(0, 200), { actionSent: false })
    }
  }
  // Filesystem preflight: existence/type and save parent dir.
  const infos: NativeDialogFsInfo[] = []
  for (let i = 0; i < paths.length; i++) {
    const info = await fs.stat(paths[i])
    infos.push(info)
    if (kind === 'open-picker') {
      if (!info.exists) return refuse('invalid_path', 'path[' + i + '] does not exist (name ' + basenameAny(paths[i]) + ')', { actionSent: false })
      if (info.isDirectory) return refuse('invalid_path', 'path[' + i + '] is a directory; use folder-picker for folders', { actionSent: false })
      if (!info.isFile) return refuse('invalid_path', 'path[' + i + '] is neither a regular file nor a directory', { actionSent: false })
    } else if (kind === 'folder-picker') {
      if (!info.exists) return refuse('invalid_path', 'folder path does not exist (name ' + basenameAny(paths[i]) + ')', { actionSent: false })
      if (!info.isDirectory) return refuse('invalid_path', 'folder-picker needs a directory path; a file was given (name ' + basenameAny(paths[i]) + ')', { actionSent: false })
    } else {
      if (info.exists && info.isDirectory) return refuse('invalid_path', 'save target is a directory; give a file path', { actionSent: false })
      if (info.exists && !info.isFile) return refuse('invalid_path', 'save target exists and is not a regular file', { actionSent: false })
      const parent = await fs.stat(dirname(paths[i]))
      if (!parent.exists || !parent.isDirectory) {
        return refuse('invalid_path', 'save target parent directory does not exist or is not a directory', { actionSent: false })
      }
    }
  }
  const existedBeforeInfo = kind === 'save-picker' && infos[0]?.exists ? infos[0] : null
  const filenameText =
    kind === 'open-picker' && paths.length > 1 ? paths.map((p) => '"' + p + '"').join(' ') : paths[0]
  // Baseline windows BEFORE arming: needed to tell "new" from an unrelated already-open window.
  const baselineReply = await sc('wpm_windows', {})
  if (!baselineReply.ok) {
    const code = mapSupportReply(baselineReply, 'desktop_unavailable')
    return refuse(code, 'could not list windows before arming the picker: ' + supportDetail(baselineReply), { actionSent: false })
  }
  const baselineRows = parseWindows(baselineReply.data)
  const baseline = new Set(baselineRows.map(hwndOf).filter((h) => h !== ''))
  // Opt-in L1: activate the owner browser before arming so Windows opens the modal picker foreground.
  if (ports.allowSystemInput === true && request.alreadyOpen !== true) {
    const ownerMain = baselineRows.find((r) => pidOf(r) === ownerPid && hwndOf(r) !== '' && String(r.className ?? r.class ?? '') !== '#32770')
    if (ownerMain) {
      const mainHwnd = hwndOf(ownerMain)
      await sc('wpm_window', { hwnd: mainHwnd, op: 'minimize' }); await clock.sleep(120)
      await sc('wpm_window', { hwnd: mainHwnd, op: 'restore' }); await clock.sleep(200)
    }
  }
  // ---------- Stage 2: arm the page-side promise (do NOT await its final result) ----------
  const armInput: NativeDialogArmInput = {
    id,
    kind,
    trigger: request.alreadyOpen === true ? { via: 'none' } : (trigger as NativeDialogArmInput['trigger']),
    alreadyOpen: request.alreadyOpen === true,
  }
  let armed: { ok: boolean; error?: string }
  try {
    armed = await page.arm(armInput)
  } catch (err) {
    armed = { ok: false, error: String((err as Error)?.message ?? err) }
  }
  if (!armed || armed.ok !== true) {
    try { await page.finish?.(id) } catch { /* ignore */ }
    return refuse('page_rejected', 'the page could not arm/trigger the picker: ' + String(armed?.error ?? 'unknown'), { actionSent: false })
  }
  // Start the browser child-process lookup right after arming, without awaiting it. PowerShell's
  // process snapshot (~1s) overlaps the WPM window polling instead of consuming the page's 5s user
  // activation before we even start polling. Only a candidate window needs the promise awaited.
  void startOwnedLoad()
  // ---------- Stage 3: recognise the owned dialog window ----------
  let chosen: PlannedCandidate | null = null
  let lastPlanFailure: ReturnType<typeof planNativeDialog> & { ok: false } | null = null
  let lastPlanHwnd = ''
  let sawOwnedCandidate = false
  for (;;) {
    const winReply = await sc('wpm_windows', {})
    if (!winReply.ok) {
      try { await page.finish?.(id) } catch { /* ignore */ }
      return refuse(mapSupportReply(winReply, 'desktop_unavailable'), 'could not list windows while waiting for the picker: ' + supportDetail(winReply), { actionSent: true, pid: ownerPid })
    }
    const rows = parseWindows(winReply.data)
    const seen = new Set<string>()
    const baseRows: WindowRow[] = []
    for (const row of rows) {
      const h = hwndOf(row)
      if (h === '' || seen.has(h)) continue
      seen.add(h)
      if (request.alreadyOpen !== true && baseline.has(h)) continue
      baseRows.push(row)
    }
    // Only expand the browser's child-process pids when a new candidate window actually exists;
    // while waiting quietly this must not spawn PowerShell on every 200ms poll.
    const candRows: WindowRow[] = []
    if (baseRows.length > 0) {
      ownedCache = await startOwnedLoad()
      for (const row of baseRows) if (owned(pidOf(row))) candRows.push(row)
    }
    const plausible: PlannedCandidate[] = []
    let hardFail: { refusal: ReturnType<typeof planNativeDialog> & { ok: false }; hwnd: string } | null = null
    for (const row of candRows) {
      const h = hwndOf(row)
      const snap = await sc('wpm_snapshot', { hwnd: h, maxElements: 300, interactableOnly: false })
      if (!snap.ok) continue
      const planned = planNativeDialog(snap.data, kind)
      if (planned.ok) {
        plausible.push({ hwnd: h, data: snap.data, plan: planned.plan })
      } else {
        lastPlanFailure = planned
        lastPlanHwnd = h
        if (planned.code === 'control_ambiguous' || planned.code === 'control_disabled') {
          hardFail = { refusal: planned, hwnd: h }
          break
        }
      }
    }
    if (candRows.length > 0) sawOwnedCandidate = true
    if (plausible.length > 1) {
      try { await page.finish?.(id) } catch { /* ignore */ }
      return refuse(
        'dialog_not_owned',
        plausible.length + ' new/already-open candidate picker windows are owned by pid ' + ownerPid + ' and match this kind (' + plausible.map((p) => p.hwnd).join(', ') + '); refusing to pick one',
        { actionSent: false, pid: ownerPid },
      )
    }
    if (plausible.length === 1) {
      chosen = plausible[0]
      break
    }
    if (hardFail) {
      try { await page.finish?.(id) } catch { /* ignore */ }
      return refuse(hardFail.refusal.code, hardFail.refusal.text, { hwnd: hardFail.hwnd, pid: ownerPid, actionSent: false })
    }
    if (clock.now() >= deadline) {
      try { await page.finish?.(id) } catch { /* ignore */ }
      if (sawOwnedCandidate && lastPlanFailure) {
        return refuse(lastPlanFailure.code, 'the owned window did not offer a usable plan: ' + lastPlanFailure.text, { hwnd: lastPlanHwnd, pid: ownerPid, actionSent: true })
      }
      return refuse('timeout', 'no owned ' + (request.alreadyOpen === true ? 'already-open ' : 'new ') + 'picker window for pid ' + ownerPid + ' was planned within ' + timeoutMs + 'ms', { actionSent: true, pid: ownerPid })
    }
    await clock.sleep(Math.min(pollMs, Math.max(1, deadline - clock.now())))
  }

  const hwnd = chosen.hwnd
  const plan = chosen.plan
  const pid = ownerPid
  // Windows 11's modern picker (Chromium's UtilWin utility process) exposes controls as UIA Pane
  // elements with an empty patterns list. Label actions cannot resolve a pattern there. WPM's
  // message tier can still type and click the classic child controls: type without label (the
  // write lands before WPM 0.40's readback raises its masked-key error, so the fresh snapshot
  // Name is the readback), and minimising/restoring the owned dialog brings it to the foreground
  // before a point click through the message door. Standard dialogs with patterns keep the
  // original label path untouched.
  const patternless = (ref: NativeControlRef): boolean => Array.isArray(ref.patterns) && ref.patterns.length === 0

  const foreground = async (targetHwnd: string): Promise<NativeDialogSupportReply> => {
    const min = await sc('wpm_window', { hwnd: targetHwnd, op: 'minimize' })
    if (!min.ok) return min
    await clock.sleep(Math.min(pollMs, 30))
    const rest = await sc('wpm_window', { hwnd: targetHwnd, op: 'restore' })
    if (rest.ok) await clock.sleep(Math.min(pollMs, 30))
    return rest
  }

  const clickRef = async (targetHwnd: string, ref: NativeControlRef): Promise<NativeDialogSupportReply> => {
    const pt = middleOf(ref)
    if (!pt) return { ok: false, tool: 'wpm_click', refusal: 'control_not_found', text: 'no usable rect for control label ' + ref.label }
    if (patternless(ref)) {
      const fg = await foreground(targetHwnd)
      if (!fg.ok) return fg
      if (ports.allowSystemInput === true) {
        // One atomic WPM click (down+up in one takeover); never split across calls.
        const clickedL1 = await sc('wpm_mouse', { hwnd: targetHwnd, x: pt.x, y: pt.y, mouseButton: 'left', direction: 'click', takeover: true, forceUserActive: true })
        if (clickedL1.ok) steps[steps.length - 1].detail = `target=${ref.name} x=${pt.x} y=${pt.y} direction=click`
        return clickedL1
      }
      return sc('wpm_click', { hwnd: targetHwnd, x: pt.x, y: pt.y, ...(process.env.BCDP_WPM_POST_CLICK === '1' ? { postClick: true } : {}) })
    }
    return sc('wpm_click', { hwnd: targetHwnd, x: pt.x, y: pt.y, label: ref.label, snapId: ref.snapId })
  }

  const windowsNow = async (): Promise<WindowRow[] | null> => {
    const w = await sc('wpm_windows', {})
    return w.ok ? parseWindows(w.data) : null
  }
  /** Best-effort safe cancel: answer any overwrite-confirm layer with No, then cancel the main dialog. */
  const tryCancel = async (targetHwnd: string): Promise<boolean> => {
    const rows = await windowsNow()
    if (rows) {
      for (const row of rows) {
        const h = hwndOf(row)
        if (h === '' || !owned(pidOf(row))) continue
        const snap = await sc('wpm_snapshot', { hwnd: h, maxElements: 300, interactableOnly: false })
        if (!snap.ok) continue
        const ov = planOverwriteConfirm(snap.data)
        if (ov.ok && ov.plan.cancel) {
          await clickRef(h, ov.plan.cancel)
          await clock.sleep(Math.min(pollMs, 100))
        }
      }
    }
    const snapMain = await sc('wpm_snapshot', { hwnd: targetHwnd, maxElements: 300, interactableOnly: false })
    if (snapMain.ok) {
      const planned = planNativeDialog(snapMain.data, kind)
      if (planned.ok && planned.plan.cancel) {
        await clickRef(targetHwnd, planned.plan.cancel)
        await clock.sleep(Math.min(pollMs, 100))
      }
    }
    const after = await windowsNow()
    if (!after) return false
    return !after.some((r) => hwndOf(r) === targetHwnd)
  }

  const failAfterClaim = async (code: NativeDialogCode, detail: string, extra: Record<string, unknown> = {}) => {
    const closed = await tryCancel(hwnd)
    if (closed) {
      return refuse(code, detail, {
        hwnd,
        pid,
        actionSent: true,
        evidence: { dialogClosed: true, page: { verified: false, reason: 'operation failed before proof: ' + code } },
        ...extra,
      })
    }
    return refuse('dialog_left_open', 'operation failed (' + code + ': ' + detail + ') and the dialog could not be cancelled; hwnd ' + hwnd, {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: false, page: { verified: false, reason: 'dialog left open after ' + code } },
      ...extra,
    })
  }
  // ---------- Stage 4: type -> readback -> click ----------
  const fieldPt = middleOf(plan.field)
  if (!fieldPt || !middleOf(plan.primary)) {
    return failAfterClaim('control_not_found', 'the planned field/primary control has no usable rect for a label+coordinate click')
  }
  let activePlan: NativeDialogPlan = plan
  let readBack: unknown = null
  if (!patternless(plan.field)) {
    const typed = await sc('wpm_type', {
      hwnd,
      label: plan.field.label,
      snapId: plan.field.snapId,
      text: filenameText,
      replace: true,
    })
    if (!typed.ok) {
      return failAfterClaim(mapSupportReply(typed, 'not_verified'), 'wpm_type refused the filename field: ' + supportDetail(typed))
    }
    const got = await sc('wpm_get', { hwnd, label: plan.field.label, snapId: plan.field.snapId, property: 'value' })
    if (!got.ok) {
      return failAfterClaim('not_verified', 'could not read the filename field back: ' + supportDetail(got))
    }
    readBack = readValueOf(got.data)
  } else {
    // Pattern-less modern Pane: message-door write. WPM 0.40 returns action_failed AFTER the write
    // because its message readback accesses a missing StrictMode property; any other failure is real.
    const typed = await sc('wpm_type', { hwnd, text: filenameText, replace: true })
    if (!typed.ok && !/masked/i.test(supportDetail(typed))) {
      return failAfterClaim(mapSupportReply(typed, 'not_verified'), 'message-door wpm_type refused the filename field: ' + supportDetail(typed))
    }
    const snapAfter = await sc('wpm_snapshot', { hwnd, maxElements: 300, interactableOnly: false })
    if (!snapAfter.ok) {
      return failAfterClaim('not_verified', 'could not snapshot the filename field after message-door wpm_type: ' + supportDetail(snapAfter))
    }
    const plannedAfter = planNativeDialog(snapAfter.data, kind)
    if (!plannedAfter.ok) {
      return failAfterClaim('not_verified', 'the filename field could not be planned for readback after message-door wpm_type: ' + plannedAfter.text)
    }
    activePlan = plannedAfter.plan
    const names = readSnapshot(snapAfter.data).elements
      .filter((e) => ['pane', 'edit', 'document'].includes(String(e.controlType ?? '').trim().toLowerCase()))
      .map((e) => String(e.name ?? '').trim())
    readBack = names.includes(filenameText) ? filenameText : null
  }
  if (readBack === null || readBack === undefined) {
    return failAfterClaim('not_verified', 'the filename field exposed no readable value after wpm_type (readback unavailable)')
  }
  if (String(readBack) !== filenameText) {
    return failAfterClaim('not_verified', 'readback mismatch: the filename field holds different text than was written')
  }
  const primaryPt = middleOf(activePlan.primary)
  if (!primaryPt) {
    return failAfterClaim('control_not_found', 'the planned primary control has no usable rect after readback')
  }
  let clicked: NativeDialogSupportReply
  clicked = await clickRef(hwnd, activePlan.primary)
  if (!clicked.ok) {
    return failAfterClaim(mapSupportReply(clicked, 'not_verified'), 'clicking the primary button was refused: ' + supportDetail(clicked))
  }
  // ---------- Stage 5a: wait for dialog close, handling overwrite confirmation ----------
  let dialogClosed = false
  let confirmHwnd = ''
  let overwriteGuard: 'none' | 'handled' | 'cancelled' = 'none'
  for (;;) {
    const rows = await windowsNow()
    if (!rows) {
      return failAfterClaim('not_verified', 'could not list windows while waiting for the dialog to close')
    }
    const mainStill = rows.some((r) => hwndOf(r) === hwnd)
    if (kind === 'save-picker' && overwriteGuard === 'none' && mainStill) {
      for (const row of rows) {
        const h = hwndOf(row)
        if (h === '' || h === hwnd || !owned(pidOf(row)) || baseline.has(h)) continue
        const snap = await sc('wpm_snapshot', { hwnd: h, maxElements: 100, interactableOnly: false })
        if (!snap.ok) continue
        const ov = planOverwriteConfirm(snap.data)
        if (!ov.ok) continue
        confirmHwnd = h
        if (request.overwrite === true) {
          if (!middleOf(ov.plan.confirm)) return failAfterClaim('control_not_found', 'the overwrite confirmation button has no usable rect')
          const c = await clickRef(h, ov.plan.confirm)
          if (!c.ok) return failAfterClaim(mapSupportReply(c, 'not_verified'), 'clicking the overwrite confirmation was refused: ' + supportDetail(c))
          overwriteGuard = 'handled'
        } else {
          const noRef = ov.plan.cancel
          if (!noRef) return failAfterClaim('would_overwrite', 'overwrite was not allowed and the confirmation layer offered no usable No/cancel button')
          if (!middleOf(noRef)) return failAfterClaim('would_overwrite', 'overwrite was not allowed and the confirmation No/cancel button has no usable rect')
          const c = await clickRef(h, noRef)
          if (!c.ok) return failAfterClaim('would_overwrite', 'overwrite was not allowed and clicking the confirmation No/cancel was refused: ' + supportDetail(c))
          overwriteGuard = 'cancelled'
          // The main Save dialog stays open after answering No: cancel it safely via a fresh snapshot.
          const snapMain = await sc('wpm_snapshot', { hwnd, maxElements: 300, interactableOnly: false })
          if (snapMain.ok) {
            const pm = planNativeDialog(snapMain.data, kind)
            if (pm.ok && pm.plan.cancel) await clickRef(hwnd, pm.plan.cancel)
          }
        }
        break
      }
    }
    const mainGone = !rows.some((r) => hwndOf(r) === hwnd)
    const confirmGone = confirmHwnd === '' || !rows.some((r) => hwndOf(r) === confirmHwnd)
    if (mainGone && confirmGone) {
      dialogClosed = true
      break
    }
    if (clock.now() >= deadline) break
    await clock.sleep(Math.min(pollMs, Math.max(1, deadline - clock.now())))
  }

  if (!dialogClosed) {
    const closed = await tryCancel(hwnd)
    if (!closed) {
      return refuse('dialog_left_open', 'the dialog was still open after ' + timeoutMs + 'ms and a safe cancel did not close it; hwnd ' + hwnd, {
        hwnd,
        pid,
        actionSent: true,
        evidence: { dialogClosed: false, page: { verified: false, reason: 'dialog left open' } },
      })
    }
    if (overwriteGuard === 'cancelled') {
      return refuse('would_overwrite', 'target already exists and overwrite was false; the confirmation was answered No and the dialog cancelled; the original file was not changed', {
        hwnd,
        pid,
        actionSent: true,
        evidence: { dialogClosed: true, page: { verified: false, reason: 'cancelled by overwrite guard' } },
      })
    }
    return refuse('timeout', 'the dialog did not close within ' + timeoutMs + 'ms; it was cancelled safely', {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: true, page: { verified: false, reason: 'timeout; dialog cancelled' } },
    })
  }
  if (overwriteGuard === 'cancelled') {
    return refuse('would_overwrite', 'target already exists and overwrite was false; the confirmation was answered No and the dialog cancelled; the original file was not changed', {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: true, page: { verified: false, reason: 'cancelled by overwrite guard' } },
    })
  }
  // ---------- Stage 5b: page settlement + on-disk proof ----------
  let settlement: NativeDialogSettlement
  try {
    settlement = await page.settle({ id, kind })
  } catch {
    settlement = { state: 'missing' }
  }
  while (settlement.state === 'pending' && clock.now() < deadline) {
    await clock.sleep(Math.min(pollMs, Math.max(1, deadline - clock.now())))
    try {
      settlement = await page.settle({ id, kind })
    } catch {
      settlement = { state: 'missing' }
    }
  }
  if (settlement.state === 'rejected') {
    const errName = String(settlement.error?.name ?? '')
    const errMsg = String(settlement.error?.message ?? '')
    const cancelled = /abort|cancel/i.test(errName + ' ' + errMsg)
    try { await page.finish?.(id) } catch { /* ignore */ }
    return refuse(cancelled ? 'cancelled' : 'page_rejected', cancelled ? 'the picker was cancelled in the page (' + (errName || 'AbortError') + ')' : 'the page promise rejected: ' + errMsg.slice(0, 160), {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: true, page: { verified: false, reason: cancelled ? 'cancelled' : 'rejected' } },
    })
  }
  if (settlement.state === 'missing') {
    try { await page.finish?.(id) } catch { /* ignore */ }
    return refuse('not_verified', 'the dialog closed but the page had no settlement record for this operation', {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: true, page: { verified: false, reason: 'no page settlement record' } },
    })
  }
  if (settlement.state === 'pending') {
    try { await page.finish?.(id) } catch { /* ignore */ }
    return refuse('timeout', 'the dialog closed but the page promise was still pending after ' + timeoutMs + 'ms; a late result is not reused for this id', {
      hwnd,
      pid,
      actionSent: true,
      evidence: { dialogClosed: true, page: { verified: false, reason: 'page promise still pending' } },
    })
  }
  const pageProof = buildPageProof(kind, paths, infos, settlement.detail)
  let disk: NativeDialogDiskProof | undefined
  if (kind === 'save-picker') {
    const target = paths[0]
    const after = await fs.stat(target)
    const existedBefore = existedBeforeInfo !== null
    let verified = false
    let reason: string | undefined
    if (!after.exists) reason = 'target file does not exist after save'
    else if (!after.isFile) reason = 'target is not a regular file'
    else if (!existedBefore) verified = true
    else if (request.overwrite === true) {
      const changed = after.size !== existedBeforeInfo!.size || after.mtimeMs !== existedBeforeInfo!.mtimeMs
      verified = changed
      if (!changed) reason = 'target unchanged after overwrite (size and mtime identical)'
    } else reason = 'target existed before and overwrite was false'
    disk = {
      name: basenameAny(target),
      pathLength: pathLength(target),
      existedBefore,
      existsAfter: after.exists,
      verified,
      ...(Number.isFinite(after.size) ? { size: after.size } : {}),
      ...(Number.isFinite(after.mtimeMs) ? { mtimeMs: after.mtimeMs } : {}),
      ...(existedBefore && verified ? { replaced: true } : {}),
      ...(reason ? { reason } : {}),
    }
  }
  try { await page.finish?.(id) } catch { /* ignore */ }
  return finalizeNativeDialog({
    operationId: id,
    kind,
    hwnd,
    pid,
    steps: [...steps],
    dialogClosed: true,
    page: pageProof,
    ...(disk ? { disk } : {}),
  })
}
// ---------------------------------------------------------------------------
// Compatibility facade. The old four-move generic runner remains only for the
// permission bubble (an element inside the browser's own window, answered by a
// UIA label click -- no raw keys). File dialogs now go through runNativeDialog.
// ---------------------------------------------------------------------------
export const DIALOG_UNKNOWN = 'dialog_unknown'
export const DIALOG_TRIGGER_FAILED = 'dialog_trigger_failed'
export const DIALOG_NOT_FOUND = 'dialog_not_found'
export const DIALOG_STEP_MISSING = 'dialog_step_missing'
export const DIALOG_UNVERIFIED = 'dialog_unverified'

export interface DialogPage {
  evaluate(script: string): Promise<unknown>
}

export interface DialogSupport {
  call(call: { tool: string; args?: Record<string, unknown> }): Promise<{
    ok: boolean
    tool: string
    refusal?: string
    text?: string
    data?: unknown
  }>
}
export interface DialogRunOptions {
  value?: string
  accept?: string
  waitMs?: number
  pollMs?: number
  sleep?: (ms: number) => Promise<void>
}
export interface DialogStepResult {
  tool: string
  ok: boolean
  refusal?: string
}
export interface DialogRunResult {
  ok: boolean
  scenario: string
  via: 'support'
  refusal?: string
  text: string
  hwnd?: string
  detectedBy?: 'window-title' | 'element-text'
  steps: DialogStepResult[]
  verify?: unknown
}
const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
function labelsOf(data: unknown): Array<{ label?: string; name?: string }> {
  const d = data as { elements?: unknown; result?: { elements?: unknown } } | null
  const list = Array.isArray(d?.elements) ? d.elements : Array.isArray(d?.result?.elements) ? d!.result!.elements : []
  return (list as unknown[]).filter((e): e is { label?: string; name?: string } => !!e && typeof e === 'object')
}
async function runPermissionBubble(
  recipe: DialogRecipe,
  page: DialogPage,
  support: DialogSupport,
  options: DialogRunOptions,
): Promise<DialogRunResult> {
  const base: DialogRunResult = { ok: false, scenario: recipe.id, via: 'support', text: '', steps: [] }
  const sleep = options.sleep ?? realSleep
  const waitMs = options.waitMs ?? recipe.waitMs
  const pollMs = options.pollMs ?? 250
  try {
    const trig = (await page.evaluate(recipe.trigger)) as { ok?: boolean; why?: string } | null
    if (trig && trig.ok === false) {
      return { ...base, refusal: DIALOG_TRIGGER_FAILED, text: DIALOG_TRIGGER_FAILED + ': ' + (trig.why ?? 'the page refused to raise it') }
    }
  } catch (err) {
    return { ...base, refusal: DIALOG_TRIGGER_FAILED, text: DIALOG_TRIGGER_FAILED + ': the page could not raise the dialog (' + String((err as Error)?.message ?? err) + ')' }
  }
  const deadline = Date.now() + waitMs
  let found: { hwnd: string; label: string } | null = null
  for (;;) {
    const list = await support.call({ tool: 'wpm_windows', args: {} })
    if (list.ok) {
      const d = list.data as { windows?: Array<{ hwnd?: string }>; result?: { windows?: Array<{ hwnd?: string }> } } | null
      const rows = Array.isArray(d?.windows) ? d.windows : Array.isArray(d?.result?.windows) ? d!.result!.windows : []
      for (const host of rows.slice(0, 6)) {
        if (!host.hwnd) continue
        const snap = await support.call({ tool: 'wpm_snapshot', args: { hwnd: String(host.hwnd) } })
        if (!snap.ok) continue
        const hit = labelsOf(snap.data).find((e) => recipe.detect.pattern.test(String(e.label ?? e.name ?? '')))
        if (hit) {
          found = { hwnd: String(host.hwnd), label: String(hit.label ?? hit.name ?? '') }
          break
        }
      }
    }
    if (found) break
    if (Date.now() >= deadline) return { ...base, refusal: DIALOG_NOT_FOUND, text: DIALOG_NOT_FOUND + ': no window matched ' + String(recipe.detect.pattern) + ' within ' + waitMs + 'ms' }
    await sleep(pollMs)
  }
  const steps: DialogStepResult[] = []
  for (const step of recipe.steps) {
    const args: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(step.args)) {
      if (typeof v === 'string' && v.startsWith('$')) {
        const name = v.slice(1)
        const filled = name === 'hwnd' ? found.hwnd : name === 'label' ? found.label : (options as Record<string, unknown>)[name]
        if (filled === undefined || filled === '') {
          return { ...base, refusal: DIALOG_STEP_MISSING, hwnd: found.hwnd, detectedBy: 'element-text', steps, text: DIALOG_STEP_MISSING + ': ' + step.tool + ' needs ' + name }
        }
        args[k] = filled
      } else args[k] = v
    }
    const out = await support.call({ tool: step.tool, args })
    steps.push({ tool: step.tool, ok: out.ok, ...(out.refusal ? { refusal: out.refusal } : {}) })
    if (!out.ok) {
      return { ...base, refusal: out.refusal ?? 'support_failed', hwnd: found.hwnd, detectedBy: 'element-text', steps, text: String(out.text ?? 'refused') }
    }
  }
  let verify: unknown
  try {
    verify = await page.evaluate(recipe.verify)
  } catch (err) {
    verify = { ok: false, why: String((err as Error)?.message ?? err) }
  }
  const verdict = verify as { ok?: boolean; why?: string } | null
  if (!verdict || verdict.ok !== true) {
    return { ...base, refusal: DIALOG_UNVERIFIED, hwnd: found.hwnd, detectedBy: 'element-text', steps, verify, text: DIALOG_UNVERIFIED + ': the desktop steps ran but the page did not confirm the outcome' }
  }
  return { ok: true, scenario: recipe.id, via: 'support', hwnd: found.hwnd, detectedBy: 'element-text', steps, verify, text: recipe.id + ': answered on the desktop side and confirmed by the page.' }
}
/** Compatibility entry point. Only permission-bubble still uses the generic element path. */
export async function runDialogScenario(
  id: string,
  page: DialogPage,
  support: DialogSupport,
  options: DialogRunOptions = {},
): Promise<DialogRunResult> {
  if (id === 'permission-bubble') {
    const recipe = dialogRecipe('permission-bubble')
    if (recipe) return runPermissionBubble(recipe, page, support, options)
  }
  if (id === 'client-certificate') {
    return {
      ok: false,
      scenario: id,
      via: 'support',
      refusal: 'unsupported_scenario',
      text: 'unsupported_scenario: the certificate picker has no safe UIA plan in v1; it is refused instead of injecting raw keys. Hand it to a person.',
      steps: [],
    }
  }
  if (id === 'file-picker' || id === 'open-picker' || id === 'folder-picker' || id === 'save-picker') {
    return {
      ok: false,
      scenario: id,
      via: 'support',
      refusal: 'invalid_request',
      text: 'this scenario is driven by the five-stage host orchestrator (bcdp_space op=dialog with a browser link); runDialogScenario only handles the permission bubble now.',
      steps: [],
    }
  }
  return {
    ok: false,
    scenario: id,
    via: 'support',
    refusal: DIALOG_UNKNOWN,
    text: DIALOG_UNKNOWN + ": no scenario named '" + id + "'. Known: file-picker, client-certificate, permission-bubble, open-picker, folder-picker, save-picker",
    steps: [],
  }
}
// keep imports referenced for the type surface used by callers/tests
export type { NativeDialogKind, NativeDialogRequest }
export { DIALOG_RECIPES, createNativeDialogPagePort }