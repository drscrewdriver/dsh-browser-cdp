# @bdd-source: src/record/record-trace.ts
# @bdd-anchor: TRACE_VERSION
# @bdd-anchor: TRACE_REQUEST_CAP
# @bdd-anchor: TRACE_CHANNEL
# @bdd-anchor: Step
# @bdd-anchor: RequestEntry
# @bdd-anchor: TraceV3
# @bdd-hash: 84439d3e7711

Feature: record/record-trace
  作为本仓维护者
  我需要 src/record/record-trace.ts 的对外行为被规格化描述
  以便该文件的公开契约被改动时能先被门禁拦下

  Scenario: 【现状】record/record-trace 的导出面与锚点一致
    Given 源码文件 "src/record/record-trace.ts" 存在于当前工作树
    And 其导出面包含 `TRACE_VERSION`、`TRACE_REQUEST_CAP`、`TRACE_CHANNEL`、`Step`、`RequestEntry`、`TraceV3`
    When 运行本仓门禁测试（含 bdd-anchors 核对）
    Then 镜像 bdd/src/record/record-trace.feature 的锚点与源码导出一一对应

  Scenario: 【现状】record/record-trace 的镜像与源码同 commit 维护
    Given 源码文件 "src/record/record-trace.ts" 的内容指纹记录在镜像头部
    When 源码被修改而镜像未随之重生成
    Then `npm run bdd:check` 列出该镜像漂移并退码 1
