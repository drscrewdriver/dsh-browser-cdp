# dsh-browser-cdp — 看得见的 Agent 浏览器（CDP 接入）

<p align="center" dir="auto">
  <a href="https://dshfind.com/zh/plugins/drscrewdriver/dsh-browser-cdp?ref=badge" rel="nofollow"><img src="https://raw.githubusercontent.com/drscrewdriver/dsh-browser-cdp/HEAD/assets/dshfind-card.svg" alt="dshfind - dsh-browser-cdp" data-canonical-src="https://dshfind.com/api/badge/drscrewdriver/dsh-browser-cdp" style="max-width: 100%;"></a>
</p>
<p align="center">
  <img src="https://camo.githubusercontent.com/4fe1ea473d5204131549e6b56e6cbcb0cbd22c56f60deedc4c074ca58ce01738/68747470733a2f2f64736866696e642e636f6d2f6170692f62616467652f466973667a792f65676f2d62726f777365723f6c616e673d7a68" alt="dshfind - dsh-browser-cdp" data-canonical-src="https://dshfind.com/zh/plugins/drscrewdriver/dsh-browser-cdp" style="max-width: 100%;">
  <img src="https://img.shields.io/badge/DSH-0.1.0--rc.2~0.3.0--rc.1-blue" alt="DSH 0.1.0-rc.2 ~ 0.3.0-rc.1">
  <img src="https://img.shields.io/badge/DSH--better--sidebar-%3E%3D0.12.2(optional)-red" alt="dsh-better-sidebar >= 0.12.2 (optional)">
  <img src="https://img.shields.io/badge/Node-%3E%3D22-brightgreen?logo=node.js&logoColor=white" alt="Node >= 22">
</p>

[![dshfind](https://dshfind.com/api/badge/drscrewdriver/dsh-browser-cdp?lang=zh)](https://dshfind.com/zh/plugins/drscrewdriver/dsh-browser-cdp?ref=badge) 
[![dsh.so risk](https://cdn.dsh.so/badge/dsh-browser-cdp.svg)](https://www.dsh.so/artifact/dsh-browser-cdp/?ref=badge)
[![dsh.so install · dsh 0.2.1-rc.2](https://cdn.dsh.so/badge/install/dsh-browser-cdp@0.2.1-rc.2.svg)](https://www.dsh.so/artifact/dsh-browser-cdp/?ref=badge-install)
> 看得见的 Agent 浏览器（CDP 接入），同时驱动 egolite / Tabbit / Chrome / Edge / Brave / Lightpanda。常驻只有 `bcdp_help`（504 字符，零副作用入口 + 运行态查询），其余 38 个 `bcdp_*` 工具按活动批次解锁——不碰浏览器的会话不缴 schema token 税（相对全量实测 −98.4%；相对 1.5.0 的 4,978 字符基线为 −89.9%）。实时观察窗支持直接点击/滚动/中文输入，点选元素以 `@"picks/*.json"` 引用投进输入框，人机验证提醒；非 CDP 通道（ego CLI / Tabbit CLI）以 3s 轮询同步画面。宿主 `>=0.1.0-rc.2 <0.4.0-0`（窗口 era，production）；下行 `0.1.0-rc.2 ~ 0.1.5-rc.3` 走命令式 installSection / 模块级注册 + describe/mutate 桥与 gen-1 齿轮（experimental，待逐线 farm 实测）。
>
> Visible agent browser for DSH over CDP, also driving egolite / Tabbit / Chrome / Edge / Brave / Lightpanda. Only `bcdp_help` stays resident (504 chars, a zero-side-effect entry that also reports live state); the other 38 context-optimized `bcdp_*` tools unlock per activity batch, so non-browser sessions pay no schema tax (−98.4% vs the full surface; −89.9% vs the 1.5.0 4,978-char baseline). Realtime watch panel with direct click/scroll/IME, element picks quoted into the composer as `@"picks/*.json"`, human-verification notices; non-CDP channels (ego CLI / Tabbit CLI) sync frames by 3s polling. Host `>=0.1.0-rc.2 <0.4.0-0` (window era, production); the down-line `0.1.0-rc.2 ~ 0.1.5-rc.3` uses imperative installSection / module-level registration + describe/mutate bridge and a Gen-1 gear (experimental, pending per-line farm).

[简体中文](README.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Русский](README.ru.md) | [Español](README.es.md) | [Português](README.pt.md)


> **仓库**：`github.com/drscrewdriver/dsh-browser-cdp`｜当前版本 **v1.10.0**｜版本历史见 [CHANGELOG.md](CHANGELOG.md)｜详情页：[dshfind](https://dshfind.com/zh/plugins/drscrewdriver/dsh-browser-cdp)

### 版本兼容矩阵

| 依赖 | 最低版本 | 推荐版本 | 说明 |
|---|---|---|---|
| **DSH** (DeepSeek Harness) | `0.1.7-rc.1` | `>=0.1.0-rc.2 <0.4.0-0`（窗口 era） | engines 与全部 dsh peer 同串（双侧窗口）：`>=0.1.0-rc.2 <0.4.0-0`。DSH 0.2.3-alpha.3 起注册面换成 `register(tool)` + `include(registry)`，本插件改走三路分派（`when` / `AgentToolRegistry` / 实例级）适配，故 0.3 线放行（`experimental`，0.3 的 client 半边未实测）；0.4 线未实测，由 `<0.4.0-0` 拒绝。宿主对插件 API 向后兼容（0.2.0 的 composer/`forkSession` 为签名扩展，插件仅作调用方，免改）。声明式设置面自 0.1.7 引入（Config `.volatile()` 字段自动生成设置表单），0.2.0/0.2.1 延续该形态。DSH `0.1.2-rc.1` ~ `0.1.5-rc.3` 请使用 **0.17.x** 版本线，0.1.0-rc.x / 0.1.1-rc.x 请使用 v0.8.0 及更早版本 |
| **dsh-better-sidebar** | `0.12.2`（可选） | `≥ 0.17.1` | 未安装时自动回退浮动观察球；`< 0.12.2` 可运行但外部链接拦截（`urlTarget`）静默降级 |
| **Node.js** | `22` | — | harness 环境自带 |

**DSH 全版本适配说明**：本版本（**1.2.1 起**；1.2.2 起追加 0.2.1-rc.2，1.7.10/1.7.11 起追加 0.2.2-rc.1）面向 DSH `>=0.1.0-rc.2 <0.4.0-0`（**双侧窗口**，声明面唯一串）：相对 0.1.7 线（v0.17.x）**零代码改动**，纯依赖/元数据换代——0.2.0 宿主对插件 API 向后兼容，本插件经 `ctx.get('conversation').input` 门面投递选区（不调 `submit()`、不 override），不在 0.2.0 变更影响面内。声明式设置面自 0.1.7 引入：插件不再注册任何设置节（`ctx.settings` 注册类 API 已被宿主删除），改为在 Config schema 上以 `.volatile()` 标记可配置字段，由宿主设置页自动生成表单；volatile 字段变更通过 `loader/volatile-update` 事件热生效，无需重载插件。核心宿主 API（`defineTool`、`ctx.tools.register`、`ctx.subprocess.spawn`、`ctx.webServer.register`、`ctx.inject`、`ModuleLoader` CJS factory、`cordis.patch.yml`）沿用 0.1.2 以来形态。DSH `0.1.2-rc.1` ~ `0.1.5-rc.3` 请使用 **0.17.x** 版本线。

**dsh-better-sidebar 适配说明**：本插件通过 `ctx.betterSidebar` 服务（try-catch 防御性获取）注册侧边栏 Tab 并监听外部链接。关键 API 引入版本：

| API | 本插件用法 | better-sidebar 引入版本 |
|---|---|---|
| `registerTab()` / `openTab()` / `ctx.betterSidebar` | Tab 注册 + 打开 | v0.9.0+ |
| `TabDescriptor.single` | 单实例 Tab | v0.9.0+ |
| `TabDescriptor.urlTarget` | 外部链接拦截 | **v0.12.2+**（低于此版本链接拦截静默失效） |

---

**DSH 版本支持详情**：v0.8.2 → v0.8.3 主要变更：合并 6 个社区 PR（root/xvfb/macOS headless 适配、rc.1 兼容、Windows 稳定性），修复无认证 `/api/bcdp/*` 路由安全漏洞、无 dsh-better-sidebar 宿主 client 启动失败（#29）、Windows 冷启动回归（#22 引入的 Xvfb 误判），并修复 gateway 设置白名单缺 `runtimeArgs`/`chromeArgs`。适配点：client 运行时改名（`@deepseek-ai/dsh-client-store`）、client 模块注册 id 与装载行名按声明包名、`dsh.client.inject` 仅声明真实模块图行、`webServer` 以嵌套注入交付（可选服务），并同步侧边栏 Tab（dsh-better-sidebar）模式。

**侧边栏支持（[dsh-better-sidebar](https://www.npmjs.com/package/dsh-better-sidebar)）**：当宿主安装了 `dsh-better-sidebar`（推荐 ≥ v0.12.2）时，实时观察窗注册为**侧边栏原生 Tab**——「Agent 浏览器」出现在侧边栏「+」菜单中，点击即打开并随侧边栏抽屉固定展示；agent 首次调用 `bcdp_*` 工具时会自动打开该 Tab（v0.8.5 起按调用会话作用域打开，多会话不再弹错位置）。未安装 `dsh-better-sidebar` 时自动回退为右下角**浮动观察球**（`#dsh-ego-fab`）模式。两种形态共用同一套 SSE 实时推流 / 点击 / 输入 / 下载捕获能力。观察窗还提供一个「弹出窗口」按钮：无头（headless）运行的 agent 浏览器可一键替换为同 Profile 的有头窗口（标签页保留），方便手动接管。

**登录态导入（v0.8.5 新增）**：工具 `bcdp_login_import`，把你日常 Chrome/Edge/Brave 里的登录 cookie **按域名**复制进 agent 浏览器（真实二进制无头启动 + CDP 透传读取，兼容 Chrome 127+ 的 App-Bound Encryption，不做离线解密；源浏览器运行中可选择优雅关闭后导入，窗口下次启动自动恢复）。cookie 值不出现在任何日志与输出中；导入前自动备份源 cookie 库，异常清空自动还原。配合默认的磁盘持久化 Profile，导入的登录态跨重启永久保留。

一款 **CDP 浏览器代理**：内置 **ego 兼容运行时**（供 AI Agent 用的 Chromium，来源与许可逐文件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）接入 DeepSeek Harness，以 **39 个结构化 `bcdp_*` 工具**驱动浏览器，并配一套**实时观察前端口**——agent 后台操作网页时，你能像看直播一样看到它正在浏览的每个页面，还能直接操作它。

**一点私藏的独特之处（self-observation）**：agent 用的就是这一个 Chromium——连它操作 **DSH 自身**（管理会话、任务看板、调设置）时，观察窗也实时显示、你能随时接手。不只是"看得见 agent 在网页上干活"，连 agent 操作 DSH 界面本身都是全程可见、可掌控的。

**开箱即用**：插件包内置 ego 兼容运行时（`runtime/`，第三方 MIT，来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）——无需额外浏览器、无需手动构建，`--no-sandbox` wrapper 随包自带，root / Docker / 无显示器一键跑。

---

## 我们的真正优势（不是口号，是能对照代码和竞品核实的能力）

同为把 ego 浏览器接进 DSH 的方案，市面上已有同类插件**只做了 3 个工具**——一个 `run` 脚本、一个 `help` 指南、一个 `status` 体检，浏览器仍是**后台黑盒**。本插件走的是另一条路：**把黑盒打开，并且一上来就把"看"和"控"的能力做到位**。

| 能力 | 本插件（本仓库） | 同类插件 |
|---|---|---|
| 结构化工具数 | **39 个**，职责单一、可确定性调用 | **3 个**（`run`/`help`/`status`） |
| 实时观察窗（CDP JPEG / FFmpeg H.264 双后端 + 标签条 + 历史抽屉） | ✅ 有 | ❌ 无 |
| 监控窗鼠标**直接操作**真实浏览器（点击/拖拽/滚动回传 CDP） | ✅ 有 | ❌ 无 |
| **观察窗点选元素 → 捕获并引用进对话输入框**（`[CDP-PICKS]` 结构化块，人工指认目标） | ✅ 有 | ❌ 无 |
| worker 单实例守卫 + 崩溃/重复自愈 | ✅ 有 | ❌ 无 |
| 下载捕获 `bcdp_download` / 人机验证检测 `bcdp_captcha`/`bcdp_page_info` | ✅ 有 | ❌ 无 |
| 内嵌/登录态资源直取 `bcdp_download {linkSelector\|url}` | ✅ 有（读页面现有 href 或直接给地址，带 profile cookie，自动建目录、不覆盖） | ❌ 无（没有 CDP 端点） |
| 平台自适应（Linux/macOS/Windows 自动探测 + root/无头/`--no-sandbox` 兜底） | ✅ 全平台 | 仅 Windows 预览宿主，需手动配 |
| 登录态落盘持久化 `bcdp_auth_flush` | ✅ 有 | ⚠️ 仅文档级说明 |

**关键差异三条：**
- **看得到**：别家是"跑完告诉你结果"的黑盒；我们实时推流，你**看着 agent 操作**，卡在验证码/走岔立刻发现。
- **控得住**：别家只读；我们监控窗**直接驱动**同一个 agent 浏览器，需要时你亲手接管（缩放/拖拽/点击），不必打断 agent 重来。
- **指得准**：你在观察窗里**点选**页面元素，插件捕获其 `backendNodeId`/`tag`/`id` 与语义描述，以 `[CDP-PICKS]` 结构化块并入对话输入框草稿（同页多元素自动合并编号）——agent 拿到的是精确目标，不用猜"你说的按钮是哪个"。

> 以上对比基于公开可见的可核实事实：本仓库代码（`bin/cdp-cast-worker.mjs` 实时推流 + CDP 输入回传、`lib/index.js` 39 个注册工具、`lib/cast-server.js` host 桥接、`lib/client.js` 的 `deliverPickToConversation` 点选引用）与同类插件公开可见的源码/README。此文档不含对任何他人的贬低——我们只陈述自己多实现并验证了哪些能力。

**相对内置运行时本体（一个无头 CLI），我们多做了这些（都可对照本仓库代码核实）：**

| 能力 | 说明（对应代码） |
|---|---|
| **观察窗前端口** | 内置运行时本体是无头 CLI（只有 heredoc 脚本 + 文本输出）；我们在其上加了 **SSE 实时推流 + 标签条 + 历史抽屉 + 监控窗鼠标直操 + 点选元素引用进输入框**（`bin/cdp-cast-worker.mjs`、`lib/cast-server.js`、`lib/client.js` 的 `createPickControl`/`deliverPickToConversation`），让"看"、"控"、"指"成为一等能力 |
| **开箱即用 + 跨平台自足** | `resolveEgoEnv` 自动探测 Chrome/Edge/Brave，内置 `--no-sandbox` wrapper，root / Docker / 无显示器免配置（`lib/index.js`）；不必先装一个 GUI 宿主 |
| **健壮性层** | 冷启动自动重试（只重试 CDP 瞬态，不吞真错）、worker 单实例守卫 + 崩溃自动重启、插件卸载 fire-and-forget 不阻塞宿主退出、前端帧缓存上限（`withWarmupRetry` / `makeEnsureWorker` / `frameCache`） |
| **运维型工具** | `bcdp_doctor`（环境体检）、`bcdp_captcha`（人机验证探测）、`bcdp_auth_flush`（登录落盘）、`bcdp_login_import`（系统浏览器登录态导入）、`bcdp_http`（浏览器上下文请求）等，是原生 CLI helper 没有的一层 |
| **self-observation** | agent 操作 DSH 自身界面时同样实时可见、可接手 |

> 我们不声称媲美原生 macOS App 的内核级快照或多窗口体验；本仓库解决的是"把同一套浏览器能力带进 DSH + Linux/WSL + 看得见"这件事。

---

## 它解决什么问题

通用浏览器不是为 agent 设计的，而 Web 上大量交互（登录态、验证码、动态渲染、表单、需真人会话的站点）只有真浏览器能面对——这正是 ego 浏览器 **"让 agent 用你已登录的浏览器，而不打扰你"** 的设计初衷。

本插件把它接进 DSH，并把最痛的一点——**你看不见 agent 在干什么、也插不上手**——用一套观察窗解决：

> 🌐 小球一点看直播；🟦 标签条切换/关闭；🕘 历史抽屉回看；🔍 缩放拖拽；🖱️ 监控窗直接接管真实浏览器。**一句话：让 agent 在浏览器里干活，你在旁边既看得见、又随时能接手。**

### 几个常见的上手场景

- **文献 / 数据抓取**：让 agent 登录知网 / 谷歌学术翻页收集，你在观察窗看着它滚动、点下一页、下载 PDF，中途卡住立刻能发现。
- **表单与登录**：agent 填表到一半，观察窗弹出验证码——你直接接管把验证码点了，再交还给 agent 继续。
- **QA / 冒烟测试**：让 agent 在自己产品上点一圈，观察窗等于一台"会说话的录屏"，顺手还能回看历史轨迹。
- **看 agent 操作 DSH 自身**（self-observation）：agent 在管理会话 / 调设置时，观察窗同样全程可见、可接手。

---


---

## 前置条件

| 要求 | 说明 |
|---|---|
| Node ≥ 22 | harness 环境自带 |
| **任意 Chrome / Chromium / Brave / Edge** | 自动发现，或 `EGO_LINUX_CHROME` 指定；root 下用自带 wrapper |
| DSH + dshx | 插件装载机制 |
| 带图形界面的 DSH Web（观察窗） | headless 会话仍可用 `bcdp_*` 工具，仅无观察窗 |

## 安装

**方式一：GitHub 直装（推荐）**

```sh
dsh plugin --profile web add github:drscrewdriver/dsh-browser-cdp
# 也可锁定到某个 commit / tag：
dsh plugin --profile web add github:drscrewdriver/dsh-browser-cdp#v0.9.0
```

> `github:` 安装由 pnpm 经 `codeload.github.com` 拉取仓库 tarball，**无需向 npm registry 发包**；直接使用仓库中**预构建入库的 `lib/`**（`files` 仅含 `lib/`、`bin/`、`runtime/`、`cordis.patch.yml`、`dsh-plugin.json`），因此**不触发任何构建脚本**，也不需要 devDependencies。host 入口 `lib/index.js`、客户端 `lib/client.js`、worker `bin/cdp-cast-worker.mjs` 均随仓库分发。

**方式二：本地 tarball / git URL**

```sh
dshx install dsh-browser-cdp <dsh-browser-cdp.tgz>      # tarball 或 git URL 均可
dshx list                                                # 应显示：[on] dsh-browser-cdp
```

> **包名迁移说明**：本插件包名是 **`dsh-browser-cdp`**（曾用名 `dsh-ego-browser`、别名 `@dsh-external/ego-browser`）。DSH Desktop 2.0.5 起增加了「profile 依赖名 == 包实际 name」的一致性校验，若 profile 仍用旧名引用，启动会挂进恢复模式。升级后请把 profile 的 `package.json` 依赖键 **和** `dsh.profile.bundles` 条目**两处**都改为 `dsh-browser-cdp`：

   ```diff
   - "dsh-ego-browser": "<旧 github 来源>",
   + "dsh-browser-cdp": "github:drscrewdriver/dsh-browser-cdp",
   ```

   ```diff
   - "dsh-ego-browser",
   + "dsh-browser-cdp",
   ```

观察窗设置中可选 `captureBackend=auto|cdp|ffmpeg`（默认 `auto`，当前解析为 CDP）、画质档位、CDP FPS/JPEG 质量/最大宽度，以及 FFmpeg FPS/最大宽度/码率/编码器/自定义路径。插件先检测自定义路径、系统 PATH 和托管缓存；GitHub 下载可用 `githubMirror` 替换 `https://github.com`，例如 `https://gh-proxy.com/github.com`。FFmpeg 码率范围为 500-20000 kbps，低/平衡/高档默认 2000/4000/8000 kbps。

无需宿主侧任何配置：`resolveEgoEnv` 自动探测 root / 无显示器并兜底。观察窗 host 路由（`/api/bcdp/spaces` 等）仅在有 HTTP server 时注册，headless 是安全 no-op。

## 连接方式：CDP 端点 / 本机 ego CLI / 本机 Tabbit CLI / Lightpanda

**连接目标直接在设置里增删改**（0.18.1 起，与 0.17.x 线同源）：设置卡有两处入口——「起子插件设置」family 区的本插件 tab（装了 `dsh-thinking-levels` 时），以及**插件详情页**的设置卡（`plugins.bundle.config`，不装 thinking-levels 时的独立入口）；两处渲染同一份组件。每行支持：启用开关、激活、标签/端点/CLI 路径就位编辑、逐行**探测**、上移/下移、删除（删激活行会同时清空激活，**绝不顺延**）；底部内联表单直接添加 CDP 端点、本机 ego CLI、Lightpanda 或本机 Tabbit CLI（第二条本机 CLI / Tabbit 行会被拒绝）。写回落在活动 profile 的 `cordis.patch.yml`，跨重启保留。0.18.1 之前，连接序列只能在 profile 的 `cordis.patch.yml` `links` 中手工维护。

设置面板里的连接列表是**有序**的——**顺序即优先级**，被激活的那一项驱动每一次 `bcdp_*` 调用。列表元素有四种类型：

| 类型 | 它做什么 | 约束 |
|---|---|---|
| **CDP 端点** | 把一个已开调试端口的浏览器地址交给内置运行时（注入 `EGO_LINUX_CDP_URL`），运行时**附着**上去 | 可多条 |
| **本机 ego CLI** | 由本机 ego CLI **自己**驱动它本机的 ego 浏览器——**不注入任何端点** | **仅限本机，全局至多一条** |
| **本机 Tabbit CLI** | 由本机 `tabbit-cli` 驱动它本机的 Tabbit 浏览器（`tabbit-cli nodejs` 执行 Playwright 片段）——**不走插件的裸 CDP 通道** | **仅限本机，全局至多一条** |
| **Lightpanda** | 插件托管启动的无头文本渲染引擎（详见下节），对插件而言是一个普通 CDP 端点 | 全局至多一条 |
| **obscura** | 插件托管启动的无头 **CDP** 引擎（渲染 JS，可用度接近 Chrome），走自己的常驻连接（`exec` 通道）——**不注入端点**（详见下节与 `docs/obscura.md`） | 全局至多一条 |
| **Moli** | 插件托管启动的无头引擎（Rust/rusty_v8，CDP 面接近 Chrome）；**一个 serve 进程 = 一个浏览器上下文**，所以注入端点走 ego 路径；`layout` 决定有没有像素能力（详见下节与 `docs/moli.md`） | 全局至多一条 |

**为什么需要第二种**：注入用的 `EGO_LINUX_CDP_URL` 是**内置运行时（Linux 线）**的私有契约，macOS 上用 `ego lite` app 附带的那个原生 `ego-browser` **根本不读它**。所以在只有"CDP 端点"这一种类型时，macOS 用户无法用上自己那个已登录的 ego——只能连远端端口，或让内置运行时另起一个 stock Chromium。本机 CLI 类型补的就是这条路。Tabbit 行则是同类需求的另一条：**只有 `tabbit-cli` 能驱 Tabbit 自己的任务生命周期**（CLI 不对外开调试端口），所以插件不做裸 CDP 而是拼 Playwright 片段下发（详见下节「Tabbit 后端」）。

解析顺序（`cliPath` 留空时）：显式路径 → PATH 上的 `ego-browser` → macOS app 包内 helper（`/Applications/ego lite.app/…/Helpers/ego-browser`）→ 插件内置运行时。Tabbit 行的解析顺序（`cliPath` 留空时）：显式路径 → `%LOCALAPPDATA%\Tabbit\LocalAgent\bin\tabbit-cli(.exe)`（Windows）→ `~/.local/bin` / `/usr/local/bin`（macOS/Linux）→ PATH 探测。

三个默认值值得知道：

- **`useSdkPath` 默认关闭**：关闭时用 CLI 自带的 harness（配套的那套）；打开后，**探测与每一次工具执行**都会注入 `--sdk-path <插件内置 harness>`。这一点很关键：只在探测时带、执行时不带，脚本首行就会崩 `ReferenceError: taskSpaces is not defined`（1.2.4 修复的 P0）。若 CLI 不认这个旗标，探测会记一条提示并**自动重试一次不带它**；此时只有 CLI 自带的 harness 确实暴露 `taskSpaces` / `browser` 门面才算就绪，否则显式判失败并给出缺失的门面名——不再假阳性。
- **就绪探测是 `nodejs` 通道上的 facade 探针**（与干活同一条通道）：只检查注入后的 `taskSpaces` / `browser` / `page` 全局，不启动也不等待浏览器，实测约 300 ms；`bcdp_status` 走同一判据。
- **Tabbit 的 `--timeout-ms` 被夹紧到 60000–180000**：超出范围 CLI 直接整请求拒绝（snippet 根本不执行），所以下发前在一处夹紧到最近合法值；单帧/截图的短截止不由它表达，而是写在 snippet 内的 `Promise.race`（默认 8s 截止，超时返回 `skipped: capture-timeout`）。

### 双 API 面共存风险

本插件通过注入 SDK 使用 `taskSpaces.*`（插件侧 API），而 `ego-browser skill` 脚本使用原生 `taskSpace()`（app 侧 API）。二者驱动的是**同一个** ego，task space 也是共享的：同时用插件工具和该 skill 脚本操作同一空间，可能互相抢控制权。**建议二选一，以插件为准**；确需跑该 skill 脚本时，先停用本插件的 ego-cli link。

与其它开关的关系：

- `cdpMode`：`auto` 按激活项（四种类型都行）；`remote` **只接受 CDP 端点**，激活项是本机 CLI / Tabbit 时会显式报 `mode-kind-mismatch`；`local` 走受管本地启动器。
- `remoteEnabled`（远端总开关）**只管远端 CDP**，不影响本机 CLI / Tabbit 连接。
- `allowLocalFallback` / `localHeadless` / `localUserDataDir` 只作用于 CDP 端点的回落与受管启动。
- 通过自定义 CDP 端点接入现有浏览器时，任务空间会保留未认领的标签页，也不会仅凭相同 URL 收编标签页。需要隔离日常标签页时，可以使用单独的受管 profile，或连接[专用云端 Chrome](https://cloudbrowser.tv/virtual-browser#virtual-browser-automation) 的浏览器级 CDP 端点。
- `allowProbeColdStart`（**默认关**）：就绪探测**绝不拉起 ego 浏览器**——`--status` 证明浏览器已在跑才做 heredoc 验证，否则跳过，浏览器推迟到首个真实 `bcdp_*` 调用才启动（插件挂载/改设置不再弹浏览器窗口）。打开 = 挂载探测预先验证 SDK harness（可能当场弹出浏览器窗口）。
- **生命周期约定**：优先 attach 已运行的浏览器；探针、轮询与观察窗都不冷启动，只有真正需要页面的 `bcdp_*` 调用才按需懒拉起受管 LITE / quickSearch 独立 Chrome（仅在拿不到 CDP 时补位）。`prewarmFirst` 默认关，显式 opt-in 才在首次工具解锁后台预热。关闭只关本插件自己起的实例；不自动清理任务空间——用 `bcdp_space op=close` 手动清理，或由 ego 完整重启回收运行时空间表；默认空间按会话 uuid 派生（`:auto` → `dsh-agent-<sid8>`）。已保存的 CLI 路径（包括旧数据中存放在名称里的绝对路径）始终优先，探针完成前也不会回退到内置运行时。

`bcdp_doctor` 会报告当前序列类型计数、CLI 实际解析到的路径与形态，以及（若同机装了旧版 `dsh-ego-browser`）一条共存提示。

> 现行口径：doctor 的 `links:` 计数行只列 cdp / ego-cli / lightpanda 三种，**tabbit 行不计入该行**；Tabbit 作激活后端时以 `bcdp_status` / `bcdp_help` 报出的 `backend: tabbit-cli` 为准。

## Tabbit 后端（本机 Tabbit 浏览器，可选通道）

[Tabbit 浏览器](https://github.com/Tabbit-Browser)本身是 Chromium，但本插件不直接拿它的调试端口：激活 `tabbit-cli` 连接行后，每次 `bcdp_*` 调用被翻译成一段 Playwright 片段，经 `tabbit-cli nodejs` 在浏览器内嵌运行时里执行（适配层 `src/cdp/tabbit-cli-link.ts`）。也就是说 Tabbit 是**第四条连接通道**，与 CDP 端点 / 本机 ego CLI / Lightpanda 并列，按列表优先级争用。

- **添加入口**：设置面板底部表单选「本机 Tabbit CLI」（默认标签 `Tabbit 浏览器`）；第二会被拒绝。`cliPath` 留空走上方的自动解析链。
- **支持的工具**（1.9.10 现行口径，共 13 项，真值表在 `src/toolKinds.ts`）：入口类 `bcdp_status` / `bcdp_help` / `bcdp_doctor`；干活类 `bcdp_space`、`bcdp_navigate`、`bcdp_snapshot`、`bcdp_click`、`bcdp_fill`、`bcdp_screenshot`、`bcdp_tab op=list`、`bcdp_js`（单表达式）、`bcdp_http`（`mode=browser` 走 `page.fetch`，带登录 cookie）、`bcdp_script`（多步逃生舱）。**未覆盖的工具不进注入面，也不会静默回落 Chrome**——激活 Tabbit 时插件会硬拒内置运行时启动（避免“以为在 Tabbit 里做、实际驱动了另一个浏览器”）。
- **该通道的写法差异**：`bcdp_script` 的 body 在浏览器 Playwright 运行时里执行——没有 `taskSpaces` / 全局 `cdp()` / `fetch.browser|server`（那是 ego SDK 的面），有 `page/context/browser/pages()/usePage/tabbit/expect/artifactPath`；`verbatim:true` 直接拒绝（它的语义是 ego 裸 heredoc，本通道无等价物）；`console.log` 由包装层捕获进 `stdout`。快照 ref 走 Tabbit 原生定位器 `aria-ref=eN` 且动作前 `.normalize()`（`@3` / `e3` / `ref=3` 三种写法都收）。
- **能力降级由连接模式决定**（`src/cdp/capabilities.ts` 的 `tabbit` 投影）：`Browser.*` / `Target.*` 域不可达→无标签枚举与窗口关闭；Overlay 点选不可用→观察窗不能“点选元素引用进输入框”；下载事件不可用→`bcdp_download` 不可用；`Runtime.addBinding` 不可靠→`bindingCalled` 关闭。画面与截图走 page 作域的 `newCDPSession` + `Page.captureScreenshot`，JPEG 原生可用。
- **观察窗画面**：与内置运行时非 CDP 连接模式同一机制——后台轮询而非 screencast 直推，间隔 3s；重页面上单帧捕获可能贴近 8s 截止线（实测），所以高负载页面的实际刷新率会低于 3s，卡住的帧以 `skipped` 返回而不是挂死面板。
- **面板缓冲与行绑定**：真实捕获节奏是 3–6s（一次 tick 要跑 1–2 个 CLI），期间 1s 心跳只重播帧、不重发 `spaces`（重发会每秒重建视图并把旧帧打回去，造成闪烁）；没刷新时最多靠重播撑 **4s**（`CLI_FRAME_HOLD_MAX_AGE_MS`），超过就保留最后一帧而不伪装成“还在 live”。广播时会把**本轮真拍到的 tab 标为 active**（`rowsWithPrimaryActive`）——否则仅激活模式下的 `frameCache` 淘汰名单与实拍 tab 不一致，会反复出现画/空交替。
- **单数据源原则（1.9.15）**：激活链路是 `tabbit-cli` / `ego-cli` 时，CDP 录制 worker **不会被拉起**（`isCliCaptureChannel()`）——它在这类通道上永远 attach 不上，却会每 ~1s 往同一条 SSE 推 `spaces: []`，把 CLI 轮询刚送到的真帧抹掉（面板表现为「显示一秒后恢复空」）。这些通道上帧与 tab 列表的唯一数据源是 `CliFramePoller`。门禁按 `link.kind` 判，不按 `getAttachEndpoint()`，所以 `cdpMode=local` 的受管窗口不受影响。
- **降级帧只在有人看时才轮询（#60）**：ego-cli 的 3s `CliFramePoller` 只在观察窗已连接（`panelWatcherCount()>0`，或测试钩子 `DSH_BCDP_FAKE_WATCHER=1`）时运行——最后一个观察者断开即停；每次抓帧前先做只读存活探测（`--status`，原生 ego lite 走进程表），浏览器已退出即停且**不会**被轮询冷启动；连续 3 次抓帧失败（超时/空输出/无 sentinel）也会自停并保留最后一帧。观察者重连或刷新 pass 会重新评估门禁。开关 `cliFramePollEnabled` 仍可整项关闭。
- **停流恢复默认重启 screencast、不截图（#59）**：CDP 推流停更超过 `cdpBackstopIntervalMs`（默认 3000ms）时，worker 对停滞的 target 执行 `Page.stopScreencast` + 同参数 `Page.startScreencast`（计入 `metrics.screencastRestarts` / `restartErrors`），不再周期性调用 `Page.captureScreenshot`——后者在部分 Chromium/GPU 下会让被观察页面整页闪烁。需要旧行为可在设置里打开 `cdpBackstopScreenshot`（默认 `false`；开启后走截图兜底并计入 `metrics.backstopScreenshots`）。
- **就绪与可用性分开答**：`bcdp_status` 在激活 tabbit 时走 `tabbit-cli diagnose`（而不是内置 ego 运行时的 facade 探针——那条运行时在这条通道上根本没被驱动），并附带 `backendKind` 与 `toolFace{live,sealed}`；本通道下还返回一段 `guidance`，列出被 kind 收窄的工具与 `bcdp_js`/`bcdp_script` 兜底写法。
- **`bcdp_http mode=browser` 真的带登录态**：走 `page.fetch`，因此受页面源的 CORS/CSP 约束（跳源被拒会归因说明）；响应体超 8000 字符时截断并附 `hint` 指向 `as:"file" + artifactPath` 的落盘出路。
- **大结果会被降级成资源，插件负责读回**：Tabbit 运行时的 inline 阈值是硬编码的 16 KiB（`INLINE_RESULT_THRESHOLD_BYTES`，不可配置），超过后回执只给 `{resourceId, byteLength}` 而没有 `value`。本插件会按 `resource` 子命令分块读回（单页 64 KiB，上限自定 2 MB）；只读回一部分时返回 `resultTruncated:true` 并附 `hint`，建议改用 `artifactPath()` / `page.fetch({as:"file"})` 落盘只回路径。不要指望抬高厂商阈值：inline/resource 只是传输方式，阈值真抬高了反而会把大快照静默灌进上下文、后续每轮重复付费。
- **与 dsh-tabbit 插件的关系**：两者都能驱 Tabbit，但工具面与任务生命周期各自管理。同机共装时建议**二选一**，避免两个 harness 抢同一个 Tabbit 任务槽。

## Lightpanda 后端（可选引擎，beta）

[Lightpanda](https://lightpanda.io) 是面向 AI 的无头文本渲染浏览器（AGPL-3.0，本插件仅作 CDP 客户端使用）。它对插件来说就是一个**普通 CDP 端点**：设置面板添加并激活后，probe 会从 `/json/version` 的 `Browser: Lightpanda/…` **自动识别引擎**，badge 与 `bcdp_doctor` 显示 engine，能力降级自动生效（无需任何配置）。

### 分系统安装

| 系统 | 方式 |
|---|---|
| **Linux**（建议本机直装测试） | `curl -fsSL https://pkg.lightpanda.io/install.sh \| bash`（装入 `~/.local/bin`，确保 PATH 含它）→ `lightpanda serve --host 127.0.0.1 --port 9222` |
| **macOS**（建议本机直装测试） | 同上一键脚本（aarch64）→ 同 serve 命令 |
| **Windows**（内置方案 = WSL2，无原生版） | 管理员 PowerShell `wsl --install` → 重启 → `wsl --install -d Ubuntu` → WSL 内同 Linux 一键脚本 → WSL 内 `lightpanda serve …`；WSL2 自动把端口映射到 Windows localhost（**二进制只存在于 WSL 内，宿主侧没有文件，属预期**） |
| **Docker（备选）** | `docker run -d --name lightpanda -p 127.0.0.1:9222:9222 lightpanda/browser:nightly` |

装好后在本插件设置面板添加 CDP 端点 `http://127.0.0.1:9222` 并激活即可。可选：`export LIGHTPANDA_DISABLE_TELEMETRY=true` 关遥测。

### 能力降级矩阵（识别后自动生效）

| 能力 | Lightpanda 上的行为 |
|---|---|
| 导航 / JS / 点击 / 填表 / 键鼠 / 快照（AX 树）/ HTTP / 登录导入 / 等待族 | **无损可用** |
| `bcdp_screenshot` | PNG **文本级渲染**（无像素引擎，视觉保真低于 Chrome；runtime 本就发 png，零改动兼容） |
| jev 视觉链（`bcdp_jev_frame` 等） | 投影自动改发 PNG；输出带 `engine` / `rendering: text` 元数据 |
| 观察窗实时画面 | **关闭**——无 screencast 且无窗口，worker 不启动采集循环，面板显示降级提示 |
| 面板点选（inspect 路径） | **关闭**——无 Overlay 域 / bindingCalled 事件，返回 `engine-unsupported`（i18n）；坐标回退路径保留 |
| `bcdp_download` | **关闭**——无 Page 下载事件，调用即返回结构化错误（不会挂起超时） |
| `bcdp_auth_flush` | 返回 `degraded: true`——引擎无 `Storage.flushCookies`，cookie 仅随引擎进程存活 |

识别失败的端点（`engine: unknown`）保持**全能力**——误判只应"少给"，不应"错给"。

## obscura 后端（受管无头 CDP，可选通道）

第五类连接通道：原生跨平台无头 CDP 服务器，**渲染 JS**，所以 `bcdp_*` 在它上面的可用度接近 Chrome。设置面板「添加 obscura（受管）」→ 激活即可；二进制只探测不打包（GPL 成分），探测顺序见 `docs/obscura.md`。

三条必须知道的语义：

- **per-websocket 的浏览器状态**：obscura 每条 ws 连接是独立浏览器上下文（换连接 = 换白板浏览器）。所以插件**不注入端点**，而是常驻一条连接（`exec` 通道）——这也是它和 Lightpanda 接法的本质差别。
- **无窗口 = 无人兜底**：验证码无法人工解决；上传/下载/原生对话框/拖拽/原始 CDP 透传这五类工具在激活 obscura 时被封印并返回明确错误，**绝不回退到 ego 路径**。
- **cookie 只在 serve 进程重启后**从 `--storage-dir` 恢复，同进程内换连接不共享；观察窗是 activity-driven（页面静止时几乎不出帧，不是卡死）。

- **中文截图不再豆腐（1.24.0）**：obscura 自带渲染栈且字体目录默认是空的——同一页 DOM 文本逐字正常，截图却是豆腐块（实测 11,017 B vs 带 `--font-dir` 34,384 B）。插件现在按平台探测系统字体目录并**默认注入** `--font-dir`（`obscuraFontDir: 'auto'`），启动耗时无变化（167 ms → 132/174 ms）；`off` 可关、绝对路径可覆盖、`obscuraArgs` 里自带的 `--font-dir` 优先。前置：macOS/Linux 需装 CJK 字体包，且只对 render-enabled 构建生效。

## Moli 后端（受管无头引擎，可选通道）

第六类连接通道：Rust + rusty_v8 的无头自动化服务器（实测 1.1.31），CDP 面可用度接近 Chrome。设置面板「添加 Moli（受管）」→ 激活即可；二进制**只探测不代下载**（官方是 `curl | sh`，不替用户跑），探测顺序见 `docs/moli.md`。

三条必须知道的语义：

- **一个 serve 进程 = 一个浏览器上下文**（实测：ws B 能读到 ws A 写的 cookie、attach 同一 target）。所以它和 Lightpanda 同构——**注入端点**走 ego 路径，页面在调用之间保持温暖；不要照搬 obscura 的常驻单连方案。
- **`layout` 是能力开关**：默认 `mock` 没有布局/渲染，截图、观察窗实时画面、坐标点击**直接报 `-32000`**（不降级）；要像素能力就把行上的 `layout` 改成 `lazy`（按需）或 `realtime`（常开，实验性）。改了 layout 会重启受管 serve。
- **不支持就显式报错，绝不回退**：不可用的能力返回结构化错误（`BACKEND_UNSUPPORTED`，`retry: never`），不会静默换到 ego/Chrome——迁移时换通道或改 layout，不要重试同一调用。

完整能力表（逐格有实测出处）、`--profile-dir` 语义（不传会落 `%TEMP%`，本机 ACL 下 `os error 5`）与 `moliArgs` 托管参数过滤表见 [`docs/moli.md`](docs/moli.md)。

选择通道（moli / obscura / 无头 / 有头 / ego / tabbit）的**唯一真源**是 [`docs/channel-ladder.md`](docs/channel-ladder.md)：五档 + 五条短路 + `google_browser` 跳无头的实测依据。完整说明（探测顺序 / 能力矩阵 / `obscuraArgs` / 排查）见 [`docs/obscura.md`](docs/obscura.md)。

## 工具清单（39 个，前缀 `bcdp_`，完整索引见 `bcdp_help`）

| 类别 | 工具 |
|---|---|
| 任务空间 | `bcdp_space`（open / close / list / handoff / takeover） `bcdp_status` |
| 页面读取 | `bcdp_snapshot`（语义树） `bcdp_page_info` `bcdp_read_element` |
| 导航/标签/等待 | `bcdp_navigate`（复用 tab / reload） `bcdp_tab`（list/current/new/switch/close） `bcdp_wait`（duration / selector / url / response / load / function / request / event） |
| 交互 | `bcdp_click` `bcdp_fill` `bcdp_hover` `bcdp_drag` `bcdp_select` `bcdp_check` `bcdp_key`（type/insert） `bcdp_scroll` |
| 执行/调试 | `bcdp_js`（页面求值） `bcdp_cdp`（原始 CDP） `bcdp_script`（多步脚本；`verbatim:true` = 原 `bcdp_cli` 的裸 heredoc） |
| 输出 | `bcdp_screenshot` `bcdp_download` `bcdp_upload` |
| 会话/安全 | `bcdp_auth_flush`（登录落盘） `bcdp_login_import`（跨浏览器登录态导入） `bcdp_captcha` `bcdp_dialog`（仅对「跨调用可答」的通道有意义，见下节） |
| 录制/回放 | `bcdp_record`（start / stop / status / list / show / replay） |
| 元工具 | `bcdp_help` `bcdp_doctor` `bcdp_http` |
| 评审（JEV/Laya，外接判定服务可选） | `bcdp_jev_status` `bcdp_jev_frame` `bcdp_jev_ask` `bcdp_jev_run` `bcdp_jev_attempt` |

## 会话录制与回放（`bcdp_record`，1.38.0）

把 agent 的一次页面操作录成一份可读、可重放的 `trace.json`（TraceV3）。工具面是 `bcdp_record` 一个入口、六个 `op`：

| op | 入参 | 做什么 |
|---|---|---|
| `start` | `capture_network?`（默认 `false`）`targetId?` | 开始录制；同一时刻只允许一条录制（重复 start 返回 `already-recording`）。开网络抓取时 `targetId` 缺省取录制器从最近动作工具学到活动 tab；都没有就返回 `target-required` |
| `stop` | — | 结束录制、把步骤与请求按 `step_id` 关联，写出 `<stateDir>/traces/<id>.json`，返回路径与计数（`steps` / `requests` / `requests_dropped`） |
| `status` | — | 实时计数：`state`（idle/recording/stopped）、`paused`、`steps_so_far`、`requests_so_far`、`duration_ms` 等 |
| `list` | — | 已存 trace 的摘要列表（不含步骤与请求正文） |
| `show` | `id` | 读一条已存 trace（经 `parseTrace` 只投影已知字段） |
| `replay` | `id` 或 `path`，`stop_on_error?`（默认 `true`） | 按原顺序经**本插件的工具层**重放每一步（交接/能力闸/空间校验照常生效）；不做时间模拟；重放期间自动暂停录制，重放步骤不会被再次录进去 |

- **录什么**：只有「动作工具」会进 `steps[]`——`bcdp_navigate` `bcdp_click` `bcdp_fill` `bcdp_key` `bcdp_hover` `bcdp_scroll` `bcdp_select` `bcdp_check` `bcdp_drag` `bcdp_upload` `bcdp_dialog` `bcdp_download` `bcdp_tab` `bcdp_wait` `bcdp_js` `bcdp_script` `bcdp_http`（清单见 `src/record/action-tools.ts`，与工具索引、分级表由测试互钉）。`snapshot` / `screenshot` / `console` / `status` 等只读调用、`space` / `captcha` / `jev_*` 等控制面、`bcdp_cdp` 原始传输以及 `bcdp_record` 自己都不录。
- **隐私边界**：`requests[]` 只留 `step_id` / `method` / `url` / `status` / `frame` / `at`——**不含 headers、body、cookie**；URL 里的敏感查询参数（token、api_key、signature、secret、password、sid 等）在入库前就替换成 `REDACTED`；请求数上限 1000，超出计入 `requests_dropped`。`parseTrace` 会重新走一遍净化，手改过的 trace 文件也塞不回不该有的字段。
- **重放的真实性**：逐 step 给出 `ok` / `error`；整体 `ok` 仅当没有失败且没有被 `stop_on_error` 跳过的步骤。默认第一步失败即停；`stop_on_error:false` 跑完并如实列出失败项。
- **通道门控**：只在常活 CDP 通道（`cdpMode=local`）可用；其它模式每个 op 都返回结构化的 `backend-unsupported`，不会静默降级。

## 页内浮层：页面上的「引用 / 录制 / 送入对话」（1.38.0）

除 DSH 侧的观察窗外，常活 CDP 通道还会在被驱动的页面上注入一个小浮层（与 picker 同一条长活连接、同一套 `Runtime.addBinding` 范式，不轮询页面）：

- **悬浮球**：右下角可拖动，位置记在页面的 `localStorage`（`__dsh-overlay-pos`），刷新后仍在该处；单击展开/收起面板。
- **面板**：一行状态（空闲 / ● 录制中 · N 步）+ 三个动作：
  - **引用**：触发既有的点选引用流程（M1.6）——进入点选模式后在页面上点元素，仍以 `@"picks/…"` 引用片进草稿，**不自动发送**；点选期间浮层暂时隐藏，退出点选后恢复。
  - **录制 / 停止录制**：直接调 `bcdp_record` 的 `start` / `stop`，按钮文案与状态行随录制状态实时更新。
  - **送入对话**：录制停止后出现；把最近一条 trace 的摘要/引用片段追加进输入框草稿，**不自动发送**。
- **门控与清理**：只有 `cdpMode=local` 才注入（host 代理在到达 worker 之前就先拒绝其它模式）；切 tab 时浮层跟随活动 target 重新注入；detach、停止观察、禁用、关闭/断开连接、客户端卸载时移除全部痕迹（球、面板、样式与 page 侧控制器）。标签文案来自面板 locale（en/zh）。
- **动作通道**：浮层只通过绑定 `__dshOverlayAction` 上报 `{"action":"quote"|"record"|"send"}`；payload 严格校验（单键、枚举内），畸形输入直接丢弃，不执行。

### 弹窗（alert / confirm / prompt）

ego 后端每次 `bcdp_*` 调用都是**独立的 CDP session**，而 `Page.javascriptDialogOpening` 只投给「弹窗打开前就 enable 过 Page 域」的那条 session —— 所以弹窗**只能由触发它的那次调用处置**。

现在 `bcdp_click` / `bcdp_key` / `bcdp_js` / `bcdp_navigate` / `bcdp_wait(op=function)` 都在**同一次调用内**处置并回报弹窗：默认 `dialog:'dismiss'`（取消/关闭）；`bcdp_click` / `bcdp_key` 沿用 `dialog:'accept'` + `dialogText`，`bcdp_js` / `bcdp_navigate` / `bcdp_wait` 用紧凑写法 `dialog:'accept'` 或 `dialog:'accept:<prompt 文本>'`（不增加 schema 预算）。结果在响应的 `page.lastDialog`（`type` / `message` / `accept` / `handled` / `promptText?`）。`bcdp_js` 触发弹窗时响应仍带 `result` 与 `page.lastDialog`；`bcdp_navigate` 的 `page` 同样带 `lastDialog`；`bcdp_wait op=function` 判定与 `value` 保留，并附 `page.lastDialog`。

运行时对 `Runtime.evaluate`、导航、wait 等非输入命令的 `Page.javascriptDialogOpening` 事件按事件自身的 `sessionId` 自动结算；`input`（click/key）仍走原有 dispatch 超时后结算路径，不会互相抢答。`bcdp_click`/`bcdp_key` 显式 accept 在 native ego-cli 环境变量不继承时由脚本内并发 watcher 补位（`bcdp_js`/`bcdp_navigate`/`bcdp_wait op=function` 也注入同一 watcher）。默认 `dismiss` 不需额外参数；传 `dialog:'accept'` 才要求确认。

`bcdp_dialog` 保留给别的通道（chrome-direct 等）；在 ego 上单独调用它通常只会得到「没有弹窗」。若该标签页已被上一次未处置的弹窗楔死，它会返回 `wedged:true` + `target.targetId`，并直接给出恢复路径：`bcdp_tab op=close target=<targetId>` 关掉后重新导航。

### 文件上传、下载与原生文件对话框（O 层）

**优先走不弹系统窗的便宜路径**（普通文件操作默认用这几条）：

- 已知 `<input type=file>`：`bcdp_upload {selector:'#file', path:'C:\\abs\\a.txt'}`；多文件用 `paths:['C:\\abs\\a.txt','C:\\abs\\b.txt']`（输入需有 `multiple`）；目录输入用 `{selector:'#folder', path:'C:\\abs\\dir', directory:true}`（仅 `webkitdirectory`/目录选择输入）。路径必须是绝对路径，文件/目录类型在点击前由宿主 `stat` 校验；普通 input 收到目录、空列表、相对路径或同时给 `selector` 与 `triggerSelector` 都会在动作前拒绝。
- 只能点按钮触发的隐藏 input：`bcdp_upload {triggerSelector:'#upload-btn', path:'C:\\abs\\a.txt'}`（多文件/目录同样用 `paths[]`/`directory:true`）。运行时支持 `FileChooser` 时先 `waitForFileChooser()`/`waitForEvent('filechooser')` 再点击、`setFiles`；vendored Ego 的 `waitForEvent` 目前只支持 `download`，此时自动改用页面侧对 `input.click()`/`label` 的拦截并 `setInputFiles`，同样不开系统窗。
- 下载仍用 `bcdp_download`：事件通道 `{triggerSelector, savePath}`（anchor / blob）与 fetch 通道 `{url|linkSelector, savePath}` 都保留；`savePath` 已存在时事件与 fetch 通道都返回 `save-exists` 并保留原文件，不静默覆盖。fetch 通道依赖 CDP 端点，`ego-cli` 通道会明确返回 `engine-unsupported`。

**只有页面 API 强制拉起系统 picker 时才走 `bcdp_space op=dialog`**（原生 O 层兜底，不新增工具）：

```json
{"op":"dialog","scenario":"save-picker","paths":["C:\\abs\\out.txt"],"triggerSelector":"#fs-save-btn","overwrite":false,"timeoutMs":30000}
```

- `scenario`：`open-picker`（旧名 `file-picker` 仍兼容）|`folder-picker`|`save-picker`；`paths` 或旧单值 `value` 给目标绝对路径。`triggerSelector`、`triggerScript`、`alreadyOpen:true` 三选一；`overwrite` 默认 `false`，只有显式 `true` 才允许替换已有目标。
- 编排按五阶段执行：路径/类型/策略预检 → 页面以 `userGesture` 装订 picker 触发（不等待最终 promise）→ 只认当前浏览器 owner PID（含 Ego 运行时记录及浏览器子进程）且本次新出现或唯一已打开的窗口 → 按 UIA 元数据（`controlType` / `automationId` / `enabled` / `offscreen`，文案仅兜底）填写、回读并点击 → 双证：对话框消失 + 页面结果（`input.files` 名称/大小或 `{kind,name}` handle）；save 再 `stat` 磁盘目标。结果字段为 `{ok, code?, text, hwnd?, pid?, evidence:{dialogClosed,page:{verified,detail?,reason?},disk?}}`；只有双证齐全才 `ok:true`。
- 失败保持诚实：**默认是 BCD DesktopSupport 自身的 ceiling=2 白名单**（`src/support/dialog-runner.ts` 的 native dialog batch + `DesktopSupport` policy），不是 WPM 插件设置；桌面 WPM 插件实际 `policy=full` = L1·系统输入，但 L1 动作还要 `takeoverAllowed` / `keyInjectAllowed` / `mouseInjectAllowed` / 逐次审批，且 BCD 默认不向 sidecar 传这些 opt-in 门控、不开放 `wpm_mouse`/`wpm_key`，所以默认路径不含 `wpm_key`、剪贴板粘贴或真实坐标点击；拒绝码包括 `invalid_path`、`invalid_request`、`would_overwrite`、`dialog_not_owned`、`control_ambiguous`、`control_not_found`、`control_disabled`、`desktop_unavailable`、`desktop_policy`、`dialog_left_open`、`not_verified`、`page_rejected`、`cancelled`、`timeout`。窗口取消不了返回 `dialog_left_open` + `hwnd`；页面失败或磁盘未变不会报成功。
- **范围边界（P / B / O / H）**：P 页面层（DOM/JS/请求）走 CDP / `bcdp_*`；B 浏览器外壳/特权层（窗口、下载落点、打印、权限气泡、证书、扩展管理）优先浏览器协议/配置；**本计划只交付 O 层文件对话框桥**；浏览器扩展管理属 B 层但另立独立计划；DSH 插件安装/钉版/启停/回滚属 H 层宿主管理面，不经 `bcdp_*` 也不经 WPM。`bcdp_space op=dialog` 不处理 UAC/安全桌面、密码/验证码、任意第三方窗口或浏览器之外的选择器，**也不宣称所有 OS 对话框都能自动**。
- **本机实跑现状（2026-12-27，安装 WPM 0.40.0 + Chrome/Edge Windows 11）**：无对话框的 upload（单/多/目录/按钮/中文空格）、download 事件/fetch 拒绝与无效路径/无 WPM 预检已实跑通过。Win11 把原生选择器放在 `chrome.mojom.UtilWin` 子进程，文件名/主按钮/取消在 `wpm_snapshot` 里是无 UIA pattern 的 `Pane`：BCD 已按元数据/去重代理 Pane 规划，并对无 pattern 控件走 WPM message-door 兜底（无 label `wpm_type`、容忍 WPM 0.40 写后 StrictMode `masked` 误报并以新快照 Name 回读；`wpm_window` minimize+restore 将自有对话框置前，再用点坐标 message-door `wpm_click`；仍无 `wpm_key`/剪贴板/真实鼠标）。`triggerSelector` 现以受信 CDP `Input.dispatchMouseEvent` 点击触发（真实 transient activation，~5.2s），arm 后启动**非阻塞** PowerShell 子进程树查询并与窗口轮询重叠（只在出现候选窗时 await），轮询/置前等待压到 80/30ms；该路已让按钮触发隐藏 `<input type=file>` 的原生打开选择器 `dialog-native-open-input` 实跑通过（约 5.4s），FSA 取消实跑得到 AbortError。但 `showOpenFilePicker` / `showSaveFilePicker` / `showDirectoryPicker` 接受后页面 promise 在本机 Chrome 仍 pending（取消能得 AbortError）；同一 WPM message-door 接受在独立 plain Chrome 159 的 CDP link 下也复现，窗口 `IsWindow=false` 已销毁且页面 activation 仍 active，排除 Ego 运行时专属原因。保存已有目标时同步覆盖确认框会让 WPM 的阻塞式 `SendMessage` 15s 超时。故默认 L2 路径的 FSA 原生正向与覆盖矩阵在本机仍未闭环，按上表诚实拒绝/超时，不能把该机当成“原生对话框已自动完成”的证据。另：项目内 WPM 候选切片（`.scratch/wpm-0.40.0-option3`，基于 v0.40.0，默认行为不变）已做两项独立验证：① 显式 `postClick:true` 用 `PostMessageW`（BCD 仅在 `BCDP_WPM_POST_CLICK=1` 时传）→ `dialog-overwrite-false` 约 7.1s 通过（`would_overwrite`、原文件不变）、`dialog-native-open-input` 通过，`dialog-overwrite-true` 不再卡 SendMessage 但 FSA 页面 promise 仍 pending；② **显式 L1 真实鼠标**：修复 `decide.ps1` 对 patternless 窗口误拒 mouse、`mouse-inject.ps1` INPUT 结构体 pad 导致 SendInput 返回 0、`engine.ps1` mouse 光标定位/恢复与 `forceUserActive` schema 后，候选 `wpm mouse down/up` 以 `channel=input/level=L1 system input` 让 `showOpenFilePicker` 得到 `fulfilled [{kind:file,name:'fsa-l1-target.txt'}]`（约 6.9s）；这是**显式候选 opt-in**实验，不是默认策略，候选尚未装入桌面 profile，BCD 默认也不传这些门控/不开放 `wpm_mouse`。人工物理点击对照同为 fulfilled；完整 opt-in 接线、候选发布/回滚与文档纠正见 plan Phase 6。

### 原生 picker 的显式 L1 opt-in（默认关闭；BCD config `dialogSystemInput`）

明确区分两层：WPM 插件 `policy=full` 允许到 L1，但每条 L1 还受 `takeoverAllowed` / `mouseInjectAllowed` / `keyInjectAllowed` / `requireSystemInputApproval` 门控；BCD `DesktopSupport` 默认 ceiling=2、白名单不含 `wpm_mouse`，是另一层闸。现在 BCD 提供显式配置 `dialogSystemInput: true`（默认 false；不是默认开启）：只有开启后，native dialog 的无 pattern 主/确认/取消才通过原子 `wpm_mouse`（`direction:'click'`, `takeover:true`, `forceUserActive:true`）走真实鼠标；不会加入 `wpm_key`，也不静默升级。BCD 仅在此时用 `allowSystemInput:true` 构造支持通道，sidecar 传完整 `WPM_TAKEOVER_ALLOWED/WPM_MOUSE_INJECT_ALLOWED/WPM_REQUIRE_SYSTEM_INPUT_APPROVAL/WPM_MCP_SYSTEM_INPUT/WPM_POLICY=full` 等门控（HUD 开启），结果/审计行记录 `level=1/takeover/foregroundTaken`，未授权调用仍 `support_denied`。默认调用零 `wpm_mouse` spawn/call。

本机实测状态（2026-12-27 夜）：候选 WPM 0.40.1（`.scratch/wpm-0.40.0-option3`，tarball `.scratch/dsh-windows-parallel-mcp-0.40.1.tgz`，sha256 `0e81ccb2b6f0034c9c498540c531cf14fcbddb8336a13f6605e4b5dc0054e014`，未装桌面 profile）补齐了 worker 透传 x/y、原子 click、光标/焦点行为；候选门禁 `npm run check` = GATE GREEN，held-input 44 passed。BCD opt-in 单测通过（默认拒绝/不 spawn；opt-in 仅放行 mouse、传门控、审计 level1；runner batch/原子 click 测试）。**但本机 live 用显式 opt-in 跑到 `wpm_mouse` level=1 点击后，FSA showOpenFilePicker 的对话框关闭而页面 promise 仍 pending（原生 input 的 L1 live 也仍未闭环），因此 task_6_4 及 task_4_2/4_3 保持未勾选**；不要把 scratch 人工/独立 CDP 的 FSA fulfilled 当作 BCD live 成功。候选补丁/实测/回滚点见 plan `findings.md`。

**English (opt-in L1):** BCD config `dialogSystemInput: true` (default false) is the only opt-in: it makes pattern-less native dialog primary/confirm/cancel use one atomic `wpm_mouse` click with `takeover:true`/`forceUserActive:true`; `wpm_key` is not added and default ceiling remains 2. The support instance sets `allowSystemInput:true` only for that path, passes the complete WPM takeover/mouse/approval sidecar env with HUD on, and records `level`, `takeover`, and `foregroundTaken` in audit/steps. Candidate WPM 0.40.1 tarball (sha256 `0e81ccb2b6f0034c9c498540c531cf14fcbddb8336a13f6605e4b5dc0054e014`) is not installed in the desktop profile and its `npm run check` is GATE GREEN. BCD opt-in unit tests pass, but the current live BCD harness still leaves FSA's page promise pending after the real L1 click closes the dialog; the live L1 matrix remains blocked/unchecked.

**English:** Prefer dialog-free quick lanes: `bcdp_upload` with `selector|triggerSelector`, `path|paths[]`, optional `directory:true` (absolute paths stat-checked before any click), and existing `bcdp_download` event/fetch paths (existing `savePath` is never overwritten). Reserve `bcdp_space op=dialog` (`scenario: open-picker|folder-picker|save-picker`, `paths`, `triggerSelector|triggerScript|alreadyOpen`, `overwrite:false` default) for picker APIs that force a native window. The orchestrator uses owner-PID process-tree matching, metadata-first UIA planning, and dual proofs (dialog gone + page result; save also disk stat); failures return stable codes such as `would_overwrite`, `dialog_left_open`, `not_verified`. `triggerSelector` uses a trusted CDP `Input.dispatchMouseEvent` click (real transient activation ~5.2s); immediately after arming it starts a non-blocking PowerShell child-process lookup overlapped with window polling (awaited only for a candidate window), and polls at 80ms with 30ms foreground settle. Scope is only the O-layer file-dialog bridge: browser extension management is B-layer and a separate plan; DSH plugin lifecycle is H-layer and stays in host profile management. It does not cover UAC/secure desktop, passwords, or arbitrary windows. On the 2026-12-27 live host quick upload/download and preflight checks pass. Win11's `chrome.mojom.UtilWin` picker controls are pattern-less UIA Panes; BCD plans them by metadata/proxy dedupe and falls back to WPM's message door (unlabeled type with fresh-snapshot Name readback, tolerating WPM 0.40's StrictMode `masked` error after write; minimise/restore the owned dialog to the foreground then point message-door click; still no wpm_key/clipboard/real mouse). This makes the hidden `<input type=file>` native open picker pass live (~5.4s). FSA showOpen/showSave/showDirectory still leave the page promise pending after accept in this host's Chrome (cancel yields AbortError); the same pending reproduces in plain Chrome 159 over a CDP link with window `IsWindow=false` destroyed and renderer activation still active, so it is not Ego-specific. Save-over-existing also blocks WPM's synchronous message click on the overwrite confirmation until its 15s timeout. The FSA native positive/overwrite matrix is therefore not closed on this host and refuses/times out honestly.


### 浏览器扩展管理（B 层，`bcdp_space op=extensions`）

在受管 Chromium 或支持浏览器级 CDP 的通道上，用同一个 `bcdp_space` 管扩展（不加新工具、不点 chrome://extensions）：

- 列表：`bcdp_space {op:'extensions', scenario:'list'}` → 返回 `{ok:true,extensions:[{id,name,version,enabled,permissions,hostPermissions,pathLength}]}`。权限来自该 unpacked 扩展目录的 `manifest.json`；结果不返回完整安装路径。
- 安装解包扩展：`bcdp_space {op:'extensions', scenario:'load', value:'C:\\abs\\unpacked-ext'}`。目录必须存在且 `manifest.json` 有数值 `manifest_version` 和非空 `name`；成功后重新 list 读回，返回 `{ok:true,id,extension,verified:true}`，读不回返 `not_verified`。
- 卸载：`bcdp_space {op:'extensions', scenario:'uninstall', value:'<32 位 a-p 扩展 id>'}`；成功后重新 list 确认消失，返回 `{ok:true,id,removed:true,remaining:[...]}`。
- 诚实边界：Chrome 159 的 Extensions CDP 只支持 unpacked 的 list/loadUnpacked/uninstall；**启停与商店安装不支持**，`scenario:'enable'|'disable'|'install'` 在动作前返回 `{ok:false,code:'unsupported_operation',retry:'never',actionSent:false}`，不用 WPM 盲点 UI。通道不支持浏览器级 Extensions 时返回 `engine_unsupported`。DSH 插件安装/启停/回滚仍属 H 层宿主管理面，不走本操作。
- 运行时代码把 `Extensions.*` 作为 browser-level CDP 方法发送（不经 page session），真实运行见 `scripts/native-dialog-acceptance.mjs --only extensions-crud`。

**English:** B-layer extension management via existing `bcdp_space op=extensions`: `scenario:list` returns unpacked extensions with id/name/version/enabled and manifest permissions (no full path), `load` takes an absolute unpacked directory and verifies via list readback, and `uninstall` takes a Chrome extension id and verifies absence. Chrome 159's CDP Extensions domain has no enable/disable or store-install commands, so those actions return `unsupported_operation` before any action; non-Chromium/restricted channels return `engine_unsupported`; DSH plugin lifecycle remains H-layer and out of scope.

### 1.5.0 迁移表（旧名 → 新调用）

wait / space / escape 三族已按 `op` 合并，旧工具名**移除**（不保留别名——别名同样吃 schema 预算，等于没省）。其余工具名不变。

| 旧调用 | 新调用 |
|---|---|
| `bcdp_wait` `{ms}` | `bcdp_wait` `{op:"duration", ms}` |
| `bcdp_wait_for_selector` `{selector, state, timeout}` | `bcdp_wait` `{op:"selector", selector, state, timeout}` |
| `bcdp_wait_for_url` `{pattern, timeout}` | `bcdp_wait` `{op:"url", pattern, timeout}` |
| `bcdp_wait_for_response` `{url, body, timeout}` | `bcdp_wait` `{op:"response", url, body, timeout}` |
| `bcdp_wait_page` `{op:"load"\|"function"\|"request"\|"event", …}` | `bcdp_wait` 同名 op（`op` 取值不变，直接搬家） |
| `bcdp_space_open` `{name}` | `bcdp_space` `{op:"open", name}` |
| `bcdp_space_close` `{name, keep}` | `bcdp_space` `{op:"close", name, keep}` |
| `bcdp_cli` `{script}` | `bcdp_script` `{script, verbatim:true}` |

> `op` 合并后各 op 的必需参数写在工具描述里；缺参会返回带 op 名的 `reason`（如 `bcdp_wait: selector is required for op=selector`），不会静默降级。

## 工具注入分级（懒注册 / 分级 / 锁定）

34 个非核心工具全量注册时，**每个会话每一轮**都要为它们的 schema 付费（挂载级实测 `description` + `parameters` 序列化 = **25,933 字符** ≈ 7.4K token，1.10.0；1.7.0 曾测为 24,631）。而不碰浏览器的会话一个也用不上。插件因此把「谁能出现在模型面前」收成一处策略（`src/toolTiers.ts`），分**八批**注入。

> **8 批 ≠ 8 个开关**。批次是*注入时机*，开关是*用户面*（§9.3「开关与批次解耦」）。当前 4 个开关管 8 批：`toolBrowse` 管 act+observe+wait 三批并按波次放行，`toolExtended` 管 power+session，`toolEscape`、`toolJudge` 各管一批。所以「`toolBrowse` = 19 个」指的是**并集上限**，实际第一波只放 13 个。

| 批次 | 成员 | schema | 何时出现 |
|---|---|---:|---|
| **core** 常驻（1） | `bcdp_help` | 504 | 永远在场，不可封印——它是 lazy 唯一的解锁入口与运行态查询（后端 / space / 已解锁批次），零副作用 |
| **act** 动手（13） | space / navigate / click / fill / key / hover / scroll / select / check / drag / tab / status / doctor | 8,652 | `lazy` 下首次活动放第一波（status 探测/连接也在这里） |
| **observe** 观察（5） | screenshot / page_info / read_element / js / snapshot | 3,278 | 第二次活动 |
| **wait** 等待（1） | `bcdp_wait`（duration / selector / url / response / load / function / request / event） | 1,976 | 第三次活动 |
| **power** 重量级（5） | raw CDP / http / upload / download / dialog | 3,692 | 首次活动（同 `toolExtended`） |
| **session** 登录态（4） | captcha / wait_for_human / auth_flush / login_import | 3,001 | 首次活动（同 `toolExtended`） |
| **escape** 逃生舱（1） | `bcdp_script`（`verbatim:true` = 原 cli 的裸 heredoc） | 1,487 | 首次活动（1.7.0 起不再吃活动闸豁免，见下） |
| **judge** 评审链（5） | `bcdp_jev_*` | 3,343 | 除解锁外，**还要求配了 JEV 或 Laya Key** |
| **合计** | 35 | **25,933** | — |

> 表内 schema 与合计均为 1.10.0 **挂载级实测**（`tests/tier-mount.test.ts` 的度量用例打印），八批求和 = 25,933 与全量档逐字对齐。
>
> **1.38.0 更新**：新增的 `bcdp_record` 归入 **power** 批（默认随 `toolExtended` 放行），`bcdp_console` 此前已归入 observe 批，现在全量注册面为 **39 个工具**。上表的分类行数与字符数是 1.10.0 的历史快照；现行注入面与 schema 总量以 `tests/tool-tiers.test.ts` / `tests/ego-surface.test.ts` / `tests/tier-mount.test.ts` 的断言为准（39 个工具同挂载时序列化合计 31,363 字符，schema 预算上限 31,700）。

### 通道（kind）维度的第二道闸

八批分级之外还叠一道**按激活通道的闸**（`src/toolKinds.ts`）：某通道根本翻译不了的工具根本不进注入面——这比“注入了、一调就报错”更好（模型不会反复撞一条永远走不通的入口，错误文案也不污染上下文）。首版只对 `tabbit-cli` 收窄到 13 项；`cdp` / `ego-cli` / `lightpanda` / 未激活 一律 `'all'`，**行为与改造前逐字一致**（`tests/tier-mount.test.ts` 钉住了这条回归）。`core` 级（`bcdp_status`）永不吃这道闸——它既是 lazy 的唯一解锁入口，也是解释“工具为何不在”的唯一渠道（返回值带 `backendKind` 与 `toolFace{live,sealed}`，`bcdp_help topic=injection` 给全量说明）。这道闸与 `capabilitiesFor(engine)` 的执行期投影**并存不合并**：前者是“通道翻译不了”（冷启动即可判），后者是“连上了但某个 CDP 域不可达”（attach 后才知）。

设置项在插件设置页**最上方**的「工具封印」分块（全部 volatile，翻完当场生效，不重启插件）——一个开关管一组批次，形状照 dsh-prime-memory 的「工具封印」：

- **`toolInjection`** `lazy`（**默认**：只常驻 `bcdp_help`——它是唯一的解锁入口兼运行态查询，其余首次 `bcdp_*` 调用后按开关注入）/ `always`（挂载即全量，历史行为）。
- **`toolBrowse`**（act + observe + wait = 19）/ **`toolExtended`**（power + session = 8）/ **`toolEscape`**（script = 1）/ **`toolJudge`**（5）：开 = 该批可被放行，关 = 该批从模型工具列表移除。四组各自独立，封一组不波及别组；`core` 级不给开关（封了就没了活动入口）。
- **`subagentAllow`**（**默认空**）：子代理（`delegationDepth > 0`）能看见哪些 bcdp_* 工具。空 = **一个都不注入**，连入口工具 `bcdp_help` 也不给——入口是「把 37 个工具拖回上下文」的开关，子代理持开关等于默认拒绝形同虚设。写工具名（`bcdp_page_info`）或面名（`browser`）即按该名单放行（仍受上面四个开关与通道闸约束）。

**1.7.0 起 `escape` 不再吃活动闸的例外**：`bcdp_script` 仍是唯一能在一次调用里干完任意多步任务的入口（`page` / `browser` / `taskSpaces` / `fetch` / `cdp` 全预置），但它不再常驻——先调一次常驻的 `bcdp_help` 即可拿到它。豁免的代价是它单独占 ≈1,700 字符/轮（比收窄后的整个常驻面还大三轮），而 lazy 会话里模型本来就要先调 `help`。如果你需要「冷启动直接写脚本」的旧行为，设 `toolInjection = always`（或留在 1.6.x）。

行为要点：

- **注册面固定，可见性用宿主的 `when` 判定**（`src/toolGate.ts`）。37 个工具在挂载时一次性注册，宿主的 `ToolRegistrationOptions.when` 逐 agent、逐 step 决定「这一步看不看得见」——false 时**声明与派发同时移除**，所以 schema 成本仍然是 0（工具不进模型工具表）。这么改修掉了「封印 = 反注册」的两个硬伤：① 反注册会让 `ctx.tools.restrict()` / preset `toolFilter` 的静态名单失效（未知名抛错）；② 反注册没法表达「只对某个会话可见」。
- **`lazy` 的解锁状态按会话**：`Map<sessionId,{depth,lastAt}>`。A 会话调一次 `bcdp_help` 只把 A 推到深度 1，B 仍然只看得到 `bcdp_help`；没有 sessionId 的调用（全局 / 后台）**不解锁任何人**。判定只读本会话，绝不跨会话取最大。
- **子代理默认零注入**：`delegationDepth > 0` 的 agent 只有在 `subagentAllow` 命中时才看得见工具，默认连 `bcdp_help` 都没有（见上面的设置项）。
- **闲置自动收回**：`lazy` + `idleTimeoutMin > 0` 时，空闲回收按 `lastAt` **逐会话**清掉解锁；下次活动重新铺开。`always` 模式不受影响。
- `legacyEgoToolNames` 的 `ego_*` 别名跟随其 `bcdp_*` 本体的级别。
- 当前注入面与会话解锁状态写在 `bcdp_doctor` 报告（`tool gate: mode=when sessions=2 depth=1a2b3c4d=2 subagent=off` 一行说明谁是会话、各自解锁到第几批；宿主没有 `when` 能力时显示 `mode=legacy` 并打一条 warn，绝不静默）。注入面本身也在报告里（例：`tool injection: mode=lazy browse=open extended=open escape=open judge=open judgeKey=none active=yes → live 28 / sealed 6`，即一次 `bcdp_status` + 一次 `doctor` 之后的面），不用猜。注意 `doctor` 本身已属 act 批，要先调 `bcdp_help` 才能拿到它；冷启动时模型面上只有 `bcdp_help` 一个；调一次后它自己报 `live=24 sealed=11`（**调用后**的口径，不是调用前的 1）。
- 默认档下不碰浏览器的会话只有 **1** 个工具在场（`bcdp_help` = 504 字符 ≈145 tok，较 1.5.0 的 4,978 字符 **−89.9%**、相对当前全量 25,933 字符 **−98.1%**）；它是解锁入口，调用即按批次铺开其余工具。要回到历史行为把 `toolInjection` 改成 `always`（35 件全在场需再配一个评审 Key）。
- **各档实测注入面**（挂载级口径，1.10.0；序列化工具的 `name + description + parameters` 求和，token 按 3.48 字符/token 折算）：默认 **1 个 / 504 字符 ≈145 tok** → 首次活动（act 批 + power + session + escape）24 个 / 17,336 ≈4,982 tok → 第 2 波（+observe）与第 3 波（+wait）后 30 个 / 22,590 ≈6,491 tok → 全量（always + 评审 Key）35 个 / 25,933 ≈7,452 tok。这些数字由 `tests/tier-mount.test.ts` 的度量用例当场打印，不靠估算。
- 五个字段都带 schema `.default()`：volatile 字段的表单描述符直接拿 schema 默认值，不写默认会出现「面板显示 A、运行时用 B」。

> 取舍提醒：窄工具（一个动作一个工具）是模型写对参数、少重试的护栏。1.5.0 只合并了 **wait / space / escape** 三族同源冗余（41 → 34，省 1,869 字符 schema）：五个 wait 共用同一 preamble 与 timeout 语义、三个 space 本就是同一个 op 工具的碎片、cli/script 是同一 heredoc 运行时。代价是这三族的旧工具名不再存在（见上方迁移表）；交互原子（click/fill/key…）**不合并**，因为它们是模型写对参数的护栏。

## 随包 skill：`bcdp-browser`（`/bcdp-browser`）

1.10.0 起插件随包注册一个 skill，把“流程”从工具 schema 里搬出来，schema 只留“能力边界”：

- **两个入口分工**：`bcdp_help` 给**运行态**（后端 / space / 已解锁批次 / 单工具 `topic` 提示）；skill 给**流程**（一次循环、六条铁律、后端降级表，以及 `references/recipes|recovery|eval.md` 三册按需读）。明确写了“不要用 help 代替流程，也不要反复读 skill”。
- **怎么被加载**：模型自主（卡片 `description` + `whenToUse` 路由）+ 用户手动（`invocation.userInvocable: true` → `/bcdp-browser`）；系统提示另注入一段“非平凡浏览器任务前先加载”。
- **加载不解锁**：skill provider 拿不到调用方 sessionId，做不了会话级 pulse；所以读完说明仍需调一次 `bcdp_help` 才会铺开工具面（SKILL.md 里明写了这条）。
- **rank 600 / source `bundled`**：同名去重时 rank 小者胜，用户自建或共享目录的 `bcdp-browser` 可以覆盖包内版。
- **单测与产物同路径**：`src/skill/index.ts` 与 `lib/skill/index.js` 都保留一级目录，`../../skills/` 在两边都指向包根。

## 任务空间命名与并发隔离（1.6.0）

> **默认就是会话隔离**：不传 `space` 的调用落在**本会话自己的**任务空间 `dsh-agent-<会话id前8位>`，两个会话永远不会共用或抢占同一个浏览上下文。**只有显式写 `space: 'default'`（或 `bcdp_space op=open name='default'`）才会用那个跨会话共享的具名槽。**

| 你怎么写 | 落到哪个空间 |
|---|---|
| 省略 `space`（默认，`defaultSpace` 未设 = `:auto`） | `dsh-agent-<会话id前8位>`，每会话独立 |
| `space: 'default'` / `op=open name='default'` | 共享具名槽 `default`（此后该会话固定用它） |
| `defaultSpace: 'default'`（配置项改成具名） | 所有会话默认都用 `default`（退回旧行为，全局生效） |
| 无 session 的调用（`__global__`） | `default`，保证向后兼容 |

- **`defaultSpace`（A）**：volatile 标量，**留空/缺失折叠为 `:auto`**（1.6.0 起，此前折叠为 `default`），热更新不重注册。注意区分两个概念：配置值 `cfg.defaultSpace`（schema 里那个，可以是 `:auto` 或具名）与运行时**当前会话活值** `cfg.activeSpace`（命令实际用的 `useSpace(...)` 入参）；前者是设置，后者随会话与显式选择切换。
- **`:auto` 派生（C）**：`:auto` 在**两种模式**下都派生 `dsh-agent-<sid8>` —— 空间**命名**与 `isolateSpaces`（那个只管 Profile 落盘还是内存沙箱）是两条独立的轴。会话 id 会先剥掉 `session-` 前缀再取 8 位：真实 DSH id 形如 `session-52adc205-…`，直接 `slice(0,8)` 会得到 `session-`，让**所有会话撞成同一个空间**——这正是隔离失效的经典坑，已用 `sessionSpaceToken()` 修掉并有回归测试。
- **会话级隔离（B）**：活动空间追踪器按 `sessionId` 键控成一张槽位表（`Map<string,Slot>`，无 session 的调用落 `__global__` 槽保持向后兼容）。每个 `bcdp_*` 调用一进来就 `setCurrentSession(callingSessionId(exec))`，所以**并发多会话各开各的空间互不漂移**——A 会话重启空间不波及 B。
- **不要再手动建编号空间**：不需要 `#4`/`#5` 这类手工命名，隔离已经由会话派生自动完成；需要共享就走显式 `default`。

### 跨调用稳定定位（D1）

`bcdp_snapshot` 现在带稳定 locator：输出里每个可交互节点除了 `[ref=N]` 还附 `loc=css:…` / `loc=role:…` / `loc:href:…`。**跨调用请优先用 `loc=` 而非 `@N`**——`@N` 每次快照重新编号且其 ref 映射只活在取快照的那个子进程里，而 `loc=` 稳定、能跨子进程命中（`bcdp_click` / `bcdp_fill` 直接吃 `loc=...`）。这是插件层解法，未改内置运行时 SDK 的 ref 编号生成。

### navigate 卡死自愈（F）

`bcdp_navigate` 包了一层 watchdog：当一次导航因页面主线程挂死而 eval 超时 / `no active tab` 时，先**开一个空白 tab 再关掉挂死那个**（顺序关键：先关会触发末-tab 守卫留下死 tab），然后重试一次，结果附 `recoveredFrom`（正常路径为 `null`）。重试**硬上限一次**，二次仍卡如实返回，不用反复换 tab 掩盖真错误。

## 观察窗怎么用

右下角 **🌐 常驻小球** → 点开：

- **主画面**：agent 当前页面实况；点击/拖动/滚轮直接操作页面，Ctrl+滚轮缩放视图、Ctrl+拖动平移，双击复位。点击画面后可直接键盘输入，支持中文 IME、粘贴、Tab/Enter/方向键及 Ctrl/Cmd 快捷键。
- **选择元素**（点选引用）：点一下工具条进入点选模式，再点实时画面里的任意元素——插件捕获其 `backendNodeId`/`tag`/`id` 与语义描述，以 `[CDP-PICKS]` 结构化块并入对话输入框草稿；同一页面的多次点选自动合并进同一块并依次编号，agent 按编号精确取用。浮动观察球与侧边栏 Tab 均可用。
- **整页锚点报告**（@引用）：侧栏/历史抽屉里每个 tab 项的 `@` 按钮——一次点击抓取该页全部可交互元素（role+name+快照作用域 `sb-<anchor>`），归档为一份 `@"picks/*.json"` 整页报告投进输入框，让 agent 一眼拿到当前页面上下文而无需逐元素点选。同页二次点击覆盖刷新。这是 tab 粒度的快捷引用，与逐元素点选互补。
- **标签页条**：顶部横排，点选切换，`×` 关闭。
- **历史抽屉**（🕘）：按时间回看访问轨迹。
- 操作时下方网址行就地显示提示，2 秒后恢复。
- 面板关闭、sidebar Tab 隐藏或组件卸载后，1.5 秒宽限结束即停止画面生产。仅把 DSH 窗口切到后台不会停止串流，避免回前台时反复重建 WGC/FFmpeg；异常关闭由 120 秒 worker lease 超时兜底。

### 画面后端

## 对标：与桌面半 `dsh-windows-parallel-mcp` 的关系（The sibling project）

浏览器和桌面是两个包、两套失败模式、两个权限面。它们只在三处相交，且每一处都写成了文件：

- **手操租约**：谁在操作、租到什么时候、CLI 通道只提示不阻断 —— 契约在桌面包的
  `docs/handoff-contract.md`，浏览器侧实现在 `src/cast/handoff*`。人持有页面时，agent 调用直接拿
  `USER_CONTROLLING`，**不排队**。
- **审计词汇**：两侧各写各的 JSONL（浏览器 `panel-audit.log`、桌面 `%LOCALAPPDATA%\wpm\audit.log`），
  字段名一致、内容一致地不记录用户输入。
- **跨层护栏**：任一侧在 1.2 秒内动过同一块屏，另一侧的**写**动作被拒（`cross_layer_conflict`），
  各自读对方的审计日志尾行；规则两边同一份实现、同一组测试。

催生这些结论的对照材料在桌面仓的 `docs/capability-matrix.md`（31×19 能力矩阵）、
`docs/gap-register.md`（21 项缺口 + P0..P3 路线）与它们的中文版。"点选结果"与桌面侧 `wpm_preview`
的字段对照表在 `docs/pick-contract.md`（本仓）与 `docs/handoff-contract.md` §7（桌面仓）。

The browser half and the desktop half are separate packages with separate failure modes and permission
surfaces. They meet in exactly three places — the hand-operation lease, the audit vocabulary, and a
cross-layer fence that refuses a write when the other half acted within 1.2 seconds — and each of those
is a document plus a test, not a convention.
