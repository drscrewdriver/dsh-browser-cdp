window.__ModuleLoader__.load({ id: "dsh-browser-cdp", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
//#region rolldown:runtime
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));

//#endregion
let react = require("react");
react = __toESM(react);
let react_jsx_runtime = require("react/jsx-runtime");
react_jsx_runtime = __toESM(react_jsx_runtime);

//#region src/client/obscura-locale.ts
/**
* src/client/obscura-locale.ts — the obscura channel's panel copy.
*
* Kept in its OWN module instead of inline in src/client/index.ts for a
* structural reason: the locale ratchet (tests/locale-guard.test.ts) counts
* hard-coded CJK literals per client file and only lets that number shrink, so
* a new zh string inline in index.ts turns the guard red. A file whose name
* carries `locale` is the guard's own definition of "this IS the dictionary".
*
* Both languages live together here so a key can never exist in one and not the
* other — the parity test reads them as one object.
*/
/** Singleton default label for an obscura row (mirrors host OBSCURA_LABEL). */
const OBSCURA_LABEL = "Obscura（受管）";
const OBSCURA_COPY_EN = {
	linksAddObscura: "Add obscura (managed)",
	linksAddObscuraExists: "The obscura link already exists — local-only, one per machine",
	linksObscuraPathHint: "obscura.exe path — empty = auto-detect (PATH → Program Files\\opt → %LOCALAPPDATA%)",
	linksObscuraStorageHint: "cookie profile dir — empty = <stateDir>/obscura-profile (persists across serve restarts only)",
	linksObscuraStealth: "stealth",
	badgeObscuraHeadless: "OS · headless"
};
const OBSCURA_COPY_ZH = {
	linksAddObscura: "添加 obscura（受管）",
	linksAddObscuraExists: "obscura 连接已存在——仅限本机，一台机器只允许一条",
	linksObscuraPathHint: "obscura.exe 路径——留空 = 自动检测（PATH → Program Files\\opt → %LOCALAPPDATA%）",
	linksObscuraStorageHint: "cookie 落盘目录——留空 = <stateDir>/obscura-profile（仅跨 serve 重启持久）",
	linksObscuraStealth: "stealth",
	badgeObscuraHeadless: "OS·无头"
};

//#endregion
//#region src/client/moli-locale.ts
/**
* src/client/moli-locale.ts — the Moli channel's panel copy.
*
* Same reason as `obscura-locale.ts`: the locale ratchet
* (tests/locale-guard.test.ts) counts hard-coded CJK literals per client file
* and only lets that number shrink, so a new zh string inline in
* `src/client/index.ts` turns the guard red. A file whose name carries `locale`
* is the guard's own definition of "this IS the dictionary".
*
* Both languages live together here so a key can never exist in one and not the
* other — the parity test reads them as one object.
*/
/** Singleton default label for a moli row (mirrors host MOLI_LABEL). */
const MOLI_LABEL = "Moli（受管）";
const MOLI_COPY_EN = {
	linksAddMoli: "Add Moli (managed)",
	linksAddMoliExists: "The Moli link already exists — local-only, one per machine",
	linksMoliPathHint: "moli.exe path — empty = auto-detect (PATH → %LOCALAPPDATA%\\Programs\\moli → Program Files)",
	linksMoliStorageHint: "profile dir (cookies/IndexedDB) — empty = <stateDir>/moli-profile; without one Moli stores in %TEMP%",
	linksMoliLayout: "layout",
	linksMoliLayoutHint: "mock = no layout/paint: screenshot, screencast and coordinate clicks answer -32000. lazy = layout on demand (recommended for pixel work). realtime = keep layout live (experimental).",
	linksMoliLayoutMock: "mock",
	linksMoliLayoutLazy: "lazy",
	linksMoliLayoutRealtime: "realtime",
	badgeMoli: "MOLI·headless",
	linksMoliNoDownload: "probe only — install moli yourself (the plugin never runs its curl | sh installer)"
};
const MOLI_COPY_ZH = {
	linksAddMoli: "添加 Moli（受管）",
	linksAddMoliExists: "Moli 连接已存在——仅限本机，一台机器只允许一条",
	linksMoliPathHint: "moli.exe 路径——留空 = 自动检测（PATH → %LOCALAPPDATA%\\Programs\\moli → Program Files）",
	linksMoliStorageHint: "profile 目录（cookie/IndexedDB）——留空 = <stateDir>/moli-profile；不传会落到 %TEMP%",
	linksMoliLayout: "布局",
	linksMoliLayoutHint: "mock = 无布局/不渲染：截图、截屏、坐标点击一律返回 -32000。lazy = 按需布局（要像素能力就选它）。realtime = 保持布局常开（实验性）。",
	linksMoliLayoutMock: "mock",
	linksMoliLayoutLazy: "lazy",
	linksMoliLayoutRealtime: "realtime",
	badgeMoli: "MOLI·无头",
	linksMoliNoDownload: "只探测不代下载——moli 由你自行安装（插件不会替你跑 curl | sh）"
};

//#endregion
//#region src/client/fam-links.ts
/**
* Pure link-sequence operations behind the settings card's 连接目标 editor.
*
* The client bundle cannot reach `src/cdp-targets.ts` (its import graph drags
* node-side modules into the browser build), so the small rules the card needs
* live here — deliberately the SAME rules the host enforces on read
* (`sanitizeLinks`/`coerceLink`): ego-cli singleton, MAX cap, unusable-row
* rejection. The card writes the WHOLE `links` array in one `scope.set`
* (row-level volatile writes don't exist), which BYPASSES the host's
* `upsertLink` rejections — these prechecks are therefore the only guard, and
* the tests pin them to the host semantics.
*
* Two hard invariants (see plan `compat-0.2.0-dsh-browser-cdp` / findings
* Agent C §3):
* - a stored row's keys are all optional at runtime; edits must spread the
*   original row (`{...row, ...patch}`) so probe state survives — a rebuilt
*   thin row loses badges, and a bad `probeStatus` enum gets the WHOLE write
*   rejected by the settings layer;
* - a cdp row with an empty/invalid endpoint is silently dropped by the host's
*   `coerceLink` on next resolve — the card must refuse to persist one.
*
* No react import: this module is unit-tested directly under vitest's node
* environment (the client entry's `require('react')` makes index.ts
* un-importable there).
*/
/** Hard ceiling on the sequence length — mirrors host `MAX_TARGETS`. */
const MAX_LINKS = 32;
/** Local ego CLI singleton default label — mirrors host `EGO_CLI_LABEL`. */
const EGO_CLI_LABEL = "本机 ego CLI";
/** Lightpanda managed-serve singleton default label — mirrors host `LP_LABEL`. */
const LP_LABEL = "Lightpanda（受管）";
/** Tabbit CLI singleton default label — mirrors host `TABBIT_CLI_LABEL`. */
const TABBIT_CLI_LABEL = "Tabbit 浏览器";
/** Fresh id, same shape as the host `newTargetId()` (uuid, `t-` fallback). */
function newLinkId() {
	const cryptoObj = globalThis.crypto;
	if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
	return `t-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}
/**
* The card-side gate for persisting a cdp endpoint: non-empty and explicitly
* scheme-qualified. Anything else would pass the settings write and then be
* dropped by the host's `coerceLink` on the next resolve — invisible loss.
*/
function isValidEndpoint(value) {
	if (typeof value !== "string") return false;
	const v = value.trim();
	if (v === "") return false;
	return /^(https?|wss?):\/\//i.test(v);
}
function trimmed(value) {
	return typeof value === "string" ? value.trim() : "";
}
/** Full-field cdp row: probe five-piece defaults so the write passes the union. */
function buildCdpRow(input) {
	const endpoint = trimmed(input.endpoint);
	return {
		kind: "cdp",
		id: newLinkId(),
		label: trimmed(input.label) || endpoint,
		endpoint,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/** Full-field ego-cli row (`cliPath` '' = host auto-resolve chain). */
function buildCliRow(input) {
	const cliPath = trimmed(input.cliPath);
	return {
		kind: "ego-cli",
		id: newLinkId(),
		label: trimmed(input.label) || cliPath || EGO_CLI_LABEL,
		cliPath,
		useSdkPath: true,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/** Full-field lightpanda row (`servePath` '' = host auto-resolve chain). */
function buildLpRow(input) {
	const servePath = trimmed(input.servePath);
	return {
		kind: "lightpanda",
		id: newLinkId(),
		label: trimmed(input.label) || LP_LABEL,
		servePath,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/** Second ego-cli anywhere in the array would be silently dropped on read. */
function hasCliLink(links) {
	return links.some(function(row) {
		return row.kind === "ego-cli";
	});
}
/** Second lightpanda anywhere in the array would be silently dropped on read. */
function hasLpLink(links) {
	return links.some(function(row) {
		return row.kind === "lightpanda";
	});
}
/** Second tabbit-cli anywhere in the array would be silently dropped on read. */
function hasTabbitLink(links) {
	return links.some(function(row) {
		return row.kind === "tabbit-cli";
	});
}
/** Full-field tabbit-cli row (`cliPath` '' = host auto-resolve chain). */
function buildTabbitRow(input) {
	const cliPath = trimmed(input.cliPath);
	return {
		kind: "tabbit-cli",
		id: newLinkId(),
		label: trimmed(input.label) || cliPath || TABBIT_CLI_LABEL,
		cliPath,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/**
* Full-field obscura row (`servePath` / `storageDir` '' = host auto-resolve). A
* second row anywhere in the array would be dropped on read, so the card must
* refuse it (see `addRow`).
*/
function buildObscuraRow(input) {
	const servePath = trimmed(input.servePath);
	return {
		kind: "obscura",
		id: newLinkId(),
		label: trimmed(input.label) || servePath || OBSCURA_LABEL,
		servePath,
		storageDir: trimmed(input.storageDir),
		stealth: input.stealth !== false,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/**
* Full-field moli row (`servePath` / `storageDir` '' = host auto-resolve).
* `layout` defaults to mock, which is Moli's own serve default — the row starts
* honest (no screenshot/screencast) rather than promising pixels it cannot draw.
* A second row anywhere in the array would be dropped on read, so the card must
* refuse it (see `addRow`).
*/
function buildMoliRow(input) {
	const servePath = trimmed(input.servePath);
	const layout = input.layout === "lazy" || input.layout === "realtime" ? input.layout : "mock";
	return {
		kind: "moli",
		id: newLinkId(),
		label: trimmed(input.label) || servePath || MOLI_LABEL,
		servePath,
		storageDir: trimmed(input.storageDir),
		layout,
		enabled: true,
		note: "",
		probeStatus: "unknown",
		probeLatencyMs: 0,
		probeError: "",
		probeCode: "",
		probeAt: 0
	};
}
/** Second obscura anywhere in the array would be silently dropped on read. */
function hasObscuraLink(links) {
	return links.some(function(row) {
		return row.kind === "obscura";
	});
}
/** Second moli anywhere in the array would be silently dropped on read. */
function hasMoliLink(links) {
	return links.some(function(row) {
		return row.kind === "moli";
	});
}
function isFull(links) {
	return links.length >= MAX_LINKS;
}
/**
* Append a pre-built row behind the host's structured rejections: the card
* bypasses `upsertLink`, so the singleton and cap checks here are the only
* guard before the write.
*/
function addRow(links, row) {
	if (row.kind === "ego-cli" && hasCliLink(links)) return {
		links,
		code: "ego-cli-already-exists"
	};
	if (row.kind === "lightpanda" && hasLpLink(links)) return {
		links,
		code: "lightpanda-already-exists"
	};
	if (row.kind === "tabbit-cli" && hasTabbitLink(links)) return {
		links,
		code: "tabbit-cli-already-exists"
	};
	if (row.kind === "obscura" && hasObscuraLink(links)) return {
		links,
		code: "obscura-already-exists"
	};
	if (row.kind === "moli" && hasMoliLink(links)) return {
		links,
		code: "moli-already-exists"
	};
	if (links.length >= MAX_LINKS) return {
		links,
		code: "link-limit-reached"
	};
	if (row.kind === "cdp" && !isValidEndpoint(row.endpoint)) return {
		links,
		code: "unusable-row"
	};
	return { links: links.concat([row]) };
}
/**
* Patch one row by id, spreading the ORIGINAL row so probe state and any
* field the patch omits survive verbatim. Unknown id → array returned
* unchanged (new reference only if the map ran; callers treat it as no-op).
*/
function updateRow(links, id, patch) {
	return links.map(function(row) {
		return row.id === id ? Object.assign({}, row, patch) : row;
	});
}
/**
* Filter one row out. Returns the removed row so the caller can clear
* `activeTargetId` when it was the activated one (clear, never advance —
* re-pointing every bcdp_* call at another browser is the host's job to
* refuse, not the card's to decide).
*/
function removeRow(links, id) {
	const removed = links.find(function(row) {
		return row.id === id;
	});
	return {
		links: links.filter(function(row) {
			return row.id !== id;
		}),
		removed
	};
}
/** ±1 neighbour swap; out-of-range leaves the order untouched. */
function moveRow(links, id, delta) {
	const index = links.findIndex(function(row) {
		return row.id === id;
	});
	const target = index + delta;
	if (index < 0 || target < 0 || target >= links.length) return links;
	const next = links.slice();
	const tmp = next[index];
	next[index] = next[target];
	next[target] = tmp;
	return next;
}
/** Write one probe outcome back into its row (spread-safe, full fields kept). */
function applyProbe(links, id, outcome, at) {
	return updateRow(links, id, {
		probeStatus: outcome.ok ? "ok" : "error",
		probeLatencyMs: typeof outcome.latencyMs === "number" ? outcome.latencyMs : 0,
		probeError: outcome.ok ? "" : outcome.message || "",
		probeCode: outcome.ok ? "" : outcome.code || "",
		probeAt: at,
		...outcome.engine === void 0 ? {} : { probeEngine: outcome.engine }
	});
}

//#endregion
//#region src/client/fab-pos.ts
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const isFin = (v) => typeof v === "number" && Number.isFinite(v);
/** 除法结果的归一化兜底：±Infinity 夹到 1/0，NaN 视为无效。 */
const divClamp = (px, vpSize) => {
	const q = px / vpSize;
	if (q === Infinity) return 1;
	if (q === -Infinity) return 0;
	if (!Number.isFinite(q)) return null;
	return clamp01(q);
};
/**
* 读入 localStorage 存量形状并归一为比例态：
* - {fx,fy} 均有限 → 夹回 [0,1] 直用；
* - 否则 {x,y} 均有限（旧像素格式）→ 按当前视口除法换算（±Infinity 夹 1/0，NaN 拒）；
* - 其余（非对象/数组/字段缺失/脏值）→ null，由调用方走默认位。
*/
function normalizeStored(raw, vp) {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
	const r = raw;
	if (isFin(r.fx) && isFin(r.fy)) return {
		fx: clamp01(r.fx),
		fy: clamp01(r.fy)
	};
	if (!isFin(r.x) || !isFin(r.y)) return null;
	const fx = divClamp(r.x, vp.vw);
	const fy = divClamp(r.y, vp.vh);
	if (fx === null || fy === null) return null;
	return {
		fx,
		fy
	};
}
/** 像素 → 比例，4 位小数舍入；像素本身可为 clamp 后越内值（先夹再存）。 */
function toRatio(pos, vp) {
	const fx = divClamp(pos.x, vp.vw);
	const fy = divClamp(pos.y, vp.vh);
	return {
		fx: fx === null ? 0 : fx,
		fy: fy === null ? 0 : fy
	};
}
/** 比例 → 像素（不做 clamp——落位后由接线层既有 clamp 收边）。 */
function fromRatio(r, vp) {
	return {
		x: Math.round(clamp01(r.fx) * vp.vw),
		y: Math.round(clamp01(r.fy) * vp.vh)
	};
}

//#endregion
//#region src/client/fam-write.ts
const defaultSleep = (ms) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});
/**
* 提交一个字段写入，被拒（revision 冲突 / 瞬态故障）时有限次重试。
* @param scope - 任一条数据轨的 scope（`set` 同签名）。
* @param field - 顶层字段名。
* @param value - 要落的值。
* @param options - 预算与计时注入点。
* @returns 宿主最终是否接受了这次写入。
*/
function commitField(scope, field, value, options = {}) {
	const budget = Math.max(1, options.attempts ?? 3);
	const retryMs = options.retryMs ?? 300;
	const sleep = options.sleep ?? defaultSleep;
	let attempt = 0;
	const again = () => {
		attempt += 1;
		if (attempt >= budget) return Promise.resolve(false);
		return sleep(retryMs).then(once);
	};
	const once = () => Promise.resolve().then(() => scope.set(field, value)).then((ok) => ok === true ? true : again(), again);
	return once();
}

//#endregion
//#region src/client/proxy-locale.ts
/**
* src/client/proxy-locale.ts — 「Cookie 与代理」区块的词条（zh/en 双份）+ 纯函数。
*
* 为什么单独一个文件：本仓的 locale 守卫（`tests/locale-guard.test.ts`）对
* 客户端源码做硬编码中文棘轮，index.ts 里每一条中文字面量都计进基线。文件名含
* `locale` 即被守卫视为译文所在处，因此词条放这里既不抬高基线，也不丢词条。
*
* 纯函数也放这里，index.ts 只引用：面板从不自己做数组归一化，否则「用户填的」
* 「存进去的」「探测用的」会各自进化成三套规则。校验的**权威**仍是宿主
* `src/proxy-group.ts` 的 `parseProxy`（它还管判定端点与降级语义）；本文件的
* `normalizeProxyEntry` 只是它的客户端镜像 —— 客户端 bundle 不能 import host 半
* （会把 node:net / node:tls 拖进浏览器），但「面板随便存、探测时才报错」体验太差。
*/
const PROXY_COPY = {
	zh: {
		groupTitle: "Cookie 与代理",
		groupHint: "库在本机明文存放；代理组按用途选出口，选不到会显式降级。",
		plaintext: "⚠ Cookie 库为明文文件（POSIX 下 0600），只存本机、不进日志与工具输出。",
		modeLabel: "代理模式",
		modeAuto: "auto（能选就选，选不到降级直连并警告）",
		modeProxy: "proxy（必须有可用代理，否则失败）",
		modeDirect: "direct（永不挂代理）",
		groupLabel: "代理组（逐条添加，第一行是首选，失败往下一行回落）",
		groupHintInput: "例：127.0.0.1:30987、http://host:port、socks5://host:port —— 支持 HTTP CONNECT 与 SOCKS5；写 https:// 或 socks4:// 会明确报错。",
		firstRowHint: "第一行 = 浏览器档（union-search 的 *_browser 引擎）实际使用的出口；改顺序会改变它走哪条。",
		credHint: "带账号密码的 socks5 只能过探针：Chromium 的 --proxy-server 不支持认证，浏览器实际会连不上。",
		emptyList: "还没有代理项；空列表 = 按「代理模式」直接降级。",
		addPlaceholder: "输入一条，回车加入",
		addButton: "添加",
		removeLabel: "删除这一条",
		dragLabel: "拖动调整顺序",
		moveUpLabel: "上移一位",
		moveDownLabel: "下移一位",
		itemCount: "{n} 项",
		errScheme: "https:// 不是代理协议：用 http://host:port 或 socks5://host:port",
		errSocks4: "只支持 SOCKS5：socks4:// 用不了，改成 socks5://host:port",
		errHostPort: "缺端口：写成 host:port，例如 127.0.0.1:30987",
		errFormat: "不是合法地址：用 host:port 或 http://host:port",
		errDuplicate: "已经加过这一条了",
		errMax: "最多 {n} 条，先删一条再加",
		errWrite: "写入失败，宿主拒绝了这次修改",
		timeoutLabel: "探测超时（毫秒）",
		probeHint: "想看每个候选的出海/回国实测矩阵，调 bcdp_proxy op=probe（op=status 只读缓存、不联网）。",
		vaultHint: "库里的域与条数：bcdp_vault op=list；抓取/注入：op=capture / op=inject / op=bridge。"
	},
	en: {
		groupTitle: "Cookies & proxy",
		groupHint: "The vault is stored in clear text on this machine; the proxy group picks an egress per purpose and degrades explicitly when nothing works.",
		plaintext: "⚠ The cookie vault is a plain-text file (0600 on POSIX), local only — never logged, never returned by a tool.",
		modeLabel: "Proxy mode",
		modeAuto: "auto (use one when it works, else degrade to direct with a warning)",
		modeProxy: "proxy (a working proxy is mandatory, otherwise fail)",
		modeDirect: "direct (never use a proxy)",
		groupLabel: "Proxy group (add one by one; the first row is preferred, later rows are the fallback chain)",
		groupHintInput: "e.g. 127.0.0.1:30987, http://host:port, socks5://host:port — HTTP CONNECT and SOCKS5 are supported; https:// and socks4:// are explicit errors.",
		firstRowHint: "The first row is the egress the browser tier (union-search *_browser engines) actually uses; reordering changes it.",
		credHint: "A socks5 proxy with credentials only passes the probe: Chromium ignores userinfo in --proxy-server, so the browser itself will not connect.",
		emptyList: "No proxy yet; an empty list degrades straight away, per the proxy mode.",
		addPlaceholder: "Type one entry, press Enter",
		addButton: "Add",
		removeLabel: "Remove this entry",
		dragLabel: "Drag to reorder",
		moveUpLabel: "Move up one place",
		moveDownLabel: "Move down one place",
		itemCount: "{n} items",
		errScheme: "https:// is not a proxy protocol — use http://host:port or socks5://host:port",
		errSocks4: "SOCKS5 only: socks4:// is not implemented — use socks5://host:port",
		errHostPort: "Missing port: write host:port, e.g. 127.0.0.1:30987",
		errFormat: "Not a valid address: use host:port or http://host:port",
		errDuplicate: "That entry is already in the list",
		errMax: "At most {n} entries — remove one first",
		errWrite: "Write failed: the host rejected this change",
		timeoutLabel: "Probe timeout (ms)",
		probeHint: "For the per-candidate overseas/domestic matrix call bcdp_proxy op=probe (op=status only reads the cache, no network).",
		vaultHint: "Domains and counts: bcdp_vault op=list; capture/inject: op=capture / op=inject / op=bridge."
	}
};
/** Upper bound on one proxy group — same order of magnitude as `links` (32). */
const PROXY_GROUP_MAX = 16;
/**
* Scheme table — a deliberate mirror of the host's `PROXY_SCHEMES`
* (src/proxy-group.ts). Two hand-written parsers is the pre-existing design
* (the client bundle cannot import node:net/node:tls); the mitigation is
* `tests/proxy-scheme.test.ts`, which drives BOTH implementations with the same
* inputs and fails if they disagree. Change one side, change the other.
*/
const PROXY_SCHEMES = {
	"http:": "http",
	"socks:": "socks5",
	"sock:": "socks5",
	"socks5:": "socks5",
	"sock5:": "socks5",
	"socks5h:": "socks5h",
	"socksh:": "socks5h"
};
/**
* Client-side mirror of the host's `parseProxy` (src/proxy-group.ts).
*
* Same shape on purpose: `host:port` and `http://host:port` normalise to
* `http://host:port`; 1.22.0 widened the accepted set to the SOCKS family, with
* every alias collapsing onto `socks5://` (only `socks5h` keeps its own
* spelling). `https://` is still an explicit `scheme` error (these proxies are
* CONNECT tunnels or SOCKS5, so `https://` is a real mistake); SOCKS4 is its own
* `socks4` code because "only SOCKS5 is implemented" is actionable while
* "unsupported scheme" is not. A missing port is `host-port`. Anything the URL
* parser cannot read is `format`. The authority on "is this usable" stays with
* the host.
*/
function normalizeProxyEntry(raw) {
	const text$1 = String(raw ?? "").trim();
	if (text$1 === "") return {
		ok: false,
		error: "empty"
	};
	const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text$1) ? text$1 : `http://${text$1}`;
	let url;
	try {
		url = new URL(withScheme);
	} catch {
		return {
			ok: false,
			error: "format"
		};
	}
	if (url.protocol === "socks4:" || url.protocol === "socks4a:") return {
		ok: false,
		error: "socks4"
	};
	const scheme = PROXY_SCHEMES[url.protocol];
	if (scheme === void 0) return {
		ok: false,
		error: "scheme"
	};
	if (url.hostname === "" || url.port === "") return {
		ok: false,
		error: "host-port"
	};
	return {
		ok: true,
		proxy: `${scheme === "socks5h" ? "socks5h" : scheme}://${url.hostname}:${url.port}`
	};
}
/**
* Whether two entries name the same proxy. Compared after normalisation, so a
* manual `127.0.0.1:30987` and a stored `http://127.0.0.1:30987` are one entry.
*/
function sameProxyEntry(a, b) {
	const left = normalizeProxyEntry(a);
	const right = normalizeProxyEntry(b);
	if (left.ok && right.ok) return left.proxy === right.proxy;
	return String(a ?? "").trim() === String(b ?? "").trim();
}
/** Copy key for a rejected entry — the panel never builds a sentence itself. */
function proxyEntryErrorKey(code) {
	if (code === "scheme") return "errScheme";
	if (code === "socks4") return "errSocks4";
	if (code === "host-port") return "errHostPort";
	return "errFormat";
}
/** Stored value → display rows: trim, drop blanks, de-duplicate, keep order. */
function proxyRowsOf(raw) {
	if (!Array.isArray(raw)) return [];
	const out = [];
	for (const item of raw) {
		const text$1 = String(item ?? "").trim();
		if (text$1 === "") continue;
		if (out.some((row) => sameProxyEntry(row, text$1))) continue;
		out.push(text$1);
	}
	return out;
}
/**
* Move one row to a new position. `before` says whether the dragged row lands
* above or below the row currently at `to`.
*
* Pure index arithmetic on purpose: it never re-creates or re-formats an entry,
* so it can neither invent a duplicate nor lose one. That matters because
* `proxyRowsOf` de-duplicates on read — a reorder that fabricated a duplicate
* would silently swallow a row on the next render.
*
* Out-of-range indexes and `from === to` return a COPY of the input: the caller
* can always write the result, and an accidental no-op drag never mutates state
* in place.
*/
function reorderProxyRows(rows, from, to, before) {
	const list = rows.slice();
	if (!Number.isInteger(from) || !Number.isInteger(to)) return list;
	if (from < 0 || from >= list.length) return list;
	if (to < 0 || to >= list.length) return list;
	if (from === to) return list;
	const [moved] = list.splice(from, 1);
	if (moved === void 0) return rows.slice();
	let target = to;
	if (from < to) target -= 1;
	target += before ? 0 : 1;
	if (target < 0) target = 0;
	if (target > list.length) target = list.length;
	list.splice(target, 0, moved);
	return list;
}
/**
* Pick the dictionary for a locale.
*
* Deliberately lives HERE and not in index.ts: the locale guard counts inline
* `zh ? … : …` pairs in the client entry as A-pair debt, while a `*locale` file
* is treated as a translation site. One helper keeps the caller free of the pair.
*/
function proxyDict(locale) {
	return locale === "zh" ? PROXY_COPY.zh : PROXY_COPY.en;
}

//#endregion
//#region src/client/headless-locale.ts
/**
* src/client/headless-locale.ts — 「本地浏览器窗口」三个字段的词条（zh/en 双份）。
*
* 为什么单独一个文件：本仓的 locale 守卫（`tests/locale-guard.test.ts`）对客户端
* 源码做硬编码中文棘轮，A-pair（`{ en, zh }` 内联双语）只降不升。1.22.0 的三态
* 开关文案较长且要中英对照，放这里既不抬高基线，也不丢词条；`index.ts` 只引用。
*
* 1.34.0 P1-C（T7）追加 `headlessShell`：形态是 headless 时的「用哪个二进制」，
* 与三态形态正交，所以单独一行字段而不是第四个形态值。
*
* 文案要点（R5）：三态语义、win32 无头 = 观察窗约 1 fps 而截图/读/点击不受影响、
* 运行期切换会重启浏览器并重开 URL（未提交表单与 console 会丢）。
*/
/** 每条文案是 `[标题, 描述]`。 */
const HEADLESS_COPY = {
	zh: {
		localHeadless: ["本地浏览器窗口（自动 / 无头 / 有头）", "auto（默认）= 按平台自动：Windows/macOS 出窗口，Linux 无桌面则无头；auto 还会在需要人工介入时（bcdp_wait_for_human / bcdp_space op=handoff）把窗口弹出来。headless = 永不弹窗（Windows 上会退回软件渲染：观察窗约 1 fps，截图/读页面/点击不受影响）。headed = 始终出窗口。运行期可用 bcdp_space({op:\"window\"}) 切换，切换会重启浏览器并重开当前 URL，未提交的表单内容和 console 状态会丢失"],
		autoHeadedOnHuman: ["auto：人工介入时弹窗", "开（默认）= auto 模式下 bcdp_wait_for_human / bcdp_space op=handoff 先把受管浏览器升级为有头窗口——无头浏览器里没人能解验证码。关 = auto 从不自行改变形态。上面选 headless/headed 时本项无效"],
		headlessShell: ["无头形态用 chrome-headless-shell", "开 = 无头启动改选 Chrome 官方的无窗口内核（chrome-headless-shell）：同一套 CDP、同一套引擎，但走真实合成器渲染，截图不是软件渲染的近似。仅在上面是 headless（或 auto 最终落在无头）时生效；有头形态忽略本项；用户已设 EGO_LINUX_CHROME 或 chromePath 时仍然优先。未安装该内核时自动回退桌面 Chrome——自动探测链把桌面浏览器排在前面，所以它不会被误当默认"]
	},
	en: {
		localHeadless: ["Local browser window (auto / headless / headed)", "auto (default) = follow the platform: a window on Windows/macOS, headless on Linux without a desktop; auto also shows the window when a human step needs it (bcdp_wait_for_human / bcdp_space op=handoff). headless = never open a window (Windows then falls back to software rendering: the watch panel drops to about 1 fps while screenshot / read / click stay unaffected). headed = always open a window. Switching at runtime with bcdp_space({op:\"window\"}) restarts the browser and reopens the current URL, so unsaved form input and console state are lost"],
		autoHeadedOnHuman: ["auto: show the window on a human step", "On (default) = in auto mode, bcdp_wait_for_human or bcdp_space op=handoff first promote the managed browser to a visible window, because a human cannot solve a captcha in a browser with no window. Off = auto never changes the launch shape by itself. No effect when the value above is headless/headed"],
		headlessShell: ["Headless form: use chrome-headless-shell", "On = a headless launch prefers Chrome official no-UI kernel (chrome-headless-shell): same CDP, same engines, but it renders with the real compositor, so screenshots are not software-rendered approximations. Only consulted when the shape above is headless (or auto resolved headless); a headed launch ignores it, and a user-set EGO_LINUX_CHROME or chromePath still wins. Falls back to the desktop browser when the kernel is not installed — the auto-detection chain ranks desktop browsers first, so the kernel never becomes the quiet default"]
	}
};

//#endregion
//#region src/client/capture-locale.ts
/**
* Capture-settings copy (en/zh) kept out of the client bundle's inline
* `{ en, zh }` pairs so the locale ratchet (tests/locale-guard.test.ts) does
* not grow. Issue #59: stalled-stream recovery copy.
*/
const CAPTURE_COPY = {
	zh: {
		cdpBackstopIntervalMs: ["CDP 恢复间隔（ms）", "停流时重启 screencast 的间隔；仅在开启「CDP 截图兜底」时用作截图周期"],
		cdpBackstopScreenshot: ["CDP 截图兜底", "旧行为：停流时周期性截图，部分 Chromium/GPU 下会让被观察页面整页闪烁（issue #59）；默认关 = 改为重启 screencast、不截图"]
	},
	en: {
		cdpBackstopIntervalMs: ["CDP recovery interval (ms)", "Restart cadence for a stalled screencast; only used as the screenshot period when \"CDP screenshot backstop\" is on"],
		cdpBackstopScreenshot: ["CDP screenshot backstop", "Legacy: periodically screenshot a stalled stream. May make the observed page flash (issue #59); off (default) = restart the screencast instead, no screenshot"]
	}
};

//#endregion
//#region src/client/gen1-gate.ts
/**
* @param hasConfigForms 宿主是否提供 configForms 服务（0.1.7+ 声明式设置页标志）。
* @param hasOpenSettingsDocument 宿主是否暴露 settings/openSettingsDocument remote（0.1.2+ 可达设置页标志）。
* @returns 是否应挂 Gen-1 设置齿轮。仅在两信号都缺失（0.1.0/0.1.1）时为 true。
*/
function shouldShowGen1SettingsGear(hasConfigForms, hasOpenSettingsDocument) {
	return !hasConfigForms && !hasOpenSettingsDocument;
}

//#endregion
//#region src/client/guide.tsx
/** 生态通用的十个语言码（与各插件 `locale/*.json`、README 的十语镜像同口径）。 */
const GUIDE_LOCALES = [
	"zh",
	"en",
	"ja",
	"ko",
	"fr",
	"de",
	"it",
	"ru",
	"es",
	"pt"
];
/**
* 引导外壳词表（10 语）。
*
* 为什么不塞进各插件 locales：这七个词是**跨插件同一套**，塞进九个字典要重复翻译
* 9×10 次，且一旦措辞调整就得动九个仓。外壳留在本文件，正文留各插件。
*/
const GUIDE_COPY = {
	zh: {
		title: "快速上手",
		skip: "跳过引导",
		next: "下一步",
		prev: "上一步",
		done: "开始使用",
		restart: "重新查看引导",
		stepOf: (current, total) => `第 ${current} / ${total} 步`
	},
	en: {
		title: "Quick start",
		skip: "Skip guide",
		next: "Next",
		prev: "Back",
		done: "Get started",
		restart: "Show guide again",
		stepOf: (current, total) => `Step ${current} of ${total}`
	},
	ja: {
		title: "クイックスタート",
		skip: "ガイドをスキップ",
		next: "次へ",
		prev: "戻る",
		done: "はじめる",
		restart: "ガイドをもう一度表示",
		stepOf: (current, total) => `ステップ ${current} / ${total}`
	},
	ko: {
		title: "빠른 시작",
		skip: "가이드 건너뛰기",
		next: "다음",
		prev: "이전",
		done: "시작하기",
		restart: "가이드 다시 보기",
		stepOf: (current, total) => `${current} / ${total} 단계`
	},
	fr: {
		title: "Démarrage rapide",
		skip: "Ignorer le guide",
		next: "Suivant",
		prev: "Retour",
		done: "Commencer",
		restart: "Revoir le guide",
		stepOf: (current, total) => `Étape ${current} sur ${total}`
	},
	de: {
		title: "Schnellstart",
		skip: "Anleitung überspringen",
		next: "Weiter",
		prev: "Zurück",
		done: "Loslegen",
		restart: "Anleitung erneut anzeigen",
		stepOf: (current, total) => `Schritt ${current} von ${total}`
	},
	it: {
		title: "Avvio rapido",
		skip: "Salta la guida",
		next: "Avanti",
		prev: "Indietro",
		done: "Inizia",
		restart: "Rivedi la guida",
		stepOf: (current, total) => `Passo ${current} di ${total}`
	},
	ru: {
		title: "Быстрый старт",
		skip: "Пропустить руководство",
		next: "Далее",
		prev: "Назад",
		done: "Начать",
		restart: "Показать руководство снова",
		stepOf: (current, total) => `Шаг ${current} из ${total}`
	},
	es: {
		title: "Inicio rápido",
		skip: "Omitir la guía",
		next: "Siguiente",
		prev: "Atrás",
		done: "Empezar",
		restart: "Ver la guía de nuevo",
		stepOf: (current, total) => `Paso ${current} de ${total}`
	},
	pt: {
		title: "Início rápido",
		skip: "Ignorar o guia",
		next: "Próximo",
		prev: "Voltar",
		done: "Começar",
		restart: "Ver o guia novamente",
		stepOf: (current, total) => `Passo ${current} de ${total}`
	}
};
/** 语言标签 → 语言码：只认主标签，认不出的落 null（由调用方回退 en）。 */
function normalizeGuideLocale(tag) {
	const primary = tag.toLowerCase().trim().split(/[-_]/)[0] ?? "";
	return GUIDE_LOCALES.includes(primary) ? primary : null;
}
function htmlLang() {
	try {
		return typeof document === "undefined" ? "" : document.documentElement?.lang ?? "";
	} catch {
		return "";
	}
}
/**
* 当前引导语言：以宿主 `<html lang>` 为准（语言切换会改写这个属性）。
*
* 认不出 → en：引导是「帮助」面，宁可给英文也不能给空白或中文硬串。
*/
function currentGuideLocale() {
	return normalizeGuideLocale(htmlLang()) ?? "en";
}
/** 引导外壳取词。 */
function guideLabels(locale = currentGuideLocale()) {
	return GUIDE_COPY[locale] ?? GUIDE_COPY.en;
}
/**
* 步骤正文取词：本语 → en → zh → 表里第一个可用。
*
* 为什么需要回退链：九插件分批补语种，某个插件可能只有 zh/en 而宿主是 ru；
* 这时给英文是可用的，给空白等于「引导坏了」。`undefined` 步骤表按空表处理。
*/
function guideSteps(map) {
	if (map === void 0) return [];
	const order = [
		currentGuideLocale(),
		"en",
		"zh"
	];
	for (const key of order) {
		const hit = key === void 0 ? void 0 : map[key];
		if (hit !== void 0 && hit.length > 0) return hit;
	}
	for (const key of GUIDE_LOCALES) {
		const hit = map[key];
		if (hit !== void 0 && hit.length > 0) return hit;
	}
	return [];
}
function guideStorageKey(ns) {
	return `dsh.guide.${ns}.skipped`;
}
/** 是否已跳过（存储不可用时按「未跳过」处理：宁可多教一次，不要静默不教）。 */
function isGuideSkipped(ns) {
	try {
		return typeof localStorage !== "undefined" && localStorage.getItem(guideStorageKey(ns)) === "1";
	} catch {
		return false;
	}
}
/** 记下跳过；写失败不抛（隐私模式 / 存储禁用）。 */
function skipGuide(ns) {
	try {
		localStorage?.setItem(guideStorageKey(ns), "1");
	} catch {}
}
/** 清标记 = 允许重新教学。 */
function resetGuide(ns) {
	try {
		localStorage?.removeItem(guideStorageKey(ns));
	} catch {}
}
const GUIDE_CSS = `
.sgGuide{border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-2, rgba(127,127,127,.06));border-radius:12px;padding:14px 16px;margin:0 0 12px}
.sgGuideHead{display:flex;align-items:center;gap:8px;margin:0 0 10px}
.sgGuideTitle{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary, currentColor)}
.sgGuideStep{font-size:12px;color:var(--dsw-alias-label-tertiary, rgba(127,127,127,.9));margin-left:auto}
.sgGuideBody{font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary, currentColor);min-height:52px}
.sgGuideBody b{color:var(--dsw-alias-label-primary, currentColor);font-weight:600}
.sgGuideDots{display:flex;gap:6px;margin:10px 0 0}
.sgGuideDot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-border-l2, rgba(127,127,127,.3))}
.sgGuideDot-on{background:var(--dsw-alias-button-primary-fill, #4d6bfe)}
.sgGuideFoot{display:flex;align-items:center;gap:8px;margin:12px 0 0}
.sgGuideBtn{appearance:none;font:inherit;font-size:12px;padding:5px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3));background:transparent;color:var(--dsw-alias-label-primary, currentColor);cursor:pointer}
.sgGuideBtn-primary{background:var(--dsw-alias-button-primary-fill, #4d6bfe);border-color:transparent;color:#fff}
.sgGuideBtn-skip{margin-right:auto;color:var(--dsw-alias-label-tertiary, rgba(127,127,127,.9));border-color:transparent;text-decoration:underline}
.sgGuideRestart{appearance:none;font:inherit;font-size:12px;line-height:1.4;padding:4px 12px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35));background:var(--dsw-alias-bg-layer-2, rgba(127,127,127,.06));color:var(--dsw-alias-label-primary, currentColor);cursor:pointer;text-decoration:none}
.sgGuideRestart:hover{border-color:var(--dsw-alias-button-primary-fill, #4d6bfe);color:var(--dsw-alias-button-primary-fill, #4d6bfe)}
`;
function injectGuideCss() {
	try {
		if (typeof document === "undefined") return;
		if (typeof document.querySelector !== "function") return;
		if (typeof document.createElement !== "function") return;
		if (!document.head) return;
		if (document.querySelector("style[data-plugin-css=\"guide-kit\"]") !== null) return;
		const tag = document.createElement("style");
		tag.dataset.pluginCss = "guide-kit";
		tag.textContent = GUIDE_CSS;
		document.head.appendChild(tag);
	} catch {}
}
/** 语言变更订阅：语言切换后重渲染词表（引导是短生命周期，直接跟随 <html lang>）。 */
function useLangTick() {
	const [, setTick] = (0, react.useState)(0);
	(0, react.useEffect)(() => {
		try {
			if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
			if (!document.documentElement) return;
			const observer = new MutationObserver(() => setTick((n) => n + 1));
			observer.observe(document.documentElement, {
				attributes: true,
				attributeFilter: ["lang"]
			});
			return () => observer.disconnect();
		} catch {
			return;
		}
	}, []);
}
/**
* 引导主体：≤10 步的小教学（惯例：末条讲「用量端点」贴士）+ 恒定可见的 Skip。
*
* `onClose` 由宿主卡面传：Skip/Done 都会调用它（Skip 同时写标记）。
*/
function GuidePanel(props) {
	const { ns, steps, onClose } = props;
	const [index, setIndex] = (0, react.useState)(0);
	useLangTick();
	const labels = guideLabels();
	(0, react.useEffect)(() => {
		injectGuideCss();
	}, []);
	if (steps.length === 0) return null;
	const current = steps[Math.min(index, steps.length - 1)];
	const last = index >= steps.length - 1;
	const finish = () => {
		skipGuide(ns);
		onClose();
	};
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "sgGuide",
		"aria-label": labels.title,
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
				className: "sgGuideHead",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "sgGuideTitle",
					children: labels.title
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "sgGuideStep",
					children: labels.stepOf(index + 1, steps.length)
				})]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "sgGuideBody",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: current.title }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: current.body })]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "sgGuideDots",
				"aria-hidden": "true",
				children: steps.map((step, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "sgGuideDot" + (i === index ? " sgGuideDot-on" : "") }, step.title))
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("footer", {
				className: "sgGuideFoot",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "sgGuideBtn sgGuideBtn-skip",
						onClick: () => finish(),
						children: labels.skip
					}),
					index > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "sgGuideBtn",
						onClick: () => setIndex(index - 1),
						children: labels.prev
					}),
					last ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "sgGuideBtn sgGuideBtn-primary",
						onClick: () => finish(),
						children: labels.done
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "sgGuideBtn sgGuideBtn-primary",
						onClick: () => setIndex(index + 1),
						children: labels.next
					})
				]
			})
		]
	});
}
/**
* 重启入口：清标记 + 就地重开引导。
*
* 统一件，避免九插件各写一份（措辞/样式/清标记时机容易走样）。跳过之后
* 用户想再看一次，不需要去清浏览器存储。
*/
function GuideRestartButton(props) {
	const { ns, onOpen, style } = props;
	useLangTick();
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		className: "sgGuideRestart",
		style,
		onClick: () => {
			resetGuide(ns);
			onOpen();
		},
		children: guideLabels().restart
	});
}

//#endregion
//#region src/client/guide-steps.ts
const BROWSER_CDP_GUIDE_STEPS = {
	zh: [
		{
			title: "配合 dsh-union-search 免费免 API Key 搜索",
			body: "本插件负责「打开并操作网页」；dsh-union-search 内置 Bing / DuckDuckGo / SearXNG 等免费引擎，负责「免 API Key 的联合搜索」，不配任何 Key 开箱即用。二者搭配，agent 无需搜索 Key 就能先搜后开。GitHub: github.com/drscrewdriver/dsh-union-search ；npm: dsh-union-search ；装机：desktop 在对应 profile 目录执行 pnpm install dsh-union-search，非 desktop 用 dsh plugin add dsh-union-search（已装则 dsh plugin update dsh-union-search），也可在 DSH 插件市场搜「dsh-union-search」安装。"
		},
		{
			title: "先连上一个浏览器",
			body: "「工具封印」下面的连接目标决定每一次 bcdp_* 调用打谁，顺序即优先级。ego / Tabbit / 本机 Chrome / 远端 CDP 任选其一，先探测再激活；列表为空时点「新建」填端点。"
		},
		{
			title: "工具是懒注入的，不要以为没装上",
			body: "默认只常驻 bcdp_help（它是解锁入口），其余工具在你第一次调用 bcdp_* 之后才铺开；闲置回收后又收起。想一挂载就全给，把「工具注入模式」改成 always。"
		},
		{
			title: "agent 在动页面时你能看见",
			body: "右侧浮窗逐个页面显示网址、标题和实时截图；被驱动页面的右上角还会出现淡出角标。看到「检测到人机验证」就转人工处理，别硬刷。"
		}
	],
	en: [
		{
			title: "Free, keyless search with dsh-union-search",
			body: "This plugin opens and drives pages; dsh-union-search supplies keyless union search via free engines (Bing / DuckDuckGo / SearXNG and more) that work with no API key. Together the agent can search-then-open without any search key. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; to install, run pnpm install dsh-union-search inside the matching profile, or outside desktop use dsh plugin add dsh-union-search (dsh plugin update dsh-union-search if already installed); you can also search \"dsh-union-search\" in the DSH plugin marketplace."
		},
		{
			title: "Attach a browser first",
			body: "Under \"Tool sealing\", the connection targets decide who every bcdp_* call hits; order is priority. Pick ego / Tabbit / local Chrome / remote CDP, probe then activate; an empty list means \"New\" with an endpoint."
		},
		{
			title: "Tools are lazily injected, not missing",
			body: "Only bcdp_help stays resident by default (it is the unlock entry); the rest arrive after your first bcdp_* call and are sealed back on idle reaping. Want everything at mount? Set \"Injection mode\" to always."
		},
		{
			title: "You can watch the agent drive pages",
			body: "The right-hand bubble lists every live page with URL, title and a live thumbnail; the driven page also shows a fading corner badge. If you see \"captcha detected\", hand it back to a human instead of retrying."
		}
	],
	ja: [
		{
			title: "dsh-union-search で無料・APIキー不要の検索",
			body: "本プラグインは「ページを開いて操作する」役割を担い、dsh-union-search は Bing / DuckDuckGo / SearXNG などの無料エンジンを内蔵し、APIキー不要の統合検索を担います。組み合わせればエージェントは検索キーなしで「まず検索→次に開く」が可能です。GitHub: github.com/drscrewdriver/dsh-union-search ；npm: dsh-union-search ；導入：desktop は対象 profile ディレクトリで pnpm install dsh-union-search、非 desktop は dsh plugin add dsh-union-search（導入済みなら dsh plugin update dsh-union-search）、DSH プラグインマーケットで「dsh-union-search」を検索しても導入できます。"
		},
		{
			title: "まずブラウザに接続",
			body: "「ツールシーリング」下の接続先が各 bcdp_* 呼び出しの対象を決め、順序が優先度です。ego / Tabbit / ローカル Chrome / リモート CDP を選び、まず探索してから有効化します。一覧が空なら「新規」でエンドポイントを入力してください。"
		},
		{
			title: "ツールは遅延注入、未インストールではありません",
			body: "デフォルトでは bcdp_help のみ常駐（これが解放の入口）で、他のツールは最初の bcdp_* 呼び出し後に展開され、アイドル回収後に再び畳まれます。マウント時に全て欲しい場合は「ツール注入モード」を always にしてください。"
		},
		{
			title: "エージェントがページを動かすのが見えます",
			body: "右側のバブルは各ライブページを URL・タイトル・ライブサムネイルで表示し、操作されるページの右上にはフェードするバッジが出ます。「captcha detected」が見えたら再試行せず人間に引き渡してください。"
		}
	],
	ko: [
		{
			title: "dsh-union-search로 무료·API 키 없이 검색",
			body: "이 플러그인은 \"페이지를 열고 조작\"하고, dsh-union-search는 Bing / DuckDuckGo / SearXNG 등 무료 엔진을 내장해 API 키 없는 통합 검색을 담당합니다. 함께 쓰면 에이전트가 검색 키 없이도 먼저 검색하고 열 수 있습니다. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; 설치: desktop은 해당 profile 디렉터리에서 pnpm install dsh-union-search, 비desktop은 dsh plugin add dsh-union-search(이미 설치됨이면 dsh plugin update dsh-union-search), DSH 플러그인 마켓에서 \"dsh-union-search\"를 검색해 설치해도 됩니다."
		},
		{
			title: "먼저 브라우저에 연결",
			body: "\"도구 봉인\" 아래의 연결 대상이 각 bcdp_* 호출의 대상을 결정하며 순서가 우선순위입니다. ego / Tabbit / 로컬 Chrome / 원격 CDP 중 하나를 골라 먼저 탐지한 뒤 활성화하세요. 목록이 비어 있으면 \"새로 만들기\"에서 엔드포인트를 입력합니다."
		},
		{
			title: "도구는 지연 주입, 설치 안 된 게 아닙니다",
			body: "기본으로는 bcdp_help만 상주(해제 입구)하고, 나머지는 첫 bcdp_* 호출 후 펼쳐지며 유회수 후 다시 닫힙니다. 마운트 시 모두 원하면 \"도구 주입 모드\"를 always로 설정하세요."
		},
		{
			title: "에이전트가 페이지를 조작하는 걸 볼 수 있어요",
			body: "오른쪽 버블이 각 라이브 페이지를 URL, 제목, 실시간 썸네일로 표시하고, 조작되는 페이지 우측 상단에 사라지는 배지가 나타납니다. \"captcha detected\"가 보이면 재시도 대신 사람에게 넘기세요."
		}
	],
	fr: [
		{
			title: "Recherche gratuite et sans clé avec dsh-union-search",
			body: "Ce plugin ouvre et pilote les pages ; dsh-union-search fournit une recherche unifiée sans clé via des moteurs gratuits (Bing / DuckDuckGo / SearXNG et plus), sans aucune API key. Ensemble, l'agent peut chercher puis ouvrir sans clé de recherche. GitHub : github.com/drscrewdriver/dsh-union-search ; npm : dsh-union-search ; installation : sur desktop, lancez pnpm install dsh-union-search dans le profil concerné, sinon utilisez dsh plugin add dsh-union-search (dsh plugin update dsh-union-search si déjà installé), ou recherchez « dsh-union-search » dans le marketplace DSH."
		},
		{
			title: "Connectez d'abord un navigateur",
			body: "Sous « Scellage des outils », les cibles de connexion décident de qui chaque appel bcdp_* atteint ; l'ordre est la priorité. Choisissez ego / Tabbit / Chrome local / CDP distant, sondez puis activez ; une liste vide signifie « Nouveau » avec un point de terminaison."
		},
		{
			title: "Les outils sont injectés à la demande, pas absents",
			body: "Seul bcdp_help reste résident par défaut (c'est l'entrée de déverrouillage) ; les autres arrivent après votre premier appel bcdp_* et se referment lors du ramassage d'inactivité. Tout vouloir au montage ? Mettez le « Mode d'injection » sur always."
		},
		{
			title: "Vous voyez l'agent piloter les pages",
			body: "La bulle de droite liste chaque page active avec URL, titre et miniature en direct ; la page pilotée affiche aussi un badge d'angle qui s'estompe. Si vous voyez « captcha détecté », rendez la main à un humain au lieu de réessayer."
		}
	],
	de: [
		{
			title: "Kostenlose Suche ohne API-Key mit dsh-union-search",
			body: "Dieses Plugin öffnet und steuert Seiten; dsh-union-search liefert Schlüsselsuche über kostenlose Engines (Bing / DuckDuckGo / SearXNG u. a.) ganz ohne API-Key. Zusammen kann der Agent erst suchen dann öffnen – ohne jeden Such-Key. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; Installation: auf Desktop im passenden Profil pnpm install dsh-union-search ausführen, außerhalb von Desktop dsh plugin add dsh-union-search (bei bereits installiert: dsh plugin update dsh-union-search), oder im DSH-Marktplatz nach \"dsh-union-search\" suchen."
		},
		{
			title: "Zuerst einen Browser anhängen",
			body: "Unter \"Werkzeug-Versiegelung\" bestimmen die Verbindungsziele, wen jeder bcdp_*-Aufruf trifft; die Reihenfolge ist die Priorität. Wählen Sie ego / Tabbit / lokales Chrome / Remote-CDP, erst prüfen dann aktivieren; eine leere Liste bedeutet \"Neu\" mit Endpoint."
		},
		{
			title: "Werkzeuge werden nachgeladen, nicht vermisst",
			body: "Standardmäßig bleibt nur bcdp_help resident (der Entsiegelungs-Einstieg); die übrigen erscheinen nach dem ersten bcdp_*-Aufruf und werden bei Leerlauf-Wiederholung wieder versiegelt. Alles beim Mount? Setzen Sie \"Injektionsmodus\" auf always."
		},
		{
			title: "Sie sehen, wie der Agent Seiten steuert",
			body: "Die Blase rechts listet jede Live-Seite mit URL, Titel und Live-Miniatur; die gesteuerte Seite zeigt zudem ein verblassendes Eck-Abzeichen. Bei \"Captcha erkannt\" lieber an einen Menschen übergeben statt erneut zu versuchen."
		}
	],
	it: [
		{
			title: "Ricerca gratuita e senza chiave con dsh-union-search",
			body: "Questo plugin apre e pilota le pagine; dsh-union-search fornisce ricerca unificata senza chiave tramite motori gratuiti (Bing / DuckDuckGo / SearXNG e altri), senza API key. Insieme, l'agent può cercare e poi aprire senza alcuna chiave di ricerca. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; installazione: su desktop esegui pnpm install dsh-union-search nel profilo corrispondente, fuori da desktop usa dsh plugin add dsh-union-search (dsh plugin update dsh-union-search se già installato), oppure cerca \"dsh-union-search\" nel marketplace DSH."
		},
		{
			title: "Collega prima un browser",
			body: "Sotto \"Sigillo degli strumenti\", i target di connessione decidono chi raggiunge ogni chiamata bcdp_*; l'ordine è priorità. Scegli ego / Tabbit / Chrome locale / CDP remoto, prima sondare poi attivare; elenco vuoto significa \"Nuovo\" con un endpoint."
		},
		{
			title: "Gli strumenti sono iniettati al bisogno, non mancanti",
			body: "Per impostazione predefinita resta residente solo bcdp_help (è l'ingresso di sblocco); gli altri arrivano dopo la prima chiamata bcdp_* e si richiudono allo smaltimento da inattività. Vuoi tutto al mount? Imposta \"Modalità di iniezione\" su always."
		},
		{
			title: "Puoi vedere l'agent pilotare le pagine",
			body: "La bolla a destra elenca ogni pagina live con URL, titolo e miniatura dal vivo; la pagina pilotata mostra anche un badge d'angolo che svanisce. Se vedi \"captcha rilevato\", passa a un umano invece di riprovare."
		}
	],
	ru: [
		{
			title: "Бесплатный поиск без API-ключа с dsh-union-search",
			body: "Этот плагин открывает и управляет страницами; dsh-union-search обеспечивает объединённый поиск без ключа через бесплатные движки (Bing / DuckDuckGo / SearXNG и др.) вообще без API-ключа. Вместе агент может сначала искать, затем открывать — без какого-либо ключа поиска. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; установка: на desktop выполните pnpm install dsh-union-search в соответствующем профиле, вне desktop используйте dsh plugin add dsh-union-search (если уже установлен — dsh plugin update dsh-union-search), либо найдите «dsh-union-search» в маркетплейсе DSH."
		},
		{
			title: "Сначала подключите браузер",
			body: "Под «Пломбированием инструментов» цели соединения определяют, куда идёт каждый вызов bcdp_*; порядок — это приоритет. Выберите ego / Tabbit / локальный Chrome / удалённый CDP, сначала проверьте, затем активируйте; пустой список — это «Создать» с эндпоинтом."
		},
		{
			title: "Инструменты внедряются лениво, а не отсутствуют",
			body: "По умолчанию резидентен только bcdp_help (это вход разблокировки); остальные появляются после первого вызова bcdp_* и снова запечатываются при сборке простоя. Хотите всё при монтировании? Установите «Режим внедрения» на always."
		},
		{
			title: "Вы видите, как агент управляет страницами",
			body: "Пузырь справа перечисляет каждую живую страницу с URL, заголовком и живым миниатюрным снимком; управляемая страница также показывает угловой значок, который исчезает. Если видите «капча обнаружена», передайте человеку, а не повторяйте."
		}
	],
	es: [
		{
			title: "Búsqueda gratuita y sin clave con dsh-union-search",
			body: "Este plugin abre y maneja páginas; dsh-union-search ofrece búsqueda unificada sin clave mediante motores gratuitos (Bing / DuckDuckGo / SearXNG y más) sin API key. Juntos, el agente puede buscar y luego abrir sin ninguna clave de búsqueda. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; instalación: en desktop ejecuta pnpm install dsh-union-search en el perfil correspondiente, o fuera de desktop usa dsh plugin add dsh-union-search (dsh plugin update dsh-union-search si ya está instalado); también puedes buscar \"dsh-union-search\" en el marketplace de DSH."
		},
		{
			title: "Conecta un navegador primero",
			body: "Bajo \"Sellado de herramientas\", los destinos de conexión deciden a quién llega cada llamada bcdp_*; el orden es prioridad. Elige ego / Tabbit / Chrome local / CDP remoto, sondea y luego activa; una lista vacía significa \"Nuevo\" con un endpoint."
		},
		{
			title: "Las herramientas se inyectan de forma diferida, no faltan",
			body: "Por defecto solo bcdp_help permanece residente (es la entrada de desbloqueo); las demás llegan tras tu primera llamada bcdp_* y se sellan de nuevo al recoger la inactividad. ¿Quieres todo al montar? Pon \"Modo de inyección\" en always."
		},
		{
			title: "Puedes ver al agente manejar páginas",
			body: "La burbuja derecha enumera cada página activa con URL, título y miniatura en vivo; la página controlada también muestra una insignia de esquina que se desvanece. Si ves \"captcha detectado\", pásalo a un humano en vez de reintentar."
		}
	],
	pt: [
		{
			title: "Busca gratuita e sem chave com dsh-union-search",
			body: "Este plugin abre e controla páginas; o dsh-union-search oferece busca unificada sem chave por meio de mecanismos gratuitos (Bing / DuckDuckGo / SearXNG e mais) sem API key. Juntos, o agente pode buscar e depois abrir sem nenhuma chave de busca. GitHub: github.com/drscrewdriver/dsh-union-search ; npm: dsh-union-search ; instalação: no desktop, rode pnpm install dsh-union-search no perfil correspondente, ou fora do desktop use dsh plugin add dsh-union-search (dsh plugin update dsh-union-search se já instalado); você também pode buscar \"dsh-union-search\" no marketplace do DSH."
		},
		{
			title: "Conecte um navegador primeiro",
			body: "Sob \"Selamento de ferramentas\", os alvos de conexão decidem quem cada chamada bcdp_* atinge; a ordem é prioridade. Escolha ego / Tabbit / Chrome local / CDP remoto, sonde e então ative; lista vazia significa \"Novo\" com um endpoint."
		},
		{
			title: "As ferramentas são injetadas sob demanda, não ausentes",
			body: "Por padrão apenas o bcdp_help permanece residente (é a entrada de desbloqueio); as demais chegam após a primeira chamada bcdp_* e são seladas de novo na coleta de ociosidade. Quer tudo ao montar? Defina \"Modo de injeção\" como always."
		},
		{
			title: "Você vê o agente controlar páginas",
			body: "A bolha à direita lista cada página ao vivo com URL, título e miniatura ao vivo; a página controlada também exibe um selo de canto que desvanece. Se vir \"captcha detectado\", passe a um humano em vez de tentar de novo."
		}
	]
};

//#endregion
//#region src/client/star-row-copy.ts
/**
* star-row 真源（面板 star 快车道行，v1）——纯 DOM 实现，零依赖。
*
* 副本约束：生成文件名 star-row-copy.ts，头部须保留 /** 块注释，单行 ≤140
* 字宽（sidebar-fold 仓 lint 门禁：max-line + file-header）。
*
* 契约（对齐 panel-star-row spec）：
*  - 渲染一行 <a>：GitHub 单色 SVG + `owner/name`；variant A 追加一句工程话术；
*  - 整行即链接（A/L 档），新标签页打开；不做弹窗、不做按钮交互；
*  - 文案内嵌 10 语，按 `document.documentElement.lang` 前缀自选
*    （同 sidebar-fold `pickDictionary` 口径），不依赖宿主 locale 服务，
*    避免逐仓动字典文件；
*  - 样式一次性注入 <style data-dsh-star-row>，色随 currentColor，深浅主题自适应；
*  - 副本由 _tools/star-row/sync.mjs 生成到各仓 `src/client/star-row-copy.ts`
*    （文件名含 copy，locale 守卫豁免规则命中），改副本无效，改真源后重跑 sync。
*
* 每仓生成时在文件头部烘焙 REPO_URL / STAR_NS / STAR_VARIANT 三个常量。
*/
/** 生成段：REPO_URL / STAR_NS / STAR_VARIANT 由 sync 注入。 */
const REPO_URL = "https://github.com/drscrewdriver/dsh-browser-cdp";
const STAR_NS = "browser-cdp";
const STAR_VARIANT = "S";
/** zh 为键集真理源；10 语与 sidebar-fold/manage-session 同集合。 */
const STAR_COPY = {
	zh: { ask: "觉得省事了？一颗 Star 让工具被更多人看见" },
	en: { ask: "Finding it handy? A star helps more people discover this tool" },
	ja: { ask: "便利でしたら⭐で、このツールがもっと届きます" },
	ko: { ask: "유용했다면 ⭐ 하나로 더 많은 사용자에게 닿습니다" },
	fr: { ask: "Utile ? Une étoile aide cet outil à être découvert" },
	de: { ask: "Nützlich? Ein Stern hilft dem Tool, gesehen zu werden" },
	it: { ask: "Ti è utile? Una stella aiuta questo tool a farsi scoprire" },
	ru: { ask: "Пригодилось? Звезда поможет большему числу людей узнать о tool" },
	es: { ask: "¿Te resulta útil? Una estrella ayuda a que más gente lo descubra" },
	pt: { ask: "Achou útil? Uma estrela ajuda mais pessoas a descobrir a ferramenta" }
};
const STAR_LANGS = [
	"zh",
	"en",
	"ja",
	"ko",
	"fr",
	"de",
	"it",
	"ru",
	"es",
	"pt"
];
/** GitHub mark（Simple Icons / octicon 轮廓，24 视口），fill 随 currentColor。 */
const GITHUB_MARK_PATH = "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332 -5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12";
const STYLE_ID = "dsh-star-row-style";
const STYLE_CSS = [
	".dsh-star-row{display:flex;align-items:center;gap:7px;font-size:12px;",
	"line-height:1.5;color:inherit;text-decoration:none;opacity:.72;padding:3px 0;",
	"margin-top:6px;min-width:0;flex-wrap:wrap}",
	".dsh-star-row:hover{opacity:1;text-decoration:underline}",
	".dsh-star-row svg{width:14px;height:14px;flex:none;display:block}",
	".dsh-star-row .dsh-star-ask{opacity:.85;font-weight:400}"
].join("");
function pickLang() {
	const low = (typeof document !== "undefined" && document.documentElement.lang || "").toLowerCase();
	for (const cand of STAR_LANGS) if (low.startsWith(cand)) return STAR_COPY[cand];
	return STAR_COPY.en;
}
const STAR_VERSION = "1.38.1";
const STAR_FOOT_COPY = {
	zh: {
		ask: "觉得好用？",
		star: "去 GitHub 点个 Star",
		issue: "反馈建议 / 提 issue",
		support: "我已支持"
	},
	en: {
		ask: "Finding it useful?",
		star: "Star on GitHub",
		issue: "Feedback / open an issue",
		support: "Supported, thanks"
	},
	ja: {
		ask: "お役に立っていますか？",
		star: "GitHub でスター",
		issue: "ご意見・不具合報告",
		support: "サポートしました"
	},
	ko: {
		ask: "유용한가요?",
		star: "GitHub 에서 스타",
		issue: "피드백 / 이슈 열기",
		support: "지원했습니다"
	},
	fr: {
		ask: "Utile ?",
		star: "Une étoile sur GitHub",
		issue: "Retour / ouvrir un ticket",
		support: "Déjà soutenu"
	},
	de: {
		ask: "Hilfreich?",
		star: "Stern auf GitHub",
		issue: "Feedback / Issue öffnen",
		support: "Unterstützt, danke"
	},
	it: {
		ask: "Ti è utile?",
		star: "Stella su GitHub",
		issue: "Feedback / apri una issue",
		support: "Ho già supportato"
	},
	ru: {
		ask: "Полезно?",
		star: "Звезда на GitHub",
		issue: "Отзыв / открыть issue",
		support: "Уже поддержал"
	},
	es: {
		ask: "¿Te resulta útil?",
		star: "Danos una estrella",
		issue: "Sugerencias / abrir issue",
		support: "Ya lo apoyé"
	},
	pt: {
		ask: "Achou útil?",
		star: "Dê uma estrela no GitHub",
		issue: "Feedback / abrir uma issue",
		support: "Já apoiei"
	}
};
const STAR_FOOT_STYLE_ID = "dsh-star-foot-style";
const STAR_FOOT_STYLE = [
	".dsh-star-foot{display:flex;flex-direction:column;align-items:flex-start;gap:6px;",
	"font-size:12px;line-height:1.6;color:inherit;opacity:.85;margin-top:10px}",
	".dsh-star-foot:hover{opacity:1}",
	".dsh-star-foot-line{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}",
	".dsh-star-foot .dsh-star-ver{opacity:.6;font-variant-numeric:tabular-nums}",
	".dsh-star-foot .dsh-star-dot{opacity:.4}",
	".dsh-star-foot .dsh-star-ask{opacity:.8;font-weight:400}",
	".dsh-star-btn{display:inline-flex;align-items:center;gap:4px;flex:none;appearance:none;",
	"font:inherit;font-size:11px;line-height:1.5;padding:2px 10px;border-radius:999px;",
	"border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer;",
	"text-decoration:none;opacity:.75}",
	".dsh-star-btn:hover{opacity:1;text-decoration:none}",
	".dsh-star-foot-collapsed{display:flex;align-items:center;gap:8px;flex-wrap:wrap;",
	"font-size:12px;line-height:1.6;color:inherit;opacity:.72;margin-top:10px}",
	".dsh-star-foot-collapsed .dsh-star-row{display:inline-flex;align-items:center;gap:7px;",
	"color:inherit;text-decoration:none}",
	".dsh-star-foot-collapsed a{color:inherit;text-decoration:none}"
].join("");
/** 宿主语言标签归一：取 `documentElement.lang` 的前缀，命中 STAR_LANGS 即用。 */
function starLang() {
	const low = (typeof document !== "undefined" && document.documentElement.lang || "").toLowerCase();
	for (const cand of STAR_LANGS) if (low.startsWith(cand)) return cand;
	return "en";
}
/** v4 确认键：只有按「我已支持」才写（v3 的 `v3.supported` 已作废，加载即清）。 */
const STAR_SUPPORT_KEY = "dsh.star." + STAR_NS + ".v4.supported";
/** 三个作废旧键：读到即清、不迁值。 */
const STAR_SUPPORTED_KEY_V3 = "dsh.star." + STAR_NS + ".v3.supported";
const STAR_DISMISS_KEY_V2 = "dsh.star." + STAR_NS + ".v2.dismissed";
const STAR_DISMISS_KEY_V1 = "dsh.star." + STAR_NS + ".dismissed";
/** 是否已确认支持过。隐私模式读失败按未确认处理（只影响本次会话）。 */
function starSupported() {
	try {
		return localStorage.getItem(STAR_SUPPORT_KEY) === "1";
	} catch {
		return false;
	}
}
/** 加载即清三个旧键（v3.supported + v2 误点自动收敛的脏数据），不迁值。 */
function cleanLegacyStarKeys() {
	try {
		if (localStorage.getItem(STAR_SUPPORTED_KEY_V3) !== null) localStorage.removeItem(STAR_SUPPORTED_KEY_V3);
		if (localStorage.getItem(STAR_DISMISS_KEY_V2) !== null) localStorage.removeItem(STAR_DISMISS_KEY_V2);
		if (localStorage.getItem(STAR_DISMISS_KEY_V1) !== null) localStorage.removeItem(STAR_DISMISS_KEY_V1);
	} catch {}
}
/** 记住「我已支持」。隐私模式写失败不报错：本次收敛、刷新复活。 */
function starSupport() {
	try {
		localStorage.setItem(STAR_SUPPORT_KEY, "1");
	} catch {}
}
/** 一次性注入页脚样式。 */
function injectFootStyle(d) {
	if (d.getElementById(STAR_FOOT_STYLE_ID)) return;
	const style = d.createElement("style");
	style.id = STAR_FOOT_STYLE_ID;
	style.textContent = STAR_FOOT_STYLE;
	d.head.appendChild(style);
}
/** 页脚里的一段：可点即 <a>，纯文字即 <span>。 */
function footItem(d, tag, text$1, href) {
	const el = d.createElement(tag);
	el.className = "dsh-star-ask";
	if (tag === "a" && href) {
		const a = el;
		a.href = href;
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	}
	el.textContent = text$1;
	return el;
}
/** 描边胶囊动作：链接与按钮共用一套外观（issue 也不再是裸链接）。 */
function footBtn(d, tag, text$1, href) {
	const el = d.createElement(tag);
	el.className = "dsh-star-btn";
	if (tag === "a" && href) {
		const a = el;
		a.href = href;
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	}
	if (tag === "button") el.type = "button";
	el.textContent = text$1;
	return el;
}
/** 分隔点。 */
function footDot(d) {
	const dot = d.createElement("span");
	dot.className = "dsh-star-dot";
	dot.textContent = "·";
	return dot;
}
/** 收敛态：仓库地址（中性链接）+ 独立 💬 issue；星号话术与按钮都不再出现。 */
function collapsedFoot(neutral, d, issuesUrl) {
	const box = d.createElement("div");
	box.className = "dsh-star-foot-collapsed";
	neutral.className = "dsh-star-row";
	box.appendChild(neutral);
	box.appendChild(footBtn(d, "a", "💬 " + (STAR_FOOT_COPY[starLang()] ?? STAR_FOOT_COPY.en).issue, issuesUrl));
	return box;
}
/**
* S 档：两行页脚；非 S 档返回 null（走裸链接原路径）。
* 已确认支持 → 收敛态；⭐ / 💬 仅跳转不收敛；只有「我已支持」按钮写 v4 新键并收敛。
*/
function extendedStarRow(neutral, d) {
	if (STAR_VARIANT !== "S") return null;
	cleanLegacyStarKeys();
	const copy = STAR_FOOT_COPY[starLang()] ?? STAR_FOOT_COPY.en;
	const issuesUrl = REPO_URL.replace(/\/+$/, "") + "/issues/new";
	if (starSupported()) return collapsedFoot(neutral, d, issuesUrl);
	injectFootStyle(d);
	const row = d.createElement("div");
	row.className = "dsh-star-foot";
	const line1 = d.createElement("div");
	line1.className = "dsh-star-foot-line";
	const ver = d.createElement("span");
	ver.className = "dsh-star-ver";
	ver.textContent = "v" + STAR_VERSION;
	line1.appendChild(ver);
	line1.appendChild(footDot(d));
	line1.appendChild(footItem(d, "span", copy.ask));
	line1.appendChild(footBtn(d, "a", "⭐ " + copy.star, REPO_URL));
	line1.appendChild(footDot(d));
	const support = d.createElement("button");
	support.type = "button";
	support.className = "dsh-star-btn dsh-star-support";
	support.textContent = copy.support;
	support.addEventListener("click", function() {
		starSupport();
		if (row.parentNode) row.parentNode.replaceChild(collapsedFoot(neutral, d, issuesUrl), row);
	});
	line1.appendChild(support);
	const line2 = d.createElement("div");
	line2.className = "dsh-star-foot-line";
	line2.appendChild(footBtn(d, "a", "💬 " + copy.issue, issuesUrl));
	row.appendChild(line1);
	row.appendChild(line2);
	return row;
}
/** 在目标文档上建出快车道行（一次性注入样式）。纯 DOM，React 仓经 ref 回调挂载。 */
function mountStarRow(doc) {
	const d = doc ?? document;
	if (!d.getElementById(STYLE_ID)) {
		const tag = d.createElement("style");
		tag.id = STYLE_ID;
		tag.textContent = STYLE_CSS;
		d.head.appendChild(tag);
	}
	const match = REPO_URL.match(/github\.com\/([^/]+\/[^/#?]+)/);
	const repo = match ? match[1] : "drscrewdriver";
	const a = d.createElement("a");
	a.className = "dsh-star-row";
	a.href = REPO_URL;
	a.target = "_blank";
	a.rel = "noreferrer";
	a.dataset.starNs = STAR_NS;
	const svg = d.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	const path = d.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("fill", "currentColor");
	path.setAttribute("d", GITHUB_MARK_PATH);
	svg.appendChild(path);
	a.appendChild(svg);
	const label = d.createElement("span");
	label.textContent = repo;
	a.appendChild(label);
	const row = extendedStarRow(a, d);
	if (row) return row;
	if (STAR_VARIANT === "A") {
		const ask = d.createElement("span");
		ask.className = "dsh-star-ask";
		ask.textContent = pickLang().ask;
		a.appendChild(ask);
	}
	return a;
}

//#endregion
//#region src/client/watch-lease.ts
const WATCH_DEFAULTS = {
	requestTimeoutMs: 1e4,
	renewEveryMs: 5e3,
	retryDelaysMs: [
		1e3,
		2e3,
		4e3,
		8e3,
		1e4
	],
	stopGraceMs: 1500
};
function normalizeTarget(raw) {
	return typeof raw === "string" && raw !== "" ? raw : null;
}
function errorMessage(err) {
	return err instanceof Error && err.message ? err.message : "watch request failed";
}
function createWatchLease(options) {
	const clientId = options.clientId;
	const transport = options.transport;
	const requestTimeoutMs = options.requestTimeoutMs ?? WATCH_DEFAULTS.requestTimeoutMs;
	const renewEveryMs = options.renewEveryMs ?? WATCH_DEFAULTS.renewEveryMs;
	const retryDelaysMs = options.retryDelaysMs ?? WATCH_DEFAULTS.retryDelaysMs;
	const stopGraceMs = options.stopGraceMs ?? WATCH_DEFAULTS.stopGraceMs;
	let desiredTarget = null;
	let heldTarget = null;
	let inFlight = null;
	let renewTimer = null;
	let retryTimer = null;
	let retryIndex = 0;
	let stopTimer = null;
	let failed = false;
	let disposed = false;
	let tokenSeq = 0;
	function clearRetry() {
		if (retryTimer != null) {
			clearTimeout(retryTimer);
			retryTimer = null;
		}
	}
	function clearRenew() {
		if (renewTimer != null) {
			clearInterval(renewTimer);
			renewTimer = null;
		}
	}
	function cancelStop() {
		if (stopTimer != null) {
			clearTimeout(stopTimer);
			stopTimer = null;
		}
	}
	function abortInFlight() {
		if (!inFlight) return;
		if (inFlight.timeout !== void 0) clearTimeout(inFlight.timeout);
		inFlight.controller.abort();
		tokenSeq += 1;
		inFlight = null;
	}
	function ensureRenew() {
		if (renewTimer != null) return;
		renewTimer = setInterval(() => {
			if (disposed) return;
			if (!options.visible() || !options.supported()) return;
			if (heldTarget == null || inFlight) return;
			issue("renew", heldTarget);
		}, renewEveryMs);
	}
	function sendStop() {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
		transport.post("stop", { clientId }, controller.signal).then(() => clearTimeout(timeout), () => clearTimeout(timeout));
	}
	function issue(kind, target) {
		const token = ++tokenSeq;
		const controller = new AbortController();
		const flight = {
			token,
			controller,
			kind,
			target
		};
		flight.timeout = setTimeout(() => {
			controller.abort();
			settle(token, {
				ok: false,
				error: "watch request timed out"
			});
		}, requestTimeoutMs);
		inFlight = flight;
		transport.post("start", {
			clientId,
			targetId: target
		}, controller.signal).then((reply) => settle(token, reply), (err) => settle(token, {
			ok: false,
			error: errorMessage(err)
		}));
	}
	function settle(token, reply) {
		if (disposed) return;
		if (!inFlight || inFlight.token !== token) return;
		if (inFlight.timeout !== void 0) clearTimeout(inFlight.timeout);
		const kind = inFlight.kind;
		const target = inFlight.target;
		inFlight = null;
		if (reply && reply.ok !== false) {
			clearRetry();
			heldTarget = typeof reply.targetId === "string" && reply.targetId || target;
			failed = false;
			retryIndex = 0;
			options.onStatus(reply);
			if (kind !== "renew") options.onAcquired(reply, heldTarget, kind === "reconnect" ? "reconnect" : "acquire");
			ensureRenew();
			return;
		}
		clearRenew();
		heldTarget = null;
		const message = reply && typeof reply.error === "string" && reply.error || "watch request failed";
		const willRetry = options.visible() && desiredTarget != null && retryIndex < retryDelaysMs.length;
		options.onError(message, { willRetry });
		if (willRetry) {
			const delay = retryDelaysMs[retryIndex];
			retryIndex += 1;
			clearRetry();
			retryTimer = setTimeout(() => {
				retryTimer = null;
				if (disposed) return;
				if (!options.visible() || !options.supported() || desiredTarget == null) return;
				issue("acquire", desiredTarget);
			}, delay);
		} else failed = true;
	}
	function sync(raw) {
		if (disposed) return;
		cancelStop();
		const t = normalizeTarget(raw);
		if (!t || !options.visible() || !options.supported()) return;
		if (heldTarget === t) {
			ensureRenew();
			return;
		}
		if (inFlight && inFlight.target === t) return;
		if (retryTimer != null && desiredTarget === t) return;
		if (desiredTarget !== t || failed) {
			retryIndex = 0;
			failed = false;
			clearRetry();
		}
		desiredTarget = t;
		if (inFlight) abortInFlight();
		issue("acquire", t);
	}
	function reconnect(raw) {
		if (disposed) return;
		cancelStop();
		const t = normalizeTarget(raw);
		if (!t || !options.visible() || !options.supported()) return;
		clearRetry();
		clearRenew();
		abortInFlight();
		failed = false;
		retryIndex = 0;
		desiredTarget = t;
		heldTarget = null;
		issue("reconnect", t);
	}
	function deactivate(immediate) {
		if (disposed) return;
		clearRetry();
		clearRenew();
		abortInFlight();
		heldTarget = null;
		desiredTarget = null;
		failed = false;
		retryIndex = 0;
		if (immediate) {
			sendStop();
			return;
		}
		cancelStop();
		stopTimer = setTimeout(() => {
			stopTimer = null;
			sendStop();
		}, stopGraceMs);
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		clearRetry();
		clearRenew();
		cancelStop();
		abortInFlight();
		heldTarget = null;
		desiredTarget = null;
		sendStop();
	}
	return {
		sync,
		reconnect,
		deactivate,
		dispose
	};
}

//#endregion
//#region src/client/live-view.ts
/**
* 显示决策，优先级 pending > error > stale > 隐藏。stale 沿用旧口径：
* `lastTs > 0 && now - lastTs > budget`，分钟数 `max(1, round(age/60000))`。
* requestAnimationFrame 不参与状态判断——沉默没有事件，只能按时钟算。
*/
function stalePillView(state, copy) {
	if (state.pending) return {
		show: true,
		stale: false,
		label: copy.reconnecting,
		buttonText: copy.reconnect,
		disabled: true,
		errorTitle: ""
	};
	if (state.error) return {
		show: true,
		stale: false,
		label: copy.reconnectFailed(state.error),
		buttonText: copy.reconnect,
		disabled: false,
		errorTitle: state.error
	};
	const age = state.lastTs > 0 ? state.now - state.lastTs : 0;
	if (state.lastTs > 0 && age > state.budget) {
		const mins = Math.max(1, Math.round(age / 6e4));
		return {
			show: true,
			stale: true,
			label: `${copy.staleTitle} · ${copy.staleAgo(mins)}`,
			buttonText: copy.reconnect,
			disabled: false,
			errorTitle: ""
		};
	}
	return {
		show: false,
		stale: false,
		label: "",
		buttonText: copy.reconnect,
		disabled: false,
		errorTitle: ""
	};
}
/**
* pill 节点终身唯一：div > span + button 建一次，update 只改属性、绝不重建。
* 未挂载时 update 也照常写入——挂载那一刻显示的就是最新状态（不闪）。
*/
function createStalePill(doc, copy, onReconnect) {
	const root = doc.createElement("div");
	const label = doc.createElement("span");
	const button = doc.createElement("button");
	root.appendChild(label);
	root.appendChild(button);
	button.addEventListener("click", () => {
		if (!button.disabled) onReconnect();
	});
	const update = (u) => {
		root.style.display = u.show ? "" : "none";
		root.classList.toggle("is-stale", u.stale);
		label.textContent = u.label;
		button.textContent = u.buttonText;
		button.disabled = u.disabled;
		if (u.errorTitle) button.title = u.errorTitle;
		else button.removeAttribute("title");
	};
	return {
		root,
		label,
		button,
		update
	};
}
/**
* 主视图早退 key：只序列化渲染字段。lastActive/capturing 这类心跳字段明确不参与——
* 它们每秒都在变，参与进来就等于每帧重建。
*/
function liveMainKey(input) {
	const c = input.current;
	return JSON.stringify([
		c.targetId ?? "",
		c.title ?? "",
		c.url ?? "",
		c.vw ?? 0,
		c.vh ?? 0,
		input.isPinned,
		input.trackAll,
		input.captureBackend,
		input.streamGeneration,
		input.streamState,
		input.streamMime,
		input.streamEngineUnsupported,
		input.hasFrame
	]);
}

//#endregion
//#region src/client/screenshot-preview.ts
const PREVIEW_MIN_SCALE = .05;
const PREVIEW_MAX_SCALE = 40;
/** Fit an image inside a viewport, centered. Invalid dimensions return null. */
function fitView(iw, ih, bw, bh) {
	if (!Number.isFinite(iw) || !Number.isFinite(ih) || !Number.isFinite(bw) || !Number.isFinite(bh)) return null;
	if (iw <= 0 || ih <= 0 || bw <= 0 || bh <= 0) return null;
	const scale = Math.min(bw / iw, bh / ih);
	return {
		scale,
		tx: (bw - iw * scale) / 2,
		ty: (bh - ih * scale) / 2
	};
}
/** Zoom around a viewport anchor, clamping the scale and keeping the anchor fixed. */
function zoomViewAt(v, cx, cy, factor) {
	const raw = v.scale * factor;
	const scale = Math.min(PREVIEW_MAX_SCALE, Math.max(PREVIEW_MIN_SCALE, raw));
	const k = scale / v.scale;
	return {
		scale,
		tx: cx - (cx - v.tx) * k,
		ty: cy - (cy - v.ty) * k
	};
}
const PREVIEW_CSS = [
	"#dsh-ego-fullscreen { position:fixed; inset:0; z-index:10000; display:flex; flex-direction:column; background:rgba(10,10,12,.96); color:#f5f5f7; }",
	".dsh-ego-fs-head { display:flex; align-items:center; gap:8px; padding:10px 14px; flex:0 0 auto; border-bottom:1px solid rgba(255,255,255,.08); }",
	".dsh-ego-fs-title { font-size:12.5px; font-weight:600; flex:1 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
	".dsh-ego-fs-hint { font-size:11px; color:#86868b; flex:0 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
	".dsh-ego-fs-btn { background:rgba(255,255,255,.12); color:#f5f5f7; border:1px solid rgba(255,255,255,.12); border-radius:7px; cursor:pointer; font-size:11px; padding:3px 9px; display:inline-flex; align-items:center; gap:4px; flex:none; white-space:nowrap; max-width:100%; transition:background .15s ease; }",
	".dsh-ego-fs-btn:hover { background:rgba(255,255,255,.2); }",
	".dsh-ego-fs-body { position:relative; flex:1 1 auto; overflow:hidden; cursor:grab; touch-action:none; }",
	".dsh-ego-fs-body.dragging { cursor:grabbing; }",
	".dsh-ego-fs-img { position:absolute; left:0; top:0; transform-origin:0 0; max-width:none; max-height:none; user-select:none; -webkit-user-select:none; pointer-events:none; border-radius:4px; box-shadow:0 8px 40px rgba(0,0,0,.55); }"
].join("");
/** Inject the overlay CSS once per document; the layer must not depend on PANEL_CSS. */
function ensurePreviewStyles(doc = document) {
	if (doc.getElementById("dsh-ego-fs-styles") !== null) return;
	const style = doc.createElement("style");
	style.id = "dsh-ego-fs-styles";
	style.textContent = PREVIEW_CSS;
	doc.head.appendChild(style);
}
const previewKeyHandlers = /* @__PURE__ */ new WeakMap();
/** Remove the overlay and its capture-phase Escape listener for this document. */
function closeFullscreenPreview(doc = document) {
	const existing = doc.getElementById("dsh-ego-fullscreen");
	if (existing) existing.remove();
	const handler = previewKeyHandlers.get(doc);
	if (handler) {
		doc.removeEventListener("keydown", handler, true);
		previewKeyHandlers.delete(doc);
	}
}
/** Open a fullscreen screenshot preview: wheel zoom at cursor, drag pan, dblclick reset, Esc close. */
function openFullscreenPreview(dataUrl, title, wt$1, doc = document) {
	if (typeof dataUrl !== "string" || dataUrl === "") return;
	closeFullscreenPreview(doc);
	ensurePreviewStyles(doc);
	const layer = doc.createElement("div");
	layer.id = "dsh-ego-fullscreen";
	const head = doc.createElement("div");
	head.className = "dsh-ego-fs-head";
	const titleEl = doc.createElement("div");
	titleEl.className = "dsh-ego-fs-title";
	titleEl.textContent = title || wt$1("fsPreviewTitle");
	head.appendChild(titleEl);
	const hintEl = doc.createElement("div");
	hintEl.className = "dsh-ego-fs-hint";
	hintEl.textContent = wt$1("fsHint");
	head.appendChild(hintEl);
	const body = doc.createElement("div");
	body.className = "dsh-ego-fs-body";
	const img = doc.createElement("img");
	img.className = "dsh-ego-fs-img";
	img.alt = title || wt$1("fsPreviewTitle");
	const view = {
		scale: 1,
		tx: 0,
		ty: 0
	};
	const apply$1 = () => {
		img.style.transform = "translate(" + view.tx + "px, " + view.ty + "px) scale(" + view.scale + ")";
	};
	const bodyBox = () => {
		const win = doc.defaultView || window;
		return {
			w: body.clientWidth || win.innerWidth,
			h: body.clientHeight || win.innerHeight
		};
	};
	const fit = () => {
		const box = bodyBox();
		const next = fitView(img.naturalWidth || 0, img.naturalHeight || 0, box.w, box.h);
		if (!next) return;
		view.scale = next.scale;
		view.tx = next.tx;
		view.ty = next.ty;
		apply$1();
	};
	const zoomAt = (cx, cy, factor) => {
		const next = zoomViewAt(view, cx, cy, factor);
		view.scale = next.scale;
		view.tx = next.tx;
		view.ty = next.ty;
		apply$1();
	};
	const zoomBy = (factor) => {
		const box = bodyBox();
		zoomAt(box.w / 2, box.h / 2, factor);
	};
	const headBtn = (label, buttonTitle, onClick) => {
		const b = doc.createElement("button");
		b.type = "button";
		b.className = "dsh-ego-fs-btn";
		b.textContent = label;
		b.title = buttonTitle;
		b.addEventListener("click", onClick);
		head.appendChild(b);
		return b;
	};
	headBtn("−", wt$1("zoomOut"), () => zoomBy(1 / 1.25));
	headBtn(wt$1("zoomReset"), wt$1("zoomReset"), () => fit());
	headBtn("+", wt$1("zoomIn"), () => zoomBy(1.25));
	headBtn("×", wt$1("closePreview"), () => closeFullscreenPreview(doc));
	img.addEventListener("load", fit);
	img.addEventListener("error", () => closeFullscreenPreview(doc));
	let dragging = false;
	let lastX = 0;
	let lastY = 0;
	body.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		dragging = true;
		lastX = e.clientX;
		lastY = e.clientY;
		body.classList.add("dragging");
		try {
			body.setPointerCapture(e.pointerId);
		} catch {}
	});
	body.addEventListener("pointermove", (e) => {
		if (!dragging) return;
		view.tx += e.clientX - lastX;
		view.ty += e.clientY - lastY;
		lastX = e.clientX;
		lastY = e.clientY;
		apply$1();
	});
	const endDrag = (e) => {
		if (!dragging) return;
		dragging = false;
		body.classList.remove("dragging");
		try {
			body.releasePointerCapture(e.pointerId);
		} catch {}
	};
	body.addEventListener("pointerup", endDrag);
	body.addEventListener("pointercancel", endDrag);
	body.addEventListener("wheel", (e) => {
		e.preventDefault();
		const rect = body.getBoundingClientRect();
		zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * .0015));
	}, { passive: false });
	body.addEventListener("dblclick", () => fit());
	img.src = dataUrl;
	body.appendChild(img);
	layer.appendChild(head);
	layer.appendChild(body);
	doc.body.appendChild(layer);
	const keyHandler = (e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			closeFullscreenPreview(doc);
		}
	};
	previewKeyHandlers.set(doc, keyHandler);
	doc.addEventListener("keydown", keyHandler, true);
}

//#endregion
//#region src/client/screenshot-locale.ts
const SCREENSHOT_COPY_EN = {
	screenshot: "Screenshot",
	screenshotHint: "Capture a high-resolution screenshot of this page and preview it full screen",
	screenshotFailed: "Screenshot failed",
	fsPreviewTitle: "Screenshot preview",
	closePreview: "Close preview",
	zoomIn: "Zoom in",
	zoomOut: "Zoom out",
	zoomReset: "Reset",
	fsHint: "Scroll to zoom · drag to pan · double-click to reset · Esc to close"
};
const SCREENSHOT_COPY_ZH = {
	screenshot: "截图",
	screenshotHint: "截取当前页面的高清截图并全屏预览",
	screenshotFailed: "截图失败",
	fsPreviewTitle: "截图预览",
	closePreview: "关闭预览",
	zoomIn: "放大",
	zoomOut: "缩小",
	zoomReset: "复位",
	fsHint: "滚轮缩放 · 拖动平移 · 双击复位 · Esc 关闭"
};

//#endregion
//#region src/client/overlay-control.ts
function summarizeTrace(value) {
	if (!value || typeof value !== "object") return "";
	const v = value;
	const id = typeof v.id === "string" && v.id !== "" ? v.id : "trace";
	const steps = Number.isFinite(Number(v.steps)) ? Number(v.steps) : 0;
	const requests = Number.isFinite(Number(v.requests)) ? Number(v.requests) : 0;
	const dropped = Number.isFinite(Number(v.requests_dropped)) ? Number(v.requests_dropped) : 0;
	const lines = ["[bcdp_record] " + id];
	lines.push("steps: " + steps + " · requests: " + requests + (dropped > 0 ? " (dropped " + dropped + ")" : ""));
	if (typeof v.duration_ms === "number" && Number.isFinite(v.duration_ms)) lines.push("duration_ms: " + Math.round(v.duration_ms));
	if (typeof v.path === "string" && v.path !== "") lines.push("trace: " + v.path);
	return lines.join("\n");
}
/** The op's value object, or the envelope itself when it is flat. */
function recordValue(res) {
	return res.value !== null && typeof res.value === "object" ? res.value : res;
}
var OverlayControl = class {
	#deps;
	#enabled = false;
	#ineligible = false;
	#targetId = "";
	#seenSeq = 0;
	#recording = false;
	#steps = 0;
	#hasTrace = false;
	#lastTrace = null;
	#busy = false;
	constructor(deps) {
		this.#deps = deps;
	}
	view() {
		return {
			enabled: this.#enabled,
			targetId: this.#targetId,
			ineligible: this.#ineligible,
			recording: this.#recording,
			steps: this.#steps,
			hasTrace: this.#hasTrace
		};
	}
	/** The worker rejected the channel: stop polling/re-injecting until reset. */
	isIneligible() {
		return this.#ineligible;
	}
	resetGate() {
		this.#ineligible = false;
	}
	#payload(extra = {}) {
		return {
			targetId: this.#targetId,
			labels: this.#deps.labels(),
			recording: this.#recording,
			steps: this.#steps,
			hasTrace: this.#hasTrace,
			...extra
		};
	}
	/** Inject the overlay on a target (or update it in place if already there). */
	async enable(targetId) {
		if (!targetId) return false;
		const res = await this.#deps.fetchOverlay("POST", this.#payload({
			enabled: true,
			targetId
		}));
		if (res && res.ok !== false && typeof res.state === "object" && res.state !== null) {
			this.#enabled = true;
			this.#targetId = targetId;
			this.#ineligible = false;
			this.#adoptUi(res.state.ui);
			return true;
		}
		if (res && typeof res.code === "string" && (res.code === "backend-unsupported" || res.code === "overlay-unsupported")) {
			this.#ineligible = true;
			this.#enabled = false;
			this.#targetId = "";
			return false;
		}
		this.#enabled = false;
		this.#targetId = "";
		this.#deps.onError?.(res && (res.error || res.code) || "overlay enable failed");
		return false;
	}
	/** Strip the overlay (disable / tab gone / unmount). */
	async detach() {
		if (!this.#enabled && this.#targetId === "") return;
		await this.#deps.fetchOverlay("POST", {
			enabled: false,
			targetId: this.#targetId
		});
		this.#enabled = false;
		this.#targetId = "";
	}
	/** Push the current labels + status line to the page. */
	async refresh() {
		if (!this.#enabled) return;
		await this.#deps.fetchOverlay("POST", this.#payload());
	}
	/**
	* Keep the overlay on the tab the panel is currently showing. Off for
	* non-persistent channels (eligible=false) and for a missing target.
	*/
	async sync(targetId, eligible) {
		if (!eligible || !targetId) {
			await this.detach();
			return;
		}
		if (this.#ineligible) return;
		if (this.#enabled && this.#targetId === targetId) return;
		await this.enable(targetId);
	}
	/** One poll tick: deliver unseen actions, refresh live status, follow tab. */
	async tick(targetId, eligible) {
		if (!eligible) {
			await this.detach();
			return;
		}
		if (this.#ineligible) {
			if (!targetId) return;
			const probe = await this.#deps.fetchOverlay("GET");
			if (!probe || probe.eligible === false) return;
			this.#ineligible = false;
		}
		await this.sync(targetId, eligible);
		if (this.#busy) return;
		this.#busy = true;
		try {
			const res = await this.#deps.fetchOverlay("GET");
			if (res && res.eligible === false) {
				this.#ineligible = true;
				this.#enabled = false;
				this.#targetId = "";
				return;
			}
			const state = res && typeof res.state === "object" ? res.state : null;
			if (state === null) return;
			const events = this.#eventsOf(state);
			for (const ev of events) {
				if (!(ev.seq > this.#seenSeq)) continue;
				this.#seenSeq = ev.seq;
				await this.#handle(ev.action, typeof state.targetId === "string" && state.targetId !== "" ? state.targetId : this.#targetId);
			}
			if (this.#recording) await this.#pollRecordStatus();
		} finally {
			this.#busy = false;
		}
	}
	#eventsOf(state) {
		if (Array.isArray(state.events)) return state.events.filter((e) => e && typeof e.seq === "number" && typeof e.action === "string");
		if (typeof state.seq === "number" && state.seq > 0 && typeof state.action === "string") return [{
			seq: state.seq,
			action: state.action
		}];
		return [];
	}
	#adoptUi(ui) {
		if (!ui || typeof ui !== "object") return;
		if (typeof ui.recording === "boolean") this.#recording = ui.recording;
		if (typeof ui.steps === "number" && Number.isFinite(ui.steps) && ui.steps >= 0) this.#steps = Math.floor(ui.steps);
		if (typeof ui.hasTrace === "boolean") this.#hasTrace = ui.hasTrace;
	}
	async #handle(action, targetId) {
		if (action === "quote") {
			if (!targetId) return;
			try {
				await this.#deps.onQuote(targetId);
			} catch (error) {
				this.#deps.onError?.(String(error?.message || error));
			}
			return;
		}
		if (action === "record") {
			await this.#toggleRecord();
			return;
		}
		if (action === "send") await this.#sendSummary();
	}
	async #toggleRecord() {
		if (!this.#recording) {
			const res$1 = await this.#deps.postRecord("start", {});
			if (!res$1 || res$1.ok === false) {
				this.#deps.onError?.(errorText(res$1, "record start failed"));
				return;
			}
			this.#recording = true;
			this.#steps = 0;
			this.#hasTrace = false;
			this.#lastTrace = null;
			await this.refresh();
			return;
		}
		const res = await this.#deps.postRecord("stop", {});
		if (!res || res.ok === false) {
			if (errorCode(res) === "not-recording") this.#recording = false;
			else this.#deps.onError?.(errorText(res, "record stop failed"));
			await this.refresh();
			return;
		}
		const v = recordValue(res);
		this.#recording = false;
		if (Number.isFinite(Number(v.steps))) this.#steps = Number(v.steps);
		this.#hasTrace = true;
		this.#lastTrace = v;
		await this.refresh();
	}
	async #pollRecordStatus() {
		const res = await this.#deps.postRecord("status", {});
		if (!res || res.ok === false) return;
		const v = recordValue(res);
		const steps = Number(v.steps_so_far);
		if (Number.isFinite(steps) && steps !== this.#steps) {
			this.#steps = Math.max(0, Math.floor(steps));
			await this.refresh();
		}
	}
	async #sendSummary() {
		if (!this.#hasTrace || this.#lastTrace === null) return false;
		const text$1 = summarizeTrace(this.#lastTrace);
		if (text$1 === "") return false;
		return await this.#deps.insertDraft(text$1) === true;
	}
};
function errorCode(res) {
	if (!res) return "";
	if (typeof res.error === "string") return res.error;
	if (res.error && typeof res.error === "object" && typeof res.error.code === "string") return res.error.code;
	return typeof res.code === "string" ? res.code : "";
}
function errorText(res, fallback) {
	if (!res) return fallback;
	if (res.error && typeof res.error === "object" && typeof res.error.message === "string") return res.error.message;
	if (typeof res.error === "string") return res.error;
	return typeof res.code === "string" ? res.code : fallback;
}

//#endregion
//#region src/client/overlay-locale.ts
/**
* src/client/overlay-locale.ts — task_5_1/5_4/5_5: the panel-side strings for
* the resident overlay (labels passed into the page program by the panel).
* Kept in a separate locale module so the hard-coded-copy ratchet does not
* count translated dictionary entries as new hard-coded UI text.
*/
const OVERLAY_COPY_EN = {
	overlayQuote: "Quote",
	overlayRecord: "Record",
	overlayStop: "Stop recording",
	overlaySend: "Send to chat",
	overlayIdle: "○ Idle",
	overlayRecording: "● Recording",
	overlaySteps: " steps"
};
const OVERLAY_COPY_ZH = {
	overlayQuote: "引用",
	overlayRecord: "录制",
	overlayStop: "停止录制",
	overlaySend: "送入对话",
	overlayIdle: "○ 空闲",
	overlayRecording: "● 录制中",
	overlaySteps: " 步"
};

//#endregion
//#region src/client/build.ts
/**
* Single source of truth for the client bundle's build id.
*
* Both halves import it: the client stamps it in the panel title, the host serves
* it from `/api/bcdp/stats` so a running renderer can notice it is behind and
* reload itself once (the module URL DSH serves has a revision that does not
* change with file contents, so the browser happily keeps an old bundle).
*
* Keep in sync with package.json — `node scripts/bump.mjs <version>` writes both.
*/
const CLIENT_BUILD = "1.38.1";

//#endregion
//#region src/client/locales.ts
/**
* src/client/locales.ts — 侧栏元数据行的词条（zh/en 双份）。
*
* 为什么单独一个文件，而不直接写进 index.ts 的 `watchZh`/`watchEn`：
* 本仓的 locale 守卫（`tests/locale-guard.test.ts`）对客户端源码做**硬编码中文
* 棘轮**，`watchZh` 里每一条中文字面量都计入基线。把新词条搬进一个**字典文件**
* （守卫约定：文件名含 `locale`/`i18n`/`copy` 或位于 `locales/` 目录即视为译文
* 所在处）既不抬高基线，也不丢词条——index.ts 在启动时把它们 `Object.assign`
* 进两个字典，`wt()` 取词路径完全不变。
*
* 键名与 spec §7 一致；`{n}` 由 `wt(key, {n})` 的占位符替换填充。
*/
/** 英文词条（缺 zh 时 `wt` 的最后回退）。 */
const SPACE_META_EN = {
	capturingOff: "not capturing",
	agoJustNow: "just now",
	agoSeconds: "{n}s ago",
	agoMinutes: "{n}m ago",
	agoHours: "{n}h ago",
	ownerAgent: "agent",
	ownerYou: "you",
	ownerSession: "session {n}",
	zoomSuffix: "{n}%",
	dprSuffix: "@{n}",
	readyLoading: "loading",
	captchaTabBadge: "⚠",
	pagesCount: "{n} pages",
	staleTitle: "Frame not updating",
	staleAgo: "last update {n}m ago",
	staleReconnect: "Reconnect",
	staleSent: "reconnecting…",
	staleReconnectFailed: "Reconnect failed · {reason}",
	tabDesc: "Live view of the agent browser driven by bcdp_* tools",
	supportOk: "Desktop support: {tool} ({caller}) · {age}s ago — a native window was driven, not this page.",
	supportRefused: "Desktop support refused {tool} ({caller}) · {code}",
	handoffTitle: "You are driving",
	handoffDetail: "the agent is paused on this page and gets it back in {n}s",
	handoffWaiting: "Waiting",
	handoffAgentControl: "The agent has control",
	handoffRelease: "Hand back",
	handoffTakeover: "Take over",
	handoffReleaseHint: "Give the page back to the agent now -- nothing is queued",
	handoffTakeoverHint: "Drive this page yourself; page-changing bcdp_* calls answer USER_CONTROLLING immediately",
	panelResizeHint: "Drag to resize this floating panel"
};
/** 中文词条。 */
const SPACE_META_ZH = {
	capturingOff: "未截流",
	agoJustNow: "刚刚",
	agoSeconds: "{n}s 前",
	agoMinutes: "{n}m 前",
	agoHours: "{n}h 前",
	ownerAgent: "agent",
	ownerYou: "你",
	ownerSession: "会话 {n}",
	zoomSuffix: "{n}%",
	dprSuffix: "@{n}",
	readyLoading: "加载中",
	captchaTabBadge: "⚠",
	pagesCount: "{n} 页",
	staleTitle: "画面未更新",
	staleAgo: "已停更 {n} 分钟",
	staleReconnect: "重连",
	staleSent: "重连中…",
	staleReconnectFailed: "重连失败 · {reason}",
	tabDesc: "实时观察 agent 浏览器画面（bcdp_* 工具）",
	supportOk: "桌面支持：{tool}（{caller}）· {age} 秒前——驱动的是原生窗口，不是本页。",
	supportRefused: "桌面支持被拒：{tool}（{caller}）· {code}",
	handoffTitle: "你正在操作",
	handoffDetail: "agent 已暂停动这个页面，{n}s 后自动交还",
	handoffWaiting: "等待指令",
	handoffAgentControl: "agent 持有控制权",
	handoffRelease: "交还",
	handoffTakeover: "我接手",
	handoffReleaseHint: "立刻把页面交回 agent——不排队、不延迟",
	handoffTakeoverHint: "自己操作这个页面；期间改页面的 bcdp_* 调用会立刻返回 USER_CONTROLLING",
	panelResizeHint: "拖动调整悬浮窗大小"
};

//#endregion
//#region src/client/link-form-locale.ts
/**
* src/client/link-form-locale.ts — 连接目标分节的新词条（形态徽标 + 两个激活下拉）。
*
* 为什么是独立字典文件：本仓 locale 守卫（tests/locale-guard.test.ts）对客户端
* 源码做硬编码中文棘轮，写进 index.ts 的 watchZh 会让基线只升不降；守卫把
* 文件名含 `locale`/`i18n`/`copy` 的文件视为译文所在处。index.ts 启动时把这两张
* 表 Object.assign 进 watchZh/watchEn，`wt()` 取词路径不变（同 ./locales）。
*/
/** 英文词条（缺 zh 时 `wt` 的最后回退）。 */
const LINK_FORM_EN = {
	linksFormHeaded: "Headed",
	linksFormHeadless: "Headless",
	linksFormUnset: "unset",
	linksFormSplit: "split",
	linksFormLegacy: "legacy alias",
	linksFormNoTarget: "no eligible target",
	linksFormHint: "Each form activates on its own: a headed target never stands in for a headless one, and an empty reservation reports no-link-for-form instead of borrowing a windowless engine.",
	linksFormStale: "the stored id no longer names a row",
	formBadgeHeaded: "HEADED",
	formBadgeHeadless: "HEADLESS",
	formBadgeShell: "SHELL"
};
/** 中文词条。 */
const LINK_FORM_ZH = {
	linksFormHeaded: "有窗",
	linksFormHeadless: "无窗",
	linksFormUnset: "未指定",
	linksFormSplit: "双储备",
	linksFormLegacy: "旧别名投影",
	linksFormNoTarget: "无可选目标",
	linksFormHint: "每种形态各自激活：有窗目标不会替无窗目标兜底，空储备报「该形态无目标」，绝不借用无窗引擎。",
	linksFormStale: "存下的 id 已不对应任何行",
	formBadgeHeaded: "有窗",
	formBadgeHeadless: "无窗",
	formBadgeShell: "无头壳"
};

//#endregion
//#region src/client/fit-locale.ts
/**
* src/client/fit-locale.ts — 「纵向填充」按钮的词条（zh/en 双份）。
*
* 单独一个文件的理由同 `headless-locale.ts`：`tests/locale-guard.test.ts` 对客户端
* 源码做硬编码中文棘轮，A-pair（{ en, zh } 内联双语）只降不升；词条放这里既不抬基线，
* 也不丢译文，`index.ts` 只引用（`Object.assign` 进 watchEn/watchZh，`wt()` 仍是唯一取词路径）。
*/
/** 每条的键与 `wt()` 的键同名。 */
const FIT_EN = {
	fitLabel: "Fill vertically",
	fitHint: "Fill the panel height and keep the current viewport aspect ratio; click again to release back to the previous size",
	fitTooNarrow: "The panel is too narrow to fill (needs 240px or more)"
};
const FIT_ZH = {
	fitLabel: "纵向填充",
	fitHint: "铺满面板高度并保持当前视口宽高比；再点一次释放回原尺寸",
	fitTooNarrow: "面板太窄，无法纵向填充（需 240px 以上）"
};

//#endregion
//#region src/client/fit.ts
/**
* src/client/fit.ts — 「纵向填充」的纯函数（T22 / P2-A）。
*
* 为什么在客户端算：面板的像素布局只有客户端知道（dock 宽、面板高、视口比例），
* 后端只该收到一个尺寸请求，所以计算留在 client，落盘仍走后端**既有**的
* `/api/bcdp/window-size`（`src/cast-server.ts:1580`）——零新增协议面（D6）。
*
* 语义照 ego 0.17.1 的 `runtime/ego-linux/src/window-fit.mjs`：
*   · 填充：贴着视口比例把窗口撑到面板高度；宽超出面板时改由宽定高（宁留竖向空档，
*     不横向溢出）。
*   · 释放：填充态一旦与当前面板/比例对不上（dock 挪了、面板重排、视口比例换了），
*     它就过期了，下一次交互释放回填充前的尺寸，而不是在一个旧比例上再填一次。
*   · 下限：可用宽 < 240 px 不给目标，按钮置灰（太窄的窗口 Chrome 自己也会夹取）。
*/
/** 低于这个面板宽度不做填充：与 ego 的 MIN_WIDTH 同量级，但面板比窗口更窄。 */
const MIN_FIT_WIDTH = 240;
/** 面板宽度变化超过这个像素数就算重排（1px 抖动不算）。 */
const FIT_PANEL_TOLERANCE_PX = 2;
/** 视口宽高比变化超过这个量就算换了比例（16:9 → 4:3 这种量级远大于它）。 */
const FIT_RATIO_EPSILON = .01;
function num(value) {
	const n = Number(value);
	return Number.isFinite(n) ? n : NaN;
}
/**
* 算「铺满面板高度、保持视口比例」的目标尺寸。
*
* @returns `null` 表示这条路径不该填充（面板宽度 < minW，或参数不可用）。
*/
function fitTarget(input) {
	const panelW = num(input && input.panelW);
	const panelH = num(input && input.panelH);
	const ratio = num(input && input.ratio);
	const minW = num(input && input.minW);
	const floor = Number.isFinite(minW) ? minW : MIN_FIT_WIDTH;
	if (!Number.isFinite(panelW) || !Number.isFinite(panelH) || !Number.isFinite(ratio)) return null;
	if (panelW <= 0 || panelH <= 0 || ratio <= 0) return null;
	if (panelW < floor) return null;
	let height = Math.round(panelH);
	let width = Math.round(height * ratio);
	if (width > panelW) {
		width = Math.round(panelW);
		height = Math.round(width / ratio);
	}
	if (width < floor || width <= 0 || height <= 0) return null;
	return {
		width,
		height
	};
}
/**
* 填充还成不成立：面板宽度/视口比例一挪，填出来的尺寸就不再贴面板了。
*
* `none` = 本来没填充；`keep` = 仍然贴；`release` = 过期了，该释放。
*/
function fitsToRelease(applied, next) {
	if (!applied) return "none";
	const panelW = num(next && next.panelW);
	if (!Number.isFinite(panelW)) return "release";
	if (Math.abs(panelW - applied.panelW) > FIT_PANEL_TOLERANCE_PX) return "release";
	const ratio = num(next && next.ratio);
	if (Number.isFinite(ratio) && Math.abs(ratio - applied.ratio) > FIT_RATIO_EPSILON) return "release";
	return "keep";
}
/**
* 按钮那一下：没填充就填，填充且仍成立就释放，填充但已过期也释放（换新尺寸）。
* 宽度不够时 `blocked`，调用方据此给一句提示而不发请求。
*/
function fitClick(input) {
	const applied = input && input.applied ? input.applied : null;
	const panelW = num(input && input.panelW);
	const ratio = num(input && input.ratio);
	if (applied) {
		const verdict = fitsToRelease(applied, {
			panelW,
			ratio
		});
		return verdict === "keep" || verdict === "release" ? { action: "release" } : { action: "release" };
	}
	const target = fitTarget(input);
	return target ? {
		action: "fit",
		target
	} : { action: "blocked" };
}

//#endregion
//#region src/cdp/window-form.ts
/** The three forms a link can offer. Order is the display/priority order. */
const WINDOW_FORMS = [
	"headed",
	"headless",
	"headless-shell"
];
/** True when value is one of the three forms (exact match, never a prefix). */
function isWindowForm(value) {
	return typeof value === "string" && WINDOW_FORMS.includes(value);
}
/**
* The forms a kind offers BY CONSTRUCTION (no override applied). The panel uses
* this for the what-could-this-row-do view; formsOfLink uses the claim view.
*/
function defaultFormsOfKind(kind, derivation = {}) {
	switch (kind) {
		case "cdp": return derivation.headlessShell === true ? ["headless"] : ["headed", "headless"];
		case "ego-cli":
		case "tabbit-cli": return ["headed"];
		case "lightpanda":
		case "obscura":
		case "moli": return ["headless"];
		default: return [];
	}
}
/**
* Normalize an explicit windows value from config/panel input: keep only real
* forms, drop duplicates, and re-order to WINDOW_FORMS so a round-trip never
* re-orders the array (['headless','headed'] and ['headed','headless'] are the
* same claim). Invalid entries are DROPPED here, never up-cast.
*/
function coerceWindowForms(raw) {
	if (!Array.isArray(raw)) return [];
	const seen = /* @__PURE__ */ new Set();
	for (const entry of raw) if (isWindowForm(entry)) seen.add(entry);
	return WINDOW_FORMS.filter((form) => seen.has(form));
}
/**
* The forms a link actually offers: explicit windows when it names any, the
* kind default otherwise. An empty / all-invalid override falls back to the
* derivation, so a partially written row still behaves like its kind.
*/
function formsOfLink(link, derivation = {}) {
	const explicit = coerceWindowForms(link.windows);
	return explicit.length > 0 ? explicit : defaultFormsOfKind(link.kind, derivation);
}

//#endregion
//#region src/client/link-form-view.ts
function text(value) {
	return typeof value === "string" ? value : "";
}
/** Forms this row claims, in display order (WINDOW_FORMS). */
function formsOfRow(row) {
	const kind = text(row.kind);
	if (kind === "") return [];
	return [...formsOfLink({
		kind,
		windows: row.windows
	})];
}
/**
* True when the row can serve the reservation. 'headless' deliberately covers
* 'headless-shell': the config carries one headless slot for both, so the
* dropdown that writes it must offer both instead of hiding shell-only rows.
*/
function servesReservation(row, reservation) {
	const forms = formsOfRow(row);
	return reservation === "headed" ? forms.includes("headed") : forms.includes("headless") || forms.includes("headless-shell");
}
function rowLabel(row) {
	const label = text(row.label);
	if (label !== "") return label;
	const kind = text(row.kind);
	return kind !== "" ? kind : text(row.id);
}
/** Options for one reservation dropdown: only rows that can actually serve it. */
function activationChoices(rows, reservation) {
	const out = [];
	for (const row of rows) {
		const id = text(row.id);
		if (id === "") continue;
		if (!servesReservation(row, reservation)) continue;
		out.push({
			id,
			label: rowLabel(row),
			disabled: row.enabled === false
		});
	}
	return out;
}
function findRow(rows, id) {
	if (id === "") return null;
	for (const row of rows) if (text(row.id) === id) return row;
	return null;
}
/** A slot id that no longer names a row is shown as unset (never a dead value). */
function liveSlot(rows, id) {
	return findRow(rows, id) === null ? "" : id;
}
/**
* What the router would use right now, projected for two <select> elements.
* Mirrors config.ts: an empty slot is derived from the alias, and the alias
* claims a reservation only when its own row can serve that form.
*/
function readActivation(rows, raw) {
	const headedRaw = liveSlot(rows, text(raw.headed));
	const headlessRaw = liveSlot(rows, text(raw.headless));
	const legacyId = text(raw.legacy);
	const legacyRow = findRow(rows, legacyId);
	return {
		headed: headedRaw !== "" ? headedRaw : legacyRow !== null && servesReservation(legacyRow, "headed") ? legacyId : "",
		headless: headlessRaw !== "" ? headlessRaw : legacyRow !== null && servesReservation(legacyRow, "headless") ? legacyId : "",
		source: headedRaw !== "" || headlessRaw !== "" ? "split" : "legacy"
	};
}
/** State after the user picks `id` (empty = unset) in one dropdown. */
function withReservation(state, reservation, id) {
	return {
		headed: reservation === "headed" ? id : state.headed,
		headless: reservation === "headless" ? id : state.headless,
		source: "split"
	};
}
/** State after activating a row: every reservation the row can serve points at it. */
function withRow(state, row) {
	const id = text(row.id);
	return {
		headed: servesReservation(row, "headed") ? id : state.headed,
		headless: servesReservation(row, "headless") ? id : state.headless,
		source: "split"
	};
}
/**
* The writes that move persisted settings from `before` to `next`.
* Both slots are pinned explicitly (so the untouched reservation cannot be
* re-derived from a link that just changed), and the legacy alias is cleared
* whenever it was set — that is the migration off legacy mode.
*/
function patchFor(raw, before, next) {
	const patch = [];
	if (next.headed !== before.headed || next.headed !== text(raw.headed)) patch.push({
		field: "activeTargetIdHeaded",
		value: next.headed
	});
	if (next.headless !== before.headless || next.headless !== text(raw.headless)) patch.push({
		field: "activeTargetIdHeadless",
		value: next.headless
	});
	if (text(raw.legacy) !== "") patch.push({
		field: "activeTargetId",
		value: ""
	});
	return patch;
}

//#endregion
//#region src/client/space-meta.ts
/**
* 「最后动作距今」。四档：<3s 刚刚｜<60s Ns 前｜<1h Nm 前｜其余 Nh 前。
*
* `lastActive <= 0` 返回 null：0 是「不知道」（worker 没采到帧），不是 1970 ——
* 显示「54 年前」比不显示更糟。
*/
function formatElapsed(lastActive, now, t) {
	const at = Number(lastActive);
	if (!Number.isFinite(at) || at <= 0) return null;
	const seconds = Math.max(0, now - at) / 1e3;
	if (seconds < 3) return t("agoJustNow");
	if (seconds < 60) return t("agoSeconds", { n: Math.floor(seconds) });
	if (seconds < 3600) return t("agoMinutes", { n: Math.floor(seconds / 60) });
	return t("agoHours", { n: Math.floor(seconds / 3600) });
}
/** `1280×720`。两个值都得是正整数，否则这一段缺席（不显示 0×0）。 */
function formatViewport(row) {
	const w = Math.round(Number(row?.viewportW));
	const h = Math.round(Number(row?.viewportH));
	if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) return null;
	return w + "×" + h;
}
/**
* `@1.25 · 80%`（DPR 与 zoom，任一缺席就只出另一半）。
*
* 只报「非常规」：100% 缩放与 DPR=1 是默认态，写出来只是噪声。
*/
function formatZoom(dpr, zoom, t) {
	const parts = [];
	const ratio = Number(dpr);
	if (Number.isFinite(ratio) && ratio > 0 && Math.abs(ratio - 1) >= .005) parts.push(t("dprSuffix", { n: Math.round(ratio * 100) / 100 }));
	const percent = Number(zoom);
	if (Number.isFinite(percent) && percent > 0 && Math.round(percent) !== 100) parts.push(t("zoomSuffix", { n: Math.round(percent) }));
	return parts.length === 0 ? null : parts.join(" · ");
}
/** 加载态：只有 `loading` 值得说；interactive/complete 是正常态，不占位。 */
function formatReadyState(state, t) {
	return state === "loading" ? t("readyLoading") : null;
}
/**
* 谁在驱动：`agent` / `你`，带会话时追加 `· 会话 a1b2`（会话 id 只取前 4 位——
* 全 id 会把这行撑爆，而侧栏要的是「是不是我刚发起的那轮」，不是可复制的句柄）。
*/
function formatOwner(owner, t) {
	const source = owner?.source;
	const who = source === "agent" ? t("ownerAgent") : source === "operator" ? t("ownerYou") : null;
	const raw = typeof owner?.sessionId === "string" ? owner.sessionId.trim() : "";
	const session = raw === "" ? null : t("ownerSession", { n: raw.slice(0, 4) });
	if (who === null && session === null) return null;
	return [who, session].filter((part) => part !== null).join(" · ");
}
/** 该 tab 是否在被截流：只有明确的 `false` 值得说（`true`/未知都是常态）。 */
function formatCapturing(capturing, t) {
	return capturing === false ? t("capturingOff") : null;
}
/**
* 一整行：viewport · 设备 · 距今 · 加载态 · 未截流 · 谁在驱动。
*
* 顺序是刻意的：越靠左越是「这页是什么」，越靠右越是「谁在动它」；窄面板下
* 尾部先被省略号吃掉，用户仍能读到尺寸与时间。
*/
function formatSpaceMeta(input, now, t) {
	const row = input.row ?? null;
	const segments = [];
	const viewport = formatViewport(row);
	if (viewport !== null) segments.push({
		key: "viewport",
		text: viewport
	});
	const device = formatZoom(row?.dpr, row?.zoom, t);
	if (device !== null) segments.push({
		key: "device",
		text: device
	});
	const elapsed = formatElapsed(row?.lastActive, now, t);
	if (elapsed !== null) segments.push({
		key: "elapsed",
		text: elapsed
	});
	const ready = formatReadyState(row?.readyState, t);
	if (ready !== null) segments.push({
		key: "ready",
		text: ready
	});
	const capturing = formatCapturing(row?.capturing, t);
	if (capturing !== null) segments.push({
		key: "capturing",
		text: capturing
	});
	const owner = formatOwner(input.owner, t);
	if (owner !== null) segments.push({
		key: "owner",
		text: owner
	});
	return segments;
}
/** 分段拼成一行（两处渲染共用，保证浮窗与 Tab 逐字一致）。 */
function joinMeta(segments) {
	return segments.map((segment) => segment.text).filter((text$1) => text$1 !== "").join(" · ");
}
/** tab 条尾部的 `N 页`。0 页时不显示（空态已经有自己的文案）。 */
function formatPageCount(count, t) {
	const n = Math.floor(Number(count));
	if (!Number.isFinite(n) || n <= 0) return null;
	return t("pagesCount", { n });
}
/** `lastActive` 归一化到秒：spaces 每 ~500ms 一推，毫秒尾数只会让渲染白白比出差异。 */
function truncateLastActive(rows) {
	for (const row of rows) {
		const value = Number(row?.lastActive);
		row.lastActive = Number.isFinite(value) && value > 0 ? Math.floor(value / 1e3) * 1e3 : 0;
	}
	return rows;
}
function createSpacesCoalescer(flush, delayMs = 300) {
	let timer = null;
	let pending = null;
	const stop = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};
	return {
		push(rows) {
			pending = rows;
			stop();
			timer = setTimeout(() => {
				timer = null;
				const next = pending;
				pending = null;
				if (next !== null) flush(next);
			}, delayMs);
		},
		cancel() {
			stop();
			pending = null;
		}
	};
}

//#endregion
//#region src/client/handoff-bar.ts
const HIDE = {
	show: false,
	active: false,
	tone: "idle",
	titleKey: "",
	titleParams: {},
	detailKey: "",
	detailParams: {},
	buttons: []
};
/**
* 续期语义：`remainingMs` 是 host 算好的剩余时间，客户端只做展示取整。
* 时钟偏移、跨机调度都不参与——面板与服务端同进程，`status` 回包就是权威。
*/
function handoffBarModel(lease, now = Date.now()) {
	if (!lease || typeof lease !== "object") return HIDE;
	const owner = typeof lease.owner === "string" ? lease.owner : "";
	if (!(owner === "human" || owner === "agent" || owner === "none")) return HIDE;
	const remainingMs = Number.isFinite(lease.remainingMs) ? Math.max(0, Number(lease.remainingMs)) : Number.isFinite(lease.expiresAt) ? Math.max(0, Number(lease.expiresAt) - now) : 0;
	if (lease.handoffActive === true || owner === "human" && remainingMs > 0) return {
		show: true,
		active: true,
		tone: "active",
		titleKey: "handoffTitle",
		titleParams: {},
		detailKey: "handoffDetail",
		detailParams: { n: Math.max(1, Math.ceil(remainingMs / 1e3)) },
		buttons: [{
			op: "release",
			labelKey: "handoffRelease",
			kind: "primary"
		}]
	};
	return {
		show: true,
		active: false,
		tone: "idle",
		titleKey: owner === "none" ? "handoffWaiting" : "handoffAgentControl",
		titleParams: {},
		detailKey: "",
		detailParams: {},
		buttons: [{
			op: "takeover",
			labelKey: "handoffTakeover",
			kind: "quiet"
		}]
	};
}
/**
* 按钮按下去之后会发生什么，一句话说清（title 属性用它）：
* 两个动词都不排队、不重试，所以也不该让人以为按了会「稍后生效」。
*/
function handoffButtonHint(op) {
	return op === "release" ? "handoffReleaseHint" : "handoffTakeoverHint";
}

//#endregion
//#region src/client/session-phase.ts
/** The CSS class each phase puts on the panel's status element. */
const PHASE_CLASS = {
	arming: "dsh-ego-arming",
	acting: "dsh-ego-busy",
	settling: "dsh-ego-settling",
	handoff: "dsh-ego-handoff"
};
/**
* The phase implied by one snapshot of facts.
*
* Precedence is deliberate and total:
*   1. a held human lease outranks everything (the person IS driving);
*   2. this session's own focus means the agent is acting;
*   3. a focus that belongs to ANOTHER session means nothing is being driven here -> settling;
*   4. no focus at all -> arming.
*/
function sessionPhase(facts) {
	if (facts.handoffOwner === "human") return "handoff";
	const focus = facts.focusSessionId || "";
	if (focus) return facts.sessionId && focus === facts.sessionId ? "acting" : "settling";
	return "arming";
}
/**
* A tracker that turns fact snapshots into transitions and counts its own class writes.
*
* The counter is not decoration: task_42's promise is "a phase change touches the class list ONCE",
* and a promise about write counts is only testable if the writes are counted where they happen. The
* caller applies `phase` by writing `classList.toggle(PHASE_CLASS[phase], true)` and clearing the
* others; it must skip that work entirely when `changed` is false.
*/
function createPhaseTracker() {
	let current = null;
	let writes = 0;
	return {
		observe(facts) {
			const next = sessionPhase(facts);
			if (next === current) return {
				phase: next,
				changed: false,
				writes: 0
			};
			current = next;
			writes += 1;
			return {
				phase: next,
				changed: true,
				writes: 1
			};
		},
		get phase() {
			return current;
		},
		get writes() {
			return writes;
		}
	};
}

//#endregion
//#region src/client/index.ts
const bcdpRouteBase = (function() {
	try {
		const base = document.querySelector("base[href]");
		if (!base) return "";
		const path = new URL(base.getAttribute("href") || "./", document.baseURI).pathname.replace(/\/+$/, "");
		return path === "/" ? "" : path;
	} catch (e) {
		return "";
	}
})();
const bcdpRoute = function(path) {
	return bcdpRouteBase + path;
};
const fetchBcdp = function(path, init) {
	return fetch(bcdpRoute(path), init);
};
const React = require("react");
let runtimeClient = null;
let createSnapshotStore = null;
function ensureSnapshotStoreCreator() {
	if (createSnapshotStore !== null) return createSnapshotStore;
	try {
		runtimeClient = require("@deepseek-ai/dsh-client-store");
		createSnapshotStore = runtimeClient.createSnapshotStore;
	} catch (e) {
		createSnapshotStore = function(initial) {
			let value = initial;
			let listeners = [];
			return {
				subscribe: function(fn) {
					listeners.push(fn);
					return function() {
						listeners = listeners.filter(function(l) {
							return l !== fn;
						});
					};
				},
				getSnapshot: function() {
					return value;
				},
				update: function(fn) {
					value = fn(value);
					for (let i = 0; i < listeners.length; i++) listeners[i]();
				}
			};
		};
	}
	return createSnapshotStore;
}
const useSyncExternalStore = React.useSyncExternalStore;
const useRef = React.useRef;
function bindSnapshotSelector(source) {
	const subscribe = function(fn) {
		return source.subscribe(fn);
	};
	const getSnapshot = function() {
		return source.getSnapshot();
	};
	return function useSelector(sel, eq) {
		const snapshot = useSyncExternalStore(subscribe, getSnapshot);
		const prevSnapshotRef = useRef();
		const prevSelectedRef = useRef();
		if (prevSnapshotRef.current !== snapshot) {
			prevSnapshotRef.current = snapshot;
			prevSelectedRef.current = sel(snapshot);
		}
		return prevSelectedRef.current;
	};
}
const inject = [
	"slots",
	"locale",
	"connection",
	"sessions",
	"conversation"
];
const _egoLocale = (function() {
	try {
		return (navigator.language || "").startsWith("zh") ? "zh" : "en";
	} catch {
		return "en";
	}
})();
const watchEn = {
	title: "Agent Browser",
	titleLive: "Agent Browser · Live",
	liveView: "Live view",
	pinned: "Pinned",
	realtime: "Live",
	noScreenshot: "(no screenshot — about:blank or browser not rendering)",
	engineUnsupportedBanner: "(live view unsupported on this engine — Lightpanda renders text; use bcdp_snapshot / bcdp_screenshot instead)",
	engineUnsupportedPick: "picking is unsupported on this engine (no Overlay / no live view) — use bcdp_snapshot to locate elements",
	streamMseUnsupported: "This browser can't play this H.264 stream (MSE unsupported)",
	streamDisconnected: "Video stream disconnected",
	streamConnectFailed: "Video stream connect failed",
	noActivePages: "No active browser pages",
	noActiveHint: "Pages will appear here as the agent browses with bcdp_*",
	openExternal: "Open real page",
	raiseWindow: "Pop out window",
	raiseWindowHint: "Raise the agent browser as a real window (a headless instance is replaced by a visible one on the same profile)",
	pickMode: "Pick element",
	pickModeHint: "Click an element in the live page to quote it into the conversation",
	picking: "Picking… click an element in the page",
	picked: "Element captured",
	pickFailed: "Pick failed",
	pickQuoted: "✓ Quoted to composer",
	pickBarQuote: "Quote to chat Ctrl+J",
	pickDeliverFailed: "Delivery failed",
	...OVERLAY_COPY_EN,
	noUrl: "No URL to open",
	closeTab: "Close tab",
	closeFailed: "Close failed: ",
	newTab: "(new tab)",
	history: "Browsing history",
	historyHide: "Hide history",
	historyShow: "Show history",
	noHistory: "No browsing history",
	current: "current",
	atQuote: "Quote whole page as an anchor report (@)",
	atQuoted: "✓ Page anchor report quoted",
	atQuoteFailed: "Anchor report failed",
	refresh: "Refresh",
	backToLive: "← Back to live",
	dragHint: "Drag to move panel",
	loginTitle: "If the page asks you to sign in, log in in the {where} on your desktop.",
	loginBtn: "Logged in, save",
	loginSaving: "Saving…",
	loginSaved: "Saved {n} sessions",
	loginNotConnected: "Browser not connected",
	loginFailed: "Save failed",
	loginDismiss: "Dismiss",
	captchaTitle: "⚠️ CAPTCHA detected",
	captchaHint: "Complete the verification manually in the {where}; the agent will continue after that.",
	whereCdp: "“{label}” browser window",
	whereEgo: "ego browser window",
	whereTabbit: "Tabbit browser window",
	whereLocal: "managed Chrome window",
	whereGeneric: "the ego-LITE browser window (plain Chrome, no space button — NOT your ego app)",
	loginHeadless: "The active target is Lightpanda (headless) — there is no window to sign in or verify in. Switch to a headed target (CDP endpoint / local Chrome / ego CLI / Tabbit).",
	loginSelfPersist: "This browser keeps the login in its own profile — nothing to save here.",
	captchaDismiss: "Dismiss",
	hintReset: "Reset · scroll to pan · Ctrl+scroll to zoom · double-click to reset",
	liveImgHint: "Wheel zooms · hold-drag pans · zoom all the way out or double-click to reset",
	hintPan: "Ctrl+scroll to zoom · Ctrl+drag to pan · double-click to reset",
	hintScroll: "Ctrl+drag to pan · scroll to pan",
	hintNotCaptured: "Not captured · operation not delivered · click again to recover",
	failed: "failed",
	stale: "⚠ Not captured",
	captured: "Captured",
	fabTitle: "Agent Browser live view",
	settingsTitle: "Show settings",
	settingsHide: "Hide settings",
	famTitle: "CDP Browser",
	famIsolate: "Space isolation",
	famIsolateDesc: "Off = persistent profile (logins survive restarts); on = isolated sandbox",
	famIdle: "Auto-stop idle browser (minutes, 0 = off)",
	famIdleDesc: "Stops the backing browser after N minutes without a bcdp_* call; relaunches on demand",
	linksTitle: "Connection targets (order = priority)",
	linksEmpty: "No targets yet — add the first one with the form below",
	linksEnabled: "Enabled",
	linksActive: "active",
	badgeLpHeadless: "LP·headless",
	linksAddCdp: "Add CDP endpoint",
	linksAddCli: "Add local ego CLI",
	linksAddLp: "Add Lightpanda (managed)",
	linksAddLpExists: "The Lightpanda link already exists — local-only, one per machine",
	...OBSCURA_COPY_EN,
	...MOLI_COPY_EN,
	linksAddTabbit: "Add Tabbit CLI",
	linksAddTabbitExists: "The Tabbit link already exists — local-only, one per machine",
	linksTabbitPathHint: "Empty = auto-detect (%LOCALAPPDATA%\\Tabbit\\LocalAgent\\bin)",
	linksLpPathHint: "Empty = auto (PATH → ~/.local/bin; Windows runs it inside WSL2)",
	linksLpHeadlessHint: "Headless quick-trial engine — no manual fallback (login/captcha). Early in the order = quick trials use it; after the headed kinds (CDP / local Chrome / ego CLI) = backstop first.",
	linksLpRemoteWarn: "Activating a Lightpanda link under cdpMode=remote fails with mode-kind-mismatch",
	linksAddCliExists: "The local ego CLI link already exists — local-only, one per machine",
	linksEndpoint: "Endpoint",
	linksEndpointHint: "http(s)://host:port or ws(s)://…",
	linksEndpointInvalid: "Invalid endpoint — not saved",
	linksCliPath: "ego CLI path",
	linksCliPathHint: "Empty = auto-detect (PATH → app bundle → bundled runtime)",
	linksLabel: "Label",
	linksRemove: "Remove",
	linksMoveUp: "Move up",
	linksMoveDown: "Move down",
	linksProbe: "Probe",
	linksProbing: "Probing…",
	linksProbeOk: "reachable",
	linksProbeFail: "unreachable",
	linksLimitReached: "The sequence is capped at {n} entries",
	linksWriteFailed: "Save failed — the settings layer rejected this write",
	linksCliRemoteWarn: "Activating an ego CLI link under cdpMode=remote fails with mode-kind-mismatch",
	linksCliSdk: "Use bundled harness",
	linksDisabledHint: "Disabled — enable it before activating",
	linksActivate: "activate",
	linksLocalRow: "Local Chrome (managed)",
	linksLocalEnableHint: "Checked = auto mode may fall back to the managed local browser when the activated target is unreachable",
	pickCardTitle: "Browser picks",
	pickCardElements: "{n} element(s) picked",
	pickCardRemove: "Remove these picks",
	pickCardSnapshotTag: "(capture-time snapshot)",
	pickCardRecapture: "Recapture",
	pickCardRecaptureHint: "Re-read this tab and overwrite the quoted report (same @ token)",
	pickCardLive: "live",
	trackAllOn: "全模式 · 全部 tab",
	trackAllOff: "仅激活 tab",
	trackAllHintOn: "全模式：space 内每个 tab 都单独报图，外框标出当前激活的那个。点一下回到仅激活。",
	trackAllHintOff: "仅激活：只报激活 tab 的图。点一下切到全模式（track every tab）。",
	pageRefresh: "Reload page",
	pageRefreshHint: "Reload the agent page itself (Page.reload)",
	openUrl: "Open URL",
	openUrlHint: "Navigate the agent page to a URL",
	openUrlPrompt: "URL to open in the agent browser",
	sizeSyncOff: "🔒 Size lock",
	sizeSyncOn: "🔓 Size sync",
	sizeSyncHint: "Unlocked: dragging this panel resizes the REAL ego-LITE browser window (plain Chrome, no space button). Click again to lock.",
	sizePresets: "Presets",
	sizePresetsHint: "Resize the ego-LITE browser window to a fixed aspect ratio",
	maximizeWindow: "Maximize",
	maximizeHint: "Maximize the real ego-LITE browser window",
	resizeHint: "Drag to resize the real agent browser window",
	sizeApiOutdated: "Size API not ready — restart DSH to load the new host build",
	actionFailed: "Action failed"
};
const watchZh = {
	title: "CDP 浏览器",
	titleLive: "CDP 浏览器 · 实时",
	liveView: "只读观察窗",
	pinned: "已固定查看",
	realtime: "正在实时浏览",
	noScreenshot: "（暂无截图 — about:blank 或浏览器未渲染）",
	engineUnsupportedBanner: "（当前引擎不支持实时画面 — Lightpanda 为文本渲染，可用 bcdp_snapshot / bcdp_screenshot 查看）",
	engineUnsupportedPick: "当前引擎不支持面板点选（无 Overlay/无实时画面）— 请用 bcdp_snapshot 定位元素",
	streamMseUnsupported: "当前浏览器不支持此 H.264 流",
	streamDisconnected: "视频流已断开",
	streamConnectFailed: "视频流连接失败",
	noActivePages: "暂无活跃浏览器页",
	noActiveHint: "当 agent 开始用 bcdp_* 操作网页时，这里会实时显示",
	openExternal: "⧉ 打开真实页",
	raiseWindow: "弹出窗口",
	raiseWindowHint: "把 agent 浏览器弹出为真实窗口（无头实例会被同 Profile 的有头实例替换，标签页保留）",
	pickMode: "选择元素",
	pickModeHint: "在实时页面里点选一个元素，引用到对话",
	picking: "点选中…请点击页面里的元素",
	picked: "已捕获元素",
	pickFailed: "点选失败",
	pickQuoted: "✓ 已引用到输入框",
	pickBarQuote: "引用到对话 Ctrl+J",
	pickDeliverFailed: "投递失败",
	...OVERLAY_COPY_ZH,
	noUrl: "无可打开的地址",
	closeTab: "关闭标签",
	closeFailed: "关闭失败：",
	newTab: "(新标签页)",
	history: "历史浏览轨迹",
	historyHide: "收起历史轨迹",
	historyShow: "历史浏览轨迹",
	noHistory: "暂无浏览记录",
	current: "当前",
	atQuote: "将整页引用为锚点报告（@）",
	atQuoted: "✓ 整页锚点报告已引用",
	atQuoteFailed: "锚点报告失败",
	refresh: "刷新",
	backToLive: "← 返回实时",
	dragHint: "拖动移动面板",
	loginTitle: "需要账号登录时，请到桌面上那个 {where} 完成登录。",
	loginBtn: "已登录，保存",
	loginSaving: "保存中…",
	loginSaved: "已保存 {n} 条会话",
	loginNotConnected: "未连接浏览器",
	loginFailed: "保存失败",
	loginDismiss: "关闭提示",
	captchaTitle: "⚠️ 检测到人机验证",
	captchaHint: "请在桌面那个 {where} 手动完成验证，agent 会继续。",
	whereCdp: "「{label}」浏览器窗口",
	whereEgo: "ego 浏览器窗口",
	whereTabbit: "Tabbit 浏览器窗口",
	whereLocal: "本机 Chrome 窗口（受管启动）",
	whereGeneric: "agent 浏览器窗口",
	loginHeadless: "当前激活的是 Lightpanda（无头引擎），没有可登录/验证的窗口；请切换到有头目标（CDP 端点 / 本机 Chrome / ego CLI / Tabbit）。",
	loginSelfPersist: "登录态保存在该浏览器自己的 profile 里，无需手动落盘。",
	captchaDismiss: "关闭提示",
	hintReset: "已复位 · 滚轮滚动页面 · Ctrl+滚轮缩放 · 双击复位",
	liveImgHint: "滚轮缩放 · 按住拖动平移 · 缩小到最小或双击复位",
	hintPan: "Ctrl+滚轮缩放 · Ctrl+拖动平移 · 双击复位",
	hintScroll: "Ctrl+拖动平移 · 滚轮滚动页面",
	hintNotCaptured: "画面未接管 · 本次操作未送达 · 再点一次即可恢复",
	failed: "失败",
	stale: "⚠ 未接管",
	captured: "已接管",
	fabTitle: "CDP 浏览器实时视图",
	settingsTitle: "展开设置",
	settingsHide: "收起设置",
	famTitle: "CDP 浏览器",
	famIsolate: "空间隔离",
	famIsolateDesc: "关 = 持久化配置（重启保留登录态）；开 = 每次隔离沙箱",
	famIdle: "空闲自动停止（分钟，0 = 不停）",
	famIdleDesc: "超过 N 分钟没有 bcdp_* 调用即停止后台浏览器，下次调用按需重启",
	linksTitle: "连接目标（顺序即优先级）",
	linksEmpty: "暂无目标——用下方表单添加第一个连接目标",
	linksEnabled: "启用",
	linksActive: "已激活",
	badgeLpHeadless: "LP·无头",
	linksAddCdp: "添加 CDP 端点",
	linksAddCli: "添加本机 ego CLI",
	linksAddLp: "添加 Lightpanda（受管）",
	linksAddLpExists: "Lightpanda 连接已存在——仅限本机，一台机器只允许一条",
	...OBSCURA_COPY_ZH,
	...MOLI_COPY_ZH,
	linksAddTabbit: "添加 Tabbit CLI",
	linksAddTabbitExists: "Tabbit 连接已存在——仅限本机，一台机器只允许一条",
	linksTabbitPathHint: "留空 = 自动检测 (%LOCALAPPDATA%\\Tabbit\\LocalAgent\\bin)",
	linksLpPathHint: "留空 = 自动检测（PATH → ~/.local/bin；Windows 经 WSL2）",
	linksLpHeadlessHint: "无头快速试验引擎：无法人工兜底（登录/验证码）。排前面 = 快速场景优先用它；排在有头类型（CDP/本机 Chrome/ego CLI）后 = 兜底优先。",
	linksLpRemoteWarn: "cdpMode=remote 时激活 Lightpanda 行会报 mode-kind-mismatch",
	linksAddCliExists: "本机 ego CLI 连接已存在——仅限本机，一台机器只允许一条",
	linksEndpoint: "端点",
	linksEndpointHint: "http(s)://主机:端口 或 ws(s)://…",
	linksEndpointInvalid: "端点无效，未保存",
	linksCliPath: "ego CLI 路径",
	linksCliPathHint: "留空 = 自动检测（PATH → 应用包 → 内置运行时）",
	linksLabel: "标签",
	linksRemove: "删除",
	linksMoveUp: "上移",
	linksMoveDown: "下移",
	linksProbe: "探测",
	linksProbing: "探测中…",
	linksProbeOk: "可达",
	linksProbeFail: "不可达",
	linksLimitReached: "连接序列最多 {n} 条",
	linksWriteFailed: "保存失败——设置层拒绝了这次写入",
	linksCliRemoteWarn: "cdpMode=remote 时激活 ego CLI 会报 mode-kind-mismatch",
	linksCliSdk: "使用内置 harness",
	linksDisabledHint: "已停用——先勾选启用才能激活",
	linksActivate: "激活",
	linksLocalRow: "本机 Chrome（受管启动）",
	linksLocalEnableHint: "勾选 = 允许 auto 模式在激活目标不可达时回落本机启动",
	pickCardTitle: "浏览器点选内容",
	pickCardElements: "已选 {n} 个元素",
	pickCardRemove: "移除这段点选",
	pickCardSnapshotTag: "（点击时快照）",
	pickCardRecapture: "重抓快照",
	pickCardRecaptureHint: "重新读取这个 tab 并覆盖引用的报告（@ token 不变）",
	pickCardLive: "实时",
	trackAllOn: "全模式 · 全部 tab",
	trackAllOff: "仅激活 tab",
	trackAllHintOn: "全模式：space 内每个 tab 都单独出图，外框标出当前激活的那个；再点一下回到仅激活。",
	trackAllHintOff: "仅激活：只出激活 tab 的图；点一下切到全模式（所有 tab 都跟踪）。",
	pageRefresh: "刷新页面",
	pageRefreshHint: "重新加载 agent 当前页面（Page.reload）",
	openUrl: "打开网址",
	openUrlHint: "让 agent 页面跳转到指定网址",
	openUrlPrompt: "要在 agent 浏览器里打开的网址",
	sizeSyncOff: "🔒 锁定尺寸",
	sizeSyncOn: "🔓 尺寸同步",
	sizeSyncHint: "解锁后拖动面板会直接改变 agent 浏览器真实窗口大小；再点一下锁定。",
	sizePresets: "尺寸预设",
	sizePresetsHint: "按固定比例设置 agent 浏览器窗口",
	maximizeWindow: "最大化",
	maximizeHint: "最大化真实 agent 浏览器窗口",
	resizeHint: "拖动调整 agent 浏览器窗口大小",
	sizeApiOutdated: "尺寸接口未就绪：请重启 DSH 以加载最新 host 构建",
	actionFailed: "操作失败"
};
const watchDict = {
	en: watchEn,
	zh: watchZh
};
Object.assign(watchEn, SPACE_META_EN);
Object.assign(watchZh, SPACE_META_ZH);
Object.assign(watchEn, LINK_FORM_EN);
Object.assign(watchZh, LINK_FORM_ZH);
Object.assign(watchEn, FIT_EN);
Object.assign(watchZh, FIT_ZH);
Object.assign(watchEn, SCREENSHOT_COPY_EN);
Object.assign(watchZh, SCREENSHOT_COPY_ZH);
/**
* 动作药丸取词：host 送来的 {zh,en} 对，按当前界面语言挑一个。
* 不塞进 watchEn/watchZh 是因为这些词**由 host 侧单一真源产生**
* （`TOOL_ACTION_LABELS`），客户端只做选择，不做第二份表。
*/
function pickActionLabel(label) {
	if (!label || typeof label !== "object") return "";
	return _egoLocale === "zh" ? label.zh || label.en || "" : label.en || label.zh || "";
}
function wt(key, params = void 0) {
	let text$1 = (watchDict[_egoLocale] || watchEn)[key] || watchEn[key] || key;
	if (params) for (const k in params) text$1 = text$1.replace(new RegExp("{" + k + "}", "g"), String(params[k]));
	return text$1;
}
function linkWhere(link) {
	const kind = link && link.kind || "";
	const label = link && link.label || "";
	if (kind === "lightpanda") return "";
	if (kind === "ego-cli") return wt("whereEgo");
	if (kind === "tabbit-cli") return wt("whereTabbit");
	if (kind === "localhost" || kind === "local") return wt("whereLocal");
	if (label) return wt("whereCdp", { label });
	return wt("whereGeneric");
}
function linkLoginLine(link) {
	if ((link && link.kind) === "lightpanda") return wt("loginHeadless");
	return wt("loginTitle", { where: linkWhere(link) });
}
function linkCaptchaLine(link) {
	if ((link && link.kind) === "lightpanda") return wt("loginHeadless");
	return wt("captchaHint", { where: linkWhere(link) });
}
function linkFlushable(link) {
	const kind = link && link.kind || "";
	return kind !== "ego-cli" && kind !== "tabbit-cli" && kind !== "lightpanda";
}
const SPACES_ROUTE = bcdpRoute("/api/bcdp/spaces");
const TRACKING_ROUTE = bcdpRoute("/api/bcdp/tracking");
const SWITCH_TAB_ROUTE = bcdpRoute("/api/bcdp/switch-tab");
const HANDOFF_ROUTE = bcdpRoute("/api/bcdp/handoff");
const EGO_CLOSE_ROUTE = bcdpRoute("/api/bcdp/close");
const WATCH_START_ROUTE = bcdpRoute("/api/bcdp/watch/start");
const WATCH_SWITCH_ROUTE = bcdpRoute("/api/bcdp/watch/switch");
const WATCH_STOP_ROUTE = bcdpRoute("/api/bcdp/watch/stop");
const WATCH_STATUS_ROUTE = bcdpRoute("/api/bcdp/watch/status");
const VIDEO_ROUTE = bcdpRoute("/api/bcdp/video");
const CLI_FRAME_ROUTE = bcdpRoute("/api/bcdp/cli-frame");
const CLI_FRAME_TARGET_ID = "__cli_frame__";
function postJson(path, body) {
	return fetch(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body || {})
	}).then(function(res) {
		return res.json().catch(function() {
			return {};
		});
	});
}
const SCREENSHOT_ROUTE = bcdpRoute("/api/bcdp/screenshot");
/** Ask the host for a high-resolution screenshot of one tab. '' on failure or unsupported channel. */
function captureHighResScreenshot(targetId) {
	if (typeof targetId !== "string" || targetId === "") return Promise.resolve("");
	return postJson(SCREENSHOT_ROUTE, { targetId }).then(function(res) {
		if (res && res.ok === true && typeof res.dataUrl === "string" && res.dataUrl !== "") return res.dataUrl;
		return "";
	}).catch(function() {
		return "";
	});
}
/** Take a screenshot and open the fullscreen preview; falls back to a cached live frame on CLI channels. */
function previewScreenshot(targetId, title, fallback, onFail) {
	captureHighResScreenshot(typeof targetId === "string" ? targetId : "").then(function(dataUrl) {
		if (dataUrl !== "") {
			openFullscreenPreview(dataUrl, title, wt);
			return;
		}
		const cached = fallback ? fallback() : "";
		if (typeof cached === "string" && cached !== "") {
			openFullscreenPreview(cached, title, wt);
			return;
		}
		if (onFail) onFail();
	});
}
/** Make one tab the browser's active target (panel click = "show me that tab"). */
function switchTabRemote(targetId) {
	if (targetId === void 0 || targetId === null || targetId === "") return Promise.resolve(null);
	return postJson(SWITCH_TAB_ROUTE, { targetId: String(targetId) }).catch(function() {
		return null;
	});
}
/** 全模式 switch: GET returns the current value, POST flips it. */
function setTrackAllRemote(all) {
	return postJson(TRACKING_ROUTE, { all }).catch(function() {
		return null;
	});
}
function createKeyboardProxy(send) {
	const input = document.createElement("textarea");
	input.className = "dsh-ego-keyboard-proxy";
	input.tabIndex = -1;
	input.setAttribute("autocomplete", "off");
	input.setAttribute("autocapitalize", "off");
	input.setAttribute("spellcheck", "false");
	input.style.cssText = "position:fixed;z-index:2147483647;width:1px;height:1px;opacity:.01;pointer-events:none;resize:none;padding:0;border:0;left:0;top:0;";
	document.body.appendChild(input);
	let composing = false;
	let armed = false;
	let activeTargetId = null;
	const pressed = /* @__PURE__ */ new Map();
	let lastCompositionText = "", lastCompositionAt = 0, lastPasteText = "", lastPasteAt = 0;
	let blurCount = 0, lastBlurAt = 0;
	const modifiers = function(e) {
		return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
	};
	const keyId = function(e) {
		return e.code || e.key;
	};
	const keyPayload = function(e) {
		return {
			key: e.key,
			code: e.code || "",
			modifiers: modifiers(e),
			autoRepeat: !!e.repeat,
			windowsVirtualKeyCode: Number(e.keyCode || e.which || 0)
		};
	};
	const isDshInput = function(target) {
		if (!target || target === input) return false;
		const tag = target.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA") return true;
		if (target.isContentEditable) return true;
		return false;
	};
	const releaseAllKeys = function() {
		for (const record of pressed.values()) send(record.targetId, "keyUp", Object.assign({}, record.payload, { autoRepeat: false }));
		pressed.clear();
	};
	input.addEventListener("compositionstart", function(e) {
		composing = true;
		e.stopPropagation();
	});
	input.addEventListener("compositionend", function(e) {
		composing = false;
		e.stopPropagation();
		if (e.data && activeTargetId) {
			lastCompositionText = e.data;
			lastCompositionAt = Date.now();
			send(activeTargetId, "insertText", { text: e.data });
		}
		window.setTimeout(function() {
			input.value = "";
		}, 0);
	});
	input.addEventListener("beforeinput", function(e) {
		e.stopPropagation();
		if (composing || /Composition/i.test(e.inputType || "")) return;
		if (e.data && e.data === lastCompositionText && Date.now() - lastCompositionAt < 100) {
			e.preventDefault();
			return;
		}
		if (e.data && e.data === lastPasteText && Date.now() - lastPasteAt < 100) {
			e.preventDefault();
			return;
		}
		if (e.data && activeTargetId) {
			e.preventDefault();
			send(activeTargetId, "insertText", { text: e.data });
			input.value = "";
		}
	});
	input.addEventListener("paste", function(e) {
		const text$1 = e.clipboardData && e.clipboardData.getData("text/plain");
		if (!text$1) return;
		e.preventDefault();
		e.stopPropagation();
		lastPasteText = text$1;
		lastPasteAt = Date.now();
		if (activeTargetId) send(activeTargetId, "insertText", { text: text$1 });
		input.value = "";
	});
	input.addEventListener("keydown", function(e) {
		e.stopPropagation();
		if (composing || e.key === "Process" || e.key === "Dead") return;
		if (e.getModifierState && e.getModifierState("AltGraph") && e.key.length === 1) return;
		const isShortcut = e.ctrlKey || e.metaKey || e.altKey;
		const isControl = e.key.length > 1;
		if (!isShortcut && !isControl) return;
		if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "v") return;
		if (!activeTargetId) return;
		e.preventDefault();
		const payload = keyPayload(e);
		pressed.set(keyId(e), {
			targetId: activeTargetId,
			payload
		});
		send(activeTargetId, "keyDown", payload);
	});
	input.addEventListener("keyup", function(e) {
		e.stopPropagation();
		const id = keyId(e);
		const record = pressed.get(id);
		if (!record) return;
		e.preventDefault();
		pressed.delete(id);
		send(record.targetId, "keyUp", keyPayload(e));
	});
	input.addEventListener("blur", function() {
		if (!armed || !activeTargetId) return;
		const now = Date.now();
		if (now - lastBlurAt < 1e3) {
			blurCount++;
			if (blurCount > 3) return;
		} else blurCount = 0;
		lastBlurAt = now;
		window.setTimeout(function() {
			if (armed && activeTargetId) try {
				input.focus({ preventScroll: true });
			} catch (err) {
				input.focus();
			}
		}, 0);
	});
	const onDocKeyDown = function(e) {
		if (!armed || !activeTargetId) return;
		if (e.target === input) return;
		if (composing || e.key === "Process" || e.key === "Dead") return;
		if (e.getModifierState && e.getModifierState("AltGraph") && e.key.length === 1) return;
		if (isDshInput(e.target) && document.activeElement === e.target) return;
		const isShortcut = e.ctrlKey || e.metaKey || e.altKey;
		const isControl = e.key.length > 1;
		if (!isShortcut && !isControl) {
			e.preventDefault();
			e.stopPropagation();
			send(activeTargetId, "insertText", { text: e.key });
			return;
		}
		if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "v") return;
		e.preventDefault();
		e.stopPropagation();
		const payload = keyPayload(e);
		pressed.set(keyId(e), {
			targetId: activeTargetId,
			payload
		});
		send(activeTargetId, "keyDown", payload);
	};
	const onDocKeyUp = function(e) {
		if (!armed || !activeTargetId) return;
		if (e.target === input) return;
		const id = keyId(e);
		const record = pressed.get(id);
		if (!record) return;
		e.preventDefault();
		e.stopPropagation();
		pressed.delete(id);
		send(record.targetId, "keyUp", keyPayload(e));
	};
	const onDocPointerDown = function(e) {
		if (armed && isDshInput(e.target) && e.target !== input) {
			armed = false;
			releaseAllKeys();
		}
	};
	document.addEventListener("keydown", onDocKeyDown, true);
	document.addEventListener("keyup", onDocKeyUp, true);
	document.addEventListener("pointerdown", onDocPointerDown, true);
	return {
		focusAt: function(e, targetId) {
			if (activeTargetId && targetId !== activeTargetId) releaseAllKeys();
			activeTargetId = targetId;
			armed = true;
			blurCount = 0;
			input.style.left = Math.max(0, e.clientX) + "px";
			input.style.top = Math.max(0, e.clientY) + "px";
			try {
				input.focus({ preventScroll: true });
			} catch (err) {
				input.focus();
			}
		},
		dispose: function() {
			armed = false;
			document.removeEventListener("keydown", onDocKeyDown, true);
			document.removeEventListener("keyup", onDocKeyUp, true);
			document.removeEventListener("pointerdown", onDocPointerDown, true);
			releaseAllKeys();
			input.remove();
		}
	};
}
function createMsePlayer(video, generation, mime, onFailure) {
	if (!window.MediaSource || !window.MediaSource.isTypeSupported(mime)) {
		onFailure(wt("streamMseUnsupported"));
		return function() {};
	}
	const mediaSource = new MediaSource();
	const objectUrl = URL.createObjectURL(mediaSource);
	const abort = new AbortController();
	let sourceBuffer = null, queue = [], queuedBytes = 0, disposed = false, reader = null, reading = false;
	const MAX_QUEUED_VIDEO_BYTES = 4 * 1024 * 1024;
	video.src = objectUrl;
	video.muted = true;
	video.autoplay = true;
	video.playsInline = true;
	function appendNext() {
		if (disposed || !sourceBuffer || sourceBuffer.updating || queue.length === 0) return;
		const chunk = queue.shift();
		queuedBytes -= chunk.byteLength;
		try {
			sourceBuffer.appendBuffer(chunk);
		} catch (error) {
			onFailure(error.message);
		}
	}
	function pump() {
		if (disposed || reading || !reader || queuedBytes >= MAX_QUEUED_VIDEO_BYTES) return;
		reading = true;
		reader.read().then(function(part) {
			reading = false;
			if (disposed) return;
			if (part.done) {
				onFailure(wt("streamDisconnected"));
				return;
			}
			queue.push(part.value);
			queuedBytes += part.value.byteLength;
			appendNext();
			pump();
		}).catch(function(error) {
			reading = false;
			if (!disposed && error.name !== "AbortError") onFailure(error.message);
		});
	}
	mediaSource.addEventListener("sourceopen", function() {
		if (disposed) return;
		try {
			sourceBuffer = mediaSource.addSourceBuffer(mime);
		} catch (error) {
			onFailure(error.message);
			return;
		}
		sourceBuffer.mode = "segments";
		sourceBuffer.addEventListener("updateend", function() {
			if (video.buffered.length) {
				const end = video.buffered.end(video.buffered.length - 1);
				if (end - video.currentTime > .8) video.currentTime = Math.max(0, end - .15);
				if (!sourceBuffer.updating && video.buffered.start(0) < end - 3) try {
					sourceBuffer.remove(video.buffered.start(0), end - 2);
				} catch (e) {}
			}
			appendNext();
			pump();
		});
		fetch(VIDEO_ROUTE + "?generation=" + encodeURIComponent(generation), { signal: abort.signal }).then(function(res) {
			if (!res.ok || !res.body) throw new Error(wt("streamConnectFailed") + " (" + res.status + ")");
			reader = res.body.getReader();
			pump();
		}).catch(function(error) {
			if (!disposed && error.name !== "AbortError") onFailure(error.message);
		});
	});
	return function() {
		disposed = true;
		abort.abort();
		queue = [];
		queuedBytes = 0;
		try {
			video.pause();
			video.removeAttribute("src");
			video.load();
		} catch (e) {}
		try {
			URL.revokeObjectURL(objectUrl);
		} catch (e) {}
	};
}
const OPEN_KEY = "dsh.ego.watch.open";
const phaseTracker = createPhaseTracker();
let lastLeaseOwner = "none";
const paintStatusPhase = (el, facts) => {
	const step = phaseTracker.observe(facts);
	if (!step.changed || !el) return step;
	for (const cls of Object.values(PHASE_CLASS)) el.classList.remove(cls);
	el.classList.add(PHASE_CLASS[step.phase]);
	return step;
};
const PANEL_CSS = `
/* ---- deep Apple / macOS dark-glass chrome ---- */
:root { --ego-ios-gap: 6px; }

#dsh-ego-fab {
  position: fixed; left: 0; top: 0; z-index: 9999;
  width: 48px; height: 48px; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.14);
  background: rgba(30,30,32,.72);
  -webkit-backdrop-filter: blur(22px) saturate(180%);
  backdrop-filter: blur(22px) saturate(180%);
  color: #f5f5f7; cursor: grab;
  touch-action: none; user-select: none; -webkit-user-select: none;
  box-shadow: 0 10px 30px rgba(0,0,0,.45);
  display: flex; align-items: center; justify-content: center;
}
#dsh-ego-fab.dsh-ego-dragging { cursor: grabbing; opacity:.85; }
#dsh-ego-fab:hover { transform: scale(1.09); }
#dsh-ego-fab[hidden] { display: none; }
#dsh-ego-fab .dsh-ego-dot {
  position: absolute; top: 1px; right: 1px; width: 11px; height: 11px;
  border-radius: 50%; background: #86868b;
  border: 2px solid rgba(30,30,32,.9);
}
#dsh-ego-fab svg { width: 22px; height: 22px; }
/* FAB status dot: steady green while the agent is driving the browser
   (busy), breathing green when idle (browser open, no recent action). */
#dsh-ego-fab.dsh-ego-live:not(.dsh-ego-busy) .dsh-ego-dot {
  background: #30d158; box-shadow: 0 0 8px #30d158aa;
  animation: dsh-ego-breathe 2.4s ease-in-out infinite;
}
#dsh-ego-fab.dsh-ego-busy .dsh-ego-dot {
  background: #30d158; box-shadow: 0 0 9px #30d158cc; animation: none;
}
@keyframes dsh-ego-breathe {
  0%, 100% { box-shadow: 0 0 2px #30d15822; opacity: .5; }
  50%      { box-shadow: 0 0 11px #30d158ee; opacity: 1; }
}

#dsh-ego-panel {
  position: fixed; left: 0; top: 0; z-index: 9998;
  width: 408px; max-height: 78vh;
  /* User-resizable: three grips (right / bottom / corner) resize the real
     panel and persist the chosen box; 408px stays the default column. */
  min-width: 340px; min-height: 240px;
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid rgba(255,255,255,.12);
  border-radius: 16px;
  background: rgba(28,28,30,.74);
  -webkit-backdrop-filter: blur(26px) saturate(180%);
  backdrop-filter: blur(26px) saturate(180%);
  color: #f5f5f7;
  box-shadow: 0 14px 44px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.08);
  /* Pop-out animation: the panel springs up-left out of the ball's spot.
     transform-origin sits near its bottom-right (closest to the FAB). */
  opacity: 0; pointer-events: none;
  transform-origin: 82% 100%;
  transform: translateY(12px) scale(.88);
  transition: opacity .26s cubic-bezier(.16,.8,.3,1.05),
              transform .26s cubic-bezier(.16,.8,.3,1.15),
              visibility .26s;
  will-change: transform, opacity;
}
#dsh-ego-panel.dsh-ego-panel-open { opacity: 1; pointer-events: auto; transform: none; }
#dsh-ego-panel[hidden] { display: none; }
/* [hidden] must beat the chrome's own flex display. The preset row and the
   live action pill both carry the attribute plus a display:inline-flex, so
   without this rule the attribute is inert: the row renders forever and the
   pill's 4s hide timer does nothing (upstream #37). */
#dsh-ego-panel [hidden] { display: none !important; }
#dsh-ego-panel.open-drawer { width: 640px; }
/* Resize grips. They sit on the inside edge so overflow:hidden keeps the
   rounded silhouette; the corner also draws a small diagonal affordance. */
#dsh-ego-panel .dsh-ego-panel-resize { position:absolute; z-index:20; background:transparent; touch-action:none; }
.dsh-ego-panel-resize-right { top:8px; bottom:20px; right:0; width:5px; cursor:col-resize; }
.dsh-ego-panel-resize-bottom { left:8px; right:20px; bottom:0; height:6px; cursor:row-resize; }
.dsh-ego-panel-resize-corner { right:0; bottom:0; width:20px; height:20px; cursor:nwse-resize; }
.dsh-ego-panel-resize-corner::after { content:""; position:absolute; right:4px; bottom:4px;
  width:8px; height:8px; border-right:2px solid rgba(255,255,255,.45);
  border-bottom:2px solid rgba(255,255,255,.45); border-bottom-right-radius:2px; }
#dsh-ego-panel .dsh-ego-panel-resize:hover { background: rgba(217,119,87,.22); }
#dsh-ego-panel .dsh-ego-panel-resize-corner:hover { background: transparent; }
#dsh-ego-panel .dsh-ego-panel-resize-corner:hover::after { border-color: rgba(255,190,160,.95); }

/* FAB press / open feedback */
#dsh-ego-fab:active { transform: scale(.95); }
#dsh-ego-fab.dsh-ego-on { transform: scale(1.12); box-shadow: 0 0 0 6px rgba(10,132,255,.22), 0 10px 30px rgba(0,0,0,.5); }
#dsh-ego-fab.dsh-ego-on:hover { transform: scale(1.18); }

/* Drag handles for the panel: its header doubles as a title-bar grip. */
#dsh-ego-head { cursor: grab; }
#dsh-ego-head.dsh-ego-grabbing { cursor: grabbing; }
#dsh-ego-head .dsh-ego-grip {
  flex: none; width: 22px; height: 22px; border-radius: 6px;
  display: inline-flex; align-items: center; justify-content: center;
  color:#86868b; opacity:.8;
}
#dsh-ego-head .dsh-ego-grip svg { width: 13px; height: 13px; }

#dsh-ego-head { display:flex; align-items:center; gap:4px; padding:10px 14px;
  border-bottom:1px solid rgba(255,255,255,.08); }
#dsh-ego-title { flex:1; font-size:13px; font-weight:600; letter-spacing:.2px;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; }
#dsh-ego-title svg { width:16px; height:16px; color:#0a84ff; flex-shrink:0; }
#dsh-ego-iconbtn {
  background: transparent; border:none; color: #aeaeb2; cursor: pointer;
  width: 28px; height: 28px; border-radius: 8px; padding: 0;
  display:flex; align-items:center; justify-content:center;
  transition: background .15s ease, color .15s ease;
}
#dsh-ego-iconbtn svg { width: 15px; height: 15px; }
#dsh-ego-iconbtn:hover { background: rgba(255,255,255,.12); color: #f5f5f7; }
#dsh-ego-iconbtn.off { opacity:.5; }
#dsh-ego-iconbtn.spinning svg { animation: dsh-ego-spin .7s linear infinite; }
@keyframes dsh-ego-spin { to { transform: rotate(360deg); } }

#dsh-ego-body { flex:1; overflow-y:auto; padding:12px 14px; min-height:60px; }
.dsh-ego-empty { padding:20px 12px; text-align:center; color:#86868b; font-size:12.5px; line-height:1.7; }
.dsh-ego-off { padding:6px 14px 10px; text-align:center; font-size:11px; color:#6e6e73; }
.dsh-ego-off svg { width:11px; height:11px; vertical-align:-1px; color:#6e6e73; }

/* ---- login guide strip (top of the panel body) ---- */
#dsh-ego-login { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:7px 10px;
  border-radius:9px; border:1px solid rgba(255,214,10,.28); background: rgba(255,214,10,.09);
  /* Narrow panel: let the action row fall to its own line instead of squeezing
     the sentence into a one-character column. */
  flex-wrap: wrap; row-gap:6px; container-type: inline-size; }
#dsh-ego-login.show { display:flex; }
#dsh-ego-login .dsh-ego-login-txt { flex:2 1 12em; min-width:0; font-size:11px; line-height:1.45; color:#f5f5f7;
  overflow-wrap: anywhere; }
#dsh-ego-login .dsh-ego-login-txt b { color:#ffd60a; }
#dsh-ego-login .dsh-ego-login-btn { flex:none; background:#0a84ff; color:#fff; border:none; border-radius:8px;
  font-size:11px; padding:4px 10px; cursor:pointer; white-space:nowrap; transition: background .15s ease; }
#dsh-ego-login .dsh-ego-login-btn:hover { background:#338cff; }
#dsh-ego-login .dsh-ego-login-btn.saving { opacity:.55; pointer-events:none; }
#dsh-ego-login .dsh-ego-login-note { flex:1 1 10em; min-width:0; max-width:100%; font-size:10.5px; color:#6e6e73;
  white-space:normal; overflow-wrap:anywhere; }
/* dismiss (×) on guide strips so the user can close them and reclaim the space */
.dsh-ego-dismiss { flex:none; width:18px; height:18px; line-height:1; border-radius:50%; border:none;
  background: rgba(255,255,255,.12); color:inherit; font-size:13px; cursor:pointer; opacity:.75;
  display:inline-flex; align-items:center; justify-content:center; padding:0; transition: background .15s,opacity .15s; }
.dsh-ego-dismiss:hover { background: rgba(255,69,58,.35); opacity:1; }
#dsh-ego-login .dsh-ego-dismiss { color:#ffd60a; }
#dsh-ego-captcha .dsh-ego-dismiss { color:#ffd8d5; }

/* ---- human-verification (CAPTCHA) reminder strip ---- */
#dsh-ego-captcha { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:8px 11px;
  border-radius:9px; border:1px solid rgba(255,69,58,.4); background: rgba(255,69,58,.13); color:#ffe1de;
  flex-wrap: wrap; row-gap:6px; container-type: inline-size; }
@container (max-width: 260px) {
  /* The kind pill is pure decoration — it is the only thing that steps aside.
     Text never truncates or hides: both lines shrink proportionally and wrap. */
  #dsh-ego-captcha .dsh-ego-captcha-kind { display:none; }
}
#dsh-ego-captcha.show { display:flex; }
#dsh-ego-captcha .dsh-ego-captcha-txt { flex:2 1 12em; min-width:0; font-size:11.5px; line-height:1.5;
  overflow-wrap: anywhere; }
#dsh-ego-captcha .dsh-ego-captcha-txt b { color:#ff6961; }
#dsh-ego-captcha .dsh-ego-captcha-kind { flex:none; font-size:10px; padding:2px 8px; border-radius:999px;
  background: rgba(255,255,255,.12); color:#ffd8d5; text-transform:uppercase; letter-spacing:.4px; }

/* ---- handoff strip (floating panel): who is driving this page ---- */
#dsh-ego-handoff { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:8px 11px;
  border-radius:9px; border:1px solid rgba(77,107,254,.32); background: rgba(77,107,254,.1); color:#dde3ff;
  flex-wrap: wrap; row-gap:6px; }
#dsh-ego-handoff.show { display:flex; }
#dsh-ego-handoff.live { border-color: rgba(255,159,10,.45); background: rgba(255,159,10,.14); color:#ffe8c8; }
#dsh-ego-handoff .dsh-ego-handoff-txt { flex:2 1 12em; min-width:0; font-size:11.5px; line-height:1.5;
  overflow-wrap: anywhere; }
#dsh-ego-handoff.live .dsh-ego-handoff-txt b { color:#ff9f0a; }
#dsh-ego-handoff .dsh-ego-handoff-btn { flex:none; border:none; border-radius:8px; cursor:pointer;
  font-size:10.5px; padding:5px 10px; white-space:nowrap; transition: background .15s ease;
  background: rgba(255,255,255,.14); color:inherit; }
#dsh-ego-handoff .dsh-ego-handoff-btn:hover { background: rgba(255,255,255,.24); }
#dsh-ego-handoff .dsh-ego-handoff-btn.primary { background:#0a84ff; color:#fff; }
#dsh-ego-handoff .dsh-ego-handoff-btn.primary:hover { background:#338cff; }

/* ---- support strip (floating panel): the desktop side was asked for help ----
   A support call happens on a NATIVE window, so nothing in this viewer changes while the machine is
   being driven. Without this line the panel looks idle during exactly the moments it is not. */
#dsh-ego-support { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:7px 11px;
  border-radius:9px; border:1px solid rgba(140,150,170,.34); background: rgba(140,150,170,.12); color:#dfe3ee;
  flex-wrap: wrap; row-gap:6px; }
#dsh-ego-support.show { display:flex; }
#dsh-ego-support.refused { border-color: rgba(255,110,110,.42); background: rgba(255,110,110,.12); color:#ffdcdc; }
#dsh-ego-support .dsh-ego-support-txt { flex:1 1 12em; min-width:0; font-size:11px; line-height:1.5;
  overflow-wrap: anywhere; }

/* ---- tab bar: frosted pills ---- */
/* Wrap instead of scrolling: with 4+ tabs a horizontal scrollbar hid the tabs
   the user was looking for, and the scrollbar itself ate a row of space. */
#dsh-ego-tabs { display:flex; flex-wrap:wrap; align-content:flex-start; gap:6px; padding:9px 12px;
  border-bottom:1px solid rgba(255,255,255,.08); overflow-x:hidden; overflow-y:auto; max-height:92px;
  flex-shrink:0; scrollbar-width:thin; }
#dsh-ego-tabs:empty { display:none; }
.dsh-ego-tab {
  display:inline-flex; align-items:center; gap:6px; max-width:100%; min-width:0; white-space:nowrap;
  padding:5px 12px; border-radius: 999px; cursor:pointer; font-size:11.5px; flex:0 1 auto;
  border:1px solid rgba(255,255,255,.1);
  background: rgba(72,72,74,.45); color:#aeaeb2;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.dsh-ego-tab > .dsh-ego-tabtxt { overflow:hidden; text-overflow:ellipsis; max-width:150px; }
/* Which browser window a pill belongs to. Two Tabbit windows with the same pages
   used to read as duplicated tabs; a W1/W2 badge explains them instead of hiding. */
.dsh-ego-tab .dsh-ego-tabwin { flex-shrink:0; font-size:9.5px; line-height:14px; padding:0 3px;
  border-radius:4px; border:1px solid currentColor; opacity:.55; letter-spacing:.2px; }
/* M4 — this tab is sitting on a human-verification screen. One glyph is all the
   room there is; the sentence lives in the title attribute. */
.dsh-ego-tab .dsh-ego-tabwarn { flex-shrink:0; color:#ffcc00; font-size:11px; line-height:14px; }
/* M8 — how many pages are open (tail of the strip). */
.dsh-ego-tabcount { flex-shrink:0; align-self:center; font-size:10px; opacity:.55; padding-left:2px; }
/* Transient failure text inside the strip (close refused, capture failed). */
.dsh-ego-taberr { flex-shrink:0; font-size:10.5px; line-height:16px; padding:0 6px; border-radius:999px;
  color:#ff453a; border:1px solid rgba(255,69,58,.45); background: rgba(255,69,58,.12); }
.dsh-ego-tab:hover { color:#f5f5f7; background: rgba(72,72,74,.65); }
.dsh-ego-tab.active {
  background: #0a84ff; color:#fff; border-color: transparent;
  box-shadow: 0 2px 10px rgba(10,132,255,.35);
}
.dsh-ego-tab .dsh-ego-tabdot { width:7px; height:7px; border-radius:50%; background:#86868b; flex-shrink:0; }
.dsh-ego-tab.active .dsh-ego-tabdot { background:#fff; }
.dsh-ego-tab .dsh-ego-tabclose { flex-shrink:0; width:14px; height:14px; line-height:13px; text-align:center;
  border-radius:50%; font-size:12px; color:#86868b; margin-left:2px; }
.dsh-ego-tab .dsh-ego-tabclose:hover { background:rgba(255,255,255,.2); color:#ff453a; }
.dsh-ego-tab.active .dsh-ego-tabclose { color:rgba(255,255,255,.85); }
.dsh-ego-tab.active .dsh-ego-tabclose:hover { color:#ff453a; background:rgba(255,255,255,.25); }

/* ---- main live view ---- */
.dsh-ego-liveview { display:flex; flex-direction:column; gap:9px; min-height:60px;
  overflow:hidden; /* clips the zoomed image so it doesn't bleed outside */ }
.dsh-ego-livebadge { font-size:11px; color:#86868b; letter-spacing:.3px;
  display:flex; align-items:center; gap:6px; flex-wrap:wrap; row-gap:5px;
  min-width:0; }
/* Stale-frame honesty pill: shown only while the capture pipeline is stalled,
   so a frozen picture never reads as live. Amber, not red — the session is
   still usable, the observation feed is just behind. */
.dsh-ego-stalepill { display:flex; align-items:center; gap:8px; font-size:11px;
  color:#f5c451; background:rgba(217,119,6,.14); border:1px solid rgba(217,119,6,.42);
  border-radius:7px; padding:3px 8px; letter-spacing:.2px; }
.dsh-ego-stalepill .dsh-ego-stalelabel { white-space:nowrap; }
.dsh-ego-state-dot { display:inline-block; width:8px; height:8px; border-radius:50%;
  background:#30d158; box-shadow:0 0 6px #30d15888; flex-shrink:0;
  animation: dsh-ego-breathe 2.4s ease-in-out infinite; }
.dsh-ego-state-dot.busy { background:#30d158; box-shadow:0 0 7px #30d158bb; animation:none; }
.dsh-ego-state-dot.pin { background:#0a84ff; box-shadow:0 0 6px #0a84ff88; animation:none; }
.dsh-ego-back {
  background: rgba(255,255,255,.12); color:#f5f5f7;
  border:1px solid rgba(255,255,255,.12); border-radius:7px;
  cursor:pointer; font-size:11px; padding:3px 9px;
  display:inline-flex; align-items:center; gap:4px;
  flex:none; white-space:nowrap; max-width:100%;
  transition: background .15s ease;
}
.dsh-ego-back:hover { background: rgba(255,255,255,.2); }
.dsh-ego-back.dsh-ego-pick-on { background: rgba(56,189,248,.3); color: #7dd3fc; }
.dsh-ego-back.on { background: rgba(217,119,87,.45); border-color: rgba(217,119,87,.7); }
.dsh-ego-presets {
  display:inline-flex; flex-wrap:wrap; gap:3px; padding:3px; border-radius:7px;
  max-width:100%;
  background: rgba(255,255,255,.1); border:1px solid rgba(255,255,255,.12);
}
.dsh-ego-preset-item {
  background:transparent; border:none; color:#f5f5f7; cursor:pointer;
  font-size:11px; padding:2px 7px; border-radius:5px;
}
.dsh-ego-preset-item:hover { background: rgba(255,255,255,.2); }
/* live/active indication: the picture that belongs to the browser's ACTIVE tab
   gets a green frame (全模式 makes this the only way to tell them apart). */
.dsh-ego-liveview.is-live img, .dsh-ego-liveview.is-live video {
  box-shadow: 0 0 0 2px #30d158, 0 0 14px rgba(48,209,88,.3);
}
.dsh-ego-tab.is-live .dsh-ego-tabdot { background:#30d158; box-shadow:0 0 6px #30d15888; }
.dsh-ego-liveimg {
  width:100%; border-radius:11px; display:block;
  height:100%; max-width:100%; max-height:100%; object-fit:contain;
  border:1px solid rgba(255,255,255,.14);
  background:#000; /* letterbox behind landscape jpeg */
  box-shadow: 0 4px 16px rgba(0,0,0,.35);
  user-select:none; -webkit-user-select:none; touch-action:none;
  will-change:transform; cursor:grab;
}
.dsh-ego-zoomhint { font-size:10.5px; color:#6e6e73; letter-spacing:.2px; margin-top:-3px; }
.dsh-ego-livetitle { font-size:13px; font-weight:600; }
.dsh-ego-liveurl { font-size:11.5px; color:#86868b; word-break:break-all; }
.dsh-ego-liveurl.dsh-ego-hint { color:#75c2ff; font-style:italic; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-shadow:0 0 6px rgba(117,194,255,.4); }
.dsh-ego-hint { animation: dsh-ego-hint-in .2s ease; }
@keyframes dsh-ego-hint-in { from { opacity:.3 } to { opacity:1 } }

/* ---- history drawer ---- */
#dsh-ego-history { display:none; flex-direction:column; width:224px; flex-shrink:0;
  border-left:1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.18); }
#dsh-ego-history.open { display:flex; }
#dsh-ego-historyhead { padding:9px 12px; font-size:12px; font-weight:600; color:#86868b;
  display:flex; align-items:center; gap:6px;
  border-bottom:1px solid rgba(255,255,255,.06); }
#dsh-ego-historyhead svg { width:12px; height:12px; }
#dsh-ego-historylist { overflow-y:auto; padding:7px; }
.dsh-ego-hitem { display:flex; gap:8px; align-items:center; padding:6px; border-radius:9px; cursor:pointer;
  transition: background .15s ease; }
.dsh-ego-hitem:hover { background: rgba(255,255,255,.1); }
.dsh-ego-hinfo { min-width:0; flex:1; }
.dsh-ego-hat { flex:none; width:24px; height:24px; border-radius:7px; border:1px solid rgba(255,255,255,.16);
  background: rgba(0,0,0,.22); color:#f5f5f7; font-size:13px; line-height:1; cursor:pointer; opacity:0;
  transition: opacity .15s ease, background .15s ease; }
.dsh-ego-hitem:hover .dsh-ego-hat { opacity:.85; }
.dsh-ego-hat:hover { opacity:1 !important; background: rgba(10,132,255,.5); }
.dsh-ego-hat.busy { opacity:1 !important; color:#86868b; }
.dsh-ego-hat.done { opacity:1 !important; background:#30d158; color:#000; }
.dsh-ego-hat.err { opacity:1 !important; background:#ff453a; color:#fff; }
.dsh-ego-hthumb { width:58px; height:42px; border-radius:6px; object-fit:cover; background:#000;
  flex-shrink:0; border:1px solid rgba(255,255,255,.14); }
.dsh-ego-hurl { font-size:10.5px; color:#86868b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dsh-ego-htitle { font-size:10.5px; font-weight:500; color:#f5f5f7; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dsh-ego-hactive { color:#30d158; font-size:10.5px; }
.dsh-ego-hnone { padding:16px 8px; text-align:center; font-size:11px; color:#6e6e73; }

#dsh-ego-cols { display:flex; flex:1; min-height:0; }
.dsh-ego-maincol { flex:1; min-width:0; display:flex; flex-direction:column; }

`;
const ICON_GLOBE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3c2.5 2.4 3.8 5.4 3.8 9S14.5 18.6 12 21"/><path d="M12 3C9.5 5.4 8.2 8.4 8.2 12s1.3 6.6 3.8 9"/><path d="M3 12h18"/></svg>`;
const ICON_SECTION_BROWSER = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><defs><mask id="dsh-cdp-sec-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="#000" stroke="#000" stroke-width="2.9" stroke-linejoin="round"/></mask></defs><g mask="url(#dsh-cdp-sec-cut)"><rect x="3.6" y="4.6" width="16.8" height="13.4" rx="2.6" stroke="currentColor" stroke-width="1.7"/><path d="M3.6 8.6h16.8" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.5"/></g><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="currentColor"/></svg>`;
function ICON_TAB_BROWSER(size) {
	const s = size || 16;
	return "<svg width=\"" + s + "\" height=\"" + s + "\" viewBox=\"0 0 24 24\" fill=\"none\"><defs><mask id=\"dsh-cdp-tab-cut\" maskUnits=\"userSpaceOnUse\" x=\"0\" y=\"0\" width=\"24\" height=\"24\"><rect width=\"24\" height=\"24\" fill=\"#fff\"/><path d=\"M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z\" fill=\"#000\" stroke=\"#000\" stroke-width=\"2.9\" stroke-linejoin=\"round\"/></mask></defs><g mask=\"url(#dsh-cdp-tab-cut)\"><rect x=\"3.6\" y=\"4.6\" width=\"16.8\" height=\"13.4\" rx=\"2.6\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M3.6 8.6h16.8\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-opacity=\"0.5\"/></g><path d=\"M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z\" fill=\"currentColor\"/></svg>";
}
const ICON_REFRESH = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4.5V9h-4.5"/></svg>`;
const ICON_CLOCK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>`;
const ICON_CLOSE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const ICON_GRIP = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="1.8"/><circle cx="16" cy="6" r="1.8"/><circle cx="8" cy="12" r="1.8"/><circle cx="16" cy="12" r="1.8"/><circle cx="8" cy="18" r="1.8"/><circle cx="16" cy="18" r="1.8"/></svg>`;
const ICON_LOCK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>`;
const ICON_UNLOCK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.2-2.4"/></svg>`;
const ICON_ASPECT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.2"/><path d="M3 10h18"/><path d="M8 5v5"/></svg>`;
const ICON_MAXIMIZE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H3v5"/><path d="M16 3h5v5"/><path d="M8 21H3v-5"/><path d="M16 21h5v-5"/></svg>`;
const ICON_LINK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.3"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"/></svg>`;
const ICON_GRID = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>`;
const ICON_CAMERA = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2L16 6.5h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.4"/></svg>`;
const ICON_SQUARE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2.4"/></svg>`;
const BRIDGE_ROUTES = {
	describe: "/api/dsh-browser-cdp/settings/describe",
	mutate: "/api/dsh-browser-cdp/settings/mutate"
};
function bridgeDescriptorPlainValue(d) {
	const v = d && d.value;
	if (v !== null && typeof v === "object" && !Array.isArray(v)) {
		const values = Object.keys(v);
		if (values.length > 0 && values.every(function(k) {
			const x = v[k];
			return x !== null && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === 0;
		})) {
			const merged = {};
			const pull = function(layer) {
				if (layer !== null && typeof layer === "object" && !Array.isArray(layer)) for (const k in layer) merged[k] = layer[k];
			};
			pull(d.base);
			pull(d.user);
			return merged;
		}
	}
	return v;
}
function makeBridgeScope() {
	const listeners = [];
	let snapshot = {
		status: "loading",
		value: void 0,
		writable: true,
		mode: "bridge"
	};
	let revision = void 0;
	let retriesLeft = 4;
	let inflight = void 0;
	function notify() {
		for (let i = 0; i < listeners.length; i++) listeners[i]();
	}
	function applyDescriptor(d, writable) {
		revision = typeof d.revision === "number" ? d.revision : void 0;
		snapshot = {
			status: "ready",
			value: bridgeDescriptorPlainValue(d),
			writable,
			mode: "bridge"
		};
	}
	function request(path, body) {
		return fetch(path, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body ?? {})
		}).then(function(r) {
			if (!r.ok) throw new Error("bridge " + path + " HTTP " + r.status);
			return r.json();
		});
	}
	function retryOrFail() {
		if (retriesLeft > 0) {
			retriesLeft -= 1;
			inflight = void 0;
			setTimeout(function() {
				refresh();
			}, 1500);
			return true;
		}
		snapshot = {
			status: "unavailable",
			value: void 0,
			writable: false,
			mode: "bridge"
		};
		return false;
	}
	function refresh() {
		if (inflight !== void 0) return inflight;
		inflight = request(BRIDGE_ROUTES.describe, {}).then(function(body) {
			if (body && body.ok && body.value && body.value.descriptor !== void 0) {
				retriesLeft = 4;
				applyDescriptor(body.value.descriptor, body.value.writable !== false);
			} else if (!(body && body.code && (body.code === "settings-unavailable" || body.code === "ns-not-registered") && retryOrFail())) snapshot = {
				status: "unavailable",
				value: void 0,
				writable: false,
				mode: "bridge"
			};
			inflight = void 0;
			notify();
		}, function() {
			retryOrFail();
			inflight = void 0;
			notify();
		});
		return inflight;
	}
	refresh();
	return {
		subscribe: function(listener) {
			listeners.push(listener);
			return function() {
				const i = listeners.indexOf(listener);
				if (i >= 0) listeners.splice(i, 1);
			};
		},
		getSnapshot: function() {
			return snapshot;
		},
		set: function(field, value) {
			return request(BRIDGE_ROUTES.mutate, {
				ops: [{
					op: "set",
					path: [field],
					value
				}],
				expectedRevision: revision
			}).then(function(body) {
				if (body && body.ok && body.value && body.value.descriptor !== void 0) {
					applyDescriptor(body.value.descriptor, snapshot.writable);
					notify();
					return true;
				}
				return Promise.resolve(refresh()).then(function() {
					return false;
				}, function() {
					return false;
				});
			}, function() {
				return Promise.resolve(refresh()).then(function() {
					return false;
				}, function() {
					return false;
				});
			});
		}
	};
}
function ownSettingsScope(ctx) {
	const forms = typeof ctx.get === "function" ? ctx.get("configForms") : void 0;
	return (forms && typeof forms.get === "function" ? forms.get("dsh-browser-cdp") : void 0) || makeBridgeScope();
}
function mountOwnSettingsSection(ctx) {
	const scope = ownSettingsScope(ctx);
	ctx.slots.inject("settings.section", function() {
		return ctx.slots.register({
			name: "settings.section",
			id: "dsh-browser-cdp",
			order: 210,
			label: function() {
				return wt("famTitle");
			},
			inject: function() {
				return { scope };
			}
		}, FamilySettingsCard);
	}, "dsh-browser-cdp: own settings section");
}
function mountSettingsSectionIcon(ctx) {
	ctx.slots.inject("settings.section.icon", function() {
		return ctx.slots.register({
			name: "settings.section.icon",
			id: "dsh-browser-cdp",
			order: 210,
			inject: function() {
				return {};
			}
		}, SettingsSectionIcon);
	}, "dsh-browser-cdp: settings section icon");
}
function SettingsSectionIcon(props) {
	const size = typeof props.size === "number" && props.size > 0 ? props.size : 16;
	return React.createElement("span", {
		style: {
			display: "inline-flex",
			width: size + "px",
			height: size + "px",
			alignItems: "center",
			justifyContent: "center"
		},
		dangerouslySetInnerHTML: { __html: ICON_SECTION_BROWSER }
	});
}
function mountGen1SettingsGear(ctx) {
	const forms = typeof ctx.get === "function" ? ctx.get("configForms") : void 0;
	const hasConfigForms = !!(forms && typeof forms.get === "function");
	let hasOpenDoc = false;
	try {
		const remote = (typeof ctx.get === "function" ? ctx.get("remote") : void 0) || ctx.remote;
		hasOpenDoc = !!(remote && remote.settings && typeof remote.settings.openSettingsDocument === "function");
	} catch (e) {
		hasOpenDoc = false;
	}
	if (!shouldShowGen1SettingsGear(hasConfigForms, hasOpenDoc)) return;
	const scope = makeBridgeScope();
	ctx.slots.inject("shell.overlay", function() {
		return ctx.slots.register({
			name: "shell.overlay",
			id: "dsh-browser-cdp-settings-gear",
			inject: function() {
				return { scope };
			}
		}, SettingsGearOverlay);
	}, "dsh-browser-cdp: gen-1 settings gear");
}
function SettingsGearOverlay(props) {
	const scope = props.scope;
	const openState = React.useState(false);
	const isOpen = openState[0];
	const setOpen = openState[1];
	const h = React.createElement;
	const gearTitle = _egoLocale === "zh" ? "Agent 浏览器设置" : "Agent Browser settings";
	React.useEffect(function() {
		if (!isOpen) return;
		function onKey(e) {
			if (e && e.key === "Escape") setOpen(false);
		}
		window.addEventListener("keydown", onKey);
		return function() {
			window.removeEventListener("keydown", onKey);
		};
	}, [isOpen]);
	return h(React.Fragment, null, h("button", {
		type: "button",
		title: gearTitle,
		"aria-label": gearTitle,
		onClick: function() {
			setOpen(function(v) {
				return !v;
			});
		},
		style: {
			position: "fixed",
			right: 16,
			bottom: 64,
			zIndex: 2147483e3,
			width: 34,
			height: 34,
			borderRadius: "50%",
			border: "1px solid rgba(0,0,0,.18)",
			background: "rgba(255,255,255,.92)",
			color: "#333",
			cursor: "pointer",
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			boxShadow: "0 2px 8px rgba(0,0,0,.18)",
			padding: 0
		}
	}, h("span", { style: {
		fontSize: 18,
		lineHeight: 1
	} }, "⚙")), isOpen ? h("div", {
		onClick: function() {
			setOpen(false);
		},
		style: {
			position: "fixed",
			inset: 0,
			zIndex: 2147483001,
			background: "rgba(0,0,0,.35)",
			display: "flex",
			alignItems: "center",
			justifyContent: "center"
		}
	}, h("div", {
		onClick: function(e) {
			e.stopPropagation();
		},
		style: {
			width: "min(720px, 92vw)",
			maxHeight: "86vh",
			overflowY: "auto",
			background: "#fff",
			color: "#222",
			borderRadius: 12,
			boxShadow: "0 12px 40px rgba(0,0,0,.28)",
			padding: "16px 18px"
		}
	}, h("div", { style: {
		display: "flex",
		alignItems: "center",
		marginBottom: 12
	} }, h("strong", { style: { flex: 1 } }, gearTitle), h("button", {
		type: "button",
		"aria-label": "close",
		onClick: function() {
			setOpen(false);
		},
		style: {
			border: "none",
			background: "transparent",
			fontSize: 20,
			cursor: "pointer",
			lineHeight: 1
		}
	}, "×")), h(FamilySettingsCard, { scope }))) : null);
}
function foldKey(gk) {
	return "bcdp.settings.fold." + gk;
}
function readFold(gk) {
	try {
		return window.localStorage.getItem(foldKey(gk)) === "1";
	} catch (e) {
		return false;
	}
}
function writeFold(gk, open) {
	try {
		window.localStorage.setItem(foldKey(gk), open ? "1" : "0");
	} catch (e) {}
}
const FAM_FIELD_GROUPS = [
	{
		gk: "gTools",
		foldable: true,
		en: "Tool sealing",
		zh: "工具封印",
		fields: [
			{
				k: "toolInjection",
				kind: "sel",
				options: ["lazy", "always"],
				en: ["Injection mode", "lazy (default) = only bcdp_help stays resident — it is the unlock entry, and the rest are injected after the first bcdp_* call and sealed back on idle reaping. always = every tool registered at mount (historical)"],
				zh: ["工具注入模式", "lazy（默认）= 只常驻 bcdp_help（它是解锁入口），其余在首次 bcdp_* 调用后铺开、闲置回收时收回；always = 挂载即注册全部（历史行为）"]
			},
			{
				k: "toolBrowse",
				kind: "bool",
				en: ["Basic browsing tools (19)", "On (default) = released in three waves after browser activity (act → observe → wait); off = 19 tools removed from the model tool list (space / navigate / click / fill / key / drag / screenshot / read / help / doctor / wait ...)"],
				zh: ["基础操作工具（19 个）", "开（默认）= 浏览器活动后按 act → observe → wait 三波放行；关 = 19 个工具从模型工具列表移除（空间/导航/点击/填写/键鼠/拖拽/截图/读取/指南/预检/等待…）"]
			},
			{
				k: "toolExtended",
				kind: "bool",
				en: ["Extended tools (8)", "On (default) = registered after browser activity; off = 8 tools removed (raw CDP / http / upload / download / dialog / captcha / auth flush / login import)"],
				zh: ["扩展能力工具（8 个）", "开（默认）= 浏览器活动后注册；关 = 8 个工具移除（裸 CDP/HTTP/上传/下载/对话框/验证码/登录落盘/登录导入）"]
			},
			{
				k: "toolEscape",
				kind: "bool",
				en: ["Escape hatch (1: script)", "Sealed until browser activity, like every other non-core tier — call bcdp_help first and it appears. Off = sealed"],
				zh: ["逃生舱（1 个：script）", "与其它非 core 档一样等浏览器活动（1.7.0 起不再有「始终可达」豁免）：先调 bcdp_help 即可拿到。关 = 封印"]
			},
			{
				k: "toolJudge",
				kind: "bool",
				en: ["Judgement tools bcdp_jev_* (5)", "On still requires a JEV or Laya key — without one they can only answer \"not configured\", so they stay sealed anyway"],
				zh: ["评审工具 bcdp_jev_*（5 个）", "开仍需配了 JEV/Laya Key；没 Key 它们本来也只能回答「未配置」，依旧不注入"]
			},
			{
				k: "sessionScopedPulse",
				kind: "bool",
				en: ["Per-session unlock", "On (default) = each session must call bcdp_help independently; one session's unlock does not affect others. Off = process-wide (any unlock affects all sessions, historical)"],
				zh: ["按会话隔离解锁", "开（默认）= 每个会话各自调 bcdp_help 解锁，不互相影响；关 = 进程级共享（任一会话解锁对所有会话生效，历史行为）"]
			}
		]
	},
	{
		gk: "gBasic",
		foldable: true,
		en: "Basics",
		zh: "基础",
		fields: [
			{
				k: "isolateSpaces",
				kind: "bool",
				en: ["Space isolation", "Off = persistent profile (logins survive restarts); on = isolated sandbox"],
				zh: ["空间隔离", "关 = 持久化配置（重启保留登录态）；开 = 每次隔离沙箱"]
			},
			{
				k: "idleTimeoutMin",
				kind: "num",
				min: 0,
				max: 1440,
				step: 1,
				en: ["Auto-stop idle browser (minutes, 0 = off)", "Stops the backing browser after N minutes without a bcdp_* call; relaunches on demand"],
				zh: ["空闲自动停止（分钟，0 = 不停）", "超过 N 分钟没有 bcdp_* 调用即停止后台浏览器，下次调用按需重启"]
			},
			{
				k: "cdpMode",
				kind: "sel",
				options: [
					"auto",
					"local",
					"remote"
				],
				en: ["Connection mode", "auto = activated target only; remote = never start a local browser; local = always local control"],
				zh: ["连接模式", "auto = 只用已激活目标；remote = 绝不静默启动本地浏览器；local = 始终本地控制"]
			},
			{
				k: "remoteEnabled",
				kind: "bool",
				en: ["Remote attach master switch", "Off = the target sequence is preserved but inert; does not affect local mode"],
				zh: ["远程接管总开关", "关 = 目标序列保留但不生效；不影响 local 模式"]
			},
			{
				k: "allowLocalFallback",
				kind: "bool",
				en: ["Allow local fallback in auto mode", "auto may launch a local browser when the activated target is unreachable"],
				zh: ["auto 模式允许本地回退", "已激活目标不可达时允许自动拉起本地浏览器"]
			},
			{
				k: "allowProbeColdStart",
				kind: "bool",
				en: ["Allow the probe to launch the browser", "Off (default) = the ego-cli readiness probe never launches the browser: when --status cannot prove it is already up, the heredoc check is skipped and the browser starts on the first real bcdp_* call (no browser window at plugin startup). On = the probe verifies the SDK harness at startup, which may open the browser window"],
				zh: ["探测允许拉起浏览器", "关（默认）= ego-cli 就绪探测绝不拉起 ego 浏览器：--status 证明浏览器已在跑才做 heredoc 验证，否则跳过，浏览器推迟到首个真实 bcdp_* 调用才启动（插件启动不再弹浏览器窗口）；开 = 挂载时预先验证 SDK harness，可能当场弹出浏览器窗口"]
			},
			{
				k: "chromePath",
				kind: "str",
				en: ["Chrome/Chromium path", "Empty = auto-detect"],
				zh: ["Chrome/Chromium 路径", "留空 = 自动探测"]
			},
			{
				k: "localHeadless",
				kind: "sel",
				options: [
					"auto",
					"headless",
					"headed"
				],
				en: HEADLESS_COPY.en.localHeadless,
				zh: HEADLESS_COPY.zh.localHeadless
			},
			{
				k: "autoHeadedOnHuman",
				kind: "bool",
				en: HEADLESS_COPY.en.autoHeadedOnHuman,
				zh: HEADLESS_COPY.zh.autoHeadedOnHuman
			},
			{
				k: "headlessShell",
				kind: "bool",
				en: HEADLESS_COPY.en.headlessShell,
				zh: HEADLESS_COPY.zh.headlessShell
			},
			{
				k: "localLaunchPolicy",
				kind: "sel",
				options: [
					"on-demand",
					"eager",
					"manual"
				],
				en: ["Local browser start policy", "on-demand (default) = start only on the first call that really touches a page, so DSH boots with no browser window; eager = start at plugin mount (pops a window on every DSH start); manual = only via /bcdp browser start. Orthogonal to headless: on-demand + headed = clean boot, window on first page action"],
				zh: ["本地浏览器启动时机", "on-demand（默认）= 只在首个真正碰页面的调用才启动，DSH 启动不再弹浏览器窗口；eager = 插件挂载即启动（每次开 DSH 都弹窗，1.12.2 及更早的行为）；manual = 只有 /bcdp browser start 能起。与无头开关正交：on-demand + 有头 = 启动干净、首次页面操作才出窗口"]
			},
			{
				k: "localUserDataDir",
				kind: "str",
				en: ["Local profile dir", "Empty = managed dir; never point at your daily Chrome profile"],
				zh: ["本地浏览器 Profile 目录", "留空 = 托管目录；不要指向日常使用的 Chrome 配置"]
			},
			{
				k: "legacyEgoToolNames",
				kind: "bool",
				en: ["Also register legacy ego_* tool names", "For scripts written before the bcdp_* rename; conflicts with the upstream ego-browser plugin"],
				zh: ["同时注册旧版 ego_* 工具名", "给 bcdp_* 更名前的脚本用；与上游 ego-browser 插件互斥"]
			}
		]
	},
	{
		gk: "gCapture",
		foldable: true,
		en: "Capture & streaming",
		zh: "截图与推流",
		fields: [
			{
				k: "captureBackend",
				kind: "sel",
				options: [
					"auto",
					"cdp",
					"ffmpeg"
				],
				en: ["Capture backend", "auto, cdp, or ffmpeg"],
				zh: ["截取后端", "auto / cdp / ffmpeg"]
			},
			{
				k: "streamProfile",
				kind: "sel",
				options: [
					"low",
					"balanced",
					"high"
				],
				en: ["Capture quality profile", "Overall quality preset"],
				zh: ["画质档位", "整体画质预设"]
			},
			{
				k: "cdpFps",
				kind: "num",
				min: 5,
				max: 30,
				step: 1,
				en: ["CDP preview FPS", ""],
				zh: ["CDP 预览帧率", ""]
			},
			{
				k: "cdpQuality",
				kind: "num",
				min: 1,
				max: 100,
				step: 1,
				en: ["CDP JPEG quality", ""],
				zh: ["CDP JPEG 质量", ""]
			},
			{
				k: "cdpMaxWidth",
				kind: "num",
				min: 320,
				max: 1920,
				step: 40,
				en: ["CDP frame max width", ""],
				zh: ["CDP 帧最大宽度", ""]
			},
			{
				k: "cdpBackstopIntervalMs",
				kind: "num",
				min: 1e3,
				max: 1e4,
				step: 100,
				en: CAPTURE_COPY.en.cdpBackstopIntervalMs,
				zh: CAPTURE_COPY.zh.cdpBackstopIntervalMs
			},
			{
				k: "cdpBackstopScreenshot",
				kind: "bool",
				en: CAPTURE_COPY.en.cdpBackstopScreenshot,
				zh: CAPTURE_COPY.zh.cdpBackstopScreenshot
			},
			{
				k: "ffmpegFps",
				kind: "num",
				min: 5,
				max: 30,
				step: 1,
				en: ["FFmpeg video FPS", ""],
				zh: ["FFmpeg 视频帧率", ""]
			},
			{
				k: "ffmpegMaxWidth",
				kind: "num",
				min: 320,
				max: 1920,
				step: 40,
				en: ["FFmpeg max width", ""],
				zh: ["FFmpeg 最大宽度", ""]
			},
			{
				k: "ffmpegBitrateKbps",
				kind: "num",
				min: 500,
				max: 2e4,
				step: 250,
				en: ["FFmpeg bitrate (kbps)", ""],
				zh: ["FFmpeg 码率（kbps）", ""]
			},
			{
				k: "ffmpegEncoder",
				kind: "sel",
				options: [
					"auto",
					"software",
					"h264_mf",
					"h264_nvenc",
					"h264_qsv",
					"h264_amf",
					"h264_videotoolbox",
					"h264_vaapi"
				],
				en: ["FFmpeg H.264 encoder", ""],
				zh: ["FFmpeg H.264 编码器", ""]
			},
			{
				k: "ffmpegPath",
				kind: "str",
				en: ["FFmpeg path", "Empty = detect PATH or managed install"],
				zh: ["FFmpeg 路径", "留空 = 探测 PATH 或托管安装"]
			},
			{
				k: "cursorHud",
				kind: "bool",
				en: ["Draw cursor HUD into screenshots", ""],
				zh: ["截图绘制光标 HUD", ""]
			},
			{
				k: "cursorName",
				kind: "str",
				en: ["Cursor HUD label", ""],
				zh: ["光标 HUD 名称", ""]
			},
			{
				k: "githubMirror",
				kind: "str",
				en: ["GitHub download mirror", "HTTPS base replacing https://github.com for managed downloads"],
				zh: ["GitHub 下载镜像", "托管下载时替换 https://github.com 的 HTTPS 前缀"]
			},
			{
				k: "runtimeArgs",
				kind: "str",
				en: ["Extra runtime args", "Appended to the vendored runtime argv; next bcdp_* call"],
				zh: ["运行时附加参数", "追加到托管运行时 argv；下次 bcdp_* 调用生效"]
			},
			{
				k: "chromeArgs",
				kind: "str",
				en: ["Extra Chrome args", "Appended to the Chrome launch argv; next cold start"],
				zh: ["Chrome 附加启动参数", "追加到 Chrome 启动 argv；下次冷启动生效"]
			},
			{
				k: "cliFramePollEnabled",
				kind: "bool",
				en: ["ego-cli fallback frames (3s)", "With no CDP screencast (local ego-cli link active), capture one screenshot every 3s through the CLI while a watch panel is connected. Polling stops when the browser exits and never launches it. Off = panel shows a placeholder and no screenshot subprocess is spawned"],
				zh: ["ego-cli 降级帧（3s 一刷）", "无 CDP screencast（本机 ego-cli 激活）且观察窗已连接时，每 3s 走一次 CLI 截图填充观察窗画面区；浏览器退出即停、不会自行拉起。关 = 面板显示占位提示、不拉截图子进程"]
			},
			{
				k: "tabTracking",
				kind: "sel",
				options: ["active", "all"],
				en: ["Tab tracking (CLI routes)", "active = capture only the browser-active tab; all = capture every tab in the space (one picture each), the active one outlined green"],
				zh: ["tab 跟踪模式（CLI 路线）", "仅激活 = 只抓浏览器激活的那个 tab；全模式 = space 内每个 tab 各出一张图，激活那个用绿框标出"]
			}
		]
	},
	{
		gk: "gJudge",
		foldable: true,
		en: "Judgement (JEV / Laya)",
		zh: "评审（JEV / Laya）",
		fields: [
			{
				k: "judgePrefer",
				kind: "str",
				en: ["Judge hop order", "Comma separated; defaults to \"laya,rule\""],
				zh: ["评审跳序", "逗号分隔；默认 \"laya,rule\""]
			},
			{
				k: "jevUrl",
				kind: "str",
				en: ["JEV base URL", "Leave empty to skip the jev hop"],
				zh: ["JEV 基础 URL", "留空 = 跳过 jev 跳"]
			},
			{
				k: "jevKey",
				kind: "secret",
				en: ["JEV bearer key", "Empty = the jev hop is skipped"],
				zh: ["JEV Bearer Key", "留空 = 跳过 jev 跳"]
			},
			{
				k: "jevModel",
				kind: "str",
				en: ["JEV model", ""],
				zh: ["JEV 模型名", ""]
			},
			{
				k: "jevChunkSize",
				kind: "num",
				min: 1,
				max: 255,
				step: 1,
				en: ["JEV candidates per round", ""],
				zh: ["JEV 每轮候选上限", ""]
			},
			{
				k: "jevMaxImageBytes",
				kind: "num",
				min: 0,
				step: 1024,
				en: ["JEV frame byte budget (0 = unbounded)", ""],
				zh: ["JEV 单帧字节预算（0 = 不限）", ""]
			},
			{
				k: "jevHistoryLimit",
				kind: "num",
				min: 0,
				max: 20,
				step: 1,
				en: ["JEV recent-step window", ""],
				zh: ["JEV 近期步数窗口", ""]
			},
			{
				k: "jevArchiveImage",
				kind: "bool",
				en: ["Embed screenshot in archived bundle", ""],
				zh: ["归档包内嵌截图", ""]
			},
			{
				k: "jevEvaluate",
				kind: "bool",
				en: ["Evaluate every action with the judge", "Costs one judgement call per action"],
				zh: ["每步动作都过评审", "每步多花一次评审调用"]
			},
			{
				k: "jevStepBudget",
				kind: "num",
				min: 1,
				max: 200,
				step: 1,
				en: ["Rounds per bcdp_jev_run", ""],
				zh: ["单次 bcdp_jev_run 轮数上限", ""]
			},
			{
				k: "jevWallMs",
				kind: "num",
				min: 1e3,
				max: 36e5,
				step: 1e3,
				en: ["Wall-clock ceiling per run (ms)", ""],
				zh: ["单次运行墙钟上限（ms）", ""]
			},
			{
				k: "layaUrl",
				kind: "str",
				en: ["Laya base URL", "The sidecar serves 8000"],
				zh: ["Laya 基础 URL", "sidecar 服务 8000 端口"]
			},
			{
				k: "layaKey",
				kind: "secret",
				en: ["Laya key (required)", "Keyless calls are a guaranteed 401"],
				zh: ["Laya Key（必填）", "无 Key 必然 401"]
			},
			{
				k: "layaModel",
				kind: "str",
				en: ["Laya model", ""],
				zh: ["Laya 模型名", ""]
			}
		]
	}
];
function famText(item, kind) {
	const pair = _egoLocale === "zh" ? item.zh : item.en;
	if (kind === "title") return pair[0];
	return pair[1] || "";
}
function FamProxyBlock(props) {
	const h = React.createElement;
	const value = props.value || {};
	const writable = props.writable === true;
	function t(key) {
		return proxyDict(_egoLocale)[key] || PROXY_COPY.en[key] || String(key);
	}
	const foldState = React.useState(function() {
		return readFold("gProxy");
	});
	const open = foldState[0], setOpen = foldState[1];
	const draftState = React.useState("");
	const entry = draftState[0], setEntry = draftState[1];
	const errState = React.useState("");
	const errKey = errState[0], setErrKey = errState[1];
	const dragState = React.useState(null);
	const dragFrom = dragState[0], setDragFrom = dragState[1];
	const rows = proxyRowsOf(value.proxyGroup);
	const headStyle = {
		fontSize: "12px",
		fontWeight: 600,
		color: "var(--dsw-alias-label-secondary, rgba(127,127,127,.9))",
		padding: "2px 0 4px"
	};
	const chevronStyle = {
		fontSize: "10px",
		lineHeight: "16px",
		flex: "0 0 auto",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))"
	};
	const descStyle = {
		fontSize: "12px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))",
		lineHeight: 1.5
	};
	const inputStyle = {
		width: "100%",
		font: "inherit",
		color: "inherit",
		background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
		borderRadius: "8px",
		padding: "5px 10px",
		boxSizing: "border-box"
	};
	const rowStyle = {
		display: "flex",
		alignItems: "center",
		gap: "12px",
		padding: "6px 0"
	};
	const labelStyle = {
		fontSize: "13px",
		flex: "0 0 auto",
		whiteSpace: "nowrap",
		paddingRight: "12px"
	};
	const controlWrap = {
		flex: "1 1 auto",
		minWidth: 0,
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-end"
	};
	const selectStyle = Object.assign({}, inputStyle, {
		width: "auto",
		maxWidth: "100%"
	});
	const btnStyle = {
		font: "inherit",
		fontSize: "12px",
		cursor: writable ? "pointer" : "not-allowed",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
		background: "none",
		color: "var(--dsw-alias-label-primary, inherit)",
		borderRadius: "8px",
		padding: "3px 9px",
		flex: "0 0 auto"
	};
	const rowValueStyle = {
		flex: "1 1 auto",
		minWidth: 0,
		font: "inherit",
		fontSize: "12px",
		color: "inherit",
		background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
		borderRadius: "8px",
		padding: "3px 9px",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap"
	};
	function toggle() {
		const next = !open;
		setOpen(next);
		writeFold("gProxy", next);
	}
	function writeGroup(next) {
		commitField(props.scope, "proxyGroup", next).then(function(ok) {
			if (ok === false) setErrKey("errWrite");
		}, function() {
			setErrKey("errWrite");
		});
	}
	function tryAdd() {
		if (!writable) return;
		const raw = String(entry || "").trim();
		if (raw === "") {
			setErrKey("");
			return;
		}
		const res = normalizeProxyEntry(raw);
		if (res.ok === false) {
			setErrKey(proxyEntryErrorKey(res.error));
			return;
		}
		const proxy = res.proxy;
		if (rows.some(function(row) {
			return sameProxyEntry(row, proxy);
		})) {
			setErrKey("errDuplicate");
			return;
		}
		if (rows.length >= PROXY_GROUP_MAX) {
			setErrKey("errMax");
			return;
		}
		setErrKey("");
		setEntry("");
		writeGroup(rows.concat([proxy]));
	}
	function removeAt(idx) {
		if (!writable) return;
		setErrKey("");
		writeGroup(rows.filter(function(_row, i) {
			return i !== idx;
		}));
	}
	function moveRow$1(from, to, before) {
		if (!writable) return;
		if (to < 0 || to >= rows.length) return;
		const next = reorderProxyRows(rows, from, to, before);
		if (next.length === rows.length && next.every(function(r, i) {
			return r === rows[i];
		})) return;
		setErrKey("");
		writeGroup(next);
	}
	function dropAt(idx, e) {
		const rect = e && e.currentTarget && typeof e.currentTarget.getBoundingClientRect === "function" ? e.currentTarget.getBoundingClientRect() : null;
		const before = rect === null ? true : e.clientY - rect.top < rect.height / 2;
		if (dragFrom === null) return;
		moveRow$1(dragFrom, idx, before);
	}
	return h("div", { style: {
		borderTop: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
		paddingTop: "6px"
	} }, h("button", {
		type: "button",
		onClick: toggle,
		"aria-expanded": open,
		"aria-label": t("groupTitle"),
		style: {
			display: "flex",
			alignItems: "center",
			gap: "6px",
			width: "100%",
			background: "none",
			border: "none",
			padding: 0,
			margin: 0,
			cursor: "pointer",
			font: "inherit",
			textAlign: "left",
			color: "inherit"
		}
	}, h("span", { style: chevronStyle }, open ? "▾" : "▸"), h("span", { style: Object.assign({}, headStyle, {
		flex: "1 1 auto",
		minWidth: 0
	}) }, t("groupTitle")), h("span", { style: {
		fontSize: "10px",
		flex: "0 0 auto",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
	} }, open ? "" : t("itemCount").replace("{n}", String(rows.length)))), open ? h("div", { style: {
		display: "grid",
		gap: "4px"
	} }, h("div", { style: descStyle }, t("groupHint")), h("div", { style: descStyle }, t("plaintext")), h("div", { style: rowStyle }, h("span", { style: labelStyle }, t("modeLabel")), h("div", { style: controlWrap }, h("select", {
		value: String(value.proxyMode || "auto"),
		disabled: !writable,
		style: selectStyle,
		onChange: function(e) {
			commitField(props.scope, "proxyMode", e.target.value);
		}
	}, h("option", { value: "auto" }, t("modeAuto")), h("option", { value: "proxy" }, t("modeProxy")), h("option", { value: "direct" }, t("modeDirect"))))), h("div", { style: {
		display: "grid",
		gap: "4px",
		padding: "6px 0"
	} }, h("span", { style: { fontSize: "13px" } }, t("groupLabel")), rows.length === 0 ? h("div", { style: descStyle }, t("emptyList")) : h("div", { style: {
		display: "grid",
		gap: "4px"
	} }, rows.map(function(row, idx) {
		const sortable = writable && rows.length > 1;
		const dragging = dragFrom === idx;
		return h("div", {
			key: row,
			draggable: sortable,
			onDragStart: function(e) {
				if (!sortable) return;
				setDragFrom(idx);
				try {
					e.dataTransfer.effectAllowed = "move";
					e.dataTransfer.setData("text/plain", String(idx));
				} catch (_) {}
			},
			onDragEnd: function() {
				setDragFrom(null);
			},
			onDragOver: function(e) {
				if (sortable && dragFrom !== null) {
					e.preventDefault();
					try {
						e.dataTransfer.dropEffect = "move";
					} catch (_) {}
				}
			},
			onDrop: function(e) {
				if (!sortable) return;
				e.preventDefault();
				dropAt(idx, e);
				setDragFrom(null);
			},
			style: {
				display: "flex",
				alignItems: "center",
				gap: "8px",
				cursor: sortable ? "grab" : "default",
				opacity: dragging ? .4 : 1,
				borderTop: dragging ? "2px solid var(--dsw-alias-label-primary, #0a84ff)" : "2px solid transparent"
			}
		}, sortable ? h("span", {
			title: t("dragLabel"),
			"aria-hidden": "true",
			style: {
				flex: "0 0 auto",
				fontSize: "12px",
				color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))",
				userSelect: "none"
			}
		}, "≡") : null, h("span", {
			style: rowValueStyle,
			title: row
		}, row), sortable ? h("button", {
			type: "button",
			disabled: idx === 0,
			title: t("moveUpLabel"),
			"aria-label": t("moveUpLabel"),
			style: Object.assign({}, btnStyle, { opacity: idx === 0 ? .35 : 1 }),
			onClick: function() {
				moveRow$1(idx, idx - 1, true);
			}
		}, "↑") : null, sortable ? h("button", {
			type: "button",
			disabled: idx === rows.length - 1,
			title: t("moveDownLabel"),
			"aria-label": t("moveDownLabel"),
			style: Object.assign({}, btnStyle, { opacity: idx === rows.length - 1 ? .35 : 1 }),
			onClick: function() {
				moveRow$1(idx, idx + 1, false);
			}
		}, "↓") : null, h("button", {
			type: "button",
			disabled: !writable,
			title: t("removeLabel"),
			"aria-label": t("removeLabel"),
			style: btnStyle,
			onClick: function() {
				removeAt(idx);
			}
		}, "×"));
	})), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap",
		paddingTop: "2px"
	} }, h("input", {
		type: "text",
		value: entry,
		disabled: !writable,
		placeholder: t("addPlaceholder"),
		style: Object.assign({}, inputStyle, {
			flex: "1 1 180px",
			width: "auto",
			minWidth: 0,
			fontSize: "12px",
			padding: "4px 8px"
		}),
		onChange: function(e) {
			setEntry(e.target.value);
			if (errKey) setErrKey("");
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") {
				e.preventDefault();
				tryAdd();
			}
		}
	}), h("button", {
		type: "button",
		disabled: !writable,
		style: btnStyle,
		onClick: tryAdd
	}, t("addButton"))), errKey ? h("div", { style: {
		fontSize: "11px",
		color: "#ff453a"
	} }, t(errKey).replace("{n}", String(PROXY_GROUP_MAX))) : null, h("span", { style: descStyle }, t("groupHintInput"))), h("div", { style: rowStyle }, h("span", { style: labelStyle }, t("timeoutLabel")), h("div", { style: controlWrap }, h(FamNumInput, {
		f: {
			k: "proxyProbeTimeoutMs",
			min: 200,
			max: 3e4,
			step: 100
		},
		v: value.proxyProbeTimeoutMs,
		writable,
		scope: props.scope
	}))), h("div", { style: descStyle }, t("probeHint")), h("div", { style: descStyle }, t("vaultHint"))) : null);
}
function FamilySettingsCard(props) {
	const scope = props.scope;
	const snapshot = React.useSyncExternalStore(function(listener) {
		return scope.subscribe(listener);
	}, function() {
		return scope.getSnapshot();
	});
	const value = snapshot.value || {};
	const writable = snapshot.writable === true;
	const h = React.createElement;
	const guideState = React.useState(function() {
		return !isGuideSkipped("browser-cdp");
	});
	const guideOpen = guideState[0], setGuideOpen = guideState[1];
	return h("div", { style: {
		display: "grid",
		gap: "8px"
	} }, h("div", {
		key: "guide-restart",
		style: { paddingBottom: "2px" }
	}, h(GuideRestartButton, {
		ns: "browser-cdp",
		onOpen: function() {
			setGuideOpen(true);
		}
	})), guideOpen ? h(GuidePanel, {
		key: "guide",
		ns: "browser-cdp",
		steps: guideSteps(BROWSER_CDP_GUIDE_STEPS),
		onClose: function() {
			setGuideOpen(false);
		}
	}) : null, h(FamLinks, {
		key: "links",
		first: true,
		value,
		writable,
		scope
	}), FAM_FIELD_GROUPS.map(function(group) {
		return h(FamGroup, {
			key: group.gk,
			group,
			value,
			writable,
			scope
		});
	}), h(FamProxyBlock, {
		key: "proxy",
		value,
		writable,
		scope
	}), h("span", {
		key: "star-row",
		ref: function(node) {
			if (node && !node.firstChild) node.appendChild(mountStarRow());
		}
	}));
}
function FamGroup(props) {
	const group = props.group;
	const h = React.createElement;
	const title = _egoLocale === "zh" ? group.zh : group.en;
	const foldable = group.foldable === true;
	const foldState = React.useState(function() {
		return foldable ? readFold(group.gk) : true;
	});
	const open = foldState[0], setOpen = foldState[1];
	const headStyle = {
		fontSize: "12px",
		fontWeight: 600,
		color: "var(--dsw-alias-label-secondary, rgba(127,127,127,.9))",
		padding: "2px 0 4px"
	};
	const chevronStyle = {
		fontSize: "10px",
		lineHeight: "16px",
		flex: "0 0 auto",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))"
	};
	function toggle() {
		const next = !open;
		setOpen(next);
		writeFold(group.gk, next);
	}
	return h("div", { style: {
		borderTop: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
		paddingTop: "6px"
	} }, foldable ? h("button", {
		type: "button",
		onClick: toggle,
		"aria-expanded": open,
		"aria-label": title,
		style: {
			display: "flex",
			alignItems: "center",
			gap: "6px",
			width: "100%",
			background: "none",
			border: "none",
			padding: 0,
			margin: 0,
			cursor: "pointer",
			font: "inherit",
			textAlign: "left",
			color: "inherit"
		}
	}, h("span", { style: chevronStyle }, open ? "▾" : "▸"), h("span", { style: {
		...headStyle,
		flex: "1 1 auto",
		minWidth: 0
	} }, title), h("span", { style: {
		fontSize: "10px",
		flex: "0 0 auto",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
	} }, open ? "" : String(group.fields.length) + (_egoLocale === "zh" ? " 项" : " items"))) : h("div", { style: headStyle }, title), foldable && !open ? null : group.fields.map(function(f) {
		return h(FamField, {
			key: f.k,
			f,
			group,
			...props
		});
	}));
}
function FamField(props) {
	const f = props.f;
	const value = props.value;
	const writable = props.writable;
	const scope = props.scope;
	const h = React.createElement;
	const rowStyle = {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: "12px",
		padding: "6px 0"
	};
	const label = h("div", { style: {
		display: "flex",
		flexDirection: "column",
		gap: "2px",
		minWidth: 0
	} }, h("span", { style: {
		fontSize: "13px",
		color: "var(--dsw-alias-label-primary, inherit)"
	} }, famText(f, "title")), f.desc === false || !famText(f, "desc") ? null : h("span", { style: {
		fontSize: "12px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))",
		lineHeight: 1.5
	} }, famText(f, "desc")));
	if (f.kind === "bool") return h(FamBoolRow, {
		f,
		value,
		writable,
		scope
	});
	if (f.kind === "num") return h("div", { style: rowStyle }, label, h(FamNumInput, {
		f,
		v: value[f.k],
		writable,
		scope
	}));
	if (f.kind === "sel") return h("div", { style: rowStyle }, label, h("select", {
		value: String(value[f.k] ?? f.options[0]),
		disabled: !writable,
		style: {
			font: "inherit",
			color: "inherit",
			background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
			border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
			borderRadius: "8px",
			padding: "4px 8px"
		},
		onChange: function(e) {
			commitField(scope, f.k, e.target.value);
		}
	}, f.options.map(function(o) {
		return h("option", {
			key: o,
			value: o
		}, o);
	})));
	return h("div", { style: {
		display: "grid",
		gap: "2px",
		padding: "6px 0"
	} }, label, h(FamStrInput, {
		f,
		v: value[f.k],
		writable,
		scope
	}));
}
function FamSwitch(props) {
	const h = React.createElement;
	const on = props.checked === true;
	const busy = props.busy === true;
	const disabled = props.writable !== true || busy;
	return h("button", {
		type: "button",
		role: "switch",
		"aria-checked": on,
		"aria-label": props.ariaLabel || "",
		disabled,
		title: props.title || "",
		style: {
			flex: "0 0 auto",
			width: "38px",
			height: "22px",
			padding: 0,
			boxSizing: "border-box",
			position: "relative",
			cursor: disabled ? "default" : "pointer",
			borderRadius: "999px",
			border: "1px solid transparent",
			background: on ? "var(--dsw-alias-bg-brand, #3a76f0)" : "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.28))",
			opacity: busy ? .55 : 1,
			transition: "background .16s ease, opacity .16s ease"
		},
		onClick: function() {
			props.onToggle(!on);
		}
	}, h("span", { style: {
		position: "absolute",
		top: "1px",
		left: "1px",
		width: "18px",
		height: "18px",
		borderRadius: "999px",
		boxSizing: "border-box",
		background: "var(--dsw-alias-label-inverse, #fff)",
		boxShadow: "0 1px 2px rgba(0,0,0,.35)",
		transform: on ? "translateX(16px)" : "translateX(0)",
		transition: "transform .16s ease"
	} }));
}
function FamBoolRow(props) {
	const f = props.f;
	const scope = props.scope;
	const writable = props.writable;
	const h = React.createElement;
	const host = props.value[f.k] === true;
	const pendingState = React.useState(void 0);
	const pending = pendingState[0], setPending = pendingState[1];
	const errState = React.useState(false);
	const failed = errState[0], setFailed = errState[1];
	React.useEffect(function() {
		if (pending !== void 0 && props.value[f.k] === pending) setPending(void 0);
	}, [props.value[f.k]]);
	const shown = pending === void 0 ? host : pending === true;
	const rowStyle = {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: "12px",
		padding: "6px 0"
	};
	const textCol = {
		display: "flex",
		flexDirection: "column",
		gap: "2px",
		minWidth: 0
	};
	const titleStyle = {
		fontSize: "13px",
		color: "var(--dsw-alias-label-primary, inherit)"
	};
	const descStyle = {
		fontSize: "12px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))",
		lineHeight: 1.5
	};
	function toggle(next) {
		if (writable !== true || pending !== void 0) return;
		setFailed(false);
		setPending(next);
		commitField(scope, f.k, next).then(function(ok) {
			if (ok === true) return;
			setPending(void 0);
			setFailed(true);
		});
	}
	return h("div", { style: {
		display: "grid",
		gap: "2px"
	} }, h("div", { style: rowStyle }, h("div", { style: textCol }, h("span", { style: titleStyle }, famText(f, "title")), f.desc === false || !famText(f, "desc") ? null : h("span", { style: descStyle }, famText(f, "desc"))), h(FamSwitch, {
		checked: shown,
		busy: pending !== void 0,
		writable,
		ariaLabel: famText(f, "title"),
		onToggle: toggle
	})), failed ? h("span", { style: {
		fontSize: "12px",
		color: "var(--dsw-alias-text-danger, #e5534b)"
	} }, _egoLocale === "zh" ? "保存未成功（已重试），开关已回到宿主当前值。" : "Save failed after retries; the switch is back to the host value.") : null);
}
function FamNumInput(props) {
	const f = props.f;
	const h = React.createElement;
	const draft = React.useState(props.v === void 0 || props.v === null ? "" : String(props.v));
	const v = draft[0], setV = draft[1];
	React.useEffect(function() {
		setV(props.v === void 0 || props.v === null ? "" : String(props.v));
	}, [props.v]);
	return h("input", {
		type: "number",
		min: f.min,
		max: f.max,
		step: f.step,
		value: v,
		disabled: !props.writable,
		style: {
			width: "96px",
			font: "inherit",
			color: "inherit",
			background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
			border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
			borderRadius: "8px",
			padding: "4px 8px"
		},
		onChange: function(e) {
			setV(e.target.value);
		},
		onBlur: function() {
			if (v === "") return;
			let n = Number(v);
			if (!isFinite(n)) return;
			n = Math.round(n / (f.step || 1)) * (f.step || 1);
			if (f.min !== void 0) n = Math.max(f.min, n);
			if (f.max !== void 0) n = Math.min(f.max, n);
			commitField(props.scope, f.k, n);
		}
	});
}
function FamStrInput(props) {
	const f = props.f;
	const h = React.createElement;
	const draft = React.useState(props.v === void 0 || props.v === null ? "" : String(props.v));
	const v = draft[0], setV = draft[1];
	React.useEffect(function() {
		setV(props.v === void 0 || props.v === null ? "" : String(props.v));
	}, [props.v]);
	return h("input", {
		type: f.kind === "secret" ? "password" : "text",
		value: v,
		disabled: !props.writable,
		style: {
			width: "100%",
			font: "inherit",
			color: "inherit",
			background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
			border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
			borderRadius: "8px",
			padding: "5px 10px",
			boxSizing: "border-box"
		},
		onChange: function(e) {
			setV(e.target.value);
		},
		onBlur: function() {
			commitField(props.scope, f.k, v);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") commitField(props.scope, f.k, v);
		}
	});
}
function FamRowInput(props) {
	const h = React.createElement;
	const empty = props.v === void 0 || props.v === null ? "" : String(props.v);
	const draft = React.useState(empty);
	const v = draft[0], setV = draft[1];
	React.useEffect(function() {
		setV(props.v === void 0 || props.v === null ? "" : String(props.v));
	}, [props.v]);
	function commit() {
		if (v !== empty) props.onCommit(v);
	}
	return h("input", {
		type: "text",
		value: v,
		disabled: !props.writable,
		placeholder: props.placeholder || "",
		style: {
			flex: "1 1 140px",
			minWidth: 0,
			font: "inherit",
			fontSize: "12px",
			color: "inherit",
			background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
			border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
			borderRadius: "8px",
			padding: "3px 8px"
		},
		onChange: function(e) {
			setV(e.target.value);
		},
		onBlur: commit,
		onKeyDown: function(e) {
			if (e.key === "Enter") commit();
		}
	});
}
function FamLinks(props) {
	const value = props.value;
	const writable = props.writable;
	const scope = props.scope;
	const h = React.createElement;
	const links = Array.isArray(value.links) ? value.links : [];
	const cdpMode = typeof value.cdpMode === "string" ? value.cdpMode : "auto";
	const rawActivation = {
		headed: typeof value.activeTargetIdHeaded === "string" ? value.activeTargetIdHeaded : "",
		headless: typeof value.activeTargetIdHeadless === "string" ? value.activeTargetIdHeadless : "",
		legacy: typeof value.activeTargetId === "string" ? value.activeTargetId : ""
	};
	const activation = readActivation(links, rawActivation);
	const headedChoices = activationChoices(links, "headed");
	const headlessChoices = activationChoices(links, "headless");
	const errState = React.useState("");
	const errText = errState[0], setErrText = errState[1];
	const probeState = React.useState("");
	const probingId = probeState[0], setProbingId = probeState[1];
	const addLabelState = React.useState("");
	const addLabel = addLabelState[0], setAddLabel = addLabelState[1];
	const addEndpointState = React.useState("");
	const addEndpoint = addEndpointState[0], setAddEndpoint = addEndpointState[1];
	const addCliPathState = React.useState("");
	const addCliPath = addCliPathState[0], setAddCliPath = addCliPathState[1];
	const addLpPathState = React.useState("");
	const addLpPath = addLpPathState[0], setAddLpPath = addLpPathState[1];
	const addTabbitPathState = React.useState("");
	const addTabbitPath = addTabbitPathState[0], setAddTabbitPath = addTabbitPathState[1];
	const addObscuraPathState = React.useState("");
	const addObscuraPath = addObscuraPathState[0], setAddObscuraPath = addObscuraPathState[1];
	const addMoliPathState = React.useState("");
	const addMoliPath = addMoliPathState[0], setAddMoliPath = addMoliPathState[1];
	const btnStyle = {
		font: "inherit",
		fontSize: "12px",
		cursor: writable ? "pointer" : "not-allowed",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
		background: "none",
		color: "var(--dsw-alias-label-primary, inherit)",
		borderRadius: "8px",
		padding: "2px 8px",
		flex: "0 0 auto"
	};
	const badgeStyle = {
		fontSize: "10px",
		fontWeight: 600,
		letterSpacing: ".04em",
		flex: "0 0 auto",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
		borderRadius: "6px",
		padding: "0 5px",
		lineHeight: "16px"
	};
	const inputStyle = {
		font: "inherit",
		fontSize: "12px",
		color: "inherit",
		background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))",
		border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))",
		borderRadius: "8px",
		padding: "3px 8px"
	};
	const FORM_BADGE_KEY = {
		headed: "formBadgeHeaded",
		headless: "formBadgeHeadless",
		"headless-shell": "formBadgeShell"
	};
	function formBadgeStyle(form) {
		return {
			fontSize: "10px",
			fontWeight: 600,
			letterSpacing: ".04em",
			flex: "0 0 auto",
			borderRadius: "6px",
			padding: "0 5px",
			lineHeight: "16px",
			border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
			color: form === "headed" ? "#30d158" : form === "headless-shell" ? "#ff9f0a" : "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
		};
	}
	function commitActivation(next) {
		const patch = patchFor(rawActivation, activation, next);
		for (let pi = 0; pi < patch.length; pi++) commitField(scope, patch[pi].field, patch[pi].value);
	}
	function slotOptions(choices, value$1) {
		const opts = choices.map(function(c) {
			return h("option", {
				key: c.id,
				value: c.id,
				disabled: c.disabled
			}, c.label);
		});
		if (value$1 !== "" && !choices.some(function(c) {
			return c.id === value$1;
		})) opts.unshift(h("option", {
			key: "__stale",
			value: value$1
		}, value$1 + " · " + wt("linksFormStale")));
		return opts;
	}
	function writeLinks(next) {
		commitField(scope, "links", next).then(function(ok) {
			if (ok === false) setErrText(wt("linksWriteFailed"));
		}, function() {
			setErrText(wt("linksWriteFailed"));
		});
	}
	function limitText() {
		return wt("linksLimitReached", { n: MAX_LINKS });
	}
	function addCdp() {
		if (!isValidEndpoint(addEndpoint)) {
			setErrText(wt("linksEndpointInvalid"));
			return;
		}
		const res = addRow(links, buildCdpRow({
			label: addLabel,
			endpoint: addEndpoint
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : wt("linksEndpointInvalid"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddLabel("");
		setAddEndpoint("");
		setErrText("");
	}
	function addCli() {
		const res = addRow(links, buildCliRow({
			label: "",
			cliPath: addCliPath
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : wt("linksAddCliExists"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddCliPath("");
		setErrText("");
	}
	function addLp() {
		const res = addRow(links, buildLpRow({
			label: "",
			servePath: addLpPath
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : wt("linksAddLpExists"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddLpPath("");
		setErrText("");
	}
	function addTabbit() {
		const res = addRow(links, buildTabbitRow({
			label: "",
			cliPath: addTabbitPath
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : wt("linksAddTabbitExists"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddTabbitPath("");
		setErrText("");
	}
	function addObscura() {
		const res = addRow(links, buildObscuraRow({
			label: "",
			servePath: addObscuraPath
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : res.code === "obscura-already-exists" ? wt("linksAddObscuraExists") : wt("linksAddObscuraExists"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddObscuraPath("");
		setErrText("");
	}
	function addMoli() {
		const res = addRow(links, buildMoliRow({
			label: "",
			servePath: addMoliPath
		}));
		if (res.code) {
			setErrText(res.code === "link-limit-reached" ? limitText() : res.code === "moli-already-exists" ? wt("linksAddMoliExists") : wt("linksAddMoliExists"));
			return;
		}
		writeLinks(res.links);
		if (activation.headed === "" && activation.headless === "") commitActivation(withRow(activation, res.links[res.links.length - 1]));
		setAddMoliPath("");
		setErrText("");
	}
	function removeOne(row) {
		const res = removeRow(links, row.id);
		writeLinks(res.links);
		const removedId = res.removed && res.removed.id !== void 0 ? res.removed.id : null;
		if (removedId !== null) commitActivation({
			headed: activation.headed === removedId ? "" : activation.headed,
			headless: activation.headless === removedId ? "" : activation.headless,
			source: "split"
		});
	}
	function probeOne(row) {
		if (probingId !== "" || !isValidEndpoint(row.endpoint)) return;
		setProbingId(row.id);
		setErrText("");
		postJson("/bcdp/api/cdp-probe", { endpoint: row.endpoint }).then(function(data) {
			const outcome = data && data.value && data.value.outcome ? data.value.outcome : {
				ok: false,
				code: "probe-failed",
				message: "no outcome"
			};
			if (outcome && outcome.engine === void 0 && outcome.ok === true) outcome.engine = "chrome";
			writeLinks(applyProbe(links, row.id, outcome, Date.now()));
		}).catch(function(error) {
			writeLinks(applyProbe(links, row.id, {
				ok: false,
				code: "probe-failed",
				message: String(error && error.message || error)
			}, Date.now()));
		}).then(function() {
			setProbingId("");
		});
	}
	const localActive = cdpMode === "local";
	const localRow = h("div", {
		key: "fam-links-local",
		style: {
			borderTop: "1px dashed var(--dsw-alias-border-l2, rgba(127,127,127,.18))",
			padding: "6px 0",
			display: "grid",
			gap: "4px"
		}
	}, h("div", { style: {
		display: "flex",
		alignItems: "center",
		gap: "8px",
		flexWrap: "wrap"
	} }, h(FamSwitch, {
		checked: value.allowLocalFallback === true,
		writable,
		title: wt("linksLocalEnableHint"),
		onToggle: function(next) {
			commitField(scope, "allowLocalFallback", next);
		}
	}), h("span", { style: badgeStyle }, "LOCAL"), h("span", { style: {
		fontSize: "13px",
		color: "var(--dsw-alias-label-primary, inherit)",
		flex: "1 1 120px",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap"
	} }, wt("linksLocalRow")), localActive ? h("span", { style: {
		fontSize: "11px",
		color: "#30d158",
		flex: "0 0 auto"
	} }, wt("linksActive")) : h("button", {
		type: "button",
		disabled: !writable,
		style: btnStyle,
		onClick: function() {
			commitField(scope, "cdpMode", "local");
		}
	}, wt("linksActivate"))));
	return h("div", { style: props.first === true ? {
		paddingTop: "0",
		display: "grid",
		gap: "4px"
	} : {
		borderTop: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))",
		paddingTop: "6px",
		display: "grid",
		gap: "4px"
	} }, h("div", { style: {
		fontSize: "12px",
		fontWeight: 600,
		color: "var(--dsw-alias-label-secondary, rgba(127,127,127,.9))",
		padding: "2px 0 4px"
	} }, wt("linksTitle")), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("span", { style: {
		fontSize: "11px",
		fontWeight: 600,
		color: "#30d158",
		flex: "0 0 auto"
	} }, wt("linksFormHeaded")), h("select", {
		value: activation.headed,
		disabled: !writable,
		title: wt("linksFormHint"),
		style: inputStyle,
		onChange: function(e) {
			commitActivation(withReservation(activation, "headed", e.target.value));
		}
	}, h("option", { value: "" }, wt("linksFormUnset")), slotOptions(headedChoices, activation.headed)), headedChoices.length === 0 ? h("span", { style: {
		fontSize: "11px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
	} }, wt("linksFormNoTarget")) : null, h("span", { style: {
		fontSize: "11px",
		fontWeight: 600,
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.85))",
		flex: "0 0 auto"
	} }, wt("linksFormHeadless")), h("select", {
		value: activation.headless,
		disabled: !writable,
		title: wt("linksFormHint"),
		style: inputStyle,
		onChange: function(e) {
			commitActivation(withReservation(activation, "headless", e.target.value));
		}
	}, h("option", { value: "" }, wt("linksFormUnset")), slotOptions(headlessChoices, activation.headless)), headlessChoices.length === 0 ? h("span", { style: {
		fontSize: "11px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
	} }, wt("linksFormNoTarget")) : null, h("span", {
		style: badgeStyle,
		title: wt("linksFormHint")
	}, wt(activation.source === "split" ? "linksFormSplit" : "linksFormLegacy"))), links.length === 0 ? h("div", { style: {
		fontSize: "12px",
		color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))",
		padding: "2px 0"
	} }, wt("linksEmpty")) : links.map(function(row, idx) {
		const isCli = row.kind === "ego-cli";
		const isLp = row.kind === "lightpanda";
		const isTabbit = row.kind === "tabbit-cli";
		const isObscura = row.kind === "obscura";
		const isMoli = row.kind === "moli";
		const isActive = row.id !== void 0 && (row.id === activation.headed || row.id === activation.headless);
		let probeBadge = null;
		if (row.probeStatus === "ok" || row.probeStatus === "error") probeBadge = h("span", {
			title: row.probeError || row.probeCode || "",
			style: {
				fontSize: "11px",
				flex: "0 0 auto",
				color: row.probeStatus === "ok" ? "#30d158" : "#ff453a"
			}
		}, wt(row.probeStatus === "ok" ? "linksProbeOk" : "linksProbeFail") + (row.probeStatus === "ok" && row.probeLatencyMs ? " · " + row.probeLatencyMs + "ms" : ""));
		return h("div", {
			key: row.id || idx,
			style: {
				borderTop: "1px dashed var(--dsw-alias-border-l2, rgba(127,127,127,.18))",
				padding: "6px 0",
				display: "grid",
				gap: "4px"
			}
		}, h("div", { style: {
			display: "flex",
			alignItems: "center",
			gap: "8px",
			flexWrap: "wrap"
		} }, h(FamSwitch, {
			checked: row.enabled === true,
			writable,
			title: wt("linksEnabled"),
			onToggle: function(next) {
				writeLinks(updateRow(links, row.id, { enabled: next }));
			}
		}), h("span", { style: badgeStyle }, isCli ? "CLI" : isLp ? wt("badgeLpHeadless") : isTabbit ? "TABBIT" : isMoli ? wt("badgeMoli") : isObscura ? wt("badgeObscuraHeadless") : "CDP"), formsOfRow(row).map(function(form) {
			return h("span", {
				key: form,
				style: formBadgeStyle(form),
				title: wt("linksFormHint")
			}, wt(FORM_BADGE_KEY[form]));
		}), h(FamRowInput, {
			v: row.label || "",
			writable,
			placeholder: wt("linksLabel"),
			onCommit: function(v) {
				writeLinks(updateRow(links, row.id, { label: v }));
			}
		}), probeBadge, isActive ? h("span", { style: {
			fontSize: "11px",
			color: "#30d158",
			flex: "0 0 auto"
		} }, wt("linksActive")) : h("button", {
			type: "button",
			disabled: !writable || row.enabled === false,
			title: row.enabled === false ? wt("linksDisabledHint") : void 0,
			style: btnStyle,
			onClick: function() {
				commitActivation(withRow(activation, row));
				if (cdpMode === "local") commitField(scope, "cdpMode", "auto");
			}
		}, wt("linksActivate"))), h("div", { style: {
			display: "flex",
			alignItems: "center",
			gap: "8px",
			flexWrap: "wrap"
		} }, h(FamRowInput, {
			v: (isCli || isTabbit ? row.cliPath : isLp || isObscura || isMoli ? row.servePath : row.endpoint) || "",
			writable,
			placeholder: isCli ? wt("linksCliPathHint") : isTabbit ? wt("linksTabbitPathHint") : isObscura ? wt("linksObscuraPathHint") : isMoli ? wt("linksMoliPathHint") : isLp ? wt("linksLpPathHint") : wt("linksEndpointHint"),
			onCommit: function(v) {
				if (isCli || isTabbit) {
					writeLinks(updateRow(links, row.id, { cliPath: v }));
					return;
				}
				if (isLp || isObscura || isMoli) {
					writeLinks(updateRow(links, row.id, { servePath: v }));
					return;
				}
				if (!isValidEndpoint(v)) {
					setErrText(wt("linksEndpointInvalid"));
					return;
				}
				writeLinks(updateRow(links, row.id, { endpoint: v }));
			}
		}), !isCli && !isLp && !isTabbit && !isObscura && !isMoli ? h("button", {
			type: "button",
			disabled: !writable || probingId === row.id,
			style: btnStyle,
			onClick: function() {
				probeOne(row);
			}
		}, probingId === row.id ? wt("linksProbing") : wt("linksProbe")) : null, h("button", {
			type: "button",
			disabled: !writable || idx === 0,
			title: wt("linksMoveUp"),
			style: btnStyle,
			onClick: function() {
				writeLinks(moveRow(links, row.id, -1));
			}
		}, "↑"), h("button", {
			type: "button",
			disabled: !writable || idx === links.length - 1,
			title: wt("linksMoveDown"),
			style: btnStyle,
			onClick: function() {
				writeLinks(moveRow(links, row.id, 1));
			}
		}, "↓"), h("button", {
			type: "button",
			disabled: !writable,
			title: wt("linksRemove"),
			style: btnStyle,
			onClick: function() {
				removeOne(row);
			}
		}, "✕"), (isCli || isLp || isTabbit || isObscura || isMoli) && cdpMode === "remote" ? h("span", { style: {
			fontSize: "11px",
			color: "#ff9f0a",
			flex: "1 1 100%"
		} }, wt(isCli || isTabbit ? "linksCliRemoteWarn" : "linksLpRemoteWarn")) : null, isLp ? h("span", { style: {
			fontSize: "11px",
			color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))",
			flex: "1 1 100%"
		} }, wt("linksLpHeadlessHint")) : null, isMoli ? h("div", { style: {
			display: "flex",
			alignItems: "center",
			gap: "8px",
			flexWrap: "wrap",
			flex: "1 1 100%"
		} }, h(FamRowInput, {
			v: row.storageDir || "",
			writable,
			placeholder: wt("linksMoliStorageHint"),
			onCommit: function(v) {
				writeLinks(updateRow(links, row.id, { storageDir: v }));
			}
		}), h("select", {
			value: row.layout || "mock",
			disabled: !writable,
			title: wt("linksMoliLayout"),
			style: inputStyle,
			onChange: function(e) {
				writeLinks(updateRow(links, row.id, { layout: e.target.value }));
			}
		}, h("option", { value: "mock" }, wt("linksMoliLayoutMock")), h("option", { value: "lazy" }, wt("linksMoliLayoutLazy")), h("option", { value: "realtime" }, wt("linksMoliLayoutRealtime"))), h("span", {
			style: {
				fontSize: "11px",
				color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))",
				flex: "1 1 100%"
			},
			title: wt("linksMoliLayoutHint")
		}, (row.layout || "mock") === "mock" ? wt("linksMoliLayoutHint") : wt("linksMoliNoDownload"))) : null, isObscura ? h("div", { style: {
			display: "flex",
			alignItems: "center",
			gap: "8px",
			flexWrap: "wrap",
			flex: "1 1 100%"
		} }, h(FamRowInput, {
			v: row.storageDir || "",
			writable,
			placeholder: wt("linksObscuraStorageHint"),
			onCommit: function(v) {
				writeLinks(updateRow(links, row.id, { storageDir: v }));
			}
		}), h(FamSwitch, {
			checked: row.stealth !== false,
			writable,
			title: wt("linksObscuraStealth"),
			onToggle: function(next) {
				writeLinks(updateRow(links, row.id, { stealth: next }));
			}
		}), h("span", { style: {
			fontSize: "11px",
			color: "var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))"
		} }, wt("linksObscuraStealth"))) : null));
	}), localRow, h("div", { style: {
		display: "grid",
		gap: "6px",
		paddingTop: "4px"
	} }, h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addLabel,
		disabled: !writable || isFull(links),
		placeholder: wt("linksLabel"),
		style: Object.assign({ width: "96px" }, inputStyle),
		onChange: function(e) {
			setAddLabel(e.target.value);
		}
	}), h("input", {
		type: "text",
		value: addEndpoint,
		disabled: !writable || isFull(links),
		placeholder: wt("linksEndpointHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddEndpoint(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addCdp();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links),
		title: isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addCdp
	}, wt("linksAddCdp"))), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addCliPath,
		disabled: !writable || isFull(links) || hasCliLink(links),
		placeholder: wt("linksCliPathHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddCliPath(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addCli();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links) || hasCliLink(links),
		title: hasCliLink(links) ? wt("linksAddCliExists") : isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addCli
	}, wt("linksAddCli"))), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addLpPath,
		disabled: !writable || isFull(links) || hasLpLink(links),
		placeholder: wt("linksLpPathHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddLpPath(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addLp();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links) || hasLpLink(links),
		title: hasLpLink(links) ? wt("linksAddLpExists") : isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addLp
	}, wt("linksAddLp"))), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addTabbitPath,
		disabled: !writable || isFull(links) || hasTabbitLink(links),
		placeholder: wt("linksTabbitPathHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddTabbitPath(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addTabbit();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links) || hasTabbitLink(links),
		title: hasTabbitLink(links) ? wt("linksAddTabbitExists") : isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addTabbit
	}, wt("linksAddTabbit"))), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addObscuraPath,
		disabled: !writable || isFull(links) || hasObscuraLink(links),
		placeholder: wt("linksObscuraPathHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddObscuraPath(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addObscura();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links) || hasObscuraLink(links),
		title: hasObscuraLink(links) ? wt("linksAddObscuraExists") : isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addObscura
	}, wt("linksAddObscura"))), h("div", { style: {
		display: "flex",
		gap: "8px",
		alignItems: "center",
		flexWrap: "wrap"
	} }, h("input", {
		type: "text",
		value: addMoliPath,
		disabled: !writable || isFull(links) || hasMoliLink(links),
		placeholder: wt("linksMoliPathHint"),
		style: Object.assign({
			flex: "1 1 160px",
			minWidth: 0
		}, inputStyle),
		onChange: function(e) {
			setAddMoliPath(e.target.value);
		},
		onKeyDown: function(e) {
			if (e.key === "Enter") addMoli();
		}
	}), h("button", {
		type: "button",
		disabled: !writable || isFull(links) || hasMoliLink(links),
		title: hasMoliLink(links) ? wt("linksAddMoliExists") : isFull(links) ? limitText() : void 0,
		style: btnStyle,
		onClick: addMoli
	}, wt("linksAddMoli"))), errText ? h("div", { style: {
		fontSize: "11px",
		color: "#ff453a"
	} }, errText) : null));
}
function apply(ctx) {
	const mounts = [
		["own settings section", mountOwnSettingsSection],
		["settings section icon", mountSettingsSectionIcon],
		["gen-1 settings gear", mountGen1SettingsGear],
		["picks dock", mountPicksDockCard],
		["picks badge", mountPicksBadge]
	];
	for (let mi = 0; mi < mounts.length; mi++) try {
		mounts[mi][1](ctx);
	} catch (e) {
		console.warn("[dsh-browser-cdp] mount failed:", mounts[mi][0], e && e.message ? e.message : String(e));
	}
	let disposeFloating = null;
	let boundSidebar = null;
	let boundTabDispose = null;
	let watchDisposed = false;
	const mountFloatingIfNeeded = () => {
		if (watchDisposed || boundSidebar !== null || disposeFloating !== null) return;
		try {
			disposeFloating = mountFloatingWatch(ctx);
		} catch (e) {
			disposeFloating = null;
			console.warn("[dsh-browser-cdp] floating watch mount failed:", e && e.message ? e.message : String(e));
		}
	};
	const teardownFloating = () => {
		const dispose = disposeFloating;
		disposeFloating = null;
		if (typeof dispose === "function") try {
			dispose();
		} catch (e) {
			console.warn("[dsh-browser-cdp] floating watch dispose failed:", e && e.message ? e.message : String(e));
		}
	};
	/** Identity-guarded release of the currently bound sidebar tab. */
	const releaseSidebarBinding = (service) => {
		if (service !== void 0 && boundSidebar !== service) return;
		const dispose = boundTabDispose;
		boundTabDispose = null;
		boundSidebar = null;
		if (typeof dispose === "function") try {
			dispose();
		} catch (e) {
			console.warn("[dsh-browser-cdp] sidebar tab dispose failed:", e && e.message ? e.message : String(e));
		}
	};
	const bindSidebar = (sidebarCtx, svc) => {
		if (!svc || typeof svc.registerTab !== "function") return false;
		if (boundSidebar === svc) {
			teardownFloating();
			return true;
		}
		if (boundSidebar !== null) releaseSidebarBinding();
		teardownFloating();
		let disposeTab;
		try {
			disposeTab = mountSidebarTab(sidebarCtx || ctx, svc);
		} catch (e) {
			disposeTab = null;
			console.warn("[dsh-browser-cdp] sidebar tab mount failed:", e && e.message ? e.message : String(e));
			mountFloatingIfNeeded();
			return false;
		}
		boundSidebar = svc;
		boundTabDispose = disposeTab;
		return true;
	};
	const releaseBarScope = (svc) => {
		if (boundSidebar !== svc) return;
		releaseSidebarBinding(svc);
		mountFloatingIfNeeded();
	};
	ctx.effect(() => () => {
		watchDisposed = true;
		releaseSidebarBinding();
		teardownFloating();
	}, "dsh-browser-cdp watch panel");
	let serviceAtApply;
	try {
		serviceAtApply = typeof ctx.get === "function" ? ctx.get("betterSidebar") : void 0;
	} catch (e) {
		serviceAtApply = void 0;
	}
	if (!serviceAtApply || typeof serviceAtApply.registerTab !== "function") mountFloatingIfNeeded();
	if (typeof ctx.inject === "function") ctx.inject(["betterSidebar"], function(sidebarCtx) {
		let svc;
		try {
			svc = typeof sidebarCtx.get === "function" ? sidebarCtx.get("betterSidebar") : sidebarCtx.betterSidebar;
		} catch (e) {
			svc = void 0;
		}
		if (!svc) try {
			svc = sidebarCtx && sidebarCtx.betterSidebar;
		} catch (e) {
			svc = void 0;
		}
		if (!svc || typeof svc.registerTab !== "function") return;
		if (!bindSidebar(sidebarCtx, svc)) return;
		const cleanup = function() {
			releaseBarScope(svc);
		};
		if (sidebarCtx && typeof sidebarCtx.effect === "function") sidebarCtx.effect(function() {
			return cleanup;
		}, "dsh-browser-cdp sidebar tab");
		return cleanup;
	});
}
function mountFloatingWatch(ctx) {
	if (document.getElementById("dsh-ego-fab") !== null) return () => {};
	const style = document.createElement("style");
	style.textContent = PANEL_CSS;
	document.head.appendChild(style);
	const panel = document.createElement("div");
	panel.id = "dsh-ego-panel";
	panel.hidden = true;
	panel.innerHTML = `
					<div id="dsh-ego-head">
						<span class="dsh-ego-grip" title="${wt("dragHint")}">${ICON_GRIP}</span>
						<span id="dsh-ego-title">${ICON_GLOBE}<span id="dsh-ego-title-label" style="margin-left:6px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${wt("title")}</span><span id="dsh-ego-ver" style="margin-left:6px;font-size:10px;opacity:.5;flex-shrink:0;">v${CLIENT_BUILD}</span><span id="dsh-ego-action" hidden style="margin-left:8px;flex-shrink:0;display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:10.5px;background:rgba(77,107,254,.14);color:var(--dsw-alias-label-primary,#4d6bfe);border:1px solid rgba(77,107,254,.32);"></span></span>
						<button id="dsh-ego-refresh" class="dsh-ego-iconbtn" title="${wt("refresh")}">${ICON_REFRESH}</button>
						<button id="dsh-ego-historybtn" class="dsh-ego-iconbtn off" title="${wt("historyShow")}">${ICON_CLOCK}</button>
						<button id="dsh-ego-close" class="dsh-ego-iconbtn" title="${wt("settingsHide")}">${ICON_CLOSE}</button>
					</div>
					<div id="dsh-ego-tabs"></div>
					<div id="dsh-ego-login">
						<span class="dsh-ego-login-txt" id="dsh-ego-login-txt">${wt("loginTitle", { where: wt("whereGeneric") })}</span>
						<button id="dsh-ego-login-btn" class="dsh-ego-login-btn" type="button">${wt("loginBtn")}</button>
						<span class="dsh-ego-login-note" id="dsh-ego-login-note"></span>
						<button class="dsh-ego-dismiss" type="button" title="${wt("loginDismiss")}" data-dismiss="login">×</button>
					</div>
					<div id="dsh-ego-captcha">
						<span class="dsh-ego-captcha-txt"><b>${wt("captchaTitle")}</b> — <span id="dsh-ego-captcha-hint">${wt("captchaHint", { where: wt("whereGeneric") })}</span></span>
						<span class="dsh-ego-captcha-kind" id="dsh-ego-captcha-kind"></span>
						<button class="dsh-ego-dismiss" type="button" title="${wt("captchaDismiss")}" data-dismiss="captcha">×</button>
					</div>
					<div id="dsh-ego-handoff">
						<span class="dsh-ego-handoff-txt" id="dsh-ego-handoff-txt"></span>
						<button id="dsh-ego-handoff-btn" class="dsh-ego-handoff-btn" type="button"></button>
					</div>
					<div id="dsh-ego-support"><span class="dsh-ego-support-txt" id="dsh-ego-support-txt"></span></div>
					<div id="dsh-ego-cols">
						<div class="dsh-ego-maincol">
							<div id="dsh-ego-body"></div>
						</div>
						<aside id="dsh-ego-history">
							<div id="dsh-ego-historyhead">${ICON_CLOCK} ${wt("history")}</div>
							<div id="dsh-ego-historylist"></div>
						</aside>
					</div>
					<div class="dsh-ego-off">${wt("liveView")} · ${wt("realtime")} · ${ICON_CLOCK} ${wt("historyShow")}</div>
				`;
	const fab = document.createElement("button");
	fab.id = "dsh-ego-fab";
	fab.type = "button";
	fab.title = wt("fabTitle");
	fab.textContent = "";
	fab.innerHTML = `${ICON_GLOBE}<span class="dsh-ego-dot"></span>`;
	const body = panel.querySelector("#dsh-ego-body");
	const titleEl = panel.querySelector("#dsh-ego-title");
	const refreshBtn = panel.querySelector("#dsh-ego-refresh");
	if (refreshBtn !== null) refreshBtn.addEventListener("click", () => {
		(async () => {
			try {
				await fetch(SYNC_ROUTE, {
					method: "POST",
					cache: "no-store"
				});
			} catch {}
			refresh();
		})();
	});
	const closeBtn = panel.querySelector("#dsh-ego-close");
	const historyBtn = panel.querySelector("#dsh-ego-historybtn");
	const historyEl = panel.querySelector("#dsh-ego-history");
	const historyList = panel.querySelector("#dsh-ego-historylist");
	const tabsEl = panel.querySelector("#dsh-ego-tabs");
	const loginEl = panel.querySelector("#dsh-ego-login");
	const loginTxt = panel.querySelector("#dsh-ego-login-txt");
	const loginBtn = panel.querySelector("#dsh-ego-login-btn");
	const loginNote = panel.querySelector("#dsh-ego-login-note");
	const captchaEl = panel.querySelector("#dsh-ego-captcha");
	const handoffEl = panel.querySelector("#dsh-ego-handoff");
	const handoffTxtEl = panel.querySelector("#dsh-ego-handoff-txt");
	const handoffBtnEl = panel.querySelector("#dsh-ego-handoff-btn");
	const supportEl = panel.querySelector("#dsh-ego-support");
	const supportTxtEl = panel.querySelector("#dsh-ego-support-txt");
	const captchaKindEl = panel.querySelector("#dsh-ego-captcha-kind");
	const captchaHintEl = panel.querySelector("#dsh-ego-captcha-hint");
	const FLUSH_ROUTE$1 = bcdpRoute("/api/bcdp/flush");
	const SYNC_ROUTE = bcdpRoute("/api/bcdp/sync");
	const HANDOFF_PANEL_ROUTE = bcdpRoute("/api/bcdp/handoff");
	const CAPTURE_ROUTE = bcdpRoute("/api/bcdp/capture");
	const captureTab = (targetId) => fetch(CAPTURE_ROUTE, {
		method: "POST",
		headers: { "content-type": "application/json" },
		cache: "no-store",
		body: JSON.stringify({ targetId })
	}).catch(() => null);
	fetchBcdp("/api/bcdp/hello", {
		method: "POST",
		headers: { "content-type": "application/json" },
		cache: "no-store",
		body: JSON.stringify({ build: CLIENT_BUILD })
	}).then((res) => res.json()).then((data) => {
		const hostBuild = data && typeof data.hostBuild === "string" ? data.hostBuild : "";
		if (hostBuild === "" || hostBuild === CLIENT_BUILD) return;
		const key = "bcdp:reloaded-for";
		if (window.sessionStorage.getItem(key) === hostBuild) return;
		window.sessionStorage.setItem(key, hostBuild);
		window.location.reload();
	}).catch(() => {});
	const dismissedGuides = {
		login: false,
		captcha: false
	};
	const bindGuideDismiss = (which, el) => {
		const btn = el && el.querySelector("[data-dismiss=\"" + which + "\"]");
		if (!btn) return;
		btn.addEventListener("click", () => {
			dismissedGuides[which] = true;
			el.classList.remove("show");
		});
	};
	bindGuideDismiss("login", loginEl);
	bindGuideDismiss("captcha", captchaEl);
	const setTitle = (text$1) => {
		const label = titleEl.querySelector("#dsh-ego-title-label");
		if (label) label.textContent = text$1;
	};
	let disposed = false;
	let historyOpen = false;
	let lastList = [];
	let panelLink = null;
	let trackAll = false;
	const setHistory = (open) => {
		historyOpen = open;
		historyEl.classList.toggle("open", open);
		panel.classList.toggle("open-drawer", open);
		historyBtn.classList.toggle("off", !open);
		historyBtn.title = open ? wt("historyHide") : wt("historyShow");
		if (open) renderHistory(lastList);
	};
	const renderHistory = (spaces) => {
		historyList.innerHTML = "";
		const list = Array.isArray(spaces) ? [...spaces].sort((a, b) => (a.lastActive ?? 0) - (b.lastActive ?? 0)) : [];
		if (list.length === 0) {
			historyList.innerHTML = `<div class="dsh-ego-hnone">${wt("noHistory")}</div>`;
			return;
		}
		for (const s of list) {
			const item = document.createElement("div");
			item.className = "dsh-ego-hitem";
			const thumbSrc = frameCache.get(s.targetId);
			const thumb = thumbSrc ? `<img class="dsh-ego-hthumb" src="${thumbSrc}" alt="">` : `<div class="dsh-ego-hthumb"></div>`;
			const active = s.targetId === currentActiveId;
			item.innerHTML = `${thumb}
							<div class="dsh-ego-hinfo">
								<div class="dsh-ego-htitle">${escapeHtml(s.title || s.url || wt("newTab"))}</div>
								<div class="dsh-ego-hurl">${escapeHtml(s.url || "(about:blank)")}</div>
								${active ? "<div class=\"dsh-ego-hactive\">● " + wt("current") + "</div>" : ""}
							</div>
							<button class="dsh-ego-hat" type="button" title="${escapeHtml(wt("atQuote"))}">@</button>`;
			item.addEventListener("click", () => openPreview(s));
			const hatBtn = item.querySelector(".dsh-ego-hat");
			if (hatBtn) hatBtn.addEventListener("click", (ev) => {
				ev.stopPropagation();
				hatBtn.classList.add("busy");
				deliverTabReport(ctx, s).then((r) => {
					hatBtn.classList.remove("busy");
					if (r && r.ok) {
						hatBtn.classList.add("done");
						setTimeout(() => hatBtn.classList.remove("done"), 1200);
					} else {
						hatBtn.classList.add("err");
						setTimeout(() => hatBtn.classList.remove("err"), 1500);
						console.warn("dsh-browser-cdp: tab anchor report failed", r && r.code);
					}
				}).catch(() => {
					hatBtn.classList.remove("busy");
				});
			});
			historyList.appendChild(item);
		}
	};
	let pinned = null;
	let currentActiveId = null;
	let agentActiveId = null;
	let selectedTabId = null;
	let zoomState = {
		scale: 1,
		tx: 0,
		ty: 0
	};
	const frameCache = /* @__PURE__ */ new Map();
	let pickBtnEl = null;
	let pickUrlLine = null;
	let liveImg = null;
	let liveImgTargetId = null;
	let staleTicker = null;
	const pickCtl = createPickControl(function(pick, message) {
		if (pickUrlLine) pickUrlLine.textContent = message || "";
		if (pickBtnEl) {
			pickBtnEl.textContent = pick === "failed" ? wt("pickFailed") : pick === "on" ? wt("picking") : wt("pickMode");
			pickBtnEl.classList.toggle("dsh-ego-pick-on", pick === "on");
			pickBtnEl.title = pick === "failed" ? message || "" : "";
		}
	}, function(el, a) {
		return deliverPickToConversation(ctx, el, a);
	});
	let pendingLiveFrame = null;
	let liveFlushRaf = null;
	const pageMeta = /* @__PURE__ */ new Map();
	const owners = /* @__PURE__ */ new Map();
	let metaEl = null;
	let metaRow = null;
	const ownerOf = (targetId) => owners.get(targetId) || null;
	const metaLineOf = (row) => row ? joinMeta(formatSpaceMeta({
		row,
		owner: ownerOf(row.targetId)
	}, Date.now(), wt)) : "";
	const paintMeta = () => {
		if (!metaEl) return;
		metaEl.textContent = metaLineOf(metaRow);
		metaEl.hidden = metaEl.textContent === "";
	};
	const watchClientId = "floating-" + Math.random().toString(36).slice(2);
	let captureBackend = "cdp", streamGeneration = 0, streamState = "idle", streamMime = "video/mp4; codecs=\"avc1.42E01E\"", videoCleanup = null;
	let streamEngineUnsupported = false;
	const effectiveVisible = () => !panel.hidden;
	const stopVideo = () => {
		if (videoCleanup) try {
			videoCleanup();
		} catch {}
		videoCleanup = null;
	};
	const applyCaptureStatus = (status) => {
		if (!status || typeof status !== "object") return;
		if (Number.isFinite(status.generation) && status.generation < streamGeneration) return;
		if (status.generation === streamGeneration && streamState === "streaming" && status.state === "starting") return;
		const nextBackend = status.backend || captureBackend;
		const nextGeneration = status.generation ?? streamGeneration;
		const nextState = status.state || streamState;
		const nextMime = status.mime || streamMime;
		const nextUnsupported = status.engineUnsupported === true;
		const changed = captureBackend !== nextBackend || streamGeneration !== nextGeneration || streamState !== nextState || streamMime !== nextMime || streamEngineUnsupported !== nextUnsupported;
		captureBackend = nextBackend;
		streamGeneration = nextGeneration;
		streamState = nextState;
		status.message || status.code;
		streamMime = nextMime;
		streamEngineUnsupported = nextUnsupported;
		if (changed) {
			stopVideo();
			const current = lastList.find((s) => s.targetId === (selectedTabId || currentActiveId));
			if (current) renderLiveMain(current, selectedTabId !== null);
		}
	};
	const postWatch = async (kind, body$1, signal) => {
		const route = kind === "start" ? WATCH_START_ROUTE : WATCH_STOP_ROUTE;
		try {
			const res = await fetch(route, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body$1 || {}),
				signal
			});
			const json = await res.json().catch(() => ({}));
			return {
				...json,
				ok: res.ok && json.ok !== false,
				httpStatus: res.status,
				error: typeof json.error === "string" ? json.error : res.ok ? void 0 : `HTTP ${res.status}`
			};
		} catch (err) {
			return {
				ok: false,
				error: err instanceof Error ? err.message : String(err)
			};
		}
	};
	let liveReconnectPending = false;
	let liveWatchError = null;
	const watchLease = createWatchLease({
		clientId: watchClientId,
		transport: { post: postWatch },
		visible: effectiveVisible,
		supported: () => {
			const kind = panelLink && panelLink.kind ? String(panelLink.kind) : "";
			return !(kind === "tabbit-cli" || kind === "ego-cli" || kind === "lightpanda");
		},
		onStatus: (reply) => {
			applyCaptureStatus(reply);
		},
		onAcquired: (_reply, targetId) => {
			liveStaleLastTs = Date.now();
			if (liveStaleTargetId !== targetId) {
				liveStaleTargetId = targetId;
				if (targetId !== (selectedTabId || currentActiveId)) {
					selectedTabId = null;
					currentActiveId = targetId;
				}
			}
			liveReconnectPending = false;
			liveWatchError = null;
		},
		onError: (message) => {
			liveReconnectPending = false;
			liveWatchError = message;
		}
	});
	const INPUT_ROUTE$1 = bcdpRoute("/api/bcdp/input");
	let inputBusy = false;
	/**
	* Send a pointer/wheel intention to the agent browser. Coordinates
	* are already in browser CSS pixels; the worker turns them into CDP
	* Input.dispatchMouseEvent on the page the panel is showing.
	* `type`: mouseMoved | mousePressed | mouseReleased | mouseWheel.
	*/
	const sendInput = (targetId, type, params) => {
		if (!!!targetId || type !== "mouseReleased" && type !== "keyUp" && !effectiveVisible()) return;
		if (inputBusy && type === "mouseMoved") return;
		if (type === "mouseMoved") {
			inputBusy = true;
			window.setTimeout(() => {
				inputBusy = false;
			}, 24);
		}
		fetch(INPUT_ROUTE$1, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				targetId,
				type,
				...params
			})
		}).then((res) => {
			if (res.status === 409) {
				liveImgTargetId = null;
				refresh();
			}
		}).catch(() => {});
	};
	const keyboardProxy = createKeyboardProxy((targetId, type, params) => sendInput(targetId, type, params));
	/**
	* Map an event's client coords to the agent page's CSS pixels.
	*
	* The shown <img> is the screencast frame laid out with
	* object-fit:contain, so the page fills a centered letterboxed box
	* inside the element. We find that box from the image's natural
	* (frame) size vs its rendered box, then scale into the page's CSS
	* viewport (vw/vh), which the worker attaches to each frame.
	*/
	const browserXY = (e) => {
		if (liveImgTargetId == null) return null;
		const m = pageMeta.get(liveImgTargetId);
		const vw = m?.vw, vh = m?.vh;
		if (!Number.isFinite(vw) || !Number.isFinite(vh)) return null;
		const img = liveImg;
		if (!img) return null;
		const rect = img.getBoundingClientRect();
		const natW = img.naturalWidth || img.videoWidth || rect.width;
		const natH = img.naturalHeight || img.videoHeight || rect.height;
		if (!natW || !natH) return null;
		const scale = Math.min(rect.width / natW, rect.height / natH);
		const contentW = natW * scale;
		const contentH = natH * scale;
		const ox = (rect.width - contentW) / 2;
		const oy = (rect.height - contentH) / 2;
		const rx = e.clientX - rect.left - ox;
		const ry = e.clientY - rect.top - oy;
		return {
			x: rx / contentW * vw,
			y: ry / contentH * vh
		};
	};
	const makeZoomImage = (urlEl, tagName = "img") => {
		const img = document.createElement(tagName);
		img.className = "dsh-ego-liveimg";
		if (tagName === "img") img.draggable = false;
		else {
			img.muted = true;
			img.autoplay = true;
			img.playsInline = true;
		}
		img.title = wt("liveImgHint");
		const realText = urlEl ? urlEl.textContent : "";
		let hintTimer = null;
		const clearHint = () => {
			if (hintTimer) {
				window.clearTimeout(hintTimer);
				hintTimer = null;
			}
		};
		const showHint = (txt) => {
			if (!urlEl) return;
			urlEl.textContent = txt;
			urlEl.classList.add("dsh-ego-hint");
			clearHint();
			hintTimer = window.setTimeout(() => {
				urlEl.textContent = realText;
				urlEl.classList.remove("dsh-ego-hint");
				hintTimer = null;
			}, 2e3);
		};
		const apply$1 = () => {
			img.style.transformOrigin = "0 0";
			img.style.transform = `translate(${zoomState.tx}px, ${zoomState.ty}px) scale(${zoomState.scale})`;
		};
		let viewPanning = false;
		let browserDrag = false;
		let sx = 0, sy = 0, stx = 0, sty = 0;
		let lastDragPos = null;
		let dragTargetId = null;
		let downButtons = 0;
		const resetView = () => {
			zoomState = {
				scale: 1,
				tx: 0,
				ty: 0
			};
			apply$1();
			showHint(wt("hintReset"));
		};
		img.title = wt("hintReset");
		img.addEventListener("wheel", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (e.ctrlKey || e.metaKey) {
				const rect = img.getBoundingClientRect();
				const mx = e.clientX - rect.left, my = e.clientY - rect.top;
				const next = Math.min(8, Math.max(1, zoomState.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
				if (next <= 1) {
					resetView();
					return;
				}
				zoomState.tx = mx - (mx - zoomState.tx) * (next / zoomState.scale);
				zoomState.ty = my - (my - zoomState.ty) * (next / zoomState.scale);
				zoomState.scale = next;
				apply$1();
				showHint(wt("hintPan"));
				return;
			}
			const p = browserXY(e);
			if (p && liveImgTargetId) sendInput(liveImgTargetId, "mouseWheel", {
				x: p.x,
				y: p.y,
				deltaX: e.deltaX || 0,
				deltaY: e.deltaY || (e.deltaMode === 1 ? 40 : e.deltaY || 100)
			});
		}, { passive: false });
		img.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			if (pickCtl.isEnabled()) {
				const pp = browserXY(e);
				if (pp && liveImgTargetId) pickCtl.clickAt(pp.x, pp.y, liveImgTargetId);
				return;
			}
			img.setPointerCapture(e.pointerId);
			sx = e.clientX;
			sy = e.clientY;
			stx = zoomState.tx;
			sty = zoomState.ty;
			if (e.ctrlKey || e.metaKey) {
				viewPanning = true;
				img.style.cursor = "grabbing";
				showHint(wt("hintScroll"));
				return;
			}
			browserDrag = true;
			dragTargetId = liveImgTargetId;
			keyboardProxy.focusAt(e, dragTargetId);
			lastDragPos = null;
			downButtons = 1;
			const p = browserXY(e);
			if (p) {
				lastDragPos = p;
				sendInput(dragTargetId, "mousePressed", {
					x: p.x,
					y: p.y,
					button: "left",
					buttons: 1,
					clickCount: 1
				});
			}
		});
		img.addEventListener("pointermove", (e) => {
			if (viewPanning) {
				zoomState.tx = stx + (e.clientX - sx);
				zoomState.ty = sty + (e.clientY - sy);
				apply$1();
				return;
			}
			if (!browserDrag) {
				const p$1 = browserXY(e);
				if (p$1) sendInput(liveImgTargetId, "mouseMoved", {
					x: p$1.x,
					y: p$1.y,
					buttons: 0
				});
				return;
			}
			const p = browserXY(e);
			if (p) {
				sendInput(dragTargetId, "mouseMoved", {
					x: p.x,
					y: p.y,
					buttons: downButtons
				});
				lastDragPos = p;
			}
		});
		const stopDrag = (e) => {
			if (viewPanning) {
				viewPanning = false;
				img.style.cursor = e.ctrlKey ? "grab" : "grab";
			}
			if (browserDrag) {
				browserDrag = false;
				if (lastDragPos && dragTargetId) sendInput(dragTargetId, "mouseReleased", {
					x: lastDragPos.x,
					y: lastDragPos.y,
					button: "left",
					buttons: 0,
					clickCount: 1
				});
				dragTargetId = null;
			}
			img.style.cursor = "grab";
		};
		img.addEventListener("pointerup", stopDrag);
		img.addEventListener("pointercancel", stopDrag);
		img.addEventListener("pointerleave", (e) => {
			if (browserDrag || viewPanning) stopDrag(e);
		});
		img.addEventListener("dblclick", (e) => {
			e.preventDefault();
			resetView();
		});
		img.style.cursor = "grab";
		apply$1();
		return img;
	};
	const renderTabs = (spaces) => {
		tabsEl.innerHTML = "";
		const strip = tabsEl;
		strip.style.display = "flex";
		strip.style.flexWrap = "wrap";
		strip.style.alignContent = "flex-start";
		strip.style.overflowX = "hidden";
		strip.style.overflowY = "auto";
		strip.style.maxHeight = "92px";
		strip.style.width = "100%";
		strip.style.maxWidth = "100%";
		strip.style.minWidth = "0";
		strip.style.boxSizing = "border-box";
		const panelEl = strip.parentElement;
		if (panelEl) {
			panelEl.style.minWidth = "0";
			panelEl.style.maxWidth = "100%";
			panelEl.style.boxSizing = "border-box";
		}
		const list = Array.isArray(spaces) ? spaces : [];
		if (list.length === 0) {
			if (selectedTabId) selectedTabId = null;
			return;
		}
		const winIds = [];
		for (const s of list) {
			const id = Number(s && s.windowId) || 0;
			if (!winIds.includes(id)) winIds.push(id);
		}
		const winLabel = (raw) => {
			if (winIds.length < 2) return "";
			const idx = winIds.indexOf(Number(raw) || 0);
			return idx >= 0 ? `W${idx + 1}` : "";
		};
		for (const s of list) {
			const tab = document.createElement("div");
			tab.className = "dsh-ego-tab";
			tab.title = s.url || "";
			tab.__tid = s.targetId;
			const badge = winLabel(s.windowId);
			if (badge !== "") {
				const win = document.createElement("span");
				win.className = "dsh-ego-tabwin";
				win.textContent = badge;
				tab.appendChild(win);
			}
			const dot = document.createElement("span");
			dot.className = "dsh-ego-tabdot";
			const txt = document.createElement("span");
			txt.className = "dsh-ego-tabtxt";
			txt.textContent = s.title || s.url || wt("newTab");
			tab.style.flex = "0 1 auto";
			tab.style.minWidth = "0";
			tab.style.maxWidth = "100%";
			txt.style.maxWidth = "150px";
			txt.style.overflow = "hidden";
			txt.style.textOverflow = "ellipsis";
			tab.appendChild(dot);
			if (s.humanCheck && s.humanCheck.detected) {
				const warn = document.createElement("span");
				warn.className = "dsh-ego-tabwarn";
				warn.textContent = wt("captchaTabBadge");
				warn.title = wt("captchaTitle");
				tab.appendChild(warn);
			}
			tab.appendChild(txt);
			const closeBtn$1 = document.createElement("span");
			closeBtn$1.className = "dsh-ego-tabclose";
			closeBtn$1.title = wt("closeTab");
			closeBtn$1.textContent = "×";
			closeBtn$1.addEventListener("click", (e) => {
				e.stopPropagation();
				tab.remove();
				if (selectedTabId === s.targetId) {
					selectedTabId = null;
					pinned = null;
				}
				(async () => {
					try {
						const res = await fetch(EGO_CLOSE_ROUTE, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ targetId: s.targetId })
						});
						if (!res.ok) {
							const body$1 = await res.json().catch(() => null);
							const reason = body$1 && typeof body$1.reason === "string" ? body$1.reason : "http-" + res.status;
							const err = document.createElement("span");
							err.className = "dsh-ego-taberr";
							err.textContent = wt("closeFailed") + reason;
							tabsEl.appendChild(err);
							window.setTimeout(() => {
								err.remove();
							}, 5e3);
						}
					} catch {}
					window.setTimeout(() => {
						refresh();
					}, 700);
				})();
			});
			tab.appendChild(closeBtn$1);
			if (s.targetId === selectedTabId || selectedTabId === null && s.targetId === currentActiveId) tab.classList.add("active");
			if (s.active === true) tab.classList.add("is-live");
			tab.addEventListener("click", () => {
				if (selectedTabId === s.targetId) {
					selectedTabId = null;
					pinned = null;
					renderSpaces(lastList);
					return;
				}
				if (s.targetId !== currentActiveId) switchTabRemote(s.targetId).then(() => refresh());
				selectedTabId = s.targetId;
				pinned = null;
				renderLiveMain(s, true);
				watchLease.sync(s.targetId);
				if (!frameCache.has(s.targetId)) captureTab(String(s.targetId)).then(() => window.setTimeout(() => {
					refresh();
				}, 600));
				[...tabsEl.querySelectorAll(".dsh-ego-tab")].forEach((t) => t.classList.toggle("active", t.__tid === s.targetId));
			});
			tabsEl.appendChild(tab);
		}
		const pageCount = formatPageCount(list.length, wt);
		if (pageCount !== null) {
			const tail = document.createElement("span");
			tail.className = "dsh-ego-tabcount";
			tail.textContent = pageCount;
			strip.appendChild(tail);
		}
	};
	const renderSingleView = (s) => {
		body.innerHTML = "";
		const view = document.createElement("div");
		view.className = "dsh-ego-liveview";
		const badge = document.createElement("div");
		badge.className = "dsh-ego-livebadge";
		badge.innerHTML = pinned ? `<span class="dsh-ego-state-dot pin"></span> ${wt("pinned")}` : `<span class="dsh-ego-state-dot${fab.classList.contains("dsh-ego-busy") ? " busy" : ""}"></span> ${wt("realtime")}`;
		view.appendChild(badge);
		if (pinned) {
			const back = document.createElement("button");
			back.className = "dsh-ego-back";
			back.type = "button";
			back.textContent = wt("backToLive");
			back.addEventListener("click", () => {
				pinned = null;
				renderSpaces(lastList);
			});
			badge.appendChild(back);
		}
		const t = document.createElement("div");
		t.className = "dsh-ego-livetitle";
		t.textContent = s.title || s.url || wt("newTab");
		const u = document.createElement("div");
		u.className = "dsh-ego-liveurl";
		u.textContent = s.url || "";
		const cached = frameCache.get(s.targetId);
		if (captureBackend === "ffmpeg" || cached) {
			const img = makeZoomImage(u, captureBackend === "ffmpeg" ? "video" : "img");
			if (captureBackend === "ffmpeg" && streamState === "streaming") {
				stopVideo();
				videoCleanup = createMsePlayer(img, streamGeneration, streamMime, (message) => {});
			} else img.src = cached;
			img.alt = "live";
			attachLiveImg(s.targetId, img);
			view.appendChild(img);
		} else {
			liveImg = null;
			liveImgTargetId = null;
			const n = document.createElement("div");
			n.className = "dsh-ego-liveurl";
			n.textContent = streamEngineUnsupported ? wt("engineUnsupportedBanner") : wt("noScreenshot");
			view.appendChild(n);
		}
		view.appendChild(t);
		view.appendChild(u);
		body.appendChild(view);
	};
	const openPreview = (s) => {
		if (disposed) return;
		pinned = s;
		renderSingleView(s);
	};
	const renderSpaces = (spaces) => {
		if (disposed) return;
		const incoming = truncateLastActive(Array.isArray(spaces) ? spaces : []);
		const liveAll = new Set(incoming.map((s) => s && s.targetId));
		for (const id of [...owners.keys()]) if (!liveAll.has(id)) owners.delete(id);
		lastList = trackAll ? incoming : incoming.filter((s) => s && s.active === true).slice(0, 1);
		if (lastList.length === 0 && incoming.length > 0) lastList = incoming.slice(0, 1);
		for (const s of lastList) {
			const prev = pageMeta.get(s.targetId) || { targetId: s.targetId };
			pageMeta.set(s.targetId, {
				url: s.url,
				title: s.title,
				targetId: s.targetId,
				...Number.isFinite(s.viewportW) ? { vw: s.viewportW } : prev.vw !== void 0 ? { vw: prev.vw } : {},
				...Number.isFinite(s.viewportH) ? { vh: s.viewportH } : prev.vh !== void 0 ? { vh: prev.vh } : {}
			});
		}
		const liveIds = new Set(lastList.map((s) => s.targetId));
		for (const id of [...pageMeta.keys()]) if (!liveIds.has(id)) pageMeta.delete(id);
		for (const id of [...frameCache.keys()]) if (!liveIds.has(id)) frameCache.delete(id);
		const sorted = [...lastList].sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0));
		const activeMarked = lastList.find((s) => s.active === true) || sorted[0] || null;
		if (activeMarked) {
			agentActiveId = activeMarked.targetId;
			currentActiveId = activeMarked.targetId;
		}
		maybeShowLoginGuide();
		maybeShowCaptchaGuide();
		refreshHandoff();
		renderTabs(lastList);
		if (historyOpen) renderHistory(lastList);
		if (pinned) return;
		if (lastList.length === 0) {
			setTitle(wt("title"));
			body.innerHTML = `<div class="dsh-ego-empty">${wt("noActivePages")}<br><span style="font-size:11px;">${wt("noActiveHint")}</span></div>`;
			fab.classList.remove("dsh-ego-live", "dsh-ego-busy");
			return;
		}
		lastList.length;
		fab.classList.add("dsh-ego-live");
		const sel = selectedTabId !== null ? lastList.find((x) => x.targetId === selectedTabId) : null;
		const current = sel || activeMarked;
		currentActiveId = current.targetId;
		paintStatusPhase(fab, {
			sessionId: ownerOf(current.targetId)?.source ? ownerOf(current.targetId)?.sessionId ?? null : null,
			focusSessionId: ownerOf(current.targetId)?.sessionId ?? null,
			handoffOwner: lastLeaseOwner
		});
		watchLease.sync(current.targetId);
		setTitle(sel ? wt("title") : wt("titleLive"));
		renderLiveMain(current, sel);
	};
	const attachLiveImg = (targetId, img) => {
		liveImg = img;
		liveImgTargetId = targetId;
		const cached = frameCache.get(targetId);
		if (cached) img.src = cached;
	};
	let liveStalePill = null;
	let liveStaleLastTs = 0;
	let liveStaleTargetId = null;
	let liveStaleAfterMs = 0;
	const staleBudget = () => liveStaleAfterMs > 0 ? liveStaleAfterMs : 6e3;
	const stalePillCopy = () => ({
		staleTitle: wt("staleTitle"),
		staleAgo: (mins) => wt("staleAgo", { n: mins }),
		reconnecting: wt("staleSent"),
		reconnect: wt("staleReconnect"),
		reconnectFailed: (reason) => wt("staleReconnectFailed", { reason })
	});
	const refreshStalePill = () => {
		if (!liveStalePill) return;
		liveStalePill.update(stalePillView({
			pending: liveReconnectPending,
			error: liveWatchError,
			lastTs: liveStaleLastTs,
			now: Date.now(),
			budget: staleBudget()
		}, stalePillCopy()));
	};
	if (staleTicker !== null) window.clearInterval(staleTicker);
	staleTicker = window.setInterval(refreshStalePill, 1e3);
	let liveViewEl = null;
	let renderedLiveKey = null;
	const renderLiveMain = (current, isPinned) => {
		const key = liveMainKey({
			current,
			isPinned: !!isPinned,
			trackAll,
			captureBackend,
			streamGeneration,
			streamState,
			streamMime,
			streamEngineUnsupported,
			hasFrame: captureBackend === "ffmpeg" || frameCache.has(current.targetId)
		});
		if (liveViewEl && renderedLiveKey === key && liveViewEl.parentNode === body) {
			metaRow = current;
			paintMeta();
			return;
		}
		body.innerHTML = "";
		const view = document.createElement("div");
		view.className = "dsh-ego-liveview" + (isPinned ? "" : " is-live");
		const badge = document.createElement("div");
		badge.className = "dsh-ego-livebadge";
		badge.innerHTML = isPinned ? `<span class="dsh-ego-state-dot pin"></span> ${wt("pinned")}` : `<span class="dsh-ego-state-dot${fab.classList.contains("dsh-ego-busy") ? " busy" : ""}"></span> ${wt("realtime")}`;
		view.appendChild(badge);
		if (!liveStalePill) {
			liveStalePill = createStalePill(document, stalePillCopy(), () => {
				liveReconnectPending = true;
				liveWatchError = null;
				refreshStalePill();
				try {
					openStream();
				} catch {}
				watchLease.reconnect(selectedTabId || currentActiveId);
			});
			liveStalePill.root.className = "dsh-ego-stalepill";
			liveStalePill.label.className = "dsh-ego-stalelabel";
			liveStalePill.button.type = "button";
			liveStalePill.button.className = "dsh-ego-back";
		}
		view.appendChild(liveStalePill.root);
		const t = document.createElement("div");
		t.className = "dsh-ego-livetitle";
		t.textContent = current.title || current.url || wt("newTab");
		const u = document.createElement("div");
		u.className = "dsh-ego-liveurl";
		u.textContent = current.url || "";
		pickUrlLine = u;
		const pickBtn = document.createElement("button");
		pickBtn.type = "button";
		pickBtn.className = "dsh-ego-back";
		pickBtn.title = wt("pickModeHint");
		pickBtn.textContent = wt("pickMode");
		pickBtnEl = pickBtn;
		pickBtn.addEventListener("click", () => {
			pickCtl.toggle(current.targetId);
		});
		badge.appendChild(pickBtn);
		const openHere = document.createElement("button");
		openHere.type = "button";
		openHere.className = "dsh-ego-back";
		openHere.title = wt("openExternal");
		openHere.textContent = wt("openExternal");
		openHere.addEventListener("click", () => {
			const url = current.url;
			if (url && !url.startsWith("about:") && !url.startsWith("chrome://")) window.open(url, "_blank", "noopener");
			else openHere.textContent = wt("noUrl");
		});
		badge.appendChild(openHere);
		const raiseBtn = document.createElement("button");
		raiseBtn.type = "button";
		raiseBtn.className = "dsh-ego-back";
		raiseBtn.title = wt("raiseWindowHint");
		raiseBtn.textContent = wt("raiseWindow");
		raiseBtn.addEventListener("click", () => {
			fetchBcdp("/api/bcdp/raise", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: "{}"
			}).then((r) => r.json().catch(() => null)).catch(() => null);
		});
		badge.appendChild(raiseBtn);
		const liveNotice = (text$1) => {
			if (!text$1) return;
			u.textContent = String(text$1);
			u.classList.add("dsh-ego-hint");
		};
		const runPanelAction = (btn, promise, onOk) => {
			btn.disabled = true;
			promise.then((res) => {
				if (res && res.ok === true) {
					if (onOk) onOk(res);
				} else liveNotice(res && res.error || wt("actionFailed"));
			}).catch(() => {
				liveNotice(wt("actionFailed"));
			}).then(() => {
				btn.disabled = false;
			});
		};
		const pageRefreshBtn = document.createElement("button");
		pageRefreshBtn.type = "button";
		pageRefreshBtn.className = "dsh-ego-back";
		pageRefreshBtn.title = wt("pageRefreshHint");
		pageRefreshBtn.textContent = wt("pageRefresh");
		pageRefreshBtn.addEventListener("click", () => {
			runPanelAction(pageRefreshBtn, panelNavigate("", true), () => {
				if (current && current.targetId) captureTab(String(current.targetId)).then(() => window.setTimeout(() => {
					refresh();
				}, 600));
				else refresh();
			});
		});
		badge.appendChild(pageRefreshBtn);
		const openUrlBtn = document.createElement("button");
		openUrlBtn.type = "button";
		openUrlBtn.className = "dsh-ego-back";
		openUrlBtn.title = wt("openUrlHint");
		openUrlBtn.textContent = wt("openUrl");
		openUrlBtn.addEventListener("click", () => {
			const entered = window.prompt(wt("openUrlPrompt"), current.url || "https://");
			if (entered === null) return;
			const url = normalizeUrlInput(entered);
			if (url === "") return;
			runPanelAction(openUrlBtn, panelNavigate(url, false), () => refresh());
		});
		badge.appendChild(openUrlBtn);
		const maximizeBtn = document.createElement("button");
		maximizeBtn.type = "button";
		maximizeBtn.className = "dsh-ego-back";
		maximizeBtn.title = wt("maximizeHint");
		maximizeBtn.innerHTML = `${ICON_MAXIMIZE}<span style="margin-left:4px">${wt("maximizeWindow")}</span>`;
		maximizeBtn.addEventListener("click", () => {
			runPanelAction(maximizeBtn, panelWindowSize({ maximize: true }), () => refresh());
		});
		badge.appendChild(maximizeBtn);
		const ICON_FIT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M6.5 7.5L12 3l5.5 4.5"/><path d="M6.5 16.5L12 21l5.5-4.5"/></svg>`;
		const fitBtn = document.createElement("button");
		fitBtn.type = "button";
		fitBtn.id = "dsh-ego-fitbtn";
		fitBtn.className = "dsh-ego-back";
		fitBtn.title = wt("fitHint");
		fitBtn.innerHTML = `${ICON_FIT}<span style="margin-left:4px">${wt("fitLabel")}</span>`;
		let fitApplied = null;
		let fitPrev = null;
		const viewportDims = () => {
			const w = Number(current && current.vw);
			const h = Number(current && current.vh);
			return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? {
				width: Math.round(w),
				height: Math.round(h)
			} : null;
		};
		const viewportRatio = () => {
			const dims = viewportDims();
			if (dims) return dims.width / dims.height;
			const rect = view.getBoundingClientRect();
			return rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 0;
		};
		fitBtn.addEventListener("click", () => {
			const rect = view.getBoundingClientRect();
			const ratio$1 = viewportRatio();
			const verdict = fitClick({
				applied: fitApplied,
				panelW: rect.width,
				panelH: rect.height,
				ratio: ratio$1
			});
			if (verdict.action === "blocked") {
				liveNotice(wt("fitTooNarrow"));
				return;
			}
			if (verdict.action === "release") {
				const back = fitPrev;
				fitApplied = null;
				fitPrev = null;
				fitBtn.classList.remove("on");
				if (!back) {
					refresh();
					return;
				}
				runPanelAction(fitBtn, panelWindowSize({
					width: back.width,
					height: back.height
				}), () => refresh());
				return;
			}
			fitPrev = viewportDims();
			fitApplied = {
				panelW: rect.width,
				ratio: ratio$1
			};
			fitBtn.classList.add("on");
			runPanelAction(fitBtn, panelWindowSize({
				width: verdict.target.width,
				height: verdict.target.height
			}), () => refresh());
		});
		badge.appendChild(fitBtn);
		const shotBtn = document.createElement("button");
		shotBtn.type = "button";
		shotBtn.className = "dsh-ego-back";
		shotBtn.title = wt("screenshotHint");
		shotBtn.innerHTML = `${ICON_CAMERA}<span style="margin-left:4px">${wt("screenshot")}</span>`;
		shotBtn.addEventListener("click", () => {
			previewScreenshot(String(current.targetId || ""), current.title || current.url || wt("fsPreviewTitle"), () => {
				const c = frameCache.get(String(current.targetId || ""));
				return typeof c === "string" ? c : "";
			}, () => liveNotice(wt("screenshotFailed")));
		});
		badge.appendChild(shotBtn);
		const presetBtn = document.createElement("button");
		presetBtn.type = "button";
		presetBtn.className = "dsh-ego-back";
		presetBtn.title = wt("sizePresetsHint");
		presetBtn.innerHTML = `${ICON_ASPECT}<span style="margin-left:4px">${wt("sizePresets")}</span>`;
		const presetRow = document.createElement("div");
		presetRow.className = "dsh-ego-presets";
		presetRow.hidden = true;
		for (const preset of SIZE_PRESETS || []) {
			const item = document.createElement("button");
			item.type = "button";
			item.className = "dsh-ego-preset-item";
			item.textContent = preset.label;
			item.addEventListener("click", () => {
				presetRow.hidden = true;
				presetBtn.classList.remove("on");
				runPanelAction(presetBtn, panelWindowSize({ aspect: preset.ratio }), () => refresh());
			});
			presetRow.appendChild(item);
		}
		presetBtn.addEventListener("click", () => {
			presetRow.hidden = !presetRow.hidden;
			presetBtn.classList.toggle("on", !presetRow.hidden);
		});
		badge.appendChild(presetBtn);
		badge.appendChild(presetRow);
		const trackBtn = document.createElement("button");
		trackBtn.type = "button";
		trackBtn.className = "dsh-ego-back" + (trackAll ? " on" : "");
		trackBtn.title = trackAll ? wt("trackAllHintOn") : wt("trackAllHintOff");
		trackBtn.innerHTML = `${trackAll ? ICON_GRID : ICON_SQUARE}<span style="margin-left:4px">${trackAll ? wt("trackAllOn") : wt("trackAllOff")}</span>`;
		trackBtn.addEventListener("click", () => {
			trackAll = !trackAll;
			setTrackAllRemote(trackAll).then(() => refresh());
		});
		badge.appendChild(trackBtn);
		const cached = frameCache.get(current.targetId);
		if (captureBackend === "ffmpeg" || cached) {
			const img = makeZoomImage(u, captureBackend === "ffmpeg" ? "video" : "img");
			if (captureBackend === "ffmpeg" && streamState === "streaming") {
				stopVideo();
				videoCleanup = createMsePlayer(img, streamGeneration, streamMime, (message) => {});
			} else img.src = cached;
			img.alt = "live";
			attachLiveImg(current.targetId, img);
			view.appendChild(img);
		} else {
			liveImg = null;
			liveImgTargetId = null;
			const n = document.createElement("div");
			n.className = "dsh-ego-liveurl";
			n.textContent = streamEngineUnsupported ? wt("engineUnsupportedBanner") : wt("noScreenshot");
			view.appendChild(n);
		}
		view.appendChild(t);
		view.appendChild(u);
		metaEl = document.createElement("div");
		metaEl.className = "dsh-ego-liveurl";
		metaEl.style.fontSize = "10.5px";
		metaEl.style.opacity = ".7";
		metaRow = current;
		metaEl.textContent = metaLineOf(current);
		metaEl.hidden = metaEl.textContent === "";
		view.appendChild(metaEl);
		body.appendChild(view);
		liveViewEl = view;
		renderedLiveKey = key;
		refreshStalePill();
	};
	const refresh = () => {
		(async () => {
			try {
				const res = await fetch(SPACES_ROUTE, { cache: "no-store" });
				if (disposed || !res.ok) {
					renderEmpty();
					return;
				}
				const data = await res.json();
				if (!data || data.ok !== true) {
					renderEmpty();
					return;
				}
				if (data.link) panelLink = data.link;
				applyCaptureStatus(data.capture);
				if (data.cliFrameMode === true && Array.isArray(data.spaces)) {
					const cliActive = data.spaces.find((s) => s && (s.targetId === data.cliFrameTargetId || s.active === true)) || data.spaces[0];
					if (cliActive) frameCache.set(cliActive.targetId || CLI_FRAME_TARGET_ID, `${CLI_FRAME_ROUTE}?targetId=${encodeURIComponent(String(cliActive.targetId || ""))}&t=${cliActive.lastActive || Date.now()}`);
					renderSpaces(data.spaces);
					return;
				}
				renderSpaces(data.spaces);
			} catch {
				renderEmpty();
			}
		})();
	};
	const renderEmpty = () => {
		if (body.children.length === 0) renderSpaces([]);
	};
	let sse = null;
	let lastFrameAt = 0;
	const FRAME_FOLLOW_MIN_MS$1 = 350;
	let followTimer = null;
	const applyFrame = (targetId, dataUrl, vw, vh) => {
		if (disposed) return;
		frameCache.set(targetId, dataUrl);
		const MAX_CACHED_FRAMES = 12;
		if (frameCache.size > MAX_CACHED_FRAMES) for (const [id] of frameCache) {
			if (id === targetId || id === liveImgTargetId) continue;
			frameCache.delete(id);
			if (frameCache.size <= MAX_CACHED_FRAMES) break;
		}
		if (Number.isFinite(vw) && Number.isFinite(vh)) {
			const cur = pageMeta.get(targetId) || { targetId };
			pageMeta.set(targetId, {
				...cur,
				vw,
				vh
			});
		}
		if (liveImg && liveImgTargetId === targetId) {
			pendingLiveFrame = dataUrl;
			if (!liveFlushRaf && !disposed) liveFlushRaf = window.requestAnimationFrame(() => {
				liveFlushRaf = null;
				if (disposed || !liveImg || pendingLiveFrame == null) return;
				const frame = pendingLiveFrame;
				const apply$1 = () => {
					if (disposed || !liveImg) return;
					try {
						liveImg.src = frame;
					} catch {}
					if (pendingLiveFrame === frame) pendingLiveFrame = null;
				};
				const probe = new window.Image();
				probe.src = frame;
				if (typeof probe.decode === "function") probe.decode().then(apply$1, apply$1);
				else apply$1();
			});
			return;
		}
		if (!pinned && selectedTabId === null && (targetId === agentActiveId || liveImg === null)) {
			const now = Date.now();
			if (now - lastFrameAt >= FRAME_FOLLOW_MIN_MS$1) {
				lastFrameAt = now;
				if (followTimer) window.clearTimeout(followTimer);
				followTimer = window.setTimeout(() => {
					if (disposed || pinned || selectedTabId !== null) return;
					if (liveImg && liveImgTargetId === targetId) return;
					const meta = pageMeta.get(targetId);
					if (!meta) return;
					currentActiveId = targetId;
					renderLiveMain({
						...meta,
						targetId
					}, false);
				}, 0);
			}
		}
	};
	const spacesCoalescer = createSpacesCoalescer((list) => {
		renderSpaces(list);
	}, 300);
	let reconnectFallbackTimer = null;
	const openStream = () => {
		if (disposed) return;
		fetch(WATCH_STATUS_ROUTE, { cache: "no-store" }).then((res) => res.ok ? res.json() : null).then(applyCaptureStatus).catch(() => {});
		try {
			if (sse) sse.close();
		} catch {}
		doConnected = false;
		sse = new EventSource(bcdpRoute("/api/bcdp/stream"));
		sse.onopen = () => {
			doConnected = true;
		};
		sse.addEventListener("frame", (ev) => {
			try {
				const m = JSON.parse(ev.data);
				if (!m || !m.targetId || !m.data) return;
				if (Number.isFinite(m.vw) && Number.isFinite(m.vh)) {
					const cur = pageMeta.get(m.targetId) || { targetId: m.targetId };
					pageMeta.set(m.targetId, {
						...cur,
						vw: m.vw,
						vh: m.vh
					});
				}
				applyFrame(m.targetId, `data:image/${m.fmt === "png" ? "png" : "jpeg"};base64,${m.data}`, m.vw, m.vh);
				if (Number.isFinite(m.ts)) {
					if (liveStaleTargetId == null || m.targetId === liveStaleTargetId) {
						liveStaleLastTs = m.ts;
						if (Number.isFinite(m.staleAfterMs) && m.staleAfterMs > 0) liveStaleAfterMs = m.staleAfterMs;
					}
					refreshStalePill();
				}
			} catch {}
		});
		sse.addEventListener("spaces", (ev) => {
			if (disposed) return;
			try {
				const list = JSON.parse(ev.data);
				if (Array.isArray(list)) spacesCoalescer.push(list);
			} catch {}
		});
		sse.addEventListener("focus", (ev) => {
			if (disposed) return;
			try {
				const f = JSON.parse(ev.data);
				if (!f || typeof f.targetId !== "string") {
					owners.clear();
					paintMeta();
					return;
				}
				owners.set(f.targetId, {
					source: typeof f.source === "string" ? f.source : void 0,
					sessionId: typeof f.sessionId === "string" ? f.sessionId : void 0
				});
				paintMeta();
			} catch {}
		});
		sse.addEventListener("capture-status", (ev) => {
			try {
				applyCaptureStatus(JSON.parse(ev.data));
			} catch {}
		});
		let actionTimer = null;
		sse.addEventListener("tool-call", (ev) => {
			if (disposed) return;
			try {
				const m = JSON.parse(ev.data);
				const label = m && m.label;
				if (!label) return;
				const el = panel.querySelector("#dsh-ego-action");
				if (!el) return;
				const text$1 = pickActionLabel(label);
				if (text$1 === "") return;
				el.textContent = "DSH · " + text$1;
				el.title = "DSH · " + text$1;
				el.hidden = false;
				if (actionTimer) clearTimeout(actionTimer);
				actionTimer = setTimeout(() => {
					actionTimer = null;
					try {
						el.hidden = true;
					} catch {}
				}, 4e3);
			} catch {}
		});
		sse.onerror = () => {
			doConnected = false;
			if (reconnectFallbackTimer) return;
			reconnectFallbackTimer = window.setTimeout(() => {
				reconnectFallbackTimer = null;
				if (disposed) return;
				refresh();
			}, 1500);
		};
	};
	let doConnected = false;
	const DRAG_KEY = "dsh.ego.watch.pos";
	const DRAG_PANEL_KEY = "dsh.ego.watch.panelPos";
	const FAB_W = 48, FAB_H = 48;
	const PANEL_W = 408, PANEL_GAP = 8;
	const vpFab = () => ({
		vw: window.innerWidth,
		vh: window.innerHeight,
		w: FAB_W,
		h: FAB_H
	});
	const vpPanel = () => {
		const w = panel.offsetWidth || PANEL_W;
		const h = panel.offsetHeight || 520;
		return {
			vw: window.innerWidth,
			vh: window.innerHeight,
			w,
			h
		};
	};
	const loadRatio = (key, vp) => {
		try {
			return normalizeStored(JSON.parse(localStorage.getItem(key) || "null"), vp);
		} catch {
			return null;
		}
	};
	let ratio = loadRatio(DRAG_KEY, vpFab());
	let pos = ratio ? fromRatio(ratio, vpFab()) : {
		x: window.innerWidth - 18 - FAB_W,
		y: window.innerHeight - 104 - FAB_H
	};
	let panelRatio = loadRatio(DRAG_PANEL_KEY, vpPanel());
	let panelPos = panelRatio ? fromRatio(panelRatio, vpPanel()) : null;
	const clampFab = () => {
		const vw = window.innerWidth, vh = window.innerHeight;
		pos.x = Math.max(4, Math.min(vw - FAB_W - 4, pos.x));
		pos.y = Math.max(4, Math.min(vh - FAB_H - 4, pos.y));
	};
	/** Paint current pixel state: clamp, mirror into ratio, write style.
	*  Used by drags (which set pos directly) — never re-derives from ratio. */
	const paintFab = () => {
		clampFab();
		ratio = toRatio(pos, vpFab());
		fab.style.left = pos.x + "px";
		fab.style.top = pos.y + "px";
	};
	/** Full re-layout from the stored ratio (init + viewport resize): the ball
	*  keeps its corner at any window size, then clamps back on-screen. */
	const placeFab = () => {
		if (ratio) pos = fromRatio(ratio, vpFab());
		paintFab();
	};
	const placePanel = () => {
		panel.style.left = panelPos.x + "px";
		panel.style.top = panelPos.y + "px";
	};
	/** Position the panel against the ball: just above it (below when near
	*  the top edge), clamped inside the viewport. */
	const snapPanelToFab = () => {
		const vw = window.innerWidth, vh = window.innerHeight;
		const pw = panel.offsetWidth > 0 ? panel.offsetWidth : panel.classList.contains("open-drawer") ? 640 : PANEL_W;
		const ph = panel.offsetHeight > 0 ? panel.offsetHeight : Math.min(Math.round(vh * .7), 520);
		let px = pos.x + FAB_W - pw;
		let py = pos.y - ph - PANEL_GAP;
		if (py < 8) py = pos.y + FAB_H + PANEL_GAP;
		px = Math.max(8, Math.min(vw - pw - 8, px));
		py = Math.max(8, Math.min(vh - ph - 8, py));
		panelPos = {
			x: Math.round(px),
			y: Math.round(py)
		};
		placePanel();
	};
	placeFab();
	if (panelPos) placePanel();
	window.addEventListener("resize", () => {
		placeFab();
		clampPanelSize();
		if (!panel.hidden) snapPanelToFab();
	});
	let suppressFabClick = false;
	/**
	* Make `el` drag the FAB or the panel (`which` = 'fab' | 'panel').
	* Movement under ~5px is treated as a click, so the FAB still toggles.
	* Interactive children (buttons/icons) never start a drag.
	*/
	const makeDraggable = (el, which) => {
		const state = () => which === "fab" ? pos : panelPos;
		let sx = 0, sy = 0, bx = 0, by = 0, active = false, dragged = false;
		const down = (e) => {
			if (e.button !== 0) return;
			if (e.target && e.target.closest) {
				const hit = e.target.closest("button, a, input, [role=\"button\"]");
				if (hit && hit !== el) return;
			}
			active = true;
			dragged = false;
			sx = e.clientX;
			sy = e.clientY;
			const s = state();
			bx = s.x;
			by = s.y;
			try {
				el.setPointerCapture(e.pointerId);
			} catch {}
			el.classList.add("dsh-ego-dragging");
			e.preventDefault();
		};
		const move = (e) => {
			if (!active) return;
			const dx = e.clientX - sx, dy = e.clientY - sy;
			if (!dragged && Math.abs(dx) + Math.abs(dy) > 5) dragged = true;
			if (dragged) {
				const s = state();
				s.x = bx + dx;
				s.y = by + dy;
				if (which === "fab") paintFab();
				else placePanel();
			}
		};
		const up = (e) => {
			if (!active) return;
			active = false;
			el.classList.remove("dsh-ego-dragging");
			try {
				el.releasePointerCapture(e.pointerId);
			} catch {}
			if (dragged) {
				if (which === "fab") suppressFabClick = true;
				try {
					const r = toRatio(state(), which === "fab" ? vpFab() : vpPanel());
					if (which === "fab") ratio = r;
					else panelRatio = r;
					localStorage.setItem(which === "fab" ? DRAG_KEY : DRAG_PANEL_KEY, JSON.stringify(r));
				} catch {}
			}
		};
		el.addEventListener("pointerdown", down);
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
	};
	makeDraggable(fab, "fab");
	makeDraggable(panel.querySelector("#dsh-ego-head"), "panel");
	const PANEL_SIZE_KEY = "dsh.ego.watch.panelSize";
	const PANEL_MIN_W = 340, PANEL_MIN_H = 240;
	let panelW = PANEL_W;
	const clampPanelBox = (w, h) => ({
		w: Math.max(PANEL_MIN_W, Math.min(Math.max(PANEL_MIN_W, window.innerWidth - 16), w)),
		h: Math.max(PANEL_MIN_H, Math.min(Math.max(PANEL_MIN_H, window.innerHeight - 16), h))
	});
	const applyPanelSize = (w, h) => {
		const box = clampPanelBox(w, h != null ? h : panel.offsetHeight || PANEL_MIN_H);
		panelW = box.w;
		panel.style.width = box.w + "px";
		if (h != null) {
			panel.style.height = box.h + "px";
			panel.style.maxHeight = "none";
		}
	};
	const savePanelSize = () => {
		try {
			localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify({
				w: Math.round(panelW),
				h: Math.round(panel.offsetHeight)
			}));
		} catch {}
	};
	const clampPanelSize = () => {
		if (panel.hidden) return;
		applyPanelSize(panel.offsetWidth || panelW, panel.offsetHeight);
	};
	try {
		const savedSize = JSON.parse(localStorage.getItem(PANEL_SIZE_KEY) || "null");
		if (savedSize && Number.isFinite(savedSize.w)) applyPanelSize(savedSize.w, Number.isFinite(savedSize.h) ? savedSize.h : null);
	} catch {}
	const makePanelResizeHandle = (el, horizontal, vertical) => {
		let sx = 0, sy = 0, bw = 0, bh = 0, active = false;
		const down = (e) => {
			if (e.button !== 0) return;
			active = true;
			sx = e.clientX;
			sy = e.clientY;
			bw = panel.offsetWidth;
			bh = panel.offsetHeight;
			try {
				el.setPointerCapture(e.pointerId);
			} catch {}
			el.classList.add("dsh-ego-dragging");
			e.preventDefault();
			e.stopPropagation();
		};
		const move = (e) => {
			if (!active) return;
			applyPanelSize(horizontal ? bw + (e.clientX - sx) : bw, vertical ? bh + (e.clientY - sy) : bh);
		};
		const up = (e) => {
			if (!active) return;
			active = false;
			el.classList.remove("dsh-ego-dragging");
			try {
				el.releasePointerCapture(e.pointerId);
			} catch {}
			savePanelSize();
		};
		el.addEventListener("pointerdown", down);
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
	};
	const resizeRight = document.createElement("div");
	resizeRight.className = "dsh-ego-panel-resize dsh-ego-panel-resize-right";
	resizeRight.title = wt("panelResizeHint");
	const resizeBottom = document.createElement("div");
	resizeBottom.className = "dsh-ego-panel-resize dsh-ego-panel-resize-bottom";
	resizeBottom.title = wt("panelResizeHint");
	const resizeCorner = document.createElement("div");
	resizeCorner.className = "dsh-ego-panel-resize dsh-ego-panel-resize-corner";
	resizeCorner.title = wt("panelResizeHint");
	panel.appendChild(resizeCorner);
	panel.appendChild(resizeRight);
	panel.appendChild(resizeBottom);
	makePanelResizeHandle(resizeRight, true, false);
	makePanelResizeHandle(resizeBottom, false, true);
	makePanelResizeHandle(resizeCorner, true, true);
	const setOpen = (open) => {
		if (open) {
			panel.hidden = false;
			panel.classList.remove("dsh-ego-panel-hide");
			snapPanelToFab();
			panel.offsetHeight;
			panel.classList.add("dsh-ego-panel-open");
			fab.classList.add("on");
			fetch(TRACKING_ROUTE, { cache: "no-store" }).then((r) => r.json().catch(() => null)).then((data) => {
				if (data && typeof data.all === "boolean" && data.all !== trackAll) {
					trackAll = data.all;
					refresh();
				}
			}).catch(() => {});
			refresh();
			openStream();
			if (currentActiveId) watchLease.sync(selectedTabId || currentActiveId);
		} else {
			panel.classList.remove("dsh-ego-panel-open");
			clearTimeout(panel._dshHideT);
			panel._dshHideT = setTimeout(() => {
				panel.classList.add("dsh-ego-panel-hide");
				panel.hidden = true;
				fab.classList.remove("on");
			}, 280);
			try {
				if (sse) sse.close();
			} catch {}
			sse = null;
			watchLease.deactivate();
			stopVideo();
		}
		try {
			localStorage.setItem(OPEN_KEY, open ? "1" : "0");
		} catch {}
	};
	fab.addEventListener("click", () => {
		if (suppressFabClick) {
			suppressFabClick = false;
			return;
		}
		setOpen(panel.hidden);
	});
	closeBtn.addEventListener("click", () => setOpen(false));
	refreshBtn.addEventListener("click", () => {
		refreshBtn.classList.add("spinning");
		window.setTimeout(() => refreshBtn.classList.remove("spinning"), 800);
		refresh();
	});
	historyBtn.addEventListener("click", () => setHistory(!historyOpen));
	const maybeShowLoginGuide = () => {
		if (disposed || dismissedGuides.login) return;
		const show = lastList.some((s) => s.url && !s.url.startsWith("about:")) && !captchaEl.classList.contains("show");
		loginEl.classList.toggle("show", show);
		loginNote.textContent = "";
		if (loginTxt) loginTxt.textContent = linkLoginLine(panelLink);
		const canFlush = linkFlushable(panelLink);
		if (loginBtn instanceof HTMLElement) loginBtn.hidden = !canFlush;
		if (!canFlush) loginNote.textContent = wt("loginSelfPersist");
	};
	const maybeShowCaptchaGuide = () => {
		if (disposed || dismissedGuides.captcha) return;
		const hit = lastList.find((s) => s.humanCheck && s.humanCheck.detected);
		const show = !!hit;
		captchaEl.classList.toggle("show", show);
		if (show && captchaKindEl) captchaKindEl.textContent = hit.humanCheck.kind || "captcha";
		if (captchaHintEl) captchaHintEl.textContent = linkCaptchaLine(panelLink);
	};
	let lastHandoffAt = 0;
	const applyHandoff = (lease) => {
		lastLeaseOwner = String(lease && lease.owner || "none");
		if (disposed || !handoffEl) return;
		const bar = handoffBarModel(lease);
		handoffEl.classList.toggle("show", bar.show);
		handoffEl.classList.toggle("live", bar.active);
		if (!handoffTxtEl) return;
		handoffTxtEl.textContent = "";
		const b = document.createElement("b");
		b.textContent = wt(bar.titleKey);
		handoffTxtEl.appendChild(b);
		if (bar.detailKey) handoffTxtEl.appendChild(document.createTextNode(" — " + wt(bar.detailKey, bar.detailParams)));
		if (!handoffBtnEl) return;
		const btn = bar.buttons[0] || null;
		handoffBtnEl.hidden = !btn;
		if (!btn) return;
		handoffBtnEl.textContent = wt(btn.labelKey);
		handoffBtnEl.title = wt(handoffButtonHint(btn.op));
		handoffBtnEl.classList.toggle("primary", btn.kind === "primary");
		handoffBtnEl.onclick = () => {
			fetch(HANDOFF_PANEL_ROUTE, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ op: btn.op })
			}).then((r) => r.json()).then((j) => {
				if (j && j.lease) applyHandoff(j.lease);
				if (j) applySupport(j.support);
			}).catch(() => {});
		};
	};
	const applySupport = (support) => {
		if (disposed || !supportEl) return;
		const active = !!(support && support.active);
		supportEl.classList.toggle("show", active);
		supportEl.classList.toggle("refused", active && support.ok === false);
		if (!active || !supportTxtEl) return;
		supportTxtEl.textContent = wt(support.ok === false ? "supportRefused" : "supportOk", {
			tool: String(support.tool || "wpm"),
			caller: String(support.caller || "bcdp"),
			age: String(support.ageSec ?? 0),
			code: String(support.refusal || "")
		});
	};
	const refreshHandoff = () => {
		if (disposed) return;
		const now = Date.now();
		if (now - lastHandoffAt < 4e3) return;
		lastHandoffAt = now;
		fetch(HANDOFF_PANEL_ROUTE, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ op: "status" })
		}).then((r) => r.json()).then((j) => {
			if (j && j.lease) applyHandoff(j.lease);
			if (j) applySupport(j.support);
		}).catch(() => {});
	};
	loginBtn.addEventListener("click", () => {
		(async () => {
			loginBtn.classList.add("saving");
			loginBtn.textContent = wt("loginSaving");
			try {
				const j = await (await fetch(FLUSH_ROUTE$1, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				})).json();
				if (j && j.ok) loginNote.textContent = wt("loginSaved", { n: j.total ?? "" });
				else loginNote.textContent = j?.error ? wt("loginNotConnected") : wt("loginFailed");
			} catch {
				loginNote.textContent = wt("loginFailed");
			} finally {
				loginBtn.classList.remove("saving");
				loginBtn.textContent = wt("loginBtn");
			}
		})();
	});
	document.body.appendChild(fab);
	document.body.appendChild(panel);
	try {
		localStorage.removeItem(OPEN_KEY);
	} catch {}
	panel.hidden = true;
	fab.classList.remove("on");
	refresh();
	const onVisibility = () => {
		if (document.visibilityState !== "hidden" && !panel.hidden) {
			if (!sse) openStream();
			watchLease.sync(selectedTabId || currentActiveId);
		}
	};
	document.addEventListener("visibilitychange", onVisibility);
	return () => {
		disposed = true;
		spacesCoalescer.cancel();
		if (liveFlushRaf != null) try {
			window.cancelAnimationFrame(liveFlushRaf);
		} catch {}
		if (followTimer) window.clearTimeout(followTimer);
		if (reconnectFallbackTimer) window.clearTimeout(reconnectFallbackTimer);
		document.removeEventListener("visibilitychange", onVisibility);
		watchLease.dispose();
		stopVideo();
		keyboardProxy.dispose();
		try {
			pickCtl.disable();
		} catch {}
		try {
			if (sse) sse.close();
		} catch {}
		fab.remove();
		panel.remove();
		style.remove();
	};
}
const INPUT_ROUTE = bcdpRoute("/api/bcdp/input");
const FLUSH_ROUTE = bcdpRoute("/api/bcdp/flush");
const WINDOW_SIZE_ROUTE = bcdpRoute("/api/bcdp/window-size");
const PANEL_NAVIGATE_ROUTE = bcdpRoute("/api/bcdp/navigate");
const FRAME_FOLLOW_MIN_MS = 350;
const SIZE_SYNC_KEY = "dsh-browser-cdp:size-sync";
function sizeSyncStored() {
	try {
		return window.localStorage.getItem(SIZE_SYNC_KEY) === "1";
	} catch (e) {
		return false;
	}
}
function sizeSyncStore(enabled) {
	try {
		window.localStorage.setItem(SIZE_SYNC_KEY, enabled ? "1" : "0");
	} catch (e) {}
}
function createWindowSizeSync() {
	let enabled = false;
	let element = null;
	let observer = null;
	let timer = null;
	let inFlight = false;
	let baseWidth = 0;
	let pointerDown = false;
	let dragUntil = 0;
	let lastAt = 0;
	function onPointerDown() {
		pointerDown = true;
	}
	function onPointerUp() {
		if (!pointerDown) return;
		pointerDown = false;
		dragUntil = Date.now() + 350;
		if (enabled) schedule();
	}
	function stageWidth() {
		return Math.round(element && element.clientWidth || 0);
	}
	function schedule() {
		if (timer !== null) return;
		timer = setTimeout(send, 180);
	}
	function send() {
		timer = null;
		if (!enabled || !element) return;
		const w = stageWidth();
		if (w < 120) return;
		const now = Date.now();
		if (!pointerDown && now > dragUntil) {
			baseWidth = w;
			return;
		}
		const delta = w - baseWidth;
		if (Math.abs(delta) < 12) return;
		if (now - lastAt < 200) {
			schedule();
			return;
		}
		if (inFlight) {
			schedule();
			return;
		}
		inFlight = true;
		lastAt = now;
		const sentBase = w;
		postJson(WINDOW_SIZE_ROUTE, { delta }).then(function(parsed) {
			if (parsed && parsed.ok === true) baseWidth = sentBase;
		}).catch(function() {
			return null;
		}).then(function() {
			inFlight = false;
		});
	}
	function attach(el) {
		element = el || null;
		if (!enabled) return;
		if (observer !== null) {
			observer.disconnect();
			observer = null;
		}
		if (element && typeof ResizeObserver !== "undefined") try {
			observer = new ResizeObserver(function() {
				if (enabled) schedule();
			});
			observer.observe(element);
		} catch (e) {
			observer = null;
		}
		if (baseWidth === 0) baseWidth = stageWidth();
	}
	function setEnabled(next) {
		enabled = next === true;
		sizeSyncStore(enabled);
		if (!enabled) {
			if (timer !== null) {
				clearTimeout(timer);
				timer = null;
			}
			if (observer !== null) {
				observer.disconnect();
				observer = null;
			}
			document.removeEventListener("pointerdown", onPointerDown, true);
			document.removeEventListener("pointerup", onPointerUp, true);
			return;
		}
		baseWidth = stageWidth();
		lastAt = 0;
		document.addEventListener("pointerdown", onPointerDown, true);
		document.addEventListener("pointerup", onPointerUp, true);
		if (element) attach(element);
	}
	function dispose() {
		if (timer !== null) timer = null;
		if (observer !== null) {
			observer.disconnect();
			observer = null;
		}
		document.removeEventListener("pointerdown", onPointerDown, true);
		document.removeEventListener("pointerup", onPointerUp, true);
		element = null;
	}
	return {
		isEnabled: function() {
			return enabled;
		},
		setEnabled,
		attach,
		dispose
	};
}
const SIZE_PRESETS = [
	{
		label: "16:9",
		ratio: "16:9"
	},
	{
		label: "4:3",
		ratio: "4:3"
	},
	{
		label: "21:9",
		ratio: "21:9"
	},
	{
		label: "1:1",
		ratio: "1:1"
	},
	{
		label: "9:16",
		ratio: "9:16"
	}
];
/** Panel refresh / URL: ONE body shape for both host routes. */
function panelNavigate(url, reload) {
	return postJson(PANEL_NAVIGATE_ROUTE, reload ? { reload: true } : { url: String(url || "") });
}
/** Size sync / presets / maximize. */
function panelWindowSize(body) {
	return postJson(WINDOW_SIZE_ROUTE, body || {});
}
/** Normalize whatever the user typed into an absolute URL. */
function normalizeUrlInput(entered) {
	let url = String(entered || "").trim();
	if (url === "") return "";
	if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = "https://" + url;
	return url;
}
const TAB_CSS = `
.dsh-ego-side-root {
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  overflow: hidden; color: inherit; background: transparent;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
}
.dsh-ego-side-root * { box-sizing: border-box; }

.dsh-ego-side-head {
  display: flex; align-items: center; gap: 4px; padding: 8px 10px;
  border-bottom: 1px solid rgba(128,128,128,.18); flex-shrink: 0;
}
.dsh-ego-side-title {
  flex: 1; font-size: 12.5px; font-weight: 600; letter-spacing: .2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  display: flex; align-items: center; gap: 5px; opacity: .85;
}
.dsh-ego-side-title svg { width: 14px; height: 14px; flex-shrink: 0; }
.dsh-ego-side-iconbtn {
  background: transparent; border: none; cursor: pointer;
  width: 26px; height: 26px; border-radius: 7px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  color: inherit; opacity: .6;
  transition: background .15s ease, opacity .15s ease;
}
.dsh-ego-side-iconbtn:hover { background: rgba(128,128,128,.18); opacity: 1; }
.dsh-ego-side-iconbtn.off { opacity: .4; }
.dsh-ego-side-iconbtn.spinning svg { animation: dsh-ego-side-spin .7s linear infinite; }
@keyframes dsh-ego-side-spin { to { transform: rotate(360deg); } }

/* ---- guide strips (login / captcha) ---- */
.dsh-ego-side-login, .dsh-ego-side-captcha {
  display: flex; align-items: center; gap: 7px; margin: 0 10px 7px; padding: 6px 9px;
  border-radius: 8px; font-size: 11px; line-height: 1.4;
  /* Narrow sidebar: wrap instead of squeezing the sentence to one character. */
  flex-wrap: wrap; row-gap: 5px;
  /* The strip is a query container so the secondary bits can step aside when the
     sidebar gets too narrow for them (see @container below). */
  container-type: inline-size;
}
@container (max-width: 260px) {
  /* Decoration only: the captcha kind pill steps aside. Every text line keeps
     rendering — it just shrinks proportionally and wraps. */
  .dsh-ego-side-captcha-kind { display: none; }
}
.dsh-ego-side-login {
  border: 1px solid rgba(255,214,10,.3); background: rgba(255,214,10,.1);
}
.dsh-ego-side-captcha {
  border: 1px solid rgba(255,69,58,.4); background: rgba(255,69,58,.13);
}
.dsh-ego-side-login .dsh-ego-side-login-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-login .dsh-ego-side-login-txt b { color: #ffd60a; }
.dsh-ego-side-login-btn {
  flex: none; background: #0a84ff; color: #fff; border: none; border-radius: 7px;
  font-size: 10.5px; padding: 4px 9px; cursor: pointer; white-space: nowrap;
  transition: background .15s ease;
}
.dsh-ego-side-login-btn:hover { background: #338cff; }
.dsh-ego-side-login-btn.saving { opacity: .55; pointer-events: none; }
.dsh-ego-side-login-note { flex: 1 1 9em; min-width: 0; max-width: 100%; font-size: 10px; opacity: .6;
  white-space: normal; overflow-wrap: anywhere; }
.dsh-ego-side-captcha-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-captcha-txt b { color: #ff6961; }
.dsh-ego-side-captcha-kind {
  flex: none; font-size: 9.5px; padding: 2px 7px; border-radius: 999px;
  background: rgba(255,255,255,.15); text-transform: uppercase; letter-spacing: .3px;
}

/* ---- handoff strip: who is driving this page ---- */
/* Blue when a person holds the lease (the agent is blocked, that is the point of
   the banner); neutral when idle so it reads as a quiet affordance, not a warning. */
.dsh-ego-side-handoff {
  display: flex; align-items: center; gap: 7px; margin: 0 10px 7px; padding: 6px 9px;
  border-radius: 8px; font-size: 11px; line-height: 1.4; flex-wrap: wrap; row-gap: 5px;
  border: 1px solid rgba(77,107,254,.3); background: rgba(77,107,254,.08);
}
.dsh-ego-side-handoff.live {
  border-color: rgba(255,159,10,.45); background: rgba(255,159,10,.14);
}
.dsh-ego-side-handoff-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-handoff.live .dsh-ego-side-handoff-txt b { color: #ff9f0a; }
.dsh-ego-side-handoff-btn {
  flex: none; background: rgba(255,255,255,.14); color: inherit; border: none; border-radius: 7px;
  font-size: 10.5px; padding: 4px 9px; cursor: pointer; white-space: nowrap;
  transition: background .15s ease;
}
.dsh-ego-side-handoff-btn:hover { background: rgba(255,255,255,.24); }
.dsh-ego-side-handoff-btn.primary { background: #0a84ff; color: #fff; }
.dsh-ego-side-handoff-btn.primary:hover { background: #338cff; }

/* ---- tab strip: frosted pills ---- */
/* The SIDEBAR strip is a different component from the floating panel's, and it
   used to scroll horizontally — that is the scrollbar the user kept reporting
   while every wrap fix landed on the floating panel's strip. Wrap here too, and
   pin the width chain so the flex container is actually constrained. */
.dsh-ego-side-tabs {
  display: flex; flex-wrap: wrap; align-content: flex-start; gap: 5px; padding: 7px 10px;
  flex-shrink: 0; border-bottom: 1px solid rgba(128,128,128,.12);
  overflow-x: hidden; overflow-y: auto; max-height: 96px;
  scrollbar-width: thin; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box;
}
.dsh-ego-side-tabs:empty { display: none; }
.dsh-ego-side-tab {
  display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0;
  white-space: nowrap; padding: 4px 10px; border-radius: 999px; cursor: pointer;
  font-size: 11px; flex: 0 1 auto;
  border: 1px solid rgba(128,128,128,.2); background: rgba(128,128,128,.12);
  opacity: .7; transition: background .15s, opacity .15s, border-color .15s;
}
.dsh-ego-side-tab > .dsh-ego-side-tabtxt { overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
/* Window badge: two Tabbit windows with the same pages otherwise read as
   duplicated tabs. */
.dsh-ego-side-tab > .dsh-ego-side-tabwin {
  flex-shrink: 0; font-size: 9px; line-height: 12px; padding: 0 3px; border-radius: 4px;
  border: 1px solid currentColor; opacity: .55; letter-spacing: .2px;
}
/* M4 — human-verification glyph on the row; M8 — open-page count at the tail. */
.dsh-ego-side-tab > .dsh-ego-side-tabwarn { flex-shrink: 0; color: #e0a520; font-size: 10px; }
.dsh-ego-side-tabcount { flex-shrink: 0; align-self: center; font-size: 10px; opacity: .55; padding-left: 2px; }
.dsh-ego-side-tab:hover { opacity: 1; background: rgba(128,128,128,.2); }
.dsh-ego-side-tab.active {
  background: #0a84ff; color: #fff; border-color: transparent; opacity: 1;
  box-shadow: 0 2px 8px rgba(10,132,255,.3);
}
.dsh-ego-side-tabdot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .5; flex-shrink: 0; }
.dsh-ego-side-tab.active .dsh-ego-side-tabdot { background: #fff; opacity: 1; }
.dsh-ego-side-tabclose {
  flex-shrink: 0; width: 13px; height: 13px; line-height: 12px; text-align: center;
  border-radius: 50%; font-size: 11px; opacity: .5; margin-left: 1px;
}
.dsh-ego-side-tabclose:hover { background: rgba(255,255,255,.2); color: #ff453a; opacity: 1; }

/* ---- main body ---- */
.dsh-ego-side-body { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; padding: 10px; }
.dsh-ego-side-empty { padding: 20px 12px; text-align: center; font-size: 12px; opacity: .5; line-height: 1.7; }

/* flex:1 makes this a definite-height flex item so the img height:100% resolves.
   Keep min-height:60px as the original floor (do NOT add a second min-height:0). */
.dsh-ego-side-liveview { display: flex; flex-direction: column; flex: 1; gap: 7px; min-height: 60px; overflow: hidden; }
.dsh-ego-side-livebadge {
  font-size: 10.5px; opacity: .6; letter-spacing: .2px;
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.dsh-ego-side-state-dot {
  display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  background: #30d158; box-shadow: 0 0 5px #30d15888; flex-shrink: 0;
  animation: dsh-ego-side-breathe 2.4s ease-in-out infinite;
}
.dsh-ego-side-state-dot.busy { background: #30d158; box-shadow: 0 0 6px #30d158bb; animation: none; }
.dsh-ego-side-state-dot.pin { background: #0a84ff; box-shadow: 0 0 5px #0a84ff88; animation: none; }
@keyframes dsh-ego-side-breathe {
  0%, 100% { box-shadow: 0 0 2px #30d15822; opacity: .5; }
  50%      { box-shadow: 0 0 10px #30d158ee; opacity: 1; }
}
.dsh-ego-side-back {
  background: rgba(128,128,128,.18); border: 1px solid rgba(128,128,128,.2);
  border-radius: 6px; cursor: pointer; font-size: 10.5px; padding: 2px 8px;
  display: inline-flex; align-items: center; gap: 3px;
  transition: background .15s ease; color: inherit;
}
.dsh-ego-side-back:hover { background: rgba(128,128,128,.3); }
.dsh-ego-side-back.dsh-ego-pick-on { background: rgba(56,189,248,.28); color: #0ea5e9; }
.dsh-ego-side-back.on { background: rgba(217,119,87,.35); border-color: rgba(217,119,87,.6); }
.dsh-ego-side-presets {
  display: inline-flex; gap: 3px; padding: 3px; border-radius: 7px;
  background: rgba(128,128,128,.12); border: 1px solid rgba(128,128,128,.18);
}
.dsh-ego-side-preset-item {
  background: transparent; border: none; color: inherit; cursor: pointer;
  font-size: 10.5px; padding: 2px 7px; border-radius: 5px; opacity: .8;
}
.dsh-ego-side-preset-item:hover { background: rgba(128,128,128,.24); opacity: 1; }
/* size-sync stage: the live image sits in a positioned box so the edge/
   corner handles can overlay it. */
.dsh-ego-side-stage { position: relative; display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.dsh-ego-side-resize { position: absolute; z-index: 6; background: transparent; }
.dsh-ego-side-resize-right { top: 0; bottom: 0; right: 0; width: 10px; cursor: col-resize; }
.dsh-ego-side-resize-bottom { left: 0; right: 0; bottom: 0; height: 10px; cursor: row-resize; }
.dsh-ego-side-resize-corner { right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; }
.dsh-ego-size-unlocked .dsh-ego-side-resize-right,
.dsh-ego-size-unlocked .dsh-ego-side-resize-bottom { background: rgba(217,119,87,.14); }
.dsh-ego-size-unlocked .dsh-ego-side-resize-corner {
  background: rgba(217,119,87,.3); border-bottom-right-radius: 9px;
}
/* Green frame = this image belongs to the browser's ACTIVE tab. In 全模式 every
   tab has its own picture, so the outline is what marks the live one. */
.dsh-ego-side-stage.is-live { box-shadow: 0 0 0 2px #30d158, 0 0 12px rgba(48,209,88,.3); border-radius: 11px; }
.dsh-ego-side-tab.is-live .dsh-ego-side-tabdot { background: #30d158; box-shadow: 0 0 6px #30d158; }
.dsh-ego-side-tab.is-live .dsh-ego-side-tabtxt { font-weight: 600; }
.dsh-ego-side-resize:hover { background: rgba(217,119,87,.5) !important; }
.dsh-ego-side-liveimg {
  width: 100%; border-radius: 9px; display: block;
  height: 100%; max-width: 100%; max-height: 100%; object-fit: contain;
  border: 1px solid rgba(128,128,128,.2); background: #000;
  user-select: none; -webkit-user-select: none; touch-action: none;
  will-change: transform; cursor: grab;
}
.dsh-ego-side-livetitle { font-size: 12px; font-weight: 600; }
.dsh-ego-side-liveurl { font-size: 10.5px; opacity: .55; word-break: break-all; }
.dsh-ego-side-liveurl.dsh-ego-side-hint { color: #75c2ff; font-style: italic; font-weight: 500; opacity: 1; }
.dsh-ego-side-hint { animation: dsh-ego-side-hint-in .2s ease; }
@keyframes dsh-ego-side-hint-in { from { opacity: .3 } to { opacity: 1 } }

/* ---- history overlay (covers the body area) ---- */
.dsh-ego-side-history {
  flex: 1; min-height: 0; display: flex; flex-direction: column;
  overflow: hidden;
}
.dsh-ego-side-historyhead {
  padding: 8px 10px; font-size: 11px; font-weight: 600; opacity: .6;
  display: flex; align-items: center; gap: 5px;
  border-bottom: 1px solid rgba(128,128,128,.1); flex-shrink: 0;
}
.dsh-ego-side-historyhead svg { width: 11px; height: 11px; }
.dsh-ego-side-historylist { overflow-y: auto; padding: 5px; }
.dsh-ego-side-hitem {
  display: flex; gap: 7px; align-items: center; padding: 5px; border-radius: 8px;
  cursor: pointer; transition: background .15s ease;
}
.dsh-ego-side-hitem:hover { background: rgba(128,128,128,.15); }
.dsh-ego-side-hitem.active { background: rgba(10,132,255,.15); }
.dsh-ego-side-hat { flex: none; width: 22px; height: 22px; border-radius: 6px; font: inherit; font-size: 12px;
  line-height: 1; cursor: pointer; border: 1px solid rgba(128,128,128,.28); background: transparent; opacity: 0;
  transition: opacity .15s ease, background .15s ease; color: inherit; }
.dsh-ego-side-hitem:hover .dsh-ego-side-hat { opacity: .8; }
.dsh-ego-side-hat:hover { opacity: 1; background: rgba(10,132,255,.4); color: #fff; }
.dsh-ego-side-hat.busy { opacity: 1; color: rgba(128,128,128,.6); }
.dsh-ego-side-hat.done { opacity: 1; background: #30d158; color: #000; border-color: transparent; }
.dsh-ego-side-hat.err { opacity: 1; background: #ff453a; color: #fff; border-color: transparent; }
.dsh-ego-side-hthumb {
  width: 52px; height: 38px; border-radius: 5px; object-fit: cover; background: #000;
  flex-shrink: 0; border: 1px solid rgba(128,128,128,.2);
}
.dsh-ego-side-hinfo { min-width: 0; flex: 1; }
.dsh-ego-side-htitle { font-size: 10px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-ego-side-hurl { font-size: 9.5px; opacity: .5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-ego-side-hactive { color: #30d158; font-size: 9.5px; }
.dsh-ego-side-hnone { padding: 16px 8px; text-align: center; font-size: 10.5px; opacity: .4; }
`;
/**
* M1.6 — quote a picked element into the conversation composer.
* 2026-09-23 revision 2: NO auto-submit, ever. Elements from ONE page
* accumulate into ONE dictionary block, wrapped like the image
* attachments are — the block carries its source CDP connection
* (endpoint + targetId) so the agent can find the element's DOM again
* (backendNodeId is directly addressable via bcdp_cdp DOM.describeNode).
* Format inside the draft（@mention 精髓：被替换字段以 @ 开头）:
*   @"picks/<file>.json"
* — 显示层把该 token 替换成文件片；归档 JSON
*   {"cdpEndpoint":..., "targetId":..., "pageUrl":..., "elements":[...]}
*   存 <workspace>/picks/<file>.json，dock 卡按引用取回渲染。
*/
function injectPickCardStyles() {
	if (document.getElementById("dsh-cdp-picks-styles") !== null) return;
	const style = document.createElement("style");
	style.id = "dsh-cdp-picks-styles";
	style.textContent = "[data-dsh-cdp-picks-card] {\n  box-sizing: border-box; flex: none;\n  display: grid; gap: 4px; padding: 8px 10px;\n  font: inherit; font-size: 12px;\n  color: #1d1d1f; background: #f7f7f9;\n  border: 1px solid rgba(0, 0, 0, 0.16); border-radius: 12px;\n  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);\n  /* input-traffic 同款限宽 + 居中：卡宽限制在内容列（拖动范围）内，两侧留出\n     clearance，auto margins 在 dock 带内居中，永不顶满整窗 */\n  margin-left: auto;\n  margin-right: auto;\n  width: min(\n    calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px)),\n    calc(var(--dsh-chat-content-width, 100%) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px))\n  );\n  overflow-y: auto; max-height: 40vh;\n}\n@media (prefers-color-scheme: dark) {\n  [data-dsh-cdp-picks-card] { color: #f2f2f7; background: #1c1c1e; border-color: rgba(255, 255, 255, 0.18); }\n}\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-sub { font-size: 11px; color: rgba(60, 60, 67, 0.62); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-chip { display: flex; align-items: baseline; gap: 6px; padding: 3px 8px; background: rgba(120, 120, 128, 0.12); border: 1px solid rgba(0, 0, 0, 0.1); border-radius: 8px; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-num { font-weight: 700; flex: none; color: rgba(60, 60, 67, 0.62); }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-tag { font-weight: 600; flex: none; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-close { margin-left: auto; flex: none; font: inherit; font-size: 12px; cursor: pointer; border: none; background: none; color: rgba(60, 60, 67, 0.62); padding: 0 2px; border-radius: 6px; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-close:hover { background: rgba(120, 120, 128, 0.18); }\n@media (prefers-color-scheme: dark) {\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-sub { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-chip { background: rgba(120, 120, 128, 0.24); border-color: rgba(255, 255, 255, 0.12); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-num { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-close { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-close:hover { background: rgba(120, 120, 128, 0.3); }\n}";
	document.head.appendChild(style);
}
function CdpPicksDockCard(props) {
	const input = props.input;
	const h = React.createElement;
	const tick = React.useState(0);
	const setTick = tick[1];
	const offeredSession = props && props.sessionId !== void 0 && props.sessionId !== null ? String(props.sessionId) : null;
	const offeredActions = props && props.inputActions ? props.inputActions : null;
	React.useEffect(function() {
		if (offeredSession === null) return;
		latchPickInputActions(offeredSession, offeredActions);
	}, [offeredSession, offeredActions]);
	const sid = typeof props.session === "string" && props.session !== "" ? props.session : offeredSession;
	React.useEffect(function() {
		const timer = window.setInterval(function() {
			setTick(function(n) {
				return n + 1;
			});
		}, 1e3);
		return function() {
			window.clearInterval(timer);
		};
	}, []);
	const snap = readDraftText(input);
	const refRe = /@"(picks\/[^"\s]+\.json)"/g;
	const refs = [];
	let mm;
	while ((mm = refRe.exec(snap)) !== null) refs.push({
		file: mm[1],
		line: mm[0]
	});
	try {
		window.__dshBrowserCdpDeco = {
			stage: refs.length ? "rendered" : "no-refs",
			refs: refs.length,
			draftLen: snap.length,
			sid: sid ? "yes" : "no",
			latch: pickInputActionsLatch.sessionId ? "yes" : "no"
		};
	} catch (e) {}
	const loadedState = React.useState({});
	const contents = loadedState[0], setContents = loadedState[1];
	const errState = React.useState({});
	const errs = errState[0], setErrs = errState[1];
	const filesKey = refs.map(function(r) {
		return r.file;
	}).join("|");
	const reloadState = React.useState(0);
	const reloadKey = reloadState[0];
	const setReloadKey = reloadState[1];
	const liveState = React.useState({});
	const liveMeta = liveState[0];
	const setLiveMeta = liveState[1];
	React.useEffect(function() {
		let cancelled = false;
		fetch(SPACES_ROUTE, { cache: "no-store" }).then(function(res) {
			return res.json().catch(function() {
				return null;
			});
		}).then(function(data) {
			if (cancelled || !data || !Array.isArray(data.spaces)) return;
			const map = {};
			for (let i = 0; i < data.spaces.length; i++) {
				const s = data.spaces[i];
				if (s && s.targetId != null) map[String(s.targetId)] = {
					url: s.url || "",
					title: s.title || "",
					active: s.active === true
				};
			}
			setLiveMeta(map);
		}).catch(function() {});
		return function() {
			cancelled = true;
		};
	}, [Math.floor(tick[0] / 3)]);
	React.useEffect(function() {
		let cancelled = false;
		refs.forEach(function(r) {
			postJson("/bcdp/api/picks-load", {
				file: r.file.slice(6),
				session: sid
			}).then(function(res) {
				if (cancelled) return;
				if (res && res.ok !== false && res.value) {
					const content = String(res.value.content || "");
					setContents(function(prev) {
						const n = Object.assign({}, prev);
						n[r.file] = content;
						return n;
					});
					setErrs(function(prev) {
						if (!(r.file in prev)) return prev;
						const n = Object.assign({}, prev);
						delete n[r.file];
						return n;
					});
				} else {
					const code = res && res.error && res.error.code ? String(res.error.code) : "load-failed";
					setContents(function(prev) {
						const n = Object.assign({}, prev);
						n[r.file] = "";
						return n;
					});
					setErrs(function(prev) {
						const n = Object.assign({}, prev);
						n[r.file] = code;
						return n;
					});
				}
			}).catch(function() {
				if (cancelled) return;
				setContents(function(prev) {
					const n = Object.assign({}, prev);
					n[r.file] = "";
					return n;
				});
				setErrs(function(prev) {
					const n = Object.assign({}, prev);
					n[r.file] = "load-failed";
					return n;
				});
			});
		});
		return function() {
			cancelled = true;
		};
	}, [
		filesKey,
		reloadKey,
		Math.floor(tick[0] / 5)
	]);
	if (refs.length === 0) return null;
	function removeRef(line) {
		const cur = readDraftText(input);
		const idx = cur.indexOf(line);
		if (idx < 0) return;
		let next = cur.slice(0, idx) + cur.slice(idx + line.length);
		next = next.replace(/^\s*\n+/, "").replace(/\n+\s*$/, "");
		input.setDraft(next);
	}
	function recapture(r, targetId, live) {
		if (targetId === "") return;
		postJson("/bcdp/api/tab-anchor-report", {
			targetId,
			session: sid,
			file: r.file.slice(6),
			...live && live.url ? { url: live.url } : {},
			...live && live.title ? { title: live.title } : {}
		}).then(function(res) {
			if (res && res.ok !== false) setReloadKey(function(n) {
				return n + 1;
			});
		}).catch(function() {});
	}
	return h("div", { style: {
		display: "grid",
		gap: "6px"
	} }, refs.map(function(r) {
		const content = contents[r.file];
		let elements = [];
		let pageTitle = "";
		let pageUrl = "";
		let isTabReport = false;
		let truncated = false;
		let degraded = "";
		let targetId = "";
		let reportSource = "";
		if (typeof content === "string" && content !== "") try {
			const obj = JSON.parse(content);
			elements = obj && obj.elements || [];
			pageTitle = obj && obj.pageTitle || "";
			pageUrl = obj && obj.pageUrl || "";
			isTabReport = !!(obj && obj.type === "tab-anchor-report");
			truncated = !!(obj && obj.truncated);
			degraded = obj && obj.degraded || "";
			targetId = obj && obj.targetId ? String(obj.targetId) : "";
			reportSource = obj && obj.source ? String(obj.source) : "";
		} catch (e) {
			pageTitle = "";
		}
		const live = targetId !== "" ? liveMeta[targetId] : null;
		const liveTitle = live && live.title || "";
		const liveUrl = live && live.url || "";
		let countText;
		if (typeof content !== "string" || content === "") countText = errs[r.file] ? "⚠ " + errs[r.file] : "…";
		else if (degraded) countText = wt("pickCardElements", { n: 0 }) + " · ⚠ " + degraded;
		else countText = wt("pickCardElements", { n: elements.length }) + (truncated ? "+" : "") + (isTabReport ? " " + wt("pickCardSnapshotTag") : "");
		const head = h("div", { className: "dsh-cdp-picks-head" }, h("span", { style: { fontWeight: 700 } }, isTabReport ? "🌐 " + (liveTitle || pageTitle || wt("pickCardTitle")) : "🌐 " + wt("pickCardTitle")), h("span", { className: "dsh-cdp-picks-sub" }, "@" + r.file), h("span", { className: "dsh-cdp-picks-sub" }, liveUrl || pageUrl || pageTitle), isTabReport && live ? h("span", {
			className: "dsh-cdp-picks-sub",
			title: reportSource || "live"
		}, "● " + wt("pickCardLive")) : null, h("span", { className: "dsh-cdp-picks-sub" }, countText), isTabReport && targetId !== "" ? h("button", {
			type: "button",
			title: wt("pickCardRecaptureHint"),
			className: "dsh-cdp-picks-close",
			onClick: function() {
				recapture(r, targetId, live);
			}
		}, "⟳") : null, h("button", {
			type: "button",
			title: wt("pickCardRemove"),
			className: "dsh-cdp-picks-close",
			onClick: function() {
				removeRef(r.line);
			}
		}, "✕"));
		const chips = [];
		if (typeof content !== "string") chips.push(h("div", {
			key: "loading",
			className: "dsh-cdp-picks-sub"
		}, "…"));
		for (let i = 0; i < elements.length && i < 6; i++) {
			const el = elements[i] || {};
			const tagText = isTabReport ? el.role || "?" : el.tag || "?";
			const descText = isTabReport ? (el.name || "") + (el.anchor ? "  " + String(el.anchor).slice(0, 8) : "") : el.describe || el.name || "";
			chips.push(h("div", {
				key: el.n || i,
				className: "dsh-cdp-picks-chip"
			}, h("span", { className: "dsh-cdp-picks-num" }, "#" + (el.n || i + 1)), h("span", { className: "dsh-cdp-picks-tag" }, tagText), h("span", { className: "dsh-cdp-picks-desc" }, descText)));
		}
		if (elements.length > 6) chips.push(h("div", {
			key: "more",
			className: "dsh-cdp-picks-sub"
		}, "… +" + (elements.length - 6)));
		return h("div", {
			key: r.file,
			"data-dsh-cdp-picks-card": ""
		}, head, chips);
	}));
}
function CdpPicksBadge(props) {
	const h = React.createElement;
	const setTick = React.useState(0)[1];
	React.useEffect(function() {
		const timer = window.setInterval(function() {
			setTick(function(n) {
				return n + 1;
			});
		}, 1e3);
		return function() {
			window.clearInterval(timer);
		};
	}, []);
	let countRefs = 0;
	const refs = [];
	try {
		if (props && props.sessionId !== void 0 && props.sessionId !== null ? String(props.sessionId) : null) {
			const draft = typeof props.getDraft === "function" ? String(props.getDraft() || "") : "";
			countRefs = (draft.match(/\[(?:🌐 )?CDP-PICKS/g) || []).length;
			const refRe2 = /@"(picks\/[^"\s]+\.json)"/g;
			let mm;
			while ((mm = refRe2.exec(draft)) !== null) refs.push({ file: mm[1] });
		}
	} catch (e) {}
	try {
		window.__dshBrowserCdpDeco = Object.assign({}, window.__dshBrowserCdpDeco, {
			badgeRefs: refs.length,
			blockMarkers: countRefs
		});
	} catch (e) {}
	if (refs.length === 0) return null;
	return h("div", { className: "dsh-cdp-picks-badges" }, refs.map(function(r, i) {
		return h("span", {
			key: r.file,
			className: "dsh-cdp-picks-badge",
			title: "🌐 @" + r.file
		}, "🌐" + (refs.length > 1 ? " ×" + (i + 1) : ""));
	}));
}
function mountPicksBadge(ctx) {
	ctx.slots.inject("conversation.input.overlay", function() {
		return ctx.slots.register({
			name: "conversation.input.overlay",
			id: "dsh-browser-cdp.picks-badge",
			order: 110,
			label: "dsh-browser-cdp picks badge"
		}, CdpPicksBadge);
	}, "dsh-browser-cdp: picks badge");
}
function mountPicksDockCard(ctx) {
	injectPickCardStyles();
	try {
		window.__dshBrowserCdpDeco = Object.assign({}, window.__dshBrowserCdpDeco, { stage: "registered" });
	} catch (e) {}
	ctx.slots.inject("conversation.input.dock", function() {
		return ctx.slots.register({
			name: "conversation.input.dock",
			id: "dsh-browser-cdp.picks",
			locale: "dsh-browser-cdp",
			order: 0,
			inject: function(sessionId) {
				let input = null, session = null;
				try {
					const actx = ctx.sessions.scope(sessionId);
					input = actx.get("conversation").input.for(actx);
					session = String(sessionId);
				} catch (e) {
					input = null;
					session = null;
				}
				return {
					input,
					session,
					getDraft: function() {
						return readDraftText(input);
					}
				};
			}
		}, CdpPicksDockCard);
	}, "dsh-browser-cdp: picks dock card");
}
function readDraftText(input) {
	if (!input) return "";
	try {
		if (typeof input.draft === "string") return input.draft;
	} catch (e) {}
	try {
		const snap = input.state && input.state.getSnapshot ? input.state.getSnapshot() : null;
		if (snap && typeof snap.draft === "string") return snap.draft;
	} catch (e) {}
	return "";
}
function currentSessionId(list) {
	if (!list || typeof list !== "object") return "";
	if (typeof list.current === "string") return list.current;
	const byId = list.byId;
	if (!byId || typeof byId !== "object") return "";
	const ids = Object.keys(byId);
	for (let i = 0; i < ids.length; i++) {
		const row = byId[ids[i]];
		if (row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0) return ids[i];
	}
	return "";
}
let pickInputActionsLatch = {
	sessionId: null,
	actions: null
};
function latchPickInputActions(sessionId, actions) {
	if (!sessionId || !actions || typeof actions.captureInsertion !== "function") return;
	pickInputActionsLatch = {
		sessionId: String(sessionId),
		actions
	};
}
function pickSlugOf(entry) {
	let raw = String(entry && entry.name || entry && entry.describe || entry && entry.tag || "");
	raw = raw.replace(/["'`]/g, "").trim();
	return raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+/, "").slice(0, 12).replace(/-+$/, "");
}
function pickArchiveFileName(entry) {
	const slug = pickSlugOf(entry);
	const tail = Date.now().toString(36).slice(-5);
	return slug ? "picks-" + slug + "-" + tail + ".json" : "picks-" + tail + ".json";
}
function needsBoundarySpace() {
	const root = document.querySelector("[data-input-scroll] [contenteditable=\"true\"]");
	const selection = window.getSelection();
	if (root === null || selection === null || selection.rangeCount === 0) return true;
	const caret = selection.getRangeAt(0);
	if (!root.contains(caret.startContainer)) return true;
	const before = document.createRange();
	before.selectNodeContents(root);
	before.setEnd(caret.startContainer, caret.startOffset);
	const text$1 = before.toString();
	if (text$1 === "") return false;
	return !/\s/u.test(text$1.slice(-1));
}
async function tryInsertPickChip(ctx, sessionId, actx, input, token, label) {
	try {
		const latch = pickInputActionsLatch;
		if (!latch.actions || latch.sessionId !== String(sessionId)) return false;
		const triggers = typeof ctx.get === "function" ? ctx.get("inputTriggers") : null;
		const controller = triggers && typeof triggers.sessionOf === "function" ? triggers.sessionOf(actx) : null;
		if (typeof (controller && typeof controller.serializeReference === "function" ? await controller.serializeReference("reference", token, new AbortController().signal) : null) !== "string") return false;
		if (needsBoundarySpace() && typeof input.insertText === "function") input.insertText(" ", latch.actions.captureInsertion());
		const span = latch.actions.captureInsertion();
		return input.insertReference({
			source: "reference",
			ref: token,
			label: label || "🌐 " + token.slice(1, -1),
			appearance: "file",
			clipboardText: token
		}, span) === true;
	} catch (e) {
		return false;
	}
}
function deliverPickToConversation(ctx, element, action) {
	try {
		const describe = element && typeof element.describe === "string" ? element.describe : "";
		if (describe === "") return {
			ok: false,
			code: "empty-describe"
		};
		if (action !== "quote") return {
			ok: false,
			code: "bad-action"
		};
		const sessionId = currentSessionId(ctx.sessions.list.getSnapshot());
		if (!sessionId) return {
			ok: false,
			code: "no-active-session"
		};
		const actx = ctx.sessions.scope(sessionId);
		if (!actx) return {
			ok: false,
			code: "no-session-scope"
		};
		const conversation = ctx.get("conversation");
		if (!conversation || !conversation.input) return {
			ok: false,
			code: "no-conversation-service"
		};
		const input = conversation.input.for(actx);
		if (!input || typeof input.setDraft !== "function") return {
			ok: false,
			code: "no-input-facade"
		};
		const draft = readDraftText(input);
		const src = element.source || {
			endpoint: "",
			targetId: "",
			pageUrl: "",
			pageTitle: ""
		};
		const entry = {
			n: 1,
			backendNodeId: element.backendNodeId,
			tag: element.tag,
			id: element.id,
			name: element.name,
			focusable: !!element.keyboardFocusable,
			describe
		};
		const reRef = /@"(picks\/([^"\s]+\.json))"/g;
		const mentions = [];
		let mm;
		while ((mm = reRef.exec(draft)) !== null) mentions.push({
			token: mm[0],
			file: mm[2]
		});
		(async function() {
			try {
				let found = null, hit = null, obj = null;
				for (let i = 0; i < mentions.length; i++) {
					const lres = await postJson("/bcdp/api/picks-load", {
						file: mentions[i].file,
						session: sessionId
					});
					if (!lres || lres.ok === false || !lres.value) continue;
					obj = JSON.parse(lres.value.content);
					if (obj && obj.cdpEndpoint === src.endpoint) {
						found = mentions[i];
						hit = obj.elements || [];
						break;
					}
				}
				if (found) {
					let maxN = 0;
					for (let k = 0; k < hit.length; k++) if (hit[k].n > maxN) maxN = hit[k].n;
					entry.n = maxN + 1;
					hit.push(Object.assign({}, entry));
					const page = {
						cdpEndpoint: obj.cdpEndpoint || src.endpoint,
						targetId: obj.targetId || src.targetId,
						pageUrl: obj.pageUrl || src.pageUrl,
						pageTitle: obj.pageTitle || src.pageTitle,
						elements: hit
					};
					await postJson("/bcdp/api/picks-save", {
						block: JSON.stringify(page, null, 2),
						file: found.file,
						session: sessionId
					});
					return;
				}
				const pageNew = {
					cdpEndpoint: src.endpoint,
					targetId: src.targetId,
					pageUrl: src.pageUrl,
					pageTitle: src.pageTitle,
					elements: [Object.assign({ n: 1 }, entry)]
				};
				const newFile = pickArchiveFileName(entry);
				const sres = await postJson("/bcdp/api/picks-save", {
					block: JSON.stringify(pageNew, null, 2),
					file: newFile,
					session: sessionId
				});
				if (!sres || sres.ok === false || !sres.value) return;
				const token = "@\"picks/" + sres.value.file + "\"";
				if (!await tryInsertPickChip(ctx, sessionId, actx, input, token, "🌐 " + (pickSlugOf(entry) || sres.value.file.replace(/\.json$/, "")))) {
					let cur = readDraftText(input);
					cur = cur ? cur + (cur.charAt(cur.length - 1) === "\n" ? "" : "\n") + token : token;
					input.setDraft(cur);
				}
			} catch (e) {}
		})();
		return {
			ok: true,
			code: "archiving",
			count: 1
		};
	} catch (err) {
		return {
			ok: false,
			code: "deliver-failed",
			message: String(err && err.message || err)
		};
	}
}
async function deliverTabReport(ctx, space) {
	try {
		const sessionId = currentSessionId(ctx.sessions.list.getSnapshot());
		if (!sessionId) return {
			ok: false,
			code: "no-active-session"
		};
		const actx = ctx.sessions.scope(sessionId);
		if (!actx) return {
			ok: false,
			code: "no-session-scope"
		};
		const conversation = ctx.get("conversation");
		if (!conversation || !conversation.input) return {
			ok: false,
			code: "no-conversation-service"
		};
		const input = conversation.input.for(actx);
		if (!input || typeof input.setDraft !== "function") return {
			ok: false,
			code: "no-input-facade"
		};
		const draft = readDraftText(input);
		const reRef = /@"(picks\/([^"\s]+\.json))"/g;
		const mentions = [];
		let mm;
		while ((mm = reRef.exec(draft)) !== null) mentions.push(mm[2]);
		let existingFile = null;
		for (let i = 0; i < mentions.length; i++) {
			const lres = await postJson("/bcdp/api/picks-load", {
				file: mentions[i],
				session: sessionId
			});
			if (!lres || lres.ok === false || !lres.value) continue;
			try {
				const obj = JSON.parse(lres.value.content);
				if (obj && obj.type === "tab-anchor-report" && obj.targetId === space.targetId) {
					existingFile = mentions[i];
					break;
				}
			} catch (e) {}
		}
		const body = {
			targetId: space.targetId,
			session: sessionId
		};
		if (space.url) body.url = space.url;
		if (space.title) body.title = space.title;
		if (existingFile) body.file = existingFile;
		const res = await postJson("/bcdp/api/tab-anchor-report", body);
		if (!res || res.ok === false || !res.value) return {
			ok: false,
			code: res && res.error && res.error.code || "report-failed"
		};
		const token = typeof res.value.token === "string" ? res.value.token : "@\"picks/" + res.value.file + "\"";
		const pageCount = Number(res.value.count) || 0;
		if (!await tryInsertPickChip(ctx, sessionId, actx, input, token, "🌐 " + (space.title || space.url || "tab") + " · " + pageCount)) {
			let cur = readDraftText(input);
			cur = cur ? cur + (cur.charAt(cur.length - 1) === "\n" ? "" : "\n") + token : token;
			input.setDraft(cur);
		}
		return {
			ok: true,
			code: "delivered",
			file: res.value.file,
			count: pageCount,
			truncated: !!res.value.truncated
		};
	} catch (err) {
		return {
			ok: false,
			code: "deliver-failed",
			message: String(err && err.message || err)
		};
	}
}
function insertOverlayDraft(ctx, text$1) {
	try {
		if (typeof text$1 !== "string" || text$1 === "") return false;
		const sessionId = currentSessionId(ctx.sessions.list.getSnapshot());
		if (!sessionId) return false;
		const actx = ctx.sessions.scope(sessionId);
		if (!actx) return false;
		const conversation = ctx.get("conversation");
		if (!conversation || !conversation.input) return false;
		const input = conversation.input.for(actx);
		if (!input || typeof input.setDraft !== "function") return false;
		const cur = readDraftText(input);
		input.setDraft(cur ? cur + (cur.charAt(cur.length - 1) === "\n" ? "" : "\n") + text$1 : text$1);
		return true;
	} catch (e) {
		return false;
	}
}
function createOverlayControl(ctx, onQuote) {
	return new OverlayControl({
		fetchOverlay: function(method, body) {
			if (method === "POST") return fetchBcdp("/api/bcdp/overlay", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body || {})
			}).then(function(r) {
				return r.json().catch(function() {
					return null;
				});
			}).catch(function() {
				return null;
			});
			return fetchBcdp("/api/bcdp/overlay").then(function(r) {
				return r.json().catch(function() {
					return null;
				});
			}).catch(function() {
				return null;
			});
		},
		postRecord: function(op, args) {
			return fetch(bcdpRoute("/bcdp/api/record-" + op), {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(args || {})
			}).then(function(r) {
				return r.json().catch(function() {
					return null;
				});
			}).catch(function() {
				return null;
			});
		},
		labels: function() {
			return {
				quote: wt("overlayQuote"),
				record: wt("overlayRecord"),
				stop: wt("overlayStop"),
				send: wt("overlaySend"),
				idle: wt("overlayIdle"),
				recording: wt("overlayRecording"),
				steps: wt("overlaySteps")
			};
		},
		onQuote,
		insertDraft: function(text$1) {
			return insertOverlayDraft(ctx, text$1);
		},
		onError: function(message) {
			try {
				console.warn("[bcdp overlay]", message);
			} catch (e) {}
		}
	});
}
function createPickControl(onState, deliver) {
	let enabled = false;
	let timer = null;
	let seenPicks = 0;
	let deliveredPicks = -1;
	let request = null;
	function emit(pick, message) {
		onState(pick, message);
	}
	function stopPolling() {
		if (timer) {
			window.clearInterval(timer);
			timer = null;
		}
	}
	function post(enabledNow, targetId) {
		const body = {
			enabled: enabledNow,
			labels: {
				quote: wt("pickBarQuote"),
				quoted: wt("pickQuoted")
			}
		};
		if (targetId) body.targetId = targetId;
		return fetchBcdp("/api/bcdp/pick", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body)
		}).then(function(r) {
			return r.json().catch(function() {
				return null;
			});
		}).catch(function() {
			return null;
		});
	}
	function applyState(state) {
		if (!state || typeof state !== "object") return;
		if (state.lastPick && state.lastAction && state.picks !== deliveredPicks && typeof deliver === "function") {
			deliveredPicks = state.picks;
			const result = deliver(state.lastPick, state.lastAction);
			if (result && result.ok) emit("picked", wt("pickQuoted") + " (" + result.count + ")");
			else emit("failed", wt("pickDeliverFailed") + (result && result.code ? " (" + result.code + ")" : ""));
		}
		if (state.picks !== seenPicks) seenPicks = state.picks;
		if (state.enabled) emit("on", state.code === "picking" ? wt("picking") : state.message || wt("picking"));
		else if (state.code === "picked") emit("picked", state.lastPick ? state.lastPick.describe : wt("picked"));
		else if (state.code && state.code !== "idle" && state.code !== "delivered") {
			emit("failed", state.message || state.code);
			enabled = false;
			stopPolling();
		} else if (!state.enabled) {
			enabled = false;
			stopPolling();
			if (state.code === "idle" && !(state.lastPick && state.lastAction)) emit("off", "");
		}
	}
	function pollOnce() {
		if (request) return;
		request = fetchBcdp("/api/bcdp/pick").then(function(r) {
			return r.json().catch(function() {
				return null;
			});
		}).catch(function() {
			return null;
		});
		request.then(function(res) {
			request = null;
			if (res && res.ok !== false && res.state) applyState(res.state);
			else {
				enabled = false;
				stopPolling();
				emit("off", "");
			}
		});
	}
	function toggle(targetId) {
		if (enabled) {
			disable();
			return;
		}
		if (!targetId) {
			emit("failed", wt("noActivePages"));
			return;
		}
		post(true, targetId).then(function(res) {
			const state = res && res.ok !== false ? res.state : null;
			if (!state || state.enabled !== true) {
				if (res && res.code === "engine-unsupported") {
					emit("failed", wt("engineUnsupportedPick"));
					return;
				}
				emit("failed", state && state.message || res && res.error || wt("pickFailed"));
				return;
			}
			enabled = true;
			seenPicks = state.picks || 0;
			deliveredPicks = state.lastAction ? state.picks || 0 : (state.picks || 0) - 1;
			emit("on", wt("picking"));
			stopPolling();
			timer = window.setInterval(pollOnce, 1e3);
		});
	}
	function clickAt(x, y, targetId) {
		if (!enabled || !targetId) return;
		fetchBcdp("/api/bcdp/pick/click", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				targetId,
				x,
				y
			})
		}).then(function(r) {
			return r.json().catch(function() {
				return null;
			});
		}).catch(function() {
			return null;
		}).then(function(res) {
			if (res && res.ok !== false && res.state) applyState(res.state);
			else emit("failed", res && (res.error || res.code) || wt("pickFailed"));
		});
	}
	function disable() {
		const wasEnabled = enabled;
		enabled = false;
		stopPolling();
		emit("off", "");
		if (wasEnabled) post(false, "");
	}
	return {
		toggle,
		disable,
		clickAt,
		isEnabled: function() {
			return enabled;
		}
	};
}
function LivePreviewController(ctx, sessionId) {
	this.ctx = ctx;
	this.sessionId = typeof sessionId === "string" && sessionId !== "" ? sessionId : null;
	this.sessionTargetId = null;
	this.multiSessionWatch = true;
	this.store = ensureSnapshotStoreCreator()(this._initialState());
	this.frameCache = /* @__PURE__ */ new Map();
	this.pageMeta = /* @__PURE__ */ new Map();
	this.owners = /* @__PURE__ */ new Map();
	this.spacesCoalescer = null;
	this.lastList = [];
	this.pinned = null;
	this.currentActiveId = null;
	this.agentActiveId = null;
	this.selectedTabId = null;
	this.zoomState = {
		scale: 1,
		tx: 0,
		ty: 0
	};
	this.liveCount = 0;
	this.disposed = false;
	this.visible = false;
	this.clientId = "sidebar-" + Math.random().toString(36).slice(2);
	this.watchStarted = false;
	this.watchTargetId = null;
	this.watchRenewTimer = null;
	this.watchStopTimer = null;
	this.watchRequest = null;
	this.backend = "cdp";
	this.streamGeneration = 0;
	this.streamState = "idle";
	this.streamMessage = "";
	this.engineUnsupported = false;
	this.streamMime = "video/mp4; codecs=\"avc1.42E01E\"";
	this.liveVideo = null;
	this.videoCleanup = null;
	this.documentVisible = document.visibilityState !== "hidden";
	this.onDocumentVisibility = this._handleDocumentVisibility.bind(this);
	this.sse = null;
	this.reconnectFallbackTimer = null;
	this.lastSawActive = false;
	this.lastFrameAt = 0;
	this.followTimer = null;
	this.pendingLiveFrame = null;
	this.liveFlushRaf = null;
	this.liveImg = null;
	this.liveImgTargetId = null;
	this.wiringStale = false;
	this._lastUnwiredAt = 0;
	this._wiredRecomputeQueued = false;
	this.historyOpen = false;
	this._zoomHint = null;
	this._zoomHintTimer = null;
	this._pointerState = null;
	this.link = null;
	this.trackAll = false;
	const self = this;
	this.keyboardProxy = createKeyboardProxy(function(targetId, type, params) {
		self.sendInput(targetId, type, params);
	});
	this.dismissedGuides = {
		login: false,
		captcha: false
	};
	this._pick = "off";
	this._pickMessage = "";
	this._pickTargetId = null;
	this._actionLabel = null;
	this._actionTimer = null;
	this.pickControl = createPickControl(function(pick, message) {
		self._setPickState(pick, message);
	}, function(el, a) {
		return deliverPickToConversation(ctx, el, a);
	});
	this.overlayControl = createOverlayControl(ctx, function(targetId) {
		self.pickControl.toggle(targetId);
	});
	this.overlayTimer = null;
}
LivePreviewController.prototype._initialState = function() {
	return {
		spaces: [],
		pinned: null,
		selectedTabId: null,
		currentTargetId: null,
		currentSpace: null,
		liveCount: 0,
		busy: false,
		showLoginGuide: false,
		captchaKind: null,
		handoff: null,
		link: null,
		trackAll: false,
		agentActiveId: null,
		historyOpen: false,
		zoomHint: null,
		wiringStale: false,
		spaceMeta: "",
		backend: "cdp",
		streamState: "idle",
		streamMessage: "",
		streamGeneration: 0,
		streamMime: "video/mp4; codecs=\"avc1.42E01E\"",
		engineUnsupported: false,
		pick: "off",
		pickMessage: "",
		actionLabel: null
	};
};
LivePreviewController.prototype.subscribe = function(cb) {
	return this.store.subscribe(cb);
};
LivePreviewController.prototype.getSnapshot = function() {
	return this.store.getSnapshot();
};
LivePreviewController.prototype._setPickState = function(pick, message) {
	this._pick = pick;
	this._pickMessage = message || "";
	const self = this;
	this.store.update(function(s) {
		s.pick = self._pick;
		s.pickMessage = self._pickMessage;
	});
};
LivePreviewController.prototype._recompute = function() {
	const hasPage = this.lastList.some(function(s) {
		return s.url && !s.url.startsWith("about:");
	});
	const captchaHit = this.lastList.find(function(s) {
		return s.humanCheck && s.humanCheck.detected;
	});
	const self = this;
	let currentSpace = null;
	let currentTargetId = null;
	if (this.pinned) {
		currentSpace = this.pinned;
		currentTargetId = this.pinned.targetId;
	} else if (this.selectedTabId !== null) {
		currentSpace = this.lastList.find(function(s) {
			return s.targetId === self.selectedTabId;
		}) || null;
		currentTargetId = this.selectedTabId;
		if (currentSpace) {
			const cached = this.frameCache.get(currentTargetId);
			if (cached) currentSpace = Object.assign({}, currentSpace, { thumbnail: cached });
		}
	} else {
		const sessionTarget = this.multiSessionWatch && this.sessionId ? this.sessionTargetId : null;
		let activeMarked = sessionTarget ? this.lastList.find(function(s) {
			return s.targetId === sessionTarget;
		}) || null : null;
		if (!activeMarked) activeMarked = this.lastList.find(function(s) {
			return s.active === true;
		});
		if (!activeMarked && this.lastList.length > 0) activeMarked = this.lastList.slice().sort(function(a, b) {
			return (b.lastActive || 0) - (a.lastActive || 0);
		})[0];
		if (activeMarked) {
			currentSpace = Object.assign({}, activeMarked);
			currentTargetId = activeMarked.targetId;
			const cached2 = this.frameCache.get(currentTargetId);
			if (cached2) currentSpace.thumbnail = cached2;
		}
	}
	this.currentActiveId = currentTargetId;
	const metaLine = currentSpace ? joinMeta(formatSpaceMeta({
		row: currentSpace,
		owner: self.owners.get(currentTargetId) || null
	}, Date.now(), wt)) : "";
	this.wiringStale = currentTargetId != null && this.liveImgTargetId !== currentTargetId;
	const showLogin = hasPage && !captchaHit && !this.dismissedGuides.login;
	const captchaKind = captchaHit && !this.dismissedGuides.captcha ? captchaHit.humanCheck.kind || "captcha" : null;
	if (this.pickControl.isEnabled() && currentTargetId !== this._pickTargetId) this.togglePick();
	this.store.update(function(s) {
		s.spaces = self.lastList;
		s.pinned = self.pinned;
		s.selectedTabId = self.selectedTabId;
		s.currentTargetId = currentTargetId;
		s.currentSpace = currentSpace;
		s.liveCount = self.liveCount;
		s.busy = self.lastSawActive;
		s.showLoginGuide = showLogin;
		s.captchaKind = captchaKind;
		s.historyOpen = self.historyOpen;
		s.zoomHint = self._zoomHint;
		s.wiringStale = self.wiringStale;
		s.backend = self.backend;
		s.streamState = self.streamState;
		s.streamMessage = self.streamMessage;
		s.streamGeneration = self.streamGeneration;
		s.streamMime = self.streamMime;
		s.engineUnsupported = self.engineUnsupported;
		s.pick = self._pick;
		s.pickMessage = self._pickMessage;
		s.link = self.link;
		s.trackAll = self.trackAll;
		s.agentActiveId = self.agentActiveId;
		s.spaceMeta = metaLine;
	});
	this._syncWatch(currentTargetId);
	if (this.overlayControl) this.overlayControl.sync(currentTargetId || null, !!(this.link && this.link.kind === "cdp"));
};
LivePreviewController.prototype.start = function() {
	document.addEventListener("visibilitychange", this.onDocumentVisibility);
	const self = this;
	fetch(TRACKING_ROUTE, { cache: "no-store" }).then(function(res) {
		return res.json().catch(function() {
			return null;
		});
	}).then(function(data) {
		if (data && typeof data.all === "boolean") {
			self.trackAll = data.all;
			self._recompute();
		}
		self.multiSessionWatch = data ? data.multiSessionWatch !== false : true;
		self._recompute();
	}).catch(function() {});
	this._recompute();
	if (this.visible) {
		this.refresh();
		this.openStream();
	}
	if (!this.overlayTimer) this.overlayTimer = window.setInterval(function() {
		if (self.disposed) return;
		self.overlayControl.tick(self.currentActiveId || null, !!(self.link && self.link.kind === "cdp"));
	}, 1e3);
};
LivePreviewController.prototype.setTrackAll = function(all) {
	this.trackAll = all === true;
	this._recompute();
	setTrackAllRemote(this.trackAll);
};
LivePreviewController.prototype.togglePick = function() {
	const targetId = this.currentActiveId;
	if (this.pickControl.isEnabled()) {
		this._pickTargetId = null;
		this.pickControl.toggle(targetId);
		return;
	}
	this._pickTargetId = targetId;
	this.pickControl.toggle(targetId);
};
LivePreviewController.prototype.dispose = function() {
	this.keyboardProxy.dispose();
	this.disposed = true;
	if (this.spacesCoalescer) this.spacesCoalescer.cancel();
	try {
		this.pickControl.disable();
	} catch (e) {}
	if (this.overlayTimer) {
		window.clearInterval(this.overlayTimer);
		this.overlayTimer = null;
	}
	try {
		this.overlayControl.detach();
	} catch (e) {}
	if (this.liveFlushRaf != null) try {
		window.cancelAnimationFrame(this.liveFlushRaf);
	} catch (e) {}
	if (this.followTimer) window.clearTimeout(this.followTimer);
	if (this.reconnectFallbackTimer) window.clearTimeout(this.reconnectFallbackTimer);
	if (this._zoomHintTimer) window.clearTimeout(this._zoomHintTimer);
	document.removeEventListener("visibilitychange", this.onDocumentVisibility);
	if (this.watchRenewTimer) window.clearInterval(this.watchRenewTimer);
	if (this.watchStopTimer) window.clearTimeout(this.watchStopTimer);
	this._stopWatch(true);
	this._destroyVideo();
	this.closeStream();
};
LivePreviewController.prototype._handleDocumentVisibility = function() {
	this.documentVisible = document.visibilityState !== "hidden";
	if (this.documentVisible && this.visible) {
		this.refresh();
		if (!this.sse) this.openStream();
		this._syncWatch(this.currentActiveId);
	}
};
LivePreviewController.prototype.setVisible = function(v) {
	this.visible;
	this.visible = v;
	if (v) {
		this.refresh();
		this.openStream();
		this._syncWatch(this.currentActiveId);
	} else {
		this.closeStream();
		this._stopWatch(false);
		this._destroyVideo();
	}
};
LivePreviewController.prototype._requestWatch = function(route, body) {
	if (this.watchRequest) return null;
	const self = this;
	this.watchRequest = postJson(route, body).finally(function() {
		self.watchRequest = null;
	});
	return this.watchRequest;
};
LivePreviewController.prototype._applyCaptureStatus = function(status) {
	if (!status || typeof status !== "object") return;
	if (Number.isFinite(status.generation) && status.generation < this.streamGeneration) return;
	if (status.generation === this.streamGeneration && this.streamState === "streaming" && status.state === "starting") return;
	const nextBackend = status.backend || this.backend;
	const nextGeneration = status.generation ?? this.streamGeneration;
	const nextState = status.state || this.streamState;
	const generationChanged = this.streamGeneration !== nextGeneration;
	this.backend = nextBackend;
	this.streamState = nextState;
	this.streamMessage = status.message || status.code || "";
	this.streamGeneration = nextGeneration;
	this.streamMime = status.mime || this.streamMime;
	this.engineUnsupported = status.engineUnsupported === true;
	if (generationChanged || this.backend !== "ffmpeg") this._destroyVideo();
	this._recompute();
};
LivePreviewController.prototype._syncWatch = function(targetId) {
	if (this.disposed || !this.visible || !targetId) return;
	const self = this;
	if (this.watchStopTimer) {
		window.clearTimeout(this.watchStopTimer);
		this.watchStopTimer = null;
	}
	const route = this.watchStarted ? WATCH_SWITCH_ROUTE : WATCH_START_ROUTE;
	if (this.watchStarted && this.watchTargetId === targetId) return;
	const body = {
		clientId: this.clientId,
		targetId,
		...this.sessionId ? { sessionId: this.sessionId } : {}
	};
	const request = this._requestWatch(route, body);
	if (!request) {
		this.watchRequest.finally(function() {
			self._syncWatch(targetId);
		});
		return;
	}
	request.then(function(status) {
		self.watchStarted = status && status.ok !== false;
		self.watchTargetId = status && status.targetId || targetId;
		if (self.watchTargetId !== targetId) {
			self.selectedTabId = null;
			self.currentActiveId = self.watchTargetId;
		}
		self._applyCaptureStatus(status);
		if (!self.visible) self._stopWatch(true);
	}).catch(function() {});
	if (!this.watchRenewTimer) this.watchRenewTimer = window.setInterval(function() {
		if (self.visible && self.watchTargetId) {
			const renewal = self._requestWatch(WATCH_START_ROUTE, {
				clientId: self.clientId,
				targetId: self.watchTargetId
			});
			if (renewal) renewal.then(function(status) {
				self._applyCaptureStatus(status);
			}).catch(function() {});
			self._refreshHandoff();
		}
	}, 5e3);
};
LivePreviewController.prototype._stopWatch = function(immediate) {
	const self = this;
	if (this.watchRenewTimer) {
		window.clearInterval(this.watchRenewTimer);
		this.watchRenewTimer = null;
	}
	const stop = function() {
		self.watchStopTimer = null;
		self.watchStarted = false;
		self.watchTargetId = null;
		postJson(WATCH_STOP_ROUTE, { clientId: self.clientId }).catch(function() {});
	};
	if (immediate) stop();
	else {
		if (this.watchStopTimer) window.clearTimeout(this.watchStopTimer);
		this.watchStopTimer = window.setTimeout(stop, 1500);
	}
};
LivePreviewController.prototype._destroyVideo = function() {
	if (this.videoCleanup) try {
		this.videoCleanup();
	} catch (e) {}
	this.videoCleanup = null;
	this.liveVideo = null;
};
LivePreviewController.prototype.setLiveVideo = function(video, targetId) {
	this._destroyVideo();
	this.liveVideo = video;
	this.liveImg = video;
	this.liveImgTargetId = targetId;
	if (!video || this.backend !== "ffmpeg" || this.streamState !== "streaming") return;
	const self = this;
	this.videoCleanup = createMsePlayer(video, this.streamGeneration, this.streamMime, function(message) {
		self.streamState = "failed";
		self.streamMessage = message;
		self._recompute();
	});
};
LivePreviewController.prototype.setLiveImg = function(img, targetId) {
	this.liveImg = img;
	this.liveImgTargetId = targetId;
	if (img && targetId != null) {
		const cached = this.frameCache.get(targetId);
		if (cached) try {
			img.src = cached;
		} catch (e) {}
	}
};
LivePreviewController.prototype.refresh = function() {
	const self = this;
	this._refreshHandoff();
	(async function() {
		try {
			const res = await fetch(SPACES_ROUTE, { cache: "no-store" });
			if (self.disposed || !res.ok) {
				self._renderEmpty();
				return;
			}
			const data = await res.json();
			if (!data || data.ok !== true) {
				self._renderEmpty();
				return;
			}
			if (data.link) self.link = data.link;
			self._applyCaptureStatus(data.capture);
			if (data.cliFrameMode === true && Array.isArray(data.spaces)) {
				const cliActive = data.spaces.find(function(s) {
					return s && (s.targetId === data.cliFrameTargetId || s.active === true);
				}) || data.spaces[0];
				if (cliActive) self.frameCache.set(cliActive.targetId || CLI_FRAME_TARGET_ID, CLI_FRAME_ROUTE + "?targetId=" + encodeURIComponent(String(cliActive.targetId || "")) + "&t=" + (cliActive.lastActive || Date.now()));
				self._processSpaces(data.spaces);
				return;
			}
			self._processSpaces(data.spaces);
		} catch (e) {
			self._renderEmpty();
		}
	})();
};
LivePreviewController.prototype._refreshHandoff = function() {
	const self = this;
	if (this.disposed) return;
	postJson(HANDOFF_ROUTE, { op: "status" }).then(function(payload) {
		if (self.disposed) return;
		const lease = payload && payload.lease ? payload.lease : payload && payload.ok === false ? null : void 0;
		if (lease === void 0) return;
		self._setHandoff(lease, false);
	}).catch(function() {});
};
LivePreviewController.prototype.requestHandoff = function(op) {
	const self = this;
	return postJson(HANDOFF_ROUTE, { op }).then(function(payload) {
		if (self.disposed) return null;
		if (payload && payload.lease) self._setHandoff(payload.lease, true);
		return payload;
	}).catch(function() {
		return null;
	});
};
LivePreviewController.prototype._setHandoff = function(lease, force) {
	const prev = this.handoff || null;
	const prevActive = handoffBarModel(prev).active;
	const nextActive = handoffBarModel(lease).active;
	const prevSecs = handoffBarModel(prev).detailParams.n;
	const nextSecs = handoffBarModel(lease).detailParams.n;
	this.handoff = lease;
	if (!force && prevActive === nextActive && prevSecs === nextSecs && prev && prev.owner === lease.owner) return;
	this.store.update(function(s) {
		s.handoff = lease;
	});
};
LivePreviewController.prototype._renderEmpty = function() {
	if (this.lastList.length === 0) this._processSpaces([]);
};
LivePreviewController.prototype._processSpaces = function(spaces) {
	if (this.disposed) return;
	const incoming = truncateLastActive(Array.isArray(spaces) ? spaces : []);
	const liveAll = new Set(incoming.map(function(s) {
		return s && s.targetId;
	}));
	const own = this.owners;
	own.forEach(function(_, id) {
		if (!liveAll.has(id)) own.delete(id);
	});
	this.lastList = this.trackAll ? incoming : incoming.filter(function(s) {
		return s && s.active === true;
	}).slice(0, 1);
	if (this.lastList.length === 0 && incoming.length === 1) this.lastList = incoming.slice(0, 1);
	for (let i = 0; i < this.lastList.length; i++) {
		const s = this.lastList[i];
		const prev = this.pageMeta.get(s.targetId) || { targetId: s.targetId };
		const meta = {
			url: s.url,
			title: s.title,
			targetId: s.targetId
		};
		if (Number.isFinite(s.viewportW)) meta.vw = s.viewportW;
		else if (prev.vw !== void 0) meta.vw = prev.vw;
		if (Number.isFinite(s.viewportH)) meta.vh = s.viewportH;
		else if (prev.vh !== void 0) meta.vh = prev.vh;
		this.pageMeta.set(s.targetId, meta);
	}
	const liveIds = new Set(this.lastList.map(function(s) {
		return s.targetId;
	}));
	const pm = this.pageMeta;
	pm.forEach(function(_, id) {
		if (!liveIds.has(id)) pm.delete(id);
	});
	const fc = this.frameCache;
	fc.forEach(function(_, id) {
		if (!liveIds.has(id)) fc.delete(id);
	});
	const activeMarked = this.lastList.find(function(s) {
		return s.active === true;
	});
	if (activeMarked) this.agentActiveId = activeMarked.targetId;
	this.sessionTargetId = this.sessionId && this.multiSessionWatch ? (this.lastList.find(function(s) {
		return s.activeSource === "focus-session";
	}) || null)?.targetId ?? null : null;
	this.liveCount = this.lastList.length;
	const focusRec = this.owners.get(this.agentActiveId || "");
	const phase = sessionPhase({
		sessionId: this.sessionId || null,
		focusSessionId: focusRec && focusRec.sessionId || null,
		handoffOwner: this.handoff && this.handoff.owner || lastLeaseOwner
	});
	this.phase = phase;
	this.lastSawActive = phase === "acting";
	this._recompute();
};
/**
* M5/M6 — 记下「谁在驱动这个 tab」（焦点事件累积）。
*
* focus 每次工具调用都会推一条（高频），所以同值不重算：一次白重渲染的
* 代价在这里被幂等写入吃掉（R6）。
*/
LivePreviewController.prototype._noteFocus = function(f) {
	let changed = false;
	if (!f || typeof f.targetId !== "string") {
		if (this.owners.size > 0) {
			this.owners.clear();
			changed = true;
		}
	} else {
		const next = {
			source: typeof f.source === "string" ? f.source : void 0,
			sessionId: typeof f.sessionId === "string" ? f.sessionId : void 0
		};
		const prev = this.owners.get(f.targetId);
		if (!prev || prev.source !== next.source || prev.sessionId !== next.sessionId) {
			this.owners.set(f.targetId, next);
			changed = true;
		}
	}
	if (changed) this._recompute();
};
LivePreviewController.prototype.openStream = function() {
	if (this.disposed || !this.visible) return;
	this.closeStream();
	const self = this;
	if (this.spacesCoalescer) this.spacesCoalescer.cancel();
	this.spacesCoalescer = createSpacesCoalescer(function(list) {
		self._processSpaces(list);
	}, 300);
	fetch(WATCH_STATUS_ROUTE, { cache: "no-store" }).then(function(res) {
		return res.ok ? res.json() : null;
	}).then(function(status) {
		self._applyCaptureStatus(status);
	}).catch(function() {});
	try {
		this.sse = new EventSource(bcdpRoute("/api/bcdp/stream"));
	} catch (e) {
		return;
	}
	this.sse.addEventListener("frame", function(ev) {
		try {
			const m = JSON.parse(ev.data);
			if (!m || !m.targetId || !m.data) return;
			if (Number.isFinite(m.vw) && Number.isFinite(m.vh)) {
				const cur = self.pageMeta.get(m.targetId) || { targetId: m.targetId };
				self.pageMeta.set(m.targetId, Object.assign({}, cur, {
					vw: m.vw,
					vh: m.vh
				}));
			}
			self.applyFrame(m.targetId, "data:image/" + (m.fmt === "png" ? "png" : "jpeg") + ";base64," + m.data, m.vw, m.vh);
		} catch (e) {}
	});
	this.sse.addEventListener("spaces", function(ev) {
		if (self.disposed) return;
		try {
			const list = JSON.parse(ev.data);
			if (Array.isArray(list)) if (self.spacesCoalescer) self.spacesCoalescer.push(list);
			else self._processSpaces(list);
		} catch (e) {}
	});
	this.sse.addEventListener("focus", function(ev) {
		if (self.disposed) return;
		try {
			self._noteFocus(JSON.parse(ev.data));
		} catch (e) {}
	});
	this.sse.addEventListener("tool-call", function(ev) {
		if (self.disposed) return;
		try {
			const m = JSON.parse(ev.data);
			const label = m && m.label;
			if (!label || typeof label.zh !== "string" && typeof label.en !== "string") return;
			self._actionLabel = label;
			self.store.update(function(st) {
				st.actionLabel = label;
			});
			if (self._actionTimer) clearTimeout(self._actionTimer);
			self._actionTimer = setTimeout(function() {
				self._actionTimer = null;
				self._actionLabel = null;
				try {
					self.store.update(function(st) {
						st.actionLabel = null;
					});
				} catch (e) {}
			}, 4e3);
		} catch (e) {}
	});
	this.sse.addEventListener("capture-status", function(ev) {
		try {
			self._applyCaptureStatus(JSON.parse(ev.data));
		} catch (e) {}
	});
	this.sse.onerror = function() {
		if (self.reconnectFallbackTimer) return;
		self.reconnectFallbackTimer = window.setTimeout(function() {
			self.reconnectFallbackTimer = null;
			if (self.disposed || !self.visible) return;
			self.refresh();
		}, 1500);
	};
};
LivePreviewController.prototype.closeStream = function() {
	try {
		if (this.sse) this.sse.close();
	} catch (e) {}
	this.sse = null;
};
LivePreviewController.prototype.applyFrame = function(targetId, dataUrl, vw, vh) {
	if (this.disposed) return;
	this.frameCache.delete(targetId);
	this.frameCache.set(targetId, dataUrl);
	const MAX_CACHED_FRAMES = 12;
	if (this.frameCache.size > MAX_CACHED_FRAMES) {
		const self = this;
		this.frameCache.forEach(function(_, id) {
			if (self.frameCache.size <= MAX_CACHED_FRAMES) return;
			if (id === targetId || id === self.liveImgTargetId) return;
			self.frameCache.delete(id);
		});
	}
	if (Number.isFinite(vw) && Number.isFinite(vh)) {
		const cur = this.pageMeta.get(targetId) || { targetId };
		this.pageMeta.set(targetId, Object.assign({}, cur, {
			vw,
			vh
		}));
	}
	if (this.liveImg && this.liveImgTargetId === targetId) {
		const self2 = this;
		this.pendingLiveFrame = dataUrl;
		if (!this.liveFlushRaf && !this.disposed) this.liveFlushRaf = window.requestAnimationFrame(function() {
			self2.liveFlushRaf = null;
			if (self2.disposed || !self2.liveImg || self2.pendingLiveFrame == null) return;
			const frame = self2.pendingLiveFrame;
			const apply$1 = function() {
				if (self2.disposed || !self2.liveImg) return;
				try {
					self2.liveImg.src = frame;
				} catch (e) {}
				if (self2.pendingLiveFrame === frame) self2.pendingLiveFrame = null;
			};
			const probe = new window.Image();
			probe.src = frame;
			if (typeof probe.decode === "function") probe.decode().then(apply$1, apply$1);
			else apply$1();
		});
		return;
	}
	if (!this.pinned && this.selectedTabId === null && targetId === this.agentActiveId) {
		const now = Date.now();
		if (now - this.lastFrameAt >= FRAME_FOLLOW_MIN_MS) {
			this.lastFrameAt = now;
			if (this.followTimer) window.clearTimeout(this.followTimer);
			const self3 = this;
			this.followTimer = window.setTimeout(function() {
				if (self3.disposed || self3.pinned || self3.selectedTabId !== null) return;
				if (self3.liveImg && self3.liveImgTargetId === targetId) return;
				if (!self3.pageMeta.get(targetId)) return;
				self3.currentActiveId = targetId;
				self3._recompute();
			}, 0);
		}
	}
};
LivePreviewController.prototype.sendInput = function(targetId, type, params) {
	if (!!!targetId || this.disposed || type !== "mouseReleased" && type !== "keyUp" && !this.visible) return;
	const self = this;
	fetch(INPUT_ROUTE, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(Object.assign({
			targetId,
			type
		}, params))
	}).then(function(res) {
		if (res.status === 409) {
			self.liveImgTargetId = null;
			self._pointerState = null;
			self.refresh();
		}
	}).catch(function() {});
};
LivePreviewController.prototype.browserXY = function(e) {
	if (this.liveImgTargetId == null || !this.liveImg) return null;
	const m = this.pageMeta.get(this.liveImgTargetId);
	const vw = m && m.vw, vh = m && m.vh;
	if (!Number.isFinite(vw) || !Number.isFinite(vh)) return null;
	const img = this.liveImg;
	const rect = img.getBoundingClientRect();
	const natW = img.naturalWidth || img.videoWidth || rect.width;
	const natH = img.naturalHeight || img.videoHeight || rect.height;
	if (!natW || !natH) return null;
	const scale = Math.min(rect.width / natW, rect.height / natH);
	const contentW = natW * scale;
	const contentH = natH * scale;
	const ox = (rect.width - contentW) / 2;
	const oy = (rect.height - contentH) / 2;
	const rx = e.clientX - rect.left - ox;
	const ry = e.clientY - rect.top - oy;
	return {
		x: rx / contentW * vw,
		y: ry / contentH * vh
	};
};
LivePreviewController.prototype.pinTo = function(space) {
	if (this.disposed) return;
	this.pinned = space;
	this.selectedTabId = null;
	this._recompute();
};
LivePreviewController.prototype.unpin = function() {
	this.pinned = null;
	this._recompute();
};
LivePreviewController.prototype.selectTab = function(targetId) {
	if (targetId !== this.currentActiveId) switchTabRemote(targetId);
	if (this.selectedTabId === targetId) {
		this.selectedTabId = null;
		this.pinned = null;
	} else {
		this.selectedTabId = targetId;
		this.pinned = null;
	}
	this._recompute();
	this._syncWatch(this.selectedTabId || this.currentActiveId);
};
LivePreviewController.prototype.closeTab = function(targetId) {
	const self = this;
	(async function() {
		try {
			await fetch(EGO_CLOSE_ROUTE, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ targetId })
			});
		} catch (e) {}
		if (self.selectedTabId === targetId) {
			self.selectedTabId = null;
			self.pinned = null;
		}
		self.refresh();
	})();
};
LivePreviewController.prototype.toggleHistory = function() {
	this.historyOpen = !this.historyOpen;
	this._recompute();
};
LivePreviewController.prototype.dismissGuide = function(which) {
	this.dismissedGuides[which] = true;
	this._recompute();
};
LivePreviewController.prototype.flushLogin = function() {
	return (async function() {
		return (await fetch(FLUSH_ROUTE, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}"
		})).json();
	})();
};
LivePreviewController.prototype._showHint = function(txt) {
	this._zoomHint = txt;
	this._recompute();
	if (this._zoomHintTimer) window.clearTimeout(this._zoomHintTimer);
	const self = this;
	this._zoomHintTimer = window.setTimeout(function() {
		self._zoomHint = null;
		self._recompute();
	}, 2e3);
};
LivePreviewController.prototype.noteWired = function() {
	if (!this.wiringStale) return;
	this.wiringStale = false;
	if (this._wiredRecomputeQueued) return;
	this._wiredRecomputeQueued = true;
	const self = this;
	Promise.resolve().then(function() {
		self._wiredRecomputeQueued = false;
		if (!self.disposed) self._recompute();
	});
};
LivePreviewController.prototype.noteViewport = function(targetId, width, height) {
	if (targetId == null) return;
	if (!Number.isFinite(width) || !Number.isFinite(height)) return;
	if (width <= 0 || height <= 0) return;
	const meta = this.pageMeta.get(targetId) || {};
	meta.vw = width;
	meta.vh = height;
	this.pageMeta.set(targetId, meta);
};
LivePreviewController.prototype._signalUnwired = function() {
	const now = Date.now();
	if (now - this._lastUnwiredAt < 5e3) return;
	this._lastUnwiredAt = now;
	try {
		console.warn("[dsh-browser-cdp] live view not wired (liveImgTargetId=" + this.liveImgTargetId + ", current=" + this.currentActiveId + ") — input dropped");
	} catch (e) {}
	this._showHint(wt("hintNotCaptured"));
};
LivePreviewController.prototype._applyZoom = function() {
	if (!this.liveImg) return;
	this.liveImg.style.transformOrigin = "0 0";
	this.liveImg.style.transform = "translate(" + this.zoomState.tx + "px," + this.zoomState.ty + "px) scale(" + this.zoomState.scale + ")";
};
LivePreviewController.prototype.resetZoom = function() {
	this.zoomState = {
		scale: 1,
		tx: 0,
		ty: 0
	};
	this._applyZoom();
	this._showHint(wt("hintReset"));
};
LivePreviewController.prototype.handleWheel = function(e) {
	e.preventDefault();
	e.stopPropagation();
	if (e.ctrlKey || e.metaKey) {
		if (!this.liveImg) return;
		const rect = this.liveImg.getBoundingClientRect();
		const mx = e.clientX - rect.left, my = e.clientY - rect.top;
		const next = Math.min(8, Math.max(1, this.zoomState.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
		if (next <= 1) {
			this.resetZoom();
			return;
		}
		this.zoomState.tx = mx - (mx - this.zoomState.tx) * (next / this.zoomState.scale);
		this.zoomState.ty = my - (my - this.zoomState.ty) * (next / this.zoomState.scale);
		this.zoomState.scale = next;
		this._applyZoom();
		this._showHint(wt("hintPan"));
		return;
	}
	const p = this.browserXY(e);
	if (p && this.liveImgTargetId) this.sendInput(this.liveImgTargetId, "mouseWheel", {
		x: p.x,
		y: p.y,
		deltaX: e.deltaX || 0,
		deltaY: e.deltaY || (e.deltaMode === 1 ? 40 : e.deltaY || 100)
	});
	else this._signalUnwired();
};
LivePreviewController.prototype.handlePointerDown = function(e) {
	if (e.button !== 0) return;
	if (this.pickControl.isEnabled()) {
		const pp = this.browserXY(e);
		if (pp) this.pickControl.clickAt(pp.x, pp.y, this.liveImgTargetId);
		return;
	}
	this._pointerState = {
		viewPanning: false,
		browserDrag: false,
		sx: e.clientX,
		sy: e.clientY,
		stx: this.zoomState.tx,
		sty: this.zoomState.ty,
		lastDragPos: null,
		downButtons: 0,
		targetId: this.liveImgTargetId
	};
	try {
		e.currentTarget.setPointerCapture(e.pointerId);
	} catch (err) {}
	if (e.ctrlKey || e.metaKey) {
		this._pointerState.viewPanning = true;
		e.currentTarget.style.cursor = "grabbing";
		this._showHint(wt("hintScroll"));
		return;
	}
	this._pointerState.browserDrag = true;
	this.keyboardProxy.focusAt(e, this._pointerState.targetId);
	this._pointerState.downButtons = 1;
	const p = this.browserXY(e);
	if (p) {
		this._pointerState.lastDragPos = p;
		this.sendInput(this._pointerState.targetId, "mousePressed", {
			x: p.x,
			y: p.y,
			button: "left",
			buttons: 1,
			clickCount: 1
		});
	} else this._signalUnwired();
};
LivePreviewController.prototype.handlePointerMove = function(e) {
	if (!this._pointerState) {
		const p = this.browserXY(e);
		if (p) this.sendInput(this.liveImgTargetId, "mouseMoved", {
			x: p.x,
			y: p.y,
			buttons: 0
		});
		return;
	}
	if (this._pointerState.viewPanning) {
		this.zoomState.tx = this._pointerState.stx + (e.clientX - this._pointerState.sx);
		this.zoomState.ty = this._pointerState.sty + (e.clientY - this._pointerState.sy);
		this._applyZoom();
		return;
	}
	if (this._pointerState.browserDrag) {
		const p2 = this.browserXY(e);
		if (p2) {
			this.sendInput(this._pointerState.targetId, "mouseMoved", {
				x: p2.x,
				y: p2.y,
				buttons: this._pointerState.downButtons
			});
			this._pointerState.lastDragPos = p2;
		}
	}
};
LivePreviewController.prototype.handlePointerUp = function(e) {
	if (!this._pointerState) return;
	if (this._pointerState.viewPanning) {
		if (e.currentTarget) e.currentTarget.style.cursor = "grab";
	}
	if (this._pointerState.browserDrag) {
		if (this._pointerState.lastDragPos && this._pointerState.targetId) this.sendInput(this._pointerState.targetId, "mouseReleased", {
			x: this._pointerState.lastDragPos.x,
			y: this._pointerState.lastDragPos.y,
			button: "left",
			buttons: 0,
			clickCount: 1
		});
	}
	if (e.currentTarget) e.currentTarget.style.cursor = "grab";
	this._pointerState = null;
};
LivePreviewController.prototype.handleDoubleClick = function(e) {
	e.preventDefault();
	this.resetZoom();
};
function EgoBrowserTab(props) {
	const visible = props.visible;
	const ctx = props.ctx;
	const scope = props.scope || {};
	const sessionScopeId = typeof scope.sessionId === "string" && scope.sessionId !== "" ? scope.sessionId : void 0;
	const controllerRef = React.useRef(null);
	if (controllerRef.current === null) controllerRef.current = new LivePreviewController(ctx, sessionScopeId);
	const controller = controllerRef.current;
	const useSnapshotRef = React.useRef(null);
	if (useSnapshotRef.current === null) useSnapshotRef.current = bindSnapshotSelector(controller.store);
	const state = useSnapshotRef.current(function(s) {
		return s;
	});
	const imgRef = React.useRef(null);
	const videoRef = React.useRef(null);
	const stageRef = React.useRef(null);
	const sizeSyncRef = React.useRef(null);
	if (sizeSyncRef.current === null) {
		sizeSyncRef.current = createWindowSizeSync();
		sizeSyncRef.current.setEnabled(sizeSyncStored());
	}
	const sizeSync = sizeSyncRef.current;
	const sizeSyncState = React.useState(sizeSync.isEnabled());
	const sizeSyncOn = sizeSyncState[0];
	const setSizeSyncOn = sizeSyncState[1];
	const presetState = React.useState(false);
	const presetOpen = presetState[0];
	const setPresetOpen = presetState[1];
	const noticeState = React.useState("");
	const sizeNotice = noticeState[0];
	const setSizeNotice = noticeState[1];
	const noteSizeResult = function(status, parsed) {
		if (status === 400 || status === 404) setSizeNotice(wt("sizeApiOutdated"));
		else if (parsed && parsed.ok === true) setSizeNotice("");
	};
	const noteViewport = function(targetId, parsed) {
		if (parsed && parsed.ok === true && parsed.viewport) controller.noteViewport(targetId, parsed.viewport.width, parsed.viewport.height);
	};
	const applyPreset = function(ratio) {
		setPresetOpen(false);
		const targetId = state.currentTargetId;
		panelWindowSize({ aspect: ratio }).then(function(parsed) {
			noteSizeResult(200, parsed);
			noteViewport(targetId, parsed);
			if (parsed && parsed.ok === true) controller.refresh();
		}).catch(function() {
			setSizeNotice(wt("actionFailed"));
		});
	};
	const openUrlInPanel = function() {
		const current = state.currentSpace;
		const entered = window.prompt(wt("openUrlPrompt"), current && current.url || "https://");
		if (entered === null) return;
		const url = normalizeUrlInput(entered);
		if (url === "") return;
		const targetId = state.currentTargetId;
		setSizeNotice("");
		panelNavigate(url, false).then(function(parsed) {
			if (parsed && parsed.ok === true) {
				setSizeNotice("");
				noteViewport(targetId, parsed);
				controller.refresh();
			} else setSizeNotice(parsed && parsed.error || wt("actionFailed"));
		}).catch(function() {
			setSizeNotice(wt("actionFailed"));
		});
	};
	const reloadPage = function() {
		setSizeNotice("");
		panelNavigate("", true).then(function(parsed) {
			if (parsed && parsed.ok === true) {
				setSizeNotice("");
				controller.refresh();
			} else setSizeNotice(parsed && parsed.error || wt("actionFailed"));
		}).catch(function() {
			setSizeNotice(wt("actionFailed"));
		});
	};
	const maximizeWindow = function() {
		const targetId = state.currentTargetId;
		setSizeNotice("");
		panelWindowSize({ maximize: true }).then(function(parsed) {
			noteSizeResult(200, parsed);
			noteViewport(targetId, parsed);
			if (parsed && parsed.ok === true) controller.refresh();
			else setSizeNotice(parsed && parsed.error || wt("actionFailed"));
		}).catch(function() {
			setSizeNotice(wt("actionFailed"));
		});
	};
	React.useEffect(function() {
		if (!presetOpen) return;
		return function() {};
	}, [presetOpen]);
	const beginResize = function(axis) {
		return function(event) {
			event.preventDefault();
			event.stopPropagation();
			const startX = event.clientX;
			const startY = event.clientY;
			let sentX = 0;
			let sentY = 0;
			let lastAt = 0;
			let inFlight = false;
			const targetId = state.currentTargetId;
			const sendStep = function(stepX, stepY) {
				const payload = {};
				if (Math.abs(stepX) >= 1) payload.delta = Math.round(stepX);
				if (Math.abs(stepY) >= 1) payload.dy = Math.round(stepY);
				if (payload.delta === void 0 && payload.dy === void 0) return;
				panelWindowSize(payload).then(function(parsed) {
					noteSizeResult(200, parsed);
					noteViewport(targetId, parsed);
				}).catch(function() {
					return null;
				}).then(function() {
					inFlight = false;
				});
			};
			const onMove = function(ev) {
				const dxTotal = axis === "y" ? 0 : ev.clientX - startX;
				const dyTotal = axis === "x" ? 0 : ev.clientY - startY;
				const stepX = dxTotal - sentX;
				const stepY = dyTotal - sentY;
				if (Math.abs(stepX) < 3 && Math.abs(stepY) < 3) return;
				const now = Date.now();
				if (inFlight || now - lastAt < 120) return;
				inFlight = true;
				lastAt = now;
				sentX = dxTotal;
				sentY = dyTotal;
				sendStep(stepX, stepY);
			};
			const onUp = function() {
				document.removeEventListener("pointermove", onMove);
				document.removeEventListener("pointerup", onUp);
				document.removeEventListener("pointercancel", onUp);
			};
			document.addEventListener("pointermove", onMove);
			document.addEventListener("pointerup", onUp);
			document.addEventListener("pointercancel", onUp);
		};
	};
	const bindLiveImg = function(el) {
		imgRef.current = el;
		if (el && state.currentTargetId != null && (controller.liveImg !== el || controller.liveImgTargetId !== state.currentTargetId)) {
			controller.setLiveImg(el, state.currentTargetId);
			controller.noteWired();
		}
		if (sizeSyncOn) sizeSync.attach(stageRef.current || el);
	};
	const bindLiveVideo = function(el) {
		videoRef.current = el;
		if (el && state.currentTargetId != null && (controller.liveImg !== el || controller.liveImgTargetId !== state.currentTargetId)) {
			controller.setLiveVideo(el, state.currentTargetId);
			controller.noteWired();
		}
		if (sizeSyncOn) sizeSync.attach(stageRef.current || el);
	};
	React.useEffect(function() {
		controller.start();
		return function() {
			controller.dispose();
		};
	}, [controller]);
	React.useEffect(function() {
		controller.setVisible(visible);
	}, [visible, controller]);
	React.useEffect(function() {
		if (!visible) sizeSync.attach(null);
		else if (sizeSyncOn) sizeSync.attach(stageRef.current || imgRef.current || videoRef.current);
	}, [
		visible,
		sizeSyncOn,
		sizeSync,
		state.currentTargetId,
		state.backend
	]);
	React.useEffect(function() {
		return function() {
			sizeSync.dispose();
		};
	}, [sizeSync]);
	React.useEffect(function() {
		if (imgRef.current && state.currentTargetId != null) controller.setLiveImg(imgRef.current, state.currentTargetId);
		if (videoRef.current && state.currentTargetId != null) controller.setLiveVideo(videoRef.current, state.currentTargetId);
	}, [
		state.currentTargetId,
		state.backend,
		state.streamGeneration,
		state.streamState,
		controller
	]);
	React.useEffect(function() {
		const img = imgRef.current || videoRef.current;
		if (!img) return;
		const handler = function(e) {
			controller.handleWheel(e);
		};
		img.addEventListener("wheel", handler, { passive: false });
		return function() {
			img.removeEventListener("wheel", handler);
		};
	}, [
		controller,
		state.currentTargetId,
		state.backend,
		state.streamGeneration
	]);
	const h = React.createElement;
	const icon = function(svg) {
		return h("span", {
			style: {
				display: "inline-flex",
				alignItems: "center"
			},
			dangerouslySetInnerHTML: { __html: svg }
		});
	};
	const header = h("div", { className: "dsh-ego-side-head" }, h("span", { className: "dsh-ego-side-title" }, h("span", { dangerouslySetInnerHTML: { __html: ICON_GLOBE } }), h("span", { style: { marginLeft: "5px" } }, state.busy ? wt("titleLive") : wt("title")), h("span", { style: {
		marginLeft: "6px",
		fontSize: "9.5px",
		opacity: ".5",
		flexShrink: "0"
	} }, "v" + CLIENT_BUILD), state.actionLabel ? h("span", {
		style: {
			marginLeft: "8px",
			flexShrink: "0",
			display: "inline-flex",
			alignItems: "center",
			gap: "5px",
			padding: "2px 8px",
			borderRadius: "999px",
			fontSize: "10.5px",
			background: "rgba(77,107,254,.14)",
			color: "var(--dsw-alias-label-primary, #4d6bfe)",
			border: "1px solid rgba(77,107,254,.32)"
		},
		title: "DSH · " + pickActionLabel(state.actionLabel)
	}, h("span", { style: {
		width: "5px",
		height: "5px",
		borderRadius: "50%",
		background: "#4d6bfe",
		display: "inline-block"
	} }), "DSH · " + pickActionLabel(state.actionLabel)) : null), h("button", {
		className: "dsh-ego-side-iconbtn" + (state.busy ? " spinning" : ""),
		title: wt("refresh"),
		onClick: function() {
			controller.refresh();
		}
	}, h("span", { dangerouslySetInnerHTML: { __html: ICON_REFRESH } })), h("button", {
		className: "dsh-ego-side-iconbtn" + (state.historyOpen ? "" : " off"),
		title: state.historyOpen ? wt("historyHide") : wt("historyShow"),
		onClick: function() {
			controller.toggleHistory();
		}
	}, h("span", { dangerouslySetInnerHTML: { __html: ICON_CLOCK } })));
	if (state.historyOpen) {
		const sorted = state.spaces.slice().sort(function(a, b) {
			return (a.lastActive || 0) - (b.lastActive || 0);
		});
		return h("div", { className: "dsh-ego-side-root" }, header, h("div", { className: "dsh-ego-side-history" }, h("div", { className: "dsh-ego-side-historyhead" }, h("span", { dangerouslySetInnerHTML: { __html: ICON_CLOCK } }), " " + wt("history")), h("div", { className: "dsh-ego-side-historylist" }, sorted.length === 0 ? h("div", { className: "dsh-ego-side-hnone" }, wt("noHistory")) : sorted.map(function(s) {
			return h("div", {
				key: s.targetId,
				className: "dsh-ego-side-hitem" + (s.targetId === state.currentTargetId ? " active" : ""),
				onClick: function() {
					controller.pinTo(s);
					controller.toggleHistory();
				}
			}, s.thumbnail ? h("img", {
				className: "dsh-ego-side-hthumb",
				src: s.thumbnail,
				alt: ""
			}) : h("div", { className: "dsh-ego-side-hthumb" }), h("div", { className: "dsh-ego-side-hinfo" }, h("div", { className: "dsh-ego-side-htitle" }, s.title || s.url || wt("newTab")), h("div", { className: "dsh-ego-side-hurl" }, s.url || "(about:blank)"), s.targetId === state.currentTargetId ? h("div", { className: "dsh-ego-side-hactive" }, "● " + wt("current")) : null), h("button", {
				className: "dsh-ego-side-hat",
				type: "button",
				title: wt("atQuote"),
				onClick: function(ev) {
					ev.stopPropagation();
					const el = ev.currentTarget;
					if (el) el.className = "dsh-ego-side-hat busy";
					deliverTabReport(ctx, s).then(function(r) {
						if (!el) return;
						if (r && r.ok) {
							el.className = "dsh-ego-side-hat done";
							setTimeout(function() {
								el.className = "dsh-ego-side-hat";
							}, 1200);
						} else {
							el.className = "dsh-ego-side-hat err";
							setTimeout(function() {
								el.className = "dsh-ego-side-hat";
							}, 1500);
							console.warn("dsh-browser-cdp: tab anchor report failed", r && r.code);
						}
					}).catch(function() {
						if (el) el.className = "dsh-ego-side-hat";
					});
				}
			}, "@"));
		}))));
	}
	const guides = [];
	if (state.showLoginGuide) guides.push(h(EgoLoginGuide, {
		key: "login",
		controller,
		link: state.link
	}));
	if (state.captchaKind) guides.push(h(EgoCaptchaGuide, {
		key: "captcha",
		kind: state.captchaKind,
		controller,
		link: state.link
	}));
	const handoffBar = handoffBarModel(state.handoff);
	if (handoffBar.show) guides.unshift(h(EgoHandoffGuide, {
		key: "handoff",
		controller,
		bar: handoffBar
	}));
	const sideWinIds = [];
	state.spaces.forEach(function(s) {
		const id = Number(s && s.windowId) || 0;
		if (sideWinIds.indexOf(id) < 0) sideWinIds.push(id);
	});
	const sideWinLabel = function(raw) {
		if (sideWinIds.length < 2) return "";
		const idx = sideWinIds.indexOf(Number(raw) || 0);
		return idx >= 0 ? "W" + (idx + 1) : "";
	};
	const tabsEl = state.spaces.length > 0 ? h("div", {
		className: "dsh-ego-side-tabs",
		style: {
			display: "flex",
			flexWrap: "wrap",
			alignContent: "flex-start",
			overflowX: "hidden",
			overflowY: "auto",
			maxHeight: "96px",
			width: "100%",
			minWidth: "0",
			boxSizing: "border-box"
		}
	}, state.spaces.map(function(s) {
		const isActive = s.targetId === state.selectedTabId || state.selectedTabId === null && s.targetId === state.currentTargetId;
		const badge = sideWinLabel(s.windowId);
		return h("div", {
			key: s.targetId,
			className: "dsh-ego-side-tab" + (isActive ? " active" : "") + (s.active === true ? " is-live" : ""),
			title: s.url || "",
			style: {
				flex: "0 1 auto",
				minWidth: "0",
				maxWidth: "100%"
			},
			onClick: function() {
				controller.selectTab(s.targetId);
			}
		}, badge !== "" ? h("span", { className: "dsh-ego-side-tabwin" }, badge) : null, h("span", { className: "dsh-ego-side-tabdot" }), s.humanCheck && s.humanCheck.detected ? h("span", {
			className: "dsh-ego-side-tabwarn",
			title: wt("captchaTitle")
		}, wt("captchaTabBadge")) : null, h("span", {
			className: "dsh-ego-side-tabtxt",
			style: {
				maxWidth: "150px",
				overflow: "hidden",
				textOverflow: "ellipsis"
			}
		}, s.title || s.url || wt("newTab")), h("span", {
			className: "dsh-ego-side-tabclose",
			title: wt("closeTab"),
			onClick: function(e) {
				e.stopPropagation();
				controller.closeTab(s.targetId);
			}
		}, "×"));
	}), formatPageCount(state.spaces.length, wt) !== null ? h("span", { className: "dsh-ego-side-tabcount" }, formatPageCount(state.spaces.length, wt)) : null) : null;
	let body;
	const currentSpace = state.currentSpace;
	if (!currentSpace) body = h("div", { className: "dsh-ego-side-body" }, h("div", { className: "dsh-ego-side-empty" }, h("div", null, wt("noActivePages")), h("div", { style: { fontSize: "11px" } }, wt("noActiveHint"))));
	else {
		const liveImg = state.backend === "ffmpeg" ? h("video", {
			ref: bindLiveVideo,
			key: "livevideo-" + state.streamGeneration,
			className: "dsh-ego-side-liveimg",
			muted: true,
			autoPlay: true,
			playsInline: true,
			onPointerDown: function(e) {
				controller.handlePointerDown(e);
			},
			onPointerMove: function(e) {
				controller.handlePointerMove(e);
			},
			onPointerUp: function(e) {
				controller.handlePointerUp(e);
			},
			onPointerCancel: function(e) {
				controller.handlePointerUp(e);
			},
			onDoubleClick: function(e) {
				controller.handleDoubleClick(e);
			}
		}) : currentSpace.thumbnail ? h("img", {
			ref: bindLiveImg,
			key: "liveimg",
			className: "dsh-ego-side-liveimg",
			src: currentSpace.thumbnail,
			alt: "live",
			draggable: false,
			onPointerDown: function(e) {
				controller.handlePointerDown(e);
			},
			onPointerMove: function(e) {
				controller.handlePointerMove(e);
			},
			onPointerUp: function(e) {
				controller.handlePointerUp(e);
			},
			onPointerCancel: function(e) {
				controller.handlePointerUp(e);
			},
			onDoubleClick: function(e) {
				controller.handleDoubleClick(e);
			}
		}) : h("div", { className: "dsh-ego-side-liveurl" }, state.engineUnsupported ? wt("engineUnsupportedBanner") : state.streamMessage || wt("noScreenshot"));
		body = h("div", { className: "dsh-ego-side-body" }, h("div", { className: "dsh-ego-side-liveview" }, h("div", { className: "dsh-ego-side-livebadge" }, h("span", { className: "dsh-ego-side-state-dot" + (state.pinned ? " pin" : state.busy ? " busy" : "") }), h("span", { style: {
			flex: "0 1 auto",
			minWidth: 0
		} }, (state.backend === "ffmpeg" ? "FFmpeg · H.264" : "CDP") + " · " + (state.streamState === "failed" ? state.streamMessage || wt("failed") : state.streamState === "unsupported" ? wt("engineUnsupportedBanner") : state.streamState) + (state.currentTargetId ? state.wiringStale ? " · " + wt("stale") : " · " + wt("captured") : "") + (state.spaceMeta ? " · " + state.spaceMeta : "")), state.pinned ? h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			onClick: function() {
				controller.unpin();
			}
		}, wt("backToLive")) : null, h("button", {
			className: "dsh-ego-side-back" + (state.pick === "on" ? " dsh-ego-pick-on" : ""),
			type: "button",
			title: state.pick === "failed" ? state.message || wt("pickFailed") : wt("pickModeHint"),
			onClick: function() {
				controller.togglePick();
			}
		}, state.pick === "failed" ? wt("pickFailed") : state.pick === "on" ? wt("picking") : wt("pickMode")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("openExternal"),
			onClick: function() {
				const url = currentSpace.url;
				if (url && !url.startsWith("about:") && !url.startsWith("chrome://")) window.open(url, "_blank", "noopener");
			}
		}, wt("openExternal")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("raiseWindowHint"),
			onClick: function() {
				fetchBcdp("/api/bcdp/raise", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				}).then(function(r) {
					return r.json().catch(function() {
						return null;
					});
				}).catch(function() {
					return null;
				});
			}
		}, wt("raiseWindow")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("pageRefreshHint"),
			onClick: reloadPage
		}, icon(ICON_REFRESH), wt("pageRefresh")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("openUrlHint"),
			onClick: openUrlInPanel
		}, icon(ICON_LINK), wt("openUrl")), h("button", {
			className: "dsh-ego-side-back" + (state.trackAll ? " on" : ""),
			type: "button",
			title: state.trackAll ? wt("trackAllHintOn") : wt("trackAllHintOff"),
			onClick: function() {
				controller.setTrackAll(!state.trackAll);
			}
		}, icon(state.trackAll ? ICON_GRID : ICON_SQUARE), state.trackAll ? wt("trackAllOn") : wt("trackAllOff")), h("button", {
			className: "dsh-ego-side-back" + (sizeSyncOn ? " on" : ""),
			type: "button",
			title: wt("sizeSyncHint"),
			onClick: function() {
				const next = !sizeSyncOn;
				setSizeSyncOn(next);
				sizeSync.setEnabled(next);
				if (next) sizeSync.attach(stageRef.current || imgRef.current || videoRef.current);
			}
		}, icon(sizeSyncOn ? ICON_LOCK : ICON_UNLOCK), sizeSyncOn ? wt("sizeSyncOn") : wt("sizeSyncOff")), h("button", {
			className: "dsh-ego-side-back" + (presetOpen ? " on" : ""),
			type: "button",
			title: wt("sizePresetsHint"),
			onClick: function() {
				setPresetOpen(!presetOpen);
			}
		}, icon(ICON_ASPECT), wt("sizePresets")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("maximizeHint"),
			onClick: maximizeWindow
		}, icon(ICON_MAXIMIZE), wt("maximizeWindow")), h("button", {
			className: "dsh-ego-side-back",
			type: "button",
			title: wt("screenshotHint"),
			onClick: function() {
				previewScreenshot(String(state.currentTargetId || ""), currentSpace.title || currentSpace.url || wt("fsPreviewTitle"), function() {
					const c = controller.frameCache.get(String(state.currentTargetId || ""));
					return typeof c === "string" ? c : "";
				}, function() {
					setSizeNotice(wt("screenshotFailed"));
				});
			}
		}, icon(ICON_CAMERA), wt("screenshot")), presetOpen ? h("div", { className: "dsh-ego-side-presets" }, SIZE_PRESETS.map(function(preset) {
			return h("button", {
				key: preset.label,
				type: "button",
				className: "dsh-ego-side-preset-item",
				onClick: function() {
					applyPreset(preset.ratio);
				}
			}, preset.label);
		})) : null), h("div", {
			className: "dsh-ego-side-stage" + (sizeSyncOn ? " dsh-ego-size-unlocked" : "") + (state.currentTargetId != null && state.currentTargetId === state.agentActiveId ? " is-live" : ""),
			ref: stageRef
		}, liveImg, h("div", {
			className: "dsh-ego-side-resize dsh-ego-side-resize-right",
			title: wt("resizeHint"),
			onPointerDown: beginResize("x")
		}), h("div", {
			className: "dsh-ego-side-resize dsh-ego-side-resize-bottom",
			title: wt("resizeHint"),
			onPointerDown: beginResize("y")
		}), h("div", {
			className: "dsh-ego-side-resize dsh-ego-side-resize-corner",
			title: wt("resizeHint"),
			onPointerDown: beginResize("xy")
		})), h("div", { className: "dsh-ego-side-livetitle" }, currentSpace.title || currentSpace.url || wt("newTab")), h("div", { className: "dsh-ego-side-liveurl" + (state.zoomHint || sizeNotice ? " dsh-ego-side-hint" : "") }, sizeNotice || state.zoomHint || currentSpace.url || "")));
	}
	return h("div", { className: "dsh-ego-side-root" }, header, guides, tabsEl, body);
}
function EgoLoginGuide(props) {
	const controller = props.controller;
	const h = React.createElement;
	const noteState = React.useState("");
	const note = noteState[0], setNote = noteState[1];
	const savingState = React.useState(false);
	const saving = savingState[0], setSaving = savingState[1];
	const canFlush = linkFlushable(props.link);
	return h("div", { className: "dsh-ego-side-login" }, h("span", { className: "dsh-ego-side-login-txt" }, linkLoginLine(props.link)), canFlush ? h("button", {
		className: "dsh-ego-side-login-btn" + (saving ? " saving" : ""),
		type: "button",
		disabled: saving,
		onClick: function() {
			setSaving(true);
			setNote("");
			controller.flushLogin().then(function(j) {
				if (j && j.ok) setNote(wt("loginSaved", { n: j.total || "" }));
				else setNote(j && j.error ? wt("loginNotConnected") : wt("loginFailed"));
			}).catch(function() {
				setNote(wt("loginFailed"));
			}).finally(function() {
				setSaving(false);
			});
		}
	}, saving ? wt("loginSaving") : wt("loginBtn")) : null, !canFlush ? h("span", { className: "dsh-ego-side-login-note" }, wt("loginSelfPersist")) : null, note ? h("span", { className: "dsh-ego-side-login-note" }, note) : null, h("button", {
		className: "dsh-ego-side-iconbtn",
		type: "button",
		title: wt("loginDismiss"),
		onClick: function() {
			controller.dismissGuide("login");
		}
	}, "×"));
}
function EgoCaptchaGuide(props) {
	const controller = props.controller;
	const kind = props.kind;
	const h = React.createElement;
	return h("div", { className: "dsh-ego-side-captcha" }, h("span", { className: "dsh-ego-side-captcha-txt" }, h("b", null, wt("captchaTitle")), " — " + linkCaptchaLine(props.link)), h("span", { className: "dsh-ego-side-captcha-kind" }, kind), h("button", {
		className: "dsh-ego-side-iconbtn",
		type: "button",
		title: wt("captchaDismiss"),
		onClick: function() {
			controller.dismissGuide("captcha");
		}
	}, "×"));
}
function EgoHandoffGuide(props) {
	const controller = props.controller;
	const bar = props.bar;
	const h = React.createElement;
	return h("div", { className: "dsh-ego-side-handoff" + (bar.active ? " live" : "") }, h("span", { className: "dsh-ego-side-handoff-txt" }, h("b", null, wt(bar.titleKey)), bar.detailKey ? " — " + wt(bar.detailKey, bar.detailParams) : ""), (bar.buttons || []).map(function(btn) {
		return h("button", {
			key: btn.op,
			className: "dsh-ego-side-handoff-btn" + (btn.kind === "primary" ? " primary" : ""),
			type: "button",
			title: wt(handoffButtonHint(btn.op)),
			onClick: function() {
				controller.requestHandoff(btn.op);
			}
		}, wt(btn.labelKey));
	}));
}
let sidebarTabStyleEl = null;
let sidebarTabStyleRefs = 0;
function acquireSidebarTabStyle() {
	sidebarTabStyleRefs += 1;
	if (sidebarTabStyleEl === null) {
		const el = document.createElement("style");
		el.textContent = TAB_CSS;
		document.head.appendChild(el);
		sidebarTabStyleEl = el;
	}
	let released = false;
	return function releaseSidebarTabStyle() {
		if (released) return;
		released = true;
		sidebarTabStyleRefs = Math.max(0, sidebarTabStyleRefs - 1);
		if (sidebarTabStyleRefs === 0 && sidebarTabStyleEl !== null) {
			const el = sidebarTabStyleEl;
			sidebarTabStyleEl = null;
			try {
				el.remove();
			} catch (e) {}
		}
	};
}
function mountSidebarTab(ctx, betterSidebar) {
	if (!betterSidebar) return function() {};
	const releaseStyle = acquireSidebarTabStyle();
	let disposeTab;
	try {
		disposeTab = betterSidebar.registerTab({
			id: "dsh-browser-cdp:watch",
			title: function() {
				return wt("title");
			},
			description: function() {
				return wt("tabDesc");
			},
			icon: function(size) {
				const s = size || 16;
				return React.createElement("span", {
					style: {
						display: "inline-flex",
						width: s + "px",
						height: s + "px",
						alignItems: "center",
						justifyContent: "center"
					},
					dangerouslySetInnerHTML: { __html: ICON_TAB_BROWSER(s) }
				});
			},
			order: 70,
			single: true,
			component: EgoBrowserTab
		});
	} catch (e) {
		releaseStyle();
		throw e;
	}
	let probeDisposed = false;
	let baseline = null;
	const autoOpened = {};
	const openWatchTab = function(sessionId) {
		const key = sessionId || "";
		if (autoOpened[key] === true) return;
		autoOpened[key] = true;
		try {
			betterSidebar.openTab({ type: "dsh-browser-cdp:watch" }, sessionId ? { sessionId } : void 0);
		} catch (e) {}
	};
	(async function() {
		if (probeDisposed) return;
		try {
			const res = await fetch(SPACES_ROUTE, { cache: "no-store" });
			if (probeDisposed) return;
			if (!res.ok) return;
			const data = await res.json();
			if (data && typeof data.toolCallCount === "number") baseline = data.toolCallCount;
		} catch (e) {}
	})();
	let probeSse = null;
	try {
		probeSse = new EventSource(bcdpRoute("/api/bcdp/stream"));
	} catch (e) {}
	if (probeSse) probeSse.addEventListener("tool-call", function(ev) {
		if (probeDisposed) return;
		try {
			const m = JSON.parse(ev.data);
			if (!m || typeof m.count !== "number") return;
			const sid = typeof m.sessionId === "string" && m.sessionId !== "" ? m.sessionId : void 0;
			if (baseline === null) {
				baseline = m.count;
				if (m.count > 0) openWatchTab(sid);
				return;
			}
			if (m.count > baseline) openWatchTab(sid);
		} catch (e) {}
	});
	let cleaned = false;
	return function() {
		if (cleaned) return;
		cleaned = true;
		probeDisposed = true;
		try {
			if (probeSse) probeSse.close();
		} catch (e) {}
		try {
			if (typeof disposeTab === "function") disposeTab();
		} catch (e) {}
		releaseStyle();
	};
}
function escapeHtml(s) {
	return String(s).replace(/[&<>"']/g, (c) => ({
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;",
		"'": "&#39;"
	})[c]);
}
const name = "dsh-browser-cdp";

//#endregion
exports.apply = apply;
exports.inject = inject;
exports.name = name;
return module.exports; } });
//# sourceMappingURL=client.js.map