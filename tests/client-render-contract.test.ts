import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Guard the client panel's live-frame flush against REGRESSION to the direct
 * swap (upstream dsh-ego-browser #82/#81).
 *
 * Both flush sites (floating panel + sidebar controller) feed a screencast
 * data URL into an <img>. A direct `img.src = frame` assignment drops the old
 * bitmap while the new frame decodes — the per-frame blank window upstream
 * measured as panel black-flash on headed macOS. The fix pre-decodes through
 * a detached Image (`decode()`) and only then swaps, falling back to the
 * direct swap when `decode` is unavailable. This file asserts the shape stays.
 */
const source = readFileSync(fileURLToPath(new URL('../src/client/index.ts', import.meta.url)), 'utf8')

describe('client live-frame flush contract', () => {
  it('both flush sites pre-decode before swapping, with a decode-less fallback', () => {
    // Exactly two flush sites exist (floating panel + sidebar controller);
    // each must route the swap through probe.decode().then(apply, apply).
    const decodeSwaps = source.match(/probe\.decode\(\)\.then\(apply, apply\)/g)?.length ?? 0
    expect(decodeSwaps, 'expected the pre-decode swap at both flush sites').toBe(2)
    // The fallback keeps decode-less runtimes no worse than before.
    expect(source).toContain("typeof probe.decode === 'function'")
    // And the swap itself must still exist inside `apply` — the probe replaces
    // the direct assignment, not the swap.
    expect(source).toContain('liveImg.src = frame')
    expect(source).toContain('self2.liveImg.src = frame')
  })
})

describe('client route base contract', () => {
  it('resolves every panel route against <base href>, with an identical desktop fallback', () => {
    // DSH under a reverse-proxy prefix breaks root-absolute /api/bcdp/*
    // fetches (upstream dsh-ego-browser #100 parallel). Every route must go
    // through bcdpRoute/fetchBcdp, which resolve against <base href> and fall
    // back to '' when none exists — byte-identical desktop behaviour.
    expect(source).toContain('const bcdpRouteBase')
    expect(source).toContain("document.querySelector('base[href]')")
    expect(source).toContain('document.baseURI')
    // No bare root-absolute API calls may remain.
    expect(source, 'a bare fetch(\'/api/bcdp survived').not.toMatch(/fetch\('\/api\/bcdp/)
    expect(source, 'a bare const route survived').not.toMatch(/= '\/api\/bcdp/)
    // SSE streams ride the same base.
    expect(source).toMatch(/new EventSource\(bcdpRoute\('\/api\/bcdp\/stream'\)\)/)
  })
})

describe('floating panel layout contract (upstream #37)', () => {
  it('the live badge wraps instead of squeezing CJK labels into one-char columns', () => {
    // A 408px panel holds ~9 controls; without wrapping each flex item shrinks
    // to its min-content width, which for CJK is a single character, so every
    // button turns into a vertical column taller than the live picture.
    const rule = source.match(/\.dsh-ego-livebadge \{(?<body>[^}]*)\}/)?.groups?.body ?? ''
    expect(rule, '.dsh-ego-livebadge rule is missing').not.toBe('')
    expect(rule).toContain('flex-wrap:wrap')
    // Controls must keep their label on one line and never shrink below it.
    const back = source.match(/\.dsh-ego-back \{(?<body>[^}]*)\}/)?.groups?.body ?? ''
    expect(back).toContain('flex:none')
    expect(back).toContain('white-space:nowrap')
  })

  it('[hidden] beats the chrome’s own flex display (preset row / action pill)', () => {
    // Both the preset row and the live action pill carry `hidden` AND a
    // display:inline-flex; without an explicit rule the attribute is inert, so
    // the row renders forever and the pill never disappears.
    expect(source).toContain('#dsh-ego-panel [hidden] { display: none !important; }')
    expect(source).toContain('presetRow.hidden = !presetRow.hidden')
  })

  it('setTitle writes the label span, never the action pill', () => {
    // `span:last-child` used to hit #dsh-ego-action, so the page title leaked
    // into the tool-call pill and the real title stayed static/truncated.
    expect(source).toContain('id="dsh-ego-title-label"')
    expect(source).toContain("querySelector('#dsh-ego-title-label')")
    expect(source, 'the span:last-child title lookup came back').not.toContain(
      "titleEl.querySelector('span:last-child')",
    )
  })

  it('snapPanelToFab clamps with the real box width, not the constant', () => {
    // The constant is 408 (640 for the drawer) and would mis-clamp any wider
    // panel; offsetWidth is 0 while hidden, so the constant stays as fallback.
    expect(source).not.toContain('const pw = panel.classList.contains(\'open-drawer\') ? 640 : PANEL_W')
    expect(source).toContain('const pw = panel.offsetWidth > 0')
    expect(source).toContain('? panel.offsetWidth')
  })

  it('the floating panel can be resized by drag and remembers the chosen box', () => {
    // Three grips on the inside edge resize the panel itself (the chrome's
    // 尺寸预设 / 尺寸同步 size the real browser window, a different control).
    expect(source).toContain('min-width: 340px; min-height: 240px')
    expect(source).toContain('.dsh-ego-panel-resize-corner')
    expect(source).toContain("PANEL_SIZE_KEY = 'dsh.ego.watch.panelSize'")
    expect(source).toContain('makePanelResizeHandle(resizeCorner, true, true)')
    expect(source).toContain('savePanelSize()')
    // The tooltip lives in the dictionary (both locales), not as hard-coded copy.
    const locales = readFileSync(fileURLToPath(new URL('../src/client/locales.ts', import.meta.url)), 'utf8')
    expect(locales.match(/panelResizeHint:/g)?.length ?? 0).toBe(2)
  })
})
