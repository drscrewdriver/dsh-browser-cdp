// native-dialog-plan.ts -- choose WHICH UIA control to drive, from a snapshot only.
//
// WHY PURE AND METADATA-FIRST. Windows localizes every label (English / Chinese / Japanese / ...),
// but AutomationId + ControlType are the same across locales. So the plan is computed by this pure
// function and tested with localized fixtures: structural metadata decides first, element NAME text
// is only a last-resort fallback, and anything ambiguous or unusable is a refusal (never the first
// match). The runner never guesses a label itself; it executes exactly this plan.
import {
  nativeDialogRefusal,
  type NativeDialogCode,
  type NativeDialogKind,
  type NativeDialogRefusal,
} from './native-dialog-contract.ts'

export type ControlRole = 'filename' | 'primary' | 'cancel' | 'confirm' | 'confirm-cancel'

export interface UiaRect { left?: number; top?: number; right?: number; bottom?: number }

export interface UiaElement {
  label?: unknown
  controlType?: unknown
  name?: unknown
  automationId?: unknown
  enabled?: unknown
  offscreen?: unknown
  rect?: UiaRect
  patterns?: unknown
  value?: unknown
}

export interface NativeControlRef {
  role: ControlRole
  label: number
  controlType: string
  name: string
  automationId: string
  snapId: string
  rect?: UiaRect
  /** Present when the snapshot element listed its UIA patterns; empty = modern pattern-less Pane. */
  patterns?: string[]
}

export interface NativeDialogPlan {
  kind: NativeDialogKind
  snapId: string
  field: NativeControlRef
  primary: NativeControlRef
  cancel: NativeControlRef | null
}

export interface OverwriteConfirmPlan {
  snapId: string
  confirm: NativeControlRef
  cancel: NativeControlRef | null
}

export type Planned<T> = { ok: true; plan: T } | NativeDialogRefusal

interface Normalized {
  snapId: string
  elements: UiaElement[]
}

/** Accept the shapes the support channel can hand over: structuredContent {elements,snapId}, or a wrapper. */
export function readSnapshot(data: unknown): Normalized {
  const d = data as { snapId?: unknown; elements?: unknown; result?: { snapId?: unknown; elements?: unknown } } | null
  const list = Array.isArray(d?.elements)
    ? d!.elements
    : Array.isArray(d?.result?.elements)
      ? d!.result!.elements!
      : []
  const elements = list.filter((e): e is UiaElement => !!e && typeof e === 'object' && !Array.isArray(e))
  const snapIdRaw = typeof d?.snapId === 'string' ? d.snapId : typeof d?.result?.snapId === 'string' ? d.result.snapId : ''
  return { snapId: snapIdRaw, elements }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function typeOf(e: UiaElement): string {
  return text(e.controlType).toLowerCase()
}

function labelOf(e: UiaElement): number | null {
  const n = typeof e.label === 'number' ? e.label : Number(e.label)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** WPM may report booleans or their string form. Only an explicit false/true counts. */
function flagOf(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 1) return true
  if (value === 'false' || value === 0) return false
  return undefined
}

function isUsable(e: UiaElement): boolean {
  return labelOf(e) !== null && typeOf(e) !== '' && flagOf(e.enabled) !== false && flagOf(e.offscreen) !== true
}

function whyUnusable(e: UiaElement): 'disabled' | 'offscreen' {
  if (flagOf(e.enabled) === false) return 'disabled'
  return 'offscreen'
}

function normalizeId(value: unknown): string {
  return text(value).toLowerCase()
}

function refOf(e: UiaElement, role: ControlRole, snapId: string): NativeControlRef {
  return {
    role,
    label: labelOf(e) as number,
    controlType: typeOf(e),
    name: text(e.name),
    automationId: text(e.automationId),
    snapId,
    ...(e.rect && typeof e.rect === 'object' ? { rect: e.rect } : {}),
    ...(Array.isArray(e.patterns) ? { patterns: e.patterns.filter((x): x is string => typeof x === 'string') } : {}),
  }
}

const FIELD_IDS = new Set([
  '1148', '1152', 'filenamecontrolhost', 'filenameedit', 'file-name-edit', 'filename',
  'foldernamecontrolhost', 'foldernameedit', 'foldername', 'foldername-edit',
])
// Windows 11's modern file dialog exposes the filename/folder hosts and the primary/cancel
// commands as UIA `Pane` (their AutomationId still carries 1152 / 1 / 2). Metadata decides;
// accepting Pane only for the structural-id/text roles keeps the planner locale-independent.
const FIELD_TYPES = new Set(['edit', 'document', 'pane'])
const FIELD_NAME = /file\s*name|filename|nom du fichier|dateiname|nombre de archivo|имя файла|파일\s*이름|文件名|檔案名稱|ファイル名|フォルダー名|文件夹名|資料夾名稱|folder\s*name/i

const PRIMARY_TYPES = new Set(['button', 'pane'])
const PRIMARY_IDS = new Set(['1', 'idok', 'buttonopen', 'openbutton', 'buttonsave', 'savebutton', 'buttonok', 'okbutton', 'primarybutton', 'selectfolderbutton', 'buttonselectfolder'])
const PRIMARY_NAME: Record<NativeDialogKind, RegExp> = {
  'open-picker': /^(open|打开|開啟|開く|abrir|ouvrir|öffnen|открыть|열기)(\b|$|\s|\(|（|&)/i,
  'folder-picker': /^(select folder|select|choose|ok|确定|確定|选择文件夹|選擇資料夾|フォルダーの選択|フォルダを選択|폴더 선택|선택|abrir|ouvrir|öffnen|открыть)(\b|$|\s|\(|（|&)/i,
  'save-picker': /^(save|保存|儲存|存储|另存为|另存為|上書き保存|保存する|guardar?|enregistrer|speichern|сохранить|저장)(\b|$|\s|\(|（|&)/i,
}
const CANCEL_IDS = new Set(['2', 'idcancel', 'buttoncancel', 'cancelbutton'])
const CANCEL_NAME = /^(cancel|取消|キャンセル|취소|annuler|abbrechen|cancelar|отмена)(\b|$|\s|\(|（|&)/i

const CONFIRM_IDS = new Set(['6', 'idyes', 'yes', 'yesbutton', 'buttonyes', 'confirm'])
const CONFIRM_NAME = /^(yes|是|はい|예|sí|si|oui|ja|да)(\b|$|\s|\(|（|&)/i
const CONFIRM_CANCEL_IDS = new Set(['7', 'idno', 'no', 'nobutton', 'buttonno', 'cancel'])
const CONFIRM_CANCEL_NAME = /^(no|否|いいえ|아니요|non|nein)(\b|$|\s|\(|（|&)/i

interface Choice {
  kinds: ReadonlySet<string>
  ids: ReadonlySet<string>
  name: RegExp
  optional: boolean
}

/** One role, strict resolution: structural match wins; text is the fallback; >1 is ambiguous. */
function choose(role: ControlRole, snap: Normalized, choice: Choice): { ok: true; ref: NativeControlRef | null } | NativeDialogRefusal {
  const typed = snap.elements.filter((e) => choice.kinds.has(typeOf(e)) && labelOf(e) !== null)
  const strong = typed.filter((e) => choice.ids.has(normalizeId(e.automationId)))
  let candidates: UiaElement[]
  let by: 'metadata' | 'text'
  if (strong.length > 0) {
    candidates = strong
    by = 'metadata'
  } else {
    candidates = typed.filter((e) => choice.name.test(text(e.name)))
    by = 'text'
  }
  if (candidates.length === 0) {
    if (choice.optional) return { ok: true, ref: null }
    return nativeDialogRefusal('control_not_found', 'no ' + role + ' control found in the snapshot (' + by + ' match; no guessing from coordinates)', {})
  }
  // Win11's modern dialog exposes the same physical edit/button through nested or repeated UIA
  // proxy Panes (identical AutomationId + name + overlapping rects). That is one control seen
  // several times, not two choices; keep the innermost rectangle. Different names or rects stay
  // ambiguous and are refused below.
  if (candidates.length > 1) {
    const first = candidates[0]
    const sameId = normalizeId(first.automationId)
    const sameName = text(first.name)
    const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
    const overlap = (a: UiaRect | undefined, b: UiaRect | undefined): boolean =>
      !!a && !!b && num(a.left) && num(a.right) && num(a.top) && num(a.bottom) && num(b.left) && num(b.right) && num(b.top) && num(b.bottom) &&
      Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
    const sameNameOrOneEmpty = candidates.every((e) => text(e.name) === sameName) || candidates.some((e) => text(e.name) === '')
    if (sameId !== '' && candidates.every((e) => normalizeId(e.automationId) === sameId && overlap(e.rect, first.rect)) && sameNameOrOneEmpty) {
      const area = (r: UiaRect | undefined): number => (r && num(r.left) && num(r.right) && num(r.top) && num(r.bottom) ? Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top) : Number.MAX_SAFE_INTEGER)
      candidates = [candidates.reduce((best, e) => (area(e.rect) < area(best.rect) ? e : best), candidates[0])]
    }
  }
  if (candidates.length > 1) {
    const labels = candidates.map((e) => String(labelOf(e))).join(', ')
    return nativeDialogRefusal('control_ambiguous', candidates.length + ' ' + role + ' candidates match by ' + by + ' (labels ' + labels + '); refusing to pick one', {})
  }
  const only = candidates[0]
  if (!isUsable(only)) {
    const why = whyUnusable(only)
    if (choice.optional) return { ok: true, ref: null }
    return nativeDialogRefusal('control_disabled', 'the ' + role + ' control (label ' + labelOf(only) + ') is ' + why + '; nothing was sent', {})
  }
  return { ok: true, ref: refOf(only, role, snap.snapId) }
}

/**
 * Plan the main dialog frame. `kind` selects the localized fallback vocabulary for the primary
 * button; open/save/folder share the filename-style field and cancel roles.
 */
export function planNativeDialog(snapshot: unknown, kind: NativeDialogKind): Planned<NativeDialogPlan> {
  const snap = readSnapshot(snapshot)
  const field = choose('filename', snap, { kinds: FIELD_TYPES, ids: FIELD_IDS, name: FIELD_NAME, optional: false })
  if (!field.ok) return field
  const primary = choose('primary', snap, { kinds: PRIMARY_TYPES, ids: PRIMARY_IDS, name: PRIMARY_NAME[kind], optional: false })
  if (!primary.ok) return primary
  const cancel = choose('cancel', snap, { kinds: PRIMARY_TYPES, ids: CANCEL_IDS, name: CANCEL_NAME, optional: true })
  if (!cancel.ok) return cancel
  return {
    ok: true,
    plan: { kind, snapId: snap.snapId, field: field.ref!, primary: primary.ref!, cancel: cancel.ref },
  }
}

/**
 * Plan the overwrite-confirmation layer that appears after pressing Save on an existing target.
 * Confirm is the Yes/是/はい/예 button; cancel is No/否/... (optional for planning, required to refuse
 * safely). Same metadata-first rule as the main dialog.
 */
export function planOverwriteConfirm(snapshot: unknown): Planned<OverwriteConfirmPlan> {
  const snap = readSnapshot(snapshot)
  const confirm = choose('confirm', snap, { kinds: PRIMARY_TYPES, ids: CONFIRM_IDS, name: CONFIRM_NAME, optional: false })
  if (!confirm.ok) return confirm
  const cancel = choose('confirm-cancel', snap, { kinds: PRIMARY_TYPES, ids: CONFIRM_CANCEL_IDS, name: CONFIRM_CANCEL_NAME, optional: true })
  if (!cancel.ok) return cancel
  return { ok: true, plan: { snapId: snap.snapId, confirm: confirm.ref!, cancel: cancel.ref } }
}

/** True when the frame looks like an overwrite confirmation (has a Yes/confirm control). */
export function looksLikeOverwriteConfirm(snapshot: unknown): boolean {
  const plan = planOverwriteConfirm(snapshot)
  return plan.ok
}

/** A refusal code for a plan failure, re-exported so callers need one import. */
export function isPlanRefusal(code: string): code is NativeDialogCode {
  return code === 'control_ambiguous' || code === 'control_not_found' || code === 'control_disabled'
}
