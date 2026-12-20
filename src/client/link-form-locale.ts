/**
 * src/client/link-form-locale.ts — 连接目标分节的新词条（形态徽标 + 两个激活下拉）。
 *
 * 为什么是独立字典文件：本仓 locale 守卫（tests/locale-guard.test.ts）对客户端
 * 源码做硬编码中文棘轮，写进 index.ts 的 watchZh 会让基线只升不降；守卫把
 * 文件名含 `locale`/`i18n`/`copy` 的文件视为译文所在处。index.ts 启动时把这两张
 * 表 Object.assign 进 watchZh/watchEn，`wt()` 取词路径不变（同 ./locales）。
 */

/** 英文词条（缺 zh 时 `wt` 的最后回退）。 */
export const LINK_FORM_EN: Record<string, string> = {
  linksFormHeaded: 'Headed',
  linksFormHeadless: 'Headless',
  linksFormUnset: 'unset',
  linksFormSplit: 'split',
  linksFormLegacy: 'legacy alias',
  linksFormNoTarget: 'no eligible target',
  linksFormHint: 'Each form activates on its own: a headed target never stands in for a headless one, and an empty reservation reports no-link-for-form instead of borrowing a windowless engine.',
  linksFormStale: 'the stored id no longer names a row',
  formBadgeHeaded: 'HEADED',
  formBadgeHeadless: 'HEADLESS',
  formBadgeShell: 'SHELL',
}

/** 中文词条。 */
export const LINK_FORM_ZH: Record<string, string> = {
  linksFormHeaded: '有窗',
  linksFormHeadless: '无窗',
  linksFormUnset: '未指定',
  linksFormSplit: '双储备',
  linksFormLegacy: '旧别名投影',
  linksFormNoTarget: '无可选目标',
  linksFormHint: '每种形态各自激活：有窗目标不会替无窗目标兜底，空储备报「该形态无目标」，绝不借用无窗引擎。',
  linksFormStale: '存下的 id 已不对应任何行',
  formBadgeHeaded: '有窗',
  formBadgeHeadless: '无窗',
  formBadgeShell: '无头壳',
}
