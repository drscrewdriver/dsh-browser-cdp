// client-fit.test.ts — 纵向填充的纯函数（T22 / P2-A）。
// 断言都打在 fit.ts 上：面板布局不进测试，只锁语义。
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { fitTarget, fitIsCurrent, fitsToRelease, fitClick, MIN_FIT_WIDTH } from "../src/client/fit.ts";

const here = dirname(fileURLToPath(import.meta.url));
const clientSrc = readFileSync(resolve(here, "../src/client/index.ts"), "utf8");

describe("fitTarget — 铺满面板高度且保持视口比例", () => {
  it("fills the panel height and keeps the viewport ratio within 1px", () => {
    const target = fitTarget({ panelW: 600, panelH: 400, ratio: 4 / 3 })
    expect(target).not.toBeNull()
    const t = target!
    expect(t.height).toBe(400)
    expect(Math.abs(t.width - 400 * (4 / 3))).toBeLessThanOrEqual(1)
    expect(Math.abs(t.width / t.height - 4 / 3)).toBeLessThan(1 / 400)
  })

  it("caps by the panel width when the height would overflow it", () => {
    // 4:3 在 800 宽的面板上，撑满 600 高需要 800 宽；面板只有 400 宽 -> 由宽定高。
    const target = fitTarget({ panelW: 400, panelH: 600, ratio: 4 / 3 })
    expect(target).not.toBeNull()
    const t = target!
    expect(t.width).toBe(400)
    expect(t.height).toBe(300)
  })

  it("a 16:9 viewport in a squarer panel is bounded by the width, not the height", () => {
    const t = fitTarget({ panelW: 800, panelH: 600, ratio: 16 / 9 })!
    expect(t.width).toBe(800)
    expect(t.height).toBe(450)
  })

  it("returns null below the 240px floor (the button greys out)", () => {
    expect(fitTarget({ panelW: MIN_FIT_WIDTH - 1, panelH: 700, ratio: 16 / 9 })).toBeNull()
    expect(fitTarget({ panelW: MIN_FIT_WIDTH, panelH: 700, ratio: 16 / 9 })).not.toBeNull()
  })

  it("refuses unusable input instead of inventing a size", () => {
    expect(fitTarget({ panelW: 800, panelH: 600, ratio: 0 })).toBeNull()
    expect(fitTarget({ panelW: 800, panelH: Number.NaN, ratio: 1.5 })).toBeNull()
  })
})

describe("fitIsCurrent — a viewport already at the target", () => {
  it("accepts ±1px and rejects a real difference", () => {
    const target = { width: 640, height: 360 }
    expect(fitIsCurrent(target, { width: 641, height: 359 })).toBe(true)
    expect(fitIsCurrent(target, { width: 700, height: 360 })).toBe(false)
    expect(fitIsCurrent(target, null)).toBe(false)
  })
})

describe("fitsToRelease — 三态（离开 dock 自动释放的依据）", () => {
  const applied = { panelW: 800, ratio: 16 / 9 }

  it("none when nothing was applied", () => {
    expect(fitsToRelease(null, { panelW: 800, ratio: 16 / 9 })).toBe("none")
  })

  it("keep while the panel and the ratio still agree", () => {
    expect(fitsToRelease(applied, { panelW: 801, ratio: 16 / 9 + 0.005 })).toBe("keep")
  })

  it("release when the panel was re-laid out", () => {
    expect(fitsToRelease(applied, { panelW: 900, ratio: 16 / 9 })).toBe("release")
  })

  it("release when the viewport ratio changed", () => {
    expect(fitsToRelease(applied, { panelW: 800, ratio: 4 / 3 })).toBe("release")
  })
})

describe("fitClick — the button is a two-state toggle", () => {
  it("fits when idle, releases when applied (stale or not)", () => {
    const idle = fitClick({ applied: null, panelW: 800, panelH: 600, ratio: 16 / 9 })
    expect(idle.action).toBe("fit")
    const applied = { panelW: 800, ratio: 16 / 9 }
    expect(fitClick({ applied, panelW: 800, panelH: 600, ratio: 16 / 9 }).action).toBe("release")
    expect(fitClick({ applied, panelW: 900, panelH: 600, ratio: 16 / 9 }).action).toBe("release")
  })

  it("blocks instead of sending a request when the panel is too narrow", () => {
    expect(fitClick({ applied: null, panelW: 120, panelH: 600, ratio: 16 / 9 }).action).toBe("blocked")
  })
})

describe("client wiring — the button goes through the existing window-size channel", () => {
  it("carries the #dsh-ego-fitbtn id next to the maximize button", () => {
    expect(clientSrc).toContain("'dsh-ego-fitbtn'")
    const fitAt = clientSrc.indexOf("'dsh-ego-fitbtn'")
    const maxAt = clientSrc.indexOf("const maximizeBtn")
    expect(fitAt).toBeGreaterThan(-1)
    expect(maxAt).toBeGreaterThan(-1)
  })

  it("reuses panelWindowSize and never invents a new route", () => {
    const buttonBlock = clientSrc.slice(clientSrc.indexOf("'dsh-ego-fitbtn'") - 2000, clientSrc.indexOf("'dsh-ego-fitbtn'") + 4000)
    expect(buttonBlock).toContain("panelWindowSize({")
    expect(buttonBlock).toContain("fitClick({")
    expect(clientSrc).not.toContain("/api/bcdp/fit")
  })
})
