## 1.38.2 (2027-01-02)

**修复：login-import 的无头实例被强杀后，日常浏览器 profile 留下未干净退出标记，下次正常启动进入崩溃恢复——扩展被重置、全站登出、同步重建（issue #68）。** ABE（Chrome/Edge 127+）把 cookie 解密绑定到真实二进制与真实 profile 位置，复制 profile 解不出任何 cookie（已实证），所以无头实例只能挂载真实 `User Data`——这使「进程怎么死」成为安全问题：插件自己的 `taskkill /F` 升级分支、或用户在任务栏手动结束宿主任务（此时 `finally` 根本不执行），都会让 profile 带上 `profile.exit_type=Crashed` / `exited_cleanly=false` 标记；报告人在 Edge 159 / Windows 11 上实测到下一次正常启动据此进入恢复流程，扩展目录被清空、站点会话全部失效（书签/历史/密码仍在），约 3.5 分钟后同步才把扩展拉回。

- **修复**：`src/login-import.ts` 新增 `prefsCarryCrashMark` / `normalizeExitMarkJson` / `normalizeExitMark`——`finally` 在确认本会话实例已死（优雅关闭或升级强杀）之后，把两个干净退出键还原为优雅关闭会写入的值（临时文件 + rename 原子写；best-effort 永不抛、只动这两个键）。报告新增 `exitMarkNormalized`。
- **只报不遮**：导入前预检源 profile，若带有**上一次**会话的未干净标记，报告 `previousExitUnclean:true` 但**不**就地归一化——标记可能来自用户自己的浏览器崩溃，遮住它就等于遮住真问题。用户手动结束宿主导致的中途强杀无法在进程内归一化（`finally` 不执行），工具描述已披露该残余风险；下一次导入的预检会把它报出来。
- **返回路径收口**：早退 / 无端口 / ego 未运行 / catch 四条返回统一经 `pendingReport`，`finally` 得以附加字段（与 `restoredFromBackup` 同机制）。
- **披露**：`bcdp_login_import` 描述加注「源 profile 以无头方式挂载在真实位置（ABE 所必需）；导入后请优雅退出宿主，中途强杀可能留下崩溃恢复标记」；输出 schema 声明 `previousExitUnclean` / `exitMarkNormalized`。
- 测试：`tests/login-import.test.ts` 新增 5 例——纯函数检测（两种标记 + 垃圾输入）、归一化保邻居键、文件就地改写与二次调用幂等、缺文件不抛；集成例断言**早退路径**下 `finally` 仍归一化标记并置 `exitMarkNormalized:true`（移除 finally 调用即失败）。
- 验证：`npm run typecheck` 通过；`npm run lint` 通过；`npx vitest run` **246 files passed / 7 skipped，2,918 tests passed / 15 skipped**；`npm run bdd:check` 153 up to date（login-import / index 两镜像重新生成）；schema 预算闸未抬天花板（39 工具合计仍 ≤ 31,700）。

## 1.38.1 (2027-01-02)

**收尾 DSH 0.4 兼容（吸收 PR #61，感谢 @pengwow），主线声明范围 `>=0.1.0-rc.2 <0.5.0-0` 的实现、元数据与文档对齐。** `e5ed45a6` 已吸收 PR #61 的宿主区间放宽与 v3 picks 目录解析（`src/workspace-picks.ts` 的 `workspaceMainDirectory`，旧宿主仍优先 `Workspace.path`）；本次补齐其余未落地部分并按当前主线适配：`safeAgents` 优先经 `ctx.get('agents')` 读取可选服务（0.4 起对未 inject 服务做属性读取会抛），仍回退旧宿主的属性读取；新增 `syncExistingAgents` 并在入口工具全部注册后调用，为安装/热重载时已存活的 registry-mode Agent 推送入口面（`bcdp_help`），`agents.list()` 缺席/异常/非数组时安静跳过；`dshReleases` 登记 `0.4.0-alpha.1: experimental`；README、package 描述与 package-lock 的区间对齐 `<0.5.0-0`。未引入 PR 的 `src/workspace-dir.ts`、其 BDD 镜像与测试（主线已有等价的 `workspace-picks.ts` + `tests/workspace-picks.test.ts`）；`lib/index.js` 已用 `npm run build` 重建。

- 测试：`tests/tool-gate-registry.test.ts` 覆盖 `ctx.get('agents')` 读取、旧宿主回退、`syncExistingAgents` 的 registry-only 与容错边界；`tests/tool-gate-host.test.ts` 增加挂载级用例（registry 宿主 `apply()` 后已存活 Agent 拿到入口面）；`tests/host-range.test.ts` 断言 `0.4.0-alpha.1` 登记为 `experimental`。
- 验证：`npm run typecheck` 通过；`npm test` 246 passed / 7 skipped（2913 passed / 15 skipped）；`npm run build`、`npm run bdd:check`、`npm run check:version` 通过。

## 1.38.0 (2026-12-30)

**新增会话录制/回放 `bcdp_record` 与页内常驻浮层（计划 record-replay-cdp，目标版本 1.38.0）。** agent 的一次页面操作现在可以录成 `trace.json`（TraceV3），停录后按原顺序经本插件工具层重放；在常活 CDP 通道（`cdpMode=local`）上，被驱动的页面里还会出现一个可拖拽浮层（引用 / 录制 / 送入对话 + 状态行），与 DSH 观察窗互补。

### 新增

- **`bcdp_record` 工具（39 个工具，归入 power 批）**：一个入口六个 op——`start`（`capture_network?=false`、`targetId?`）、`stop`、`status`、`list`、`show {id}`、`replay {id|path, stop_on_error?=true}`。`stop` 把步骤与网络请求按 `step_id` 关联后写到 `<stateDir>/traces/<id>.json`；`replay` 经插件的工具层 `execute` 逐步重放（交接门、能力门、tab 复活、空间校验照常生效），不模拟时间，重放期间录制暂停，逐步报告 `ok`/`error`，整体 `ok` 仅当无失败且无被 `stop_on_error` 跳过的步骤。
- **`src/record/record-trace.ts` — TraceV3 数据模型**：`steps[]`（`step_id`/`tool`/`args`/`at`/`ok`/`error`/`frame`）与 `requests[]`（`step_id`/`method`/`url`/`status`/`frame`/`at`）。隐私契约写在模型层：URL 敏感查询参数（token/api_key/signature/secret/password/sid 等）统一替换为 `REDACTED`，从不携带 headers/body/cookie；请求上限 1000，超出计入 `requests_dropped`；`parseTrace` 只投影已知字段，手改过的文件也塞不回多余数据。
- **`src/record/record-recorder.ts` — 录制器状态机**：idle → recording → stopped，围绕动作工具调用缓冲步骤；支持 `pause`/`resume`、`discard`、`list`/`show`。
- **`src/record/record-network.ts` — 网络抓取（opt-in）**：host 侧独立 CDP 连接对活动 target `Network.enable`，与工具层瞬态连接互不干扰（域状态按连接独立，Phase 0 真机探针实证）。
- **`src/record/record-step.ts` / `action-tools.ts` / `record-replay.ts`**：步骤归一化、动作工具白名单（17 个会改变页面/浏览器状态的工具；只读、控制面、`bcdp_cdp` 与 `bcdp_record` 自身不录）与回放引擎。
- **中央钩子**：`defineEgoTool` 的 `execute` 在录制中为动作工具记录 begin/end，其余逻辑都在 `src/record/`，index 只增加薄接线。`bcdp_record` 在非 `cdpMode=local` 通道每个 op 返回结构化 `backend-unsupported`。
- **页内常驻浮层（`src/worker/overlay-ui.ts` / `overlay-channel.ts` + `src/client/overlay-control.ts`）**：可拖拽悬浮球（位置存页面 `localStorage`）+ 展开面板：状态行（空闲 / ● 录制中 · N 步）与三个动作——「引用」触发既有 pick-enable→M1.6 送达（`@"picks/…"` 引用片进草稿，不自动发送；点选期间浮层 suspend，退出后 resume）；「录制/停止录制」直接调 `bcdp_record` start/stop 并实时刷新状态；「送入对话」在停录后出现，把 trace 摘要/引用追加进草稿（不自动发送）。
- **浮层门控与清理**：仅 `cdpMode=local` 注入（host 代理 `/api/bcdp/overlay` 在到达 worker 前先按 `overlayEligibleMode` 拒绝其它模式）；worker 常活通道在活动 target 上注入并 arm `__dshOverlayAction` binding，动作以单调 `seq` 经 `/api/overlay` → `/api/bcdp/overlay` 轮询送达客户端且每个 seq 只投递一次；切 tab 重新注入、detach/停观察/禁用/关闭/断开/卸载时移除球、面板、样式与 page 侧控制器全部痕迹。payload 严格校验（单键 `action` ∈ quote|record|send），畸形输入丢弃。
- **gateway/host 接线**：新增 record-start/stop/status 与 overlay 代理端点；`src/index.ts` 注册 `bcdp_record` 并把 replay 接到工具层 `execute`。
- **本地化**：浮层文案抽到 `src/client/overlay-locale.ts`（en/zh），不新增硬编码 UI 文案。
- **BDD 影子镜像**：`gen-bdd-shadow --init` 重建 manifest，152 个镜像与源码 1:1（新增 overlay-ui / overlay-channel / overlay-control / overlay-locale 镜像）。

### 测试与验证

- 新增 12 个测试文件共 **139** 个用例：`record-trace` 14、`record-recorder` 13、`record-network` 11、`record-step` 6、`record-action-tools` 6、`record-replay` 7、`record-tool` 11；`overlay-ui` 26、`overlay-channel` 14、`overlay-control` 17、`overlay-integration` 4、`overlay-gate` 10（既有的 `record-normalize` 6 个用例继续通过）。覆盖注入幂等与 remove 清三 id、非法 payload 拒绝、attach 后浮层注入与动作到达 client 驱动真实 record 流程、stop 后摘要进草稿且无自动发送钩子、非 local 模式不注入、切 tab/detach 清理。
- 工具计数与 schema 预算测试更新：39 个工具同挂载序列化合计 **31,363 ≤ 31,700**；工具批次表、tier-mount、ego-surface、tool-gate-host 等期望值同步。
- 全闸（2026-12-30，分支 `feat/record-replay-cdp`）：`npm run typecheck` 通过；`npm run lint` 通过；`npx vitest run` **246 files passed / 7 skipped，2,907 tests passed / 15 skipped**；`npm run build` 通过且 `lib/`、`bin/` 与源一致；`bdd:check` 152 up to date。
- 真机探针（Phase 0，见计划 `probes/`）：host 独立连接 `Network.enable` 与工具层连接互不干扰；浮层与 `Overlay.setInspectMode` 点选模式互斥处理（点选时隐藏、退出恢复）。

## 1.37.9 (2026-12-26)

**修复：betterSidebar 服务替换后 watch 页签重绑，服务缺席时恢复右下角浮动气泡。**

- `src/client/index.ts`：betterSidebar 服务改经 `ctx.inject` 作用域订阅；有服务时注册 watch 页签，服务撤回或替换时释放旧注册、恢复浮动入口并绑到新服务；旧作用域清理带归属守卫。
- 测试：新增 `tests/sidebar-service-rebind.test.ts`，用 jsdom 覆盖「替换后重绑并在缺席期间恢复浮动」「首启无服务先浮动，服务到达后移除浮动并注册页签」与`registerTab` 拒绝边界。

## 1.37.8 (2026-12-25)

**cast worker 不再对每个页面常开 `Runtime.enable`，自动化指纹与真实平台对齐（issue #64，吸收 PR #65）。** 此前每个 attach 的页面都会启用 `Runtime` 域（京东 `pc-tk.js` 可据此判自动化），而 `--disable-blink-features=AutomationControlled` 只在无头路径、无头 UA 写死成 `X11; Linux … Chrome/152`。现在普通抓帧只 `Page.enable`，`Runtime.enable` 推迟到选择器真正绑定 `Runtime.addBinding` 时才开；自动化屏蔽参数在有头/无头窗口都生效；无头 UA 由实际平台与所启动 Chrome 的大版本生成（二进制旁没有版本目录时执行 `binary --version` 解析，macOS/Linux 不再退回原生 `HeadlessChrome/…` UA）。

### 修复
- `src/worker/capture-cdp.ts`：`TargetSessions.ensure()` 只调 `Page.enable`；`Runtime.evaluate` 无需该域常开，worker 内唯一的 Runtime 事件消费者是 picker 的 `Runtime.bindingCalled`。
- `src/worker/pick-ui.ts`：`armBinding()` 先 `Runtime.enable` 再 `Runtime.addBinding`；启用失败不再被吞掉，而是经既有错误路径返回（不会画出点不动的选择条）。
- `runtime/ego-linux/src/chrome.mjs`（+ `chrome.d.mts`、`runtime/PATCHES.md`）：`--disable-blink-features=AutomationControlled` 移到公共启动参数（本机实测有头 Chrome 159 默认 `navigator.webdriver === true`，带该 flag 后为 `false`）；新增 `headlessUserAgent()`：取二进制同级版本目录里的最大 Chrome 大版本，取不到时由 `probeBinaryMajor()` 执行 `binary --version` 解析（3s 超时，失败返回 null、不注入 `--user-agent`），按平台生成无头 UA；另导出 `chromeMajorFromVersionOutput()` 纯函数。
- 测试：新增 `tests/cast-runtime-enable.test.ts`（抓帧 attach 不启用 Runtime；picker 绑定按 `Runtime.enable` → `Runtime.addBinding` 顺序；`Runtime.enable` 失败上报且不再调用 `addBinding`）与 `tests/chrome-headless-ua.test.ts`（平台/大版本、版本目录优先不探测、无版本目录时探测回退、`--version` 输出解析、flag 落在公共参数且在 `--headless=new` 之前）。
- 验证：typecheck 通过；vitest 233 files passed / 7 skipped，2766 tests passed / 15 skipped；`bdd:gen` 更新 2 个镜像，`bdd:check` 142 up to date；eslint 改动文件 0 错；`npm run build` 重建 `bin/cdp-cast-worker.mjs`、`lib/`。

**English:** The cast worker no longer enables `Runtime` on every attached page, and the Chrome automation fingerprint now matches the real platform (issue #64, PR #65 absorbed). `TargetSessions.ensure()` only calls `Page.enable`; `Runtime.enable` is deferred to `armBinding()`, which the picker runs before `Runtime.addBinding` (and an enable failure now surfaces instead of being swallowed). `--disable-blink-features=AutomationControlled` moved to the common launch flags so headed windows also stop exposing `navigator.webdriver === true`, and the headless UA is built from the real platform plus the launched Chrome's major version — read from sibling version directories, with a `binary --version` fallback (3 s timeout) so macOS/Linux layouts no longer fall back to Chrome's native `HeadlessChrome/…` UA. Regression tests cover the attach path, the picker binding order and failure, UA derivation, the version-output parser and the flag placement.

## 1.37.7 (2026-12-25)

**修复原生 ego-cli 下 `bcdp_click` / `bcdp_key` 的 `dialog:"accept"` 仍按 dismiss 结算。** 原生 ego lite CLI 在嵌入式运行时执行 heredoc，不继承 CLI 子进程环境，`BCDP_DIALOG_POLICY` 到达 harness 时是 `undefined`，默认按 dismiss 处理。现在显式 accept 会在动作脚本内并发调用 `Page.handleJavaScriptDialog`（含可选的 `promptText`），与 harness 自身处理竞速，谁先到谁结算；默认 dismiss 路径保持不变，`page.lastDialog.accept=true` 与页面真实结果一致。

### 修复
- `src/index.ts`：`bcdp_click` 与 `bcdp_key`（按键、文本输入）在显式 `dialog:"accept"` 时注入并发 CDP 应答器；动作结束始终清理定时器并等待在飞应答，脚本先结算时补齐 `page.lastDialog`。
- 测试：`tests/dialog-contract.test.ts` 新增 click accept、按键 + `dialogText` 转 `promptText`、文本输入 accept，以及默认 dismiss 不注入应答器的契约断言。
- 验证：typecheck、全量 vitest、BDD 镜像与构建通过；真实 native ego-cli 回归 `dialog:"accept"` 返回页面结果 `accepted` 且 `page.lastDialog.accept=true`，全程无额外 Chrome。

**English:** Fix `dialog:"accept"` on `bcdp_click` / `bcdp_key` still settling as dismiss under native ego-cli. The native ego lite CLI runs the heredoc in its embedded runtime, which does not inherit the CLI child process environment, so `BCDP_DIALOG_POLICY` arrives undefined and the harness defaults to dismiss. An explicit accept now also answers `Page.handleJavaScriptDialog` concurrently from the action script (including optional `promptText`), racing the harness settlement; the default dismiss path is unchanged and `page.lastDialog.accept=true` matches the real page outcome.

## 1.37.6 (2026-12-25)

**修复已保存的 CLI 路径被忽略、回退到内置运行时并误启 Chromium。** `ego-cli` / `tabbit-cli` 行的 `cliPath` 为空但旧数据把绝对可执行路径存在 `label` 时，现在把它认作显式 CLI 路径；工具在异步探针完成前也直接使用该路径，并仅在探针路径相同时采用其 spawn 形态，不再回退到 `egoBin` 的内置运行时。普通显示名称不会被误当路径。

### 修复
- 新增 `storedCliPath()`（`src/cdp-targets.ts`）：显式 `cliPath` 优先；为空时接受 Windows 盘符、UNC 或 POSIX 绝对路径形式的已存 `label`，忽略普通显示标签。
- `coerceLink`、`src/runtime/ego-cli-runtime.ts` 的 CLI 探针与 doctor/liveness 的 CLI 解析统一改用该 helper；`src/index.ts` 新增 `selectEgoArgvPrefix()`，激活通道为 `ego-cli` 且有已存路径时，探针就绪前也直接生成该路径的 argv，不再走 `[node, egoBin]` 回退。
- 测试：`tests/config.test.ts`、`tests/cdp-targets.test.ts`、`tests/ego-tool-argv.test.ts` 补旧数据迁移、探针实际 spawn 路径、无缓存时 argv 与不回落断言。

**English:** Fix a stored CLI path being ignored and falling back to the bundled runtime, which could launch Chromium unexpectedly. When an `ego-cli` / `tabbit-cli` row has an empty `cliPath` but legacy data stored an absolute executable path in `label`, that path is now treated as the explicit CLI path. Tool argv uses the stored path immediately—before the async probe finishes—and only adopts the probed spawn shape when it belongs to the same path, so it never falls back to the bundled `egoBin` runtime. Ordinary display names are not mistaken for paths.

## 1.37.5 (2026-12-25)

**浏览器生命周期收口：默认优先 attach、真实页面调用才懒拉起；`prewarmFirst` 改为显式 opt-in，doctor 按活动通道报告 runtime identity。** 探针、轮询与观察窗不再触发任何启动；只有真正需要页面的 `bcdp_*` 调用才按需启动受管 LITE / quickSearch 独立 Chrome，且仅在没有可用 CDP 时补位。任务空间不自动清理：手动 `bcdp_space op=close`，或完整重启 ego 回收；默认空间按会话 uuid 派生。

### 变更
- `src/config.ts`：`prewarmFirst` 默认由 `true` 改为 `false`（显式 `true` / `'true'` 仍可开启）；说明文案同步。
- `src/local-launch.ts` 新增 `runtimeIdentityLine()`：活动通道拥有用户浏览器（如 `ego-cli`）时，`bcdp_doctor` 明确报告「active channel ... drives YOUR browser ... NOT the vendored ego-LITE runtime」；受管/CDP 通道保留原句与 `runtime identity:` 前缀。
- `src/index.ts`：doctor 接线按 `effectiveChannel(cfg).effective?.link` 的 `ownsUserBrowser` 选择分支。
- 测试：`tests/config.test.ts`、`tests/local-launch.test.ts`、`tests/prewarm.test.ts` 覆盖默认关、显式开启、两条 doctor 文案及 doctor/预热接线。
- 文档：README 增补生命周期约定；`CHANGELOG.md` 记录本版本。

**English:** Browser lifecycle cleanup: attach first and lazily launch only for real page calls; `prewarmFirst` is now an explicit opt-in (default off), and the doctor reports runtime identity by active channel. Probes, polling and the watch panel never start a browser; a real `bcdp_*` page call launches the managed LITE / quickSearch Chrome only when no CDP endpoint is available. Task spaces are never auto-completed: clean up manually with `bcdp_space op=close`, or let a full ego restart reclaim them; the default space is derived from the session uuid. `runtimeIdentityLine()` in `src/local-launch.ts` makes `bcdp_doctor` say an active user-owned channel (such as `ego-cli`) drives YOUR browser, not the vendored ego-LITE runtime, while CDP channels keep the legacy sentence and the `runtime identity:` prefix.

## 1.37.4 (2026-12-24)

**cast worker 不再累积：ensureWorker 单飞、替换前回收上一代、worker 空闲/父进程消失自退（issue #62）。** Windows 长跑宿主上旧的 `runner.js` + `cdp-cast-worker.mjs` 代际从不被回收（实测 124 个 worker 占用 ~7.7GB 工作集）；现在宿主侧只有一份 ensure 在飞、新代 spawn 前先终止失效的旧代，worker 侧无人观察且无 capture target 超过空闲预算自行退出，父进程消失后也会退出。

### 修复
- 新增 `src/cast/worker-supervisor.ts`：`createWorkerSupervisor(deps)` —— ① state 记录 pid 存活且 `/api/health` 应答则复用；② 两次 spawn 尝试间隔 ≥ `rateLimitMs`（8000ms）；③ spawn 前回收「记录中存活但健康失败」的 pid 以及本 supervisor 曾 spawn 但已不是当前记录的 owned pid；④ 并发 `ensureWorker()` 共享同一个 in-flight Promise，结束后清空（不缓存失败）。全部副作用可注入。
- `src/cast-server.ts`：`makeEnsureWorker` 改为委托 supervisor；新增 `terminateWorkerPid`（SIGTERM → 每 50ms 轮询 ≤1.5s → SIGKILL）。`#108` 的早退轮询循环保持不变。
- 新增 `src/worker/worker-lifecycle.ts`：纯函数 `shouldIdleExit`（无 watcher、无 capture target、空闲 ≥ `idleMs`、`idleMs>0`）与 `parentGone`（POSIX ppid===1 或探活失败；Windows 仅按探活失败；无效 ppid 一律 false）。
- `src/worker/cdp-cast-worker.ts`：state 文件改临时文件 + `renameSync` 原子替换；每个 HTTP 请求更新 `lastActivityAt`；每 5s 检查空闲（默认 120000ms，`DSH_BCDP_WORKER_IDLE_EXIT_MS` 覆盖，0 关闭）→ `shutdown()`；每 5s 父进程看门狗（`DSH_BCDP_WORKER_PARENT_WATCH=0` 关闭）。`stopSiblingWorkers` 的 Windows PowerShell 匹配放宽：任何命令行里 `cdp-cast-worker.mjs` 作为直接脚本参数（含 Electron 宿主二进制），排除 `runner.js` 与自身/祖先。
- 测试：新增 `tests/worker-supervisor.test.ts`（并发单飞、健康复用、失效先回收再 spawn、owned 旧代回收、8s 限流、失败后重试、损坏 state）与 `tests/worker-lifecycle.test.ts`（真值表、Windows 正则命中/不命中、worker/host 接线断言）。
- 验证：typecheck 通过；2731 tests pass / 15 existing skipped（231 files passed / 7 skipped）；真实进程冒烟：空闲预算 1500ms 的 worker ~6.0s 后以 code 0 退出并删除 state；runner 正常退出后孤儿 worker ~4–5s 内自退并删除 state。

**English:** Cast workers no longer accumulate (issue #62). `createWorkerSupervisor` makes `ensureWorker` single-flight (concurrent callers share one in-flight spawn), reaps the previous runner+worker generation — a recorded pid that is alive but fails its health probe, plus owned pids no longer recorded — before spawning a replacement, and keeps the 8s spawn rate limit. The worker writes its state file atomically (temp + `renameSync`), tracks `lastActivityAt` on every HTTP request, and runs two 5s watchdogs: idle exit when nobody watches and no capture target exists (default 120s, `DSH_BCDP_WORKER_IDLE_EXIT_MS` overrides, 0 disables) and parent-death exit (`parentGone(process.ppid)`, `DSH_BCDP_WORKER_PARENT_WATCH=0` disables). The Windows sibling sweep now matches any process whose command line has `cdp-cast-worker.mjs` as a direct script argument (including the Electron host binary) while excluding `runner.js` and ancestors.

## 1.37.3 (2026-12-24)

**CDP 推流停更时默认重启 screencast，不再周期性截图（issue #59）。** 此前每 `cdpBackstopIntervalMs`（默认 3s）对停更 target 调一次 `Page.captureScreenshot` 兜底，在部分 Chromium/GPU 下会让被观察页面整页闪烁；现在默认改为原地重启 screencast（`Page.stopScreencast` + 同参数 `Page.startScreencast`），不产生截图。旧截图兜底降级为显式 opt-in `cdpBackstopScreenshot`（默认 false）。

### 修复
- `src/worker/capture-cdp.ts`：`#scheduleBackstop` 对每个停滞 target 默认走 `#restartScreencast`（同 session、同 format / quality（仅 jpeg）/ maxWidth / everyNthFrame:1；不调用 `Page.captureScreenshot`、不产生 `backstop:true` 帧）；`cdpBackstopScreenshot: true` 才走旧 `#backstopScreenshot` 路径。`metrics` 新增 `screencastRestarts` / `restartErrors` / `backstopScreenshots`。
- 配置链：`src/config.ts` 新增 `cdpBackstopScreenshot`（`z.boolean().default(false).volatile()`）；`ResolvedConfig`（`src/types.ts`）、`EgoRuntimeConfig`（`src/index.ts`）、`src/gateway.ts` 的 `set` 白名单、`CaptureConfigPayload` / `captureConfig()`（`src/cast-server.ts`）、worker `CastConfig` / `DEFAULT_CONFIG` / `normalizeConfig` 全链透传；`cdpBackstopIntervalMs` 描述改为停流恢复间隔。
- 设置卡：新增 `src/client/capture-locale.ts`（`CAPTURE_COPY`）承载 en/zh 文案，`src/client/index.ts` 新增 `cdpBackstopScreenshot` 开关并更新间隔文案；README 补默认行为与 opt-in 说明。
- 测试：`tests/capture-cdp.test.ts` 新增确定性定时器用例（默认路径零截图、重启参数、fresh target 不受扰、多 target 只重启停滞者、重启失败计数、opt-in 截图与无数据）；`tests/config.test.ts` 新增默认 false / 显式 true / 非布尔值不透传 / 全链透传断言。
- 验证：typecheck 通过；2713 tests pass / 15 existing skipped（229 files passed / 7 skipped）。

**English:** Restart the stalled screencast by default instead of taking periodic screenshots (issue #59). Every `cdpBackstopIntervalMs` (default 3s) the worker used to call `Page.captureScreenshot` for each stalled target, which made the observed page flash on some Chromium/GPU builds. The default recovery now stops and restarts the target's screencast in place with the original parameters (`Page.stopScreencast` + `Page.startScreencast`), producing no screenshot; `metrics.screencastRestarts` / `restartErrors` count restarts. The old screenshot backstop is opt-in via `cdpBackstopScreenshot` (default false, `metrics.backstopScreenshots`), wired through config, ResolvedConfig, the gateway allow-list, the host capture payload, the worker CastConfig and the settings card (copy in `src/client/capture-locale.ts`).

## 1.37.2 (2026-12-24)

> 重发说明：`v1.37.1` 的 CI 门禁在 `tests/bdd-anchors.test.ts` 失败（bump 后未重生成 `bdd/src/client/build.feature` 的哈希，发布前即中止，npm 未发布 1.37.1）。按发布纪律不重推 tag，改为 1.37.2 重发；内容与 1.37.1 相同。

**ego-cli 降级帧只在观察窗连接时轮询；浏览器退出即停，不再被轮询冷启动（issue #60）。** 此前 `cliFrameActive` 只看通道 / attach / 开关，任务结束后仍每 3s 跑一次 heredoc；完全退出 ego lite 后几秒内又被拉起来。同时把 1.37.1-rc.1 已进 rc 通道的 DSH 0.4 v3 workspace 兼容带入 `next`。

### 修复
- `src/cast/cli-frame-poller.ts`：新增纯谓词 `cliFramePollActive`（无 CDP ws、`ego-cli-poll` 通道、attach ready、开关开，且 `watchers > 0` 或测试钩子 `DSH_BCDP_FAKE_WATCHER=1`）；`CliFramePoller` 新增只读存活探测 `isSourceAlive`（明确 `false` 即停轮询且不抓帧，`undefined` 放行）与 `maxConsecutiveFailures`（默认 3：超时 / 空输出 / 无 sentinel 连续 3 次自停并保留最后一帧，成功归零）。
- `src/cast-server.ts`：新增 `onPanelWatcherChange` 订阅；`addSseClient` / `removeSseClient` 仅在 SSE 客户端集合大小变化时通知。
- `src/index.ts`：refresh pass 记录 `cliPollGate`，由 `syncCliPoller()` 按 `cliFramePollActive` 统一启停；订阅观察者变化即时启停；`cliPoller` 接 `probeCliSourceAlive`。
- 新增 `src/cdp/cli-browser-liveness.ts`：先跑只读 `--status`（解析 `{running}`）；原生 ego lite 不支持时退回进程表（win32 `tasklist /FO CSV /NH`，posix `ps -A -o comm=`，镜像名等于 CLI basename 或 `ego(.exe)?`）；都无法判定返回 `undefined`，只明确 `false` 才停。
- 文案：`cliFramePollEnabled` 配置描述、设置卡 en/zh、README 写明「仅观察窗连接时轮询、浏览器退出即停」。
- 测试：`tests/cli-frame-poller.test.ts` 增谓词真值表、存活探测、失败自停与计数归零；`tests/cast-server-cli-frame.test.ts` 增 watcher 通知与 index 接线断言；新增 `tests/cli-browser-liveness.test.ts`。
- 验证：typecheck 通过；2705 tests pass / 15 existing skipped（229 files passed / 7 skipped）。

**English:** Poll the ego-cli degraded frame source only while a watch panel is connected; stop when the browser exits and never cold-start it from the poll (issue #60). A new pure predicate `cliFramePollActive` requires no CDP websocket, the `ego-cli-poll` channel, a ready attach, the operator switch on, and at least one watcher (or the `DSH_BCDP_FAKE_WATCHER=1` test hook). `onPanelWatcherChange` starts/stops the poller the moment the watcher set changes; `probeCliBrowserRunning` runs a read-only `--status` probe (falling back to the process table for native ego lite, `undefined` when unknown) before each capture so an exited browser is never relaunched; three consecutive capture failures stop the poller while keeping the last good frame. This release also promotes the DSH 0.4 v3 workspace compatibility from 1.37.1-rc.1 to `next`.

## 1.37.1-rc.1 (2026-12-24)

**适配 DSH 0.4.0-alpha.1 的 v3 workspace 路径解析；宿主声明上界 `<0.5.0-0`。**

- 新增 `src/workspace-picks.ts` 的 `workspaceMainDirectory`：legacy `workspace.path` 仍优先，v3 通过 registry `environments.mainDirectory(defaultEnvironmentId)` 解析（异常降级 undefined），`resolveDir` 不再拼接 `undefined/picks`。
- `engines.dsh`、内嵌 `dsh.engines.dsh` 与 `@deepseek-ai/dsh-*` peers 同步 `<0.5.0-0`；新增 workspace-picks 测试与 BDD 镜像。
- 验证：typecheck，2687 tests pass / 15 existing skipped（228 files passed / 7 skipped）；rc 通道发布，`next`/`latest` 不在本步变更。

## 1.37.0 (2026-12-23)

**截图全屏预览（吸收 PR #57，感谢 @anhaoyang）。** 浮窗 badge 与侧栏工具栏新增截图按钮：优先请求 `POST /api/bcdp/screenshot` 获取当前标签页的高清 PNG（host 代理至 worker 的 `Page.captureScreenshot`，`fromSurface: true`），失败或 CLI 通道回退到缓存的实时帧；全屏层由打开时注入的 `#dsh-ego-fs-styles` 独立承载样式，支持适应窗口、以光标为中心滚轮缩放（0.05–40×）、拖动平移、双击或复位按钮回中、Esc/× 关闭与图片错误自动关闭。审阅适配：合并时保留 main 新增的 fit 按钮并重建 `lib/`/`bin/`，还原无关的 `package-lock.json`；全屏逻辑抽到 `src/client/screenshot-preview.ts`，按钮样式改用随层注入的 `.dsh-ego-fs-btn`，复位文案改为复位/Reset、关闭提示改为关闭预览/Close preview，侧栏状态圆点与文字恢复同一 badge；截图词条放入 `src/client/screenshot-locale.ts` 以保持 locale 棘轮。新增 `tests/screenshot-preview.test.ts` 与 `tests/screenshot-route.test.ts` 覆盖几何、缩放/复位/Esc/重开/错误关闭、接线、host 400/501/200/502 与 worker PNG 契约。以 `next` 通道发布，`latest` 不变。

**English:** Fullscreen screenshot preview (absorbs PR #57; thanks @anhaoyang). The floating badge and sidebar toolbar gain a Screenshot button that requests a fresh high-resolution PNG of the current tab through `POST /api/bcdp/screenshot` (host proxy to the worker's `Page.captureScreenshot`, `fromSurface: true`), falling back to the cached live frame on CLI channels or failure. The overlay owns its open-time-injected `#dsh-ego-fs-styles` and supports fit-to-window, cursor-anchored wheel zoom (0.05–40×), drag pan, double-click or Reset to refit, Esc/× close, and auto-close on image error. Review adaptations: kept main's fit button during conflict resolution and rebuilt `lib/`/`bin/`, dropped the unrelated `package-lock.json` change, extracted the overlay to `src/client/screenshot-preview.ts` with open-time `.dsh-ego-fs-btn` styles, relabeled Reset and Close preview, restored the sidebar dot and status text to one badge, and moved screenshot copy into `src/client/screenshot-locale.ts` to keep the locale ratchet green. Added `tests/screenshot-preview.test.ts` and `tests/screenshot-route.test.ts` covering geometry, zoom/reset/Esc/reopen/error close, wiring, host 400/501/200/502, and the worker PNG contract. Published on the `next` dist-tag; `latest` is unchanged.

## 1.36.1 (2026-12-22)

**修复 quick-search 槽冷启动并发重复 spawn（issue #58）。** 同一 `(stateDir, slotKey)` 的 `ensureQuickSearchChrome` 现在按状态文件路径串行，后到调用等待前一个完成后重新走复用与窗口模式判据，不会共享进行中的结果；`respawnSlot`、`shutdownSlot`、升级/回落、成功计数、空闲自毁与全量关闭均与 ensure 共用同一把槽锁，内部路径改走 `…Locked` 版本避免重入死锁。新增 `src/slot-lock.ts`（按 key 的 FIFO 异步互斥，异常不毒化队列）、`tests/search-chrome-concurrency.test.ts` 与 `tests/slot-lock.test.ts`。

**English:** Fix concurrent cold-start quick-search Chrome spawns (issue #58). `ensureQuickSearchChrome` now serializes by state-file path for the same `(stateDir, slotKey)`; waiters re-run the reuse and window-mode checks after the holder finishes instead of sharing its in-flight result. Respawn/shutdown, headed escalation/revert, success counting, idle shutdown and shutdown-all share the same per-slot lock, while internal paths call the `…Locked` variants to avoid re-entry. Added `src/slot-lock.ts` (FIFO per-key async mutex; a rejected task does not poison its queue), `tests/search-chrome-concurrency.test.ts` and `tests/slot-lock.test.ts`.

## 1.36.0 (2026-12-22)

**浮窗观察三项缺陷修复（issue #55）：watch 租约不再丢失或永久锁死，停更黄条不再每秒闪烁，空闲条不再误报「agent 正在操作」。**

### 修复
- 新增 `src/client/watch-lease.ts`：统一首获/续约/切换/重连/停止状态机，请求带超时与 AbortSignal，重试有上限且退避，显式重连重置阶梯；首次失败不再永久 latch，关闭后 1.5 秒内重开也会重新取得租约。
- 新增 `src/client/live-view.ts`：停更黄条节点终身复用，`createStalePill` 未挂载即可先更新状态；`renderLiveMain` 按依赖 key 复用 DOM，1 Hz `spaces` 心跳只更新数值字段，不再整块重建导致黄条闪隐与图片闪动。
- `src/client/handoff-bar.ts` / `locales.ts`：区分 `owner=none`（`handoffWaiting`）与 `owner=agent`（`handoffAgentControl`）文案，移除误导性的 `handoffIdle`；空闲时仍保留「我接手」入口。
- 新增回归测试 `tests/watch-lease.test.ts`、`tests/live-view.test.ts` 并扩充 `tests/handoff-bar.test.ts`，覆盖超时/写失败/重试上限/重连/目标切换、黄条稳定节点与 handoff 文案。

**English:** Fixes all three floating-watch defects (issue #55). A new `src/client/watch-lease.ts` owns start/renew/switch/reconnect/stop with timeouts, AbortSignal, bounded backoff and a retry ladder reset on explicit reconnect or target change; failed starts are no longer latched and a stop/reopen within 1.5s re-acquires the lease. `src/client/live-view.ts` keeps the stale pill node stable and keys `renderLiveMain` DOM reuse so the 1 Hz `spaces` heartbeat no longer rebuilds the panel (which made the yellow pill and images flicker). The handoff bar distinguishes `owner=none` (`handoffWaiting`) from `owner=agent` (`handoffAgentControl`) and drops `handoffIdle`, while keeping the take-over entry available. New regression suites cover watch-lease timeouts/write failures/retry cap/reconnect/target change, stale-pill stability and handoff copy.

**本地受管浏览器的存活判据改为「端口 + 实例身份」：pid 不再是复用/停止/探活的否决条件（issue #56）。** Windows 上 detached 启动记录的 pid 可能是随即退出的 wrapper，真实浏览器仍占着调试端口与 profile；旧判据据此误判「浏览器已死」，导致每次 `bcdp_*` 都冷启动并撞 profile 锁。

### 修复
- `src/cdp/launcher.ts`：复用判据改为「记录的 endpoint 应答 `/json/version` 且实例身份匹配」，删去 `isAlive(pid)` 前置；旧记录（无 `instanceId`）命中后回填探到的身份；冷启动写记录带上 `instanceId`（`webSocketDebuggerUrl` 尾段 uuid）。
- 停止（`stopLocalBrowser`）：记录 pid 已死但真实浏览器仍占端口时，按端口反查监听进程（win32 `netstat -ano -p tcp`，新文件 `src/cdp/port-owner.ts`）并 kill-tree；等待条件改为「端点静默且候选 pid 均不存活」；端口应答身份不符时不杀任何监听者、只丢记录。引擎切换统一走该停止路径。
- `localBrowserInfo()` 改为异步、按端口判活；7 处调用方（卸载 / `managedBrowserIsUp` / `ensureManagedBrowser` / 面板停止 / 空闲 reaper / `readLocalAttachState` / doctor）逐一 `await`，`ensureManagedBrowser` 删除重复的二次探测。

**English:** The liveness contract for the locally managed browser is now "port + instance identity": the recorded pid is never a veto for reuse, stop or liveness probes (issue #56). On Windows the detached spawn pid may be a wrapper that exits immediately while the real browser keeps the debugging port and profile lock; the old pid-based check misjudged it as dead and cold-started on every `bcdp_*` call. Reuse now requires the recorded endpoint to answer `/json/version` with a matching instance identity (legacy records are backfilled); stop finds the real listener by port (`netstat -ano -p tcp` on win32, new `src/cdp/port-owner.ts`) and kills its tree, waiting for endpoint silence plus candidate-pid death; a port answering as a different instance is never killed. Engine switches go through the same stop path. `localBrowserInfo()` is now async and port-based; all 7 call sites await it and `ensureManagedBrowser` drops its duplicate second probe.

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
