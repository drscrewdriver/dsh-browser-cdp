import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";

//#region src/dsh-home.ts
/** The directory name DSH uses under the OS home by default. */
const DSH_HOME_DIR_NAME = ".dsh";
/** Environment variable that overrides the default harness home. */
const DSH_HOME_ENV = "DSH_HOME";
/**
* Resolve the harness home: `$DSH_HOME` when it names a path, else `~/.dsh`.
*
* An empty or whitespace-only `$DSH_HOME` counts as unset, so a blank
* override never resolves the home to the working directory — the same rule
* the harness applies.
*/
function resolveDshHome(env = process.env) {
	const fromEnv = env[DSH_HOME_ENV];
	if (fromEnv !== void 0 && fromEnv.trim().length > 0) return resolve(expandHome(fromEnv));
	return join(homedir(), DSH_HOME_DIR_NAME);
}
/**
* Join path segments onto the harness home, without creating anything.
* An empty list returns the home itself.
*/
function dshHomePath(...segments) {
	return join(resolveDshHome(), ...segments);
}
/** `~` and `~/…` as the OS home, otherwise the path as written. */
function expandHome(path$1) {
	if (path$1 === "~") return homedir();
	if (path$1.startsWith("~/") || path$1.startsWith("~\\")) return join(homedir(), path$1.slice(2));
	return path$1;
}
/**
* Where this plugin caches what it downloads: `<home>/cache/dsh-browser-cdp`.
* `cacheRoot` — when a caller has one (ffmpeg's shared manager is keyed per
* root) — wins, as before.
*/
function pluginCacheRoot(cacheRoot) {
	return cacheRoot || dshHomePath("cache", "dsh-browser-cdp");
}

//#endregion
//#region src/fonts.ts
/** Normalize a dir for argv: forward slashes, no trailing slash (obscura accepts both on win32). */
function cleanDir(dir) {
	const slashed = dir.trim().replace(/\\/g, "/");
	return slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
}
/**
* Platform default font directories — EXISTING ones only.
*
* Deliberately the FULL system font tree (not a curated subset): the curated arm
* measured above kept Korean tofu because it missed malgun. An empty result means
* "this platform has no system font dir the engine can read" — the caller reports
* `unresolved` rather than pretending the flag was applied.
*/
function defaultFontDirs(input) {
	const home = cleanDir(input.env.HOME ?? input.env.USERPROFILE ?? "");
	const candidates = input.platform === "win32" ? ["C:/Windows/Fonts"] : input.platform === "darwin" ? [
		"/System/Library/Fonts",
		"/Library/Fonts",
		...home === "" ? [] : [`${home}/Library/Fonts`]
	] : [
		"/usr/share/fonts",
		"/usr/local/share/fonts",
		...home === "" ? [] : [`${home}/.local/share/fonts`, `${home}/.fonts`]
	];
	const seen = /* @__PURE__ */ new Set();
	const found = [];
	for (const candidate of candidates.map(cleanDir)) {
		if (candidate === "" || seen.has(candidate)) continue;
		seen.add(candidate);
		if (input.exists(candidate)) found.push(candidate);
	}
	return found;
}
/** Does the user's extra-args string pin `--font-dir` (both `--font-dir D` and `--font-dir=D`)? */
function hasUserFontDir(extraArgs) {
	return /(^|\s)--font-dir(=|\s|$)/.test(extraArgs ?? "");
}
/**
* Resolve the knob into a concrete plan. Pure: the caller supplies platform/env/exists.
*
* `''` and `off` both mean "pass nothing" — an explicitly cleared settings field is a
* deliberate opt-out, not "fall back to auto" (the schema default already covers the
* never-touched case).
*/
function resolveObscuraFontPlan(value, input, extraArgs) {
	const raw = (value ?? "auto").trim();
	if (hasUserFontDir(extraArgs)) return {
		value: raw,
		state: "explicit",
		dirs: [],
		fromExtraArgs: true
	};
	if (raw === "" || raw.toLowerCase() === "off") return {
		value: raw,
		state: "off",
		dirs: [],
		fromExtraArgs: false
	};
	if (raw.toLowerCase() === "auto") {
		const dirs = defaultFontDirs(input);
		return {
			value: raw,
			state: dirs.length === 0 ? "unresolved" : "auto",
			dirs,
			fromExtraArgs: false
		};
	}
	return {
		value: raw,
		state: "explicit",
		dirs: [cleanDir(raw)],
		fromExtraArgs: false
	};
}
/** Flat argv tail: `['--font-dir', dir, '--font-dir', dir2, ...]` (empty for off/unresolved/user-pinned). */
function obscuraFontArgv(plan) {
	const out = [];
	for (const dir of plan.dirs) out.push("--font-dir", dir);
	return out;
}
/**
* One doctor line. The three side notes exist because "I set it but it did not take"
* is this plugin's most common support question: `(from obscuraArgs)` says whose
* value won, `unresolved` says auto found nothing, `off` says it was on purpose.
*/
function describeObscuraFonts(plan) {
	if (plan.fromExtraArgs) return "obscura fonts: (from obscuraArgs) — user-pinned --font-dir wins, nothing injected";
	switch (plan.state) {
		case "off": return "obscura fonts: off — no --font-dir passed (CJK screenshots will be tofu)";
		case "unresolved": return "obscura fonts: unresolved (auto: no system font directory found on this platform)";
		case "explicit": return `obscura fonts: ${plan.value} (explicit; existence is not checked, obscura reports it)`;
		default: return `obscura fonts: ${plan.dirs.join(", ")} (auto)`;
	}
}

//#endregion
//#region src/cdp/port-owner.ts
/**
* Parse `netstat -ano -p tcp` output into the LISTENING binds it names.
* Row shape: `Proto  Local Address  Foreign Address  State  PID`. Only
* LISTENING rows are binds; ESTABLISHED/UDP rows, headers and malformed
* lines are ignored. Port-0 binds and non-numeric pids are skipped.
*/
function parseNetstatListeners(output) {
	const listeners = [];
	for (const rawLine of output.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line === "") continue;
		if (!/\bLISTENING\b/i.test(line)) continue;
		const cols = line.split(/\s+/);
		if (cols.length < 5) continue;
		const pid = Number(cols[cols.length - 1]);
		if (!Number.isInteger(pid) || pid <= 0) continue;
		const local = cols[cols.length - 4];
		const cut = local.lastIndexOf(":");
		if (cut < 0) continue;
		const port = Number(local.slice(cut + 1));
		if (!Number.isInteger(port) || port <= 0) continue;
		listeners.push({
			port,
			pid
		});
	}
	return listeners;
}
/**
* PID listening on `port`, win32 only (netstat lookup). Returns null on
* other platforms, when netstat is unavailable, or when nothing listens.
*/
function windowsListenerPid(port) {
	if (process.platform !== "win32") return null;
	try {
		const res = spawnSync("netstat", [
			"-ano",
			"-p",
			"tcp"
		], {
			encoding: "utf8",
			windowsHide: true,
			timeout: 5e3
		});
		if (res.status !== 0 || typeof res.stdout !== "string") return null;
		for (const listener of parseNetstatListeners(res.stdout)) if (listener.port === port) return listener.pid;
		return null;
	} catch {
		return null;
	}
}

//#endregion
//#region src/cdp/launcher.ts
const defaultIo = () => ({
	exists: (path$1) => existsSync(path$1),
	readFile: (path$1) => readFileSync(path$1, "utf8"),
	writeFile: (path$1, data) => {
		mkdirSync(join(path$1, ".."), { recursive: true });
		writeFileSync(path$1, data, "utf8");
	},
	removeFile: (path$1) => {
		try {
			rmSync(path$1);
		} catch {}
	},
	isAlive: (pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	},
	killTree: (pid) => {
		if (process.platform === "win32") {
			try {
				spawn("taskkill", [
					"/PID",
					String(pid),
					"/T",
					"/F"
				], { stdio: "ignore" });
			} catch {}
			return;
		}
		try {
			process.kill(pid, "SIGKILL");
		} catch {}
	},
	spawn: (bin, args, env) => {
		const child = spawn(bin, args, {
			detached: true,
			stdio: "ignore",
			...env === void 0 ? {} : { env: {
				...process.env,
				...env
			} }
		});
		child.unref();
		return { pid: child.pid ?? 0 };
	},
	fetchVersion: async (url) => {
		const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
		if (!res.ok) return { ok: false };
		try {
			const ws = (await res.json()).webSocketDebuggerUrl;
			if (typeof ws !== "string" || ws === "") return { ok: true };
			const tail = new URL(ws).pathname.split("/").filter(Boolean).pop();
			return {
				ok: true,
				...tail ? { instanceId: tail } : {}
			};
		} catch {
			return { ok: true };
		}
	},
	listenerPid: (port) => process.platform === "win32" ? windowsListenerPid(port) : null,
	now: () => Date.now(),
	sleep: (ms) => new Promise((resolve$1) => setTimeout(resolve$1, ms)),
	euid: () => typeof process.geteuid === "function" ? process.geteuid() : -1,
	env: () => process.env,
	makePort: async () => {
		const server = createServer();
		const port = await new Promise((resolve$1, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", () => {
				const address = server.address();
				if (address && typeof address === "object") resolve$1(address.port);
				else reject(/* @__PURE__ */ new Error("no port"));
			});
		});
		server.close();
		return port;
	}
});
/**
* Env-var-driven probe of the usual Windows install dirs — the ONE canonical
* list, consumed by both the launcher (`discoverChromeBinary`) and the
* doctor's `windowsChromeCandidates()` in index.ts, so the two can never
* drift again. Issue #19: the launcher's hardcoded list only knew 64-bit
* Edge, so a machine with just the 32-bit Edge (`Program Files (x86)`) got
* "No Chrome/Chromium/Edge binary found" while `bcdp_doctor` happily
* reported the very same binary.
*
* Issue #19 family, second pass: the same doctor-vs-launcher drift existed on
* the other two platforms — the launcher knew exactly one macOS bundle
* (Google Chrome in /Applications) and four fixed /usr/bin paths, while the
* doctor probed Chromium/Edge/Brave bundles, `~/Applications`, bare PATH
* names and /opt. The canonical darwin/posix lists now live HERE and the
* doctor delegates, so "installed" means the same thing to both again.
*/
function windowsEnvChromeCandidates(env) {
	const pf = env.ProgramFiles;
	const pfx86 = env["ProgramFiles(x86)"];
	const local = env.LOCALAPPDATA;
	const b = (p) => p ? p.replace(/\\+$/, "") : p;
	return [
		b(pf) + "\\Google\\Chrome\\Application\\chrome.exe",
		b(pfx86) + "\\Google\\Chrome\\Application\\chrome.exe",
		b(local) + "\\Google\\Chrome\\Application\\chrome.exe",
		b(pf) + "\\Microsoft\\Edge\\Application\\msedge.exe",
		b(pfx86) + "\\Microsoft\\Edge\\Application\\msedge.exe",
		b(local) + "\\Microsoft\\Edge\\Application\\msedge.exe",
		b(pfx86) + "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
		b(local) + "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"
	].filter(Boolean);
}
/** Last-resort absolute paths for machines with a mangled environment. */
const WIN32_FALLBACK_CANDIDATES = [
	"C:/Program Files/Google/Chrome/Application/chrome.exe",
	"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
	"C:/Program Files/Microsoft/Edge/Application/msedge.exe",
	"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
];
/**
* macOS Chrome-family `.app` bundles the doctor has always probed — Chrome
* on macOS is never on PATH: the binary lives inside the bundle at
* `<App>.app/Contents/MacOS/<binary>`. Canonical here so the launcher finds
* the same installs the doctor reports (issue #19 family).
*/
const DARWIN_CHROME_BUNDLES = [
	"Google Chrome.app/Contents/MacOS/Google Chrome",
	"Chromium.app/Contents/MacOS/Chromium",
	"Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
	"Brave Browser.app/Contents/MacOS/Brave Browser",
	"Tungsten Edge.app/Contents/MacOS/Tungsten Edge"
];
/** System-wide first, then per-user `/Applications` (matches the README). */
function darwinChromeCandidates(env = process.env) {
	const roots = ["/Applications"];
	if (env.HOME) roots.push(`${env.HOME}/Applications`);
	const out = [];
	for (const root of roots) for (const bundle of DARWIN_CHROME_BUNDLES) out.push(`${root}/${bundle}`);
	return out;
}
/**
* POSIX Chrome-family binaries — bare names are expanded over `PATH`
* (name-major, so `google-chrome-stable` anywhere on PATH beats `google-chrome`
* in the first dir, exactly the doctor's old walk), interleaved with the fixed
* absolute locations. Canonical here so the launcher and the doctor agree.
*/
const POSIX_CHROME_BINS = [
	"google-chrome-stable",
	"google-chrome",
	"chromium",
	"chromium-browser",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/google-chrome",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"/opt/google/chrome/google-chrome"
];
function posixChromeCandidates(env = process.env) {
	const dirs = (env.PATH ?? "").split(":").filter(Boolean);
	const out = [];
	for (const name of POSIX_CHROME_BINS) {
		if (name.includes("/")) {
			out.push(name);
			continue;
		}
		for (const dir of dirs) out.push(`${dir}/${name}`);
	}
	return out;
}
/**
* `chrome-headless-shell` 的二进制名。它**不是**另一种引擎：是 Chrome 官方的
* 无 UI 真内核（与桌面 Chrome 同源、同一套 CDP），所以不新增 `kind`，只是
* 发现链多一批候选。单独成表是为了让候选顺序保持「主浏览器优先」——装了桌面
* Chrome 的用户不该被判成 headless-shell。
*
* 安装位置（`puppeteer browsers install chrome-headless-shell` 或官方 zip 解压）：
*   - Windows: `%LOCALAPPDATA%\chrome-headless-shell\chrome-headless-shell.exe`
*   - POSIX/macOS: PATH 上的 `chrome-headless-shell`（无固定安装根，故走 PATH）
*/
const HEADLESS_SHELL_NAMES = [
	"chrome-headless-shell",
	"chrome-headless-shell.exe",
	"headless_shell",
	"headless_shell.exe"
];
/** True when `bin` is a chrome-headless-shell executable (by basename). */
function isHeadlessShellBinary(bin) {
	const name = bin.split(/[\\/]/).pop() ?? "";
	return HEADLESS_SHELL_NAMES.some((known) => known.toLowerCase() === name.toLowerCase());
}
/**
* The headless-shell part of the discovery chain, in two forms:
*   - Windows: `<LOCALAPPDATA>\chrome-headless-shell\<exe>`
*   - every platform: each PATH dir joined with each name
*
* Only executable-shaped names are expanded (`*.exe` on Windows, the bare names
* elsewhere); a PATH probe cannot resolve name → `.exe` by itself, and the
* readiness gate is the real check anyway.
*/
/** Directory read that never throws (a missing cache root is the normal case). */
function readDirSafe(dir) {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}
/**
* Order version directory names newest-first, so a machine carrying several
* downloaded kernels keeps using the one Chrome auto-updated last. Pure string
* compare would put '99.0' after '124.0' — split numeric segments instead.
*/
function compareVersionDesc(a, b) {
	const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number);
	const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pb[i] ?? -1) - (pa[i] ?? -1);
		if (d !== 0) return d;
	}
	return a.localeCompare(b);
}
function headlessShellCandidates(platform, env = process.env, listDir = readDirSafe) {
	const win = platform === "win32";
	const isExeName = (name) => win ? /\.exe$/i.test(name) : !/\.exe$/i.test(name);
	const out = [];
	if (win) {
		const local = (env.LOCALAPPDATA ?? "").replace(/\\+$/, "");
		if (local !== "") {
			for (const name of HEADLESS_SHELL_NAMES) if (isExeName(name)) out.push(`${local}\\chrome-headless-shell\\${name}`);
		}
	}
	if (platform === "darwin") {
		const home = (env.HOME ?? "").replace(/\/+$/, "");
		if (home !== "") {
			for (const name of HEADLESS_SHELL_NAMES) if (isExeName(name)) out.push(`${home}/Applications/chrome-headless-shell.app/Contents/MacOS/${name}`);
			const root = `${home}/.cache/puppeteer/chrome-headless-shell`;
			const versions = listDir(root).filter((v) => v !== "" && !v.startsWith(".")).sort(compareVersionDesc);
			for (const version of versions) for (const arch of ["arm64", "x64"]) out.push(`${root}/${version}/chrome-headless-shell-mac-${arch}/chrome-headless-shell`);
		}
	}
	const dirs = (env.PATH ?? "").split(win ? ";" : ":").map((dir) => dir.replace(/^"|"$/g, "").replace(win ? /\\+$/ : /\/+$/, "")).filter(Boolean);
	for (const name of HEADLESS_SHELL_NAMES) {
		if (!isExeName(name)) continue;
		for (const dir of dirs) out.push(win ? `${dir}\\${name}` : `${dir}/${name}`);
	}
	return out;
}
/**
* Resolve the headless-shell chain to ONE path.
*
* Deliberately separate from `discoverChromeBinary`: that chain lists the
* desktop browsers FIRST (a user's daily Chrome must not lose to the kernel by
* default), so a caller that WANTS the kernel cannot ask it. Returns '' when
* nothing matches — the caller then keeps what it would have used anyway,
* which is why installing the kernel is the only setup step.
*/
function discoverHeadlessShellBinary(platform, exists, env = process.env) {
	for (const candidate of headlessShellCandidates(platform, env)) if (exists(candidate)) return candidate;
	return "";
}
/**
* The one canonical ordered candidate list per platform, consumed by BOTH the
* launcher's `discoverChromeBinary` and the doctor's `findChromeBinary`, so
* "installed" means the same thing to both (issue #19 discipline).
*
* Order contract: desktop Chrome/Chromium/Edge/Brave first, headless-shell
* LAST. A machine that has both must keep using the browser the user actually
* browses with; headless-shell is the fallback, never the winner.
*/
function chromeCandidatesFor(platform, env = process.env) {
	return [...platform === "win32" ? [...windowsEnvChromeCandidates(env), ...WIN32_FALLBACK_CANDIDATES] : platform === "darwin" ? darwinChromeCandidates(env) : posixChromeCandidates(env), ...headlessShellCandidates(platform, env)];
}
function discoverChromeBinary(explicit, platform, exists, env = process.env) {
	if (explicit !== "") return exists(explicit) ? explicit : "";
	for (const candidate of chromeCandidatesFor(platform, env)) if (exists(candidate)) return candidate;
	return "";
}
/**
* `--proxy-bypass-list` 的取值。**必须与 `runtime/ego-linux/src/chrome.mjs:859` 逐字符一致**
* —— 两条通道（quickSearch / ego-linux）挂同一份代理时，回环与本网的绕过规则不能有两套，
* 否则同一次搜索在两条通道上一个能访问 localhost、一个不能。
*
* `<-loopback>` 是 Chromium 的「取消隐式回环绕过」语法：默认情况下回环**总是**绕过代理，
* 加上它之后才轮到后面的显式列表决定——这正是我们想要的（本地服务直连，其余走代理）。
* 单测 `launcher-proxy.test.ts` 会直接从 chrome.mjs 里抠出这串做逐字符比对。
*/
const PROXY_BYPASS_LIST = "<-loopback>;127.0.0.1;localhost;[::1];172.16.0.0/12;10.0.0.0/8;*.local";
/** 受管启动里用户**永远**不能自己塞的 flag。注意：`proxy` 形参不是解除这条，而是并行的受控通道。 */
const BLOCKED_ARGS = [
	"--user-data-dir",
	"--remote-debugging-port",
	"--remote-allow-origins",
	"--no-startup-window",
	"--proxy-server",
	"--proxy-bypass-list",
	"--headless"
];
function buildLaunchArgs(options) {
	const proxy = (options.proxy ?? "").trim();
	const userArgs = (options.chromeArgs ?? "").split(/\s+/).map((arg) => arg.trim()).filter((arg) => arg !== "").filter((arg) => !BLOCKED_ARGS.some((blocked) => arg === blocked || arg.startsWith(`${blocked}=`) || arg.startsWith(`${blocked} `)));
	const wantsNoSandbox = options.addNoSandbox === true;
	const isNoSandbox = (arg) => arg === "--no-sandbox" || arg === "--no-sandbox=true";
	const userHasNoSandbox = userArgs.some(isNoSandbox);
	let dedupedUserArgs = userArgs;
	if (userHasNoSandbox) {
		let kept = false;
		dedupedUserArgs = userArgs.filter((arg) => {
			if (!isNoSandbox(arg)) return true;
			if (kept) return false;
			kept = true;
			return true;
		});
	}
	return [
		`--remote-debugging-port=${options.port}`,
		`--user-data-dir=${options.userDataDir}`,
		"--no-first-run",
		"--no-default-browser-check",
		"--remote-allow-origins=*",
		...wantsNoSandbox && !userHasNoSandbox ? ["--no-sandbox"] : [],
		...proxy !== "" ? [`--proxy-server=${proxy}`, `--proxy-bypass-list=${PROXY_BYPASS_LIST}`] : [],
		...options.headless && options.headlessShell !== true ? ["--headless=new"] : [],
		...dedupedUserArgs
	];
}
/** Flags the user must never smuggle into a managed `lightpanda serve`. */
const LP_BLOCKED_ARGS = [
	"--host",
	"--port",
	"--address"
];
/**
* Assemble `lightpanda serve --host 127.0.0.1 --port <port>` + user args.
* No profile/headless flags exist on the serve CLI — nothing to block there.
*/
function buildServeArgs(options) {
	const tokens = (options.lightpandaArgs ?? "").split(/\s+/).map((arg) => arg.trim()).filter((arg) => arg !== "");
	const userArgs = [];
	let skipNext = false;
	for (const arg of tokens) {
		if (skipNext) {
			skipNext = false;
			continue;
		}
		const blocked = LP_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`));
		if (blocked !== void 0) {
			if (arg === blocked) skipNext = true;
			continue;
		}
		userArgs.push(arg);
	}
	return [
		"serve",
		"--host",
		"127.0.0.1",
		"--port",
		String(options.port),
		...userArgs
	];
}
/**
* win32 sentinel returned by `discoverLightpandaBinary`: Lightpanda has no
* native Windows build, so the launch argv goes through `wsl.exe --` and the
* binary lives inside the WSL2 filesystem (host `exists()` cannot see it —
* the readiness gate is the real check).
*/
const WSL_LAUNCH = "wsl";
/**
* Lightpanda discovery. unix: explicit → common install roots (the official
* installer targets `~/.local/bin`) → bare PATH name. win32: the WSL sentinel
* when `wsl.exe` exists (the serve runs inside the default distro).
*/
function discoverLightpandaBinary(explicit, platform, exists) {
	if (platform === "win32") return exists("C:/Windows/System32/wsl.exe") ? WSL_LAUNCH : "";
	if (explicit !== "") return explicit;
	const home = homedir();
	for (const candidate of [
		`/usr/local/bin/lightpanda`,
		`/usr/bin/lightpanda`,
		join(home, ".local", "bin", "lightpanda"),
		join(pluginCacheRoot(), "bin", "lightpanda")
	]) if (exists(candidate)) return candidate;
	return "lightpanda";
}
/** Spawn argv for one engine on one platform. */
function buildEngineArgv(options) {
	if (options.engine === "lightpanda" && options.platform === "win32" && options.bin === WSL_LAUNCH) return [
		"wsl.exe",
		"--",
		"lightpanda",
		...options.serveArgs
	];
	return [options.bin, ...options.serveArgs];
}
/** Env handed to a managed Lightpanda serve (telemetry opt-out; WSLENV carries it into WSL). */
function lightpandaSpawnEnv(platform) {
	const env = { LIGHTPANDA_DISABLE_TELEMETRY: "true" };
	if (platform === "win32") env.WSLENV = "LIGHTPANDA_DISABLE_TELEMETRY/u";
	return env;
}
/**
* Flags the user must never smuggle into a managed `obscura serve`.
*
* These are the flags the plugin OWNS: the port/address are how it finds the
* serve again, `--workers` is what makes the singleton semantics true (more
* than one worker means more than one browser context, and every one of them
* would be invisible to a reconnect — see findings §2.1), and `--ready-file` is
* the launch receipt the readiness poll reads.
*/
const OBSCURA_BLOCKED_ARGS = [
	"--host",
	"--port",
	"--address",
	"--workers",
	"--ready-file"
];
/**
* Obscura discovery. Explicit path wins (the user owns the binary — it is NOT
* bundled: the build carries GPL fragments, see findings §1); otherwise the
* documented Windows install roots, then a bare PATH name. The bare name is
* deliberate: `existsSync` cannot resolve PATH, and the readiness gate is the
* real check.
*/
function discoverObscuraBinary(explicit, platform, exists) {
	if (explicit !== "") return explicit;
	const home = homedir();
	const candidates = platform === "win32" ? [
		"C:/Program Files/opt/obscura-x86_64-windows-stealth/obscura.exe",
		join(process.env.LOCALAPPDATA ?? "", "obscura", "obscura.exe"),
		join(pluginCacheRoot(), "bin", "obscura.exe")
	] : [
		"/usr/local/bin/obscura",
		"/usr/bin/obscura",
		join(home, ".local", "bin", "obscura"),
		join(pluginCacheRoot(), "bin", "obscura")
	];
	for (const candidate of candidates) if (candidate !== "" && exists(candidate)) return candidate;
	return "obscura";
}
/**
* Assemble `obscura serve` argv + the user's extra args.
*
* Managed flags are stripped together with their VALUE (`--port 9223` must not
* leave a stray `9223` behind), the same rule `buildServeArgs` applies to
* Lightpanda.
*
* `--allow-private-network` is ALWAYS passed: obscura blocks loopback and
* RFC1918 by default (SSRF hardening), which would make every local test page
* and every localhost dev server unreachable through the plugin (findings R7).
*/
function buildObscuraServeArgs(options) {
	const userArgs = [];
	let skipNext = false;
	for (const arg of (options.extra ?? "").split(/\s+/).map((token) => token.trim())) {
		if (arg === "") continue;
		if (skipNext) {
			skipNext = false;
			continue;
		}
		const blocked = OBSCURA_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`));
		if (blocked !== void 0) {
			if (arg === blocked) skipNext = true;
			continue;
		}
		userArgs.push(arg);
	}
	return [
		"serve",
		"--host",
		"127.0.0.1",
		"--port",
		String(options.port),
		"--workers",
		"1",
		"--allow-private-network",
		...options.stealth === false ? [] : ["--stealth"],
		"--storage-dir",
		options.storageDir,
		...options.readyFile === void 0 || options.readyFile === "" ? [] : ["--ready-file", options.readyFile],
		...obscuraFontArgv(resolveObscuraFontPlan(options.fontDir ?? "auto", options.fontProbe ?? {
			platform: process.platform,
			env: process.env,
			exists: existsSync
		}, options.extra)),
		...userArgs
	];
}
/** Default profile dir for a managed obscura serve (never a user profile). */
function defaultObscuraStorageDir() {
	return join(pluginCacheRoot(), "obscura-profile");
}
/**
* Flags the plugin OWNS on a managed `moli serve`; the user may not override
* them through `moliArgs`.
*
* Verified against `moli serve --help` (1.1.31, findings §4.1):
*   - `--host` / `-p,--port`: how the plugin finds the serve again.
*   - `-P,--profile-dir`: without it Moli stores browser state in `%TEMP%`,
*     which fails outright under this machine's ACL (`os error 5`) — the
*     managed profile dir is not optional.
*   - `--cookie-jar`: writes cookies on graceful shutdown; the plugin never
*     terminates gracefully, so accepting it would promise persistence it
*     cannot deliver (see findings §2.1 — persistence is the profile dir).
*   - `--screencast-interval-ms`: requires `--lazy`/`--realtime`, i.e. it only
*     makes sense once the layout knob is on; the plugin pairs the two itself.
*   - `--mock` / `--lazy` / `-l` / `--realtime` / `--scrollbars`: the layout
*     knob owns them (`moliLayout`), and `--mock` conflicts with the other two.
*   - Keep the obscura-shaped names as well (`--address`, `--workers`,
*     `--ready-file`): harmless here, but it means one argv filter serves both
*     managed-serve engines and a copied config cannot leak a foreign flag in.
*/
const MOLI_BLOCKED_ARGS = [
	"--host",
	"--port",
	"-p",
	"--address",
	"--workers",
	"--ready-file",
	"-P",
	"--profile-dir",
	"--cookie-jar",
	"--screencast-interval-ms",
	"--mock",
	"--lazy",
	"-l",
	"--realtime",
	"--scrollbars"
];
/**
* Moli discovery: explicit path → PATH → platform install roots → `''`.
*
* **Probe only, never download.** Moli's installer is `curl … | sh`; running
* that for the user is a supply-chain decision this plugin does not take (the
* same call obscura made). An empty result is the honest "not installed" state
* the link row renders — the readiness gate is never reached.
*
* The explicit path wins unconditionally: the user owns that binary, and a
* cache copy must never shadow it.
*/
function discoverMoliBinary(explicit, platform, exists, pathEnv = process.env.PATH ?? "") {
	if (explicit !== "") return explicit;
	const name = platform === "win32" ? "moli.exe" : "moli";
	for (const dir of pathEnv.split(platform === "win32" ? ";" : ":")) {
		const trimmed = dir.trim().replace(/^"|"$/g, "");
		if (trimmed === "") continue;
		const candidate = join(trimmed, name);
		if (exists(candidate)) return candidate;
	}
	const home = homedir();
	const candidates = platform === "win32" ? [
		join(process.env.LOCALAPPDATA ?? "", "Programs", "moli", "moli.exe"),
		"C:/Program Files/moli/moli.exe",
		join(pluginCacheRoot(), "bin", "moli.exe")
	] : [
		"/usr/local/bin/moli",
		"/opt/homebrew/bin/moli",
		join(home, ".local", "bin", "moli"),
		join(pluginCacheRoot(), "bin", "moli")
	];
	for (const candidate of candidates) if (candidate !== "" && exists(candidate)) return candidate;
	return "";
}
/** Default profile dir for a managed moli serve (never a user profile). */
function defaultMoliStorageDir() {
	return join(pluginCacheRoot(), "moli-profile");
}
/**
* The serve binary's own version string (`moli --version`), or `''` when it
* cannot answer.
*
* A doctor line saying "version: (unknown)" is worthless when the user is
* debugging a flag that only exists in 1.1.x, so this asks the binary instead of
* guessing from the filename. Short timeout, no shell, never throws.
*/
function moliBinaryVersion(bin, run = (path$1, args) => {
	try {
		const out = spawnSync(path$1, [...args], {
			encoding: "utf8",
			timeout: 2e3,
			windowsHide: true
		});
		return {
			status: out.status,
			stdout: out.stdout ?? "",
			...out.error ? { error: out.error } : {}
		};
	} catch (error) {
		return {
			status: null,
			stdout: "",
			error
		};
	}
}) {
	if (bin === "") return "";
	try {
		const out = run(bin, ["--version"]);
		if (out.error !== void 0 || out.status !== 0) return "";
		return out.stdout.trim().split(/\s+/).find((token) => /^\d+\.\d+/.test(token)) ?? "";
	} catch {
		return "";
	}
}
/**
* Assemble `moli serve --host 127.0.0.1 --port <port> --profile-dir <dir>`.
*
* `--profile-dir` is mandatory (see `MOLI_BLOCKED_ARGS`). The layout knob maps
* 1:1 onto Moli's real switches — `mock` is the serve default (deterministic
* compatibility geometry, no layout/paint, so screenshot / screencast /
* coordinate input answer `-32000`), `lazy` enables on-demand layout and
* `realtime` keeps it live. There is no `--layout` flag in 1.1.31; passing one
* fails the start outright.
*/
function buildMoliServeArgs(options) {
	const userArgs = [];
	let skipNext = false;
	for (const arg of (options.extra ?? "").split(/\s+/).map((token) => token.trim())) {
		if (arg === "") continue;
		if (skipNext) {
			skipNext = false;
			continue;
		}
		const blocked = MOLI_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`));
		if (blocked !== void 0) {
			if (arg === blocked) skipNext = true;
			continue;
		}
		userArgs.push(arg);
	}
	const layoutFlags = options.layout === "lazy" ? ["--lazy"] : options.layout === "realtime" ? ["--realtime"] : [];
	return [
		"serve",
		"--host",
		"127.0.0.1",
		"--port",
		String(options.port),
		"--profile-dir",
		options.profileDir,
		...layoutFlags,
		...userArgs
	];
}
/** Any persisted layout value → a layout the argv builder understands. */
function asMoliLayout(value) {
	return value === "lazy" || value === "realtime" ? value : "mock";
}
/** Any persisted/unknown engine string → the LaunchEngine it belongs to. */
function asLaunchEngine(value) {
	return value === "lightpanda" || value === "obscura" || value === "moli" ? value : "chrome";
}
function defaultLauncherStatePath() {
	return join(pluginCacheRoot(), "launcher.json");
}
function defaultManagedProfileDir() {
	return join(pluginCacheRoot(), "chrome-profile");
}
function readRecord(path$1, io) {
	if (!io.exists(path$1)) return null;
	try {
		const parsed = JSON.parse(io.readFile(path$1));
		if (typeof parsed.pid !== "number" || typeof parsed.port !== "number") return null;
		return {
			pid: parsed.pid,
			port: parsed.port,
			userDataDir: typeof parsed.userDataDir === "string" ? parsed.userDataDir : "",
			endpoint: typeof parsed.endpoint === "string" ? parsed.endpoint : "",
			startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : 0,
			engine: asLaunchEngine(parsed.engine),
			...asLaunchEngine(parsed.engine) !== "chrome" && typeof parsed.storageDir === "string" ? { storageDir: parsed.storageDir } : {},
			...typeof parsed.instanceId === "string" ? { instanceId: parsed.instanceId } : {},
			...parsed.engine === "moli" ? { layout: asMoliLayout(parsed.layout) } : {}
		};
	} catch {
		return null;
	}
}
/**
* Issue #56 — the single liveness contract: a managed browser is alive when
* its recorded endpoint answers /json/version AND the instance identity
* matches. The recorded pid is NEVER a liveness criterion (it may be a
* wrapper that exits right after spawn); pids are only kill candidates.
*/
async function probeVersion(io, record) {
	try {
		return await io.fetchVersion(`http://127.0.0.1:${record.port}/json/version`);
	} catch {
		return { ok: false };
	}
}
/**
* Identity gate: a missing instanceId on EITHER side is compatible (legacy
* records, endpoints without webSocketDebuggerUrl). Both present and unequal
* means the port belongs to a different browser instance.
*/
function identityMatches(record, probe) {
	if (record.instanceId === void 0 || probe.instanceId === void 0) return true;
	return record.instanceId === probe.instanceId;
}
/**
* Launch (or reuse) the managed local browser for ONE engine. The readiness
* gate is the port-first check: `/json/version` returns 200 (a re-exec'ing
* browser whose spawn pid died still counts as ready), with the spawn pid's
* liveness only used to pick the failure code when the deadline expires.
* `timeoutMs` bounds the readiness wait (default 20s).
*
* Engine exclusivity: the registry holds ONE managed instance — a record for
* the OTHER engine is stopped first, so Chrome and Lightpanda never fight
* over the singleton.
*/
/**
* Issue #22 M-C: turn "chrome exited" into "do this".
*
* Both known cold-start failures on Linux are invisible in a bare exit code:
* running as root without `--no-sandbox`, and having no X/Wayland display to
* draw a window on. Report whichever applies (or both) so the user does not
* have to guess — this only ADDS advice, it never changes what we launched.
*/
function chromeExitHint(platform, io, headless) {
	if (platform === "win32" || platform === "darwin") return "";
	const hints = [];
	const env = io.env();
	const isRoot = io.euid() === 0;
	const hasDisplay = typeof env.DISPLAY === "string" && env.DISPLAY.trim() !== "" || typeof env.WAYLAND_DISPLAY === "string" && env.WAYLAND_DISPLAY.trim() !== "";
	if (isRoot) hints.push("running as root: Chromium needs `--no-sandbox` (this build adds it automatically; if you overrode chromeArgs, make sure it is still there)");
	if (!hasDisplay && !headless) hints.push("no DISPLAY/WAYLAND_DISPLAY: there is no desktop to open a window on — set `localHeadless: true` in the settings panel (or `--headless=new` via chromeArgs)");
	if (hints.length === 0) hints.push("check `bcdp_doctor` for the resolved chromePath/chromeArgs, then try again with `localHeadless: true`");
	return ` — ${hints.join("; ")}`;
}
async function launchLocalBrowser(options, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	const now = ioImpl.now;
	const sleep = ioImpl.sleep;
	const statePath = options.statePath ?? defaultLauncherStatePath();
	const engine = options.engine === "lightpanda" ? "lightpanda" : "chrome";
	const platform = options.platform ?? process.platform;
	const record = readRecord(statePath, ioImpl);
	if (record && record.engine !== engine) await stopLocalBrowser({ statePath }, ioImpl);
	const live = readRecord(statePath, ioImpl);
	if (live && live.engine === engine) {
		const probe = await probeVersion(ioImpl, live);
		if (probe.ok && identityMatches(live, probe)) {
			if (live.instanceId === void 0 && probe.instanceId !== void 0) ioImpl.writeFile(statePath, JSON.stringify({
				...live,
				instanceId: probe.instanceId
			}, null, 2));
			return {
				ok: true,
				reused: true,
				endpoint: live.endpoint,
				pid: live.pid,
				port: live.port
			};
		}
	}
	let bin;
	let spawnEnv;
	if (engine === "lightpanda") {
		bin = discoverLightpandaBinary(options.lightpandaPath ?? "", platform, ioImpl.exists);
		if (bin === "") return {
			ok: false,
			code: "binary-not-found",
			message: "wsl.exe not found — Lightpanda has no native Windows build. Install WSL2 (`wsl --install` as admin), then inside WSL: `curl -fsSL https://pkg.lightpanda.io/install.sh | bash`."
		};
		spawnEnv = lightpandaSpawnEnv(platform);
	} else {
		const wantsShell = options.headlessShell === true && options.localHeadless === true;
		const env = ioImpl.env?.() ?? process.env;
		bin = options.chromePath !== void 0 && options.chromePath !== "" ? discoverChromeBinary(options.chromePath, platform, ioImpl.exists, env) : wantsShell ? discoverHeadlessShellBinary(platform, ioImpl.exists, env) || discoverChromeBinary("", platform, ioImpl.exists, env) : discoverChromeBinary("", platform, ioImpl.exists, env);
		if (bin === "") return {
			ok: false,
			code: "chrome-not-found",
			message: "No Chrome/Chromium/Edge binary found. Set chromePath in the settings panel."
		};
	}
	const userDataDir = options.userDataDir && options.userDataDir !== "" ? options.userDataDir : defaultManagedProfileDir();
	const port = await ioImpl.makePort();
	let spawnBin;
	let args;
	if (engine === "lightpanda") {
		const full = buildEngineArgv({
			engine,
			platform,
			bin,
			serveArgs: buildServeArgs({
				port,
				lightpandaArgs: options.lightpandaArgs
			})
		});
		spawnBin = full[0];
		args = full.slice(1);
	} else {
		spawnBin = bin;
		args = buildLaunchArgs({
			userDataDir,
			port,
			headless: options.localHeadless === true,
			headlessShell: isHeadlessShellBinary(bin),
			chromeArgs: options.chromeArgs,
			addNoSandbox: platform !== "win32" && ioImpl.euid() === 0
		});
	}
	let pid;
	try {
		pid = ioImpl.spawn(spawnBin, args, spawnEnv).pid;
	} catch (error) {
		return {
			ok: false,
			code: "spawn-failed",
			message: String(error.message ?? error)
		};
	}
	if (!pid) return {
		ok: false,
		code: "spawn-failed",
		message: "spawn returned no pid"
	};
	const endpoint = `http://127.0.0.1:${port}`;
	const engineName = engine === "lightpanda" ? "lightpanda" : "chrome";
	const deadline = now() + (options.timeoutMs ?? 2e4);
	let spawnPidGone = false;
	let readyProbe = { ok: false };
	for (;;) {
		let versionOk = false;
		try {
			const probe = await ioImpl.fetchVersion(`${endpoint}/json/version`);
			versionOk = probe.ok;
			if (versionOk) readyProbe = probe;
		} catch {}
		if (versionOk) break;
		if (!ioImpl.isAlive(pid)) spawnPidGone = true;
		if (now() >= deadline) {
			if (spawnPidGone) {
				const diagnosis = engine === "chrome" ? chromeExitHint(platform, ioImpl, options.localHeadless === true) : "";
				return {
					ok: false,
					code: "launch-exited",
					message: `${engineName} exited before opening the debugging port (pid ${pid})${engine === "lightpanda" && platform === "win32" ? " — is lightpanda installed inside WSL? (`wsl` then `curl -fsSL https://pkg.lightpanda.io/install.sh | bash`)" : ""}${diagnosis}`
				};
			}
			ioImpl.killTree(pid);
			ioImpl.removeFile(statePath);
			return {
				ok: false,
				code: "not-ready",
				message: `${engineName} did not answer ${endpoint}/json/version within the readiness window`
			};
		}
		await sleep(250);
	}
	ioImpl.writeFile(statePath, JSON.stringify({
		pid,
		port,
		userDataDir,
		endpoint,
		startedAt: now(),
		headless: options.localHeadless === true,
		engine,
		...readyProbe.instanceId !== void 0 ? { instanceId: readyProbe.instanceId } : {}
	}, null, 2));
	return {
		ok: true,
		reused: false,
		endpoint,
		pid,
		port
	};
}
/**
* Launch (or reuse) the managed `obscura serve`.
*
* Deliberately the same shape as the Lightpanda branch of `launchLocalBrowser`
* — one registry file, one singleton slot, readiness = `/json/version` answers
* — because the differences that matter (wiring the tools, not the launch) live
* in the executor channel, not here.
*
* Two obscura-specific facts are encoded here:
*   - `--storage-dir` is always passed: without it cookies are lost on EVERY
*     restart (findings §2.2 / R12), while with it they survive cross-process
*     (which is the only persistence the engine offers).
*   - `--ready-file` uses a NATIVE Windows path. `/tmp/...` fails with
*     `os error 3` on win32 (the ready-file write is a plain filesystem write).
*/
async function launchObscuraServe(options, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	const now = ioImpl.now;
	const sleep = ioImpl.sleep;
	const statePath = options.statePath ?? defaultLauncherStatePath();
	const platform = options.platform ?? process.platform;
	const record = readRecord(statePath, ioImpl);
	if (record && record.engine !== "obscura" && ioImpl.isAlive(record.pid)) {
		ioImpl.killTree(record.pid);
		ioImpl.removeFile(statePath);
	}
	const live = readRecord(statePath, ioImpl);
	if (live && live.engine === "obscura" && ioImpl.isAlive(live.pid) && (await ioImpl.fetchVersion(`http://127.0.0.1:${live.port}/json/version`)).ok) return {
		ok: true,
		reused: true,
		endpoint: live.endpoint,
		pid: live.pid,
		port: live.port,
		storageDir: live.storageDir ?? options.storageDir ?? defaultObscuraStorageDir()
	};
	const bin = discoverObscuraBinary(options.servePath ?? "", platform, ioImpl.exists);
	if (bin === "") return {
		ok: false,
		code: "binary-not-found",
		message: "no obscura binary found. Install obscura and set servePath on the obscura link."
	};
	const storageDir = options.storageDir !== void 0 && options.storageDir !== "" ? options.storageDir : defaultObscuraStorageDir();
	try {
		mkdirSync(storageDir, { recursive: true });
	} catch {}
	const port = await ioImpl.makePort();
	const readyFile = join(tmpdir(), `dsh-browser-cdp-obscura-ready-${port}.json`);
	const args = buildObscuraServeArgs({
		port,
		stealth: options.stealth,
		storageDir,
		readyFile,
		extra: options.extraArgs,
		fontDir: options.fontDir
	});
	ioImpl.removeFile(readyFile);
	let pid;
	try {
		pid = ioImpl.spawn(bin, args).pid;
	} catch (error) {
		return {
			ok: false,
			code: "spawn-failed",
			message: String(error.message ?? error)
		};
	}
	if (!pid) return {
		ok: false,
		code: "spawn-failed",
		message: "spawn returned no pid"
	};
	const endpoint = `http://127.0.0.1:${port}`;
	const deadline = now() + (options.timeoutMs ?? 2e4);
	let spawnPidGone = false;
	for (;;) {
		let versionOk = false;
		try {
			versionOk = (await ioImpl.fetchVersion(`${endpoint}/json/version`)).ok;
		} catch {}
		if (versionOk) break;
		if (!ioImpl.isAlive(pid)) spawnPidGone = true;
		if (now() >= deadline) {
			if (spawnPidGone) return {
				ok: false,
				code: "launch-exited",
				message: `obscura exited before opening the debugging port (pid ${pid}) — check that ${bin} runs by hand ('obscura serve --help')`
			};
			ioImpl.killTree(pid);
			ioImpl.removeFile(statePath);
			return {
				ok: false,
				code: "not-ready",
				message: `obscura did not answer ${endpoint}/json/version within the readiness window`
			};
		}
		await sleep(250);
	}
	ioImpl.writeFile(statePath, JSON.stringify({
		pid,
		port,
		userDataDir: storageDir,
		endpoint,
		startedAt: now(),
		engine: "obscura",
		storageDir
	}, null, 2));
	return {
		ok: true,
		reused: false,
		endpoint,
		pid,
		port,
		storageDir
	};
}
/**
* Launch (or reuse) the managed `moli serve`.
*
* Same singleton shape as `launchObscuraServe` — one registry file, one slot,
* readiness = `/json/version` answers — with two moli-specific rules:
*   - `--profile-dir` is always passed: without it the serve puts storage in
*     `%TEMP%` and this machine's ACL turns that into `os error 5` before the
*     port ever opens (findings §4.1-⑤).
*   - Reuse is layout-aware. The layout is a CAPABILITY switch (mock cannot
*     screenshot / screencast), so a serve started as `mock` is stopped and
*     replaced when the setting now says `lazy`/`realtime`.
*
* Reuse also never crosses engines: a live chrome/lightpanda/obscura record is
* killed first (the singleton contract).
*/
async function launchMoliServe(options, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	const now = ioImpl.now;
	const sleep = ioImpl.sleep;
	const statePath = options.statePath ?? defaultLauncherStatePath();
	const platform = options.platform ?? process.platform;
	const layout = asMoliLayout(options.layout ?? "mock");
	const record = readRecord(statePath, ioImpl);
	if (record && record.engine !== "moli" && ioImpl.isAlive(record.pid)) {
		ioImpl.killTree(record.pid);
		ioImpl.removeFile(statePath);
	}
	const live = readRecord(statePath, ioImpl);
	if (live && live.engine === "moli" && asMoliLayout(live.layout) === layout && ioImpl.isAlive(live.pid) && (await ioImpl.fetchVersion(`http://127.0.0.1:${live.port}/json/version`)).ok) return {
		ok: true,
		reused: true,
		endpoint: live.endpoint,
		pid: live.pid,
		port: live.port,
		storageDir: live.storageDir ?? options.storageDir ?? defaultMoliStorageDir()
	};
	if (live && live.engine === "moli" && ioImpl.isAlive(live.pid)) {
		ioImpl.killTree(live.pid);
		ioImpl.removeFile(statePath);
	}
	const bin = discoverMoliBinary(options.servePath ?? "", platform, ioImpl.exists);
	if (bin === "") return {
		ok: false,
		code: "binary-not-found",
		message: "no moli binary found. Install moli and point servePath on the moli link at it (the plugin never downloads it for you)."
	};
	const storageDir = options.storageDir !== void 0 && options.storageDir !== "" ? options.storageDir : defaultMoliStorageDir();
	try {
		mkdirSync(storageDir, { recursive: true });
	} catch {}
	const port = await ioImpl.makePort();
	const args = buildMoliServeArgs({
		port,
		profileDir: storageDir,
		layout,
		extra: options.extraArgs
	});
	let pid;
	try {
		pid = ioImpl.spawn(bin, args).pid;
	} catch (error) {
		return {
			ok: false,
			code: "spawn-failed",
			message: String(error.message ?? error)
		};
	}
	if (!pid) return {
		ok: false,
		code: "spawn-failed",
		message: "spawn returned no pid"
	};
	const endpoint = `http://127.0.0.1:${port}`;
	const deadline = now() + (options.timeoutMs ?? 2e4);
	let spawnPidGone = false;
	for (;;) {
		let versionOk = false;
		try {
			versionOk = (await ioImpl.fetchVersion(`${endpoint}/json/version`)).ok;
		} catch {}
		if (versionOk) break;
		if (!ioImpl.isAlive(pid)) spawnPidGone = true;
		if (now() >= deadline) {
			if (spawnPidGone) return {
				ok: false,
				code: "launch-exited",
				message: `moli exited before opening the debugging port (pid ${pid}) — run '${bin} serve --profile-dir <dir>' by hand to see why`
			};
			ioImpl.killTree(pid);
			ioImpl.removeFile(statePath);
			return {
				ok: false,
				code: "not-ready",
				message: `moli did not answer ${endpoint}/json/version within the readiness window`
			};
		}
		await sleep(250);
	}
	ioImpl.writeFile(statePath, JSON.stringify({
		pid,
		port,
		userDataDir: storageDir,
		endpoint,
		startedAt: now(),
		engine: "moli",
		storageDir,
		layout
	}, null, 2));
	return {
		ok: true,
		reused: false,
		endpoint,
		pid,
		port,
		storageDir
	};
}
/**
* Stop the managed instance: kill-tree, wait for the endpoint to go silent
* AND every kill candidate to die, drop the registry entry. T2.14 — the
* reaper and plugin unmount both call this.
*
* Issue #56: the recorded pid may be a wrapper that exited while the REAL
* browser still holds the port/profile. Ownership and liveness come from
* the endpoint probe; pids (recorded + the port's actual listener on
* win32) are only kill candidates. A port answering as a DIFFERENT
* instance is never killed — the record is simply dropped.
*
* Lightpanda on win32 rides `wsl.exe`, and taskkill /T does not reach the
* Linux-side process — add a targeted pkill of OUR serve argv as backstop.
*/
async function stopLocalBrowser(options = {}, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	const statePath = options.statePath ?? defaultLauncherStatePath();
	const record = readRecord(statePath, ioImpl);
	if (!record) return {
		ok: true,
		code: "not-running"
	};
	const probe = await probeVersion(ioImpl, record);
	const ours = probe.ok && identityMatches(record, probe);
	if (probe.ok && !identityMatches(record, probe)) {
		ioImpl.removeFile(statePath);
		return {
			ok: true,
			code: "stopped"
		};
	}
	const pids = /* @__PURE__ */ new Set();
	if (ioImpl.isAlive(record.pid)) pids.add(record.pid);
	const listener = ioImpl.listenerPid?.(record.port) ?? null;
	if (listener !== null && (ours || !probe.ok)) pids.add(listener);
	for (const pid of pids) ioImpl.killTree(pid);
	if (record.engine === "lightpanda" && process.platform === "win32" && (pids.size > 0 || ours)) try {
		spawn("wsl.exe", [
			"--",
			"sh",
			"-c",
			`pkill -f 'lightpanda serve --host 127.0.0.1 --port ${record.port}' || true`
		], { stdio: "ignore" }).unref();
	} catch {}
	const deadline = ioImpl.now() + (options.graceMs ?? 5e3);
	for (;;) {
		const stillUp = (await probeVersion(ioImpl, record)).ok;
		const anyAlive = [...pids].some((pid) => ioImpl.isAlive(pid));
		if (!stillUp && !anyAlive) break;
		if (ioImpl.now() >= deadline) return {
			ok: false,
			code: "stop-timeout"
		};
		await ioImpl.sleep(100);
	}
	ioImpl.removeFile(statePath);
	return {
		ok: true,
		code: "stopped"
	};
}
/**
* Is a managed local browser alive right now? (reaper + doctor helper)
*
* Issue #56: alive = the recorded endpoint answers /json/version AND the
* instance identity matches. The recorded pid is never the criterion.
*/
async function localBrowserInfo(statePath, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	const record = readRecord(statePath ?? defaultLauncherStatePath(), ioImpl);
	if (!record) return null;
	const probe = await probeVersion(ioImpl, record);
	if (!probe.ok || !identityMatches(record, probe)) return null;
	return {
		endpoint: record.endpoint,
		pid: record.pid
	};
}
/**
* The launcher record AS RECORDED, without the liveness gate.
*
* `localBrowserInfo()` answers "may I reuse this?" and therefore says no the
* moment the endpoint goes silent or answers as another instance. This one
* answers "is there a record at all?", which
* is the question a failed-launch diagnosis needs: a record whose browser has
* died is exactly the state that leaves TWO Chromes behind (measured:
* launcher.json pid gone + port refused, browser.json pid alive), and hiding it
* behind a null makes that state indistinguishable from "never launched".
*/
function localBrowserRecord(statePath, io) {
	const ioImpl = {
		...defaultIo(),
		...io ?? {}
	};
	return readRecord(statePath ?? defaultLauncherStatePath(), ioImpl);
}

//#endregion
export { lightpandaSpawnEnv as A, dshHomePath as B, discoverMoliBinary as C, launchLocalBrowser as D, isHeadlessShellBinary as E, stopLocalBrowser as F, windowsEnvChromeCandidates as I, windowsListenerPid as L, localBrowserRecord as M, moliBinaryVersion as N, launchMoliServe as O, posixChromeCandidates as P, describeObscuraFonts as R, discoverLightpandaBinary as S, headlessShellCandidates as T, pluginCacheRoot as V, defaultManagedProfileDir as _, POSIX_CHROME_BINS as a, discoverChromeBinary as b, buildEngineArgv as c, buildObscuraServeArgs as d, buildServeArgs as f, defaultLauncherStatePath as g, darwinChromeCandidates as h, OBSCURA_BLOCKED_ARGS as i, localBrowserInfo as j, launchObscuraServe as k, buildLaunchArgs as l, compareVersionDesc as m, HEADLESS_SHELL_NAMES as n, PROXY_BYPASS_LIST as o, chromeCandidatesFor as p, MOLI_BLOCKED_ARGS as r, WSL_LAUNCH as s, DARWIN_CHROME_BUNDLES as t, buildMoliServeArgs as u, defaultMoliStorageDir as v, discoverObscuraBinary as w, discoverHeadlessShellBinary as x, defaultObscuraStorageDir as y, resolveObscuraFontPlan as z };