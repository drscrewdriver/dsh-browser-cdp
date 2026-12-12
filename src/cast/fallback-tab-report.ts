/**
 * src/cast/fallback-tab-report.ts — tab-anchor reports on routes with no CDP ws.
 *
 * `captureTabReport` (src/tab-report.ts) reads the Accessibility tree over a CDP
 * websocket. Two routes have no such socket:
 *
 *  • `ego-cli`  — the host drives a short heredoc; the runtime hands the script
 *                 `page` / `browser` / `taskSpaces` as parameters, so an in-page
 *                 `page.evaluate` is the only way to see the DOM.
 *  • `tabbit-cli` — a Playwright snippet runs inside the CLI; same story.
 *
 * Both therefore use ONE in-page collector (`COLLECT_FN_SOURCE`, embedded in
 * both script dialects) and hand its role/name pairs to the SAME numbering and
 * anchor machinery the CDP path uses (`reportScope` + `numberReportNodes`), so
 * a report means the same thing whichever route produced it. Synthetic
 * `backendNodeId`s only exist to seed `anchorFor`; the report says so through
 * `source` so nobody mistakes them for live CDP node ids.
 */

import { numberReportNodes, reportScope, MAX_REPORT_ELEMENTS, TAB_REPORT_TYPE, type TabReportElement } from '../tab-report.ts'
import type { AxNode } from '../cdp/dom.ts'

/** Sentinel the ego heredoc prints; carries the snapshot JSON. */
export const AX_SENTINEL = '@@BCDP_AX@@'

/** Hard cap on candidates collected in one pass (DOM scan is O(n)). */
export const MAX_COLLECTED = 400

export type FallbackRoute = 'ego-cli' | 'tabbit-cli'

export interface FallbackAxSnapshot {
  url: string
  title: string
  /** Real tab id when the runtime reported one (ego), else ''. */
  targetId: string
  nodes: { role: string; name: string; hint?: string }[]
}

export interface FallbackReportInput {
  route: FallbackRoute
  /** Requested tab id — echoed into the report so the dock card can match it. */
  targetId: string
  snapshot: FallbackAxSnapshot
  now?: number
  maxElements?: number
  /** A route that could not read the DOM at all (still yields a URL+title report). */
  degraded?: 'ego-cli' | 'tabbit-cli'
}

/**
 * The in-page collector, shared byte-for-byte by the ego heredoc and the Tabbit
 * Playwright snippet. Deliberately framework-agnostic DOM: interactive tags plus
 * explicit ARIA roles, first 400 in document order, whitespace collapsed, name
 * capped at 120 chars.
 *
 * Unnamed controls are KEPT. The old rule here was "a report of unnamed buttons
 * helps nobody" — true of a report that only carried names, but the fix is to
 * give them something to be called, not to drop them: an icon-only button is
 * the only way to reach half the actions in a modern admin UI, and dropping it
 * left the agent with a tree that simply did not mention the button it could
 * see. Each unnamed node now carries a `hint` built from the same four
 * segments as the ego-linux renderer (icon → img → identity → context), so the
 * two read surfaces describe the same control the same way.
 */
export const COLLECT_FN_SOURCE =
  `() => {\n` +
  `  const sel = 'a[href],button,input,select,textarea,[role],[contenteditable="true"],[onclick],[tabindex]'\n` +
  `  const out = []\n` +
  `  const seen = new Set()\n` +
  // Same four segments as the ego-linux renderer's hintFor(): what the control
  // renders (icon / image), what identifies it (test id / name / id, skipping
  // framework-minted ids), and where it sits. Joined with '; ', capped at 80.
  `  const squash = (v, n) => { const s = String(v == null ? '' : v).replace(/\\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }\n` +
  `  const generated = (v) => { const s = String(v).trim(); return s.length < 4 || /^(?:el|node|root)?[-_]?\\d+$/i.test(s) }\n` +
  `  const iconOf = (el) => {\n` +
  `    const own = el.getAttribute('data-icon')\n` +
  `    if (own) return own\n` +
  `    const ownClass = /(?:^|\\s)(?:lucide|fa|fas|far|fab|icon)-([^\\s]+)/.exec(String(el.className || ''))\n` +
  `    if (ownClass) return ownClass[1]\n` +
  `    const use = el.querySelector('svg use')\n` +
  `    if (use) { const href = use.getAttribute('href') || use.getAttribute('xlink:href') || ''; const at = href.indexOf('#'); if (at >= 0 && href.length > at + 1) return href.slice(at + 1) }\n` +
  `    const svg = el.querySelector('svg[id]')\n` +
  `    if (svg) return svg.getAttribute('id')\n` +
  `    const marked = el.querySelector('[data-icon]')\n` +
  `    if (marked) return marked.getAttribute('data-icon')\n` +
  `    const cls = el.querySelector('[class]')\n` +
  `    if (cls) { const m = /(?:^|\\s)(?:lucide|fa|fas|far|fab|icon)-([^\\s]+)/.exec(String(cls.className || '')); if (m) return m[1] }\n` +
  `    return ''\n` +
  `  }\n` +
  `  const imgOf = (el) => { const img = el.querySelector('img[src]'); if (!img) return ''; const src = String(img.getAttribute('src') || '').split(/[?#]/)[0]; const file = src.split('/').pop() || ''; return file.replace(/\\.[a-z0-9]+$/i, '') }\n` +
  `  const identityOf = (el) => { for (const attr of ['data-testid', 'data-test', 'name', 'id']) { const v = el.getAttribute(attr); if (v && !generated(v)) return attr + ':' + String(v).trim() } return '' }\n` +
  `  const contextOf = (el) => { const holder = el.closest('tr,li,article'); if (!holder) return ''; return squash(holder.innerText || holder.textContent || '', 60) }\n` +
  `  const hintFor = (el) => {\n` +
  `    const parts = []\n` +
  `    const icon = iconOf(el)\n` +
  `    if (icon) parts.push('icon:' + icon)\n` +
  `    const img = imgOf(el)\n` +
  `    if (img) parts.push('img:' + img)\n` +
  `    const identity = identityOf(el)\n` +
  `    if (identity) parts.push(identity)\n` +
  `    const context = contextOf(el)\n` +
  `    if (context) parts.push('in:' + context)\n` +
  `    return squash(parts.join('; '), 80)\n` +
  `  }\n` +
  `  for (const el of document.querySelectorAll(sel)) {\n` +
  `    if (out.length >= ${MAX_COLLECTED}) break\n` +
  `    if (seen.has(el)) continue\n` +
  `    seen.add(el)\n` +
  `    const role = String(el.getAttribute('role') || el.tagName.toLowerCase()).slice(0, 40)\n` +
  `    const raw = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.innerText || el.value || ''\n` +
  `    const name = String(raw).replace(/\\s+/g, ' ').trim().slice(0, 120)\n` +
  `    const hint = name === '' ? hintFor(el) : ''\n` +
  `    if (name === '' && hint === '') continue\n` +
  `    out.push({ role: role, name: name, hint: hint })\n` +
  `  }\n` +
  `  return out\n` +
  `}`

/** Embed a value as a JS literal (U+2028/2029 are syntax errors in a heredoc). */
const js = (v: unknown): string =>
  JSON.stringify(v).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/**
 * ego heredoc: activate the agent's task space, read the CURRENT tab's url/title
 * plus the in-page candidates, and print one sentinel line. Errors are reported
 * through the sentinel (an `ok:false` line) so the host can distinguish "route
 * unavailable" from "page returned nothing".
 */
export function buildEgoAxScript(spaceJson: string): string {
  return (
    `try {\n` +
    `  await taskSpaces.useOrCreate(${spaceJson})\n` +
    `  const __tab = await browser.currentTab()\n` +
    `  const __info = await page.info()\n` +
    `  const __nodes = await page.evaluate(${COLLECT_FN_SOURCE})\n` +
    `  console.log(${js(AX_SENTINEL)} + JSON.stringify({ ok: true, url: __info.url || '', title: __info.title || '', targetId: __tab.targetId || '', nodes: Array.isArray(__nodes) ? __nodes : [] }))\n` +
    `} catch (__err) {\n` +
    `  console.log(${js(AX_SENTINEL)} + JSON.stringify({ ok: false, error: String((__err && __err.message) || __err) }))\n` +
    `}\n`
  )
}

/**
 * Tabbit Playwright snippet. `page.evaluate` sees the same DOM the CLI's own
 * observe tool would; the receipt carries only plain JSON so nothing is
 * demoted to a resource.
 */
export function buildTabbitAxSnippet(): string {
  return [
    `const __nodes = await page.evaluate(${COLLECT_FN_SOURCE});`,
    `return {url: page.url(), title: await page.title(), nodes: __nodes};`,
  ].join('\n')
}

/** Parse the newest sentinel line; null when the script never reached it. */
export function parseAxSentinel(stdout: string): { ok: boolean; url?: string; title?: string; targetId?: string; nodes?: { role: string; name: string; hint?: string }[]; error?: string } | null {
  const lines = stdout.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i].indexOf(AX_SENTINEL)
    if (idx === -1) continue
    const payload = lines[i].slice(idx + AX_SENTINEL.length).trim()
    if (payload === '') continue
    try {
      const parsed = JSON.parse(payload) as Record<string, unknown>
      if (parsed === null || typeof parsed !== 'object') return null
      const nodes = Array.isArray(parsed.nodes)
        ? (parsed.nodes as unknown[])
            .map((n) => {
              const rec = (n ?? {}) as { role?: unknown; name?: unknown; hint?: unknown }
              const hint = typeof rec.hint === 'string' ? rec.hint : ''
              return {
                role: typeof rec.role === 'string' ? rec.role : '',
                name: typeof rec.name === 'string' ? rec.name : '',
                // Only carried when present: a named node's shape stays exactly
                // what it was, so nothing downstream sees a new empty field.
                ...(hint ? { hint } : {}),
              }
            })
            // An unnamed node survives only if the collector found a hint for
            // it; dropping it here would undo the in-page work.
            .filter((n) => n.name !== '' || n.hint !== undefined)
        : []
      return {
        ok: parsed.ok === true,
        ...(typeof parsed.url === 'string' ? { url: parsed.url } : {}),
        ...(typeof parsed.title === 'string' ? { title: parsed.title } : {}),
        ...(typeof parsed.targetId === 'string' ? { targetId: parsed.targetId } : {}),
        ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
        nodes,
      }
    } catch {
      return null
    }
  }
  return null
}

/**
 * Turn one collected snapshot into a TabAnchorReport. Numbering, anchors and the
 * truncation flag all come from the CDP path's own helpers so both routes agree.
 */
export function composeFallbackReport(input: FallbackReportInput): {
  type: 'tab-anchor-report'
  cdpEndpoint: string
  targetId: string
  pageUrl: string
  pageTitle: string
  frameId: string
  capturedAt: number
  elements: TabReportElement[]
  truncated: boolean
  source: FallbackRoute
  degraded?: 'ego-cli' | 'tabbit-cli'
} {
  const capturedAt = input.now ?? Date.now()
  const pageUrl = input.snapshot.url || ''
  const frameId = reportScope(pageUrl, capturedAt)
  const nodes: AxNode[] = input.snapshot.nodes.map((n, i) => ({
    nodeId: String(i + 1),
    backendNodeId: i + 1,
    role: n.role || 'generic',
    name: n.name,
    // The in-page collector already derived it; carrying it here is what makes
    // an unnamed control appear in the report at all.
    ...(n.hint ? { hint: n.hint } : {}),
    ignored: false,
    keyboardFocusable: false,
  }))
  const numbered = numberReportNodes(nodes, frameId, input.maxElements ?? MAX_REPORT_ELEMENTS)
  return {
    type: TAB_REPORT_TYPE,
    cdpEndpoint: input.route,
    targetId: input.snapshot.targetId || input.targetId,
    pageUrl,
    pageTitle: input.snapshot.title || '',
    frameId,
    capturedAt,
    elements: numbered.elements,
    truncated: numbered.truncated,
    source: input.route,
    ...(input.degraded ? { degraded: input.degraded } : {}),
  }
}
