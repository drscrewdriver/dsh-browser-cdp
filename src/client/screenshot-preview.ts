// Fullscreen screenshot preview: a browser-only overlay with fit/zoom/pan controls.
// Kept outside index.ts so geometry and DOM interaction are directly testable.

export interface PreviewView {
	scale: number
	tx: number
	ty: number
}

export const PREVIEW_MIN_SCALE = 0.05
export const PREVIEW_MAX_SCALE = 40

/** Fit an image inside a viewport, centered. Invalid dimensions return null. */
export function fitView(iw: number, ih: number, bw: number, bh: number): PreviewView | null {
	if (!Number.isFinite(iw) || !Number.isFinite(ih) || !Number.isFinite(bw) || !Number.isFinite(bh)) return null
	if (iw <= 0 || ih <= 0 || bw <= 0 || bh <= 0) return null
	const scale = Math.min(bw / iw, bh / ih)
	return { scale, tx: (bw - iw * scale) / 2, ty: (bh - ih * scale) / 2 }
}

/** Zoom around a viewport anchor, clamping the scale and keeping the anchor fixed. */
export function zoomViewAt(v: PreviewView, cx: number, cy: number, factor: number): PreviewView {
	const raw = v.scale * factor
	const scale = Math.min(PREVIEW_MAX_SCALE, Math.max(PREVIEW_MIN_SCALE, raw))
	const k = scale / v.scale
	return { scale, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k }
}

const PREVIEW_CSS = [
	'#dsh-ego-fullscreen { position:fixed; inset:0; z-index:10000; display:flex; flex-direction:column; background:rgba(10,10,12,.96); color:#f5f5f7; }',
	'.dsh-ego-fs-head { display:flex; align-items:center; gap:8px; padding:10px 14px; flex:0 0 auto; border-bottom:1px solid rgba(255,255,255,.08); }',
	'.dsh-ego-fs-title { font-size:12.5px; font-weight:600; flex:1 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
	'.dsh-ego-fs-hint { font-size:11px; color:#86868b; flex:0 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
	'.dsh-ego-fs-btn { background:rgba(255,255,255,.12); color:#f5f5f7; border:1px solid rgba(255,255,255,.12); border-radius:7px; cursor:pointer; font-size:11px; padding:3px 9px; display:inline-flex; align-items:center; gap:4px; flex:none; white-space:nowrap; max-width:100%; transition:background .15s ease; }',
	'.dsh-ego-fs-btn:hover { background:rgba(255,255,255,.2); }',
	'.dsh-ego-fs-body { position:relative; flex:1 1 auto; overflow:hidden; cursor:grab; touch-action:none; }',
	'.dsh-ego-fs-body.dragging { cursor:grabbing; }',
	'.dsh-ego-fs-img { position:absolute; left:0; top:0; transform-origin:0 0; max-width:none; max-height:none; user-select:none; -webkit-user-select:none; pointer-events:none; border-radius:4px; box-shadow:0 8px 40px rgba(0,0,0,.55); }',
].join('')

/** Inject the overlay CSS once per document; the layer must not depend on PANEL_CSS. */
export function ensurePreviewStyles(doc: Document = document): void {
	if (doc.getElementById('dsh-ego-fs-styles') !== null) return
	const style = doc.createElement('style')
	style.id = 'dsh-ego-fs-styles'
	style.textContent = PREVIEW_CSS
	doc.head.appendChild(style)
}

const previewKeyHandlers = new WeakMap<Document, (e: KeyboardEvent) => void>()

/** Remove the overlay and its capture-phase Escape listener for this document. */
export function closeFullscreenPreview(doc: Document = document): void {
	const existing = doc.getElementById('dsh-ego-fullscreen')
	if (existing) existing.remove()
	const handler = previewKeyHandlers.get(doc)
	if (handler) {
		doc.removeEventListener('keydown', handler, true)
		previewKeyHandlers.delete(doc)
	}
}

/** Open a fullscreen screenshot preview: wheel zoom at cursor, drag pan, dblclick reset, Esc close. */
export function openFullscreenPreview(dataUrl: string, title: string, wt: (key: string, params?: Record<string, unknown>) => string, doc: Document = document): void {
	if (typeof dataUrl !== 'string' || dataUrl === '') return
	closeFullscreenPreview(doc)
	ensurePreviewStyles(doc)
	const layer = doc.createElement('div')
	layer.id = 'dsh-ego-fullscreen'
	const head = doc.createElement('div')
	head.className = 'dsh-ego-fs-head'
	const titleEl = doc.createElement('div')
	titleEl.className = 'dsh-ego-fs-title'
	titleEl.textContent = title || wt('fsPreviewTitle')
	head.appendChild(titleEl)
	const hintEl = doc.createElement('div')
	hintEl.className = 'dsh-ego-fs-hint'
	hintEl.textContent = wt('fsHint')
	head.appendChild(hintEl)
	const body = doc.createElement('div')
	body.className = 'dsh-ego-fs-body'
	const img = doc.createElement('img')
	img.className = 'dsh-ego-fs-img'
	img.alt = title || wt('fsPreviewTitle')
	const view: PreviewView = { scale: 1, tx: 0, ty: 0 }
	const apply = () => {
		img.style.transform = 'translate(' + view.tx + 'px, ' + view.ty + 'px) scale(' + view.scale + ')'
	}
	const bodyBox = () => {
		const win = doc.defaultView || window
		return {
			w: body.clientWidth || win.innerWidth,
			h: body.clientHeight || win.innerHeight,
		}
	}
	const fit = () => {
		const box = bodyBox()
		const next = fitView(img.naturalWidth || 0, img.naturalHeight || 0, box.w, box.h)
		if (!next) return
		view.scale = next.scale
		view.tx = next.tx
		view.ty = next.ty
		apply()
	}
	const zoomAt = (cx: number, cy: number, factor: number) => {
		const next = zoomViewAt(view, cx, cy, factor)
		view.scale = next.scale
		view.tx = next.tx
		view.ty = next.ty
		apply()
	}
	const zoomBy = (factor: number) => {
		const box = bodyBox()
		zoomAt(box.w / 2, box.h / 2, factor)
	}
	const headBtn = (label: string, buttonTitle: string, onClick: () => void) => {
		const b = doc.createElement('button')
		b.type = 'button'
		b.className = 'dsh-ego-fs-btn'
		b.textContent = label
		b.title = buttonTitle
		b.addEventListener('click', onClick)
		head.appendChild(b)
		return b
	}
	headBtn('−', wt('zoomOut'), () => zoomBy(1 / 1.25))
	headBtn(wt('zoomReset'), wt('zoomReset'), () => fit())
	headBtn('+', wt('zoomIn'), () => zoomBy(1.25))
	headBtn('×', wt('closePreview'), () => closeFullscreenPreview(doc))
	img.addEventListener('load', fit)
	img.addEventListener('error', () => closeFullscreenPreview(doc))
	let dragging = false
	let lastX = 0
	let lastY = 0
	body.addEventListener('pointerdown', (e: PointerEvent) => {
		if (e.button !== 0) return
		dragging = true
		lastX = e.clientX
		lastY = e.clientY
		body.classList.add('dragging')
		try { body.setPointerCapture(e.pointerId) } catch { /* jsdom has no pointer capture */ }
	})
	body.addEventListener('pointermove', (e: PointerEvent) => {
		if (!dragging) return
		view.tx += e.clientX - lastX
		view.ty += e.clientY - lastY
		lastX = e.clientX
		lastY = e.clientY
		apply()
	})
	const endDrag = (e: PointerEvent) => {
		if (!dragging) return
		dragging = false
		body.classList.remove('dragging')
		try { body.releasePointerCapture(e.pointerId) } catch { /* jsdom has no pointer capture */ }
	}
	body.addEventListener('pointerup', endDrag)
	body.addEventListener('pointercancel', endDrag)
	body.addEventListener('wheel', (e: WheelEvent) => {
		e.preventDefault()
		const rect = body.getBoundingClientRect()
		zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015))
	}, { passive: false })
	body.addEventListener('dblclick', () => fit())
	img.src = dataUrl
	body.appendChild(img)
	layer.appendChild(head)
	layer.appendChild(body)
	doc.body.appendChild(layer)
	const keyHandler = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault()
			e.stopPropagation()
			closeFullscreenPreview(doc)
		}
	}
	previewKeyHandlers.set(doc, keyHandler)
	doc.addEventListener('keydown', keyHandler, true)
}
