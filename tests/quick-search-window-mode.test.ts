/**
 * 1.22.0 — quick-search 通道的窗口形态三态（`QuickSearchWindowMode`）。
 *
 * 为什么这个契约值得单独钉住：`quickSearchOptions.headless` 是 dsh-browser-cdp
 * 暴露给 union-search 的**跨插件服务面**。1.22.0 之前它是布尔，只能表达
 * 「一上来就有头」(false) 或「无头起步、撞墙可升级」(true/缺省) —— 没有第三个答案。
 * 而「钉死无头、撞墙也不弹窗」是无人值守场景真正要的东西，布尔表达不了，
 * 于是被静默丢掉：上层以为配了不弹窗，实际撞墙照样弹窗。
 *
 * 本文件钉住三件事：
 *   ① 归一化：三态 + legacy 布尔 + 手改字符串都收敛到同一个值；
 *   ② 启动形态：auto/headless 无头起，headed 有头起；
 *   ③ 缺省：不传 = auto（老调用方零变化）。
 */
import { describe, it, expect } from 'vitest'

import {
  normalizeQuickSearchWindowMode,
  quickSearchStartsWithHeadless,
} from '../src/search-chrome.ts'

describe('normalizeQuickSearchWindowMode: canonical three-state', () => {
  it('keeps the three canonical values', () => {
    expect(normalizeQuickSearchWindowMode('auto')).toBe('auto')
    expect(normalizeQuickSearchWindowMode('headless')).toBe('headless')
    expect(normalizeQuickSearchWindowMode('headed')).toBe('headed')
  })

  it('maps the legacy boolean shape (1.20/1.21 callers)', () => {
    expect(normalizeQuickSearchWindowMode(true)).toBe('headless')
    expect(normalizeQuickSearchWindowMode(false)).toBe('headed')
  })

  it('accepts hand-edited string spellings', () => {
    expect(normalizeQuickSearchWindowMode('true')).toBe('headless')
    expect(normalizeQuickSearchWindowMode('false')).toBe('headed')
  })

  it('defaults to auto for a missing or dirt value', () => {
    expect(normalizeQuickSearchWindowMode(undefined)).toBe('auto')
    expect(normalizeQuickSearchWindowMode(null)).toBe('auto')
    expect(normalizeQuickSearchWindowMode('')).toBe('auto')
    expect(normalizeQuickSearchWindowMode('bogus')).toBe('auto')
    expect(normalizeQuickSearchWindowMode(42)).toBe('auto')
  })
})

describe('quickSearchStartsWithHeadless: startup shape', () => {
  it('auto and headless both start windowless', () => {
    // 关键区分：两者的差别只在「撞墙后允不允许升级」，不在启动参数。
    expect(quickSearchStartsWithHeadless('auto')).toBe(true)
    expect(quickSearchStartsWithHeadless('headless')).toBe(true)
  })

  it('headed starts visible', () => {
    expect(quickSearchStartsWithHeadless('headed')).toBe(false)
  })

  it('is the identity of the old boolean, so 1.20/1.21 behaviour is preserved', () => {
    // 旧契约：`headless !== false`。三态下 auto/headless 都满足，headed 不满足。
    expect(quickSearchStartsWithHeadless(normalizeQuickSearchWindowMode(undefined))).toBe(true)
    expect(quickSearchStartsWithHeadless(normalizeQuickSearchWindowMode(false))).toBe(false)
  })
})
