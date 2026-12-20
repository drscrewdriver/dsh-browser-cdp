// page-info-needs-human.test.ts -- the page-info result names the consequence of a wall.
//
// Three assertions, each one a revert someone could plausibly make:
//   1. the verdict -> flag mapping (needsHumanFrom);
//   2. the tool still promises the old fields and now names needsHuman (surface);
//   3. the generated heredoc derives `needsHuman` from the probe and keeps `page` / `humanCheck`
//      exactly as they were. This is the half that matters: a "needsHuman" that quietly blocked the
//      agent, or that replaced the evidence with a flag, would be a worse bug than not reporting it.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { needsHumanFrom, detectHumanCheck, snapshotDom } from '../src/worker/human-check.ts'
import { pageInfoScript } from '../src/worker/page-info.ts'

const { apply } = await import('../src/index.ts')
const { makeHarness } = await import('./_mount-harness.ts')

function mount() {
  const h = makeHarness()
  apply(h.ctx, { toolInjection: 'lazy' } as never)
  return h
}

describe('needsHumanFrom', () => {
  it('is true only for a detected verdict', () => {
    expect(needsHumanFrom({ detected: true, kind: 'hcaptcha' })).toBe(true)
    expect(needsHumanFrom({ detected: false, kind: null })).toBe(false)
    expect(needsHumanFrom(null)).toBe(false)
    expect(needsHumanFrom(undefined)).toBe(false)
    expect(needsHumanFrom('detected')).toBe(false)
    expect(needsHumanFrom({ detected: 'yes' })).toBe(false)
  })
})

describe('bcdp_page_info surface', () => {
  const h = mount()

  it('keeps the old promise and adds needsHuman as a report', () => {
    const text = String(h.handles.get('bcdp_page_info')?.description ?? '')
    expect(text).toMatch(/humanCheck/)
    expect(text).toMatch(/needsHuman/)
    expect(text).toMatch(/report|succeeds/i)
    // The hint names the argument; the description must not promise an automatic promotion.
    expect(text).toMatch(/canPromote/)
    // No new parameter was added: this is a result field only.
    const params = ((h.handles.get('bcdp_page_info')?.parameters ?? {}) as { properties?: Record<string, unknown> }).properties ?? {}
    expect(Object.keys(params)).toEqual(['space'])
  })
})

describe('the tool is wired to the builder', () => {
  it('index.ts calls pageInfoScript instead of carrying an inline heredoc', () => {
    // Reverting to an inline script is the tempting "small" change that would drop needsHuman again.
    const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
    expect(src).toContain('pageInfoScript(')
    expect(src).not.toContain('page: pginfo, humanCheck: __hc }')
  })
})

describe('bcdp_page_info never promotes by itself (T13)', () => {
  it('the registration names canPromote and calls no promotion path', () => {
    const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
    const start = src.indexOf("name: 'bcdp_page_info'")
    expect(start).toBeGreaterThan(-1)
    const end = src.indexOf('\n  reg(', start)
    expect(end).toBeGreaterThan(start)
    const block = src.slice(start, end)
    expect(block).toContain('canPromote')
    expect(block).not.toMatch(/maybeUpgradeToHeaded|promoteExplicitly|withHeadedGate|openAgentWindow/)
  })
})

describe('pageInfoScript', () => {
  const script = pageInfoScript('PREFIX()', '@@S@@', 'PROBE()')

  it('runs the probe once and keeps both original fields', () => {
    expect(script.startsWith('PREFIX()')).toBe(true)
    expect(script).toContain('page.info()')
    expect(script).toContain('page.evaluate(PROBE())')
    expect(script).toContain('page: pginfo, humanCheck: __hc')
  })

  it('derives needsHuman from the probe verdict, in the page, in one round-trip', () => {
    expect(script).toContain('const __needsHuman = !!(__hc && __hc.detected === true)')
    expect(script).toContain('needsHuman: __needsHuman')
    // One evaluate call, and no gate/pause/handoff vocabulary that would imply blocking.
    expect(script.match(/page\.evaluate\(/g)).toHaveLength(1)
    expect(script).not.toMatch(/pause|handoff|abort|block/i)
  })

  it('names the promotion hint without ever taking the step', () => {
    expect(script).toContain("canPromote: __needsHuman ? 'headed' : null")
    // No promotion machinery in the page script: the hint is inert data.
    expect(script).not.toMatch(/promoteExplicitly|maybeUpgradeToHeaded|openAgentWindow/)
  })

  it('emits the sentinel before the JSON so the host can parse it', () => {
    expect(script).toContain(`console.log('@@S@@' + JSON.stringify(`)
  })

  it('is true for a challenge page and false for a clean one (verdict -> flag)', () => {
    const challenge = detectHumanCheck(snapshotDom({
      querySelectorAll: (s: string) => (s === 'iframe' ? [{ src: 'https://newassets.hcaptcha.com/captcha/v1', getAttribute: () => null }] : []),
      querySelector: () => null,
      body: { innerText: '' },
      defaultView: { navigator: { webdriver: false, userAgent: 'Mozilla/5.0' } },
    } as never))
    expect(challenge.kind).toBe('hcaptcha')
    expect(needsHumanFrom(challenge)).toBe(true)

    const clean = detectHumanCheck(snapshotDom({
      querySelectorAll: () => [],
      querySelector: () => null,
      body: { innerText: 'an article' },
      defaultView: { navigator: { webdriver: false, userAgent: 'Mozilla/5.0' } },
    } as never))
    expect(needsHumanFrom(clean)).toBe(false)
  })
})
