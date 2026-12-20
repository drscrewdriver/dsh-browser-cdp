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

