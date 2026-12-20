/**
 * src/client/fit-locale.ts — 「纵向填充」按钮的词条（zh/en 双份）。
 *
 * 单独一个文件的理由同 `headless-locale.ts`：`tests/locale-guard.test.ts` 对客户端
 * 源码做硬编码中文棘轮，A-pair（{ en, zh } 内联双语）只降不升；词条放这里既不抬基线，
 * 也不丢译文，`index.ts` 只引用（`Object.assign` 进 watchEn/watchZh，`wt()` 仍是唯一取词路径）。
 */

/** 每条的键与 `wt()` 的键同名。 */
export const FIT_EN: Record<string, string> = {
  fitLabel: 'Fill vertically',
  fitHint: 'Fill the panel height and keep the current viewport aspect ratio; click again to release back to the previous size',
  fitTooNarrow: 'The panel is too narrow to fill (needs 240px or more)',
}

export const FIT_ZH: Record<string, string> = {
  fitLabel: '纵向填充',
  fitHint: '铺满面板高度并保持当前视口宽高比；再点一次释放回原尺寸',
  fitTooNarrow: '面板太窄，无法纵向填充（需 240px 以上）',
}
