## 1.35.0 (2026-12-21)

**反机器人验证取证下沉到传输层：`browser-fetch` 在渲染页结果上附带 `verification` 记录，并把疑似验证页落盘为 `page.html` + `meta.json`。** 以 `next` 通道发布（不设 Latest 徽标、跳过 dsh-* 线标签），`latest` 维持 1.33.5。

### 新增
- `src/antibot-evidence.ts`：`detectVerificationPage(finalUrl, html)` 纯信号扫描（URL `/captcha`·`/sorry`·`antip=`·百度 verify/wappass、标题、正文验证码/滑块/widget 标记；正常结果页零信号）；`saveAntibotEvidence(...)` 落盘到 `<stateDir>/anti-bot-evidence/<host>-<UTC 时间戳>[-n]/{page.html, meta.json}`（请求/最终 URL、状态码、humanCheck、signals、标题、字节数、`interrupt: { stop: true, retry: false, solveInPage: false }`；任何落盘失败返回 `{ ok:false, error }` 不抛）；`antibotEvidenceNote(...)` 生成「证据在哪、未自动求解」提示；`verificationRecord(...)` 组装结构化记录。
- `src/browser-fetch.ts`：`fetchRenderedHtml` 成功结果新增可选 `verification`（`suspected: true`、`signals`、`evidence: { ok, dir, files }`、`note`）；`detectVerificationPage` 信号或 `humanCheck.detected` 命中即取证；`bot-wall` 错误同样附带 `verification` 与证据路径提示；老调用方无感（字段可选）。证据目录默认 `resolveEgoStateDir()/anti-bot-evidence`，测试可用 `deps.stateDir` 隔离。
- `tests/antibot-evidence.test.ts`：信号扫描（搜狗 `/captcha/?m=1&antip=new_hd` 类 URL、正文/标题信号、正常页零误伤）、证据落盘文件与 meta 字段、命名冲突后缀、错误返回不抛、以及 `fetchRenderedHtml` 结果携带 `verification` / `bot-wall` 附带的接线断言。

### 兼容性
新增导出为增量接口，不破坏现有 `fetchRenderedHtml` / `resolveUrl` 形状；不自动解题、不重试、不替调用方决定是否停止。

**English:** Anti-bot verification evidence moves down to the transport layer. `browser-fetch` announces verification signals on rendered-page results through an optional `verification` record and retains the raw page plus `meta.json` under `<stateDir>/anti-bot-evidence/<host>-<timestamp>/`; `bot-wall` errors carry the same record. Normal result pages produce no signals and write nothing. New module `src/antibot-evidence.ts` (`detectVerificationPage`, `saveAntibotEvidence`, `antibotEvidenceNote`, `verificationRecord`) with tests in `tests/antibot-evidence.test.ts`. Published on the `next` dist-tag (no Latest badge, dsh-* line tags untouched; `latest` stays 1.33.5).
## 1.34.1 (2026-12-21)

**补号重发：v1.34.0 的 tag 门禁被判红（Linux 无显示环境下若干测试依赖真实 platform/env），npm 未发布、latest 未受影响。** 本版把那些跨平台断言钉到显式 `platform`/`env`（或按既有的 display-less 规则跳过），并随当前 main 的 S4 修复一并发布；通道仍为 `next`（不设 Latest 徽标、跳过 dsh-* 线标签），`latest` 维持 1.33.5。

### 修复
- T7/T10/T11/T12 的测试显式注入 `platform`/`env`：无 DISPLAY 的 CI 不再把「桌面契约」读成 no display，也不再静默跳过。
- BDD 影子镜像随版本号重新派生（`@bdd-hash` 与源码一致）。

**English:** Retry release after v1.34.0's tag was rejected by the gate (platform-dependent tests on a display-less Linux runner). The tests now inject an explicit platform/env (or skip per the existing display-less rule); the release channel is still `next` (no Latest badge, `dsh-*` line tags skipped), `latest` stays at 1.33.5.
## 1.34.0 (2026-12-21)

**窗口形态模型与双储备：每条通道链路按 headed / headless / headless-shell 三形态解析路由，激活预留拆成 headed / headless 两键，面板双下拉。** 本版首次以 `next` 通道发布（不设 Latest 徽标、跳过 dsh-* 线标签），`latest` 维持在 1.33.5，冒烟通过后由人工晋级。

### 本轮内容（S1–S3）
- S1：清理 `package.json` 已删除包声明（`dsh-client-ui-settings-plugins`），`tests/manifest.test.ts` 卫生守卫。
- S2：`WindowForm` 形态推导 + `BrowserLink.windows?` + `activeTargetIdHeaded` / `activeTargetIdHeadless` 双储备 + legacy `activeTargetId` 投影 + 面板双下拉。
- S3：`config.headlessShell` 形态化（darwin Puppeteer 缓存候选）、`windowForm` 进 attach/status/help/doctor、`space op=window` 三值裁决。

### 兼容性
无破坏性变更；旧配置（无 `windows` 字段）读回投影到 legacy 激活别名，写新字段后别名清空。

**English:** Window-form model with dual activation reservations. Every channel link resolves per form (headed / headless / headless-shell); the panel shows two activation dropdowns. First formal release on the `next` dist-tag (no Latest badge, `dsh-*` line tags skipped); `latest` stays at 1.33.5 until a post-smoke manual promotion.
## 1.33.5 (2026-12-20)

**正式版封顶：23 个 rc（rc.1–rc.23）极致细分后收口。**

### 本轮细分
- 1.33.4 已封顶不动；本版从 1.33.5-rc.1 起逐条 rc 发布，每个 rc 独立版本 / CHANGELOG / build / commit / annotated tag / npm rc 通道 / GitHub Pre-release。
- 代码本体沿用 1.33.4 的四条修复（#143/#125/#110/#108），本版只做发版粒度收口。

### 兼容性
本版回 latest 与 Latest 徽标；dsh-* 线标签由 CI 自动同步。

**English:** Final 1.33.5 after a 23-step rc ladder (rc.1-rc.23); rc versions published to the rc dist-tag, this one restores latest and the Latest badge.

