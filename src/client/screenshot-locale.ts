// Screenshot preview copy. Kept in its own locale module so the locale guard treats
// these strings as translations rather than new hard-coded UI text in index.ts.

export const SCREENSHOT_COPY_EN = {
	screenshot: 'Screenshot',
	screenshotHint: 'Capture a high-resolution screenshot of this page and preview it full screen',
	screenshotFailed: 'Screenshot failed',
	fsPreviewTitle: 'Screenshot preview',
	closePreview: 'Close preview',
	zoomIn: 'Zoom in',
	zoomOut: 'Zoom out',
	zoomReset: 'Reset',
	fsHint: 'Scroll to zoom · drag to pan · double-click to reset · Esc to close',
} as const

export const SCREENSHOT_COPY_ZH = {
	screenshot: '截图',
	screenshotHint: '截取当前页面的高清截图并全屏预览',
	screenshotFailed: '截图失败',
	fsPreviewTitle: '截图预览',
	closePreview: '关闭预览',
	zoomIn: '放大',
	zoomOut: '缩小',
	zoomReset: '复位',
	fsHint: '滚轮缩放 · 拖动平移 · 双击复位 · Esc 关闭',
} as const
