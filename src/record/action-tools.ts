/**
 * src/record/action-tools.ts — which bcdp_* tools count as an "action" for
 * recording/replay (plan record-replay-cdp, task_0_2).
 *
 * ACTION = a call that drives the page (or the browser's network stack) and
 * whose tool + args can be replayed through the same tool layer:
 *   - pointer / keyboard / form / drag / upload / dialog / download
 *   - navigation, tab management and explicit waits (the timing an agent chose)
 *   - arbitrary page work: bcdp_js, bcdp_script, bcdp_http
 *
 * NOT actions:
 *   - observation / read-only: status, snapshot, screenshot, page_info,
 *     read_element, console, help, doctor, proxy, vault
 *   - control plane that would re-arrange the harness rather than the page:
 *     space (open/close/handoff/takeover), captcha, auth_flush, login_import,
 *     wait_for_human, jev_*
 *   - raw transport: bcdp_cdp (arbitrary CDP frames are not a structured step)
 *   - the recorder itself: bcdp_record (never recorded/replayed; replayTrace
 *     also skips it defensively)
 *
 * Kept in sync with the tool index (src/help.ts) and the tier table
 * (src/toolTiers.ts) by tests/record-action-tools.test.ts.
 */
export const ACTION_TOOL_LIST: readonly string[] = [
  'bcdp_navigate',
  'bcdp_click',
  'bcdp_fill',
  'bcdp_key',
  'bcdp_hover',
  'bcdp_scroll',
  'bcdp_select',
  'bcdp_check',
  'bcdp_drag',
  'bcdp_upload',
  'bcdp_dialog',
  'bcdp_download',
  'bcdp_tab',
  'bcdp_wait',
  'bcdp_js',
  'bcdp_script',
  'bcdp_http',
]

export const ACTION_TOOLS: ReadonlySet<string> = new Set(ACTION_TOOL_LIST)

/** Tools that are recorded as steps, never the recorder's own bookkeeping. */
export function isActionTool(name: string): boolean {
  return ACTION_TOOLS.has(name)
}

/** Read-only / control-plane tools that must NOT be recorded as steps. */
export const NON_ACTION_TOOL_LIST: readonly string[] = [
  'bcdp_status',
  'bcdp_space',
  'bcdp_snapshot',
  'bcdp_screenshot',
  'bcdp_page_info',
  'bcdp_read_element',
  'bcdp_console',
  'bcdp_help',
  'bcdp_doctor',
  'bcdp_proxy',
  'bcdp_vault',
  'bcdp_captcha',
  'bcdp_auth_flush',
  'bcdp_login_import',
  'bcdp_wait_for_human',
  'bcdp_jev_status',
  'bcdp_jev_frame',
  'bcdp_jev_attempt',
  'bcdp_jev_ask',
  'bcdp_jev_run',
  'bcdp_cdp',
  'bcdp_record',
]
