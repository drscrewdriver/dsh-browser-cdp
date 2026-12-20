/**
 * src/client/fit.ts — 「纵向填充」的纯函数（T22 / P2-A）。
 *
 * 为什么在客户端算：面板的像素布局只有客户端知道（dock 宽、面板高、视口比例），
 * 后端只该收到一个尺寸请求，所以计算留在 client，落盘仍走后端**既有**的
 * `/api/bcdp/window-size`（`src/cast-server.ts:1580`）——零新增协议面（D6）。
 *
 * 语义照 ego 0.17.1 的 `runtime/ego-linux/src/window-fit.mjs`：
 *   · 填充：贴着视口比例把窗口撑到面板高度；宽超出面板时改由宽定高（宁留竖向空档，
 *     不横向溢出）。
 *   · 释放：填充态一旦与当前面板/比例对不上（dock 挪了、面板重排、视口比例换了），
 *     它就过期了，下一次交互释放回填充前的尺寸，而不是在一个旧比例上再填一次。
 *   · 下限：可用宽 < 240 px 不给目标，按钮置灰（太窄的窗口 Chrome 自己也会夹取）。
 */

/** 低于这个面板宽度不做填充：与 ego 的 MIN_WIDTH 同量级，但面板比窗口更窄。 */
export const MIN_FIT_WIDTH = 240

/** 面板宽度变化超过这个像素数就算重排（1px 抖动不算）。 */
export const FIT_PANEL_TOLERANCE_PX = 2

/** 视口宽高比变化超过这个量就算换了比例（16:9 → 4:3 这种量级远大于它）。 */
export const FIT_RATIO_EPSILON = 0.01

/** 要发给 `window-size` 的视口尺寸（后端会按自己的上下限夹取）。 */
export interface FitTarget {
  width: number
  height: number
}

/** 一次填充的记账：填充时用到的面板宽度与视口比例。 */
export interface FitApplied {
  panelW: number
  ratio: number
}

/** 三态：没有填充 / 填充仍然成立 / 填充已过期（该释放）。 */
export type FitRelease = 'none' | 'keep' | 'release'

/** 点了按钮该做什么（纯函数，测试不必起面板）。 */
export type FitClick = { action: 'fit'; target: FitTarget } | { action: 'release' } | { action: 'blocked' }

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : NaN
}

/**
 * 算「铺满面板高度、保持视口比例」的目标尺寸。
 *
 * @returns `null` 表示这条路径不该填充（面板宽度 < minW，或参数不可用）。
 */
export function fitTarget(input: {
  panelW?: unknown
  panelH?: unknown
  ratio?: unknown
  minW?: unknown
}): FitTarget | null {
  const panelW = num(input && input.panelW)
  const panelH = num(input && input.panelH)
  const ratio = num(input && input.ratio)
  const minW = num(input && input.minW)
  const floor = Number.isFinite(minW) ? minW : MIN_FIT_WIDTH
  if (!Number.isFinite(panelW) || !Number.isFinite(panelH) || !Number.isFinite(ratio)) return null
  if (panelW <= 0 || panelH <= 0 || ratio <= 0) return null
  if (panelW < floor) return null
  // 先按面板高度撑，宽溢出就改由宽定高。
  let height = Math.round(panelH)
  let width = Math.round(height * ratio)
  if (width > panelW) {
    width = Math.round(panelW)
    height = Math.round(width / ratio)
  }
  if (width < floor || width <= 0 || height <= 0) return null
  return { width, height }
}

/** 视口当前尺寸是否已经是这个填充目标（±1px 算同一档）。 */
export function fitIsCurrent(target: FitTarget | null, viewport: { width?: unknown; height?: unknown } | null | undefined): boolean {
  if (!target || !viewport) return false
  const w = num(viewport.width)
  const h = num(viewport.height)
  if (!Number.isFinite(w) || !Number.isFinite(h)) return false
  return Math.abs(w - target.width) <= 1 && Math.abs(h - target.height) <= 1
}

/**
 * 填充还成不成立：面板宽度/视口比例一挪，填出来的尺寸就不再贴面板了。
 *
 * `none` = 本来没填充；`keep` = 仍然贴；`release` = 过期了，该释放。
 */
export function fitsToRelease(
  applied: FitApplied | null | undefined,
  next: { panelW?: unknown; ratio?: unknown },
): FitRelease {
  if (!applied) return 'none'
  const panelW = num(next && next.panelW)
  if (!Number.isFinite(panelW)) return 'release'
  if (Math.abs(panelW - applied.panelW) > FIT_PANEL_TOLERANCE_PX) return 'release'
  const ratio = num(next && next.ratio)
  if (Number.isFinite(ratio) && Math.abs(ratio - applied.ratio) > FIT_RATIO_EPSILON) return 'release'
  return 'keep'
}

/**
 * 按钮那一下：没填充就填，填充且仍成立就释放，填充但已过期也释放（换新尺寸）。
 * 宽度不够时 `blocked`，调用方据此给一句提示而不发请求。
 */
export function fitClick(input: {
  applied?: FitApplied | null
  panelW?: unknown
  panelH?: unknown
  ratio?: unknown
  minW?: unknown
}): FitClick {
  const applied = input && input.applied ? input.applied : null
  const panelW = num(input && input.panelW)
  const ratio = num(input && input.ratio)
  if (applied) {
    const verdict = fitsToRelease(applied, { panelW, ratio })
    return verdict === 'keep' || verdict === 'release' ? { action: 'release' } : { action: 'release' }
  }
  const target = fitTarget(input)
  return target ? { action: 'fit', target } : { action: 'blocked' }
}
