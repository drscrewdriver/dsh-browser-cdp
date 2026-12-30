# @bdd-source: src/upload-file-chooser.ts
# @bdd-anchor: UPLOAD_INVALID_ARGUMENT
# @bdd-anchor: UPLOAD_INVALID_PATH
# @bdd-anchor: UPLOAD_DEFAULT_TIMEOUT_MS
# @bdd-anchor: UploadPlan
# @bdd-anchor: UploadCheck
# @bdd-anchor: UploadIo
# @bdd-hash: afb4a976420b

Feature: upload-file-chooser
  作为本仓维护者
  我需要 src/upload-file-chooser.ts 的对外行为被规格化描述
  以便该文件的公开契约被改动时能先被门禁拦下

  Scenario: 【现状】upload-file-chooser 的导出面与锚点一致
    Given 源码文件 "src/upload-file-chooser.ts" 存在于当前工作树
    And 其导出面包含 `UPLOAD_INVALID_ARGUMENT`、`UPLOAD_INVALID_PATH`、`UPLOAD_DEFAULT_TIMEOUT_MS`、`UploadPlan`、`UploadCheck`、`UploadIo`
    When 运行本仓门禁测试（含 bdd-anchors 核对）
    Then 镜像 bdd/src/upload-file-chooser.feature 的锚点与源码导出一一对应

  Scenario: 【现状】upload-file-chooser 的镜像与源码同 commit 维护
    Given 源码文件 "src/upload-file-chooser.ts" 的内容指纹记录在镜像头部
    When 源码被修改而镜像未随之重生成
    Then `npm run bdd:check` 列出该镜像漂移并退码 1
