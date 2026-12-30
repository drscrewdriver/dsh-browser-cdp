// native-dialog-contract.ts -- the vocabulary of the O-layer file-dialog bridge.
//
// WHY A SEPARATE MODULE. The runner, the UIA planner and the tool wrapper all need the same refusal
// codes and the same completion rule. A refusal must name ONE stable code the model can act on,
// and `ok: true` must mean TWO independent proofs (dialog closed + page confirmed; save also on-disk),
// never 'the click was dispatched'. Keeping that in pure functions makes each code unit-testable
// with a minimal input and stops a new branch from inventing an ad-hoc shape.

export const NATIVE_DIALOG_CODES = [
  'invalid_path',
  'invalid_request',
  'would_overwrite',
  'dialog_not_owned',
  'control_ambiguous',
  'control_not_found',
  'control_disabled',
  'desktop_unavailable',
  'desktop_policy',
  'dialog_left_open',
  'not_verified',
  'page_rejected',
  'cancelled',
  'timeout',
  'unsupported_scenario',
] as const

export type NativeDialogCode = (typeof NATIVE_DIALOG_CODES)[number]
export type NativeDialogRetry = 'never' | 'retry' | 'reobserve'

/** Picker kinds the O-layer bridge understands. `file-picker` is a legacy alias of open-picker. */
export type NativeDialogKind = 'open-picker' | 'folder-picker' | 'save-picker'

/** How a caller asked for the page to open the dialog. Absent with alreadyOpen. */
export type NativeDialogTrigger =
  | { via: 'selector'; selector: string }
  | { via: 'script'; script: string }
  | { via: 'none' }

/** What the page-side promise is expected to settle with, by kind. */
export type NativeDialogPageExpectation =
  | { kind: 'input-files'; selector?: string }
  | { kind: 'file-handle'; name?: string }
  | { kind: 'directory-handle'; name?: string }
  | { kind: 'saved' }
  | { kind: 'legacy' }

export interface NativeDialogRequest {
  /** Operation id, unique per call; needed to settle a late page result once. */
  id: string
  kind: NativeDialogKind
  /** Absolute paths: files for open, one directory for folder, destination for save. */
  paths: string[]
  /** Only save-picker: allow replacing an existing target. Default false. */
  overwrite: boolean
  /** Whole-call budget after preflight. */
  timeoutMs: number
  alreadyOpen: boolean
  trigger?: NativeDialogTrigger
  /** Owner browser process. Never guessed from the page; null means refuse dialog_not_owned. */
  ownerPid: number | null
}

export const NATIVE_DIALOG_DEFAULT_TIMEOUT_MS = 30_000

export interface NativeDialogStep {
  tool: string
  ok: boolean
  refusal?: string
  worstLevel?: number
  detail?: string
  /** Sidecar-reported loudness actually used (1 = L1 system input). */
  level?: number
  takeover?: boolean
  foregroundTaken?: boolean
}

export interface NativeDialogPageProof {
  verified: boolean
  /** Names/sizes of input.files, or kind/name of a FileSystem handle; never just a count. */
  detail?: unknown
  reason?: string
}

export interface NativeDialogDiskProof {
  /** Basename only: audit/result never carry the full path. */
  name: string
  pathLength: number
  existedBefore: boolean
  existsAfter: boolean
  verified: boolean
  size?: number
  mtimeMs?: number
  replaced?: boolean
  reason?: string
}

export interface NativeDialogEvidence {
  dialogClosed: boolean
  page: NativeDialogPageProof
  disk?: NativeDialogDiskProof
}

export interface NativeDialogRefusal {
  ok: false
  code: NativeDialogCode
  retry: NativeDialogRetry
  /** True when some UI action may already have been dispatched; false for every pre-action refusal. */
  actionSent: boolean
  text: string
  hint: string
  operationId?: string
  kind?: NativeDialogKind
  hwnd?: string
  pid?: number
  steps?: NativeDialogStep[]
  evidence?: Partial<NativeDialogEvidence>
}

export interface NativeDialogSuccess {
  ok: true
  operationId: string
  kind: NativeDialogKind
  via: 'support'
  text: string
  hwnd: string
  pid: number
  steps: NativeDialogStep[]
  evidence: NativeDialogEvidence
}

export type NativeDialogResult = NativeDialogSuccess | NativeDialogRefusal

const RETRY: Record<NativeDialogCode, NativeDialogRetry> = {
  invalid_path: 'never',
  invalid_request: 'never',
  would_overwrite: 'never',
  dialog_not_owned: 'never',
  control_ambiguous: 'never',
  control_not_found: 'never',
  control_disabled: 'never',
  desktop_unavailable: 'never',
  desktop_policy: 'never',
  dialog_left_open: 'reobserve',
  not_verified: 'reobserve',
  page_rejected: 'never',
  cancelled: 'never',
  timeout: 'reobserve',
  unsupported_scenario: 'never',
}

/** Whether some UI action may have happened before this code. Pre-action refusals stay false. */
const EFFECT_POSSIBLE: ReadonlySet<NativeDialogCode> = new Set([
  'would_overwrite',
  'dialog_left_open',
  'not_verified',
  'page_rejected',
  'cancelled',
  'timeout',
])

export const NATIVE_DIALOG_HINTS: Record<NativeDialogCode, string> = {
  invalid_path: 'Pass an absolute path from the caller; open/folder paths must exist and match the picker kind, save parents must exist or be creatable.',
  invalid_request: 'Fix the request parameters (kind, exclusive trigger/alreadyOpen, paths) and call again; nothing was sent.',
  would_overwrite: 'The target already exists and overwrite was false; the dialog was cancelled and the old file kept. Choose another name or explicitly pass overwrite:true.',
  dialog_not_owned: 'Only a new (or already-open unique) picker owned by the current browser PID can be driven. Do not retry blindly; re-check the browser link, or let a human finish this dialog.',
  control_ambiguous: 'More than one UIA control matches the role; the bridge refuses to guess. Close the extra dialog or use a standard Windows file dialog.',
  control_not_found: 'The dialog exposes no usable UIA control for this role (custom-drawn or wrong window). Leave it to a human; do not fall back to blind clicks or keys.',
  control_disabled: 'The required control exists but is disabled/offscreen; nothing was clicked. Finish or cancel the blocking UI state, then retry.',
  desktop_unavailable: 'The WPM sidecar could not be found or started. Install dsh-windows-parallel-mcp in the host profile (its package bin.wpm-mcp) or set DSH_WPM_MCP / the configured path.',
  desktop_policy: 'A required WPM action is louder than this call\'s ceiling (default 2: no wpm_key/clipboard/system input). The bridge does not raise the ceiling; use a UIA-capable dialog or hand it to a human.',
  dialog_left_open: 'The dialog could not be cancelled/confirmed away; it is still open. Inspect the named hwnd and close it by hand; partial effects are not success.',
  not_verified: 'The dialog closed but at least one proof is missing (page result or on-disk file). Re-read the page/target before retrying; do not treat this as success.',
  page_rejected: 'The page\'s own promise rejected (user cancel, permission error, or picker abort). Report the cancel to the user; nothing was completed.',
  cancelled: 'The dialog was cancelled (by the user or by the overwrite guard); the target was left untouched.',
  timeout: 'The dialog did not appear/settle within the budget. Check for a blocking dialog and re-observe before retrying.',
  unsupported_scenario: 'This scenario has no safe UIA path in v1 (for example a certificate picker needing key injection); it is refused instead of falling back to L1 input.',
}

export function retryForNativeDialogCode(code: NativeDialogCode): NativeDialogRetry {
  return RETRY[code]
}

export function actionPossiblySent(code: NativeDialogCode): boolean {
  return EFFECT_POSSIBLE.has(code)
}

export interface NativeDialogRefusalExtra {
  operationId?: string
  kind?: NativeDialogKind
  hwnd?: string
  pid?: number
  steps?: NativeDialogStep[]
  evidence?: Partial<NativeDialogEvidence>
  /** Override only when the caller knows the phase; default derives from the code. */
  actionSent?: boolean
}

/** Build the one stable refusal shape. Pure and deterministic for a given (code, detail, extra). */
export function nativeDialogRefusal(
  code: NativeDialogCode,
  detail: string,
  extra: NativeDialogRefusalExtra = {},
): NativeDialogRefusal {
  const { actionSent, ...rest } = extra
  return {
    ok: false,
    code,
    retry: retryForNativeDialogCode(code),
    actionSent: actionSent ?? actionPossiblySent(code),
    text: code + ': ' + detail,
    hint: NATIVE_DIALOG_HINTS[code],
    ...rest,
  }
}

export interface FinalizeProofInput {
  operationId: string
  kind: NativeDialogKind
  hwnd: string
  pid: number
  steps: NativeDialogStep[]
  dialogClosed: boolean
  page: NativeDialogPageProof
  disk?: NativeDialogDiskProof
}

/**
 * The ONLY way the bridge returns ok:true. Requires: dialog gone, page proof true, and for a save
 * an on-disk proof true. A dispatch receipt or a closed dialog alone is never completion.
 */
export function finalizeNativeDialog(p: FinalizeProofInput): NativeDialogResult {
  const evidence: NativeDialogEvidence = {
    dialogClosed: p.dialogClosed,
    page: p.page,
    ...(p.disk ? { disk: p.disk } : {}),
  }
  const base = { operationId: p.operationId, kind: p.kind, hwnd: p.hwnd, pid: p.pid, steps: p.steps }
  if (!p.dialogClosed) {
    return nativeDialogRefusal('dialog_left_open', 'the dialog window ' + p.hwnd + ' is still listed after the action; it could not be cancelled safely', { ...base, evidence, actionSent: true })
  }
  if (!p.page.verified) {
    return nativeDialogRefusal('not_verified', 'the dialog closed but the page did not confirm the expected result' + (p.page.reason ? ' (' + p.page.reason + ')' : ''), { ...base, evidence, actionSent: true })
  }
  if (p.kind === 'save-picker') {
    if (!p.disk || !p.disk.verified) {
      return nativeDialogRefusal('not_verified', 'the dialog closed and the page reported success, but the target file was not verified on disk' + (p.disk?.reason ? ' (' + p.disk.reason + ')' : ''), { ...base, evidence, actionSent: true })
    }
  }
  return {
    ok: true,
    operationId: p.operationId,
    kind: p.kind,
    via: 'support',
    text: p.kind + ' completed: dialog closed, page confirmed' + (p.kind === 'save-picker' ? ', target verified on disk' : ''),
    hwnd: p.hwnd,
    pid: p.pid,
    steps: p.steps,
    evidence,
  }
}

/** True only for the fully proven success shape (never for a dispatch/closed-only receipt). */
export function isNativeDialogComplete(result: NativeDialogResult): result is NativeDialogSuccess {
  if (!result.ok) return false
  if (!result.evidence.dialogClosed || !result.evidence.page.verified) return false
  if (result.kind === 'save-picker') return Boolean(result.evidence.disk?.verified)
  return true
}
