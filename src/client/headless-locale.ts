/**
 * src/client/headless-locale.ts — 「本地浏览器窗口」三个字段的词条（zh/en 双份）。
 *
 * 为什么单独一个文件：本仓的 locale 守卫（`tests/locale-guard.test.ts`）对客户端
 * 源码做硬编码中文棘轮，A-pair（`{ en, zh }` 内联双语）只降不升。1.22.0 的三态
 * 开关文案较长且要中英对照，放这里既不抬高基线，也不丢词条；`index.ts` 只引用。
 *
 * 1.34.0 P1-C（T7）追加 `headlessShell`：形态是 headless 时的「用哪个二进制」，
 * 与三态形态正交，所以单独一行字段而不是第四个形态值。
 *
 * 文案要点（R5）：三态语义、win32 无头 = 观察窗约 1 fps 而截图/读/点击不受影响、
 * 运行期切换会重启浏览器并重开 URL（未提交表单与 console 会丢）。
 */

/** 每条文案是 `[标题, 描述]`。 */
export const HEADLESS_COPY: {
  zh: Record<string, [string, string]>
  en: Record<string, [string, string]>
} = {
  zh: {
    localHeadless: [
      '本地浏览器窗口（自动 / 无头 / 有头）',
      'auto（默认）= 按平台自动：Windows/macOS 出窗口，Linux 无桌面则无头；auto 还会在需要人工介入时（bcdp_wait_for_human / bcdp_space op=handoff）把窗口弹出来。headless = 永不弹窗（Windows 上会退回软件渲染：观察窗约 1 fps，截图/读页面/点击不受影响）。headed = 始终出窗口。运行期可用 bcdp_space({op:"window"}) 切换，切换会重启浏览器并重开当前 URL，未提交的表单内容和 console 状态会丢失',
    ],
    autoHeadedOnHuman: [
      'auto：人工介入时弹窗',
      '开（默认）= auto 模式下 bcdp_wait_for_human / bcdp_space op=handoff 先把受管浏览器升级为有头窗口——无头浏览器里没人能解验证码。关 = auto 从不自行改变形态。上面选 headless/headed 时本项无效',
    ],
    headlessShell: [
      '无头形态用 chrome-headless-shell',
      '开 = 无头启动改选 Chrome 官方的无窗口内核（chrome-headless-shell）：同一套 CDP、同一套引擎，但走真实合成器渲染，截图不是软件渲染的近似。仅在上面是 headless（或 auto 最终落在无头）时生效；有头形态忽略本项；用户已设 EGO_LINUX_CHROME 或 chromePath 时仍然优先。未安装该内核时自动回退桌面 Chrome——自动探测链把桌面浏览器排在前面，所以它不会被误当默认',
    ],
  },
  en: {
    localHeadless: [
      'Local browser window (auto / headless / headed)',
      'auto (default) = follow the platform: a window on Windows/macOS, headless on Linux without a desktop; auto also shows the window when a human step needs it (bcdp_wait_for_human / bcdp_space op=handoff). headless = never open a window (Windows then falls back to software rendering: the watch panel drops to about 1 fps while screenshot / read / click stay unaffected). headed = always open a window. Switching at runtime with bcdp_space({op:"window"}) restarts the browser and reopens the current URL, so unsaved form input and console state are lost',
    ],
    autoHeadedOnHuman: [
      'auto: show the window on a human step',
      'On (default) = in auto mode, bcdp_wait_for_human or bcdp_space op=handoff first promote the managed browser to a visible window, because a human cannot solve a captcha in a browser with no window. Off = auto never changes the launch shape by itself. No effect when the value above is headless/headed',
    ],
    headlessShell: [
      'Headless form: use chrome-headless-shell',
      'On = a headless launch prefers Chrome official no-UI kernel (chrome-headless-shell): same CDP, same engines, but it renders with the real compositor, so screenshots are not software-rendered approximations. Only consulted when the shape above is headless (or auto resolved headless); a headed launch ignores it, and a user-set EGO_LINUX_CHROME or chromePath still wins. Falls back to the desktop browser when the kernel is not installed — the auto-detection chain ranks desktop browsers first, so the kernel never becomes the quiet default',
    ],
  },
}
