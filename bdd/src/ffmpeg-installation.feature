# @bdd-source: src/ffmpeg-installation.ts
# @bdd-anchor: defaultFfmpegCacheRoot
# @bdd-anchor: FfmpegState
# @bdd-anchor: FfmpegProgress
# @bdd-anchor: FfmpegCandidate
# @bdd-anchor: FfmpegStatus
# @bdd-anchor: FfmpegInstallationManagerOptions
# @bdd-hash: 4417462b98f2

Feature: ffmpeg-installation
  作为本仓维护者
  我需要 src/ffmpeg-installation.ts 的对外行为被规格化描述
  以便该文件的公开契约被改动时能先被门禁拦下

  Scenario: 【现状】ffmpeg-installation 的导出面与锚点一致
    Given 源码文件 "src/ffmpeg-installation.ts" 存在于当前工作树
    And 其导出面包含 `defaultFfmpegCacheRoot`、`FfmpegState`、`FfmpegProgress`、`FfmpegCandidate`、`FfmpegStatus`、`FfmpegInstallationManagerOptions`
    When 运行本仓门禁测试（含 bdd-anchors 核对）
    Then 镜像 bdd/src/ffmpeg-installation.feature 的锚点与源码导出一一对应

  Scenario: 【现状】ffmpeg-installation 的镜像与源码同 commit 维护
    Given 源码文件 "src/ffmpeg-installation.ts" 的内容指纹记录在镜像头部
    When 源码被修改而镜像未随之重生成
    Then `npm run bdd:check` 列出该镜像漂移并退码 1
