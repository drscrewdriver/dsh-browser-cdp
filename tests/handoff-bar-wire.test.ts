import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 纯模块的测试（tests/handoff-bar.test.ts）证明模型算得对，这一条证明**它真的被接上了**：
// 一个算得再对、面板上没人调用的横幅等于没有。断言直接读源码，所以删掉任何一处接线都会红。

const HERE = dirname(fileURLToPath(import.meta.url))
const CLIENT = readFileSync(join(HERE, '..', 'src', 'client', 'index.ts'), 'utf8')
const LOCALES = readFileSync(join(HERE, '..', 'src', 'client', 'locales.ts'), 'utf8')

describe('the handoff bar is wired into the panel, not just importable', () => {
  it('imports the bar model and paints a strip from it', () => {
    expect(CLIENT).toMatch(/import \{ handoffBarModel, handoffButtonHint \} from '\.\/handoff-bar'/)
    expect(CLIENT).toContain('handoffBarModel(state.handoff)')
    expect(CLIENT).toContain('EgoHandoffGuide')
    expect(CLIENT).toContain('dsh-ego-side-handoff')
  })

  it('talks to the host route for both reading and writing the lease', () => {
    expect(CLIENT).toContain("bcdpRoute('/api/bcdp/handoff')")
    // 读：状态轮询；写：两个动词都走同一个 POST，没有第二条路径。
    expect(CLIENT).toMatch(/postJson\(HANDOFF_ROUTE, \{ op: 'status' \}\)/)
    expect(CLIENT).toMatch(/postJson\(HANDOFF_ROUTE, \{ op: op \}\)/)
    expect(CLIENT).toContain('requestHandoff')
  })

  it('asks the host on mount and refreshes while the watch renewal ticks', () => {
    expect(CLIENT).toMatch(/_refreshHandoff\(\)/)
    // 挂载/重连时问一次
    expect(CLIENT).toMatch(/this\._refreshHandoff\(\)\s*\n\s*void \(async function \(\)/)
    // 5s 续期节拍里也问——租约的倒计时会走，横幅不能停在旧秒数上
    expect(CLIENT).toMatch(/self\._refreshHandoff\(\)/)
  })

  it('paints the same strip in the floating panel, from the same model', () => {
    // 两条面板路径（侧栏 Tab / 无侧栏时的浮窗）都必须有这一行，否则一半用户看不到横幅。
    expect(CLIENT).toContain('id="dsh-ego-handoff"')
    expect(CLIENT).toContain('#dsh-ego-handoff.show')
    expect(CLIENT).toMatch(/const applyHandoff = \(lease: any\) => \{[\s\S]*?handoffBarModel\(lease\)/)
    expect(CLIENT).toMatch(/const refreshHandoff = \(\) =>/)
    expect(CLIENT).toContain('HANDOFF_PANEL_ROUTE')
    // 浮窗 render 周期里真的调了它（中间只隔注释，不隔一个大分支）
    expect(CLIENT).toMatch(/maybeShowCaptchaGuide\(\)[\s\S]{0,400}?refreshHandoff\(\)/)
  })

  it('keeps every word of the strip in the dictionary files', () => {
    for (const key of ['handoffTitle', 'handoffDetail', 'handoffWaiting', 'handoffAgentControl', 'handoffRelease', 'handoffTakeover', 'handoffReleaseHint', 'handoffTakeoverHint']) {
      expect(LOCALES, `${key} missing from the en dictionary`).toContain(`${key}:`)
    }
    // zh 与 en 必须成对：只有 en 时中文面板会显示英文（回退不是错误，但那是残缺）。
    const zhBlock = LOCALES.slice(LOCALES.indexOf('SPACE_META_ZH'))
    expect(zhBlock).toContain('handoffTitle:')
    expect(zhBlock).toContain('handoffDetail:')
  })
})
