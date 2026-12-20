/**
 * gap-client-a —— 客户端文案/指引面的补测（test-shadow 列出的 4 个未引用文件的 A 组）。
 *
 * 为什么要测：这 4 个文件都是"纯数据字典"，没有任何运行时分支，删掉、串位、
 * 少一个语言、把技术 token 翻成中文，插件都照常启动——只有人看面板时才发现。
 * 所以这里把"每个 locale 都在、键位对齐、技术 token 不译"钉成断言。
 */
import { describe, it, expect } from 'vitest'
import { BROWSER_CDP_GUIDE_STEPS } from '../src/client/guide-steps.ts'
import { HEADLESS_COPY } from '../src/client/headless-locale.ts'
import { MOLI_LABEL, MOLI_COPY_EN, MOLI_COPY_ZH } from '../src/client/moli-locale.ts'
import { OBSCURA_LABEL, OBSCURA_COPY_EN, OBSCURA_COPY_ZH } from '../src/client/obscura-locale.ts'

const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/
const LOCALES = ['zh', 'en', 'ja', 'ko', 'fr', 'de', 'it', 'ru', 'es', 'pt'] as const

describe('guide-steps：10 语 4 步引导', () => {
  it('每个 locale 都在，且都是 4 步、标题与正文非空', () => {
    expect(Object.keys(BROWSER_CDP_GUIDE_STEPS).sort()).toEqual([...LOCALES].sort())
    const bad: string[] = []
    for (const locale of LOCALES) {
      const steps = BROWSER_CDP_GUIDE_STEPS[locale]
      if (!steps) {
        bad.push(locale + ': missing')
        continue
      }
      if (steps.length !== 4) bad.push(locale + ': ' + steps.length + ' step(s)')
      steps.forEach((s, i) => {
        if (!s.title.trim()) bad.push(locale + '[' + i + ']: empty title')
        if (!s.body.trim()) bad.push(locale + '[' + i + ']: empty body')
      })
    }
    expect(bad).toEqual([])
  })

  it('首步是 dsh-union-search 联合能力位，且技术 token 不译', () => {
    const problems: string[] = []
    for (const locale of LOCALES) {
      const steps = BROWSER_CDP_GUIDE_STEPS[locale] ?? []
      const first = steps[0]
      if (!first) continue
      if (!first.body.includes('dsh-union-search')) problems.push(locale + ': first body lost dsh-union-search')
      if (!first.title.includes('dsh-union-search')) problems.push(locale + ': first title lost dsh-union-search')
      // 懒注入那一步必须点名常驻入口工具 bcdp_help（译名化会让用户找不到工具）
      const lazy = steps[2]
      if (!lazy || !lazy.body.includes('bcdp_help')) problems.push(locale + ': step 3 lost bcdp_help')
      // 第二步给的是连接目标顺序（ego / Tabbit 是通道名，不译）
      const attach = steps[1]
      if (!attach || !attach.body.includes('ego') || !attach.body.includes('Tabbit')) {
        problems.push(locale + ': step 2 lost ego/Tabbit')
      }
    }
    expect(problems).toEqual([])
  })
})

describe('headless-locale：本地浏览器窗口三态文案', () => {
  it('zh/en 键位对齐，且每条都是 [标题, 描述] 两段非空', () => {
    expect(Object.keys(HEADLESS_COPY.zh).sort()).toEqual(Object.keys(HEADLESS_COPY.en).sort())
    const bad: string[] = []
    for (const locale of ['zh', 'en'] as const) {
      const dict = HEADLESS_COPY[locale]
      for (const [key, value] of Object.entries(dict)) {
        if (value.length !== 2) bad.push(locale + '.' + key + ': ' + value.length + ' part(s)')
        if (!value[0].trim() || !value[1].trim()) bad.push(locale + '.' + key + ': empty part')
      }
    }
    expect(bad).toEqual([])
  })

  it('三个字段都在，且覆盖三态语义与运行期切换的代价', () => {
    for (const locale of ['zh', 'en'] as const) {
      expect(Object.keys(HEADLESS_COPY[locale]).sort()).toEqual(['autoHeadedOnHuman', 'headlessShell', 'localHeadless'])
    }
    const zh = HEADLESS_COPY.zh.localHeadless[1]
    const en = HEADLESS_COPY.en.localHeadless[1]
    // 三态词必须能对上开关的三个取值
    for (const token of ['auto', 'headless', 'headed']) {
      expect(zh).toContain(token)
      expect(en).toContain(token)
    }
    // 运行期切换会重启浏览器并丢未提交表单 —— 这是用户最容易踩的代价，必须写在文案里
    for (const text of [zh, en]) {
      expect(text).toContain('bcdp_space')
      expect(text).toMatch(/restart|重启/)
      expect(text).toMatch(/URL/)
    }
    expect(HEADLESS_COPY.zh.autoHeadedOnHuman[1]).toContain('bcdp_wait_for_human')
    expect(HEADLESS_COPY.en.autoHeadedOnHuman[1]).toContain('bcdp_wait_for_human')
    // P1-C: 形态选择不是第四个形态值 —— 文案必须点明「只有在无头形态才生效」，
    // 否则用户会以为它是「始终用内核」的总开关。
    for (const text of [HEADLESS_COPY.zh.headlessShell[1], HEADLESS_COPY.en.headlessShell[1]]) {
      expect(text).toContain('chrome-headless-shell')
      expect(text).toMatch(/headless/)
    }
  })
})

describe('moli-locale / obscura-locale：通道词条双语对齐', () => {
  it('moli 的 en/zh 键位一致，且布局枚举值与徽章不成对漂移', () => {
    expect(Object.keys(MOLI_COPY_EN).sort()).toEqual(Object.keys(MOLI_COPY_ZH).sort())
    // 布局枚举是 CDP 的 wire 值，两种语言必须是同一个字面量
    expect(MOLI_COPY_ZH.linksMoliLayoutMock).toBe(MOLI_COPY_EN.linksMoliLayoutMock)
    expect(MOLI_COPY_ZH.linksMoliLayoutLazy).toBe(MOLI_COPY_EN.linksMoliLayoutLazy)
    expect(MOLI_COPY_ZH.linksMoliLayoutRealtime).toBe(MOLI_COPY_EN.linksMoliLayoutRealtime)
    expect(MOLI_COPY_EN.badgeMoli).toContain('MOLI')
    expect(MOLI_COPY_ZH.badgeMoli).toContain('MOLI')
    expect(MOLI_LABEL).toContain('Moli')
    // 英文面不得混入 CJK（漏译时最典型的形态是英文缺键、中文补位）
    for (const [key, value] of Object.entries(MOLI_COPY_EN)) {
      if (CJK.test(value)) throw new Error('CJK leaked into MOLI_COPY_EN.' + key + ': ' + value)
    }
  })

  it('obscura 的 en/zh 键位一致，且英文面不含 CJK、徽章含通道名', () => {
    expect(Object.keys(OBSCURA_COPY_EN).sort()).toEqual(Object.keys(OBSCURA_COPY_ZH).sort())
    expect(OBSCURA_LABEL).toContain('Obscura')
    expect(OBSCURA_COPY_ZH.badgeObscuraHeadless).toMatch(CJK)
    expect(OBSCURA_COPY_EN.badgeObscuraHeadless).not.toMatch(CJK)
    for (const [key, value] of Object.entries(OBSCURA_COPY_EN)) {
      if (CJK.test(value)) throw new Error('CJK leaked into OBSCURA_COPY_EN.' + key + ': ' + value)
    }
  })
})
