## 1.22.9-rc.1 (2026-12-03)

**entryGate 逃生阀覆盖子代理 deny 路径 + volatile 必填缺省对齐**

两条修复，都是最小面：

- **`entryGateOff: true` 现在真正做到 no per-subagent filtering。** 之前这个逃生阀只关掉 `staticGate`（即 `when` 谓词那条路），而 `installSubagentGuard`（`agent/created` 钩子）仍然无条件对每个子代理 deny 全部 `bcdp_*`——翻了开关毫无可观测变化，且与 `config.ts` 对 `entryGateOff` 的字段描述「no per-session or per-subagent filtering」直接矛盾。现在该 guard 开头读同一个活开关，`entryGateOff: true` 时直接跳过，不再对子代理下 deny。默认极性不变（仍默认开闸、子代理零工具），−91% schema 常驻收益保留。仅老宿主（无 `when`）上该 guard 是子代理隔离的唯一实现，因此只跟随 `entryGateOff`、**不**跟随 `staticGate`。
- **`localUserDataDir` 补 `.default('')`。** 它是 1.22.x 区间唯一「新变 `.volatile()` 却无 `.default()`」的字段，而 `resolveConfig` 早已回退为 `''`。补默认值让 schema 缺省与运行时回退同串，兑现 `config.ts` 自己写下的不变式（面板与启动器不得各显示一个值）。**运行时行为零变化**。定性探针（用户真实 profile 段喂宿主 `volatileForm`/`projectForm` 回喂解码）结果为 `DECODE: OK`，即「volatile+必填+存储缺席」并不会让整张设置卡读失败——故本项为卫生修复，不是「配置读不了」的主因。

新增两道回归守卫钉住这次改动：`tests/volatile-default-invariant.test.ts`（新的 volatile 字段必须带 default/optional，46 个存量字段登记为不增长的豁免基线，`localUserDataDir` 不在其中）、`tests/config-legacy-compat.test.ts`（≤1.21.6 时代写的配置在 1.22.9 上读得懂、不抛、值正确）。`entry-gate-host.test.ts` 追加一条锁死逃生阀覆盖子代理路径。

## 1.22.8 (2026-12-03)

**版本号三处对齐（面板不再显示 v1.21.5）+ 版本漂移守卫**

面板一直显示 `v1.21.5`，两个客户端版本常量停在 1.21.5 七个版本没动过。

**漏的不是某次编辑，是那个工具。** `scripts/bump.mjs` 本来就是把三个字面量一起推进的脚本（它自己的文件头就写着上次栽在这上面），而 1.22.x 这七次发版用了一个只改 `package.json` 的临时脚本，绕过了它。后果：

- `CLIENT_BUILD` 停在 1.21.5 —— 宿主服务的 build id 与面板对比的那个值不一致，"我的修复到底加载了没有"变得无法回答；
- `STAR_VERSION` 停在 1.21.5 —— 这就是用户看到的 `v1.21.5`。

`_tools/star-row/sync.mjs --check` **一直在报 `DRIFT dsh-browser-cdp`**，只是没人跑它。没人跑的守卫不算守卫，所以这条不变量现在钉进测试套件：
`tests/version-sync-drift.test.ts` 断言三处字面量与 `package.json` 一致，并粗筛任何 `const *VERSION/BUILD*` 里的旧版本串。发版走的每一道门都会跑它。

同时确认 1.22.7 的 volatile 解引用修复已进产物（`derefConfigRecord` 在 `lib/client.js` 里）。

## 1.22.7 (2026-12-03)

**解引用 volatile ref：修复面板空列表与写入被拒**

`cordis.patch.yml` 里明明存着 `proxyGroup: [http://127.0.0.1:30987]` 和四条连接目标，设置卡却全是空的，点「添加」还报「写入失败，宿主拒绝了这次修改」。

**根因不是白名单，是 volatile ref 没解引用。**

0.1.7+ 为了「volatile-only 改动不重挂插件」，把 `.volatile()` 字段以**活引用** `{ get() }` 送到客户端。而本卡走原生轨（`configForms.get(ns)`）时直接拿 `snapshot.value` 渲染，于是：

- `Array.isArray(ref)` 是 **false** → 代理组列表渲染成空（配置明明在盘上）；
- 对象恒为真值 → 布尔开关一律显示「开」；
- 点「添加」时拿读失败的 `[]` 去覆盖真值 → 宿主判定为无意义写入并拒绝。

这解释了为什么 1.22.6 把三个键加进桥轨白名单**一点用都没有**：报障机器走的是原生轨，根本不经过那个白名单。

修法：在 `FamilySettingsCard` 入口统一解引用整份快照（`derefConfigRecord`），一处覆盖所有字段。桥轨本来就有 `bridgeDescriptorPlainValue` 做等价的事，现在两条轨对齐了。

`proxyRowsOf` 也先解引用再判数组——它是列表直接读到 ref 的地方。

测试：`tests/volatile-ref-deref.test.ts`（10 例），钉住活引用形状、布尔 false 不被真值吞掉、读失败的 ref 降级为空而不是炸掉整张卡。

## 1.22.6 (2026-12-02)

**修复：设置面板的代理组一行都存不进去（`宿主拒绝了这次修改`）。**

根因：`gateway.ts` 的 `set` 端点有一份配置键白名单 `ALLOWED_KEYS`，未知键被**静默丢弃**。
`proxyGroup` / `proxyMode` / `proxyProbeTimeoutMs` 三个键从来没加进去 —— 代理组编辑器
自带的这个洞比 SOCKS 支持更早，1.22.4 让用户真正开始配代理后才暴露出来。
走桥轨的设置卡（宿主无 `configForms` 服务时）因此每次写入都落空，`commitField`
如实返回 false，面板就显示「宿主拒绝了这次修改」。原生轨不受影响，所以这个问题
只在部分宿主上出现。

- `gateway.ts`：三个代理键加入白名单（数组字段本来就已由 `sanitizeJsonArray` 正确处理，
  不是第二层原因——我一开始以为是，查证后否掉了）。
- 新增 `tests/gateway-allowlist.test.ts`（11 例），钉住两个方向：
  - 面板能写的**每个**字段都在白名单里（不是只测 `proxyGroup`——这个 bug 类的成因是
    「面板写了网关会丢的键」，每加一行设置就复现一次）；
  - 字段真能穿过 `extractPatch`（只验证键不验证值，会让只收字符串的处理器蒙混过关），
    且多行顺序原样保留（顺序即优先级）。
- `extractPatch` 导出以便测试直接验证值通路。

---
## 1.22.5 (2026-12-02)

**代理组排序 + 跨包对账（稳定版）**

## 1.22.5-rc.1 (2026-12-02)

**代理组排序 + 跨包对账（版本拆分第 6/6 块）**

## 1.22.4 (2026-12-02)

**SOCKS5 代理支持（稳定版）**

## 1.22.4-rc.1 (2026-12-02)

**SOCKS5 代理支持（版本拆分第 5/6 块）**

## 1.22.3 (2026-12-02)

**快查窗口三态（稳定版）**

## 1.22.3-rc.1 (2026-12-02)

**快查窗口三态（版本拆分第 4/6 块）**

## 1.22.2 (2026-12-02)

**auto 人工介入自动升级（稳定版）**

## 1.22.2-rc.1 (2026-12-02)

**auto 人工介入自动升级可见窗口（版本拆分第 3/6 块）**

## 1.22.1 (2026-12-02)

**运行期切换无头形态（稳定版）**

## 1.22.1-rc.1 (2026-12-02)

**运行期切换无头形态（版本拆分第 2/6 块）**

**版本拆分第 2/6 块。** 无头三态现在能**运行期切换**：不用重启插件，不用改配置再等着冷启动。

- 新增 `switchBrowserMode(ctx, cfg, { headed, space })`：关掉当前托管实例 → 按目标形态重新拉起 →
  把之前那个 space 的 URL 重新打开。返回里有 `changed`（本来就是这个形态就不动手）、
  `previousHeadless`、`reopenedUrl`、`affectsOtherSessions`、`framesMayLag`。
- 新增 `bcdp_space op='window'` + `headed` 参数，让 agent 能直接把浏览器切成可见/无头。
  `headed` **必须是布尔**——字符串 `'false'` 会被明确拒绝，而不是被 JS 真值规则当成「开」。
- `local-launch.ts`：`op='window'` 加进 `NON_PAGE_OPS`，因为它不产出页面帧。
- `readSpaceUrl` / `reopenSpaceUrl` / `stopManagedBrowser` 三个辅助：
  - `space` 参数是 `string | number`——`cfg.activeSpace` 两种都可能，写死 `string` 会 TS2345。
  - 关实例走 launcher 的 pid 与 ego `--stop` 两条路，只认自己拉起来的那个。
- 面板文案（`headless-locale.ts`）带三态说明；文案放在文件名含 `locale` 的模块里，
  这样 locale-guard 的 AST 扫描会跳过它，A-pair 基线不会被抬高。

**本版不含** auto 模式在人工介入时自动升级到可见窗口（那是 1.22.2），也不含 socks 与排序。

测试：`tests/switch-browser-mode.test.ts`（9 例，含「本来就是这个形态则 changed=false」与
「关实例 + 重开 + URL 恢复」两条主路径）。

## 1.22.0 (2026-12-02)

**正式版 = 1.22.0-rc.2 同一构建**（版本拆分第 1/6 块的稳定版；后续 1.22.1-1.22.5 分别叠加运行期切换、auto 升级、快查形态、SOCKS、排序对账）。

## 1.22.0-rc.2 (2026-12-02)

**无头三态解析（版本拆分第 1/6 块）**

`localHeadless` 从一个布尔值变成三态：`auto` / `headless` / `headed`。这是 1.22.0 线拆成六个可独立发布版本的第一块。

- `config.ts`：schema 改成 `z.union([z.const('auto'), z.const('headless'), z.const('headed'), z.boolean()])`，
  默认 `'auto'`。加的是 `z.union` 而不是 `.or()` —— schemastery 没有 `.or`。旧的布尔值仍然读得懂
  （`true` → headless，`false` → headed），所以老 profile 不需要迁移。
- 新增 `normalizeHeadlessMode(value)` 与 `headlessModeToBoolean(mode, platform, env)` 两个导出：
  前者把「脏值/旧布尔/字符串」归一到三态，后者把三态按平台折回布尔。分成两个函数是因为
  「用户选了什么」和「这台机器上应该开不开窗口」是两件事——linux 无 display 时 `auto` 必须是 headless，
  而用户选的还是 `auto`。
- `types.ts`：新增 `HeadlessMode`；`ResolvedConfig` 增加 `headlessMode` 与 `autoHeadedOnHuman`；
  `RawConfig` 用 `extends Omit<Partial<ResolvedConfig>, 'localHeadless'>` 重声明 `localHeadless`
  （直接覆盖会撞 TS2430）。
- `gateway.ts`：`ALLOWED_KEYS` 放行 `autoHeadedOnHuman`。
- `EgoRuntimeConfig` 补上两个镜像 getter。它是 `ResolvedConfig` 的手写副本，不补则
  `initCastServer(cfg)` 一类的调用点直接编译失败——这是既有重复定义的成本，写在注释里。

测试：`tests/config.test.ts` 的 `resolveConfig` 期望值跟上新增的两个字段。

## 1.22.0-rc.1 (2026-12-02)

**工具入口门控：37 个 `bcdp_*` 的可见性改为按 session / 子代理逐 step 判定（宿主 `when`），子代理默认零 `bcdp_*`（含 `bcdp_help`），同实例多会话不再串味。**

- 新模块 `src/entryGate.ts`：纯判定、零宿主依赖（不 import cordis，可脱离 peer typecheck）。唯一规则表（`GATE_RULES_VERSION = 2`）——
  无 agent → `true`（fail-open）；`delegationDepth > 0` → 白名单命中才 `true`；`depth = 0` → `core` 恒可见，
  否则 `eager` 或**本会话** grant；任何异常 → `true`。`GATE_RULES_VERSION = 1`，漂移由
  `tests/fixtures/gate-rules.ts` 与单测双向钉住。
- 注册面静态化（R4）：37 个工具挂载即全部注册一次，可见性交给 `ToolRegistrationOptions.when`（false 时从
  **声明与派发两者**移除，schema 成本为零）。名字常驻后 `ctx.tools.restrict({deny})` / preset `toolFilter`
  的静态名单才可用——反注册模式下这些名字会因「未知名」抛错。`reapply()` 只服务配置级封印（四个面板开关），
  不再有「活动驱动反注册」这条第二真相路径；`tryRestrictSession` 删除。
- 活动状态按会话（R3）：`browserActive` 布尔 → `activeSessions: Set<sessionId>`，解锁记忆
  `entryState.grants: Map<sessionId, Set<surface>>`，删除跨会话 `max()` 聚合。会话 A 调 `bcdp_help` 只影响 A；
  `agent/disposed` 与空闲回收只收回对应会话。
- 子代理兜底（R2）：`agent/created` 时 `depth > 0` 用子代理自己的 `agent.ctx.tools.restrict({ deny })`，
  `deny = 已注册名 ∩ 当前可见名 ∩ 非白名单`（规避未知名抛错）；失败只 warn，绝不阻塞 agent 创建。
- 引导段收敛：`systemPrompt.section` 只在根会话与存在封印时注入 ≤3 行（`guideSection`，默认开）；子代理恒不注入。
- doctor（R5）：新增 `entry gate:` 行——`mode`（`when (per step)` / `off (escape valve)` /
  `legacy re-register (host has no when)`）、`subagentAllow`，以及逐会话
  `session <id> depth=<n> unlocked=<yes|no> live=<n> sealed=<n>`；冷启动给一行 `(cold: ...)`。与 `when` 谓词同源。
- 新配置（全部 `volatile()` + schema `.default()`）：`entryGateOff`（默认 `false`，逃生阀 = 纯直通，
  与 1.21.x 逐字一致）、`subagentAllow`（默认 `[]`，面名/全名/裸名）、`guideSection`（默认 `true`）。
  `sessionScopedPulse` 降级为 deprecated 兼容字段：入口层 `policy.shared()` 与分级层读同一开关，`false` 退化为进程级共享（**退化而非失效**，`rule5e`/`rule5f` + host 跨会话用例钉住）。
- 能力探测 fail-open：宿主没有 `when`（0.1.x / 0.2.0 / 0.2.1 线）或 `entryGateOff: true` 时走 1.21.x 的
  反注册封印路径，行为与改造前一致。
- PTC / `run_code`：0.2.2+ 的派发链把 step 的 `toolSet` 带到 `executable(name, scope, toolSet)`，带 `when`
  的注册在 `toolSet` 在场时正常解析；**没有 `toolSet` 的调用（模型 step 之外）得到 `UNKNOWN_TOOL`**，
  这是宿主对 `when` 的既有语义，不是本插件的额外限制，已在 README「入口门控」节写明。
- 实测 token 账（`.agents/plans/tool-entry-gate/baseline.json`，同一脚本可重跑）：全量 37 个 / 27,250 字符
  ≈7,831 tok；根会话冷面 **1 个 / 504 字符 ≈145 tok（−98.2%）**；子代理面 **0 个 / 0 字符（−100%）**；
  引导段 293 字符（小于它省下 schema 的一个零头）。
- **真实宿主实测**（不是只靠假宿主）：在装着 `@deepseek-ai/dsh 0.2.2-rc.5` 的独立环境里挂真 `ToolsService`
  跑探针（`.agents/plans/tool-entry-gate/probe-dsh-tools-when.mjs`）——`when:false` 的工具不进 `resolve()` 的
  admitted 集合（零 schema 成本）；`executable(name, agent, toolSet)` 能派发带 `when` 的注册，
  而不带 `toolSet` 时返回 undefined（→ `UNKNOWN_TOOL`）。附带查出两条必须写进文档的边界：
  ① `schemas(agent)` 不传 `toolSet` 时列的是「已注册定义」而非解析结果（诊断代码照它数会多报封印工具）；
  ② `when` 抛错会让**整个 step 准备失败**（`ToolActivationError`），这正是判定层必须 fail-open 的实证。
  宿主线能力矩阵也实测了四条（`.agents/plans/tool-entry-gate/probe-host-lines.mjs`）：0.2.2 有 `definitions`/`resolve`，
  0.2.1 / 0.2.0 / 0.1.7 全无 —— 能力探测在真实包上二分干净。
- 门禁：`tsc` 干净、`npm run build` 通过、`npx vitest run` **1808 passed / 15 skipped**（含新增
  `tests/entry-gate.test.ts`、`tests/entry-gate-host.test.ts`、`tests/tier-static-gate.test.ts`）。

> 上一个 tag 是 `1.21.6-rc.1`（`localHeadless` 接到 ego runtime，issue #23）；本版在其上只做入口门控。

## 1.21.5 (2026-12-02)

**纯加法：两段 `provide` 的结局落盘成 `<egoStateDir>/activation.json`，让「服务有没有 provide 出去」可离线核对。**
（来源：`dsh-union-search` 计划 `.agents/plans/union-search-browser-free-tags` Phase 4d；不发布 npm，仅本地部署验活。）

- 为什么：消费方（`dsh-union-search` 0.24.0-rc.4 的 browser-free 门控）只能观察「`browser-fetch` 在不在」，
  看不到「为什么不在」。原实现里 `ctx.provide` 不是函数时**连 warn 都没有**、`provide` 抛错时只有一条 warn，
  而打包宿主的 `~/.dsh/logs` 是空的——失败理由无处可看。
- 改动：`browser-fetch` / `browser-quick-search` 两段改为走同一个 `recordProvide(name, factory)`，
  收集 `{provideApi, provided[], failed[]}`，apply 尾部原子写（tmp+rename）到
  `<egoStateDir>/activation.json`，字段 `{schema, at, pid, version, provideApi, provided, failed}`。
  `version` 从本包 `package.json` 现读（不再多一处硬编码）。
- 不变：provide 时机/服务形状/工具面/路由/失败语义（失败照旧只 warn）全部未动；落盘失败同样只 warn，
  绝不阻塞挂载。
- 门禁：`tsc` 干净、`npx vitest run` **1751 passed / 15 skipped**。

## 1.21.4 (2026-12-01)

**与 `1.21.3` 内容完全相同（同一棵树，仅版本串不同）：npm 的 staged publish 把 1.21.3 的 `latest` 发布扣了约 10 分钟，
等待期里用临时 tag 试发的这一版随后也被放行了。两版都在 registry，`latest` 指向本版。**

- 内容同 `1.21.3` / `1.21.3-rc.1`：`Cookie 与代理` 面板三项修正 —— 标签折行（`代理模式` 不再断成两行）、
  抽屉化（折叠态只进 localStorage，收起不渲染）、代理组逐条列表（Enter/「添加」入列、`×` 删除、最多 16 条、
  加入即归一化成 `http://host:port`、三种 inline 错误）。
- 教训（写给下次发版）：`latest` 的发布会走 staged publish，CLI 里看到 `+ pkg@x.y.z` **不等于** registry 里已经能装到，
  头几分钟 `/pkg/{version}` 是 404 属正常；不要立刻换版本号重发（会像本版这样多出一个同码版本）。
- 门禁：`npm run typecheck` 干净、`npx vitest run` 1751 passed / 15 skipped。

## 1.21.3 (2026-12-01)

**与 `1.21.3-rc.1` 同码的正式版（仅版本串不同）：`Cookie 与代理` 面板三项修正 —— 标签折行、抽屉化、代理组列表编辑。**

- 用户可见：`代理模式` 不再折成两行；`探测超时` 与上方整行输入左边缘对齐；该区块可折叠（折叠态只进
  localStorage 的 `bcdp.settings.fold.gProxy`，收起即不渲染）；代理组改为逐条列表（Enter/「添加」入列、
  行尾 `×` 删除、最多 16 条、`https://` 与重复项与格式错各有 inline 提示、加入即归一化成 `http://host:port`）。
- 细节见 `1.21.3-rc.1` 那条记录；`rc` dist-tag 指向那一版，`latest` 指向本版。
- 全量门禁：`npm run typecheck` 干净、`npx vitest run` 1751 passed / 15 skipped。

## 1.21.3-rc.1 (2026-12-01)

**「Cookie 与代理」区块三项修正：标签折行 / 裸区块不参与折叠 / 逗号输入框改列表。**

用户截图指出的三处（计划 `.agents/plans/cookie-proxy-panel-polish`）：

1. **渲染 bug**：`代理模式` 标签被挤成「代理模 / 式」两行、`探测超时` 的数字框被推到最右与上面整行输入不对齐。
   根因是控件复用 `inputStyle` 的 `width:100%` 当 flex 子项 —— 它拿满整行，标签只能折行。
   修法：标签列 `flex:0 0 auto` + `white-space:nowrap`，控件列 `flex:1 1 auto` + `minWidth:0`，
   下拉框 `width:auto`；超时行同样包一层控件列，左边缘与上方整行输入对齐、控件垂直居中。
2. **抽屉化**：该区块此前是裸区块、不参与其它四组的折叠机制。现在复用 `FamGroup` 的
   `readFold/writeFold` 原语（键 `bcdp.settings.fold.gProxy`，**只进 localStorage、不落宿主配置**），
   收起时**整段不渲染**（不是 CSS 隐藏：隐藏的 input 仍会被 Tab 聚焦），折叠态标题右侧显示项数。
3. **代理组改列表编辑**：一个逗号分隔输入框 → 「输入一条 → Enter/「添加」入列 → 每项右侧 `×` 删除」。
   加入时经 `normalizeProxyEntry` 归一化成 `http://host:port`（面板显示 = 库里存值 = 探测输入，三者同形），
   三种 inline 错误分开报：格式错 / 重复项（归一化后比较）/ 超限（最多 16 条），
   `https://` 明确提示「只支持 HTTP CONNECT」。只读 scope 下输入框与 `×` 均禁用。

写盘只有一条通道：每次增删都是**整组**一次 `commitField(scope,'proxyGroup',next)`
（宿主 schema 是 `z.array(z.string())`，没有行级 volatile 写）；输入草稿是独立状态，
不回填，正在输入的一行不会被下一次渲染清掉。

约束守住：新文案只进 `src/client/proxy-locale.ts`（A-pair 仍 82，C-ui 仍 148）；
`normalizeProxyEntry/proxyRowsOf/sameProxyEntry/proxyEntryErrorKey` 也在该文件，
客户端不 import host 半（`parseProxy` 带 `node:net/node:tls`，拖进浏览器 bundle 就废了）——
校验权威仍是宿主 `parseProxy`，面板只挡明显错误。

测试：新增 `tests/proxy-panel-contract.test.ts`（12 条源码契约：折行修法 / 折叠键与「收起不渲染」/
单一写通道 / 只读禁用 / 草稿不被回填）与 `tests/proxy-locale.test.ts` 的归一化、去重、错误码映射用例
（共 +26）。全量 `npx vitest run` 1751 passed / 15 skipped；`npm run typecheck` 干净。

## 1.21.2 (2026-12-01)

**修一个会让「取槽前探测」永久卡住的真 bug：`getThroughProxy` 可以永不落定。**

现场（本机实测，2026-12-01）：`30987` 代理对 `https://www.google.com/` 正常返回 `302`（1.5s），
但对 `https://www.baidu.com/` 是「CONNECT 200 → TLS 握手成功 → 对端一个字节不回就关连接」。
这种形态**不触发** `data`、不触发 `error`、也不触发 socket timeout —— 旧实现的 Promise 永远不会 resolve，
于是 `probeProxyGroup` 挂住、`selectProxyFor` 挂住、`resolveSlotProxy` 永不返回，浏览器连启动的机会都没有。

修法：

- 加**硬看门狗** `timeoutMs + 250ms`：到点销毁隧道并按 `Operation timed out` 落定 —— 无论前面发生过什么，探测一定会结束。
- 补 `tls` 的 `end` / `close`：隧道在对端关闭而没有任何可解析状态行时，落定为「对端先关」。
- 补 CONNECT 阶段的 `req.close`，但**必须用 `connected` 门控**：`req` 在隧道建立的那一刻就会 emit `close`，
  把它当失败会把好好的代理判成不可用（第一版补丁就是这么把 happy path 弄坏的，实测抓出来才改对）。

回归测试（不联网、确定性）：本地假代理两个场景 —— 「隧道 200 后静默关闭」与「黑洞不响应」，都必须在超时内落定。

本机复验：`30987` → google `302`/1.5s、baidu「对端先关」/2.4s（判 `none`）、`7890` → `proxy-unreachable`；
`selectProxyFor('overseas')` 选中 `30987` 且 `degraded=false`。

## 1.21.1 (2026-12-01)

**发布纪律补丁：release 提交不许再夹带代码；顺带清掉一个误提交的日志。无运行时行为变更。**

- 新增 `tests/release-commit-discipline.test.ts`：以 `v1.21.1` 为基线，此后任何 `release(x.y.z)` 提交只允许动
  三处版本号 / `lib` 产物 / `CHANGELOG` / `docs` / `README`。1.21.0 的 release 提交夹带了 4 个源码与测试修正
  （这正是「rc.22 不等于正式版减一个 bump、`@rc` 用户拿到红构建」的由来），这条规矩此后由测试守着，不靠记性。
- 同一条测试还断言仓库里没有 `.tmp-*` 误提交：本次清掉 `.tmp-gate.log`（239 KB，随 1.21.0 的 release 提交进来的），
  并把 `.tmp-*` / `*.log` 写进 `.gitignore`。
- 代码与 1.21.0 相同：升级只为了让 rc 纪律从这一版起有牙齿。

## 1.21.0-rc.23 (2026-12-01)

**与 `1.21.0` 同码的收尾快照（仅版本串不同）。**

- 补这一版是因为 **rc.22 的树还带着两处收尾前状态**：`bcdp_proxy` 仍在 act 批（14 个成员，破了「每批 ≤13」），
  以及三个测试文件还在断言 35 个工具（代码已注册 37）—— 仓级门禁 9 条红，只有 `1.21.0` 那棵树是绿的。
- rc 线末端从这一版起与正式版同码；`rc` dist-tag 也指到这里，`@rc` 用户不会再拿到破规矩的构建。
- rc.18–rc.22 已在 npm 标 deprecated（说明「仓级门禁在 1.21.0 才修绿，rc 仅作中间快照」）。

## 1.21.0 (2026-12-01)

**Cookie 桥 + 代理组 fallback：把「登录态」和「出口」都变成可检查、可降级的东西。**

本版是 `.agents/plans/browser-cookie-proxy` 的收口（22 个 rc）。用户/上层可见：

- **Cookie 库（F3）**：插件自持 `cookie-vault.json`（`resolveEgoStateDir()` 下，tmp→.bak→rename 原子写，POSIX 0600）。
  六个函数面：读写 / 合并（同 name+domain+path 覆盖）/ 按域取（滤过期）/ 清理 / 删域 / 盘点。
  **值永不进日志、错误或摘要**：零泄露门是静态（模块内无一处 console/logger）+ 动态（全链路金丝雀）双检。
- **Cookie 桥（F1）**：`captureCookiesToVault` / `injectCookiesFromVault` / `bridgeCookies`，全部走 CDP
  `Storage.getCookies` / `setCookies`（复用 `toCookieParam` 与 `COOKIE_BATCH`，不复制粘贴）。
  按域围栏（A 站 cookie 绝不注入 B 站）、过期跳过并计数、分批写入；`BackendRuntime.supportsCookieBridge`
  在 5 个通道上明示能力（lightpanda 未实测 → false，不在未验证的能力上许愿）。
- **代理组（F2）**：`proxyGroup` / `proxyMode` / `proxyProbeTimeoutMs` 三字段；`probeProxy` 双端点
  （Google 出海 + 百度回国）七态判定，**把「<1s 的 000」与「≈超时的 000」分开**；
  `selectProxyFor(purpose)` 按用途选（外网引擎只认海外可达，国内引擎只认回国可达），30s 缓存；
  三态语义：`auto` 降级直连并给原因、`proxy` 硬失败、`direct` 永不挂。
- **接槽**：取槽前 `resolveSlotProxy` 决定出口，复用 egress 既有的 `record.proxy` 比对（换代理=杀旧建新），
  **没有新增槽逻辑**；返回值带 `proxySource` 与 `degradedReason`，降级是一句可透传的话，不是一条日志。
- **工具面**：`bcdp_vault`（list/purge/remove/capture/inject/bridge，答案无值）与 `bcdp_proxy`
  （probe 重跑双端点 / status 只读缓存不联网）；`bcdp_doctor` 加 cookie 库体量与代理组体检（含三种「没有代理」的区分）。
- **面板**：设置卡「Cookie 与代理」区块（模式 / 代理组 / 探测超时 + 明文存放警示 + 探测指引）。

回归门禁：`tsc -p tsconfig.json` + `tsconfig.client.json` 干净；vitest **1720 passed / 15 skipped**（150 文件）。
工具面：37 个工具，schema 天花板显式抬到 25,500（账目写在 `tests/ego-surface.test.ts`）。
文档：`docs/cookie-bridge-and-proxy-group.md`。

## 1.21.0-rc.22 (2026-12-01)

**工具面第 3 步：`bcdp_doctor` 加 cookie 库与代理组体检 → Phase 4 收口。**

- `bcdp_doctor` 新增两类事实行：`cookie vault: N domain(s) / M cookie(s) at <path>`（库坏掉时输出 `unreadable (...)`，不让 doctor 崩）
  与 `proxy group: <候选> | mode=<auto|proxy|direct> timeout=<ms> | <缓存判定>` + `proxy active(overseas): <选中 | direct(...) | none usable>`。
- 文案出自**导出纯函数** `proxyGroupDoctorLines()`：doctor 与单测读同一段文字，不会出现「doctor 说的」和「测试验的」两套。
- 明确区分三种「没有代理」：`direct (no group)` / `direct (proxyMode=direct)` / `none usable — offshore engines will fail`。
- 5 条单测（doctor-egress-lines 里就地加），合计 19 条。

## 1.21.0-rc.21 (2026-12-01)

**UI 第 2 步：设置卡「Cookie 与代理」区块。**

- 设置卡新增 `FamProxyBlock`（不与 `FAM_FIELD_GROUPS` 混排，原因见下）：代理模式三态下拉、代理组逗号输入框、探测超时数字框，外加明文警示 + 工具提示。
- 代理组写的是**整组数组**（`commitField(scope,'proxyGroup', string[])`）——表格式 str 字段只会写字符串，所以这一行必须自成组件；文本↔数组转换只走 `proxy-locale` 的那一对函数。
- 词条文件改名 `proxy-copy.ts → proxy-locale.ts`：locale 守卫只把「文件名含 locale / locales 目录 / locales.ts / copy.ts」当译文处，`proxy-copy` 会被当成**客户端源码**扫进去，28 条中文直接把 A-pair 从 82 顶到 94。改名后守卫回到 82，一条没少。
- 降级/探测矩阵仍走工具（`bcdp_proxy op=probe`）：设置卡是配置面，不放会发网络请求的按钮。

## 1.21.0-rc.20 (2026-12-01)

**UI 第 1 步：面板词条（zh/en 双份）+ 代理组文本转换。**

- 新增 `src/client/proxy-copy.ts`：14 条词条（zh/en），含**明文存放警示**、模式三态说明、探测提示（指向 `bcdp_proxy op=probe`）。
- 词条住在 `*copy` 文件里，不抬高 `locale-guard` 的硬编码中文棘轮；index.ts 只引用不写字面量。
- 同一文件放 `proxyGroupToText` / `proxyGroupFromText`：面板写的是**数组**（`scope.set('proxyGroup', string[])`），输入框只有字符串，这一对转换必须独占一处，否则「填的」和「存的」各长一套规则。校验仍留给 `parseProxy`（面板不复制一份判断逻辑）。
- 6 条单测：双语 key 齐、无空串、明文警示确实说了明文、探测提示确实指了工具名、串↔数组往返、空值/空串。

## 1.21.0-rc.19 (2026-12-01)

**工具面第 2 步：`bcdp_proxy`（probe / status）。**

- 新增 `src/proxy-tool.ts` + `peekProxyProbeCache()`（`proxy-group.ts`）：
  - `op=probe`：先清缓存，再对每个候选跑双端点，返回矩阵（每行给出海/回国的 code、耗时、ok）＋当前模式下的选优结果与降级原因。
  - `op=status`：**只读缓存，绝不联网** —— 面板会轮询它，一次 status 变成一次探测就毁了它的意义。
  - 空组不是错误，回答「直连」；非法 op 回可选清单。
- 分级：act 批（与 `bcdp_status`/`bcdp_doctor` 同族）。
- 面板上的「探测」按钮与这一节 UI 同批落地（见 rc.21），工具面先可用。
- 5 条单测：status 不探测、probe 矩阵与选优、probe 刷新后 status 命中、空组、非法 op。

## 1.21.0-rc.18 (2026-12-01)

**工具面第 1 步：`bcdp_vault`（库管理 + 桥，一个 op 开关）。**

- 新增 `src/vault-tool.ts`：`op=list|purge|remove|capture|inject|bridge`。
  `list` 只回域/条数/快照年龄，`purge` 回清掉的条数，`capture/inject/bridge` 回条数与错误文本 —— **永远没有 cookie 值**。
- 未支持的 op 直接回「可选 op 清单」，不假装做了事；`capture/inject/bridge` 缺 wsUrl 就报缺，不去猜。
- 工具分级放进 **session 批**（登录态族）：lazy 模式下解锁到这一批才出现。
- 工具面预算：`bcdp_vault` 实测 +2,673 字符，天花板从 24,094 显式抬到 **25,500**（含理由与账目，仍然会拦住「顺手加一句」）。
- 6 条单测：list 不回值、purge 计数、remove 语义、缺 wsUrl、注入传输层的完整 bridge（且答案不含金丝雀）、非法 op。

## 1.21.0-rc.17 (2026-12-01)

**代理组第 5 步：接槽 —— 取槽前先按用途选出口 → Phase 3（F2）收口。**

- 新增 `resolveSlotProxy(options)`（`src/search-chrome.ts`）：显式 `proxy`（egress 已按硬闸/默认表定好）> `proxyMode:'direct'` > `'proxy'`（必须有）> `'auto'` > 无组（= 直连，1.20.0 行为）。
- `ensureQuickSearchChrome` 取槽前调它，选出的地址走**同一条** `--proxy-server` 路径；槽复用仍是既有的 `record.proxy !== wantProxy → 杀旧建新`，**没有新增槽逻辑**。
- 返回值加 `proxySource`（explicit/group/direct）与 `degradedReason`：降级不再只是一个日志串，调用方拿到的是可透传的句子。
- 7 条单测（不 spawn 浏览器）：显式优先、无组直连、auto 选中、auto 降级、proxy 硬失败、direct 不探测、国内引擎跳过纯外网代理。

## 1.21.0-rc.16 (2026-12-01)

**代理组第 4 步：三种 `proxyMode` 语义。**

- `selectEgressProxy(config, purpose)`：`direct` 不探测不挂代理，`auto` 选不到就**降级直连并给出原因**，`proxy` 选不到就 `ok:false`（绝不静默降级）。
- 未配置的项目行为与 1.20.0 完全一致（空组 + auto = 直连，且不算降级）——升级不改出口。
- `proxyMode:'proxy'` + 空组按「配错了」处理，不是「降级直连」。
- 6 条单测把三条路径各自的「失败时怎么办」钉死。

## 1.21.0-rc.15 (2026-12-01)

**代理组第 3 步：配置面三字段。**

- `proxyGroup`（数组，默认空）/ `proxyMode`（auto|proxy|direct，默认 auto）/ `proxyProbeTimeoutMs`（默认 3000）。
- 默认值刻意等于「1.20.0 的行为」：老 profile 不动就还是直连，升级不会偷偷改出口。
- 候选串同样 trim + 丢空：一个多余空格会让 `--proxy-server` 变成一个 Chrome 解析不了的代理串，症状是浏览器直接坏死，不是报错。
- `EgoRuntimeConfig` 的手工镜像字段 + 三个 live getter 一并补齐；`config.test.ts` 的期望对象同步（否则默认值漂移没人发现）。

## 1.21.0-rc.14 (2026-12-01)

**代理组第 2 步：按用途选代理 + 探测缓存。**

- `selectProxyFor(purpose, group)`：`overseas` 只认「真到过 Google」的候选，`domestic` 只认「真到过百度」的 —— 不是「第一个能答话的」。
  纯国内代理对海外引擎完全没用，按「第一个可用」选会选出一个一用就失败的代理。
- 探测结果按 (group, timeout) 缓存 30 s：连续两次选择只探一轮；`clearProxyProbeCache()` 给面板的手动探测按钮用。
- 全组不可用 → `{ proxy: null, degraded: true, degradedReason }`，原因里带每个候选的判定；**空组不算降级**（那就是直连）。
- 6 条单测：跳过死候选、全死降级、海外/国内各自的选法、缓存命中、缓存过期、空组。

## 1.21.0-rc.13 (2026-12-01)

**代理组第 1 步：双端点探测 + `000` 的三分解。**

- 新增 `src/proxy-group.ts`：`probeProxy` 对 `https://www.google.com/`（出海）与 `https://www.baidu.com/`（回国）各发一次 CONNECT+TLS+GET。
- `ProbeVerdict` 七态：`ok` / `overseas-only` / `domestic-only` / `proxy-unreachable` / `proxy-tunnel-failed` / `target-timeout` / `none`。
- **`000` 不是一种状态**：<1s 且 `Could not connect` = 代理没起来；`CONNECT tunnel failed, 500` = 代理活着但不让隧道；≈超时 = 代理活着、目标出不去。三者修法不同，所以判定看耗时 + 错误文本。
- `parseProxy` 归一化 `host:port` → `http://host:port`；`https://` 前缀**明确报错**（这类代理是 HTTP CONNECT，写 https:// 只会得到一个像死代理的 000）。
- 传输层可注入（`ProbeDeps.probe`），11 条单测用四种实测形态做 fixture，不联网。

## 1.21.0-rc.12 (2026-12-01)

**Cookie 桥第 5 步：边界套件 → Phase 2（F1）收口。**

- 新增 `tests/cookie-bridge-boundaries.test.ts`，两条「会误传会话」的路各钉一遍：
  跨域围栏（只抓 `a.com`，目标即使允许 `b.com` 也只注入 `a.com`）、过期跳过（抓 2 注入 1 且 `skippedExpired: 1`）。
- 另加一条：只写被请求的域桶，库里的 `listDomains` 不含多余的域。
- Phase 2 合计 19 条桥用例（capture 6 + inject 7 + any 3 + boundaries 3），全部走假 CDP 客户端。

## 1.21.0-rc.11 (2026-12-01)

**Cookie 桥第 4 步：`bridgeCookies` 一步到位。**

- `bridgeCookies(source, target)`：抓进库 → 从库注入，一步；两半仍各自可用（先抓一次、再注入多个目标是常见用法）。
- 失败语义分明：抓失败 → `captured: 0` 且**不碰**目标；注入失败 → 仍回报 `captured`，方便判断「库里有没有货」。
- 3 条单测（假的 source/target 对 + 真文件库）。

## 1.21.0-rc.10 (2026-12-01)

**Cookie 桥第 3 步：`injectCookiesFromVault` —— 从库注入。**

- `injectCookiesFromVault`：读库 → 按目标域过滤（复用 `cookieMatchesDomains`）→ 滤过期 → **复用** `toCookieParam` 转 CDP 参数 → 分批 `Storage.setCookies`。
- `BATCH` 从 `login-import.ts` 提为 `export const COOKIE_BATCH`，桥直接复用同一个数字，不复制第二份。
- 空库不建连接（省一次 socket）；失败返回 `{ ok: false }` 不抛；`skippedExpired` 单独计数，面板能解释「为什么注入条数比库里少」。
- 7 条单测：参数形状（vault 字段不外泄）、session cookie 不发 `expires`、过期拒发、跨域围栏、201 条分两批（200+1）、空库不连接、死 socket 报错。

## 1.21.0-rc.9 (2026-12-01)

**Cookie 桥第 2 步：`captureCookiesToVault` —— 从 CDP 抓进库。**

- 新增 `src/cookie-bridge.ts`：连 CDP → `Storage.getCookies` → 按域过滤（复用 `cookieMatchesDomains`）→ 转 `VaultCookie`（记 `source` 与 `capturedAt`）→ 复用 `upsertCookies` 入库。
- 失败一律返回 `{ ok: false, error }`，**不抛**：缺 wsUrl 直接拒（不建连接）、socket 打不开、CDP 报错都走这条路；`finally` 里关连接。
- 传输层做成可注入的 `BridgeDeps.connect`，6 条单测全用假连接，不碰真网络。
- `degraded` 字段先留着（为 ego-cli 的 `document.cookie` 降级报告留位）。

## 1.21.0-rc.8 (2026-12-01)

**Cookie 桥第 1 步：能力位 `supportsCookieBridge` 落到 5 个 runtime 上。**

- `BackendRuntime` 新增 `readonly supportsCookieBridge`：能不能用 CDP 的 `Storage.getCookies` / `setCookies` 走桥。
- 取值：`cdp` ✓ / `ego-cli` ✓（CDP 可达；只有 CLI 通道时降级为 `document.cookie`，必须显式报告）/ `obscura` ✓（实测同连接可读写）/ `lightpanda` ✗（Phase 0 未测，不在未验证的能力上许愿）/ `tabbit-cli` ✗（无 CDP）。
- 单测把这张表钉死（5 个 kind 全覆盖）：obscura 若被静默改成 false，桥就废；tabbit 若被改成 true，面板会许诺一个不存在的桥。

## 1.21.0-rc.7 (2026-12-01)

**Cookie 库第 7 步：文件权限 0600 → Phase 1（F3）收口。**

- `applyFileMode(file, platform)`：POSIX 收紧到 `0600`，失败只吞不抛（只读挂载不该让刚成功的写失败）。
- `writeVault` 落盘后调用它；win32 无 chmod → no-op，改为在面板明示「明文存放」（rc.21 落地）。
- 单测：posix 断言 `mode & 0o777 === 0o600`（win32 上 skip 并注明原因），win32 分支断言 no-op 且库仍可读。
- 合计 21 条 vault 用例 + 3 条泄露门用例；**F3 六个函数面齐了**。

## 1.21.0-rc.6 (2026-12-01)

**Cookie 库第 6 步：零泄露安全门。**

- 新增 `tests/cookie-vault-leak.test.ts`：**静态**断言模块源码里没有一处 `console.*` / `logger.*`；
  **动态**跑完整生命周期（写库 → 合并 → 按域取 → 盘点 → 清理 → 删域）并捕获全部 console 输出，
  金丝雀值不得出现。
- 第三层：`upsertCookies` / `purgeExpired` / `removeDomain` / `listDomains` 这些「摘要型」返回值
  逐个 `JSON.stringify` 断言不含值（值只允许存在于 `readVault` / `getCookiesForDomain` 这对注入通道里）。

## 1.21.0-rc.5 (2026-12-01)

**Cookie 库第 5 步：清理与盘点。**

- `purgeExpired()` 按 `expires` 清过期，清空的桶一并消失；返回 `{removed}`。
- `removeDomain()` 接受带点/大小写任一形态，返回是否真删了。
- `listDomains()` 只回 `{domain, count, oldest, newest}` —— 面板与工具面就渲染这个，**没有值**。
- 3 条单测（合计 18 条）；其中一条直接断言 `listDomains` 的 JSON 不含 cookie 值。

## 1.21.0-rc.4 (2026-12-01)

**Cookie 库第 4 步：按域取（含过期过滤）。**

- `getCookiesForDomain(domain)`：域匹配**复用** `cookieMatchesDomains`（`bilibili.com` 命中 `.bilibili.com` 与子域，别的域一条不给）。
- `isExpired()` 单一判定：只有「正数且已过去的 `expires`」算过期，session cookie 永不过期。
- 4 条单测（合计 15 条）。

## 1.21.0-rc.3 (2026-12-01)

**Cookie 库第 3 步：合并写入语义。**

- `upsertCookies`：同 `name + domain + path` **原地覆盖**，不同 path 视为两条；返回 `{added, replaced, skipped}`。
- 非法条目只计数不进库；全非法时不落盘（不留空文件）。
- 同一 host 的 `.example.com` 与 `example.com` 归一个桶（`domainKey` 去点归一）。
- 4 条单测（合计 11 条）。

## 1.21.0-rc.2 (2026-12-01)

**Cookie 库第 2 步：读 + 原子写。**

- `readVault` / `writeVault`：`tmp → .bak → rename` 原子写；缺文件 / 空文件 / 坏 JSON 一律读成空库，
  主文件被毁时自动回退 `.bak` 快照，**不抛**。
- `vaultPaths()` 给出 `cookie-vault.json` / `.tmp` / `.bak` 三个名字，目录沿用 `resolveEgoStateDir()`。
- 7 条单测：三种坏状态、条目校验（缺 name/domain/value 的丢弃）、往返、`.bak` 回退、`.tmp` 不残留。

## 1.21.0-rc.1 (2026-12-01)

**Cookie 库（F3）第 1 步：数据模型定型。**

- 新增 `src/cookie-vault.ts`：`VaultCookie`（对齐 CDP `Network.Cookie`，多 `source` / `capturedAt`）、
  `VaultDomain`、`CookieVault`（`version: 1` + 按域分桶）。
- 文件头写死两条纪律：值永不进日志/错误/返回值；缺文件、空文件、坏 JSON 一律读成空库，不抛。
- `VAULT_VERSION` 是唯一理解的 schema 版本。

## 1.20.0 (2026-12-01)

**quickSearch 实例池收口：按出口分槽复用、按档位有头、跨插件服务面上线。**

本版是 `.agents/plans/browser-proxy-egress` 在**本仓**的收口（18 个 rc）。用户/上层可见：

- **实例池**：`direct` / `proxy` / `engine:<id>` 三类槽按出口复用同一 Chrome，各自独立计时；
  `--proxy-server` 由 `buildLaunchArgs` 注入（进程级，冷启动生效），`BLOCKED_ARGS` 不动。
- **按档位有头**：外网档（yandex/mojeek/ecosia/brave）恒有头；`ensure` 的 `headless:false`
  不再静默降级（rc.13）。无头 → 有头走 `escalateQuickSearchChromeToHeaded`（同 profile、
  不删登录态），连续 3 次成功或 idle 到期回落。
- **跨插件服务 `browser-quick-search`**（1.15.0 起提供，本版起被 union-search 设置页消费）：
  `pool` / `slot` / `escalate` / `revert` / `noteSuccess` / `shutdown` / `shutdownAll`。
- **配置面**：`browserProxy` 字段（trim + doctor 来源/覆盖提示）、`resolveEgoEnv` 桥接
  `EGO_LINUX_PROXY`（用户 env 优先）、`bcdp_doctor` 报生效代理 + 全部槽状态。
- **`resolveUrl`**（rc.17/rc.18）：跟着跳转壳走一趟只回最终地址；load 后轮询
  `location.href`——fragment 不在 `Network.responseReceived` 里，brave 的 `/go/v1#<密文>`
  只有浏览器自己解得开（实测 5/5）。

回归门禁：`tsc -p tsconfig.json` + `tsconfig.client.json` 干净；vitest **1621 passed / 14 skipped**。
文档：`docs/proxy-egress-and-pool.md`（两层出口 / 槽语义 / 冷启动 / 硬闸 / 人工过验证码 / 故障速查）。

## 1.16.0 (2026-11-29)

**Star 页脚 v3：两行布局 + 显式「我已支持」确认，修复「随便点一下就消失」。**

- 行1 = 版本 · 问句 · ⭐ Star · [我已支持]（确认按钮与 star 同行）；行2 = 💬 issue，star/issue 分离。
- ⭐ / 💬 只跳转不收敛；只有按「我已支持」才写 `dsh.star.browser-cdp.v3.supported=1` 并收敛为「仓库地址 + 💬 issue」。
- 旧键 `v2.dismissed` / `.dismissed` 加载即清、不迁值，老用户升级后重见提示。
- 10 语 `STAR_FOOT_COPY` 新增 `support` 字段；真源 `_tools/star-row/starRow.ts` v3，sync 生成副本。
- 测试：star-row.test.ts 改为 8 条 v3 断言（两行结构/按钮位置/点链接不收敛/点按钮才收敛/旧键清理/10语），全绿。

# Changelog

## 1.20.0-rc.18 (2026-12-01)

**`resolveUrl` 真机修一次：跳转发生在 load 之后，且 fragment 不在 Network 事件里。**

rc.17 把 `resolveUrl` 交出去时是「拿 `Network.responseReceived` 的 Document URL 当最终地址」。
真机一跑就露馅：Brave 的 18 条结果全部解析失败，最后错误是 `unusable: https://search.brave.com/go/v1`
——壳地址**没有 fragment**。

### 两个叠加的原因

1. **fragment 不发给服务器**：`Network.responseReceived` 里的 Document URL 天生不含 `#…`，
   而 brave 的载荷恰恰在 fragment 里。于是「请求地址」与「响应地址」看起来不同（少了 fragment），
   差点被当成「已跳转」，被调用方当成不可用 URL 丢掉。
2. **跳转在 load 之后**：页面 JS 解密完才 `location.replace`。load 一触达就取 URL，
   抓到的是壳本身。

### 修法

- `FetchRenderedRequest` 新增 `waitForUrlChange?: boolean`：load 之后**轮询 `location.href`**
  （150 ms 间隔，上限 min(预算, 15 s)）直到它与请求地址不同，再用它当 `finalUrl`。
- `resolveUrl` 传 `true`；其它抓取路径不受影响（缺省不轮询）。

### 真机证据（代理 30987 + 有头，热 profile）

```
ok true  ms 23233  allCount 5  visible 5  bytes 327854
  https://www.deepseek.com/en/                          | DeepSeek | Into the Unknown
  https://en.wikipedia.org/wiki/DeepSeek                | DeepSeek - Wikipedia
  https://play.google.com/store/apps/details?id=com.deepseek.chat&hl=en_US
  https://x.com/deepseek_ai                             | DeepSeek (@deepseek_ai) on X
  https://apps.apple.com/us/app/deepseek-ai-assistant/id6737597349
notes: 已展开 5/5 条真链（跳转壳逐条跟随，20244ms） || 其余 13 条未展开（resolveLinks=5 上限）
```

抽取出 **18 张卡**、解析 **5/5** 成功，全是真链。单条约 4 s（比裸导航的 0.5–1.8 s 慢，
因为每次还要加载落地页），所以 union-search 侧默认只展开 5 条、预算 20 s。

### 另一个冷 profile 差异（如实记）

`quickSearch` 拉起的**冷 profile** Chrome 拿到的是 **188,403 B 的空壳**（标题就是
`search.brave.com`、零结果、零验证码标记，`load` 与 `idle` 两次抓取字节数完全相同）——
不是选择器问题，也不是 time out。热 profile（人工用过的那个）一次就出 18 张卡。
所以 brave 和 yandex/mojeek/ecosia 一样需要「人工先过一次」，只是它的表现是**静默空壳**，
比验证码更难辨认——union-search 侧已加专门提示。

测试：`browser-fetch-resolve.test.ts` 6 条（假客户端的 `location.href` 轮询已按新语义桩掉）→
全量 **1621 passed / 14 skipped**。

## 1.20.0-rc.17 (2026-12-01)

**新增服务方法 `resolveUrl`：跟着跳转壳走一趟，只回答最终地址（让 Brave 有机会转正）。**

### 为什么需要它

Brave 搜索结果卡的 `href` 是 `/go/v1#<密文>`（AES 载荷，首字节是版本号 + nonce + iat）。
fragment **不发给服务器**，所以 HTTP 层永远拿不到目标；客户端实测：`curl /go/v1` → 200/33 KB 的搜索页，
没有任何跳转信息；HTML 里 20 张卡只有 5 张带绝对 `href`（都是 cluster/侧链，不是主结果）；
`cite` 的展示面包屑也不是真链（第 1 张卡 cite 写 `deepseek.com › en`，真链是 `www.deepseek.com/harness/`）。
唯一的路是**让浏览器自己走一趟**：页面 JS 解密后 location.replace。

实测（代理 30987 + 有头，热 profile）：4/4 解析成功，单条 **458 / 1804 / 1682 / 1644 ms**，
而且比 cite 信息量大得多（cite 只有 `play.google.com › store › apps › details`，解析出的是
`play.google.com/store/apps/details?id=com.deepseek.chat&hl=en_US`）。

### 契约

- `resolveUrl({ url, timeoutMs?, quickSearch?, quickSearchOptions? })` → `{ok:true,url}` | `{ok:false,error:{code,message}}`。
- **可选方法**：消费方必须用 `typeof svc.resolveUrl === 'function'` 探测（老 transport 没有它是常态）。
- 实现**复用 `fetchRenderedHtml`**（4 KB 上限、`waitUntil:'load'`），不另写 CDP 路径：端点解析、
  实例池出口、人机验证接管、trace 全长在那条路上，复制一份等于让两个版本慢慢拉开。
- 三种「解析不出来」都明确失败，绝不用请求地址糊弄调用方：地址没变 / 空 / `chrome-error:` → `no-redirect`；
  落地页撞人机验证 → `bot-wall`（文案带最终地址）。新增错误码 `no-redirect`。
- `quickSearch` 缺省 **false**：一个只要地址的调用不该在用户桌面上弹窗拉起浏览器。

### 测试

`tests/browser-fetch-resolve.test.ts` 6 条（假 CDP 客户端：正解 / 没跳转 / 空 url / 撞墙 / 端点死 / 不擅自拉浏览器）→
全量 **1615 → 1621 passed / 14 skipped**。

## 1.20.0-rc.16 (2026-12-01)

**`bcdp_doctor` 报 egress：代理生效值 + 来源，和实例池逐槽状态（task_4.3，Phase 4 收口）。**

Phase 4 前两步（rc.14 字段 / rc.15 桥接）解决「能配」，这一步解决「配了没有」。
这两个问题以前都必须读源码或翻日志才能回答，是这类插件最大的支持成本。

### doctor 新增两行

```
browser proxy: http://127.0.0.1:30987 (source: settings) → --proxy-server + loopback/private bypass on the next browser cold start
quick-search slots: 1 running | direct: stopped · proxy: headed-takeover pid=8124 port=9222 egress=http://127.0.0.1:30987 (headed; 1/3 successful calls → auto-revert)
```

- **来源必须说出来**：settings / 用户环境变量 `EGO_LINUX_PROXY` / 都没配。用户环境变量覆盖设置是
  有意保留的逃生门（与 `chromePath` / `chromeArgs` 同一条规则），但覆盖时必须喊 **OVERRIDES** 并
  把被覆盖的 settings 值一起打出来——否则面板上那个值看起来像是被吃掉了。
- 什么都没配时那行会**指路**：`--proxy-server` 塞进 `chromeArgs` 是被过滤的，该用哪个字段。
- 槽状态**含没在跑的槽**：`direct` / `proxy` 恒定报出（`stopped` 也报），`engine:<id>` 槽只在真起过之后
  出现，无记录不刷屏。有头态额外带 `(headed; N/3 successful calls → auto-revert)`——这正是
  「这个窗口为什么还开着」的答案（rc.11 的回落计数）。
- 服务从 `ctx.get('browser-quick-search')` 取，不靠闭包抓实例：`provide` 在 `apply()`、工具注册在
  另一个作用域；服务不存在时 doctor 报「拿不到」，**不凭空显示三行停摆的槽**。形状校验也在取值处
  （旧宿主可能 provide 字段更少的实现）。

### 结构

- 新增 `describeBrowserProxy` / `describeQuickSearchPool` / `quickSearchServiceFrom` / `egressDoctorLines`。
  最后一个是 doctor 里唯一的调用点——把「体检内容」变成可测函数，而不是埋在工具里连写两行。
- 测试：`doctor-egress-lines.test.ts` 14 条（代理四态含 OVERRIDES 与空白折叠、池四态含引擎槽与
  有头计数、服务形状校验三种坏形状、`egressDoctorLines` 两行组装 + 服务缺失时的诚实降级）。

Phase 4 到此收口：字段 → 桥接 → 体检，三段都有单测；下一步 rc.17 起进 Phase 5（面板 UI）。

## 1.20.0-rc.15 (2026-12-01)

**`browserProxy` 真正接上浏览器：`resolveEgoEnv` 桥接 `EGO_LINUX_PROXY`（task_4.2）。**

rc.14 只让字段存得下、写得进；浏览器还不会走它。本 rc 补上最后一段线。

- `resolveEgoEnv` 在 `chromeArgs → EGO_LINUX_EXTRA_ARGS` 之后、`isolateSpaces` 之前加一段：
  `cfg.browserProxy` 非空 → `env.EGO_LINUX_PROXY`。vendored runtime 据此展开
  `--proxy-server=<proxy>` **加** loopback/私网 bypass 串（`chrome.mjs:851-860`）——
  这个配对正是 `chromeArgs` 里 `--proxy-server` 被 BLOCKED 的原因：单塞一个 flag 会丢掉 bypass，
  把 CDP 控制通道一起塞进代理。
- **用户已设的 `EGO_LINUX_PROXY` 优先**，规则与 `chromeArgs` / `EGO_LINUX_CHROME` 完全一致：
  「一个 shell 一个代理」不需要动设置。
- 值再 trim 一次：`resolveConfig` 已 trim，但 `Partial<ResolvedConfig>` 的手工构造（测试/嵌入方）
  仍可能带空格，而空格会让整串变成畸形 proxy spec。
- 作用域：只影响**托管浏览器进程**；CLI 自己的 fetch 流量（doctor 探测、托管下载）不受影响。
- 测试：`env.test.ts` 40 条（+6：http 形态 / 裸 host:port / trim / 空-纯空白-缺失三态不注入 /
  用户 env 不被覆盖 / 与 `chromeArgs` 互不干扰）。

下一步 rc.16 / task_4.3：`bcdp_doctor` 报「当前生效代理」+ 全部实例池槽状态 → Phase 4 收口。

## 1.20.0-rc.14 (2026-12-01)

**Phase 4 开工：托管浏览器有了自己的代理字段（`config.browserProxy`）。**

### 为什么它必须是一个独立字段

`--proxy-server` 早在 1.19.0 就被写进 `CHROME_BLOCKED`——用户从 `chromeArgs` 塞进去会被过滤掉，
因为绕过代理口径的旁路会同时绕掉 loopback/私网 bypass 串（`config.ts` 的注释写着该走 `EGO_LINUX_PROXY`）。
但直到 rc.13，**这个 env 只能由用户自己 export**：插件侧没有任何字段能把它填上。
于是「浏览器走代理」这件事在插件里根本不可配置，只能靠外部手脚。

### 本 rc 落地

- `config.browserProxy`（`z.string()`，volatile，带 description）：`host:port` 或 `http://host:port`，空 = 直连。
  `resolveConfig` 里**统一 trim**——多余空格会让 `--proxy-server=…` 整串被当成畸形 proxy spec，
  而 Chrome 不报错、只是每个请求都失败，这种失败最难查。
- `ResolvedConfig.browserProxy` + `EgoRuntimeConfig` 的结构镜像 + settings bridge 的 live getter（面板改完立刻生效）。
- gateway 的 `set` 白名单加 `browserProxy`：**不加就静默丢弃写入**（面板回显旧值、日志干净得像成功）。
  顺手把白名单判据抽成 `isWritableConfigKey()` 并对它加测试，`browserHeaded` 明确断言**不可写**
  （有头是运行时接管，不是静态开关——这是 1.20.0 的一贯口径）。
- 测试：`config.test.ts` 62 条（+4：默认空 / trim / 非字符串与纯空白折叠 / `CHROME_BLOCKED` 未被解除）、
  `gateway-config-keys.test.ts` 新增 3 条。

### 还没做（下一步）

- rc.15 / task_4.2：`resolveEgoEnv` 把它桥接成 `EGO_LINUX_PROXY`（**用户已设的 env 优先**，保留外部覆盖能力）。
- rc.16 / task_4.3：`bcdp_doctor` 报「当前生效代理」+ 全部实例池槽状态。

## 1.20.0-rc.13 (2026-12-01)

**按级别换模式：`ensure` 的 `headless:false` 不再被静默降级（1.20.0 Phase 3.5 追加）。**

### 问题（真机暴露，不是理论）

外网浏览器档无头必撞人机验证（yandex → SmartCaptcha）。请求方显式传
`quickSearchOptions.headless = false` 想"直接给个可见窗口"时，旧实现只比对
`proxy`，**headless 以磁盘/内存记录为准**（rc.9 的决策），于是复用那个无头实例 →
上层以为已经转有头，实际又撞一次验证码，日志里一切"成功"。

### 修法（保守，只补一个方向）

- `needsHeaded = (请求 headless === false) && (记录 headless === true)` → 走
  `respawnSlot`（同 profile、同出口、只换模式）；内存槽与"只剩磁盘记录"两条路径都走。
- **反方向不自动做**：默认请求（headless 缺省）**不推翻**运行中的接管态——否则下一轮
  搜索会把人工正在过验证码的窗口杀掉。回落仍然只能走 `revertQuickSearchChromeToHeadless`
  （连续成功 N 次 / idle 超时）。rc.9 的决策保持不变。
- 换模式失败不静默：抛 `mode-switch-failed: <reason>`，由上层看到真实原因。

### 测试

`tests/search-chrome-mode-switch.test.ts` 4 条（全部断 argv，真 pid 驱动 isAlive/waitForPidGone）：

1. 无头在跑 + 显式有头 → 第二次 spawn 的 argv **无** `--headless`、`--user-data-dir` 逐字符相同、
   `--proxy-server` 仍在；
2. 已是目标模式 → 幂等复用，spawn 不再发生；
3. 有头在跑 + 默认请求 → **仍复用**接管态（rc.9 不被推翻）；
4. 只剩磁盘记录时同样换模式，且 profile 里的 `Cookies` 一字不差。

### 门禁

- `npx vitest run` **1588 passed / 14 skipped**（基线 1584 + 4）
- `npx tsc -p tsconfig.json --noEmit`：仅基线既有的 `tests/quicksearch-e2e.test.ts(9,31) TS7016`
- 产物：`dsh-browser-cdp-1.20.0-rc.13.tgz`

## 1.20.0-rc.12 (2026-11-30)

**quick-search 实例池有了宿主面（`browser-quick-search` 服务）：doctor 问状态、面板按钮切有头/收摊。Phase 1B 收口。**

### 新增跨插件服务

`ctx.provide('browser-quick-search', …)`，与 `browser-fetch` **分开提供**：

| 方法 | 用途 |
|---|---|
| `pool()` | 池视图，只列**在跑**的槽（rc.4/1.18.0 契约，空池 `[]`） |
| `slot(key = 'direct')` | 单槽视图，**含 `'stopped'`** —— doctor 要的恰恰是「它没在跑」 |
| `escalate(key = 'direct')` | 无头 → 有头（同 profile），面板上的「我要自己过验证码」 |
| `revert(key = 'direct')` | 有头 → 无头（同 profile），面板上的「收摊」；已无头则幂等 |
| `noteSuccess(key = 'direct')` | 记一次成功（doctor / 冒烟用例模拟「N 次成功」） |
| `shutdown(key = 'direct')` / `shutdownAll()` | 关槽 / 关全部 + 磁盘孤儿，幂等永不抛 |
| `name` / `version` / `revertAfterSuccesses` | 服务名、服务面版本（只增不改）、回落阈值 |

为什么**不并进 `browser-fetch`**：抓一页是任何消费方都能借的能力，管进程池是**运维面**——
混在一起的后果是某个消费方顺手把用户的可见窗口杀了。服务面版本号（`version: 1`）留给
宿主/面板判断字段是否齐全。

### 实现

- 新增 `src/quick-search-service.ts`：纯装配工厂 `createQuickSearchService(options)`，
  构造零成本（不起进程、不读盘），所有动作都在方法被调用时发生——DSH 里插件频繁挂载/卸载。
- `stateDir` **不在构造时固化**：缺省时每次调用都让 `resolveEgoStateDir()` 现解析，
  这样测试隔离与用户的真实目录不会打架。
- `src/index.ts` 的 `apply()` 在 provide `browser-fetch` 之后再 provide 本服务；
  任一步失败只 warn，不影响插件挂载。

### 验证

- 新增 `tests/quick-search-service.test.ts` **5 条**（**不打桩 spawn**——宿主面必须在一个
  Chrome 都没起的情况下也能如实回答）：
  1. **服务面基线**：`name` / `version` / `revertAfterSuccesses` 与服务键集合精确断言
     （键漂移必须先在测试里显式改，不能悄悄删方法）；
  2. 空池 `{running:false, slots:[]}`、空槽 `state:'stopped'`，且**不偷偷起进程**；
  3. 没有可升级的槽时 `escalate` / `revert` / `noteSuccess` 全部 `{ok:false, reason:'slot-not-running'}` 且不抛；
  4. 磁盘残留记录（进程已死）：`slot()` 报 `stopped` 且带 pid/profile/streak，池视图仍不列它，
     `escalate` 拒绝为它起新进程；
  5. `shutdown` / `shutdownAll` 幂等（连调两次不抛）。
- `tests/host-smoke.test.ts` 新增 1 条：**用最小 ctx 真跑 `apply()`**，断言两个服务都被
  `provide` 了、方法齐全、空池不抛。这是「真的挂上了」的证据——grep 产物只能证明代码在包里。
- 全量 **1584 passed / 14 skipped / 0 failed**；`tsc --noEmit` 干净。

### 打包说明

`quickSearchSlotStatus` 这个从 rc.9 起一直为 0 的符号**终于进包**了（宿主面是它的第一个调用方）：
`grep -c QUICK_SEARCH_SERVICE_NAME lib/index.js` = 4、`quickSearchSlotStatus` = 2、
`createQuickSearchService` = 2。**Phase 1B 到此收口**（task_1B.1–1B.5 全部交付）。

## 1.20.0-rc.11 (2026-11-30)

**接管态回落：连续 3 次成功自动切回无头。有头窗口只是「人过验证码」的临时手段，不是常态。**

### 行为变更

- `Record.successStreak`（落盘）：接管态下**连续成功**了几次。无头实例恒为 0——回落目标已达成，没什么可计。
- 连续 **3** 次成功 → 自动回落：杀有头实例 → 同 profile 以**无头**重起 → 计数归零。
  **profile 一个字节都不删**，人工过验证码后攒下的 cookie 跟着过去。
- 空闲路径本来就是回落：有头实例闲着没人用，`armIdleTimer` 到点连进程带状态文件一起收掉，
  下次 `ensure` 按默认（无头）重起。这条不需要新代码，只需要默认无头（rc.10 已翻），
  本 rc 补上行为证据。
- `QuickSearchSlotStatus.successStreak`（新增字段）：doctor 能解释「这个可见窗口为什么还开着 / 还差几次收摊」。
  `quickSearchChromeStatus().slots[]` 的既有契约不变（仍只列在跑的槽）。

### 实现

- 新增 `revertQuickSearchChromeToHeadless(stateDir?, slotKey?, options?)`：与 `escalateQuickSearchChromeToHeaded`
  **严格对称**——同 profile、只换模式、不删任何东西；已经是无头就幂等返回 `{ok:true, reverted:false}`（不重起，免得白丢页面）；
  槽不存在 / 起不来一律 `{ok:false, reason}` 永不抛（失败前缀 `revert-failed: …`）。
- 新增 `noteQuickSearchSuccess(stateDir?, slotKey?, options?)`：`browser-fetch` 每次 quickSearch 抓取成功后调用。
  **先落盘再决定**——回落失败时计数不能丢，否则「每次都是一次成功」永远凑不满 N。
  这也是它存在的理由：没有调用方的导出会被 tsdown 摇掉（rc.8/rc.9 的坑），回落必须有真实调用方。
- 抽出 `respawnSlot(dir, key, rec, headless, options)`：接管与回落共用「杀进程 → 等 pid 真消失 →
  清 `Singleton*` 锁 → 同 profile 重起」这一条路径，两个方向不再各写一遍。
- 顺手修一处 escalate 的语义漏洞：**磁盘记录在、内存池没有**（宿主刚重启）且那个 pid 还活着时，
  旧实现会无脑重起；现在先看记录里的 `headless` 与端点是否应答，已经是目标模式就复用。

### 验证

- 新增 `tests/search-chrome-revert.test.ts` **5 条**（spawn 打桩看真实 argv + 假 CDP HTTP 让池的复用判据成立）：
  1. 连续 3 次成功 → 重起 1 次、argv 有 `--headless=new`、`--user-data-dir` 与首次逐字符相同、
     记录 `headless:true` / `successStreak:0` / `pid` 换新 / profile 目录不变 / `Cookies` 内容一字不差；
  2. 2 次不够（阈值 3）：不重起，计数落盘且 `quickSearchChromeStatus().slots[0].successStreak === 2`；
     无头槽的成功不计数、不重起；
  3. 空闲自毁也是回落：`keepAliveMs:150` 到点后 `state:'stopped'`，再次 `ensure` 重起为无头、
     同一 profile、`Cookies` 保留；
  4. 已经无头 → 幂等不重起；槽不存在 → `{ok:false, reason:'slot-not-running'}` 且不抛；
  5. `browser-fetch` 成功一次 → 状态文件 `successStreak` 变 1（回落逻辑**真的有调用方**）。
- 全量 **1578 passed / 14 skipped / 0 failed**；`tsc -p tsconfig.json --noEmit` **干净**（rc.10 之后
  `tsconfig` 已排除跨仓的 `quicksearch-e2e`，那条既有 TS7016 不再出现在门禁里）。

### 打包说明

`noteQuickSearchSuccess` / `revertQuickSearchChromeToHeadless` / `successStreak` / `DEFAULT_REVERT_AFTER_SUCCESSES`
在 `lib/index.js` 里都能 grep 到（`successStreak` 12 处）。`quickSearchSlotStatus` 仍为 0——`src/index.ts`
的导出面是 rc.12（task_1B.5）。

### 测试工艺补充（踩坑）

- **假 CDP 端口不能随便给**：第一版回落测试把 `announce.wsUrl` 写成 `ws://127.0.0.1:1/...`，
  结果池的复用判据 `endpointAnswers()` 判定「实例已死」→ 直接杀掉重建（默认无头），
  于是「有头槽的成功计数」永远是 0。要么真起一个 `/json/version` 应答器，要么别指望复用。
- **一条既有隐患被并发放大**：`tests/browser-fetch.test.ts` 的 trace 环形用例同步跑 205 次 fetch，
  默认 5s 超时在全量并行下被打穿；vitest 的超时是**拒绝测试 promise 而不是取消它**，
  于是它的 `finally`（恢复 `EGO_LINUX_STATE_DIR`）晚于下一条用例执行，
  两条用例一起红（`runtime.profileDir` 指向别人的临时目录）。给这条重循环 `{ timeout: 30_000 }`。
  不是本 rc 引入的 bug，是本 rc 的新增并行负载把它暴露出来的。

## 1.20.0-rc.10 (2026-11-30)

**默认无头 + 撞上人机验证自动换有头窗口重试（bot-wall 有了自己的错误码）。**

### 行为变更（重要）

- `ensureQuickSearchChrome` 的 `headless` **默认从 `false` 翻成 `true`**（1.20.0 起的默认）：
  无头启动快、不弹窗。要 1.18.0 的老行为（一上来就有头）显式传 `headless: false`。
  这不是孤立改动——没有「撞墙升级」，默认无头就是把验证码变成死路，两者必须一起来（见下）。
- `quickSearchOptions.allowHeadedTakeover`（默认 `true`）：撞上人机验证时是否允许升级成可见窗口。
  `false` = 只报错误、绝不弹窗（无人值守 / 批量场景）。
- 新增错误码 **`bot-wall`**：人机验证墙现在是一个可判定的失败，而不是「`ok:true` 但页面是验证页」。
  文案带三样东西——命中的 URL、验证类型（`recaptcha`/`hcaptcha`/`cloudflare`/`captcha`）、
  以及下一步该做什么（去弹窗里点一下再重试 / 打开开关 / 检查代理）。分四类措辞：
  开关关着、已升级仍不过、没有可升级的实例、以及「不许升级」时的明确归因。

### 接管流程（`browser-fetch` 里落地）

1. 首次抓取（默认无头）返回 `humanCheck.detected === true`；
2. 若 `quickSearch` 且 `allowHeadedTakeover !== false` 且确实起过 quick-search 实例 →
   `escalateQuickSearchChromeToHeaded(stateDir, slotKey)` 换同一个 profile 的有头窗口；
3. 重新连一次（`continue` 下一轮 attempt，复用刚升级的实例，**不再连环升级**）；
4. 还是墙 → `bot-wall`，文案说明「已换成有头窗口重试仍未通过，去窗口里完成验证后重试」。
   `runtime` 上报的 pid/port 同步换成接管后的实例，不撒谎。

### 验证

- 新增 `tests/browser-fetch-takeover.test.ts` 2 条（注入 `connect` 让假 CDP 吐出「有墙」的
  `Runtime.evaluate`，`resolveEndpoint` 强制 null 以进入 quickSearch 分支，spawn 打桩看真实 argv）：
  - `allowHeadedTakeover:false` → `bot-wall`，文案含 URL + 开关名 + 验证类型，**spawn 只有 1 次**
    （首次那个还是 `--headless=new`），彻底不弹窗；
  - 默认允许接管 → spawn 两次（无头 → 有头），第二次 argv **无** `--headless` 且 `--user-data-dir`
    与第一次逐字符相同，CDP 只被读了两轮（升级后重试一次就停），最终 `bot-wall` 文案是
    「已换成有头窗口重试仍未通过」。
- 既有三个单测按新默认调整（都是我自己 rc.6 / rc.8 / rc.9 写的、编码旧默认的断言）：
  `search-chrome-argv` 拆成「缺省 → 有 `--headless=new`」与「`headless:false` → 没有」两条；
  `search-chrome-escalate` 的幂等用例与 `search-chrome-state` 的有头用例显式传 `headless:false`。

- 全量 **1573 passed / 15 skipped**（rc.9 的 1570 + 2 条接管用例 + 1 条 argv 默认无头用例）；
  `tsc --noEmit` 仍只有那 1 条既有 TS7016。

### 打包说明（rc.8/rc.9 的欠账在本 rc 补上）

`escalateQuickSearchChromeToHeaded` 从本 rc 起**真的**在 `lib/index.js` 里了（`browser-fetch` 是它的
第一个调用方）：`grep -c escalateQuickSearchChromeToHeaded lib/index.js` = 2，`bot-wall` = 3。
`quickSearchSlotStatus` 仍为 0——`src/index.ts` 的导出面是 rc.12（task_1B.5）的事。

### 测试工艺补充（踩坑）

假 Chrome 的 `pid` **必须是真活进程**：池的复用判据有 `isAlive(record.pid)`，给个不存在的号会让
「复用」永远失败 → 每轮 attempt 都重起一个，测试数出 3 次 spawn（真机不会，因为真 pid 活着）。
本文件的桩给每个假 Chrome 配一个 `node -e setInterval` 替身并让 `kill()` 真的杀掉它，
否则接管的 `waitForPidGone` 会白等满 5s。

## 1.20.0-rc.9 (2026-11-30)

**`headless` 落盘 + 槽的三态状态视图。**

### 变更

- `Record.headless` 新增并写进状态文件。跨进程看状态时「内存池里没有」不能推断成
  「有头」——接管态是 1B 的一等状态，只能靠启动记录说清。
- 读回兼容：1.18.0 的老状态文件没有该字段 → 解析为 `false`（当时的默认就是**有头**），
  不是 `true`。
- **复用时以记录为准，不按本次请求参数改写**：请求方要无头、但记录里那个进程是有头的，
  状态就如实报 `headed-takeover`（报 `headless` 是在骗 doctor 和设置面板）。
- `QuickSearchSlotState = 'headless' | 'headed-takeover' | 'stopped'`，`QuickSearchSlotStatus`
  增加 `state`。池视图 `quickSearchChromeStatus().slots` **仍然只列在跑的槽**
  （`stopped` 永远到不了这里）：`slots.length === 0` 是 1.18.0 调用方判断「要不要收拾」的依据，
  rc.4 的单测也钉着这条，不为了三态美观去改契约。
- 新增 `quickSearchSlotStatus(stateDir, slotKey)`：单槽视图，**含 `'stopped'`**，
  会退到磁盘记录去翻（跨进程 / 上次宿主被杀都还在），报出它曾经的 `pid` / `port` /
  `profileDir` / `proxy`。doctor 与「打开浏览器窗口」按钮要问的正是这个。

### 验证

- 新增 `tests/search-chrome-state.test.ts` 5 条（spawn 分流：node 走真 spawn 起替身进程当活 pid，
  其余按 Chrome 打桩）：
  - 无头 → 状态文件 `headless:true`、`state:'headless'`；
  - 有头（不传 headless = 1.18.0 默认）→ `headless:false`、`state:'headed-takeover'`；
  - 1.18.0 老记录无字段 → 解析为有头，且 `ensure({headless:true})` 复用时不改写、不重起（spawn 零调用）；
  - 杀掉 pid → 池视图 `{running:false, slots:[]}`，单槽视图 `state:'stopped'` 且仍报得出曾经的
    `pid`/`profileDir`；
  - 接管之后状态文件 `headless` 翻成 `false`、`record.pid` 换成新实例，`state` 变 `headed-takeover`。
- 既有 `tests/search-chrome-pool.test.ts` 的 `seedRecord` 增加 `headless` 参数（默认 `false`）：
  「两槽各带 key/proxy/headless」那条左槽显式写 `headless:true`，因为复用现在以记录为准。
- 全量 1570 passed / 15 skipped（rc.8 的 1565 + 本 rc 新增 5；既有 pool 用例只是形参变，条数不变）。

### 打包说明（同 rc.8）

`quickSearchSlotStatus` / `quickSearchChromeStatus` 的 `state` 同样**不在** `lib/index.js` 里：
`src/index.ts` 至今没有再导出 quick-search 那套 API，没有调用方，tsdown 一律摇掉
（`grep -c quickSearchSlotStatus lib/index.js` = 0 属正常）。本 rc 的证据在 `src/` + 单测；
对外出口统一在 rc.12（task_1B.5）一次性补。

### 过程失误（记录在案）

rc.8 只改了 `package.json`，漏了 `dsh-plugin.json` 与 `src/client/build.ts` 的
`CLIENT_BUILD`——`tests/manifest.test.ts` 的 lockstep 断言当场抓住。仓里本就有
`node scripts/bump.mjs <version>` 一次性写这三处，**rc 的版本号一律走它**，别手改。
rc.8 的 tgz 因此内嵌了 `dsh-plugin.json@rc.7`；该 tgz 未发布、不回流，由 rc.9 覆盖。

## 1.20.0-rc.8 (2026-11-30)

**有头接管：无头实例撞人机验证时，同 profile 换可见窗口重起 —— Phase 1B 开始。**

### 变更

- `search-chrome.ts` 新增 `escalateQuickSearchChromeToHeaded(stateDir?, slotKey?)`：
  杀掉无头实例（**只杀进程，不删 profile**）→ 用**同一个 profile 路径** `headless:false` 重起 →
  返回 `{ok, pid, port, profileDir, reused?}`；槽不存在或起不来返回 `{ok:false, reason}`，**永不抛**。
- 幂等：该槽本来就在有头态时直接 `{ok:true, reused:true}`，不做无谓重起（重起会丢掉当前页面）。
- 出口代理随槽保留：升级时把 `record.proxy` 原样带给新实例，不会因为接管悄悄换出口。

### 顺带修掉两个真机坑

- **kill 是异步的**：新增 `waitForPidGone`（50ms 轮询，默认 5s 上限），不等 pid 真消失就重起会抢不到
  Chrome 的 profile 锁。
- **强杀残留单实例锁**：Windows 的 `TerminateProcess` 不给进程清理机会，会留下 `SingletonLock` /
  `SingletonCookie` / `SingletonSocket`，新实例看到就认为「profile 已被占用」直接退出（表现为
  升级后一个窗口都不出现）。新增 `clearProfileLocks`，只删这三样，profile 其余内容（含 cookie）一字不动。

### 验证

- 新增 `tests/search-chrome-escalate.test.ts` 4 条（spawn 打桩，看真实 argv）：
  - 槽不存在 → `{ok:false, reason:'slot-not-running'}`、不抛、不起进程；
  - 无头 → 有头：第二次 argv **没有** `--headless`、`--user-data-dir` 与升级前逐字符相同、
    `--proxy-server` 仍在；
  - profile 不删：预置的 `Cookies` 文件升级后内容不变、残留 `SingletonLock` 被清、目录仍在；
  - 已是 headed → `reused:true` 且 spawn 只被调用一次。
- 全量单测 1565 passed / 15 skipped（rc.7 的 1561 + 4）；`tsc --noEmit` 仍只有那 1 条既有 TS7016
  （`tests/quicksearch-e2e.test.ts` 引用 union-search 的 `lib/index.js`，该包 `dts:false`）。

### 打包说明（很重要，别当成漏构建）

`escalateQuickSearchChromeToHeaded` 目前**不在** `lib/index.js` 里：入口没有再导出它、也还没有调用方，
tsdown 按常理把它摇掉了（本 rc 之后 `grep escalateQuickSearchChromeToHeaded lib/index.js` 得 0 是正常的）。
它第一次真正进包是 rc.10 —— `ensureQuickSearchChrome` 的 `allowHeadedTakeover` 分支会调它；
对外出口是 rc.12（task_1B.5）。本 rc 的证据在 `src/` + 单测，不在产物里。

## 1.20.0-rc.7 (2026-11-30)

**出口从请求一路透传到 Chrome 启动参数 —— Phase 1（实例池）收口。**

### 变更

- `FetchRenderedRequest.quickSearchOptions` 增加 `slotKey?: ChromeSlotKey` 与 `proxy?: string`，
  经 `ensureQuickSearchChrome` 透传到 `buildLaunchArgs`。上层（union-search 的
  `resolveBrowserEgress`）决定这次搜索落哪个槽、走哪个出口；`''` = 直连。
- 这条缝是 Phase 2 的前置条件：没有它，union-search 侧算出 `{slotKey, proxy}` 也无处可去。

### 验证

- 新增 `tests/browser-fetch-egress.test.ts` 2 条，走**整条链路**
  （`fetchRenderedHtml` → `ensure` → `spawn` 实参），`resolveEndpoint` 强制 null 以进入 quickSearch 分支：
  - 请求带 `slotKey:'proxy'` + `proxy:'http://127.0.0.1:7890'` → argv 含 `--proxy-server` 与 bypass，
    `--user-data-dir` 落 `search-profile-proxy`，状态文件 `proxy` 字段同值；
  - 请求带 `proxy:''` → argv 无 `--proxy-server`，落 `search-profile-direct`，状态文件 `proxy:''`。
- 全量 `npm test`：**1561 passed / 15 skipped**，零回归。

> **Phase 1 收口**：rc.1–rc.7 = task_1.1–1.9 全部落地（含顺手修掉的 3 个真 bug：
> 自毁删错目录、spawn 失败无 error 事件、`--proxy-bypass-list` 未拦）。

## 1.20.0-rc.6 (2026-11-30)

**`ensureQuickSearchChrome` 把 `proxy` / `headless` 真正送进 spawn（Phase 1 的接线）。**

### 变更

- `ensure` 起新实例时把 `proxy` 传给 `buildLaunchArgs`，于是 `proxy` 槽的 Chrome 进程带上
  `--proxy-server` + 受控 bypass，`direct` 槽完全不带。`headless` 本来就在传（1.18.0 起），
  本 rc 只是补上它的断言。
- 落盘 `Record.proxy` 与 spawn 实参是同一份值——「配置改了但 argv 没变」这种静默错不可能出现。

### 验证

- 新增 `tests/search-chrome-argv.test.ts` 3 条。手法：把 `node:child_process` 的 `spawn` 换掉，
  记录 ensure **实际要起的 argv**，再按脚本回放 `DevTools listening on …`。
  断的是「ensure → spawn 的实参」，与 rc.5「参数组装对不对」不重叠：
  - `proxy:''` → 无 `--proxy-server`，有 `--headless=new`，`--user-data-dir` 落 `search-profile-direct`；
  - `proxy:'http://127.0.0.1:7890'` → 两者都在，`--user-data-dir` 落 `search-profile-proxy`，
    且状态文件里 `proxy` 字段等于同一值；
  - `headless` 缺省 → 不加 `--headless`（有头窗口，供人工过验证码）。
- 全量 `npm test`：**1559 passed / 15 skipped**，零回归。

## 1.20.0-rc.5 (2026-11-30)

**`buildLaunchArgs` 获得受控的 `proxy` 形参（实例池挂代理的那一半）。**

### 新增

- `buildLaunchArgs({ proxy? })`：非空时注入
  `--proxy-server=<proxy>` + `--proxy-bypass-list=<-loopback>;127.0.0.1;localhost;[::1];172.16.0.0/12;10.0.0.0/8;*.local`，
  位置在 `--headless=new` 之前（与 `runtime/ego-linux/src/chrome.mjs:858-859` 同序）。
- 新导出 `PROXY_BYPASS_LIST` 常量。bypass 串是两条通道（quickSearch / ego-linux）的**唯一真源**，
  单测直接从 `chrome.mjs` 里抠出来逐字符比对——抄两份常量迟早漂。
- `proxy` 缺省 / 空串 / 纯空白 = 直连，一个 `--proxy-*` flag 都不加；首尾空白自动 trim。

### 安全（本 rc 顺手堵的一个洞）

- **`BLOCKED_ARGS` 补上 `--proxy-bypass-list`**。原来只挡 `--proxy-server`，于是用户能在
  `chromeArgs` 里塞 `--proxy-bypass-list=*` ——那会让**所有**流量（含本地服务）走代理，
  直接绕过受控 bypass 列表。`src/config.ts` 的 `CHROME_BLOCKED` 早就挡了这条，launcher 这边漏了。
  `proxy` 形参**不是**解除 `BLOCKED_ARGS`：用户 argparse 里写的 `--proxy-server` 依旧被过滤。

### 验证

- 新增 `tests/launcher-proxy.test.ts` 6 条：bypass 串与 `chrome.mjs:859` 逐字符一致；注入顺序；
  直连三态（缺省/空/空白）；trim；用户偷塞的 `--proxy-server`/`--proxy-bypass-list` 都被过滤；
  不传 proxy 时既有安全边界不变。
- 既有 `cdp-launcher` / `config` 96 条回归全绿；全量 `npm test`：**1556 passed / 15 skipped**。

## 1.20.0-rc.4 (2026-11-30)

**池状态视图：`quickSearchChromeStatus()` 返回 `slots[]`。**

### 变更

- `quickSearchChromeStatus()` → `{ running, slots: QuickSearchSlotStatus[] }`。
  每槽带 `key / running / pid / port / profileDir / proxy / headless`。
- `running` 保留但语义明确为「**任一**槽在跑」（1.18.0 的调用方只拿它判断要不要收拾）；
  空池 = `{ running: false, slots: [] }`，死掉的槽不会出现在列表里。
- 新导出类型 `QuickSearchSlotStatus` / `QuickSearchPoolStatus`。
  三态 `state: 'headless' | 'headed-takeover' | 'stopped'` 留给 1B 的接管通道（rc.9）。

### 验证

- 新增 3 条用例（合计 19 条）：空池 `slots: []`；两槽各带 key/proxy/headless 且 pid/port/profileDir 齐全；
  进程死掉后该槽从列表消失（`running` 回 false）。
- 全量 `npm test`：**1550 passed / 15 skipped**，零回归。

## 1.20.0-rc.3 (2026-11-30)

**按槽关闭 + 全关（插件卸载路径）。**

### 新增

- `shutdownQuickSearchChrome(stateDir?, slotKey?)`：**不带 slotKey 仍只关 `direct`**，
  保持 1.18.0 语义（老调用方不该因为池化上线就顺手杀掉另一个出口的实例）。
- `shutdownAllQuickSearchChrome(stateDir?)`（新导出）：插件卸载 / DSH 退出用。两遍扫——
  ① 内存池里的槽（有 child handle，直接 kill）；② 磁盘上残留的 `search-chrome-*.json`
  （上一个宿主进程被强杀留下的孤儿 Chrome）。

### 安全

- **不再凭 pid 硬杀**：pid 会被系统回收，那个号现在可能属于用户的编辑器。清理磁盘残留时要求
  「pid 活」**且**「该记录的 CDP 端点真的应答」两条同时成立——后者是唯一能证明「这个 pid 现在
  跑的还是我们那个 Chrome」的手段。证明不了就只删状态文件、不动进程（宁可留一个孤儿窗口，
  也不误杀无辜进程）。

### 验证

- 新增 4 条用例（合计 16 条）：指定 slotKey 只关该槽（另一槽进程都不动）；不带 slotKey 只关
  `direct`；全关同时收掉内存槽与磁盘孤儿（`engine:<id>` 键）；**pid 被回收保护**
  ——端点不应答时进程存活、记录删除。
- 全量 `npm test`：**1547 passed / 15 skipped**，零回归。

## 1.20.0-rc.2 (2026-11-30)

**空闲自毁按槽计时（行为验证 rc）。**

`armIdleTimer(slot, ms)` 已在 rc.1 随 Map 化落地（单例计时器无处安放），本 rc 交付的是
**可验证的行为**：两槽各带自己的 keepAlive，先到期的只关自己。

### 验证

- 新增 2 条用例（`tests/search-chrome-pool.test.ts`，合计 12 条）：
  - `direct` keepAlive 150ms / `proxy` 5000ms → `direct` 状态文件从**该槽自己的 stateDir**
    消失、替身 pid 死亡；`proxy` 文件与进程都还在。
    这条同时是 rc.1「计时器删错目录」修复的回归守卫：若退回默认目录删文件，临时目录里的
    文件会残留，用例立刻红。
  - `keepAliveMs <= 0` → 不自动关。
- 全量 `npm test`：**1543 passed / 15 skipped**（rc.1 的 1541 + 新增 2），零回归。

## 1.20.0-rc.1 (2026-11-30)

**快速搜索 Chrome 从单例改实例池（地基）。**

`--proxy-server` 是进程级启动参数，国内引擎（必须直连）与外网引擎（必须代理）
无法共存于一个 Chrome，所以 1.20.0 按**出口**分槽。本 rc 只落地池的骨架，
行为与 1.18.0 等价（默认全落 `direct` 槽）。

### 新增 / 变更

- `ChromeSlotKey = 'direct' | 'proxy' | \`engine:${string}\``（粒度锁死，不按 purpose 造槽）。
- `Slot` 接口 + `slots: Map<ChromeSlotKey, Slot>` 取代模块级单例 `current`。
- **按槽路径隔离**：`search-chrome-<key>.json` / `search-profile-<key>`，`sanitize()` 只留
  `[a-z0-9_-]`，`engine:BRAVE/x` → `engine-brave-x`（防路径穿越，也防两实例争同一 profile 锁）。
- `ensureQuickSearchChrome({ slotKey?, proxy? })`：缺省 `slotKey:'direct'`。
- **复用校验多一条 `record.proxy === options.proxy`**：代理变了即使实例还活着也杀旧建新
  （拿旧代理跑新出口查询是静默错误）。`Record` 落盘 `proxy` 字段，缺字段的老状态文件视为直连。
- 空闲自毁按槽计时（`armIdleTimer(slot, ms)`），并且计时器现在用**该槽自己的 stateDir**
  （1.18.0 里 override stateDir 时计时器会去默认目录删文件）。
- `watchDevtoolsUrl` 接 `child.once('error')`：spawn 失败（chromePath 写错/无执行权限）
  以前会白等 20s 再报「超时」，现在立刻报 `failed to spawn: …`。

### 兼容

- `shutdownQuickSearchChrome(stateDir)` 签名与语义不变，只针对 `direct` 槽（1.18.0 只有这一个）。
- `quickSearchChromeStatus()` 返回形状不变（读 `direct` 槽）；`slots` 数组在 rc.4 落地。
- 升级后旧 `search-chrome.json` / `search-profile` 不再被使用；上一个版本遗留的 quick-search
  Chrome 不会被本版本接管（它自带 90s 空闲自毁；若进程残留，手工结束即可）。

### 验证

- `publishConfig.tag` = `next`（仓库 `tests/manifest.test.ts` 的 dist-tag 守卫只认
  `latest|next|dsh-x.y.z`，`rc` 会被它判为「typo tag」。计划里写的「tag 置 rc」与这条守卫冲突，
  以守卫为准：`next` 同样是 prerelease 通道，且不碰 `latest`）。
- 新增 `tests/search-chrome-pool.test.ts` 10 条：`sanitize` 三例、按槽路径两例、
  复用判据四例（含「代理变了不复用」「direct 记录不被 proxy 槽认领」）、shutdown 兼容一例。
- 全量 `npm test`：**1541 passed / 15 skipped**（基线 1531 + 新增 10），零回归。
- `tsc -p tsconfig.json --noEmit` 零新增错误（仓内既有的
  `tests/quicksearch-e2e.test.ts` TS7016 跨仓无 d.ts 与本 rc 无关，已核对）。

## 1.19.0 (2026-06-21)

**第五类连接通道：obscura（受管无头 CDP 引擎）。**

### 新增

- **`kind: 'obscura'` 连接行**：原生跨平台无头 CDP 服务器（本机实测 0.2.7 / `Chrome/145.0.0.0`），**渲染 JS**，所以 `bcdp_*` 可用度接近 Chrome。设置面板新增「添加 obscura（受管）」，单例（一台机器一条）。
- **托管生命周期**（`src/cdp/launcher.ts`）：`discoverObscuraBinary` / `buildObscuraServeArgs` / `launchObscuraServe`。单例 record 复用、与受管 Chrome / Lightpanda 互斥、`--workers 1` 恒在、`--allow-private-network` 恒在（引擎默认阻断回环，不传则本地页面全不可达）、`--ready-file` 用系统临时目录的**原生**路径（`/tmp/...` 实测 os error 3）。
- **`src/obscura/session.ts`**：全程**一条** ws。obscura 浏览器状态是 per-websocket 的（A 写的 cookie B 读不到；B 按 A 的 targetId attach = `Target not found`；编号从 `page-1` 重来），所以断线即清空 target 表、按需在 2s 后重拨。`createTarget` 只传 `about:blank`（传真实 URL 实测出现过 20s 超时），导航一律走 `Page.navigate`。
- **`src/obscura/tools.ts`**：21 个工具的 CDP 翻译层（navigate / snapshot / page_info / read_element / js / script / click / fill / key / hover / select / check / scroll / screenshot / tab / wait / http / space / status / help / doctor）。不支持的 10 类（upload / download / dialog / captcha / wait_for_human / auth_flush / login_import / drag / cdp / jev_*）显式报错，**不回退 ego 路径**。
- **`src/runtime/obscura-runtime.ts`**：`injectsEndpoint: false` + `exec` 通道 + `egoRuntime: false`。这一条是整套方案的地基：注入端点 = 每次调用一个新连接 = 每次都换白板浏览器。
- **union-search 联动**：`detectDomesticBotWall` 增加 `<title>` 判据（百度安全验证中间页挂到非 bcebos 域名时只有标题可判），配套 5 条回归用例。

### 已知限制（写进文档与错误文案，不假装能做）

- 无窗口 → 验证码无法人工解决，请切有头通道。
- cookie 只在 serve **进程重启后**从 `--storage-dir` 恢复；同进程内换连接不共享。
- 观察窗 screencast 是 activity-driven：页面静止时几乎不出帧，不是卡死。
- 二进制不打包、不下载（GPL 成分），只探测本地已装。

### 验证

- 插件单测 1529 passed / 15 skipped（基线 1491）；新增 38 条：launcher 发现/argv、session 重连清表、runtime 能力位、工具面封口、真机端到端（无二进制时自动跳过）。
- union-search 270/270；`tsc host/client` 无输出。

## 1.18.0 (2026-11-30)

**快速搜索专用 Chrome（`quickSearch` flag）—— 补上 ego-cli 通道缺失的那条连接通路。**

### 问题（真机事故定位）

browser-fetch 的架构前提是「存在一个可 CDP 连接的浏览器」，而 **ego-cli 通道
（1.16+ 默认激活）不暴露 CDP、不写 browser.json**。结果是所有 `*_browser` 搜索引擎
在 ego-cli 下必然报 `no-browser`——与风控无关，是**通道不可达**。
此前 3171 那个 Chrome 恰好一直活着，把这个问题掩盖了整整一天。

**实测证伪「ego-cli 能力不足」**：`bcdp_js` 在真实百度 SERP 上取到
`count:10 / len:1,092,918 / mu 属性 / 零验证码`——ego-cli 完全够用，
缺的是连接层通路，不是能力。

### 新增

- **`src/search-chrome.ts`**：快速搜索专用 Chrome。
  - **独立 profile**（`<stateDir>/search-profile`）+ 独立状态文件，**不碰单例槽位**
    （`launchLocalBrowser` 会替换用户正在用的受管浏览器，这里刻意不复用）。
  - 端口 0 由系统分配，从 stderr 的 `DevTools listening on ws://...` 读回。
  - 空闲 90s 自毁（`keepAliveMs` 可调，0 = 不自动关）。
  - 单飞幂等：同一时刻只起一个，并发复用；pid 活 ≠ CDP 活，还要 `/json/version` 应答才算。
- **`FetchRenderedRequest.quickSearch`**：端点不可达时按 flag 拉起临时 Chrome。
  默认 `false`——不主动起进程。
- `quickSearchOptions`：`chromePath` / `chromeArgs` / `headless` / `keepAliveMs`。
- `runtime` 如实区分：quickSearch 起的临时 Chrome 报自己的 profile/pid/port。

### 刻意的取舍

临时 Chrome **不带用户登录态**（独立 profile）。搜索 SERP 不需要登录，且避免把自动化
指纹挂到用户账号上；需要登录态的抓取仍走 ego-LITE 通道（同时存在时）。

### 真机验证

```
RUN_QUICKSEARCH_SMOKE=1 vitest run tests/quicksearch-smoke.test.ts
elapsed: 2.4-4.2s | statusCode 200 | htmlBytes 1.4MB
c-container: 11-13 个 | humanCheck false | 独立 search-profile
```
全量 1491 passed（+1 smoke，默认 skip，需环境变量开启）。

## 1.17.0 (2026-11-30)

**正式版收口：运行时身份披露（缺陷 #6#7 —— 「弹的到底是不是 ego」之争的根治）。**

- `FetchRenderedOk.runtime?: {kind:'ego-lite', profileDir, pid, port}`——每次成功返回都带驱动者身份。
- `bcdp_doctor` 增 `runtime identity:` 行：明示 bcdp 驱动的是 ego-LITE（系统 Chrome --class=ego-lite-linux），**不是**用户的 ego app；LITE 进程 pid/port/profile 存活状态。
- README/浏览器文档增「双运行时身份」节：ego app（space 按钮 UI）与 ego-LITE（原生 Chrome UI）对照表 + cookie 两本账说明。
- 文案纠偏（R7）：wait_for_human 描述与 4 处面板文案，"agent browser window"→"ego-LITE 窗口（无 space 按钮的原生 Chrome，非 ego app）"。
- schema 天花板闸维持 ≤24,094：描述措辞压缩以保闸。
- 测试 +2（runtime 字段/错误路径不带），全量 1491 passed。

rc.1 humanCheck 上浮 + rc.2 headers 白名单 + rc.3 trace 环形日志一并随正式版。

## 1.17.0-rc.3 (2026-11-30)

**browser-fetch trace 环形日志（缺陷 #5：可观测性为零）。**

- `FetchRenderedRequest.trace?: boolean`，**默认 false = 零写盘**。
- 开启时每次调用（成功/失败都记）追加一行 JSON 到 `<egoStateDir>/browser-fetch.log`：{ts,port,pid,targetId,url,statusCode,bytes,ms,humanCheck,errorCode?}。
- 环形 200 条（TRACE_MAX_LINES），最旧被挤出；URL 截 500 字符。
- 修复点：成功路径也要过 finish()（首版只记了失败）；tracing 任何错误不反噬 fetch 本身。
- 测试 +3（关=零写盘间接断言/205 次调用封顶 200+末行验证/失败行带 errorCode），全量 1489 passed。

## 1.17.0-rc.2 (2026-11-30)

**browser-fetch headers 白名单（缺陷 #4：请求特征裸奔的最小口子）。**

- `FetchRenderedRequest` 增可选 `headers?: Record<string,string>`。
- 白名单：referer / user-agent / accept-language；其余键静默丢弃。
- `cookie` 键**整体拒绝**（bad-request），且发生在端点解析/target 创建之前——transport 永远不写登录态。
- 非 cookie 校验在 fetchOnce 内 attach 后 `Network.setExtraHTTPHeaders` 下发；不传不下发。
- 测试 +4（白名单达卡/丢弃/cookie 拒/不传不下发），全量 1486 passed。

## 1.17.0-rc.1 (2026-11-30)

**browser-fetch humanCheck 上浮（缺陷 #2，配合 #1 验证码可介入的第一半）。**

- `FetchRenderedOk` 增可选 `humanCheck?: {detected, kind}`（kind: recaptcha|hcaptcha|turnstile|cloudflare|captcha|null）。
- 探测复用 `captcha.ts` 的 `HUMAN_CHECK_PROBE`，与 outerHTML 同一次 `Runtime.evaluate` 批量往返——零新增延迟。
- 旧形态（裸字符串 payload）降级为 `{detected:false, kind:null}`，不 crash；字段可选，union-search ≥0.13.0 老 consumer 无感。
- timeout / 空 DOM 短路，失败路径不探测。
- 测试 +4（验证码壳/正常页/短路/legacy 形态），全量 1482 passed。

## 1.16.0-rc.2 (2026-11-29)

**观察窗帧管道静默停摆：自愈 + 陈旧帧诚实标识（实测停摆 66 分钟）。**

起因：右侧「CDP 浏览器」观察窗长期显示一张旧画面（停在已销毁的 tab 上，与 agent 实际页面不一致），而 `bcdp_doctor` 同时报告 `isRunning()` 为真、`frames=0`、`last frame 3972414ms ago`（66 分钟）。即"在跑但一帧不出"，且用户无从判断画面是旧的。

- **根因（三个缺陷叠加）**
  - `CliFramePoller.tick()` 只有 `inFlight` 布尔守卫、**capture 无超时**：一次永不 settle 的 capture 会把守卫永久钉住，此后每次 tick 静默早退，`isRunning()` 仍 true。
  - 早退分支**不记任何计数/原因**，所以 doctor 里只能看到结果（无帧），看不到原因。
  - `stop()` 不复位 `inFlight`，`start()` 在 `timer !== null` 时直接 no-op ⇒ 改配置或手动重启都救不活，只能重载插件。
- **fix(自愈)**：新增 `captureTimeoutMs`（默认 `intervalMs × 3`，即 9s）——capture 走 `Promise.race`，超时按失败处理并照常复位守卫；新增 `isWedged()` + `forceReset()` 看门狗，tick 开头先自检，`start()` 对已楔死实例强制重启；`stop()` 复位 `inFlight`/`lastOkAt`。
- **fix(不黑屏)**：保留既有静默降级（抓帧失败保留上一帧），**不清画面**——只补标识。
- **feat(陈旧标识)**：host 侧帧事件新增 `staleAfterMs`（= 2×interval，服务端驱动阈值）；面板主视图新增陈旧角标（`dsh-ego-stalepill`），超阈值显示「画面未更新 · 已停更 N 分钟」+「重连」按钮（重建 EventSource，同时触发看门狗复位）。**恢复出帧后角标自动消失**。
- **feat(可观测)**：`bcdp_doctor` 新增 `poller health:` 行 —— `attempts/ok`、`skip{in-flight,busy,no-space}`、`timeout`、`no-sentinel`、`watchdog`、`last=<reason>`，并标 `STALE`/`fresh`。至此"在跑但不出帧"能被一句话读出原因。