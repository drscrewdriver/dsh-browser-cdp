/**
 * Capture-settings copy (en/zh) kept out of the client bundle's inline
 * `{ en, zh }` pairs so the locale ratchet (tests/locale-guard.test.ts) does
 * not grow. Issue #59: stalled-stream recovery copy.
 */
export const CAPTURE_COPY: {
  zh: Record<string, [string, string]>
  en: Record<string, [string, string]>
} = {
  zh: {
    cdpBackstopIntervalMs: [
      'CDP 恢复间隔（ms）',
      '停流时重启 screencast 的间隔；仅在开启「CDP 截图兜底」时用作截图周期',
    ],
    cdpBackstopScreenshot: [
      'CDP 截图兜底',
      '旧行为：停流时周期性截图，部分 Chromium/GPU 下会让被观察页面整页闪烁（issue #59）；默认关 = 改为重启 screencast、不截图',
    ],
  },
  en: {
    cdpBackstopIntervalMs: [
      'CDP recovery interval (ms)',
      'Restart cadence for a stalled screencast; only used as the screenshot period when "CDP screenshot backstop" is on',
    ],
    cdpBackstopScreenshot: [
      'CDP screenshot backstop',
      'Legacy: periodically screenshot a stalled stream. May make the observed page flash (issue #59); off (default) = restart the screencast instead, no screenshot',
    ],
  },
}
