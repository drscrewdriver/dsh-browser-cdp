/**
 * Invariant guard: a NEW `.volatile()` Config field must ship a `.default()` or
 * `.optional()`, otherwise it is a required-with-no-default row that silently
 * drops out of the host's projected volatile form (see findings §4).
 *
 * Why a raw-source scan and not a schemastery walk — the same reason as
 * `version-sync-drift.test.ts`: it has zero dependency on host packages or
 * `@deepseek-ai/schemastery` internals, so it can never turn into a cross-repo
 * import that breaks CI collection (the `quicksearch-e2e.test.ts` precedent).
 *
 * The 1.22.x regression that motivated this: `localUserDataDir` became
 * `.volatile()` without a default while `resolveConfig` already fell back to
 * `''`. The field must now carry `.default('')` and MUST NOT sit in the
 * grandfathered list below.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..')
const CONFIG_SRC = readFileSync(join(ROOT, 'src/config.ts'), 'utf8')

/**
 * Volatile fields that were already `.volatile()`-without-default as of v1.21.5
 * and were NOT touched by the 1.22.9 fix. They stay exempt for now (bumping 46
 * fields at once would widen the risk surface beyond this fix's blast radius),
 * but their COUNT must not grow — any new addition must be fixed at the source,
 * not appended here.
 */
const GRANDFATHERED: readonly string[] = [
  'isolateSpaces', 'defaultSpace', 'idleTimeoutMin', 'chromePath', 'captureBackend',
  'multiSessionWatch', 'streamProfile', 'cdpFps', 'cdpQuality', 'cdpMaxWidth',
  'cdpBackstopIntervalMs', 'tabTracking', 'viewportWidth', 'viewportHeight', 'deviceScaleFactor',
  'ffmpegFps', 'ffmpegMaxWidth', 'ffmpegBitrateKbps', 'ffmpegEncoder', 'ffmpegPath',
  'githubMirror', 'runtimeArgs', 'chromeArgs', 'browserProxy', 'links',
  'activeTargetId', 'cdpMode', 'allowLocalFallback', 'remoteEnabled', 'allowProbeColdStart',
  'lightpandaArgs', 'obscuraArgs', 'jevUrl', 'jevKey', 'jevModel',
  'layaUrl', 'layaKey', 'layaModel', 'judgePrefer', 'jevChunkSize',
  'jevMaxImageBytes', 'jevHistoryLimit', 'jevArchiveImage', 'jevEvaluate', 'jevStepBudget',
  'jevWallMs',
]

/** Top-level `const name = z...` declarations that Config fields reference by id. */
function collectPredeclaredConsts(src: string): Map<string, string> {
  const consts = new Map<string, string>()
  const re = /^const\s+([A-Za-z_]\w*)\s*=\s*(z\.[\s\S]*?)\s*$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) consts.set(m[1], m[2])
  return consts
}

/**
 * Split the body of `z.object({ ... })` into top-level `key -> valueExpr`
 * entries. Depth- and string-aware: commas / braces / parens inside a
 * description() string literal or a nested schema never split an entry, and
 * `//` / block comments are skipped.
 */
function parseObjectFields(body: string): Array<{ key: string; expr: string }> {
  const fields: Array<{ key: string; expr: string }> = []
  let depth = 0
  let quote: string | null = null
  let inLineComment = false
  let inBlockComment = false
  let entryStart = 0
  let splitColon = -1

  const pushEntry = (end: number): void => {
    if (splitColon < 0) return
    // The real top-level colon sits at splitColon; the key is the identifier
    // directly before it. Slice-from-entryStart would keep any leading comment
    // line, so match the trailing identifier instead.
    const key = /([A-Za-z_]\w*)\s*$/.exec(body.slice(entryStart, splitColon))?.[1]
    const expr = body.slice(splitColon + 1, end).trim()
    if (key) fields.push({ key, expr })
  }

  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    const next = body[i + 1]
    if (inLineComment) { if (c === '\n') inLineComment = false; continue }
    if (inBlockComment) { if (c === '*' && next === '/') { inBlockComment = false; i++; }; continue }
    if (quote) {
      if (c === '\\') { i++; continue }
      if (c === quote) quote = null
      continue
    }
    if (c === '/' && next === '/') { inLineComment = true; i++; continue }
    if (c === '/' && next === '*') { inBlockComment = true; i++; continue }
    if (c === '"' || c === '\'' || c === '`') { quote = c; continue }
    if (c === '(' || c === '[' || c === '{') { depth++; continue }
    if (c === ')' || c === ']' || c === '}') { depth--; continue }
    if (depth === 0 && c === ':' && splitColon < 0) { splitColon = i; continue }
    if (depth === 0 && c === ',') {
      pushEntry(i)
      entryStart = i + 1
      splitColon = -1
    }
  }
  // trailing entry with no comma
  if (body.slice(entryStart).trim() !== '' && splitColon >= 0) pushEntry(body.length)
  return fields
}

/** Locate the object literal body of `export const Config = z.object({ ... })`. */
function configObjectBody(src: string): string {
  const marker = 'export const Config = z.object({'
  const open = src.indexOf(marker)
  if (open < 0) throw new Error('Config object literal not found in src/config.ts')
  const bodyStart = open + marker.length
  let depth = 1
  let quote: string | null = null
  let inLine = false
  let inBlock = false
  for (let i = bodyStart; i < src.length; i++) {
    const c = src[i]
    const next = src[i + 1]
    if (inLine) { if (c === '\n') inLine = false; continue }
    if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; }; continue }
    if (quote) { if (c === '\\') { i++; continue } if (c === quote) quote = null; continue }
    if (c === '/' && next === '/') { inLine = true; i++; continue }
    if (c === '/' && next === '*') { inBlock = true; i++; continue }
    if (c === '"' || c === '\'' || c === '`') { quote = c; continue }
    if (c === '{' || c === '(' || c === '[') depth++
    else if (c === '}' || c === ')' || c === ']') { depth--; if (depth === 0) return src.slice(bodyStart, i) }
  }
  throw new Error('Config object literal is not closed')
}

describe('volatile Config fields carry a default (invariant guard)', () => {
  const consts = collectPredeclaredConsts(CONFIG_SRC)
  const fields = parseObjectFields(configObjectBody(CONFIG_SRC))

  const classify = (expr: string): { hasVolatile: boolean; hasDefault: boolean; hasOptional: boolean } => {
    // Expand a pre-declared const reference once, so a `.default()` living on the
    // base (rather than the field line) still counts.
    const baseId = /^\s*([A-Za-z_]\w*)/.exec(expr)?.[1]
    const scope = baseId && consts.has(baseId) ? `${consts.get(baseId)}\n${expr}` : expr
    return {
      hasVolatile: /\.volatile\s*\(/.test(scope),
      hasDefault: /\.default\s*\(/.test(scope),
      hasOptional: /\.optional\s*\(/.test(scope),
    }
  }

  const violations = fields
    .filter((f) => { const c = classify(f.expr); return c.hasVolatile && !c.hasDefault && !c.hasOptional })
    .map((f) => f.key)

  it('scanned a plausible Config surface (sanity: not a parser miss)', () => {
    // If the parser silently returned almost nothing, every other assertion
    // would vacuously pass. Pin that it actually saw the real fields.
    expect(fields.length).toBeGreaterThan(60)
    const volatileCount = fields.filter((f) => classify(f.expr).hasVolatile).length
    expect(volatileCount).toBeGreaterThanOrEqual(60)
  })

  it('no volatile field OUTSIDE the grandfathered list lacks a default/optional', () => {
    const allowed = new Set(GRANDFATHERED)
    const fresh = violations.filter((name) => !allowed.has(name))
    expect(fresh, `new volatile-without-default field(s): ${fresh.join(', ')}`).toEqual([])
  })

  it('the grandfathered violation set does not grow beyond its recorded size', () => {
    expect(violations.length).toBeLessThanOrEqual(GRANDFATHERED.length)
    expect(violations.length).toBe(GRANDFATHERED.length)
  })

  it('localUserDataDir is fixed: it has a default and is NOT grandfathered', () => {
    expect(GRANDFATHERED).not.toContain('localUserDataDir')
    expect(violations).not.toContain('localUserDataDir')
    const field = fields.find((f) => f.key === 'localUserDataDir')
    expect(field, 'localUserDataDir missing from Config').toBeDefined()
    expect(field!.expr).toContain('.default(')
  })
})
