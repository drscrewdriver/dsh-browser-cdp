// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { fitView, zoomViewAt, ensurePreviewStyles, openFullscreenPreview, closeFullscreenPreview, PREVIEW_MIN_SCALE, PREVIEW_MAX_SCALE, type PreviewView } from '../src/client/screenshot-preview.ts'

const here = dirname(fileURLToPath(import.meta.url))
const clientSrc = readFileSync(resolve(here, '../src/client/index.ts'), 'utf8')
const previewSrc = readFileSync(resolve(here, '../src/client/screenshot-preview.ts'), 'utf8')
const localeSrc = readFileSync(resolve(here, '../src/client/screenshot-locale.ts'), 'utf8')

const WT: Record<string, string> = {
  fsPreviewTitle: 'Screenshot preview', fsHint: 'Scroll to zoom', zoomOut: 'Zoom out', zoomIn: 'Zoom in',
  zoomReset: 'Reset', closePreview: 'Close preview',
}
const wt = (key: string) => WT[key] ?? key

function open(title = 'Agent Page'): void {
  openFullscreenPreview('data:image/png;base64,AAAA', title, wt)
}
function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('.dsh-ego-fs-btn')).find((b) => b.textContent === label)
  if (!found) throw new Error('missing preview button: ' + label)
  return found
}

afterEach(() => {
  closeFullscreenPreview()
  document.getElementById('dsh-ego-fs-styles')?.remove()
  document.body.innerHTML = ''
})

describe('fitView — fit geometry', () => {
  it('fits a wide image by width and centers it vertically', () => {
    expect(fitView(1000, 500, 800, 800)).toEqual({ scale: 0.8, tx: 0, ty: 200 })
  })

  it('bounds a tall image by height when the box is wider', () => {
    expect(fitView(500, 1000, 800, 600)).toEqual({ scale: 0.6, tx: 250, ty: 0 })
  })

  it('rejects zero, negative or non-finite dimensions', () => {
    expect(fitView(0, 500, 800, 800)).toBeNull()
    expect(fitView(1000, 0, 800, 800)).toBeNull()
    expect(fitView(1000, 500, 0, 800)).toBeNull()
    expect(fitView(Number.NaN, 500, 800, 800)).toBeNull()
  })
})

describe('zoomViewAt — anchored zoom', () => {
  const origin: PreviewView = { scale: 1, tx: 0, ty: 0 }

  it('doubles around the cursor and maps the anchor to itself', () => {
    const next = zoomViewAt(origin, 100, 50, 2)
    expect(next).toEqual({ scale: 2, tx: -100, ty: -50 })
    expect(next.tx + 100 * next.scale).toBe(100)
    expect(next.ty + 50 * next.scale).toBe(50)
  })

  it('clamps the scale to the preview range', () => {
    expect(zoomViewAt({ scale: 1, tx: 0, ty: 0 }, 0, 0, 550).scale).toBe(PREVIEW_MAX_SCALE)
    expect(zoomViewAt({ scale: 1, tx: 0, ty: 0 }, 0, 0, 1 / 550).scale).toBe(PREVIEW_MIN_SCALE)
  })

  it('keeps the viewport anchor fixed when the scale is clamped', () => {
    const start: PreviewView = { scale: 20, tx: 30, ty: -10 }
    const next = zoomViewAt(start, 250, 150, 10)
    expect(next.scale).toBe(PREVIEW_MAX_SCALE)
    const px = (250 - start.tx) / start.scale
    const py = (150 - start.ty) / start.scale
    expect(next.tx + px * next.scale).toBe(250)
    expect(next.ty + py * next.scale).toBe(150)
  })
})

describe('fullscreen preview overlay', () => {
  it('injects its own button styles idempotently', () => {
    ensurePreviewStyles()
    ensurePreviewStyles()
    const styles = document.querySelectorAll('#dsh-ego-fs-styles')
    expect(styles).toHaveLength(1)
    const css = styles[0].textContent ?? ''
    expect(css).toContain('.dsh-ego-fs-btn')
    expect(css).toContain('.dsh-ego-fs-btn:hover')
    expect(css).toContain('#dsh-ego-fullscreen')
  })

  it('opens an overlay with the title, accessible controls and semantic labels', () => {
    open()
    const layer = document.getElementById('dsh-ego-fullscreen')
    expect(layer).not.toBeNull()
    expect(layer!.querySelector('.dsh-ego-fs-title')!.textContent).toBe('Agent Page')
    expect(Array.from(document.querySelectorAll('.dsh-ego-fs-btn')).map((b) => b.textContent)).toEqual(['−', 'Reset', '+', '×'])
    expect(document.querySelectorAll('.dsh-ego-fs-btn')).toHaveLength(4)
    expect(button('Reset').title).toBe('Reset')
    expect(button('×').title).toBe('Close preview')
    expect(document.querySelectorAll('.dsh-ego-back')).toHaveLength(0)
    expect(document.querySelectorAll('#dsh-ego-fs-styles')).toHaveLength(1)
  })

  it('closes on Escape and can be reopened with a fresh listener', () => {
    open()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.getElementById('dsh-ego-fullscreen')).toBeNull()
    expect(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))).not.toThrow()
    open('Second preview')
    expect(document.querySelector('.dsh-ego-fs-title')!.textContent).toBe('Second preview')
    expect(document.querySelectorAll('#dsh-ego-fs-styles')).toHaveLength(1)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.getElementById('dsh-ego-fullscreen')).toBeNull()
  })

  it('fits on image load, zooms at the wheel anchor, and Reset restores fit', () => {
    open()
    const body = document.querySelector<HTMLElement>('.dsh-ego-fs-body')!
    const img = document.querySelector<HTMLImageElement>('.dsh-ego-fs-img')!
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 800 })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 800 })
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 1000 })
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 500 })
    img.dispatchEvent(new Event('load'))
    expect(img.style.transform).toBe('translate(0px, 200px) scale(0.8)')
    const wheel = new WheelEvent('wheel', { deltaY: -100, clientX: 400, clientY: 400, bubbles: true, cancelable: true })
    body.dispatchEvent(wheel)
    expect(img.style.transform).not.toBe('translate(0px, 200px) scale(0.8)')
    expect(img.style.transform).not.toContain('scale(0.8)')
    button('Reset').click()
    expect(img.style.transform).toBe('translate(0px, 200px) scale(0.8)')
    button('+').click()
    expect(img.style.transform).not.toBe('translate(0px, 200px) scale(0.8)')
    button('Reset').click()
    expect(img.style.transform).toBe('translate(0px, 200px) scale(0.8)')
  })

  it('closes on image error and from the close button', () => {
    open()
    document.querySelector('.dsh-ego-fs-img')!.dispatchEvent(new Event('error'))
    expect(document.getElementById('dsh-ego-fullscreen')).toBeNull()
    open()
    button('×').click()
    expect(document.getElementById('dsh-ego-fullscreen')).toBeNull()
  })
})

describe('source wiring contracts', () => {
  it('routes both floating and sidebar buttons through previewScreenshot with cached fallback', () => {
    expect(clientSrc).toContain("bcdpRoute('/api/bcdp/screenshot')")
    expect(clientSrc).toContain('function previewScreenshot(')
    const calls = clientSrc.match(/previewScreenshot\(String\((?:current\.targetId|state\.currentTargetId)/g) ?? []
    expect(calls).toHaveLength(2)
    const fallbacks = clientSrc.match(/frameCache\.get\(String\(/g) ?? []
    expect(fallbacks.length).toBeGreaterThanOrEqual(2)
    expect(clientSrc).not.toContain('function openFullscreenPreview')
    expect(clientSrc).not.toContain("document.getElementById('dsh-ego-fs-styles')")
    expect(clientSrc).not.toContain('.dsh-ego-fs-head')
    expect(clientSrc).toContain("import { openFullscreenPreview } from './screenshot-preview'")
  })

  it('keeps the sidebar dot and status text in one badge without the flex:1 status span', () => {
    expect((clientSrc.match(/className: 'dsh-ego-side-livebadge'/g) ?? [])).toHaveLength(1)
    expect(clientSrc).toContain("style: { flex: '0 1 auto', minWidth: 0 }")
    expect(clientSrc).not.toContain("h('span', { style: { flex: 1 } }")
  })

  it('ships bilingual preview labels and no misleading 1:1 reset label', () => {
    expect(localeSrc).toContain("closePreview: 'Close preview'")
    expect(localeSrc).toContain("closePreview: '关闭预览'")
    expect(clientSrc).toContain("Object.assign(watchEn, SCREENSHOT_COPY_EN)")
    expect(clientSrc).toContain("Object.assign(watchZh, SCREENSHOT_COPY_ZH)")
    expect(previewSrc).not.toContain("'1:1'")
    expect(previewSrc).toContain("wt('closePreview')")
    expect(previewSrc).toContain("wt('zoomReset')")
  })
})
