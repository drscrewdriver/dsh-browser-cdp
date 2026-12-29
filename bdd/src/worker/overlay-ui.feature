# @bdd-source: src/worker/overlay-ui.ts
# @bdd-anchor: OVERLAY_BINDING
# @bdd-anchor: OVERLAY_ID_BALL
# @bdd-anchor: OVERLAY_ID_PANEL
# @bdd-anchor: OVERLAY_ID_STYLE
# @bdd-anchor: OVERLAY_ACTIONS
# @bdd-anchor: OverlayAction
# @bdd-hash: f48f7ea9871a

Feature: worker/overlay-ui
  作为本仓维护者
  我需要 src/worker/overlay-ui.ts 的对外行为被规格化描述
  以便该文件的公开契约被改动时能先被门禁拦下

  Scenario: 【现状】worker/overlay-ui 的导出面与锚点一致
    Given 源码文件 "src/worker/overlay-ui.ts" 存在于当前工作树
    And 其导出面包含 `OVERLAY_BINDING`、`OVERLAY_ID_BALL`、`OVERLAY_ID_PANEL`、`OVERLAY_ID_STYLE`、`OVERLAY_ACTIONS`、`OverlayAction`
    When 运行本仓门禁测试（含 bdd-anchors 核对）
    Then 镜像 bdd/src/worker/overlay-ui.feature 的锚点与源码导出一一对应

  Scenario: 【现状】worker/overlay-ui 的镜像与源码同 commit 维护
    Given 源码文件 "src/worker/overlay-ui.ts" 的内容指纹记录在镜像头部
    When 源码被修改而镜像未随之重生成
    Then `npm run bdd:check` 列出该镜像漂移并退码 1
