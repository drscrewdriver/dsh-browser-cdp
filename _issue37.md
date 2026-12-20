## 环境
- DSH 桌面端（Electron），Windows 11，150% 缩放
- `dsh-browser-cdp` **1.29.0**（当前 npm 最新），后端 `cdp`，lazy 注入
- 界面中文；对象是浮动观察窗（FAB + `#dsh-ego-panel`），不是侧栏变体

## 现象
1. **悬浮窗尺寸不可调**：面板固定 `width:408px; max-height:78vh`，界面上看不到任何缩放把手，也没有面板尺寸选项。`尺寸预设 / 最大化 / 尺寸同步` 实际改的是被观察的真实浏览器窗口（这点本身容易误解，但不一定是 bug）。
2. **动作条渲染不完整**：9 个控件挤在 408px 一行里，中文按钮可以被压缩成「一字一列」的竖排，整条动作栏比实时画面还高，实时画面被挤得只剩很小一块。
3. **顶栏标题重复且截断**：左侧静态标题永远是「CDP 浏…」；右侧同时常显一个「CDP 浏览器 · 实时」药丸。真正想显示的当前页标题不会出现在标题位。
4. 补充：`尺寸预设` 那一行 `display:inline-flex` 覆盖了 `[hidden]`，即使初始 `hidden=true` 也永远可见（上游既有行为，我的补丁没有改它）。

## 复现
1. 起一个 agent 浏览器会话，点 FAB 打开悬浮观察窗（默认宽度即可）；
2. 看顶部动作条与标题栏，1–3 都能复现。中文环境尤其明显。

## 定位（1.29.0 `lib/client.js`）
- `:2585` `.dsh-ego-livebadge` 只有 `display:flex`，缺 `flex-wrap`；CJK 可逐字换行 → 每个按钮的 `min-content` 只有 1 个字宽。
- `:2601` `.dsh-ego-back` 没有 `white-space:nowrap` / `flex:none`，允许被压缩。
- `:2440` `#dsh-ego-panel` 固定 `width:408px`，没有任何 resize 把手。
- `:4815` `setTitle` 用 `titleEl.querySelector("span:last-child")` 取标题；`#dsh-ego-head` 的最后一个子元素其实是 `#dsh-ego-action` 药丸（`:4719`），而药丸的内联 `display:inline-flex` 覆盖了 `[hidden]`，于是药丸常显、真标题永远静态并被 ellipsis 截断。
- `:5950` `snapPanelToFab` 用常量 `PANEL_W = 408` 做视口钳制，面板真实宽度变了以后会被错误吸附。

## 建议修法（本地按此热修验证过）
- 动作条：`flex-wrap:wrap; row-gap:6px`，子项 `flex:none`，按钮 `white-space:nowrap`；
- 面板：`min-width:340px; min-height:240px`，加右 / 底 / 右下角三枚 resize 把手，尺寸写 `localStorage`，重开面板后恢复；
- 标题：给真标题 span 加 `id`，`setTitle` 按 id 定位；动作药丸改用 `style.display` 控制显隐（不要只切 `hidden`）；
- 吸附：改用 `panel.offsetWidth` 代替常量。

需要的话我可以直接提 PR。补丁是按「每组替换必须恰好命中 1 次」做的，`client.js` 版本不同会整体失败，不会写坏文件。
