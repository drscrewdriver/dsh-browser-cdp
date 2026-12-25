import { r as __toDynamicImportESM } from "./chunk-BNe2bmR0.js";
import { B as pluginCacheRoot, D as launchLocalBrowser, F as stopLocalBrowser, L as describeObscuraFonts, M as localBrowserRecord, O as launchMoliServe, R as resolveObscuraFontPlan, T as headlessShellCandidates, b as discoverChromeBinary, g as defaultLauncherStatePath, h as darwinChromeCandidates$1, j as localBrowserInfo, k as launchObscuraServe, l as buildLaunchArgs, p as chromeCandidatesFor, z as dshHomePath } from "./launcher-DnoBCTk5.js";
import { createRequire } from "node:module";
import { defineTool } from "@deepseek-ai/dsh-tools";
import fs, { appendFileSync, chmodSync, constants, copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path, { basename, delimiter, dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { connect, isIP } from "node:net";
import fsp, { access, chmod, copyFile, mkdir, open, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { request } from "node:http";
import dns from "node:dns";
import { connect as connect$1 } from "node:tls";
import { createHash, randomUUID } from "node:crypto";
import z from "@deepseek-ai/schemastery";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

//#region src/workspace-picks.ts
/** Return the workspace's main directory, or undefined when neither source yields one. */
function workspaceMainDirectory(registry, workspace) {
	if (typeof workspace.path === "string" && workspace.path !== "") return workspace.path;
	const id = workspace.defaultEnvironmentId;
	if (typeof id !== "string" || id === "") return void 0;
	try {
		const dir = registry?.environments?.mainDirectory?.(id);
		return typeof dir === "string" && dir !== "" ? dir : void 0;
	} catch {
		return;
	}
}

//#endregion
//#region src/worker/cdp-client.ts
var CdpClient = class {
	ws;
	nextId;
	pending;
	events;
	constructor(ws) {
		this.ws = ws;
		this.nextId = 0;
		this.pending = /* @__PURE__ */ new Map();
		this.events = /* @__PURE__ */ new Map();
		ws.addEventListener("message", (event) => this.#handleMessage(event));
		const close = () => this.#rejectPending(/* @__PURE__ */ new Error("CDP connection closed"));
		ws.addEventListener("close", close, { once: true });
		ws.addEventListener("error", close, { once: true });
	}
	#handleMessage(event) {
		let message;
		try {
			message = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
		} catch {
			return;
		}
		if (message.id && this.pending.has(message.id)) {
			const pending = this.pending.get(message.id);
			this.pending.delete(message.id);
			clearTimeout(pending.timer);
			if (message.error) {
				const error = new Error(message.error.message || `CDP error ${message.error.code}`);
				error.code = message.error.code;
				error.data = message.error.data;
				pending.reject(error);
			} else pending.resolve(message.result || {});
			return;
		}
		if (!message.method) return;
		for (const handler of this.events.get(message.method) || []) try {
			handler(message.params || {}, message.sessionId);
		} catch {}
	}
	#rejectPending(error) {
		for (const pending of this.pending.values()) {
			clearTimeout(pending.timer);
			pending.reject(error);
		}
		this.pending.clear();
	}
	call(method, params = {}, sessionId, timeoutMs = 6e3) {
		const id = ++this.nextId;
		const payload = {
			id,
			method,
			params
		};
		if (sessionId) payload.sessionId = sessionId;
		return new Promise((resolve$1, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(/* @__PURE__ */ new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve: resolve$1,
				reject,
				timer
			});
			try {
				this.ws.send(JSON.stringify(payload));
			} catch (error) {
				clearTimeout(timer);
				this.pending.delete(id);
				reject(error);
			}
		});
	}
	on(method, handler) {
		if (!this.events.has(method)) this.events.set(method, /* @__PURE__ */ new Set());
		this.events.get(method).add(handler);
		return () => {
			this.events.get(method)?.delete(handler);
		};
	}
};

//#endregion
//#region src/login-import.ts
const execFile$1 = promisify(execFile);
/**
* macOS profile dirs for the Chrome-family bundles the LAUNCHER discovers.
* Keyed by the `.app` bundle name so the delegation below cannot drift from
* `DARWIN_CHROME_BUNDLES`: a bundle added there without a row here is a test
* failure (not a silent skip) — see the drift guard in the login-import suite.
*/
const DARWIN_BUNDLE_PROFILES = {
	"Google Chrome.app": {
		id: "chrome",
		label: "Google Chrome",
		dir: "Google/Chrome"
	},
	"Chromium.app": {
		id: "chrome",
		label: "Chromium",
		dir: "Chromium"
	},
	"Microsoft Edge.app": {
		id: "edge",
		label: "Microsoft Edge",
		dir: "Microsoft Edge"
	},
	"Brave Browser.app": {
		id: "brave",
		label: "Brave",
		dir: "BraveSoftware/Brave-Browser"
	},
	"Tungsten Edge.app": {
		id: "edge",
		label: "Tungsten Edge",
		dir: "Tungsten Edge"
	}
};
/**
* darwin candidates — DELEGATED to the launcher's discovery (T15), so the
* cookie importer and the browser launcher can never again disagree about
* where Chrome lives: one bundle list, the same two `/Applications` roots,
* the same order. The old hardcoded pair (Chrome + Edge, system root only)
* silently stopped seeing Brave/Chromium and every per-user install.
*/
function darwinChromiumCandidates(env = process.env) {
	const home = env.HOME || "";
	const out = [];
	for (const exePath of darwinChromeCandidates$1(env)) {
		const profile$1 = DARWIN_BUNDLE_PROFILES[exePath.split("/Contents/")[0]?.split("/").pop() ?? ""];
		if (profile$1 === void 0) continue;
		out.push({
			id: profile$1.id,
			label: profile$1.label,
			exePath,
			userDataDir: `${home}/Library/Application Support/${profile$1.dir}`
		});
	}
	return out;
}
/** All candidate (exe, profile) pairs for the platform — existence NOT checked. */
function chromiumCandidates(env = process.env, platform = process.platform) {
	if (platform === "win32") {
		const la = env.LOCALAPPDATA || "";
		const pf = env["ProgramFiles"] || "C:\\Program Files";
		const pfx = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
		return [
			{
				id: "chrome",
				label: "Google Chrome",
				exePath: `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
				userDataDir: `${la}\\Google\\Chrome\\User Data`
			},
			{
				id: "chrome",
				label: "Google Chrome",
				exePath: `${pfx}\\Google\\Chrome\\Application\\chrome.exe`,
				userDataDir: `${la}\\Google\\Chrome\\User Data`
			},
			{
				id: "edge",
				label: "Microsoft Edge",
				exePath: `${pfx}\\Microsoft\\Edge\\Application\\msedge.exe`,
				userDataDir: `${la}\\Microsoft\\Edge\\User Data`
			},
			{
				id: "edge",
				label: "Microsoft Edge",
				exePath: `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
				userDataDir: `${la}\\Microsoft\\Edge\\User Data`
			},
			{
				id: "brave",
				label: "Brave",
				exePath: `${pf}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`,
				userDataDir: `${la}\\BraveSoftware\\Brave-Browser\\User Data`
			}
		];
	}
	if (platform === "darwin") return darwinChromiumCandidates(env);
	const home = env.HOME || "";
	return [
		{
			id: "chrome",
			label: "Google Chrome",
			exePath: "/usr/bin/google-chrome",
			userDataDir: `${home}/.config/google-chrome`
		},
		{
			id: "chrome",
			label: "Chromium",
			exePath: "/usr/bin/chromium",
			userDataDir: `${home}/.config/chromium`
		},
		{
			id: "edge",
			label: "Microsoft Edge",
			exePath: "/usr/bin/microsoft-edge",
			userDataDir: `${home}/.config/microsoft-edge`
		},
		{
			id: "brave",
			label: "Brave",
			exePath: "/usr/bin/brave-browser",
			userDataDir: `${home}/.config/BraveSoftware/Brave-Browser`
		}
	];
}
/** Candidates that actually exist on disk (exe + Local State present). */
function detectSystemBrowsers(env = process.env, platform = process.platform) {
	const seen = /* @__PURE__ */ new Set();
	return chromiumCandidates(env, platform).filter((b) => {
		if (seen.has(b.exePath)) return false;
		seen.add(b.exePath);
		return existsSync(b.exePath) && existsSync(join(b.userDataDir, "Local State"));
	});
}
function profilesFromLocalState(localStateJson, userDataDir) {
	try {
		const cache = JSON.parse(localStateJson).profile?.info_cache || {};
		const out = Object.entries(cache).map(([dirName, info]) => ({
			dir: join(userDataDir, dirName),
			dirName,
			name: info && typeof info.name === "string" && info.name || dirName
		}));
		return out.length ? out : [{
			dir: join(userDataDir, "Default"),
			dirName: "Default",
			name: "Default"
		}];
	} catch {
		return [{
			dir: join(userDataDir, "Default"),
			dirName: "Default",
			name: "Default"
		}];
	}
}
/** Domain filter: "bilibili.com" matches ".bilibili.com" and any subdomain. */
function cookieMatchesDomains(cookieDomain, domains) {
	if (!domains || domains.length === 0) return true;
	const host = String(cookieDomain || "").replace(/^\./, "").toLowerCase();
	return domains.some((raw) => {
		const d = String(raw || "").replace(/^\./, "").trim().toLowerCase();
		return d !== "" && (host === d || host.endsWith("." + d));
	});
}
/** Convert a CDP Network.Cookie to a Storage.setCookies CookieParam. */
function toCookieParam(c) {
	if (!c || typeof c.name !== "string" || c.name === "" || typeof c.value !== "string" || typeof c.domain !== "string" || c.domain === "") return null;
	const p = {
		name: c.name,
		value: c.value,
		domain: c.domain,
		path: typeof c.path === "string" && c.path !== "" ? c.path : "/",
		secure: !!c.secure,
		httpOnly: !!c.httpOnly
	};
	if (c.sameSite === "Strict" || c.sameSite === "Lax" || c.sameSite === "None") p.sameSite = c.sameSite;
	if (!c.session && typeof c.expires === "number" && c.expires > 0) p.expires = c.expires;
	return p;
}
/** First line of DevToolsActivePort is the port number. */
function parseDevToolsActivePort(text) {
	const line = String(text || "").split(/\r?\n/)[0]?.trim();
	const n = Number(line);
	return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}
function resolveEgoStateDir(env = process.env, platform = process.platform) {
	const home = env.HOME || env.USERPROFILE || "";
	if (env.EGO_LINUX_STATE_DIR) return env.EGO_LINUX_STATE_DIR;
	return platform === "win32" ? (env.LOCALAPPDATA || `${home}\\AppData\\Local`) + "\\ego-lite-linux" : `${env.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`;
}
async function connectCdp$1(wsUrl, timeoutMs) {
	const WsImpl = globalThis.WebSocket;
	if (!WsImpl) throw new Error("global WebSocket is unavailable (Node >= 22 required)");
	const ws = new WsImpl(wsUrl);
	await new Promise((resolve$1, reject) => {
		const timer = setTimeout(() => reject(/* @__PURE__ */ new Error(`CDP websocket open timed out: ${wsUrl}`)), timeoutMs);
		ws.addEventListener("open", () => {
			clearTimeout(timer);
			resolve$1();
		}, { once: true });
		ws.addEventListener("error", () => {
			clearTimeout(timer);
			reject(/* @__PURE__ */ new Error(`CDP websocket connect failed: ${wsUrl}`));
		}, { once: true });
	});
	return {
		client: new CdpClient(ws),
		close: () => {
			try {
				ws.close();
			} catch {}
		}
	};
}
async function browserWsUrl(port, retries = 2) {
	for (let attempt = 0;; attempt++) try {
		const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3e3) });
		if (!r.ok) throw new Error(`/json/version HTTP ${r.status} on port ${port}`);
		const j$2 = await r.json();
		if (!j$2.webSocketDebuggerUrl) throw new Error("browser did not expose webSocketDebuggerUrl");
		return j$2.webSocketDebuggerUrl;
	} catch (err$1) {
		const nm = err$1?.name;
		const timedOut = nm === "TimeoutError" || nm === "AbortError";
		const refused = err$1 instanceof TypeError;
		if ((timedOut || refused) && attempt < retries) {
			await sleep$1(500);
			continue;
		}
		if (timedOut) throw new Error(`/json/version on port ${port} timed out after ${retries + 1} attempts`, { cause: err$1 });
		if (refused) throw new Error(`DevTools HTTP endpoint unreachable on port ${port} after ${retries + 1} attempts (connection refused — the browser may have exited right after publishing the port)`, { cause: err$1 });
		throw err$1;
	}
}
function sleep$1(ms) {
	return new Promise((resolve$1) => setTimeout(resolve$1, ms));
}
/**
* Is the source browser currently running ON THE TARGET PROFILE? For a real
* source (default profile) that means instances WITHOUT --user-data-dir; for
* an override/synthetic profile it means instances whose command line names
* THAT directory. Only main processes count (renderer/GPU helpers carry
* --type= and follow the main process).
*/
async function sourceBrowserPids(browserExe, userDataDir = null, platform = process.platform) {
	const exeBase = basename(browserExe);
	try {
		if (platform === "win32") {
			const filter = userDataDir ? `$_.CommandLine -match [regex]::Escape('--user-data-dir=${userDataDir}') -or $_.CommandLine -match [regex]::Escape('--user-data-dir="${userDataDir}"')` : `$_.CommandLine -notmatch '--user-data-dir='`;
			const ps = [
				`Get-CimInstance Win32_Process -Filter "Name='${exeBase}'"`,
				`| Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'crashpad' -and (${filter}) }`,
				`| Select-Object -ExpandProperty ProcessId`
			].join(" ");
			const { stdout: stdout$1 } = await execFile$1("powershell.exe", [
				"-NoProfile",
				"-NonInteractive",
				"-EncodedCommand",
				Buffer.from(ps, "utf16le").toString("base64")
			], { timeout: 1e4 });
			return String(stdout$1).split(/\r?\n/).map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
		}
		const { stdout } = await execFile$1("pgrep", ["-x", exeBase.replace(/\.exe$/, "")], { timeout: 1e4 }).catch(() => ({ stdout: "" }));
		return String(stdout).split(/\r?\n/).map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
	} catch {
		return [];
	}
}
/**
* Gracefully close the source browser on its default profile: WM_CLOSE to the
* main process(es) (helpers follow on their own), then wait for exit.
* The ego agent browser (different --user-data-dir) is never touched.
*/
async function closeSourceBrowser(browserExe, platform = process.platform) {
	try {
		const pids = await sourceBrowserPids(browserExe, null, platform);
		if (pids.length === 0) return true;
		if (platform === "win32") for (const pid of pids) await execFile$1("taskkill", ["/PID", String(pid)], { timeout: 8e3 }).catch(() => null);
		else for (const pid of pids) try {
			process.kill(pid, "SIGTERM");
		} catch {}
		const deadline = Date.now() + 15e3;
		while (Date.now() < deadline) {
			if ((await sourceBrowserPids(browserExe, null, platform)).length === 0) return true;
			await sleep$1(500);
		}
		return false;
	} catch {
		return false;
	}
}
/** Count v10/v20 encrypted-value markers in a cookie DB (0 = wiped/plain). */
function countEncryptionMarkers(buf) {
	const s = typeof buf === "string" ? buf : buf.toString("latin1");
	let n = 0;
	for (let i = 0; i < s.length - 3; i++) {
		const t = s.slice(i, i + 3);
		if (t === "v10" || t === "v20") n++;
	}
	return n;
}
/** Best-effort snapshot of the cookie store before we boot the profile. */
async function backupCookieStore(profileDir, backupRoot) {
	const src = join(profileDir, "Network", "Cookies");
	if (!existsSync(src)) return null;
	try {
		const dir = join(backupRoot, `backup-${Date.now()}`);
		await mkdir(dir, { recursive: true });
		const { copyFile: copyFile$1, readdir: readdir$1 } = await import("node:fs/promises");
		await copyFile$1(src, join(dir, "Cookies"));
		try {
			await copyFile$1(src + "-journal", join(dir, "Cookies-journal"));
		} catch {}
		const markers = countEncryptionMarkers(await readFile(src));
		try {
			const entries$1 = (await readdir$1(backupRoot)).filter((e) => e.startsWith("backup-")).sort();
			for (const old of entries$1.slice(0, Math.max(0, entries$1.length - 3))) await rm(join(backupRoot, old), {
				recursive: true,
				force: true
			}).catch(() => null);
		} catch {}
		return {
			dir,
			markers
		};
	} catch {
		return null;
	}
}
/** If the store lost its encrypted rows during our session, restore the backup. */
async function restoreIfWiped(profileDir, backup) {
	if (!backup || backup.markers === 0) return false;
	const src = join(profileDir, "Network", "Cookies");
	try {
		if (countEncryptionMarkers(await readFile(src)) > 0) return false;
		const { copyFile: copyFile$1 } = await import("node:fs/promises");
		await copyFile$1(join(backup.dir, "Cookies"), src);
		try {
			await copyFile$1(join(backup.dir, "Cookies-journal"), src + "-journal");
		} catch {}
		return true;
	} catch {
		return false;
	}
}
/** Cookies per `Storage.setCookies` call. Exported so the cookie bridge reuses the number. */
const COOKIE_BATCH = 200;
const BATCH = COOKIE_BATCH;
async function importLoginCookies(opts, deps) {
	const timeoutMs = opts.timeoutMs ?? 2e4;
	let browser;
	if (opts.browserOverride) browser = opts.browserOverride;
	else {
		const browsers = detectSystemBrowsers();
		if (browsers.length === 0) return {
			ok: false,
			error: "no system Chromium browser found (looked for Chrome/Edge/Brave profile + binary)"
		};
		const wanted = !opts.source || opts.source === "auto" ? null : opts.source;
		browser = wanted ? browsers.find((b) => b.id === wanted) : browsers[0];
		if (!browser) return {
			ok: false,
			error: `source "${wanted}" not found on this machine; detected: ${browsers.map((b) => b.id).join(", ")}`
		};
	}
	let profile$1;
	try {
		const profiles = profilesFromLocalState(await readFile(join(browser.userDataDir, "Local State"), "utf8"), browser.userDataDir);
		profile$1 = (opts.profile ? profiles.find((p) => p.dirName === opts.profile || p.name === opts.profile) : void 0) || profiles[0];
		if (opts.profile && !profiles.some((p) => p.dirName === profile$1.dirName)) return {
			ok: false,
			error: `profile "${opts.profile}" not found in ${browser.label}; available: ${profiles.map((p) => p.dirName).join(", ")}`
		};
	} catch (err$1) {
		return {
			ok: false,
			error: `cannot read ${browser.label} Local State: ${err$1?.message || err$1}`
		};
	}
	let closedSource = false;
	let srcHandle = null;
	let exited = null;
	let tempCdp = null;
	let egoCdp = null;
	let linkDir = null;
	let backup = null;
	let pendingReport = null;
	try {
		if ((await sourceBrowserPids(browser.exePath, opts.browserOverride ? browser.userDataDir : null)).length > 0) {
			if (opts.browserOverride) return {
				ok: false,
				error: "an instance is already running on the override profile — close it and retry"
			};
			if (!opts.closeSource) return {
				ok: false,
				error: `${browser.label} is running — fully quit it (check the system tray) and retry, or call with closeSource=true to let the tool close it gracefully for you (windows restore on next launch)`
			};
			if (!await closeSourceBrowser(browser.exePath)) return {
				ok: false,
				error: `failed to close ${browser.label} automatically — quit it manually and retry`
			};
			closedSource = true;
		}
		backup = await backupCookieStore(profile$1.dir, join(opts.stateDir || resolveEgoStateDir(), "login-import-backups"));
		linkDir = join(tmpdir(), `ego-login-import-${process.pid}-${Date.now()}`);
		await symlink(browser.userDataDir, linkDir, process.platform === "win32" ? "junction" : "dir");
		if (process.platform === "win32") {
			const ps = [
				`Get-CimInstance Win32_Process -Filter "Name='${basename(browser.exePath)}'"`,
				`| Where-Object { $_.CommandLine -match 'ego-login-import-' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'crashpad' }`,
				`| Select-Object -ExpandProperty ProcessId`
			].join(" ");
			const drainDeadline = Date.now() + 12e3;
			let leftover = [];
			while (Date.now() < drainDeadline) {
				try {
					const { stdout } = await execFile$1("powershell.exe", [
						"-NoProfile",
						"-NonInteractive",
						"-EncodedCommand",
						Buffer.from(ps, "utf16le").toString("base64")
					], { timeout: 8e3 });
					leftover = String(stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
					if (leftover.length === 0) break;
				} catch {
					break;
				}
				await sleep$1(600);
			}
			if (leftover.length > 0) {
				for (const line of leftover) {
					const pid = Number(line);
					if (Number.isInteger(pid) && pid > 0) await execFile$1("taskkill", [
						"/PID",
						String(pid),
						"/F"
					], { timeout: 5e3 }).catch(() => null);
				}
				await sleep$1(1500);
			}
		}
		let port = null;
		for (let attempt = 0; attempt < 2 && port === null && exited === null; attempt++) {
			if (attempt > 0) {
				await sleep$1(6e3);
				try {
					await rm(linkDir, { force: true });
				} catch {}
				linkDir = join(tmpdir(), `ego-login-import-${process.pid}-${Date.now()}-r1`);
				await symlink(browser.userDataDir, linkDir, process.platform === "win32" ? "junction" : "dir");
			}
			const portFile = join(linkDir, "DevToolsActivePort");
			await rm(portFile, { force: true }).catch(() => null);
			srcHandle = deps.subprocess.spawn({
				argv: [
					browser.exePath,
					"--headless=new",
					`--user-data-dir=${linkDir}`,
					`--profile-directory=${profile$1.dirName}`,
					"--remote-debugging-port=0",
					"--no-first-run",
					"--no-default-browser-check",
					"--disable-background-networking",
					"--disable-sync",
					"--hide-crash-restore-bubble",
					"about:blank"
				],
				cwd: browser.userDataDir,
				env: { ...process.env },
				stdio: {
					stdin: { data: "" },
					stdout: { maxBytes: 2048 },
					stderr: { maxBytes: 4096 }
				},
				graceMs: 8e3
			});
			srcHandle.done.catch(() => null);
			exited = null;
			srcHandle.done.then((r) => {
				exited = r;
			}, () => {
				exited = {
					exitCode: null,
					signal: null
				};
			});
			const deadline = Date.now() + timeoutMs;
			while (Date.now() < deadline && port === null) {
				if (exited !== null) break;
				try {
					port = parseDevToolsActivePort(await readFile(portFile, "utf8"));
					if (port !== null) break;
				} catch {}
				await sleep$1(250);
			}
		}
		const earlyExit = exited;
		if (port === null && earlyExit !== null) {
			let tail = "";
			try {
				tail = srcHandle?.collected?.stderr?.readFrom(0).text ?? "";
			} catch {}
			tail = tail.slice(-500);
			return {
				ok: false,
				closedSource,
				error: `${browser.label} headless instance exited early (code=${earlyExit.exitCode ?? "null"}, signal=${earlyExit.signal ?? "none"})${tail ? `: ${tail}` : ""} — a lingering background instance may have swallowed the throwaway debug port`
			};
		}
		if (port === null) return {
			ok: false,
			closedSource,
			error: `${browser.label} headless instance did not expose a DevTools port within ${timeoutMs}ms (another instance may be holding the profile)`
		};
		tempCdp = await connectCdp$1(await browserWsUrl(port), 5e3);
		let all = [];
		for (let attempt = 0; attempt < 8; attempt++) {
			const got = await tempCdp.client.call("Storage.getCookies");
			all = Array.isArray(got.cookies) ? got.cookies : [];
			if (all.length > 0 || attempt === 7) break;
			await sleep$1(800);
		}
		const matched = all.filter((c) => cookieMatchesDomains(c.domain, opts.domains || []));
		const byDomain = /* @__PURE__ */ new Map();
		for (const c of matched) byDomain.set(c.domain, (byDomain.get(c.domain) || 0) + 1);
		const domainStats = [...byDomain.entries()].map(([domain, cookies]) => ({
			domain,
			cookies
		})).sort((a, b) => b.cookies - a.cookies);
		if (opts.dryRun) {
			pendingReport = {
				ok: true,
				source: browser.label,
				profile: profile$1.dirName,
				dryRun: true,
				closedSource,
				totalRead: all.length,
				matched: matched.length,
				written: 0,
				domains: domainStats
			};
			return pendingReport;
		}
		const stateDir = opts.stateDir || resolveEgoStateDir();
		let egoPort;
		try {
			const bj = JSON.parse(await readFile(join(stateDir, "browser.json"), "utf8"));
			if (typeof bj.port !== "number" || bj.port <= 0) throw new Error("no port in browser.json");
			egoPort = bj.port;
		} catch {
			return {
				ok: false,
				closedSource,
				error: "agent browser is not running (no browser.json) — call ego_status or any ego_* tool first, then retry the import"
			};
		}
		egoCdp = await connectCdp$1(await browserWsUrl(egoPort), 5e3);
		const params = matched.map(toCookieParam).filter((p) => p !== null);
		let written = 0;
		for (let i = 0; i < params.length; i += BATCH) {
			await egoCdp.client.call("Storage.setCookies", { cookies: params.slice(i, i + BATCH) });
			written += Math.min(BATCH, params.length - i);
		}
		pendingReport = {
			ok: true,
			source: browser.label,
			profile: profile$1.dirName,
			dryRun: false,
			closedSource,
			totalRead: all.length,
			matched: matched.length,
			written,
			domains: domainStats
		};
		return pendingReport;
	} catch (err$1) {
		return {
			ok: false,
			error: String(err$1?.message || err$1)
		};
	} finally {
		try {
			tempCdp?.close();
		} catch {}
		try {
			egoCdp?.close();
		} catch {}
		if (tempCdp) try {
			await tempCdp.client.call("Browser.close", {}, void 0, 2e3);
		} catch {}
		if (srcHandle) {
			try {
				await Promise.race([srcHandle.done, sleep$1(25e3)]);
			} catch {}
			if (process.platform === "win32" && linkDir) try {
				const ps = [
					`Get-CimInstance Win32_Process -Filter "Name='${basename(browser.exePath)}'"`,
					`| Where-Object { $_.CommandLine -match 'ego-login-import-' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'crashpad' }`,
					`| Select-Object -ExpandProperty ProcessId`
				].join(" ");
				const { stdout } = await execFile$1("powershell.exe", [
					"-NoProfile",
					"-NonInteractive",
					"-EncodedCommand",
					Buffer.from(ps, "utf16le").toString("base64")
				], { timeout: 8e3 });
				for (const line of String(stdout).split(/\r?\n/)) {
					const pid = Number(line.trim());
					if (Number.isInteger(pid) && pid > 0) await execFile$1("taskkill", [
						"/PID",
						String(pid),
						"/F"
					], { timeout: 5e3 }).catch(() => null);
				}
				if (String(stdout).trim()) await Promise.race([srcHandle.done, sleep$1(5e3)]);
			} catch {}
		}
		if (linkDir) try {
			await rm(linkDir, { force: true });
		} catch {}
		if (await restoreIfWiped(profile$1.dir, backup)) {
			if (pendingReport) pendingReport.restoredFromBackup = true;
		}
	}
}

//#endregion
//#region src/cdp/endpoint.ts
/**
* src/cdp/endpoint.ts — M0.1: CDP endpoint resolution.
*
* One job: turn whatever the user typed into a `ws://` URL a session can dial,
* and NEVER guess. `http(s)://host:port` goes through `GET /json/version` →
* `webSocketDebuggerUrl` (dial-direct for `ws(s)://…`). Every failure path
* returns a structured code, because a typo must not degrade into an opaque
* network error three layers down.
*
* Acceptance (decomposition.md `M0.1`): only `ws` leaves this module; timeout
* and illegal scheme each carry their own code. Pure apart from the injectable
* `fetchVersion` — fixtures use fixed data and never touch a real clock or
* network, and the error codes are contract (the client maps them to i18n), so
* they are not renamed casually.
*/
const ENDPOINT_SCHEMES = [
	"http",
	"https",
	"ws",
	"wss"
];
const DEFAULT_DISCOVERY_TIMEOUT_MS = 3e3;
/**
* Validate + normalize a user-supplied endpoint string.
*
* Accepts `http(s)://host[:port]` (needs `/json/version` discovery) and
* `ws(s)://…` (dial-direct). Anything else, including a bare `host:port`, is
* rejected with an explicit code — guessing a scheme here would turn a typo
* into a confusing network-level failure later.
*/
function normalizeEndpoint(raw) {
	if (typeof raw !== "string") return {
		ok: false,
		code: "invalid-endpoint",
		message: "endpoint must be a string"
	};
	const trimmed$1 = raw.trim();
	if (trimmed$1 === "") return {
		ok: false,
		code: "empty-endpoint",
		message: "endpoint is empty"
	};
	let url;
	try {
		url = new URL(trimmed$1);
	} catch {
		return {
			ok: false,
			code: "invalid-endpoint",
			message: `endpoint is not a valid URL: ${trimmed$1}`
		};
	}
	const scheme = url.protocol.replace(/:$/, "");
	if (!ENDPOINT_SCHEMES.includes(scheme)) return {
		ok: false,
		code: "invalid-scheme",
		message: `endpoint scheme must be http, https, ws or wss (got "${url.protocol}")`
	};
	if (url.hostname === "") return {
		ok: false,
		code: "invalid-endpoint",
		message: `endpoint has no host: ${trimmed$1}`
	};
	return {
		ok: true,
		endpoint: url.origin + url.pathname.replace(/\/+$/, ""),
		scheme
	};
}
/**
* Resolve an endpoint to a `ws://` URL.
*
* `ws(s)://` is returned unchanged (already a dial target, so there is nothing
* to discover and a wrong guess is impossible). `http(s)://` is probed over
* `/json/version`; the discovered uuid changes every time the remote browser
* restarts, so callers persist the value the user typed, never this.
*/
async function discoverWebSocketUrl(raw, options = {}) {
	const now = options.now ?? (() => Date.now());
	const started = now();
	const elapsed = () => Math.max(0, now() - started);
	const check = normalizeEndpoint(raw);
	if (!check.ok) return {
		ok: false,
		code: check.code,
		message: check.message,
		latencyMs: 0
	};
	if (check.scheme === "ws" || check.scheme === "wss") return {
		ok: true,
		endpoint: check.endpoint,
		scheme: check.scheme,
		wsUrl: check.endpoint,
		browser: "",
		protocolVersion: "",
		latencyMs: 0
	};
	const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_DISCOVERY_TIMEOUT_MS;
	const target = `${check.endpoint}/json/version`;
	const signal = AbortSignal.timeout(timeoutMs);
	try {
		const response = await (options.fetchVersion ?? ((url, init) => fetch(url, { signal: init.signal })))(target, { signal });
		if (!response.ok) return {
			ok: false,
			code: "http-status",
			message: `${target} answered HTTP ${response.status}`,
			latencyMs: elapsed()
		};
		let payload;
		try {
			payload = await response.json();
		} catch {
			return {
				ok: false,
				code: "bad-json",
				message: `${target} did not return JSON`,
				latencyMs: elapsed()
			};
		}
		const wsUrl = typeof payload.webSocketDebuggerUrl === "string" ? payload.webSocketDebuggerUrl : "";
		if (wsUrl === "") return {
			ok: false,
			code: "no-ws-url",
			message: `${target} did not return a webSocketDebuggerUrl (not a DevTools endpoint?)`,
			latencyMs: elapsed()
		};
		return {
			ok: true,
			endpoint: check.endpoint,
			scheme: check.scheme,
			wsUrl,
			browser: typeof payload.Browser === "string" ? payload.Browser : "",
			protocolVersion: typeof payload["Protocol-Version"] === "string" ? payload["Protocol-Version"] : "",
			latencyMs: elapsed()
		};
	} catch (error) {
		const err$1 = error;
		const timedOut = err$1?.name === "TimeoutError" || err$1?.name === "AbortError";
		return {
			ok: false,
			code: timedOut ? "probe-timeout" : "probe-failed",
			message: timedOut ? `no answer from ${target} within ${timeoutMs}ms` : `endpoint unreachable: ${err$1?.message ?? String(error)}`,
			latencyMs: elapsed()
		};
	}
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
/** True when the link can serve form. The single predicate every caller uses. */
function supportsForm(link, form, derivation = {}) {
	return formsOfLink(link, derivation).includes(form);
}
/**
* One-line identity for status / help / doctor (P1-C / T9). The form alone is
* not enough for a human: `headed` and `headless` name the same engine, so the
* line spells out what the form means for a window. `null` = nothing resolved,
* reported as `unset` instead of guessing a form that could never be served.
*/
function describeWindowForm(form) {
	if (form === null || form === void 0) return "unset";
	return `${form} (${form === "headed" ? "window" : "no window"})`;
}

//#endregion
//#region src/cdp/capabilities.ts
/**
* Recognize the engine from `/json/version`'s `Browser` field
* (`"Lightpanda/0.4.1"`, `"Chrome/153.0.0.0"`, `"Edg/153.0.0.0"`, …).
* Empty or unrecognized → `'unknown'` (never guesses).
*
* `chrome-headless-shell` (Chrome 官方的无 UI 真内核) is not a separate engine:
* it reports `HeadlessChrome/<ver>` and speaks the same CDP surface, so it
* belongs to the `chrome` family. Without this branch the panel shows
* `unknown`; the FULL capability fallback keeps it working, but an
* engine-directed narrowing added later would silently miss it.
*
* **Moli cannot be recognized here** (P0 Q2): its `/json/version` says
* `Chrome/156.0.8078.74` and only adds a side field `Moli-Version`. The moli
* engine id is therefore derived from the link kind, never from this string.
*/
function engineOf(browserField) {
	const value = typeof browserField === "string" ? browserField.trim() : "";
	if (value === "") return "unknown";
	if (value.startsWith("Lightpanda/")) return "lightpanda";
	if (value.startsWith("Chrome/") || value.startsWith("Chromium")) return "chrome";
	if (value.startsWith("HeadlessChrome/")) return "chrome";
	if (value.startsWith("Edg/") || value.startsWith("Microsoft Edge ")) return "chrome";
	return "unknown";
}
const FULL = {
	engine: "chrome",
	screencast: true,
	overlay: true,
	bindingCalled: true,
	imageFormat: "jpeg",
	loadEvent: true,
	downloadEvents: true,
	browserClose: true,
	hasWindow: true
};
/**
* The capability projection per engine. `chrome` / `unknown` → full
* capabilities (bit-for-bit today's behavior); `lightpanda` → the analysis
* (docs/plans/2026-10-04-lightpanda-backend-analysis.md §7) projection;
* `tabbit` → CLI-protocol limitations (no download events, no overlay pick,
* no raw CDP screencast through the plugin's usual path).
*
* `moli` is the one engine whose projection depends on a second axis: its
* layout mode (P0 measurements, findings §4). `mock` (the serve default) has
* no renderer layout at all, so screenshot / screencast / coordinate input
* answer `-32000`; `lazy` and `realtime` do real layout and all three work.
* The optional `moliLayout` defaults to `'mock'` - the conservative side, and
* the mode a serve with no layout flag actually runs in.
*
* The optional `form` axis narrows `hasWindow` ONLY (P1-C / T9): a caller that
* asked for a windowless form must never be told a window exists. Every other
* capability is form-independent - the same engine keeps the same surface.
*/
function capabilitiesFor(engine, moliLayout = "mock", form) {
	const windowless = form === "headless" || form === "headless-shell";
	if (engine === "lightpanda") return {
		engine: "lightpanda",
		screencast: false,
		overlay: false,
		bindingCalled: false,
		imageFormat: "png",
		loadEvent: false,
		downloadEvents: false,
		browserClose: false,
		hasWindow: false
	};
	if (engine === "tabbit") return {
		engine: "tabbit",
		screencast: true,
		overlay: false,
		bindingCalled: false,
		imageFormat: "jpeg",
		loadEvent: true,
		downloadEvents: false,
		browserClose: false,
		hasWindow: !windowless
	};
	if (engine === "moli") return {
		engine: "moli",
		screencast: moliLayout !== "mock",
		overlay: true,
		bindingCalled: true,
		imageFormat: "jpeg",
		loadEvent: true,
		downloadEvents: true,
		browserClose: false,
		hasWindow: false
	};
	if (engine === "obscura") return {
		...FULL,
		engine,
		hasWindow: false
	};
	return {
		...FULL,
		engine,
		hasWindow: !windowless
	};
}
/**
* Env key the host half sets when spawning the cast / render workers
* (mirrors `EGO_LINUX_CDP_URL`'s injection pattern in cast-server). The child
* processes cannot see the host's attach cache, so the projected engine id
* travels as data — the host decides once, children only read.
*/
const BCDP_CDP_ENGINE = "BCDP_CDP_ENGINE";

//#endregion
//#region src/runtime/cdp-runtime.ts
async function probe$5({ input, cache, suggested, link, now }) {
	if (link.kind !== "cdp") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "cdp runtime received a non-cdp link",
		resolvedAt: now()
	});
	const previous = cache.get();
	const sameTarget = previous.linkId === link.id && previous.endpoint === link.endpoint;
	const suggestedProbe = {
		...suggested,
		linkId: link.id,
		targetId: "",
		endpoint: link.endpoint,
		status: "probing",
		code: "",
		message: "",
		wsUrl: sameTarget ? previous.wsUrl : "",
		latencyMs: sameTarget ? previous.latencyMs : 0,
		ownsBrowser: false
	};
	cache.patch(suggestedProbe);
	const outcome = await probeEndpoint(link.endpoint, {
		timeoutMs: input.timeoutMs,
		now,
		...input.fetchVersion ? { fetchVersion: input.fetchVersion } : {}
	});
	if (outcome.ok && outcome.wsUrl) return cache.patch({
		status: "ready",
		wsUrl: outcome.wsUrl,
		engine: outcome.engine,
		endpointSource: "remote",
		code: "",
		message: "",
		latencyMs: outcome.latencyMs,
		resolvedAt: now()
	});
	if (input.fallback?.enabled) {
		const launch = await launchLocalBrowser({
			chromePath: input.fallback.chromePath,
			chromeArgs: input.fallback.chromeArgs,
			localHeadless: input.fallback.localHeadless,
			headlessShell: input.fallback.headlessShell,
			userDataDir: input.fallback.userDataDir
		});
		if (launch.ok) {
			const localProbe = await probeEndpoint(launch.endpoint, {
				timeoutMs: input.timeoutMs,
				now
			});
			if (localProbe.ok && localProbe.wsUrl) return cache.patch({
				status: "ready",
				wsUrl: localProbe.wsUrl,
				engine: localProbe.engine,
				endpoint: launch.endpoint,
				code: "",
				message: "local fallback launched (activated endpoint unreachable)",
				latencyMs: localProbe.latencyMs,
				resolvedAt: now(),
				endpointSource: "local-fallback"
			});
			await stopLocalBrowser();
			return cache.patch({
				status: "unreachable",
				wsUrl: "",
				engine: void 0,
				code: "local-launch-not-ready",
				message: `local fallback browser launched but its endpoint did not answer: ${localProbe.message}`,
				latencyMs: outcome.latencyMs,
				resolvedAt: now()
			});
		}
		return cache.patch({
			status: "unreachable",
			wsUrl: "",
			code: `local-${launch.code}`,
			message: launch.message,
			latencyMs: outcome.latencyMs,
			resolvedAt: now()
		});
	}
	return cache.patch({
		status: "unreachable",
		wsUrl: "",
		engine: outcome.ok ? outcome.engine : void 0,
		code: outcome.code,
		message: outcome.message,
		latencyMs: outcome.latencyMs,
		resolvedAt: now()
	});
}
const cdpRuntime = {
	kind: "cdp",
	probe: probe$5,
	localOnly: false,
	ownsUserBrowser: false,
	usesCdpWorker: true,
	injectsEndpoint: true,
	supportsCookieBridge: true,
	channel: {
		frames: "cdp-worker",
		tabbitInventory: false,
		egoRuntime: true,
		panelActions: false
	}
};

//#endregion
//#region src/cdp/cli-link.ts
/** Upstream's own macOS location for the real CLI (verbatim, from its e2e runner). */
const MACOS_APP_BUNDLE_CLI = "/Applications/ego lite.app/Contents/Frameworks/ego Framework.framework/Versions/Current/Helpers/ego-browser";
/** The sentinel the readiness heredoc prints; its absence means "not usable". */
const CLI_READY_SENTINEL = "__BCDP_CLI_READY__";
/** How long the opportunistic `--status` fast path may take before we ignore it. */
const CLI_STATUS_TIMEOUT_MS = 2e3;
/**
* Build a PATH lookup that honours Windows' PATHEXT.
*
* The separator and the list delimiter follow the SIMULATED platform, not the
* running one: `node:path`'s `join`/`delimiter` are host-dependent, so a
* darwin/linux lookup running on Windows would otherwise build
* `dir\ego-browser` and find nothing.
*/
function makeWhich(platform, env, exists) {
	const isWin = platform === "win32";
	const sep$1 = isWin ? "\\" : "/";
	const dirs = (env.PATH ?? "").split(isWin ? ";" : ":").filter((dir) => dir !== "");
	const exts = isWin ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter((ext) => ext !== "") : [""];
	const joinFor = (dir, file) => `${dir.replace(/[\\/]+$/, "")}${sep$1}${file}`;
	return (name$1) => {
		if (name$1 === "") return "";
		for (const dir of dirs) for (const ext of exts) {
			const candidate = joinFor(dir, name$1 + ext);
			if (exists(candidate)) return candidate;
		}
		return "";
	};
}
/**
* Resolve the CLI to launch. An explicit path that does not exist is an ERROR
* rather than a silent skip to the next candidate — silently driving a
* different browser than the one the user named would be worse than failing.
*/
function resolveCliBinary(input, io) {
	const explicit = (input.cliPath ?? "").trim();
	if (explicit !== "") {
		if (io.exists(explicit)) return {
			ok: true,
			path: explicit,
			origin: "explicit",
			code: "",
			message: ""
		};
		return {
			ok: false,
			path: explicit,
			origin: "",
			code: "cli-not-found",
			message: `the configured CLI path does not exist: ${explicit}`
		};
	}
	const onPath = io.which("ego-browser");
	if (onPath !== "") return {
		ok: true,
		path: onPath,
		origin: "path",
		code: "",
		message: ""
	};
	if (io.platform === "darwin" && io.exists(MACOS_APP_BUNDLE_CLI)) return {
		ok: true,
		path: MACOS_APP_BUNDLE_CLI,
		origin: "app-bundle",
		code: "",
		message: ""
	};
	if (input.bundled !== "" && io.exists(input.bundled)) return {
		ok: true,
		path: input.bundled,
		origin: "bundled",
		code: "",
		message: ""
	};
	return {
		ok: false,
		path: "",
		origin: "",
		code: "cli-not-found",
		message: "no ego CLI found: put `ego-browser` on PATH (ego lite onboarding does this), set cliPath, or keep the bundled runtime in place"
	};
}
/** File-extension hint for the FIRST spawn attempt. Never the final word. */
function preferredShape(cliPath) {
	return /\.(mjs|cjs|js)$/i.test(cliPath) ? "node" : "direct";
}
/** argv for one shape. `rest` is appended after the shape's own prefix. */
function spawnArgvFor(shape, cliPath, rest) {
	return shape === "node" ? [
		process.execPath,
		cliPath,
		...rest
	] : [cliPath, ...rest];
}
/** A spawn failure that means "this shape is wrong", not "the CLI is broken". */
function isShapeClassSpawnError(code) {
	return code === "EACCES" || code === "ENOEXEC" || code === "ENOENT";
}
const DEFAULT_PROBE_TIMEOUT_MS = 2e4;
function looksLikeUnknownSdkFlag(text) {
	return /unknown option.*sdk-path|unrecognized option.*sdk-path|invalid option.*sdk-path/i.test(text);
}
/** Parse `--status` output. Loose on purpose: only the boolean `running` matters. */
function parseCliStatus(stdout) {
	const text = stdout.trim();
	if (text === "" || text[0] !== "{") return { ok: false };
	try {
		const parsed = JSON.parse(text);
		if (typeof parsed.running !== "boolean") return { ok: false };
		return {
			ok: true,
			running: parsed.running
		};
	} catch {
		return { ok: false };
	}
}
/**
* R4 — the ego CLI may route the embedded runtime's output to either stream.
* 0.6.0.16 on Windows sends everything (console.log, process.stdout.write and
* our sentinels) to stderr and leaves stdout empty, so every sentinel/facade
* reader must look at both. stdout goes first: when a CLI writes to both, the
* authoritative payload stays where it always was.
* @internal exported for tests
*/
function mergeCliOutput(result) {
	if (result.stdout === "") return result.stderr;
	if (result.stderr === "") return result.stdout;
	return `${result.stdout}\n${result.stderr}`;
}
/**
* Probe one link end to end: resolve → pick a working shape → (optionally)
* read `--status` → confirm with a real heredoc round-trip.
*
* Failure codes are disjoint so the caller can print something actionable:
*  - `cli-not-found`      nothing to launch
*  - `cli-not-executable` both shapes refused to start it
*  - `cli-probe-timeout`  the heredoc probe ran out of time
*  - `cli-probe-failed`   it ran but did not reach our sentinel
*/
async function probeCliLink(input, io) {
	const started = io.now();
	const resolve$1 = resolveCliBinary(input, io);
	if (!resolve$1.ok) return {
		ok: false,
		code: "cli-not-found",
		message: resolve$1.message,
		cliPath: resolve$1.path,
		origin: "",
		shape: "",
		latencyMs: 0
	};
	const cliPath = resolve$1.path;
	const timeoutMs = input.timeoutMs && input.timeoutMs > 0 ? input.timeoutMs : DEFAULT_PROBE_TIMEOUT_MS;
	const order = preferredShape(cliPath) === "node" ? ["node", "direct"] : ["direct", "node"];
	let shape = "";
	let lastShapeMessage = "";
	let statusRun;
	for (const candidate of order) {
		const attempt = await io.run({
			argv: spawnArgvFor(candidate, cliPath, ["--status"]),
			stdin: "",
			timeoutMs: CLI_STATUS_TIMEOUT_MS
		});
		if (attempt.spawnErrorCode === void 0 || !isShapeClassSpawnError(attempt.spawnErrorCode)) {
			shape = candidate;
			statusRun = attempt;
			break;
		}
		lastShapeMessage = `${candidate} spawn failed: ${attempt.spawnErrorCode}`;
	}
	if (shape === "") return {
		ok: false,
		code: "cli-not-executable",
		message: `the ego CLI at ${cliPath} could not be started in either form (${lastShapeMessage})`,
		cliPath,
		origin: resolve$1.origin,
		shape: "",
		latencyMs: Math.max(0, io.now() - started)
	};
	let running;
	if (statusRun && statusRun.exitCode === 0 && !statusRun.timedOut) {
		const parsed = parseCliStatus(mergeCliOutput(statusRun));
		if (parsed.ok) running = parsed.running;
	}
	if (input.coldStart === false && running !== true) return {
		ok: true,
		code: "",
		message: "",
		cliPath,
		origin: resolve$1.origin,
		shape,
		heredocSkipped: true,
		...running === void 0 ? {} : { running },
		latencyMs: Math.max(0, io.now() - started)
	};
	const sdkArgs = input.useSdkPath === true && (input.sdkPath ?? "") !== "" ? ["--sdk-path", input.sdkPath] : [];
	const script = `console.log(${JSON.stringify(CLI_READY_SENTINEL)}, typeof taskSpaces, typeof browser)\n`;
	const runHeredoc = (extra) => io.run({
		argv: spawnArgvFor(shape, cliPath, ["nodejs", ...extra]),
		stdin: script,
		timeoutMs
	});
	let warning;
	let result = await runHeredoc(sdkArgs);
	if (sdkArgs.length > 0 && looksLikeUnknownSdkFlag(result.stdout + result.stderr)) {
		warning = "this ego CLI does not support --sdk-path; retried with the CLI's own harness";
		result = await runHeredoc([]);
	}
	const latencyMs = Math.max(0, io.now() - started);
	const base = {
		cliPath,
		origin: resolve$1.origin,
		shape,
		latencyMs,
		...warning ? { warning } : {},
		...running === void 0 ? {} : { running }
	};
	if (result.timedOut) return {
		ok: false,
		code: "cli-probe-timeout",
		message: `the ego CLI did not answer within ${timeoutMs}ms`,
		...base
	};
	if (result.spawnErrorCode !== void 0) return {
		ok: false,
		code: "cli-not-executable",
		message: `spawn failed: ${result.spawnErrorCode}`,
		...base
	};
	const facadeMatch = (/* @__PURE__ */ new RegExp(`${CLI_READY_SENTINEL} (\\w+) (\\w+)`)).exec(mergeCliOutput(result));
	const facadesOk = input.useSdkPath !== true || facadeMatch?.[1] === "object" && facadeMatch?.[2] === "object";
	if (result.exitCode !== 0 || !mergeCliOutput(result).includes(CLI_READY_SENTINEL) || !facadesOk) {
		const tail = (result.stderr || result.stdout).trim().slice(-400);
		const facadeNote = facadesOk ? "" : `; the SDK harness did not expose the facade (taskSpaces=${facadeMatch?.[1] ?? "undefined"}, browser=${facadeMatch?.[2] ?? "undefined"})`;
		return {
			ok: false,
			code: "cli-probe-failed",
			message: `the ego CLI ran but did not reach the readiness sentinel (exit ${String(result.exitCode)})${facadeNote}${tail ? `: ${tail}` : ""}`,
			...base
		};
	}
	return {
		ok: true,
		code: "",
		message: "",
		...base
	};
}
function readAll$2(reader) {
	if (!reader) return "";
	try {
		return reader.readFrom(0).text;
	} catch {
		return "";
	}
}
/**
* The production `CliLinkIo`: PATH lookup + `existsSync` here, process spawn
* through the host's subprocess service.
*/
function createSubprocessCliIo(subprocess) {
	return {
		platform: process.platform,
		exists: (path$1) => {
			try {
				return existsSync(path$1);
			} catch {
				return false;
			}
		},
		which: makeWhich(process.platform, process.env, (path$1) => {
			try {
				return existsSync(path$1);
			} catch {
				return false;
			}
		}),
		now: () => Date.now(),
		run: async (request$1) => {
			const startedAt = Date.now();
			const spec = {
				argv: [...request$1.argv],
				cwd: process.cwd(),
				stdio: {
					stdin: { data: request$1.stdin },
					stdout: { maxBytes: 64 * 1024 },
					stderr: { maxBytes: 64 * 1024 }
				},
				graceMs: request$1.timeoutMs
			};
			try {
				const handle = subprocess.spawn(spec);
				let timedOut = false;
				const timer = setTimeout(() => {
					timedOut = true;
				}, request$1.timeoutMs);
				const outcome = await handle.done;
				clearTimeout(timer);
				return {
					exitCode: outcome.exitCode,
					stdout: readAll$2(handle.collected.stdout),
					stderr: readAll$2(handle.collected.stderr),
					...timedOut ? { timedOut: true } : {},
					latencyMs: Date.now() - startedAt
				};
			} catch (err$1) {
				const code = err$1?.code;
				return {
					exitCode: null,
					stdout: "",
					stderr: err$1 instanceof Error ? err$1.message : String(err$1),
					...typeof code === "string" ? { spawnErrorCode: code } : {},
					latencyMs: Date.now() - startedAt
				};
			}
		}
	};
}

//#endregion
//#region src/runtime/ego-cli-runtime.ts
async function probe$4({ input, cache, suggested, link, now }) {
	if (link.kind !== "ego-cli") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "ego-cli runtime received a non-ego-cli link",
		resolvedAt: now()
	});
	const base = {
		...suggested,
		linkId: link.id,
		endpoint: "",
		wsUrl: "",
		linkKind: "ego-cli",
		ownsBrowser: true
	};
	const io = input.cliIo;
	if (!io) return cache.patch({
		...base,
		status: "unreachable",
		code: "cli-io-missing",
		message: "the host did not provide CLI IO for the local ego CLI link",
		resolvedAt: now()
	});
	const probeResult = await probeCliLink({
		cliPath: storedCliPath(link),
		bundled: input.bundledCli ?? "",
		useSdkPath: link.useSdkPath === true,
		sdkPath: input.sdkPath ?? "",
		timeoutMs: input.timeoutMs,
		coldStart: input.cliProbeColdStart
	}, io);
	if (!probeResult.ok) return cache.patch({
		...base,
		status: "unreachable",
		code: probeResult.code,
		message: probeResult.message,
		cliPath: probeResult.cliPath,
		cliShape: probeResult.shape,
		latencyMs: probeResult.latencyMs,
		resolvedAt: now()
	});
	const coldStart = probeResult.running === false;
	return cache.patch({
		...base,
		status: "ready",
		endpointSource: coldStart ? "cli-launch" : "cli",
		code: "",
		message: probeResult.warning ?? (coldStart ? "local ego CLI reachable; the backing browser is not running yet and will start on the first call" : probeResult.heredocSkipped === true ? "local ego CLI ready; heredoc probe skipped (allowProbeColdStart off) — the SDK harness check runs with the first call" : "local ego CLI ready"),
		cliPath: probeResult.cliPath,
		cliShape: probeResult.shape,
		sdkPath: link.useSdkPath === true && probeResult.warning === void 0 ? input.sdkPath ?? "" : "",
		latencyMs: probeResult.latencyMs,
		resolvedAt: now()
	});
}
const egoCliRuntime = {
	kind: "ego-cli",
	probe: probe$4,
	localOnly: true,
	ownsUserBrowser: true,
	usesCdpWorker: false,
	injectsEndpoint: false,
	supportsCookieBridge: true,
	channel: {
		frames: "ego-cli-poll",
		tabbitInventory: false,
		egoRuntime: true,
		panelActions: true
	}
};

//#endregion
//#region src/runtime/lightpanda-runtime.ts
async function probe$3({ input, cache, suggested, link, now }) {
	if (link.kind !== "lightpanda") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "lightpanda runtime received a non-lightpanda link",
		resolvedAt: now()
	});
	const base = {
		...suggested,
		linkId: link.id,
		endpoint: "",
		wsUrl: "",
		linkKind: "lightpanda",
		ownsBrowser: true
	};
	const launch = await launchLocalBrowser({
		engine: "lightpanda",
		lightpandaPath: link.servePath ?? "",
		lightpandaArgs: input.lightpandaArgs
	}, input.launcherIo);
	if (!launch.ok) return cache.patch({
		...base,
		status: "unreachable",
		code: launch.code,
		message: launch.message,
		resolvedAt: now()
	});
	const probeResult = await probeEndpoint(launch.endpoint, {
		timeoutMs: input.timeoutMs,
		now
	});
	return cache.patch({
		...base,
		status: probeResult.ok && probeResult.wsUrl ? "ready" : "unreachable",
		endpoint: launch.endpoint,
		wsUrl: probeResult.wsUrl ?? "",
		engine: "lightpanda",
		code: probeResult.ok ? "" : probeResult.code,
		message: probeResult.ok ? launch.reused ? "lightpanda serve reused" : "lightpanda serve launched" : `lightpanda serve is up but its endpoint did not answer: ${probeResult.message}`,
		latencyMs: probeResult.latencyMs,
		resolvedAt: now(),
		endpointSource: launch.reused ? "local" : "local-launch"
	});
}
const lightpandaRuntime = {
	kind: "lightpanda",
	probe: probe$3,
	localOnly: true,
	ownsUserBrowser: false,
	usesCdpWorker: true,
	injectsEndpoint: true,
	supportsCookieBridge: false,
	channel: {
		frames: "cdp-worker",
		tabbitInventory: false,
		egoRuntime: true,
		panelActions: false
	}
};

//#endregion
//#region src/runtime/moli-runtime.ts
async function probe$2({ input, cache, suggested, link, now }) {
	if (link.kind !== "moli") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "moli runtime received a non-moli link",
		resolvedAt: now()
	});
	const base = {
		...suggested,
		linkId: link.id,
		endpoint: "",
		wsUrl: "",
		linkKind: "moli",
		ownsBrowser: true
	};
	const launch = await launchMoliServe({
		servePath: link.servePath,
		storageDir: link.storageDir,
		layout: link.layout,
		extraArgs: input.moliArgs,
		timeoutMs: input.timeoutMs
	}, input.launcherIo);
	if (!launch.ok) return cache.patch({
		...base,
		status: "unreachable",
		code: launch.code,
		message: launch.message,
		resolvedAt: now()
	});
	const probeResult = await probeEndpoint(launch.endpoint, {
		timeoutMs: input.timeoutMs,
		now
	});
	return cache.patch({
		...base,
		status: probeResult.ok && probeResult.wsUrl ? "ready" : "unreachable",
		endpoint: launch.endpoint,
		wsUrl: probeResult.wsUrl ?? "",
		engine: "moli",
		code: probeResult.ok ? "" : probeResult.code,
		message: probeResult.ok ? launch.reused ? "moli serve reused" : "moli serve launched" : "moli serve is up but its endpoint did not answer: " + probeResult.message,
		latencyMs: probeResult.latencyMs,
		resolvedAt: now(),
		endpointSource: launch.reused ? "local" : "local-launch"
	});
}
const moliRuntime = {
	kind: "moli",
	probe: probe$2,
	localOnly: true,
	ownsUserBrowser: false,
	usesCdpWorker: true,
	injectsEndpoint: true,
	supportsCookieBridge: true,
	channel: {
		frames: "cdp-worker",
		tabbitInventory: false,
		egoRuntime: true,
		panelActions: false
	}
};

//#endregion
//#region src/runtime/obscura-runtime.ts
let executor$1 = null;
/** Register (or clear, with null) the host's obscura tool dispatcher. */
function setObscuraExecutor(fn) {
	executor$1 = fn;
}
async function probe$1({ input, cache, suggested, link, now }) {
	if (link.kind !== "obscura") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "obscura runtime received a non-obscura link",
		resolvedAt: now()
	});
	const base = {
		...suggested,
		linkId: link.id,
		endpoint: "",
		wsUrl: "",
		linkKind: "obscura",
		ownsBrowser: true
	};
	const launch = await launchObscuraServe({
		servePath: link.servePath,
		storageDir: link.storageDir,
		stealth: link.stealth !== false,
		extraArgs: input.obscuraArgs,
		fontDir: input.obscuraFontDir,
		timeoutMs: input.timeoutMs
	}, input.launcherIo);
	if (!launch.ok) return cache.patch({
		...base,
		status: "unreachable",
		code: launch.code,
		message: launch.message,
		resolvedAt: now()
	});
	const probeResult = await probeEndpoint(launch.endpoint, {
		timeoutMs: input.timeoutMs,
		now
	});
	return cache.patch({
		...base,
		status: probeResult.ok && probeResult.wsUrl ? "ready" : "unreachable",
		endpoint: launch.endpoint,
		wsUrl: probeResult.wsUrl ?? "",
		engine: "obscura",
		code: probeResult.ok ? "" : probeResult.code,
		message: probeResult.ok ? launch.reused ? "obscura serve reused" : "obscura serve launched" : "obscura serve is up but its endpoint did not answer: " + probeResult.message,
		latencyMs: probeResult.latencyMs,
		resolvedAt: now(),
		endpointSource: launch.reused ? "local" : "local-launch"
	});
}
const obscuraRuntime = {
	kind: "obscura",
	probe: probe$1,
	exec: (req) => executor$1 === null ? Promise.resolve(null) : executor$1(req),
	localOnly: true,
	ownsUserBrowser: false,
	usesCdpWorker: true,
	injectsEndpoint: false,
	supportsCookieBridge: true,
	channel: {
		frames: "cdp-worker",
		tabbitInventory: false,
		egoRuntime: false,
		panelActions: false
	}
};

//#endregion
//#region src/runtime/tabbit-runtime.ts
let executor = null;
/** Register (or clear, with null) the host's tabbit tool dispatcher. */
function setTabbitExecutor(fn) {
	executor = fn;
}
async function probe({ input, cache, suggested, link, now }) {
	if (link.kind !== "tabbit-cli") return cache.patch({
		...suggested,
		status: "unreachable",
		code: "runtime-kind-mismatch",
		message: "tabbit runtime received a non-tabbit link",
		resolvedAt: now()
	});
	const base = {
		...suggested,
		linkId: link.id,
		linkKind: "tabbit-cli",
		ownsBrowser: true
	};
	const probeResult = input.tabbitProbe?.(link);
	if (probeResult === void 0) {
		cache.patch({
			...base,
			status: "ready",
			code: "",
			message: "tabbit-cli ready",
			resolvedAt: now()
		});
		return cache.get();
	}
	return cache.patch({
		...base,
		status: probeResult.ok ? "ready" : "unreachable",
		code: probeResult.ok ? "" : probeResult.code ?? "tabbit-cli-missing",
		message: probeResult.ok ? "tabbit-cli ready" : probeResult.message ?? "the tabbit CLI is not available",
		cliPath: probeResult.cliPath,
		endpointSource: probeResult.ok ? "cli" : void 0,
		resolvedAt: now()
	});
}
const tabbitRuntime = {
	kind: "tabbit-cli",
	probe,
	exec: (req) => executor === null ? Promise.resolve(null) : executor(req),
	localOnly: true,
	ownsUserBrowser: true,
	usesCdpWorker: false,
	injectsEndpoint: false,
	supportsCookieBridge: false,
	channel: {
		frames: "tabbit-poll",
		tabbitInventory: true,
		egoRuntime: false,
		panelActions: false
	}
};

//#endregion
//#region src/runtime/backend-runtime.ts
const RUNTIMES = [
	cdpRuntime,
	egoCliRuntime,
	lightpandaRuntime,
	tabbitRuntime,
	obscuraRuntime,
	moliRuntime
];
/** The runtime for a link kind, or null for an unknown kind (never throws). */
function runtimeOf(kind) {
	if (kind === void 0) return null;
	return RUNTIMES.find((runtime) => runtime.kind === kind) ?? null;
}
/**
* The runtime for a link, or null. Callers that already hold a link should use
* this instead of naming a kind, so the type check still applies.
*/
function runtimeOfLink(link) {
	return link ? runtimeOf(link.kind) : null;
}

//#endregion
//#region src/cdp-targets.ts
/** Env var the vendored ego runtime reads to attach to an existing browser. */
const EGO_LINUX_CDP_URL = "EGO_LINUX_CDP_URL";
/** Hard ceiling on the sequence length (UI + payload sanity, not semantics). */
const MAX_TARGETS = 32;
/**
* R7 — the local-only link kind. Its VALUE is a discriminator, not an
* identifier: nothing in our surface is named after it (the upstream plugin
* owns `ego_*` tool names, `ego_browser_settings`, `/api/ego/*`, …).
*/
const EGO_CLI_KIND = "ego-cli";
/** Default panel label for an ego-cli link (no endpoint to fall back to). */
const EGO_CLI_LABEL = "本机 ego CLI";
/**
* Stored CLI path for an ego-cli / tabbit-cli row.
*
* `cliPath` is the explicit field. Older stored rows kept the executable in
* `label` (and left `cliPath` empty); when that stored label is an absolute
* filesystem path it must win over auto-detection instead of silently falling
* back to the bundled runtime. Ordinary display labels are ignored.
*/
function storedCliPath(link) {
	const explicit = typeof link.cliPath === "string" ? link.cliPath.trim() : "";
	if (explicit !== "") return explicit;
	const label = typeof link.label === "string" ? link.label.trim() : "";
	return /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(label) ? label : "";
}
/**
* Tabbit CLI backend (P0-3/P0-4, cdp-tabbit-bridge).
* Same singleton + never-stop rules as ego-cli: Tabbit owns its browser lifecycle.
*/
const TABBIT_CLI_KIND = "tabbit-cli";
/** Default panel label for a tabbit-cli link. */
const TABBIT_CLI_LABEL = "Tabbit 浏览器";
/**
* Lightpanda backend — the managed-serve link kind (headless quick-trial
* engine; headed kinds are the manual-fallback backstop). Local-only
* singleton, same rules as `ego-cli`.
*/
const LP_KIND = "lightpanda";
/** Default panel label for a lightpanda link. */
const LP_LABEL = "Lightpanda（受管）";
/**
* Obscura backend — a managed, headless CDP serve that renders JS (unlike
* Lightpanda). Local-only singleton, but with its own executor channel: obscura
* scopes browser state PER WEBSOCKET, so it must not ride the endpoint-injection
* path (see runtime/obscura-runtime.ts and the findings §2.1 measurement).
*/
const OBSCURA_KIND = "obscura";
/** Default panel label for an obscura link. */
const OBSCURA_LABEL = "Obscura（受管）";
/**
* Moli backend — a managed `moli serve` (Rust/rusty_v8, headless). Local-only
* singleton, but it rides the SAME endpoint-injection channel as lightpanda:
* P0 measurement showed every ws of one serve shares one browser context
* (findings §2.1), so there is no per-connection executor to own.
*/
const MOLI_KIND = "moli";
/** Default panel label for a moli link. */
const MOLI_LABEL = "Moli（受管）";
/**
* Build a stable target id. `randomUUID` is available on every supported
* host (Node >= 22); the fallback exists only because cheap and steady beats
* clever in a hot path that also runs inside tests.
*/
function newTargetId() {
	const cryptoObj = globalThis.crypto;
	if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
	return `t-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}
/** Coerce one unknown-shaped sequence entry into a `BrowserLink`, or null when unusable. */
function coerceLink(raw) {
	if (typeof raw !== "object" || raw === null) return null;
	const rec = raw;
	const probe$6 = {};
	if (rec.probeStatus === "ok" || rec.probeStatus === "error" || rec.probeStatus === "unknown") probe$6.probeStatus = rec.probeStatus;
	if (typeof rec.probeLatencyMs === "number" && Number.isFinite(rec.probeLatencyMs)) probe$6.probeLatencyMs = rec.probeLatencyMs;
	if (typeof rec.probeError === "string") probe$6.probeError = rec.probeError;
	if (typeof rec.probeCode === "string") probe$6.probeCode = rec.probeCode;
	if (typeof rec.probeAt === "number" && Number.isFinite(rec.probeAt)) probe$6.probeAt = rec.probeAt;
	if (rec.probeEngine === "chrome" || rec.probeEngine === "lightpanda" || rec.probeEngine === "tabbit" || rec.probeEngine === "obscura" || rec.probeEngine === "moli" || rec.probeEngine === "unknown") probe$6.probeEngine = rec.probeEngine;
	const base = {
		id: typeof rec.id === "string" && rec.id.trim() !== "" ? rec.id.trim() : newTargetId(),
		enabled: rec.enabled === void 0 ? true : Boolean(rec.enabled),
		note: typeof rec.note === "string" ? rec.note : "",
		...probe$6,
		...coerceWindowForms(rec.windows).length > 0 ? { windows: coerceWindowForms(rec.windows) } : {}
	};
	const label = typeof rec.label === "string" ? rec.label.trim() : "";
	if (rec.kind === EGO_CLI_KIND) {
		const cliPath = storedCliPath({
			cliPath: rec.cliPath,
			label
		});
		return {
			...base,
			kind: EGO_CLI_KIND,
			label: label === "" ? EGO_CLI_LABEL : label,
			cliPath,
			useSdkPath: true
		};
	}
	if (rec.kind === LP_KIND) {
		const servePath = typeof rec.servePath === "string" ? rec.servePath.trim() : "";
		return {
			...base,
			kind: LP_KIND,
			label: label === "" ? LP_LABEL : label,
			servePath
		};
	}
	if (rec.kind === OBSCURA_KIND) return {
		...base,
		kind: OBSCURA_KIND,
		label: label === "" ? OBSCURA_LABEL : label,
		servePath: typeof rec.servePath === "string" ? rec.servePath.trim() : "",
		storageDir: typeof rec.storageDir === "string" ? rec.storageDir.trim() : "",
		stealth: rec.stealth !== false
	};
	if (rec.kind === MOLI_KIND) return {
		...base,
		kind: MOLI_KIND,
		label: label === "" ? MOLI_LABEL : label,
		servePath: typeof rec.servePath === "string" ? rec.servePath.trim() : "",
		storageDir: typeof rec.storageDir === "string" ? rec.storageDir.trim() : "",
		layout: rec.layout === "lazy" || rec.layout === "realtime" ? rec.layout : "mock"
	};
	if (rec.kind === TABBIT_CLI_KIND) {
		const cliPath = storedCliPath({
			cliPath: rec.cliPath,
			label
		});
		return {
			...base,
			kind: TABBIT_CLI_KIND,
			label: label === "" ? TABBIT_CLI_LABEL : label,
			cliPath
		};
	}
	const endpoint = normalizeEndpoint(rec.endpoint);
	if (!endpoint.ok) return null;
	return {
		...base,
		kind: "cdp",
		label: label === "" ? endpoint.endpoint : label,
		endpoint: endpoint.endpoint
	};
}
/**
* Sanitize the persisted sequence. Dirty data is expected here (a hand-edited
* profile config on the settings page, older schema, unknown keys) so the rule
* is DROP, never throw: every surviving entry is usable, duplicate ids get
* fresh ones so ordering/activation stay unambiguous, and the `ego-cli` /
* `lightpanda` singletons keep the FIRST entry of their kind (dropping the
* rest and counting them for the doctor).
*/
function sanitizeLinks(raw, max = MAX_TARGETS) {
	if (!Array.isArray(raw)) return {
		links: [],
		droppedEgoCli: 0,
		droppedLightpanda: 0,
		droppedTabbitCli: 0,
		droppedObscura: 0,
		droppedMoli: 0,
		droppedInvalid: 0
	};
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	let droppedEgoCli = 0;
	let droppedLightpanda = 0;
	let droppedTabbitCli = 0;
	let droppedObscura = 0;
	let droppedMoli = 0;
	let droppedInvalid = 0;
	let sawEgoCli = false;
	let sawLightpanda = false;
	let sawTabbitCli = false;
	let sawObscura = false;
	let sawMoli = false;
	for (const entry of raw) {
		const link = coerceLink(entry);
		if (!link) {
			droppedInvalid += 1;
			continue;
		}
		if (link.kind === EGO_CLI_KIND) {
			if (sawEgoCli) {
				droppedEgoCli += 1;
				continue;
			}
			sawEgoCli = true;
		}
		if (link.kind === LP_KIND) {
			if (sawLightpanda) {
				droppedLightpanda += 1;
				continue;
			}
			sawLightpanda = true;
		}
		if (link.kind === TABBIT_CLI_KIND) {
			if (sawTabbitCli) {
				droppedTabbitCli += 1;
				continue;
			}
			sawTabbitCli = true;
		}
		if (link.kind === OBSCURA_KIND) {
			if (sawObscura) {
				droppedObscura += 1;
				continue;
			}
			sawObscura = true;
		}
		if (link.kind === MOLI_KIND) {
			if (sawMoli) {
				droppedMoli += 1;
				continue;
			}
			sawMoli = true;
		}
		if (seen.has(link.id)) link.id = newTargetId();
		seen.add(link.id);
		out.push(link);
		if (out.length >= max) break;
	}
	return {
		links: out,
		droppedEgoCli,
		droppedLightpanda,
		droppedTabbitCli,
		droppedObscura,
		droppedMoli,
		droppedInvalid
	};
}
function findLink(links, id) {
	if (id === "") return null;
	if (!Array.isArray(links) || links.length === 0) return null;
	return links.find((link) => link.id === id) ?? null;
}
/**
* A bare string is the pre-1.34 single-id form; it is treated as the legacy
* alias so an old caller (or a test fixture) keeps resolving the same way.
*/
function normalizeActivation(activation) {
	return typeof activation === "string" ? { activeTargetId: activation } : activation;
}
/** The reservation id that answers for `form` (legacy alias when unset). */
function activationFor(activation, form) {
	const act = normalizeActivation(activation);
	const slot = form === "headed" ? act.activeTargetIdHeaded ?? "" : act.activeTargetIdHeadless ?? "";
	return slot !== "" ? slot : act.activeTargetId ?? "";
}
/**
* The full routing decision, with its audit trail (T5 / spec P1-B).
*
* Order: ① keep only rows that can serve `form` (everything else lands in
* `excluded` with `why:'form'`; disabled rows as `why:'disabled'`) → ② the
* form's activated id wins when it is still a candidate → ③ the first enabled
* candidate serves the form as a `form-fallback` → ④ no candidate at all is
* `no-link-for-form` + `null`.
*
* HARD CONTRACT: step ③ never crosses forms. An empty headed reservation with
* only windowless engines present reports no-link-for-form; handing an obscura
* link to a headed request would be a false success at exactly the moment a
* human is needed.
*/
function linkResolution(links, activation, form, derivation) {
	const list = Array.isArray(links) ? links : [];
	const excluded = [];
	const candidates = [];
	for (const link of list) {
		if (!supportsForm(link, form, derivation)) {
			excluded.push({
				id: link.id,
				why: "form"
			});
			continue;
		}
		if (!link.enabled) {
			excluded.push({
				id: link.id,
				why: "disabled"
			});
			continue;
		}
		candidates.push(link);
	}
	if (candidates.length === 0) return {
		effective: null,
		reason: "no-link-for-form",
		form,
		excluded
	};
	const activatedId = activationFor(activation, form);
	if (activatedId === "") return {
		effective: null,
		reason: "nothing-activated",
		form,
		excluded
	};
	const activated = activatedId === "" ? null : candidates.find((link) => link.id === activatedId) ?? null;
	if (activated) return {
		effective: {
			link: activated,
			reason: "activated",
			form,
			excluded
		},
		reason: "activated",
		form,
		excluded
	};
	const first = candidates[0];
	const demoted = activatedId !== "" && activatedId !== first.id ? activatedId : void 0;
	return {
		effective: {
			link: first,
			reason: "form-fallback",
			form,
			excluded,
			...demoted ? { demotedId: demoted } : {}
		},
		reason: "form-fallback",
		form,
		excluded
	};
}
/**
* The link that owns routing RIGHT NOW, for one window form. Thin wrapper over
* `linkResolution` for the ~30 call sites that only need the owner; the audit
* trail stays available from the detailed entry point.
*/
function resolveEffectiveLink(links, activation, form = "headed", derivation) {
	return linkResolution(links, activation, form, derivation).effective;
}
/**
* The form a request runs in, from resolved config. `headlessMode` is the
* three-state setting; a P1-C `headlessShell` opt-in narrows the headless
* column to the windowless kernel (wired in T7).
*/
function currentWindowForm(cfg) {
	if (cfg.headlessMode === "headless") return cfg.headlessShell === true ? "headless-shell" : "headless";
	return "headed";
}
/**
* Resolution for a resolved config: the form from `currentWindowForm`, plus
* auto's second pass. `auto` means "prefer a window, fall back to a protocol
* engine when nothing can open one" — that fallback is a SECOND explicit pass
* over the headless column, not a cross-form step inside one resolution, so the
* excluded audit of each pass stays truthful.
*/
function resolveEffectiveLinkForConfig(links, cfg, derivation) {
	const first = linkResolution(links, cfg, currentWindowForm(cfg), derivation);
	if (first.effective || cfg.headlessMode !== "auto") return first.effective;
	return linkResolution(links, cfg, "headless", derivation).effective;
}
/**
* True when an attach cache row describes THIS link (same id, and for a cdp
* link the same endpoint string). After a links event the async refresh may
* still be probing the new owner; a cache row describing the PREVIOUS owner
* must not leak its linkKind/cliPath/wsUrl into the new channel's decisions —
* that leak is how a deactivated ego-cli kept driving every bcdp_* call.
*/
function attachMatchesLink(attach, link) {
	if ((attach.linkId ?? "") !== link.id) return false;
	return link.kind !== "cdp" || attach.endpoint === link.endpoint;
}
/**
* Resolve one endpoint to a browser websocket URL.
*
* Thin adapter over M0.1's `discoverWebSocketUrl`: the resolution logic lives
* in `src/cdp/endpoint.ts`, while `ProbeOutcome` stays the shape the settings
* page's per-target probe already speaks — its codes are contract, so they are
* mapped one-to-one rather than re-derived here.
*/
async function probeEndpoint(endpoint, options = {}) {
	const result = await discoverWebSocketUrl(endpoint, {
		timeoutMs: options.timeoutMs,
		fetchVersion: options.fetchVersion,
		now: options.now
	});
	if (!result.ok) return {
		ok: false,
		code: result.code,
		message: result.message,
		latencyMs: result.latencyMs
	};
	return {
		ok: true,
		code: "ok",
		message: "",
		wsUrl: result.wsUrl,
		engine: engineOf(result.browser),
		latencyMs: result.latencyMs
	};
}
function emptyAttachState() {
	return {
		status: "idle",
		mode: "auto",
		linkId: "",
		targetId: "",
		endpoint: "",
		wsUrl: "",
		code: "",
		message: "",
		latencyMs: 0,
		resolvedAt: 0
	};
}
/**
* Decide how the next `bcdp_*` call attaches.
*
* The rules are deliberately narrow and each branch is a VISIBLE outcome:
*
* - `mode=local`  → hand back to local control (explicit user choice).
* - `ego-cli`     → the CLI owns its browser; inject nothing.
* - no activation → error, never a silent local cold start (spec §3.2).
* - resolved      → inject the ws URL.
* - not resolved  → error. The ONLY path to a local browser from here is an
*                   explicit `allowLocalFallback` AND a working launcher.
*/
function decideAttach(input) {
	if (input.mode === "local") {
		if (input.status === "ready" && input.wsUrl !== "") return {
			kind: "inject",
			wsUrl: input.wsUrl,
			targetId: "",
			source: "local"
		};
		return {
			kind: "local",
			message: "local mode: using local browser control"
		};
	}
	if (input.mode === "remote" && input.ownsBrowser === true) return {
		kind: "error",
		code: "mode-kind-mismatch",
		message: "cdpMode=remote requires a CDP endpoint link, but the activated link owns its browser (a CLI or a managed serve). Activate a CDP link, or switch cdpMode to auto."
	};
	if (input.hasActive && input.ownsBrowser === true && input.injectsEndpoint !== true) {
		if (input.status === "ready") return {
			kind: "cli",
			message: input.message || "the activated CLI link is ready"
		};
		if (input.status === "idle" || input.status === "probing") return {
			kind: "error",
			code: "endpoint-unresolved",
			message: "The activated CLI link has not been probed yet. Wait for the probe to finish and retry the call."
		};
		return {
			kind: "error",
			code: input.code === "" ? "cli-probe-failed" : input.code,
			message: input.message === "" ? "the activated CLI link is not available" : input.message
		};
	}
	if (input.remoteDisabled) return {
		kind: "error",
		code: "remote-disabled",
		message: "Remote CDP is disabled by the remoteEnabled switch (the target sequence is preserved). Flip the switch back on, or set cdpMode=local to use a local browser."
	};
	if (!input.hasActive) return {
		kind: "error",
		code: "no-active-target",
		message: "No activated CDP target. Configure a target sequence and activate one in the dsh-browser-cdp settings panel, or set cdpMode=local to use a local browser explicitly."
	};
	if (input.status === "ready" && input.wsUrl !== "") return {
		kind: "inject",
		wsUrl: input.wsUrl,
		targetId: "",
		source: "remote"
	};
	if (input.status === "idle" || input.status === "probing") return {
		kind: "error",
		code: "endpoint-unresolved",
		message: "Activated CDP endpoint has not been probed yet. Wait for the probe to finish and retry the call."
	};
	const detail = input.message === "" ? input.code || "unreachable" : `${input.code}: ${input.message}`.replace(/^:\s*/, "");
	if (input.allowLocalFallback && !input.localLauncherReady) return {
		kind: "error",
		code: "local-launcher-unavailable",
		message: `Activated CDP endpoint is unreachable (${detail}) and local fallback is enabled, but the built-in local launcher is not available in this build. Fix the endpoint or set cdpMode=local.`
	};
	return {
		kind: "error",
		code: input.mode === "remote" ? "remote-unreachable" : "endpoint-unreachable",
		message: `Activated CDP endpoint is unreachable (${detail}). Not falling back to a local browser. Fix/replace the endpoint, pick another target, or enable allowLocalFallback to make the fallback explicit.`
	};
}
function createAttachCache() {
	let state$1 = emptyAttachState();
	return {
		get: () => state$1,
		patch: (next) => {
			state$1 = {
				...state$1,
				...next
			};
			return state$1;
		},
		reset: () => {
			state$1 = emptyAttachState();
		}
	};
}
/** Process-wide attach cache the host half reads synchronously at spawn time. */
const defaultAttachCache = createAttachCache();
/**
* Re-read the MANAGED launcher's state and publish it, **without ever starting
* anything**.
*
* This is the read-only twin of `refreshAttach`'s `mode:'local'` branch, and it
* exists for two callers that must not become a second launch path:
*  - the panel's ⟳ (`/api/cdp-refresh`) — a refresh button that starts a
*    browser would silently defeat `localLaunchPolicy` (the same trap
*    `allowProbeColdStart` already fell into once);
*  - the on-demand preflight — it asks "is it already up?", and only the
*    caller that decided to launch is allowed to launch.
*
* Three outcomes, all honest:
*  - `local`      — nothing recorded / the pid is gone (never started, or died);
*  - `ready`      — the recorded instance answers and has a wsUrl;
*  - `unreachable`— a live pid whose endpoint does not answer (wedged).
*/
async function refreshLocalProbe(input = {}) {
	const cache = input.cache ?? defaultAttachCache;
	const now = input.now ?? (() => Date.now());
	const suggested = {
		...emptyAttachState(),
		mode: "local",
		status: "local",
		targetId: "",
		linkKind: void 0,
		cliPath: void 0,
		cliShape: void 0,
		sdkPath: "",
		endpointSource: void 0,
		engine: void 0,
		resolvedAt: now()
	};
	const info = await localBrowserInfo(void 0, input.launcherIo);
	if (info === null) {
		const record = localBrowserRecord(void 0, input.launcherIo);
		if (record === null) return cache.patch(suggested);
		const diag = await probeEndpoint(record.endpoint, {
			timeoutMs: input.timeoutMs,
			now
		});
		return cache.patch({
			...suggested,
			status: "unreachable",
			endpoint: record.endpoint,
			engine: void 0,
			code: "local-launch-not-ready",
			message: diag.ok ? `managed local browser pid ${record.pid} is recorded but its endpoint answered as a different instance: ${diag.message}` : `managed local browser pid ${record.pid} is recorded but its endpoint did not answer: ${diag.message}`,
			latencyMs: diag.latencyMs
		});
	}
	const probe$6 = await probeEndpoint(info.endpoint, {
		timeoutMs: input.timeoutMs,
		now
	});
	if (probe$6.ok && probe$6.wsUrl) return cache.patch({
		...suggested,
		status: "ready",
		endpoint: info.endpoint,
		wsUrl: probe$6.wsUrl,
		engine: probe$6.engine,
		code: "",
		message: "local mode: managed browser already up",
		latencyMs: probe$6.latencyMs,
		endpointSource: "local"
	});
	return cache.patch({
		...suggested,
		status: "unreachable",
		endpoint: info.endpoint,
		engine: void 0,
		code: "local-launch-not-ready",
		message: `managed local browser pid ${info.pid} is alive but its endpoint did not answer: ${probe$6.message}`,
		latencyMs: probe$6.latencyMs
	});
}
/**
* Re-probe the activated target and publish the outcome into the cache.
*
* `local` mode short-circuits: there is nothing to probe and nothing to write,
* which is exactly why switching to `local` must also invalidate any previously
* injected remote (callers see a fresh state, not a stale one).
*/
async function refreshAttach(input) {
	const cache = input.cache ?? defaultAttachCache;
	const now = input.now ?? (() => Date.now());
	const suggested = {
		...emptyAttachState(),
		mode: input.mode,
		status: input.mode === "local" ? "local" : "idle",
		linkKind: void 0,
		cliPath: void 0,
		cliShape: void 0,
		sdkPath: "",
		endpointSource: void 0,
		engine: void 0
	};
	if (input.mode === "local") {
		suggested.targetId = "";
		suggested.endpoint = "";
		suggested.resolvedAt = now();
		if (input.useLauncher) {
			const launch = await launchLocalBrowser({
				chromePath: input.fallback?.chromePath,
				chromeArgs: input.fallback?.chromeArgs,
				localHeadless: input.fallback?.localHeadless,
				headlessShell: input.fallback?.headlessShell,
				userDataDir: input.fallback?.userDataDir
			}, input.launcherIo);
			if (launch.ok) {
				const localProbe = await probeEndpoint(launch.endpoint, {
					timeoutMs: input.timeoutMs,
					now
				});
				if (localProbe.ok && localProbe.wsUrl) return cache.patch({
					...suggested,
					status: "ready",
					endpoint: launch.endpoint,
					wsUrl: localProbe.wsUrl,
					engine: localProbe.engine,
					code: "",
					message: launch.reused ? "local mode: reused managed browser" : "local mode: managed browser launched",
					latencyMs: localProbe.latencyMs,
					endpointSource: "local"
				});
				return cache.patch({
					...suggested,
					status: "unreachable",
					engine: void 0,
					code: "local-launch-not-ready",
					message: `managed local browser launched but its endpoint did not answer: ${localProbe.message}`
				});
			}
			let advice = "";
			try {
				const livePort = input.liveInstancePort?.() ?? null;
				if (typeof livePort === "number" && livePort > 0) advice = ` — note: another browser instance is live on port ${livePort}; if you meant to drive THAT one, switch cdpMode to remote and point the target at http://127.0.0.1:${livePort}`;
			} catch {}
			return cache.patch({
				...suggested,
				status: "unreachable",
				engine: void 0,
				code: `local-${launch.code}`,
				message: `${launch.message}${advice}`
			});
		}
		return cache.patch(suggested);
	}
	const target = resolveEffectiveLink(input.targets, { activeTargetId: input.activeTargetId })?.link ?? null;
	if (!target) return cache.patch({
		...suggested,
		status: "no-active",
		targetId: input.activeTargetId,
		endpoint: "",
		wsUrl: "",
		code: input.remoteEnabled === false ? "remote-disabled" : "no-active-target",
		message: input.remoteEnabled === false ? "remote CDP is disabled by the remoteEnabled switch; the target sequence is preserved and can be re-enabled at any time" : input.activeTargetId === "" ? "no activated target in the sequence" : "the activated entry is disabled or gone and no enabled link can take over; enable a link, activate one, or set cdpMode=local",
		resolvedAt: now()
	});
	const runtime = runtimeOf(target.kind);
	if (!runtime) return cache.patch({
		...suggested,
		status: "unreachable",
		targetId: target.id,
		endpoint: "",
		wsUrl: "",
		code: "unknown-link-kind",
		message: `no runtime is registered for link kind "${String(target.kind)}"`,
		resolvedAt: now()
	});
	if (input.remoteEnabled === false && !runtime.localOnly) return cache.patch({
		...suggested,
		status: "no-active",
		targetId: input.activeTargetId,
		endpoint: "",
		wsUrl: "",
		code: "remote-disabled",
		message: "remote CDP is disabled by the remoteEnabled switch; the target sequence is preserved and can be re-enabled at any time",
		resolvedAt: now()
	});
	return runtime.probe({
		input,
		cache,
		suggested,
		link: target,
		now
	});
}

//#endregion
//#region src/runtime/stats.ts
const makeBucket = () => ({
	total: 0,
	byReason: {},
	lastAt: 0
});
/** Latency buckets in ms; last one is the overflow. Cover 300ms probes and 2.6s frames. */
const LATENCY_EDGES = [
	50,
	150,
	300,
	800,
	2e3,
	5e3
];
const fresh = () => ({
	startedAt: Date.now(),
	probe: makeBucket(),
	tick: makeBucket(),
	frame: makeBucket(),
	queue: makeBucket(),
	lastProbeLatencyMs: 0,
	probeLatency: LATENCY_EDGES.map(() => 0).concat(0),
	lastError: ""
});
let state = fresh();
function bump(bucket, reason) {
	bucket.total += 1;
	bucket.byReason[reason] = (bucket.byReason[reason] ?? 0) + 1;
	bucket.lastAt = Date.now();
}
/**
* An attach probe pass. `latencyMs` is optional so a caller that only knows
* "this happened" still counts; the pass-level helper in index.ts passes it.
*/
function bumpProbe(reason, latencyMs) {
	bump(state.probe, reason);
	if (typeof latencyMs === "number" && Number.isFinite(latencyMs) && latencyMs >= 0) {
		state.lastProbeLatencyMs = Math.round(latencyMs);
		let index = LATENCY_EDGES.findIndex((edge) => latencyMs <= edge);
		if (index === -1) index = LATENCY_EDGES.length;
		state.probeLatency[index] = (state.probeLatency[index] ?? 0) + 1;
	}
}
/**
* One scheduler tick. Call `bumpTick('scheduled')` when the timer fires, then
* exactly one terminal reason (`ran` / any skip reason) — that pairing is what
* makes the dropped-vs-ran invariant meaningful.
*/
function bumpTick(reason) {
	bump(state.tick, reason);
}
/** One frame landed (`ok`) or was skipped for `reason`. */
function bumpFrame(reason) {
	bump(state.frame, reason);
}
/** One queue decision: `enqueued` / `replaced` / `rejected`. */
function bumpQueue(reason) {
	bump(state.queue, reason);
}
/** Remember the newest failure so the doctor can quote it verbatim. */
function noteStatsError(message) {
	state.lastError = String(message).slice(0, 300);
}
/**
* Read-only view. `tick.dropped` is derived (`total - ran`) rather than counted
* separately, so a caller that forgets a terminal reason shows up as an
* inconsistency instead of a plausible-looking zero.
*/
function snapshotStats() {
	const tickScheduled = state.tick.byReason.scheduled ?? 0;
	const tickRan = state.tick.byReason.ran ?? 0;
	const tickDropped = Math.max(0, tickScheduled - tickRan);
	return {
		startedAt: state.startedAt,
		uptimeMs: Date.now() - state.startedAt,
		probe: {
			passes: state.probe.total,
			byReason: { ...state.probe.byReason },
			lastAt: state.probe.lastAt,
			lastLatencyMs: state.lastProbeLatencyMs,
			latencyBuckets: {
				edges: LATENCY_EDGES,
				counts: [...state.probeLatency]
			}
		},
		tick: {
			scheduled: tickScheduled,
			ran: tickRan,
			dropped: tickDropped,
			byReason: { ...state.tick.byReason },
			lastAt: state.tick.lastAt,
			consistent: tickRan <= tickScheduled
		},
		frame: {
			total: state.frame.total,
			byReason: { ...state.frame.byReason },
			lastAt: state.frame.lastAt
		},
		queue: {
			total: state.queue.total,
			byReason: { ...state.queue.byReason },
			lastAt: state.queue.lastAt
		},
		lastError: state.lastError
	};
}
/** Drop everything (tests, and a fresh mount after dispose). */
function resetStats() {
	state = fresh();
}

//#endregion
//#region src/runtime/focus.ts
function createFocusStore(now = () => Date.now()) {
	let focus = null;
	const listeners = /* @__PURE__ */ new Set();
	const emit = () => {
		for (const listener of listeners) listener(focus);
	};
	return {
		get: () => focus,
		set(targetId, source, at, sessionId) {
			const id = String(targetId ?? "").trim();
			const sid = typeof sessionId === "string" && sessionId.trim() !== "" ? sessionId.trim() : void 0;
			if (id === "") {
				if (focus === null) return null;
				focus = null;
				emit();
				return null;
			}
			if (focus !== null && focus.targetId === id && focus.source === source && focus.sessionId === sid) {
				focus = {
					...focus,
					at: at ?? now()
				};
				return focus;
			}
			focus = {
				...sid === void 0 ? {} : { sessionId: sid },
				targetId: id,
				source,
				at: at ?? now()
			};
			emit();
			return focus;
		},
		clear() {
			if (focus === null) return;
			focus = null;
			emit();
		},
		isStale(known) {
			if (focus === null) return false;
			return !known.includes(focus.targetId);
		},
		onChange(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		}
	};
}
/** Process-wide focus, mirroring `defaultAttachCache`'s lifetime. */
const defaultFocusStore = createFocusStore();
function createSessionFocusStores() {
	const slots$1 = /* @__PURE__ */ new Map();
	return {
		for(sessionId) {
			const key = String(sessionId ?? "").trim();
			let store = slots$1.get(key);
			if (!store) {
				store = createFocusStore();
				slots$1.set(key, store);
			}
			return store;
		},
		clear() {
			slots$1.clear();
		},
		sessionIds() {
			return [...slots$1.keys()];
		}
	};
}
/** Process-wide session slots. */
const sessionFocusStores = createSessionFocusStores();
/**
* Pull a target id out of a tool result, if it carries one.
*
* The operation face already knows which tab it just drove (`page.info()` and
* `bcdp_tab` both report it); without this the panel would keep highlighting the
* previous tab until the next spaces poll and the next click. Deliberately
* forgiving: any of the three known shapes, or nothing — a tool that does not
* report a tab simply does not move the focus.
*/
function focusIdFrom(value) {
	if (value === null || typeof value !== "object") return null;
	const record = value;
	const candidates = [
		record.page?.targetId,
		record.tab?.targetId,
		record.targetId
	];
	for (const candidate of candidates) if (typeof candidate === "string" && candidate.trim() !== "") return candidate.trim();
	return null;
}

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
const CLIENT_BUILD = "1.37.8";

//#endregion
//#region src/cast/worker-supervisor.ts
function createWorkerSupervisor(deps) {
	const rateLimitMs = typeof deps.rateLimitMs === "number" && deps.rateLimitMs >= 0 ? deps.rateLimitMs : 8e3;
	let lastAttempt = -Infinity;
	let inFlight = null;
	/** Pids this supervisor spawned and still believes it owns. */
	const owned = /* @__PURE__ */ new Set();
	async function healthy(state$1) {
		if (state$1.pid === null || state$1.port === null) return false;
		if (!deps.isAlive(state$1.pid)) return false;
		try {
			return await deps.probeHealth(state$1.port);
		} catch {
			return false;
		}
	}
	async function run() {
		const state$1 = await deps.readState().catch(() => ({
			pid: null,
			port: null
		}));
		if (await healthy(state$1)) return state$1.port;
		const now = deps.now();
		if (now - lastAttempt <= rateLimitMs) return null;
		lastAttempt = now;
		const doomed = /* @__PURE__ */ new Set();
		if (state$1.pid !== null && deps.isAlive(state$1.pid)) doomed.add(state$1.pid);
		for (const pid of owned) if (pid !== state$1.pid && deps.isAlive(pid)) doomed.add(pid);
		for (const pid of doomed) {
			try {
				await deps.terminate(pid);
			} catch {}
			owned.delete(pid);
		}
		let spawned = null;
		try {
			spawned = await deps.spawn();
		} catch {
			spawned = null;
		}
		if (spawned === null) return null;
		if (spawned.pid !== null) owned.add(spawned.pid);
		return spawned.port;
	}
	return function ensureWorker() {
		if (inFlight !== null) return inFlight;
		const promise = run().finally(() => {
			if (inFlight === promise) inFlight = null;
		});
		inFlight = promise;
		return promise;
	};
}

//#endregion
//#region src/cast/panel-audit.ts
/** Longest `target` the log keeps; longer values are marked, not silently shortened. */
const TARGET_MAX = 120;
/** Longest `reason` the log keeps. */
const REASON_MAX = 240;
/**
* The file this plugin owns. It sits beside the launcher cache (`launcher.json`, the browser
* binaries) because that directory is already the plugin's state root; no new convention is
* invented for the log.
*/
function panelAuditPath(home) {
	if (home !== void 0) return join(home, ".dsh", "cache", "dsh-browser-cdp", "panel-audit.log");
	return join(pluginCacheRoot(), "panel-audit.log");
}
/** Truncate with an explicit marker so a reader can tell "short value" from "cut value". */
function clip$1(value, max) {
	if (value.length <= max) return value;
	return `${value.slice(0, max - 1)}…`;
}
/**
* Build the one line. Pure and deterministic given `now`, which is what lets the test assert the
* exact bytes rather than a regex.
*/
function auditLine(entry, now = Date.now()) {
	const record = {
		ts: entry.ts ?? now,
		actor: entry.actor === "agent" ? "agent" : "human",
		tool: clip$1(String(entry.tool ?? ""), 60),
		action: clip$1(String(entry.action ?? ""), 40)
	};
	if (entry.level !== void 0) record.level = entry.level;
	if (entry.door !== void 0) record.door = entry.door;
	if (entry.effect !== void 0) record.effect = entry.effect;
	if (entry.target !== void 0) record.target = clip$1(String(entry.target), TARGET_MAX);
	if (entry.reason !== void 0) record.reason = clip$1(String(entry.reason), REASON_MAX);
	if (entry.payloadLen !== void 0) record.payloadLen = Math.max(0, Math.trunc(Number(entry.payloadLen) || 0));
	return JSON.stringify(record);
}
/**
* Append one line. Never throws and never blocks on a caller's decision:
*   { ok: true }                 the line is on disk;
*   { ok: false, unlogged: true } no record exists, and the result must say so.
*/
function appendPanelAudit(entry, deps = {}) {
	const file = deps.dir ? join(deps.dir, "panel-audit.log") : panelAuditPath();
	const append = deps.append ?? ((f, text) => appendFileSync(f, text, "utf8"));
	const mkdir$1 = deps.mkdir ?? ((d) => {
		mkdirSync(d, { recursive: true });
	});
	let line;
	try {
		line = auditLine(entry, deps.now ? deps.now() : Date.now()) + "\n";
	} catch (err$1) {
		return {
			ok: false,
			unlogged: true,
			file,
			error: String(err$1?.message ?? err$1)
		};
	}
	try {
		mkdir$1(dirname(file));
		append(file, line);
		return {
			ok: true,
			file
		};
	} catch (err$1) {
		return {
			ok: false,
			unlogged: true,
			file,
			error: String(err$1?.message ?? err$1)
		};
	}
}
/**
* The narrow view a tool result needs: never the path, never the error text (a host path can leak
* a user name into a model context for no benefit), only whether the line exists.
*/
function auditOutcome(result) {
	return result.ok ? "logged" : "unlogged";
}

//#endregion
//#region src/cast/panel-audit-wire.ts
/** The line's operation names. Stable strings: a reader groups by them. */
const PANEL_ACTIONS = {
	click: "click",
	scroll: "scroll",
	type: "type",
	tabSwitch: "tab-switch",
	tabClose: "tab-close",
	navigate: "navigate",
	windowSize: "window-size"
};
/** The pointer/IME classes, keyed by the class they share a name with. */
const INPUT_ACTION = {
	click: PANEL_ACTIONS.click,
	scroll: PANEL_ACTIONS.scroll,
	type: PANEL_ACTIONS.type
};
/**
* Map one `/api/bcdp/input` payload `type` onto a class. Returns null for
* anything that is not an operator mutation (a hover, an unknown value), so the
* caller can skip the write instead of logging noise.
*/
function classifyInputType(type) {
	switch (type) {
		case "mousePressed":
		case "mouseReleased": return "click";
		case "mouseWheel": return "scroll";
		case "insertText":
		case "keyDown":
		case "keyUp": return "type";
		default: return null;
	}
}
/**
* How much of the operator's payload the action carried. Only the classes that
* can carry content report a number; a click or a scroll is 0 because nothing
* was handed over.
*/
function payloadLength(body) {
	if (typeof body.text === "string") return body.text.length;
	if (typeof body.key === "string") return body.key.length;
	return 0;
}
/** A target label a reader can locate the row by: the tab id, never a page body. */
function targetLabel(body) {
	return typeof body.targetId === "string" ? body.targetId.trim() : "";
}
/**
* The short reason a refused panel action keeps. Only `reason` / `code` /
* `error` are consulted and only as strings -- the line must never grow a field
* that copies a whole response body into the log.
*/
function refusalReason(payload) {
	if (payload === null || typeof payload !== "object") return "";
	const body = payload;
	for (const key of [
		"reason",
		"code",
		"error"
	]) {
		const value = body[key];
		if (typeof value === "string" && value !== "") return value;
	}
	return "";
}
/**
* Write one line for one panel intention. Never throws and never refuses the
* action: the result only says whether a record exists.
*/
function recordPanelAction(site, deps = {}) {
	return auditOutcome(appendPanelAudit({
		actor: "human",
		tool: "panel",
		action: site.action,
		level: site.level ?? null,
		door: site.door ?? null,
		effect: site.ok ? "dispatched" : "refused",
		target: site.target ?? "",
		reason: site.reason ?? "",
		payloadLen: site.payloadLen ?? 0
	}, deps));
}
/** The site of a `/api/bcdp/input` request, ready to record. */
function inputAuditSite(body, outcome) {
	const kind = classifyInputType(body.type);
	if (kind === null) return null;
	return {
		kind,
		action: INPUT_ACTION[kind],
		target: targetLabel(body),
		ok: outcome.ok,
		door: outcome.door ?? "worker",
		reason: outcome.reason ?? "",
		payloadLen: payloadLength(body)
	};
}
/**
* The site of a whole-route panel action (tab close, tab switch, navigate,
* window-size): the target is the tab id, and the refusal reason is read from
* the decoded response rather than invented here.
*/
function routeAuditSite(kind, action, body, outcome) {
	return {
		kind,
		action,
		target: targetLabel(body),
		ok: outcome.status < 400,
		door: outcome.door ?? "http",
		reason: outcome.status < 400 ? "" : refusalReason(outcome.payload),
		payloadLen: 0
	};
}
/**
* Attach the audit verdict to a response body -- but ONLY when no line exists.
*
* A successful write adds nothing: the response shape stays byte-identical for
* every caller, which is what keeps existing panel code from having to learn a
* new field. A failed write adds `audit: "unlogged"` so the caller (and the
* incident reviewer reading the response) learns that this action has no record.
*/
function withAudit(body, outcome) {
	if (outcome === "logged") return body;
	if (body === null || typeof body !== "object" || Array.isArray(body)) return {
		ok: false,
		audit: "unlogged"
	};
	return {
		...body,
		audit: "unlogged"
	};
}

//#endregion
//#region src/cast/handoff-lease.ts
/**
* The failure code a tool call gets while a person holds the page.
*
* DELIBERATELY THE EXISTING `USER_CONTROLLING`, not a second word for the same condition: `src/errors.ts`
* already classifies this state, gives it `retry: 'never'` and points the model at `bcdp_space
* op=takeover`. A parallel `handoff_active` code would have been normalised straight back to this one
* (the classifier keys on the word "handoff"), so the wire would have carried two names for one state --
* exactly the drift the human-check extraction removed elsewhere.
*/
const HANDOFF_ACTIVE = "USER_CONTROLLING";
/** Default hold: ten minutes. Long enough for a login + 2FA, short enough that a forgotten panel
*  returns control before lunch. */
const DEFAULT_LEASE_TTL_MS = 600 * 1e3;
/** Hard floor/ceiling for a caller-supplied ttl. A 0ms lease is a bug, a day-long one is a leak. */
const MIN_LEASE_TTL_MS = 1e3;
const MAX_LEASE_TTL_MS = 3600 * 1e3;
/** Clamp a caller-supplied ttl into the allowed window instead of trusting it. */
function clampTtl(ttlMs) {
	const value = typeof ttlMs === "number" && Number.isFinite(ttlMs) ? Math.trunc(ttlMs) : DEFAULT_LEASE_TTL_MS;
	if (value < MIN_LEASE_TTL_MS) return MIN_LEASE_TTL_MS;
	if (value > MAX_LEASE_TTL_MS) return MAX_LEASE_TTL_MS;
	return value;
}
/**
* Create one lease. The state is intentionally tiny (owner + three timestamps): everything else in
* `status()` is derived, so a snapshot can never contradict the state that produced it.
*/
function createHandoffLease(deps = {}) {
	const now = deps.now ?? (() => Date.now());
	let owner = "none";
	let since = 0;
	let expiresAt = null;
	let lastHumanAt = null;
	let lastAgentAt = null;
	/** Sticky: the last human lease ended by TIME rather than by a release. */
	let expired = false;
	function snapshot$1() {
		const at = now();
		if (owner === "human" && expiresAt !== null && at >= expiresAt) {
			expired = true;
			owner = "agent";
			since = expiresAt;
			expiresAt = null;
			lastAgentAt = expiresAt;
		}
		const live = owner === "human" && expiresAt !== null;
		return {
			owner,
			since,
			expiresAt: live ? expiresAt : null,
			remainingMs: live && expiresAt !== null ? Math.max(0, expiresAt - at) : 0,
			lastHumanAt,
			lastAgentAt,
			handoffActive: live,
			expired
		};
	}
	function acquire(next, opts = {}) {
		const at = now();
		const state$1 = snapshot$1();
		if (next === "human") {
			const ttl = clampTtl(opts.ttlMs);
			const changed$1 = state$1.owner !== "human";
			if (changed$1) since = at;
			owner = "human";
			expiresAt = (changed$1 ? at : Math.max(state$1.expiresAt ?? at, at)) + ttl;
			lastHumanAt = at;
			expired = false;
			return {
				ok: true,
				changed: changed$1,
				snapshot: snapshot$1()
			};
		}
		if (state$1.handoffActive && opts.force !== true) return {
			ok: false,
			code: HANDOFF_ACTIVE,
			snapshot: state$1,
			retryInMs: state$1.remainingMs
		};
		const changed = state$1.owner !== "agent";
		if (changed) since = at;
		owner = "agent";
		expiresAt = null;
		lastAgentAt = at;
		if (state$1.handoffActive) expired = false;
		return {
			ok: true,
			changed,
			snapshot: snapshot$1()
		};
	}
	function release() {
		const at = now();
		owner = "agent";
		since = at;
		expiresAt = null;
		lastAgentAt = at;
		expired = false;
		return snapshot$1();
	}
	return {
		acquire,
		release,
		status: snapshot$1
	};
}

//#endregion
//#region src/cast/handoff.ts
/** The lease the panel and the tool layer share. */
const panelLease = createHandoffLease();
/**
* Tools that stay callable while a human holds the page.
*
* `bcdp_space` owns the takeover/release verbs (a refused "release" would be a trap), `bcdp_status` is
* read-only and is how the model learns something is wrong, and `bcdp_help` touches nothing. Everything
* else can change the page, and a page a person is typing into is not the model's to change.
*/
const HANDOFF_EXEMPT_TOOLS = new Set([
	"bcdp_space",
	"bcdp_status",
	"bcdp_help"
]);
/**
* Channels where the lease may actually REFUSE a tool call.
*
* Enforcement is only honest where a person can really drive the page: the CDP panel injects clicks and
* keys, so a human lease there means "hands off". On the CLI channels (`ego-cli`, `tabbit-cli`) and the
* headless engines the panel is a viewer — nobody can act through it, so refusing would only stall the
* agent behind a person who has no way to take over. Those channels get the advisory note instead
* (task_35). The rule is by CAPABILITY, not by name: adding a channel that can inject input means adding
* it here, which is exactly the decision worth reviewing.
*/
const HANDOFF_ENFORCED_KINDS = new Set(["cdp"]);
/** Does this link kind let a person act through the panel? Unknown kinds answer `false` (advisory). */
function handoffEnforced(linkKind) {
	const kind = typeof linkKind === "string" ? linkKind.trim().toLowerCase() : "";
	return HANDOFF_ENFORCED_KINDS.has(kind);
}
/**
* The note an advisory channel appends to its result: it says the same thing the refusal would, minus
* the refusal. The call already ran, so the wording must not imply it was held back.
*/
function handoffAdvisoryNote(toolName, linkKind, lease = panelLease) {
	if (HANDOFF_EXEMPT_TOOLS.has(toolName)) return null;
	const state$1 = lease.status();
	if (!state$1.handoffActive) return null;
	const channel = typeof linkKind === "string" && linkKind.trim() !== "" ? linkKind.trim() : "this engine";
	return `handoff_advisory: a person holds the page lease (${Math.ceil(state$1.remainingMs / 1e3)}s left) but ${channel} cannot take input from the panel, so this call was NOT blocked. It ran normally; the note exists so you know a human may be looking at the same page. Nothing was queued and nothing will be replayed.`;
}
/** The refusal the tool layer returns, or null when this call may proceed. */
function handoffGate(toolName, lease = panelLease, opts = {}) {
	if (HANDOFF_EXEMPT_TOOLS.has(toolName)) return null;
	if (opts.enforce === false) return null;
	const state$1 = lease.status();
	if (!state$1.handoffActive) return null;
	return {
		ok: false,
		code: HANDOFF_ACTIVE,
		retry: "never",
		handoffActive: true,
		retryInMs: state$1.remainingMs,
		text: `USER_CONTROLLING (handoff_active): a person is driving this browser right now (lease has ${Math.ceil(state$1.remainingMs / 1e3)}s left). Nothing was dispatched and nothing was queued. Either wait for the page to be handed back, or call bcdp_space({op:"takeover"}) to take control explicitly.`
	};
}
/** The panel's three verbs over one lease. */
function panelHandoff(op, body, lease = panelLease) {
	if (op === "takeover") {
		const out = lease.acquire("human", { ttlMs: typeof body.ttlMs === "number" ? body.ttlMs : void 0 });
		if (!out.ok) return {
			status: 409,
			payload: {
				ok: false,
				code: out.code,
				lease: out.snapshot
			}
		};
		return {
			status: 200,
			payload: {
				ok: true,
				op,
				changed: out.changed,
				lease: out.snapshot
			}
		};
	}
	if (op === "release") return {
		status: 200,
		payload: {
			ok: true,
			op,
			lease: lease.release()
		}
	};
	if (op === "status" || op === "") return {
		status: 200,
		payload: {
			ok: true,
			op: "status",
			lease: lease.status()
		}
	};
	return {
		status: 400,
		payload: {
			ok: false,
			error: "op must be takeover | release | status"
		}
	};
}

//#endregion
//#region src/support/support-notice.ts
/** How long a support call stays on screen. Long enough to be seen on the 5s panel poll, short enough
*  that a finished dialog does not leave a permanent badge claiming the machine is busy. */
const SUPPORT_NOTICE_MS = 2e4;
let last = null;
/** Record one finished support call. Called from the channel itself so no caller can forget. */
function noteSupportCall(note) {
	last = {
		...note,
		at: typeof note.at === "number" && note.at > 0 ? note.at : Date.now()
	};
	return last;
}
/** The current notice, resolved against `now`. Expired notices answer `active: false` and no text. */
function supportNotice(now = Date.now()) {
	if (!last) return {
		active: false,
		text: ""
	};
	const age = Math.max(0, now - last.at);
	if (age > SUPPORT_NOTICE_MS) return {
		active: false,
		text: ""
	};
	const ageSec = Math.floor(age / 1e3);
	return {
		active: true,
		text: supportNoticeText(last, ageSec),
		tool: last.tool,
		caller: last.caller,
		ok: last.ok,
		refusal: last.refusal,
		ageSec
	};
}
/**
* The sentence itself, kept pure so a test can pin the wording.
*
* It names the TOOL and the CALLER but never the arguments: the arguments can carry a path, and the
* panel is rendered on a page the model can read.
*/
function supportNoticeText(note, ageSec) {
	const who = note.caller ? ` (${note.caller})` : "";
	const when = ageSec <= 1 ? "just now" : `${ageSec}s ago`;
	if (note.ok) return `Desktop support: ${note.tool}${who} answered ${when}. The desktop side acted on a native window, not on this page.`;
	return `Desktop support refused: ${note.tool}${who} · ${note.refusal ?? "no reason given"} · ${when}.`;
}

//#endregion
//#region src/cast-server.ts
const WORKER_BIN = fileURLToPath(new URL("../bin/cdp-cast-worker.mjs", import.meta.url));
const FENCE_MODES = [
	"host",
	"pass",
	"loopback"
];
/** 401/403 unless the legacy `dsh-auth-*` cookie carry-over is present. */
function legacyTrusted(req) {
	return /(?:^|;\s*)dsh-auth-[^=]+=/.test(String(req.headers.cookie ?? ""));
}
/** Probe the host's trust shape; `BCDP_TRUST_FENCE_MODE` is the escape hatch. */
function detectFenceMode(connection) {
	const forced = String(process.env["BCDP_TRUST_FENCE_MODE"] ?? "").toLowerCase();
	if (FENCE_MODES.includes(forced)) return forced;
	if (connection === void 0 || connection === null) return "loopback";
	if (typeof connection.requestRejection === "function") return "host";
	return "pass";
}
/** Apply one fence mode; a throwing host fence degrades to the closed cookie check. */
function hostFence(mode, req, connection) {
	if (mode === "pass") return void 0;
	if (mode === "host" && typeof connection?.requestRejection === "function") try {
		return connection.requestRejection({ headers: req.headers });
	} catch {}
	return legacyTrusted(req) ? void 0 : 401;
}
let attachWsUrl = null;
/** Engine of the attached endpoint, published next to it. */
let attachEngine = null;
/**
* The active ego-cli frame poller, published by initCastServer so the tool-side
* doctor can report the current frame source without threading the instance
* through every registration. Null when no cast server is wired (headless host).
*/
let activeCliPoller = null;
/** Frame-source status for bcdp_doctor: running + the newest frame's age. */
function getCliPollStatus() {
	if (!activeCliPoller || !activeCliPoller.isRunning()) return {
		running: false,
		lastFrameAgeMs: null,
		frameSeq: 0,
		health: activeCliPoller ? activeCliPoller.getStatus() : null
	};
	const f = activeCliPoller.getFrame();
	return {
		running: true,
		lastFrameAgeMs: f ? Math.max(0, Date.now() - f.updatedAt) : null,
		frameSeq: f ? f.seq : 0,
		health: activeCliPoller.getStatus()
	};
}
/**
* Publish the currently resolved endpoint for the worker. Called by the host
* half whenever the ACTIVATED target changes (new target, new endpoint, or
* mode switching away from remote). Returns true when the value actually
* changed, which is the caller's signal that the worker must be recycled.
* The engine rides along so a spawned worker gets its capability projection
* via env (`BCDP_CDP_ENGINE`) instead of re-deriving it.
*/
function setAttachEndpoint(wsUrl, engine = null) {
	const next = wsUrl && wsUrl !== "" ? wsUrl : null;
	const nextEngine = next === null ? null : engine;
	if (next === attachWsUrl && nextEngine === attachEngine) return false;
	attachWsUrl = next;
	attachEngine = nextEngine;
	return true;
}
/** The endpoint the worker should attach to right now (null = none). */
function getAttachEndpoint() {
	return attachWsUrl;
}
/** The engine of the attached endpoint (null = none attached). */
function getAttachEngine() {
	return attachEngine;
}
/**
* Stop a running worker so the next request respawns it with the new argv
* seed (T2.4: an activation change must take effect on a live panel, not only
* after a host restart). Kills only the pid WE spawned (per our namespaced state file) —
* never a name-matched sweep, which previously took out the DSH subprocess
* runner along with our own tree (issues #34 defect 2 / #40).
*/
async function recycleWorker(_reason) {
	const state$1 = await knownWorkerState();
	if (state$1.pid === null || !isProcessAlive$1(state$1.pid)) return false;
	try {
		process.kill(state$1.pid, "SIGTERM");
	} catch {
		try {
			process.kill(state$1.pid, "SIGKILL");
		} catch {
			return false;
		}
	}
	return true;
}
const EGO_SPACES_ROUTE = "/api/bcdp/spaces";
const EGO_STREAM_ROUTE = "/api/bcdp/stream";
const EGO_HEALTH_ROUTE = "/api/bcdp/health";
const EGO_CLOSE_ROUTE = "/api/bcdp/close";
const EGO_FLUSH_ROUTE = "/api/bcdp/flush";
const EGO_RAISE_ROUTE = "/api/bcdp/raise";
const EGO_MARKS_ROUTE = "/api/bcdp/marks";
const EGO_PICK_ROUTE = "/api/bcdp/pick";
const EGO_LOGIN_IMPORT_ROUTE = "/api/bcdp/login-import";
const EGO_INPUT_ROUTE = "/api/bcdp/input";
/** The panel's ownership switch: takeover / release / status over the shared handoff lease. */
const EGO_HANDOFF_ROUTE = "/api/bcdp/handoff";
const EGO_WATCH_START_ROUTE = "/api/bcdp/watch/start";
const EGO_WATCH_SWITCH_ROUTE = "/api/bcdp/watch/switch";
const EGO_WATCH_STOP_ROUTE = "/api/bcdp/watch/stop";
const EGO_WATCH_STATUS_ROUTE = "/api/bcdp/watch/status";
/** Operation focus: which tab the next tool call drives (host-owned). */
const EGO_FOCUS_ROUTE = "/api/bcdp/focus";
/** Host-local counters for the automatic sources (probe / tick / frame / queue). */
const EGO_STATS_ROUTE = "/api/bcdp/stats";
/**
* "Sync the active object now" — the panel's ⟳.
*
* Clicking it must not require a tool call: after a host restart the tab strip can
* be filled from a read-only inventory (tabbit) or a fresh attach pass (cdp).
*/
const EGO_SYNC_ROUTE = "/api/bcdp/sync";
/**
* Client → host handshake: "this is the build I am running".
*
* The renderer can keep a cached bundle across host upgrades (the module URL's
* revision does not track file contents), so "did my UI fix ship?" was
* unanswerable from the outside. The client reports its build here; the host logs
* it (visible in the app log without any auth) and echoes it in /api/bcdp/stats.
*/
const EGO_HELLO_ROUTE = "/api/bcdp/hello";
/**
* One frame of ONE tab, on demand.
*
* Frames used to follow only the active tab, so any other tab sat on "暂无截图"
* forever no matter what the user clicked. This is the per-object counterpart of
* the 3 s polls.
*/
const EGO_CAPTURE_ROUTE = "/api/bcdp/capture";
const EGO_SCREENSHOT_ROUTE = "/api/bcdp/screenshot";
const EGO_VIDEO_ROUTE = "/api/bcdp/video";
const EGO_VIDEO_STATUS_ROUTE = "/api/bcdp/video/status";
const EGO_CLI_FRAME_ROUTE = "/api/bcdp/cli-frame";
/** Synthetic target id the panel shows for the single CLI fallback frame. */
const CLI_FRAME_TARGET_ID = "__cli_frame__";
let toolCallCount = 0;
/**
* `/api/bcdp/watch/*` accounting.
*
* `refused` counts the CLI-channel answers. It is the cheapest proof that the
* 1728-request 409 storm is gone: the old client stopped retrying as soon as the
* route answered 200, and the new client never asks at all.
*/
let watchCalls = 0;
let watchRefused = 0;
function getWatchCounters() {
	return {
		calls: watchCalls,
		refused: watchRefused
	};
}
/** Last build the panel reported via /api/bcdp/hello (+ when). Out-of-band proof
* of which client bundle is actually running; also echoed in /api/bcdp/stats. */
let lastClientBuild = "";
let lastClientAt = 0;
let reportedClientBuild = "";
const sseClients = /* @__PURE__ */ new Set();
/** Timestamp of the last bcdp_* tool call — the idle reaper's activity signal. */
let lastEgoActivity = 0;
function getLastEgoActivity() {
	return lastEgoActivity;
}
const activityListeners = /* @__PURE__ */ new Set();
/**
* 面板活动药丸的动作词（与页面内覆盖层的词表同义，但**故意分开维护**）。
*
* 为什么 host 侧也要一份：客户端 bundle 与 host 是两条独立产物，客户端不能
* `import` 这个模块；而让两边各自硬编码又必然漂移。取舍是——**host 侧是唯一
* 真源**（它查表后把 {zh,en} 塞进 SSE payload），客户端只负责显示，
* 所以客户端的词永远跟着 host 走，页面角标那份则是独立的、只影响页面。
*
* 未列入的工具（`bcdp_status`、`bcdp_help` 这类元工具）没有动作词：它们不改
* 页面，"正在读取页面"对它们来说是假话，宁可不显示药丸。
*/
const TOOL_ACTION_LABELS = {
	bcdp_snapshot: {
		zh: "正在读取页面",
		en: "Reading page"
	},
	bcdp_page_info: {
		zh: "正在读取页面",
		en: "Reading page"
	},
	bcdp_js: {
		zh: "正在执行脚本",
		en: "Running script"
	},
	bcdp_script: {
		zh: "正在执行脚本",
		en: "Running script"
	},
	bcdp_click: {
		zh: "正在点击",
		en: "Clicking"
	},
	bcdp_fill: {
		zh: "正在输入",
		en: "Typing"
	},
	bcdp_key: {
		zh: "正在按键",
		en: "Pressing keys"
	},
	bcdp_scroll: {
		zh: "正在滚动",
		en: "Scrolling"
	},
	bcdp_navigate: {
		zh: "正在打开页面",
		en: "Navigating"
	},
	bcdp_screenshot: {
		zh: "正在截图",
		en: "Screenshot"
	},
	bcdp_hover: {
		zh: "正在悬停",
		en: "Hovering"
	},
	bcdp_select: {
		zh: "正在选择",
		en: "Selecting"
	},
	bcdp_check: {
		zh: "正在勾选",
		en: "Checking"
	},
	bcdp_drag: {
		zh: "正在拖拽",
		en: "Dragging"
	},
	bcdp_wait: {
		zh: "正在等待",
		en: "Waiting"
	},
	bcdp_tab: {
		zh: "正在切换标签页",
		en: "Tab"
	},
	bcdp_upload: {
		zh: "正在上传",
		en: "Uploading"
	},
	bcdp_download: {
		zh: "正在下载",
		en: "Downloading"
	}
};
/**
* Subscribe to "one bcdp_* call just landed".
* @returns the unsubscribe function.
*/
function onEgoActivity(cb) {
	activityListeners.add(cb);
	return () => {
		activityListeners.delete(cb);
	};
}
function markEgoToolCall(sessionId, toolName) {
	toolCallCount += 1;
	lastEgoActivity = Date.now();
	for (const cb of [...activityListeners]) try {
		cb(sessionId);
	} catch {}
	const label = toolName === void 0 ? void 0 : TOOL_ACTION_LABELS[toolName];
	let payload = sessionId === void 0 || sessionId === "" ? { count: toolCallCount } : {
		count: toolCallCount,
		sessionId
	};
	if (label !== void 0) payload = {
		...payload,
		label
	};
	const frame = `event: tool-call\ndata: ${JSON.stringify(payload)}\n\n`;
	for (const res of sseClients) try {
		res.write(frame);
	} catch {
		removeSseClient(res);
	}
}
/**
* Push one capture CYCLE into the live stream: 全模式 sends one image per tab,
* 仅激活 sends exactly one. Every image is its own `frame` event keyed by
* `targetId`, so the client caches a picture per tab and the strip can show the
* right one when the user switches — the active tab's image is the one the
* panel outlines.
*/
function broadcastCliFrames(images, spaces, at, staleAfterMs) {
	if (images.length === 0) return;
	const stamp = at ?? Date.now();
	lastCliFrames = images;
	lastCliFrameAt = stamp;
	lastCliFrameRealAt = stamp;
	if (typeof staleAfterMs === "number" && staleAfterMs > 0) cliFrameStaleAfterMs = staleAfterMs;
	lastCliSpaces = spaces && spaces.length > 0 ? spaces : null;
	writeCliImages(images, stamp);
}
/** Tab inventory supplied by the newest frame broadcast (null = synthetic row). */
let lastCliSpaces = null;
/**
* How old a frame may be before the panel must label it stale (server-driven so
* the client does not hard-code the poll cadence). 0 = let the client decide.
*/
let cliFrameStaleAfterMs = 0;
/**
* Push a SPACES-ONLY update to the panel.
*
* Frame broadcasts are the usual carrier, but they early-return when there is
* no image (blank page, capture skipped). Structural changes — a tab closed, a
* task recycled — must still reach the strip immediately instead of waiting for
* the next successful capture.
*/
function broadcastCliSpaces(rows) {
	lastCliSpaces = rows.length > 0 ? rows : null;
	if (sseClients.size === 0) return;
	const chunk = `event: spaces\ndata: ${JSON.stringify(rows)}\n\n`;
	for (const client of sseClients) try {
		client.write(chunk);
	} catch {}
}
/**
* How many panels are currently subscribed to the CLI-channel SSE stream.
*
* The automatic sources read this: a frame nobody will ever see must not spend
* the backend's shared budget (Tabbit: one `nodejs` receipt per capture, 1024
* per task — measured to starve the tool path in ~51 minutes of polling).
*/
function panelWatcherCount() {
	return sseClients.size;
}
/**
* Issue #60 — watcher-count subscribers. The ego-cli frame poller must start
* the moment a panel connects and stop the moment the last one leaves; without
* this notification nothing re-evaluated the gate until the next settings
* change or refresh pass, so polling either lagged behind or outlived the
* watcher. Listeners fire only when the SET SIZE actually changes.
*/
const watcherListeners = /* @__PURE__ */ new Set();
/** Subscribe to panel watcher-count changes. Returns the unsubscribe fn. */
function onPanelWatcherChange(fn) {
	watcherListeners.add(fn);
	return () => {
		watcherListeners.delete(fn);
	};
}
function notifyWatchers(count) {
	for (const fn of watcherListeners) try {
		fn(count);
	} catch {}
}
/** Register a panel SSE client; notifies subscribers on a real size change. */
function addSseClient(res) {
	const before = sseClients.size;
	sseClients.add(res);
	if (sseClients.size !== before) notifyWatchers(sseClients.size);
}
/** Drop a panel SSE client; notifies subscribers on a real size change. */
function removeSseClient(res) {
	const before = sseClients.size;
	sseClients.delete(res);
	if (sseClients.size !== before) notifyWatchers(sseClients.size);
}
/**
* Push the operation focus to every panel client.
*
* One event, one owner: the panel never has to infer "which row is current"
* from the spaces ordering anymore — and a CLI channel (no worker, no CDP) can
* carry the same event, which is why it lives here instead of in the worker.
*/
function broadcastFocus(focus) {
	if (sseClients.size === 0) return;
	const payload = focus === null ? null : {
		targetId: focus.targetId,
		source: focus.source,
		at: focus.at,
		...focus.sessionId === void 0 ? {} : { sessionId: focus.sessionId }
	};
	const chunk = `event: focus\ndata: ${JSON.stringify(payload)}\n\n`;
	for (const client of sseClients) try {
		client.write(chunk);
	} catch {}
}
/**
* The worker half of a focus write, injected by initCastServer (it owns
* ensureWorker/proxyPost). Null in a headless host or on a CLI channel.
*/
let focusPusher = null;
function setFocusPusher(fn) {
	focusPusher = fn;
}
/**
* Record `targetId` as the operation focus and tell everyone who cares.
*
* The store is written FIRST (the panel highlight must not wait on a socket),
* then the worker is told; a worker answering `focus-stale` clears it, because a
* tab that is gone must not stay highlighted. `targetId === ''` clears.
*
* This is the single entry point for BOTH producers: an operator click and a
* tool result that reports the tab it just drove.
*
* A tool result also knows WHICH session drove it (`sessionId`), so the panel can
* answer "who is driving this page" instead of guessing from the tool-call
* counter. Operator paths leave it out and read as "you".
*/
async function pushFocus(targetId, source = "agent", sessionId) {
	const id = String(targetId ?? "").trim();
	const focus = defaultFocusStore.set(id, source, void 0, sessionId);
	broadcastFocus(focus);
	if (id !== "" && focusPusher !== null) {
		const result = await focusPusher(id).catch(() => null);
		if (result !== null && result.status >= 400) {
			const cleared = defaultFocusStore.set("", "agent");
			broadcastFocus(cleared);
			return cleared;
		}
	}
	return focus;
}
/** Newest capture cycle, replayed by the 1s hold timer in initCastServer. */
let lastCliFrames = null;
/** Wall-clock of the last broadcast/replay; the hold timer only fills >1s gaps. */
let lastCliFrameAt = 0;
/**
* Wall-clock of the last REAL capture (never bumped by a replay). The hold
* buffer is measured against this, not against `lastCliFrameAt`.
*/
let lastCliFrameRealAt = 0;
/**
* 缓冲窗口：真实捕获节奏 3–6s（一次 tick 要跑 1–2 个 CLI，慢页面上单帧能贴
* 近 8s 截止），所以没刷新时面板最多靠重播撑 4s。
*/
const CLI_FRAME_HOLD_MAX_AGE_MS = 4e3;
/**
* 心跳重播判定（抽成纯函数是为了把“最多缓冲 4s”钉成可断言的不变量）：
* 距上次重播 ≥1s（避免每帧刷）且距上次真实捕获 ≤缓冲窗口。
*/
const cliFrameHoldDue = (now, lastRealAt, lastReplayAt) => lastRealAt !== 0 && now - lastReplayAt >= 1e3 && now - lastRealAt <= CLI_FRAME_HOLD_MAX_AGE_MS;
/** Push one capture cycle to every SSE client. `includeSpaces` also re-emits the
* spaces list (real captures do; the 1s hold replay only refreshes the images
* to avoid churning the client's store/render every second). */
function writeCliImages(images, at, includeSpaces = true) {
	if (sseClients.size === 0) return;
	const first = images[0];
	const rows = lastCliSpaces ?? [{
		targetId: CLI_FRAME_TARGET_ID,
		url: first.url ?? "",
		title: first.title ?? "",
		active: true,
		lastActive: at
	}];
	const spacesFrame = `event: spaces\ndata: ${JSON.stringify(rows)}\n\n`;
	const activeRow = rows.find((row$1) => row$1.active) ?? rows[0];
	const events = [];
	for (const image of images) {
		const targetId = image.targetId || activeRow?.targetId || CLI_FRAME_TARGET_ID;
		events.push(`event: frame\ndata: ${JSON.stringify({
			targetId,
			data: image.png.toString("base64"),
			fmt: image.fmt ?? "png",
			ts: at,
			staleAfterMs: cliFrameStaleAfterMs
		})}\n\n`);
	}
	for (const res of sseClients) try {
		if (includeSpaces) res.write(spacesFrame);
		for (const event of events) res.write(event);
	} catch {
		removeSseClient(res);
	}
}
/** 全模式 session override: null = follow the persisted `tabTracking` setting. */
let cliTrackOverride = null;
/** @internal effective tracking mode (panel toggle first, then the setting). */
function getCliTrackAll(fallback) {
	return cliTrackOverride === null ? fallback === true : cliTrackOverride;
}
/** @internal */
function setCliTrackAll(next) {
	cliTrackOverride = typeof next === "boolean" ? next : null;
}
/** @internal drop the session override so the saved setting wins again. */
function clearCliTrackOverride() {
	cliTrackOverride = null;
}
function castStatePath() {
	const e = process.env;
	const isWin = process.platform === "win32";
	const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || "" : "/root");
	const stateHome = e.EGO_LINUX_STATE_DIR || (isWin ? e.LOCALAPPDATA || `${home}\\AppData\\Local` : e.XDG_STATE_HOME || `${home}/.local/state`);
	return stateHome.endsWith("ego-lite-linux") ? `${stateHome}/dsh-browser-cdp.cast.json` : `${stateHome}/ego-lite-linux/dsh-browser-cdp.cast.json`;
}
function sendJson(res, status, body) {
	const payload = JSON.stringify(body);
	res.writeHead(status, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(payload),
		"cache-control": "no-store"
	});
	res.end(payload);
}
/** Proxy a worker loopback endpoint. Returns null when the worker is unreachable. */
async function proxyFrom(port, path$1) {
	try {
		const r = await fetch(`http://127.0.0.1:${port}${path$1}`, { signal: AbortSignal.timeout(4e3) });
		if (!r.ok) return null;
		return await r.json();
	} catch {
		return null;
	}
}
/** Proxy a POST with a JSON body to the worker. Returns status and body, or null when unreachable. */
async function proxyPost(port, path$1, body, timeoutMs = 4e3) {
	try {
		const r = await fetch(`http://127.0.0.1:${port}${path$1}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(timeoutMs)
		});
		return {
			status: r.status,
			body: await r.json().catch(() => ({
				ok: false,
				error: `worker returned ${r.status}`
			}))
		};
	} catch {
		return null;
	}
}
/**
* Bridge the worker's SSE stream to the DSH watch panel.
*
* The host's webServer calls this as a plain HTTP handler and then returns, so
* we write the `text/event-stream` headers, start consuming the worker's
* /api/stream body, and forward every SSE line verbatim onto `res` from a
* background loop. The connection stays open until the worker stream ends or
* the client disconnects. If the worker is unreachable we still emit a valid
* empty SSE stream (the panel stays quiet instead of erroring).
*
* Each `res` is also registered in the module-level `sseClients` set so
* markEgoToolCall() can inject `tool-call` events directly into the live
* stream (the sidebar auto-open signal), without the client polling.
*/
function proxyWorkerStream(port, res, path$1) {
	let cancelled = false;
	let ended = false;
	const endOnce = () => {
		if (ended) return;
		ended = true;
		removeSseClient(res);
		try {
			res.end();
		} catch {}
	};
	res.writeHead(200, {
		"content-type": "text/event-stream",
		"cache-control": "no-cache",
		connection: "keep-alive",
		"x-accel-buffering": "no"
	});
	res.write(":ok\n\n");
	addSseClient(res);
	if (!Number.isInteger(port) || port <= 0) {
		res.on("close", () => {
			removeSseClient(res);
		});
		return () => {
			removeSseClient(res);
		};
	}
	const up = request({
		host: "127.0.0.1",
		port,
		path: path$1,
		method: "GET",
		headers: { accept: "text/event-stream" }
	}, (upRes) => {
		upRes.on("data", (chunk) => {
			if (cancelled || ended) return;
			try {
				if (!res.write(chunk)) {
					upRes.pause();
					res.once("drain", () => {
						if (!cancelled && !ended) upRes.resume();
					});
				}
			} catch {
				cancelled = true;
				endOnce();
			}
		});
		upRes.on("end", endOnce);
		upRes.on("error", endOnce);
	});
	up.on("error", endOnce);
	up.setTimeout(5e3, () => {
		try {
			up.destroy();
		} catch {}
		endOnce();
	});
	up.end();
	const onClose = () => {
		cancelled = true;
		removeSseClient(res);
		try {
			up.destroy();
		} catch {}
	};
	res.on("close", onClose);
	return () => {
		cancelled = true;
		removeSseClient(res);
		try {
			up.destroy();
		} catch {}
	};
}
function proxyWorkerVideo(port, req, res) {
	const generation = new URL(req.url || EGO_VIDEO_ROUTE, "http://dsh.internal").searchParams.get("generation");
	const path$1 = `/api/video/stream${generation ? `?generation=${encodeURIComponent(generation)}` : ""}`;
	let ended = false;
	const end = () => {
		if (ended) return;
		ended = true;
		try {
			res.end();
		} catch {}
	};
	const upstream = request({
		host: "127.0.0.1",
		port,
		path: path$1,
		method: "GET",
		headers: { accept: "video/mp4" }
	}, (upRes) => {
		res.writeHead(upRes.statusCode || 502, {
			"content-type": upRes.headers["content-type"] || "application/octet-stream",
			"cache-control": "no-store",
			...upRes.headers["x-ego-generation"] ? { "x-ego-generation": upRes.headers["x-ego-generation"] } : {},
			...upRes.headers["x-ego-backend"] ? { "x-ego-backend": upRes.headers["x-ego-backend"] } : {}
		});
		upRes.on("data", (chunk) => {
			if (ended) return;
			try {
				if (!res.write(chunk)) {
					upRes.pause();
					res.once("drain", () => {
						if (!ended) upRes.resume();
					});
				}
			} catch {
				upstream.destroy();
				end();
			}
		});
		upRes.on("end", end);
		upRes.on("error", end);
	});
	upstream.on("error", () => {
		if (!res.headersSent) sendJson(res, 502, {
			ok: false,
			error: "video worker unavailable"
		});
		else end();
	});
	upstream.setTimeout(5e3, () => {
		try {
			upstream.destroy();
		} catch {}
		if (!res.headersSent) sendJson(res, 504, {
			ok: false,
			error: "video worker timeout"
		});
		else end();
	});
	upstream.end();
	res.on("close", () => {
		ended = true;
		try {
			upstream.destroy();
		} catch {}
	});
}
async function readJsonBody$1(req, maxBytes = 8192) {
	const chunks = [];
	let bytes = 0;
	for await (const chunk of req) {
		bytes += chunk.length;
		if (bytes > maxBytes) throw new Error("body too large");
		chunks.push(Buffer.from(chunk));
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
/** Read the worker's { port, pid } from ego-cast.json, if any. */
async function knownWorkerState() {
	try {
		const { readFile: readFile$1 } = await import("node:fs/promises");
		const state$1 = JSON.parse(await readFile$1(castStatePath(), "utf8"));
		return {
			port: typeof state$1.port === "number" ? state$1.port : null,
			pid: typeof state$1.pid === "number" ? state$1.pid : null
		};
	} catch {
		return {
			port: null,
			pid: null
		};
	}
}
/** Is a process with this pid alive? (false for our own / empty / signals fail) */
function isProcessAlive$1(pid) {
	if (!pid || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (err$1) {
		const e = err$1;
		return e && e.code === "EPERM";
	}
}
function captureConfig(cfg, ffmpegManager) {
	const ffmpegStatus = ffmpegManager?.status();
	const unavailable = cfg.captureBackend === "ffmpeg" && !ffmpegStatus?.canSelectFfmpeg;
	return {
		captureBackend: unavailable ? "cdp" : cfg.captureBackend,
		ffmpegFallbackReason: unavailable ? ffmpegStatus?.reason || "FFmpeg is unavailable" : "",
		streamProfile: cfg.streamProfile,
		cdpFps: cfg.cdpFps,
		cdpQuality: cfg.cdpQuality,
		cdpMaxWidth: cfg.cdpMaxWidth,
		cdpBackstopIntervalMs: cfg.cdpBackstopIntervalMs,
		cdpBackstopScreenshot: cfg.cdpBackstopScreenshot === true,
		ffmpegFps: cfg.ffmpegFps,
		ffmpegMaxWidth: cfg.ffmpegMaxWidth,
		ffmpegBitrateKbps: cfg.ffmpegBitrateKbps,
		ffmpegEncoder: cfg.ffmpegEncoder,
		ffmpegPath: cfg.ffmpegPath,
		ffmpegResolvedPath: ffmpegStatus?.canSelectFfmpeg ? ffmpegStatus.path || "" : ""
	};
}
/**
* Env handed to a spawned cast worker.
*
* Electron hosts (DSH Desktop): process.execPath is the Electron binary, so
* children need ELECTRON_RUN_AS_NODE=1 or they boot as a second Electron app
* (issue #42). Mirror of resolveEgoEnv's guard — inlined here because
* cast-server cannot import from index.ts (circular import).
*
* R1 adds the resolved remote endpoint so the worker attaches to the SAME
* browser the tools drive; without it, `resolveBrowser()` inside the worker
* would fall back to reading a local browser.json that does not exist.
*/
function workerEnv() {
	const base = { ...process.env };
	if (process.versions.electron && base.ELECTRON_RUN_AS_NODE === void 0) base.ELECTRON_RUN_AS_NODE = "1";
	const ws = getAttachEndpoint();
	if (ws) base[EGO_LINUX_CDP_URL] = ws;
	else delete base[EGO_LINUX_CDP_URL];
	const engine = getAttachEngine();
	if (engine) base[BCDP_CDP_ENGINE] = engine;
	else delete base[BCDP_CDP_ENGINE];
	return base;
}
/**
* 该激活通道是否由 CLI 轮询供帧（而不是 CDP screencast）。
*
* 这是 CDP worker 的门禁依据。不能用 `getAttachEndpoint() === null` 当判据：
* `cdpMode=local`（受管本地启动）也没有远端 endpoint，但那里 worker 才是正确数据源。
*/
function isCliCaptureChannel(cfg) {
	const link = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link;
	return runtimeOfLink(link)?.usesCdpWorker === false;
}
/** Ensure a single ego-cast worker is running (idempotent). Launches it via
* ctx.subprocess. Re-spawns whenever the previous worker is found dead (its
* pid no longer alive or its /api/health does not answer), so a crashed
* worker is brought back without a host restart. Spawn is rate-limited to
* avoid hot-looping while a headless container has no browser yet.
*/
/** Terminate one worker pid: SIGTERM → poll ≤1.5s → SIGKILL (issue #62). */
async function terminateWorkerPid(pid) {
	try {
		process.kill(pid, "SIGTERM");
	} catch {
		return;
	}
	const reapDeadline = Date.now() + 1500;
	while (Date.now() < reapDeadline) {
		if (!isProcessAlive$1(pid)) return;
		await new Promise((resolve$1) => setTimeout(resolve$1, 50));
	}
	if (isProcessAlive$1(pid)) try {
		process.kill(pid, "SIGKILL");
	} catch {}
}
function makeEnsureWorker(ctx, cfg, ffmpegManager) {
	/** The recorded worker, only when its pid is alive AND /api/health answers. */
	async function launchedWorker() {
		const state$1 = await knownWorkerState();
		if (state$1.pid === null || state$1.port === null || !isProcessAlive$1(state$1.pid)) return null;
		return await proxyFrom(state$1.port, "/api/health") ? {
			pid: state$1.pid,
			port: state$1.port
		} : null;
	}
	const ensureSupervised = createWorkerSupervisor({
		readState: () => knownWorkerState(),
		probeHealth: async (port) => await proxyFrom(port, "/api/health") !== null,
		isAlive: (pid) => isProcessAlive$1(pid),
		terminate: terminateWorkerPid,
		now: () => Date.now(),
		rateLimitMs: 8e3,
		spawn: async () => {
			await ffmpegManager?.check({
				configuredPath: cfg.ffmpegPath,
				requestedEncoder: cfg.ffmpegEncoder
			}).catch(() => null);
			const initCfg = JSON.stringify(captureConfig(cfg, ffmpegManager));
			const handle = ctx.subprocess.spawn({
				argv: [
					process.execPath,
					WORKER_BIN,
					initCfg
				],
				cwd: process.cwd(),
				env: workerEnv(),
				stdio: {
					stdin: { data: "" },
					stdout: { maxBytes: 8192 },
					stderr: { maxBytes: 4096 }
				},
				graceMs: 12e3
			});
			let workerExited = false;
			handle.done.finally(() => {
				workerExited = true;
			}).catch(() => null);
			const deadline = Date.now() + 8e3;
			while (!workerExited && Date.now() < deadline) {
				const ready = await launchedWorker();
				if (ready !== null) return ready;
				await new Promise((resolve$1) => setTimeout(resolve$1, 100));
			}
			return null;
		}
	});
	return async function ensureWorker() {
		if (isCliCaptureChannel(cfg)) return null;
		return ensureSupervised();
	};
}
/**
* Push the current cast config to a running worker via POST /api/config.
* Best-effort: if the worker is unreachable or the POST fails, the config
* will take effect on the next worker spawn (argv seed). Called whenever the
* settings layer reports a change.
*/
function makePushConfig(ensureWorker, ffmpegManager) {
	let lastPush = "";
	return async function pushConfig(cfg) {
		await ffmpegManager?.check({
			configuredPath: cfg.ffmpegPath,
			requestedEncoder: cfg.ffmpegEncoder
		}).catch(() => null);
		const port = await ensureWorker();
		if (port === null) return;
		const payload = JSON.stringify(captureConfig(cfg, ffmpegManager));
		if (payload === lastPush) return;
		lastPush = payload;
		try {
			const result = await proxyPost(port, "/api/config", JSON.parse(payload));
			if (!result || result.status >= 400) throw new Error("worker config update failed");
		} catch {}
	};
}
/**
* Register the watch-panel routes. Call inside plugin apply() with the real
* ctx; dispose is returned for ctx.effect cleanup.
*
* `bridge` is the settings bridge — its `onChange` is used to react to
* live settings saves and push the new config to a running worker.
*/
function initCastServer(ctx, cfg, bridge, ffmpegManager, openAgentWindow$1 = async () => ({
	ok: false,
	error: "raise not supported by this host build"
}), loginImport = async () => ({
	ok: false,
	error: "login import not supported by this host build"
}), cliPoller = null, panelActions = null, tabbitSpaces = null, closeCliTab = async () => ({
	ok: false,
	reason: "not-supported"
}), pageAction = null, syncOnRefresh = async () => ({
	ok: false,
	error: "refresh sync not supported by this host build"
}), captureOnDemand = async () => ({
	ok: false,
	error: "on-demand capture not supported by this host build"
})) {
	const ensureWorker = makeEnsureWorker(ctx, cfg, ffmpegManager);
	setFocusPusher(async (targetId) => {
		const port = await ensureWorker();
		if (port === null) return null;
		return proxyPost(port, "/api/focus", { targetId });
	});
	const pushConfig = makePushConfig(ensureWorker, ffmpegManager);
	activeCliPoller = cliPoller;
	const activeLinkInfo = () => {
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		return {
			kind: eff?.link.kind ?? "",
			label: (eff?.link)?.label ?? "",
			engine: getAttachEngine()
		};
	};
	const rawServer = ctx.get?.("webServer");
	if (!rawServer || typeof rawServer.register !== "function") return;
	const connectionOf = () => {
		try {
			return ctx.get?.("connection");
		} catch {
			return;
		}
	};
	/** 401/403 when the request may not reach this plugin's routes, else undefined. */
	const rejectionOf = (req) => {
		const trust = connectionOf();
		return hostFence(detectFenceMode(trust), req, trust);
	};
	const guardHandler = (handler) => async (req, resRaw) => {
		const res = resRaw;
		const rejection = rejectionOf(req);
		if (rejection !== void 0) {
			res.statusCode = rejection;
			res.setHeader("Content-Type", "application/json; charset=utf-8");
			res.end(rejection === 403 ? "{\"ok\":false,\"error\":\"forbidden\"}" : "{\"ok\":false,\"error\":\"unauthorized\"}");
			return;
		}
		return handler(req, res);
	};
	const rawRegister = rawServer.register.bind(rawServer);
	const server = Object.assign(Object.create(Object.getPrototypeOf(rawServer)), rawServer, { register: (opts) => rawRegister({
		...opts,
		auth: opts.auth ?? "required",
		handler: opts.handler ? guardHandler(opts.handler) : opts.handler
	}) });
	if (typeof bridge?.onChange === "function") {
		const off = bridge.onChange(() => {
			clearCliTrackOverride();
			pushConfig(cfg);
		});
		if (typeof off === "function") ctx.effect?.(() => () => {
			try {
				off();
			} catch {}
		});
	}
	const disposeSpaces = server.register({
		kind: "exact",
		path: EGO_SPACES_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) {
				const cliFrame = cliPoller && cliPoller.isRunning() ? cliPoller.getFrame() : null;
				if (cliFrame) {
					const frameTabs = Array.isArray(cliFrame.tabs) ? cliFrame.tabs : [];
					const rows = frameTabs.length > 0 ? frameTabs.map((t) => ({
						targetId: t.targetId,
						url: t.url,
						title: t.title,
						active: t.active,
						lastActive: cliFrame.updatedAt
					})) : [{
						targetId: CLI_FRAME_TARGET_ID,
						url: cliFrame.url,
						title: cliFrame.title,
						active: true,
						lastActive: cliFrame.updatedAt
					}];
					return sendJson(res, 200, {
						ok: true,
						toolCallCount,
						cliFrameMode: true,
						cliFrameIntervalMs: 3e3,
						cliFrameTargetId: cliFrame.targetId || CLI_FRAME_TARGET_ID,
						link: activeLinkInfo(),
						spaces: rows
					});
				}
				const tb = tabbitSpaces?.();
				if (tb && tb.tabs.length > 0 && Date.now() - tb.updatedAt < 2e4) return sendJson(res, 200, {
					ok: true,
					backend: "tabbit-cli",
					toolCallCount,
					link: activeLinkInfo(),
					spaces: tb.tabs
				});
				return sendJson(res, 200, {
					ok: false,
					spaces: [],
					toolCallCount,
					link: activeLinkInfo(),
					reason: "no live agent browser"
				});
			}
			const data = await proxyFrom(port, "/api/spaces");
			if (!data) return sendJson(res, 200, {
				ok: false,
				spaces: [],
				toolCallCount,
				link: activeLinkInfo(),
				reason: "worker not ready"
			});
			return sendJson(res, 200, {
				...data,
				link: activeLinkInfo(),
				toolCallCount
			});
		}
	});
	const disposeStream = server.register({
		kind: "exact",
		path: EGO_STREAM_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) {
				proxyWorkerStream(-1, res, "/api/stream");
				return;
			}
			proxyWorkerStream(port, res, "/api/stream");
		}
	});
	const disposeCliFrame = server.register({
		kind: "exact",
		path: EGO_CLI_FRAME_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const want = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("targetId") ?? "";
			const pollerFrame = cliPoller && cliPoller.isRunning() ? cliPoller.getFrame() : null;
			let body = pollerFrame?.png ?? null;
			let contentType = "image/png";
			let seq = String(pollerFrame?.seq ?? 0);
			let servedTarget = "";
			if (body === null && lastCliFrames !== null && lastCliFrames.length > 0) {
				const pick = (want === "" ? void 0 : lastCliFrames.find((img) => img.targetId === want)) ?? lastCliFrames[0];
				if (pick !== void 0) {
					body = pick.png;
					contentType = pick.fmt === "jpeg" ? "image/jpeg" : "image/png";
					seq = String(lastCliFrameAt);
					servedTarget = pick.targetId;
				}
			}
			if (body === null) {
				res.statusCode = 204;
				res.end();
				return;
			}
			res.writeHead(200, {
				"content-type": contentType,
				"content-length": body.length,
				"cache-control": "no-store",
				"x-cli-frame-seq": seq,
				"x-cli-frame-target": servedTarget
			});
			res.end(body);
		}
	});
	const disposeInput = server.register({
		kind: "exact",
		path: EGO_INPUT_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const finish$1 = (status, payload, door = "worker") => {
				const site = inputAuditSite(body, {
					ok: status < 400,
					door,
					reason: status < 400 ? "" : refusalReason(payload)
				});
				return sendJson(res, status, withAudit(payload, site === null ? "logged" : recordPanelAction(site)));
			};
			const port = await ensureWorker();
			if (port === null) return finish$1(400, {
				ok: false,
				error: "no live agent browser"
			}, "http");
			const result = await proxyPost(port, "/api/input", body);
			if (!result) return finish$1(502, {
				ok: false,
				error: "input worker unavailable"
			});
			return finish$1(result.status, result.body);
		}
	});
	const disposeHandoff = server.register({
		kind: "exact",
		path: EGO_HANDOFF_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = req.method === "POST" ? await readJsonBody$1(req).catch(() => ({})) : {};
			const out = panelHandoff(typeof body.op === "string" ? body.op.trim() : "", body);
			return sendJson(res, out.status, {
				...out.payload,
				support: supportNotice()
			});
		}
	});
	server.register({
		kind: "exact",
		path: EGO_CAPTURE_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const targetId = typeof body.targetId === "string" ? body.targetId : "";
			if (!targetId) return sendJson(res, 400, {
				ok: false,
				error: "targetId required"
			});
			const port = await ensureWorker();
			if (port === null) try {
				const out = await captureOnDemand(targetId);
				return sendJson(res, out.ok === true ? 200 : 502, out);
			} catch (err$1) {
				return sendJson(res, 500, {
					ok: false,
					error: `${err$1?.message ?? err$1}`.slice(0, 200)
				});
			}
			return sendJson(res, 200, {
				ok: true,
				action: "activate",
				deferred: true,
				switch: (await proxyPost(port, "/api/switch-tab", { targetId }))?.status ?? null
			});
		}
	});
	server.register({
		kind: "exact",
		path: EGO_SCREENSHOT_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
			if (!targetId) return sendJson(res, 400, {
				ok: false,
				error: "targetId required"
			});
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 501, {
				ok: false,
				error: "screenshot requires the CDP worker"
			});
			const out = await proxyPost(port, "/api/screenshot", { targetId }, 16e3);
			if (out === null) return sendJson(res, 502, {
				ok: false,
				error: "worker did not respond"
			});
			return sendJson(res, out.status === 200 ? 200 : 502, out.body);
		}
	});
	server.register({
		kind: "exact",
		path: EGO_SYNC_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			try {
				const out = await syncOnRefresh();
				return sendJson(res, out.ok === true ? 200 : 409, out);
			} catch (err$1) {
				return sendJson(res, 500, {
					ok: false,
					error: `${err$1?.message ?? err$1}`.slice(0, 200)
				});
			}
		}
	});
	server.register({
		kind: "exact",
		path: EGO_HELLO_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const build = typeof body.build === "string" ? body.build : "";
			lastClientBuild = build;
			lastClientAt = Date.now();
			if (build !== "" && build !== reportedClientBuild) {
				reportedClientBuild = build;
				ctx.logger?.info?.(`dsh-browser-cdp: panel client build ${build} (host ${CLIENT_BUILD})`);
				try {
					process.stdout.write(`[bcdp] panel client build ${build} (host ${CLIENT_BUILD})\n`);
				} catch {}
				try {
					appendFileSync(dshHomePath("bcdp-panel-build.log"), `${(/* @__PURE__ */ new Date()).toISOString()} panel=${build} host=${CLIENT_BUILD}\n`);
				} catch {}
			}
			return sendJson(res, 200, {
				ok: true,
				hostBuild: CLIENT_BUILD,
				matches: build === CLIENT_BUILD
			});
		}
	});
	const disposeClose = server.register({
		kind: "exact",
		path: EGO_CLOSE_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const targetId = typeof body.targetId === "string" ? body.targetId : "";
			const answer = (status, payload) => sendJson(res, status, withAudit(payload, recordPanelAction({
				kind: "tab",
				action: PANEL_ACTIONS.tabClose,
				target: targetId,
				ok: status < 400,
				door: "http",
				reason: status < 400 ? "" : refusalReason(payload)
			})));
			if (!targetId) return answer(400, {
				ok: false,
				error: "targetId required"
			});
			const port = await ensureWorker();
			if (port === null) {
				const out = await Promise.race([closeCliTab(targetId), new Promise((resolve$1) => {
					setTimeout(() => resolve$1({
						ok: false,
						reason: "close-timeout"
					}), 8e3);
				})]);
				if (out.ok && out.reason === "dispatched") return answer(202, {
					ok: true,
					pending: true,
					targetId
				});
				return answer(out.ok ? 200 : out.reason === "close-timeout" ? 504 : 409, out.ok ? {
					ok: true,
					closed: true,
					targetId
				} : {
					ok: false,
					error: "close failed",
					reason: out.reason
				});
			}
			const result = await proxyPost(port, "/api/close", { targetId });
			if (!result) return answer(502, {
				ok: false,
				error: "close worker unavailable"
			});
			return answer(result.status, result.body);
		}
	});
	const disposeMarks = server.register({
		kind: "exact",
		path: EGO_MARKS_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 400, {
				ok: false,
				error: "no live agent browser"
			});
			const result = await proxyPost(port, "/api/marks", await readJsonBody$1(req).catch(() => ({})), 2e4);
			if (!result) return sendJson(res, 502, {
				ok: false,
				error: "marks worker unavailable"
			});
			return sendJson(res, result.status, result.body);
		}
	});
	const disposePick = server.register({
		kind: "exact",
		path: EGO_PICK_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 400, {
				ok: false,
				error: "no live agent browser"
			});
			if (req.method === "POST") {
				const result = await proxyPost(port, "/api/pick", await readJsonBody$1(req).catch(() => ({})));
				if (!result) return sendJson(res, 502, {
					ok: false,
					error: "pick worker unavailable"
				});
				return sendJson(res, result.status, result.body);
			}
			return sendJson(res, 200, await proxyFrom(port, "/api/pick") || {
				ok: false,
				state: "idle",
				reason: "worker not ready"
			});
		}
	});
	const disposePickClick = server.register({
		kind: "exact",
		path: `${EGO_PICK_ROUTE}/click`,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 400, {
				ok: false,
				error: "no live agent browser"
			});
			const result = await proxyPost(port, "/api/pick/click", await readJsonBody$1(req).catch(() => ({})));
			if (!result) return sendJson(res, 502, {
				ok: false,
				error: "pick worker unavailable"
			});
			return sendJson(res, result.status, result.body);
		}
	});
	const disposeFlush = server.register({
		kind: "exact",
		path: EGO_FLUSH_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 400, {
				ok: false,
				error: "no live agent browser"
			});
			const result = await proxyPost(port, "/api/flush", {});
			if (!result) return sendJson(res, 502, {
				ok: false,
				error: "flush worker unavailable"
			});
			return sendJson(res, result.status, result.body);
		}
	});
	const disposeWindowSize = server.register({
		kind: "exact",
		path: "/api/bcdp/window-size",
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const answer = (status, payload) => sendJson(res, status, withAudit(payload, recordPanelAction(routeAuditSite("window", PANEL_ACTIONS.windowSize, body, {
				status,
				payload
			}))));
			const port = await ensureWorker();
			if (port === null) {
				if (panelActions === null) return answer(409, {
					ok: false,
					error: "no live agent browser (size-sync needs the CDP worker or the ego-cli route)"
				});
				const out = await panelActions.windowSize(body);
				return answer(out.ok === true ? 200 : 502, out);
			}
			const result = await proxyPost(port, "/api/window-size", body);
			if (!result) return answer(502, {
				ok: false,
				error: "window-size worker unavailable"
			});
			return answer(result.status, result.body);
		}
	});
	const disposeTracking = server.register({
		kind: "exact",
		path: "/api/bcdp/tracking",
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			if (req.method === "POST") {
				const body = await readJsonBody$1(req).catch(() => ({}));
				if (typeof body.all === "boolean") setCliTrackAll(body.all);
			}
			return sendJson(res, 200, {
				ok: true,
				all: getCliTrackAll(cfg.tabTracking === "all"),
				setting: cfg.tabTracking,
				multiSessionWatch: cfg.multiSessionWatch !== false
			});
		}
	});
	const disposeSwitchTab = server.register({
		kind: "exact",
		path: "/api/bcdp/switch-tab",
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const answer = (status, payload) => sendJson(res, status, withAudit(payload, recordPanelAction({
				kind: "tab",
				action: PANEL_ACTIONS.tabSwitch,
				target: typeof body.targetId === "string" ? body.targetId.trim() : "",
				ok: status < 400,
				door: "http",
				reason: status < 400 ? "" : refusalReason(payload)
			})));
			if (typeof body.targetId !== "string" || body.targetId === "") return answer(400, {
				ok: false,
				error: "targetId required"
			});
			const port = await ensureWorker();
			if (port === null) {
				if (pageAction !== null) {
					const out$1 = await pageAction({
						type: "switch",
						...body
					});
					if (out$1.ok === true) {
						broadcastFocus(defaultFocusStore.set(String(body.targetId), "operator"));
						return answer(200, {
							...out$1,
							ok: true,
							action: "switch"
						});
					}
					if (out$1.reason !== "unsupported-channel") return answer(502, {
						ok: false,
						error: "switch failed",
						reason: out$1.reason
					});
				}
				if (panelActions === null) return answer(409, {
					ok: false,
					error: "no live agent browser"
				});
				const out = await panelActions.switchTab(body);
				if (out.ok === true) broadcastFocus(defaultFocusStore.set(String(body.targetId), "operator"));
				return answer(out.ok === true ? 200 : 502, out);
			}
			const result = await proxyPost(port, "/api/switch-tab", body);
			if (!result) return answer(502, {
				ok: false,
				error: "switch-tab worker unavailable"
			});
			if (result.status < 400) broadcastFocus(defaultFocusStore.set(String(body.targetId), "operator"));
			return answer(result.status, result.body);
		}
	});
	const disposeFocus = server.register({
		kind: "exact",
		path: EGO_FOCUS_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			return sendJson(res, 200, {
				ok: true,
				focus: await pushFocus(typeof body.targetId === "string" ? body.targetId.trim() : "", body.source === "operator" ? "operator" : "agent")
			});
		}
	});
	const disposePanelNavigate = server.register({
		kind: "exact",
		path: "/api/bcdp/navigate",
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			const answer = (status, payload) => sendJson(res, status, withAudit(payload, recordPanelAction(routeAuditSite("navigate", PANEL_ACTIONS.navigate, body, {
				status,
				payload
			}))));
			const port = await ensureWorker();
			if (port === null) {
				if (pageAction !== null) {
					const out$1 = await pageAction({
						type: "navigate",
						...body
					});
					if (out$1.ok === true) return answer(200, {
						...out$1,
						ok: true,
						action: "navigate"
					});
					if (out$1.reason !== "unsupported-channel") return answer(502, {
						ok: false,
						error: "navigate failed",
						reason: out$1.reason
					});
				}
				if (panelActions === null) return answer(409, {
					ok: false,
					error: "no live agent browser"
				});
				const out = await panelActions.navigate(body);
				return answer(out.ok === true ? 200 : 502, out);
			}
			const result = await proxyPost(port, "/api/navigate", body);
			if (!result) return answer(502, {
				ok: false,
				error: "navigate worker unavailable"
			});
			return answer(result.status, result.body);
		}
	});
	const disposeRaise = server.register({
		kind: "exact",
		path: EGO_RAISE_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			try {
				const result = await openAgentWindow$1();
				return sendJson(res, result.ok ? 200 : 500, result);
			} catch (err$1) {
				return sendJson(res, 500, {
					ok: false,
					error: String(err$1?.message || err$1)
				});
			}
		}
	});
	const disposeLoginImport = server.register({
		kind: "exact",
		path: EGO_LOGIN_IMPORT_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			try {
				const result = await loginImport({
					source: [
						"chrome",
						"edge",
						"brave",
						"auto"
					].includes(String(body.source)) ? String(body.source) : "auto",
					domains: Array.isArray(body.domains) ? body.domains.map(String) : void 0,
					profile: typeof body.profile === "string" && body.profile !== "" ? body.profile : void 0,
					closeSource: body.closeSource === true,
					dryRun: body.dryRun === true
				});
				return sendJson(res, result.ok ? 200 : 400, result);
			} catch (err$1) {
				return sendJson(res, 500, {
					ok: false,
					error: String(err$1?.message || err$1)
				});
			}
		}
	});
	const disposeHealth = server.register({
		kind: "exact",
		path: EGO_HEALTH_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 200, { ok: false });
			return sendJson(res, 200, await proxyFrom(port, "/api/health") || { ok: false });
		}
	});
	const disposeStats = server.register({
		kind: "exact",
		path: EGO_STATS_ROUTE,
		handler: async (_req, resRaw) => {
			return sendJson(resRaw, 200, {
				ok: true,
				clientBuild: CLIENT_BUILD,
				panelBuild: lastClientBuild,
				panelBuildAt: lastClientAt,
				stats: snapshotStats()
			});
		}
	});
	const watchRoutes = [
		[EGO_WATCH_START_ROUTE, "/api/watch/start"],
		[EGO_WATCH_SWITCH_ROUTE, "/api/watch/switch"],
		[EGO_WATCH_STOP_ROUTE, "/api/watch/stop"]
	].map(([path$1, workerPath]) => server.register({
		kind: "exact",
		path: path$1,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const body = await readJsonBody$1(req).catch(() => ({}));
			watchCalls += 1;
			const port = await ensureWorker();
			if (port === null) {
				watchRefused += 1;
				return sendJson(res, 200, {
					ok: true,
					state: "idle",
					backend: "cli-poll",
					targetId: typeof body.targetId === "string" ? body.targetId : "",
					reason: "cli channel: frames come from the poller (no CDP screencast)"
				});
			}
			const result = await proxyPost(port, workerPath, body, workerPath === "/api/watch/start" || workerPath === "/api/watch/switch" ? 3e4 : 4e3);
			return result ? sendJson(res, result.status, result.body) : sendJson(res, 502, {
				ok: false,
				error: "worker request failed"
			});
		}
	}));
	const disposeWatchStatus = server.register({
		kind: "exact",
		path: EGO_WATCH_STATUS_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			return sendJson(res, 200, (port === null ? null : await proxyFrom(port, "/api/watch/status")) || {
				ok: false,
				state: "idle",
				reason: "worker not ready"
			});
		}
	});
	const disposeVideoStatus = server.register({
		kind: "exact",
		path: EGO_VIDEO_STATUS_ROUTE,
		handler: async (_req, resRaw) => {
			const res = resRaw;
			const port = await ensureWorker();
			return sendJson(res, 200, (port === null ? null : await proxyFrom(port, "/api/video/status")) || {
				ok: false,
				state: "idle",
				reason: "worker not ready"
			});
		}
	});
	const disposeVideo = server.register({
		kind: "exact",
		path: EGO_VIDEO_ROUTE,
		handler: async (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			const port = await ensureWorker();
			if (port === null) return sendJson(res, 502, {
				ok: false,
				error: "worker not ready"
			});
			proxyWorkerVideo(port, req, res);
		}
	});
	const cliFrameHoldTimer = setInterval(() => {
		if (sseClients.size === 0) return;
		if (getAttachEndpoint() !== null) return;
		if (lastCliFrames === null) return;
		if (!cliFrameHoldDue(Date.now(), lastCliFrameRealAt, lastCliFrameAt)) return;
		const at = Date.now();
		lastCliFrameAt = at;
		writeCliImages(lastCliFrames, at, false);
	}, 1e3);
	try {
		cliFrameHoldTimer.unref?.();
	} catch {}
	ctx.effect?.(() => () => {
		clearInterval(cliFrameHoldTimer);
	});
	ctx.effect?.(() => () => {
		try {
			disposeSpaces();
		} catch {}
		try {
			disposeStream();
		} catch {}
		try {
			disposeCliFrame();
		} catch {}
		try {
			disposeInput();
		} catch {}
		try {
			disposeHandoff();
		} catch {}
		try {
			disposeClose();
		} catch {}
		try {
			disposeMarks();
		} catch {}
		try {
			disposePick();
		} catch {}
		try {
			disposePickClick();
		} catch {}
		try {
			disposeFlush();
		} catch {}
		try {
			disposeWindowSize();
		} catch {}
		try {
			disposeSwitchTab();
		} catch {}
		try {
			disposeFocus();
		} catch {}
		setFocusPusher(null);
		try {
			disposeTracking();
		} catch {}
		try {
			disposePanelNavigate();
		} catch {}
		try {
			disposeRaise();
		} catch {}
		try {
			disposeLoginImport();
		} catch {}
		try {
			disposeHealth();
		} catch {}
		try {
			disposeStats();
		} catch {}
		for (const dispose of watchRoutes) try {
			dispose();
		} catch {}
		try {
			disposeWatchStatus();
		} catch {}
		try {
			disposeVideoStatus();
		} catch {}
		try {
			disposeVideo();
		} catch {}
	});
}

//#endregion
//#region src/cast/cli-frame-poller.ts
/**
* src/cast/cli-frame-poller.ts — degraded observation frame source for the
* `ego-cli` link kind.
*
* When the activated link is a local ego CLI, no CDP ws is injected, so the
* screencast worker cannot attach and the watch panel would show nothing. This
* poller is the fallback: every `intervalMs` it runs a short heredoc through
* the SAME CLI channel real tools use (`ego-browser nodejs`), captures one
* viewport PNG, and keeps the newest frame in memory for the host route to
* serve. One frame in, one frame out — no streaming, no SSE image mirror.
*
* Design constraints (from the approved plan):
*  - It is a fire-and-forget short subprocess, NOT a long-lived process, so it
*    lives in the host half (cast-server), not inside cdp-cast-worker.
*  - It never contends with a real tool call: when `isBusy()` is true (a bcdp_*
*    call holds the plugin lock) the tick is skipped, and the previous frame
*    stays served. Frame freshness is subordinate to correctness of actions.
*  - Capture failures are silent by design: a wedged space / no active tab /
*    transient cold start must not blank the panel — the last good frame is the
*    honest degraded state, and the next tick retries.
*  - `capture` is injected (returns the CLI's merged stdout), so this module
*    imports nothing from index.ts and never touches ctx.subprocess directly.
*/
/** Sentinel the frame heredoc prints; carries base64 PNG + url + title. */
const FRAME_SENTINEL = "@@BCDP_FRAME@@";
function cliFramePollActive(input) {
	return input.ws === null && input.frames === "ego-cli-poll" && input.attachStatus === "ready" && input.enabled === true && (input.watchers > 0 || input.fakeWatcher === true);
}
/**
* Parse one capture's merged stdout for the frame sentinel line. Returns the
* decoded frame, or null when the sentinel is absent or its payload malformed
* (a CLI that errored before reaching the log line, a truncated base64, etc.).
* Scans last-to-first so trailing log noise cannot displace the payload, and so
* the behaviour matches the tool-side `parseSentinel` convention.
* @internal exported for tests
*/
function parseFrameSentinel(stdout, seq, at) {
	const lines = stdout.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i];
		const idx = line.indexOf(FRAME_SENTINEL);
		if (idx === -1) continue;
		const payload = line.slice(idx + 14).trim();
		if (payload === "") continue;
		let parsed;
		try {
			parsed = JSON.parse(payload);
		} catch {
			return null;
		}
		if (typeof parsed.png !== "string" || parsed.png === "") return null;
		let png;
		try {
			png = Buffer.from(parsed.png, "base64");
		} catch {
			return null;
		}
		if (png.length === 0) return null;
		const tabs = Array.isArray(parsed.tabs) ? parsed.tabs.map((row$1) => {
			const rec = row$1 ?? {};
			return {
				targetId: typeof rec.targetId === "string" ? rec.targetId : "",
				url: typeof rec.url === "string" ? rec.url : "",
				title: typeof rec.title === "string" ? rec.title : "",
				active: rec.active === true
			};
		}).filter((row$1) => row$1.targetId !== "") : [];
		const targetId = typeof parsed.targetId === "string" ? parsed.targetId : "";
		const fmt = parsed.fmt === "jpeg" ? "jpeg" : "png";
		const url = typeof parsed.url === "string" ? parsed.url : "";
		const title = typeof parsed.title === "string" ? parsed.title : "";
		const frames = [];
		if (Array.isArray(parsed.frames)) for (const row$1 of parsed.frames) {
			const rec = row$1 ?? {};
			if (typeof rec.png !== "string" || rec.png === "" || typeof rec.targetId !== "string" || rec.targetId === "") continue;
			let bytes;
			try {
				bytes = Buffer.from(rec.png, "base64");
			} catch {
				continue;
			}
			if (bytes.length === 0) continue;
			frames.push({
				targetId: rec.targetId,
				png: bytes,
				fmt: rec.fmt === "jpeg" ? "jpeg" : "png",
				url: typeof rec.url === "string" ? rec.url : "",
				title: typeof rec.title === "string" ? rec.title : ""
			});
		}
		if (frames.length === 0) frames.push({
			targetId,
			png,
			fmt,
			url,
			title
		});
		return {
			png,
			fmt,
			url,
			title,
			targetId,
			frames,
			tabs,
			seq,
			updatedAt: at
		};
	}
	return null;
}
var CliFramePoller = class {
	opts;
	timer = null;
	latest = null;
	seq = 0;
	/** Guard against overlapping ticks (a capture slower than the interval). */
	inFlight = false;
	/** Wall clock of the newest successful frame (0 = never). */
	lastOkAt = 0;
	lastAttemptAt = 0;
	attempts = 0;
	ok = 0;
	skippedInFlight = 0;
	skippedBusy = 0;
	skippedNoSpace = 0;
	timeouts = 0;
	noSentinel = 0;
	watchdogResets = 0;
	/** Consecutive failed captures since the last successful frame (#60). */
	consecutiveFailures = 0;
	lastOutcome = "idle";
	constructor(opts) {
		this.opts = opts;
	}
	now() {
		return (this.opts.now ?? Date.now)();
	}
	get captureTimeoutMs() {
		const configured = this.opts.captureTimeoutMs;
		if (typeof configured === "number" && configured > 0) return configured;
		return Math.max(1e3, this.opts.intervalMs * 3);
	}
	/** An interval age beyond this means the frame pipeline is wedged. */
	get staleAfterMs() {
		const ticks = this.opts.staleTicks;
		const n = typeof ticks === "number" && ticks > 0 ? ticks : 4;
		return this.opts.intervalMs * n;
	}
	/** True when the newest frame is old enough that the panel must say so. */
	isStale() {
		if (this.lastOkAt === 0) return this.lastAttemptAt > 0 && this.now() - this.lastAttemptAt > this.staleAfterMs;
		return this.now() - this.lastOkAt > this.staleAfterMs;
	}
	/** Start polling. Idempotent UNLESS the pipeline is wedged: then it restarts. */
	start() {
		if (this.timer !== null) {
			if (!this.isWedged()) return;
			this.forceReset("start-after-stall");
		}
		this.timer = setInterval(() => {
			this.tick();
		}, this.opts.intervalMs);
		this.timer.unref?.();
		this.tick();
	}
	/**
	* True when the guard is stuck: a capture is in flight yet nothing has landed
	* for longer than a whole capture ceiling. This is the signature of a capture
	* promise that will never settle.
	*/
	isWedged() {
		if (!this.inFlight) return false;
		const since = this.lastAttemptAt;
		if (since === 0) return true;
		return this.now() - since > this.captureTimeoutMs + this.opts.intervalMs;
	}
	/** Clear the wedge without touching the timer; the next tick retries. */
	forceReset(reason) {
		this.inFlight = false;
		this.watchdogResets += 1;
		this.lastOutcome = `watchdog:${reason}`;
	}
	/** Stop polling and drop the cached frame (the panel reverts to its placeholder). */
	stop() {
		if (this.timer !== null) {
			clearInterval(this.timer);
			this.timer = null;
		}
		this.latest = null;
		this.inFlight = false;
		this.lastOkAt = 0;
		this.lastOutcome = "stopped";
	}
	isRunning() {
		return this.timer !== null;
	}
	/**
	* Stop polling but KEEP the cached frame (#60): used when the source is
	* confirmed gone / keeps failing. The panel keeps showing the last good
	* frame (now stale) instead of blanking, and nothing respawns the CLI.
	*/
	halt(reason) {
		if (this.timer !== null) {
			clearInterval(this.timer);
			this.timer = null;
		}
		this.inFlight = false;
		this.lastOutcome = reason;
	}
	/** Count one failed capture; stop polling once the tolerance is spent. */
	noteFailure() {
		this.consecutiveFailures += 1;
		const configured = this.opts.maxConsecutiveFailures;
		const max = typeof configured === "number" && configured > 0 ? configured : 3;
		if (this.consecutiveFailures >= max) this.halt("source-failed");
	}
	/** The newest captured frame, or null when there is none yet. */
	getFrame() {
		return this.latest;
	}
	/** Health snapshot for `bcdp_doctor` and the panel's stale banner. */
	getStatus() {
		const now = this.now();
		return {
			running: this.isRunning(),
			lastOkAt: this.lastOkAt,
			lastAttemptAt: this.lastAttemptAt,
			ageMs: this.lastOkAt === 0 ? null : Math.max(0, now - this.lastOkAt),
			stale: this.isStale(),
			intervalMs: this.opts.intervalMs,
			attempts: this.attempts,
			ok: this.ok,
			skippedInFlight: this.skippedInFlight,
			skippedBusy: this.skippedBusy,
			skippedNoSpace: this.skippedNoSpace,
			timeouts: this.timeouts,
			noSentinel: this.noSentinel,
			watchdogResets: this.watchdogResets,
			lastOutcome: this.lastOutcome
		};
	}
	/** One tick's capture, abandoned after `captureTimeoutMs`. */
	withTimeout(capture) {
		const budget = this.captureTimeoutMs;
		return new Promise((resolve$1) => {
			let done = false;
			const timer = setTimeout(() => {
				if (done) return;
				done = true;
				this.timeouts += 1;
				this.lastOutcome = "timeout";
				resolve$1("");
			}, budget);
			timer.unref?.();
			Promise.resolve().then(capture).then((value) => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				resolve$1(value);
			}, () => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				resolve$1("");
			});
		});
	}
	async tick() {
		if (this.isWedged()) this.forceReset("wedged-guard");
		this.lastAttemptAt = this.now();
		if (this.inFlight) {
			this.skippedInFlight += 1;
			this.lastOutcome = "in-flight";
			return;
		}
		if (this.opts.isBusy && this.opts.isBusy()) {
			this.skippedBusy += 1;
			this.lastOutcome = "busy";
			return;
		}
		if (this.opts.isSourceAlive) {
			let alive;
			try {
				alive = await this.opts.isSourceAlive();
			} catch {
				alive = void 0;
			}
			if (this.timer === null) return;
			if (alive === false) {
				this.stop();
				this.lastOutcome = "source-gone";
				return;
			}
		}
		this.inFlight = true;
		this.attempts += 1;
		try {
			const stdout = await this.withTimeout(this.opts.capture);
			if (stdout === "") {
				if (this.lastOutcome !== "timeout") this.lastOutcome = "no-space";
				this.noteFailure();
				return;
			}
			const frame = parseFrameSentinel(stdout, ++this.seq, this.now());
			if (frame !== null) {
				this.consecutiveFailures = 0;
				this.latest = frame;
				this.lastOkAt = this.now();
				this.ok += 1;
				this.lastOutcome = "ok";
				if (this.opts.onFrame) try {
					this.opts.onFrame(frame);
				} catch {}
			} else {
				this.noSentinel += 1;
				this.lastOutcome = "no-sentinel";
				this.noteFailure();
			}
		} catch {} finally {
			this.inFlight = false;
		}
	}
};
/**
* The capture heredoc.
*
* Two fixes over the old `page.screenshot()` script:
*  1. It captures the browser's ACTIVE tab, not the ego SESSION's preferred
*     target. `bcdp_tab op=new` makes the new tab active in Chrome while the
*     session target can stay on the previous page — which is why the panel
*     used to track tab #1 forever while the inventory said #2 was active.
*     Capturing by an explicit `Target.attachToTarget` session also avoids
*     switching tabs (a passive observer must not steal the agent's target).
*  2. It returns the FULL tab inventory, so the panel lists every tab instead
*     of one synthetic row.
*
* `all` turns on 全模式: every tab in the space is captured in ONE process (one
* attach/shot per tab, capped at `maxTabs`) and returned as `frames[]`, so the
* panel can show a live picture per tab and outline whichever is active. Off =
* 仅激活: a single image for the active tab (what the panel had before).
*
* The old facade path stays as a fallback: a runtime whose `cdp()` rejects a
* sessionId still yields a frame (bound to the session page), just without
* per-tab targeting. Images are JPEG over CDP (no temp file); the fallback
* keeps `page.screenshot()`'s PNG file.
*/
function buildFrameScript(spaceJson, opts = {}) {
	const all = opts.all === true;
	const maxTabs = Math.max(1, Math.min(8, opts.maxTabs ?? 6));
	return `const __task = await taskSpaces.useOrCreate(${spaceJson})\nlet __tabs = []\ntry { __tabs = await browser.listTabs() } catch { __tabs = [] }\nconst __blank = (u) => /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(String(u || ''))\nconst __active = __tabs.find((t) => t.active === true) || __tabs.find((t) => !__blank(t.url)) || __tabs[0] || null\nconst __all = ${all ? "true" : "false"}\nconst __cap = async (t) => {\n  try {\n    const __att = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })\n    const __sid = __att && __att.sessionId\n    if (!__sid) return null\n    let __u = t.url || ''\n    let __ti = t.title || ''\n    try {\n      const __m = await cdp('Runtime.evaluate', { expression: '({url: location.href, title: document.title})', returnByValue: true }, __sid)\n      const __v = (__m && __m.result && __m.result.value) || {}\n      __u = __v.url || __u\n      __ti = __v.title || __ti\n    } catch {}\n    const __s = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70, fromSurface: true }, __sid)\n    try { await cdp('Target.detachFromTarget', { sessionId: __sid }) } catch {}\n    if (!__s || !__s.data) return null\n    return { targetId: t.targetId, png: __s.data, fmt: 'jpeg', url: __u, title: __ti }\n  } catch { return null }\n}\nconst __frames = []\nconst __plan = __all ? __tabs.slice(0, ${maxTabs}) : (__active ? [__active] : [])\nfor (const __t of __plan) {\n  const __img = await __cap(__t)\n  if (__img) __frames.push(__img)\n}\nlet __png = ''\nlet __fmt = 'jpeg'\nlet __url = ''\nlet __title = ''\nlet __targetId = ''\nconst __actImg = __frames.find((f) => __active && f.targetId === __active.targetId) || __frames[0] || null\nif (__actImg) { __png = __actImg.png; __fmt = __actImg.fmt; __url = __actImg.url; __title = __actImg.title; __targetId = __actImg.targetId }\nif (__png === '') {\n  let __info = {}\n  try { __info = await page.info() } catch { __info = {} }\n  const __p = await page.screenshot({ fullPage: false })\n  const __fs = await import('node:fs/promises')\n  __png = (await __fs.readFile(__p)).toString('base64')\n  try { await __fs.unlink(__p) } catch {}\n  __fmt = 'png'\n  __url = __url || __info.url || ''\n  __title = __title || __info.title || ''\n  if (__targetId === '') {\n    const __match = __tabs.find((t) => (__info.url || '') !== '' && t.url === __info.url)\n    __targetId = (__match && __match.targetId) || ''\n  }\n  __frames.push({ targetId: __targetId, png: __png, fmt: __fmt, url: __url, title: __title })\n}\nconsole.log(${JSON.stringify(FRAME_SENTINEL)} + JSON.stringify({ png: __png, fmt: __fmt, url: __url, title: __title, targetId: __targetId, frames: __frames, tabs: __tabs.map((t) => ({ targetId: t.targetId, url: t.url || '', title: t.title || '', active: t.active === true })) }))\n`;
}

//#endregion
//#region src/cdp/cli-browser-liveness.ts
const EGO_PROCESS_RE = /^ego(\.exe)?$/i;
function baseName(path$1) {
	const trimmed$1 = path$1.trim().replace(/^["']+|["']+$/g, "");
	const idx = Math.max(trimmed$1.lastIndexOf("/"), trimmed$1.lastIndexOf("\\"));
	return idx >= 0 ? trimmed$1.slice(idx + 1) : trimmed$1;
}
function matchesCli(image, cliPath) {
	const name$1 = baseName(image);
	if (name$1 === "") return false;
	if (EGO_PROCESS_RE.test(name$1)) return true;
	const want = baseName(cliPath);
	return want !== "" && name$1.toLowerCase() === want.toLowerCase();
}
/**
* Extract the process image names from a process-table listing.
* @internal exported for tests
*/
function parseProcessImages(listing, platform) {
	const out = [];
	for (const raw of listing.split(/\r?\n/)) {
		const line = raw.trim();
		if (line === "") continue;
		if (platform === "win32") {
			const quoted = /^"([^"]+)"/.exec(line);
			out.push(quoted ? quoted[1] : line.split(",")[0] ?? "");
		} else out.push(baseName(line));
	}
	return out.filter((name$1) => name$1 !== "");
}
/**
* Is the ego CLI's browser running?
* `true` / `false` when known, `undefined` when no source could answer.
*/
async function probeCliBrowserRunning(deps) {
	const platform = deps.platform ?? process.platform;
	if (deps.cliPath !== "" && deps.runStatus) try {
		const res = await deps.runStatus(deps.cliPath);
		if (res && res.exitCode === 0 && !res.timedOut && res.spawnErrorCode === void 0) {
			const stdoutParsed = parseCliStatus(res.stdout ?? "");
			const parsed = stdoutParsed.ok ? stdoutParsed : parseCliStatus(res.stderr ?? "");
			if (parsed.ok) return parsed.running;
		}
	} catch {}
	let listing;
	try {
		listing = await deps.listProcesses();
	} catch {
		listing = void 0;
	}
	if (typeof listing !== "string" || listing.trim() === "") return void 0;
	const images = parseProcessImages(listing, platform);
	if (images.length === 0) return void 0;
	return images.some((image) => matchesCli(image, deps.cliPath));
}

//#endregion
//#region src/cast/trajectory.ts
/** Env switch. `1` = paths are humanised; anything else = the old single-move behaviour. */
const HUMANIZE_ENV = "BCDP_HUMANIZE";
/** Defaults: enough intermediate moves to cross a list, few enough that a drag is not a slideshow. */
const DEFAULT_STEPS = 10;
const DEFAULT_JITTER = .12;
/** Hard bounds: 0 steps is "not humanised", and more than 60 moves is a drag nobody asked to wait for. */
const MIN_STEPS = 2;
const MAX_STEPS = 60;
/** Is the humanised path enabled for this process? One place, so the answer cannot differ per caller. */
function humanizeEnabled(env = process.env) {
	return env[HUMANIZE_ENV] === "1";
}
/** A tiny deterministic LCG. Not random, not cryptographic -- just repeatable. */
function lcg(seed) {
	let state$1 = Math.floor(seed) >>> 0 || 1;
	return () => {
		state$1 = state$1 * 1664525 + 1013904223 >>> 0;
		return state$1 / 4294967296;
	};
}
function clampSteps(steps) {
	const n = Math.round(Number(steps ?? DEFAULT_STEPS));
	if (!Number.isFinite(n)) return DEFAULT_STEPS;
	return Math.min(MAX_STEPS, Math.max(MIN_STEPS, n));
}
function clampJitter(jitter) {
	const v = Number(jitter ?? DEFAULT_JITTER);
	if (!Number.isFinite(v)) return DEFAULT_JITTER;
	return Math.min(1, Math.max(0, v));
}
/**
* Build the path from `from` to `to`, EXCLUDING the start point and INCLUDING the end point.
*
* The caller already knows the start: it pressed the button there. Returning it again would make the
* generated script press twice.
*
* Progress is eased (t^0.85) rather than linear -- a hand accelerates then settles, and a perfectly
* even spacing is the shape a script has. The easing is monotone, so the path never doubles back on
* itself, which a drag-and-drop target would read as a cancelled gesture.
*/
function humanizePath(from, to, opts = {}) {
	const steps = clampSteps(opts.steps);
	const jitter = clampJitter(opts.jitter);
	const next = lcg(opts.seed ?? 1);
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const length = Math.hypot(dx, dy);
	const out = [];
	for (let i = 1; i <= steps; i += 1) {
		const t = Math.pow(i / steps, .85);
		const px = length === 0 ? 0 : -dy / length;
		const py = length === 0 ? 0 : dx / length;
		const wobble = (next() * 2 - 1) * jitter * length * (1 - t);
		const point = {
			x: from.x + dx * t + px * wobble,
			y: from.y + dy * t + py * wobble
		};
		out.push({
			x: Math.round(point.x),
			y: Math.round(point.y)
		});
	}
	const last$1 = out[out.length - 1];
	if (last$1) {
		last$1.x = Math.round(to.x);
		last$1.y = Math.round(to.y);
	}
	return out;
}
/** The script fragment that walks the path with the page's mouse, DOWN already held. */
function humanizedDragScript(path$1, pauseMs = 12) {
	const lines = path$1.map((p) => `await page.mouse.move(${p.x}, ${p.y})`);
	const pause = pauseMs > 0 ? `await page.waitForTimeout(${Math.round(pauseMs)})\n` : "";
	return `${lines.join("\n")}\n${pause}`;
}

//#endregion
//#region src/worker/endpoint-authority.ts
/** pid:port identity of one browser instance; stable across ws reconnects. */
function instanceKey(pid, port) {
	return `${pid ?? "nopid"}:${port ?? "noport"}`;
}
const LOOPBACK_HOSTS = new Set([
	"127.0.0.1",
	"localhost",
	"0.0.0.0",
	"::1",
	"[::1]"
]);
/**
* Is this host (or ws/http URL host segment) loopback? A proxy-prefixed host
* segment like "gateway.corp:8443/127.0.0.1" is NOT loopback — that is a remote
* path and keeps env authority (#12 regression guard).
*/
function isLoopbackHost(host) {
	return LOOPBACK_HOSTS.has(host.toLowerCase());
}
function num$2(v) {
	return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}
function str$2(v) {
	return typeof v === "string" && v !== "" ? v : null;
}
/** browser.json / launcher.json share one shape interest: port + optional ws endpoint + pid. */
function stateRecord(raw, source, fresh$1) {
	if (raw === null) return null;
	const port = num$2(raw.port);
	if (port === null) return null;
	return {
		port,
		wsUrl: str$2(raw.wsUrl) ?? (str$2(raw.endpoint)?.startsWith("ws") ? str$2(raw.endpoint) : null),
		pid: num$2(raw.pid),
		source,
		fresh: fresh$1
	};
}
/** Parse EGO_LINUX_CDP_URL into a candidate; unparseable (proxy-prefixed) URLs keep env-source with wsUrl only. */
function envCandidate(env) {
	const raw = env.EGO_LINUX_CDP_URL;
	if (!raw) return null;
	let parsed;
	try {
		parsed = new URL(raw);
	} catch {
		parsed = null;
	}
	if (parsed === null || !isLoopbackHost(parsed.hostname)) return {
		port: null,
		wsUrl: raw,
		pid: null,
		source: "env",
		fresh: 0,
		trustWsUrl: true
	};
	return {
		port: num$2(Number(parsed.port)),
		wsUrl: raw,
		pid: null,
		source: "env",
		fresh: 0
	};
}
/**
* Build the resolver bound to one set of state paths. `fingerprint()` lets the
* 5s watcher skip ALL probing (zero network) while neither mtime nor the
* recorded port changed; `remoteAuthoritative()` gates the whole watcher off
* for remote env.
*/
function createEndpointResolver(io, paths) {
	const envRemote = () => {
		const c = envCandidate(io.env);
		return c !== null && c.source === "env" && c.port === null;
	};
	async function collectCandidates() {
		const [stateMtime, launcherMtime, stateRaw, launcherRaw] = await Promise.all([
			io.statMtime(paths.browserStatePath),
			io.statMtime(paths.launcherStatePath),
			io.readJson(paths.browserStatePath),
			io.readJson(paths.launcherStatePath)
		]);
		const out = [];
		const state$1 = stateRecord(stateRaw, "state", stateMtime);
		if (state$1) out.push({
			...state$1,
			fresh: Math.max(stateMtime, state$1.fresh)
		});
		const launcher = stateRecord(launcherRaw, "launcher", launcherMtime);
		if (launcher) out.push({
			...launcher,
			fresh: Math.max(launcherMtime, launcher.fresh)
		});
		const candidates = out.map((r) => ({
			port: r.port,
			wsUrl: r.wsUrl,
			pid: r.pid,
			source: r.source,
			fresh: r.fresh
		}));
		candidates.sort((a, b) => Number(io.isAlive(b.pid ?? -1)) - Number(io.isAlive(a.pid ?? -1)) || b.fresh - a.fresh);
		return candidates;
	}
	async function probeCandidate(c) {
		if (c.trustWsUrl === true && c.wsUrl !== null) return {
			wsUrl: c.wsUrl,
			port: c.port,
			pid: c.pid,
			instanceKey: instanceKey(c.pid, c.port)
		};
		if (c.port === null) return null;
		const version = await io.fetchVersion(`http://127.0.0.1:${c.port}/json/version`);
		if (version === null) return null;
		const wsUrl = c.wsUrl ?? str$2(version.wsUrl);
		if (wsUrl === null) return null;
		return {
			wsUrl,
			port: c.port,
			pid: c.pid,
			instanceKey: instanceKey(c.pid, c.port)
		};
	}
	async function resolve$1() {
		const env = envCandidate(io.env);
		if (env !== null && env.trustWsUrl === true) return {
			wsUrl: env.wsUrl,
			port: null,
			pid: null,
			instanceKey: instanceKey(null, null)
		};
		const candidates = await collectCandidates();
		for (const c of candidates) {
			const hit = await probeCandidate(c);
			if (hit !== null) return hit;
		}
		if (env !== null && env.source === "env") {
			const hit = await probeCandidate(env);
			if (hit !== null) return hit;
			if (env.wsUrl !== null && env.port === null) return {
				wsUrl: env.wsUrl,
				port: null,
				pid: null,
				instanceKey: instanceKey(null, null)
			};
		}
		return null;
	}
	async function fingerprint() {
		const [a, b, stateRaw, launcherRaw] = await Promise.all([
			io.statMtime(paths.browserStatePath),
			io.statMtime(paths.launcherStatePath),
			io.readJson(paths.browserStatePath),
			io.readJson(paths.launcherStatePath)
		]);
		const state$1 = stateRecord(stateRaw, "state", a);
		const launcher = stateRecord(launcherRaw, "launcher", b);
		return `${a}:${state$1?.port ?? "-"}|${b}:${launcher?.port ?? "-"}`;
	}
	return {
		resolve: resolve$1,
		fingerprint,
		remoteAuthoritative: envRemote
	};
}

//#endregion
//#region src/worker/human-check.ts
/** Host suffix (and optional path hint) -> kind. Longest suffix wins, so `challenges.cloudflare.com`
*  is not mistaken for `cloudflare.com`'s captcha endpoint. */
const CHALLENGE_IFRAME_HOSTS = [
	{
		host: "google.com",
		path: /\/recaptcha\//i,
		kind: "recaptcha"
	},
	{
		host: "recaptcha.net",
		kind: "recaptcha"
	},
	{
		host: "hcaptcha.com",
		kind: "hcaptcha"
	},
	{
		host: "challenges.cloudflare.com",
		kind: "turnstile"
	},
	{
		host: "cloudflare.com",
		path: /cdn-cgi\/challenge-platform/i,
		kind: "cloudflare"
	},
	{
		host: "geetest.com",
		kind: "geetest"
	},
	{
		host: "geetest.cn",
		kind: "geetest"
	}
];
/** Selector -> kind. Ordered: the first match decides, so the specific vendor widget wins over `#captcha`. */
const CHALLENGE_SELECTORS = [
	{
		selector: ".g-recaptcha",
		kind: "recaptcha"
	},
	{
		selector: ".h-captcha",
		kind: "hcaptcha"
	},
	{
		selector: ".cf-turnstile",
		kind: "turnstile"
	},
	{
		selector: "#challenge-form",
		kind: "cloudflare"
	},
	{
		selector: ".challenge-form",
		kind: "cloudflare"
	},
	{
		selector: ".geetest_holder",
		kind: "geetest"
	},
	{
		selector: "[class*=\"geetest_slider\"]",
		kind: "slider"
	},
	{
		selector: "#nc_1_wrapper",
		kind: "slider"
	},
	{
		selector: ".slider-verify",
		kind: "slider"
	},
	{
		selector: "#captcha",
		kind: "text"
	},
	{
		selector: ".captcha",
		kind: "text"
	}
];
/** Body-text patterns. Tested in order; the drag/slider wording is the narrower class so it comes first. */
const CHALLENGE_TEXT = [{
	pattern: /滑块|拖动滑块|slide to verify|drag the slider|complete the puzzle/i,
	kind: "slider"
}, {
	pattern: /verify you are human|your activity looks unusual|i'?m not a robot|人机验证|安全验证|我是人类|验证码|请完成验证|captcha/i,
	kind: "text"
}];
/** How much body text the tables look at. Unchanged from the probe that came before this file. */
const BODY_TEXT_MAX = 12e4;
/**
* The in-page probe, generated from the tables above so there is exactly one copy of each heuristic.
*
* Synchronous on purpose: the cast worker evaluates it with `awaitPromise: false` on every tick, and a
* probe that could hang would hold that tick. The MutationObserver only RECORDS (`window.__bcdpHuman`)
* and the next tick reads it -- the freshness window is generous because a challenge page is a page you
* look at, not one you scroll through.
*/
function buildHumanCheckProbe() {
	return `(() => {
  const T = ${JSON.stringify({
		hosts: CHALLENGE_IFRAME_HOSTS.map((e) => ({
			host: e.host,
			path: e.path ? e.path.source : null,
			flags: e.path ? e.path.flags : "",
			kind: e.kind
		})),
		selectors: CHALLENGE_SELECTORS.map((e) => ({
			selector: e.selector,
			kind: e.kind
		})),
		text: CHALLENGE_TEXT.map((e) => ({
			pattern: e.pattern.source,
			flags: e.pattern.flags,
			kind: e.kind
		})),
		max: BODY_TEXT_MAX
	})}
  const now = Date.now()
  const hostOf = (src) => { try { return new URL(src, 'https://invalid.test/').hostname.toLowerCase() } catch { return '' } }
  const kindOfSrc = (src) => {
    if (!src || src.indexOf('://') < 0) return null
    const host = hostOf(src)
    if (!host) return null
    for (const e of T.hosts) {
      if (host !== e.host && !host.endsWith('.' + e.host)) continue
      if (e.path && !new RegExp(e.path, e.flags).test(src)) continue
      return e.kind
    }
    return null
  }
  // The observer's memory wins when it is fresh: a wall that mounted between ticks is still a wall.
  const mem = window.__bcdpHuman
  const fresh = mem && Number.isFinite(mem.at) && now - mem.at <= 15000 ? mem : null
  const watch = () => {
    if (window.__bcdpHumanObserver || typeof MutationObserver !== 'function' || !document.documentElement) return
    const mark = (kind) => { window.__bcdpHuman = { kind: kind, at: Date.now() } }
    const scan = () => {
      for (const s of T.selectors) { try { if (document.querySelector(s.selector)) return s.kind } catch {} }
      return null
    }
    const obs = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes || []) {
        if (!n || n.nodeType !== 1) continue
        const tag = (n.tagName || '').toLowerCase()
        if (tag === 'iframe') { const k = kindOfSrc(n.getAttribute && n.getAttribute('src')); if (k) { mark(k); return } }
        const k = scan()
        if (k) { mark(k); return }
      }
    })
    try { obs.observe(document.documentElement, { childList: true, subtree: true }) } catch {}
    window.__bcdpHumanObserver = obs
  }
  const verdict = (kind) => {
    const s = []
    s.push(kind === 'text' || kind === 'slider' ? 'text:' + kind : 'iframes-or-selector:' + kind)
    if (navigator && navigator.webdriver === true) s.push('webdriver')
    if (/headless/i.test((navigator && navigator.userAgent) || '')) s.push('headless-ua')
    return { detected: true, kind: kind, signals: s }
  }
  if (fresh && fresh.kind) return verdict(fresh.kind)
  for (const f of document.querySelectorAll('iframe')) {
    const k = kindOfSrc(f && (f.getAttribute ? f.getAttribute('src') : f.src))
    if (k) { watch(); return verdict(k) }
  }
  for (const s of T.selectors) {
    let hit = null
    try { hit = document.querySelector(s.selector) } catch {}
    if (hit) { watch(); return verdict(s.kind) }
  }
  const text = String((document.body && document.body.innerText) || '').slice(0, T.max)
  for (const t of T.text) {
    if (new RegExp(t.pattern, t.flags).test(text)) { watch(); return verdict(t.kind) }
  }
  watch()
  const s = []
  if (navigator && navigator.webdriver === true) s.push('webdriver')
  if (/headless/i.test((navigator && navigator.userAgent) || '')) s.push('headless-ua')
  return { detected: false, kind: null, signals: s }
})()`;
}
/** The probe for callers that only need `{detected, kind, signals}` (browser_fetch). */
const HUMAN_CHECK_PROBE = buildHumanCheckProbe();

//#endregion
//#region src/antibot-evidence.ts
const SUSPECT_URL = [
	[/\/captcha(?:\/|\?|$)/i, "url:/captcha"],
	[/\/sorry(?:\/|\?|$)/i, "url:/sorry"],
	[/[?&\/]antip=/i, "url:/antip"],
	[/wappass\.baidu\.com|verify\.baidu\.com/i, "url:baidu-verify"],
	[/ds_svcp\.html|bioc-static\.cdn\.bcebos\.com|seccaptcha/i, "url:baidu-secure"],
	[/risk\/verify/i, "url:risk-verify"],
	[/consent\.google\.com/i, "url:google-consent"]
];
const SUSPECT_TITLE = [
	[/captcha|验证码|安全验证|人机验证|访问验证|滑动验证|行为验证/i, "title:captcha"],
	[/just a moment|attention required|checking your browser/i, "title:cloudflare"],
	[/unusual traffic|异常流量|访问过于频繁/i, "title:traffic"],
	[/verify|verification|robot/i, "title:verify"]
];
const SUSPECT_BODY = [
	[/SourceVerifyCode/i, "body:SourceVerifyCode"],
	[/拖动滑块|滑动验证|滑动拼图|拖动下方滑块|按住滑块/i, "body:slider"],
	[/请输入验证码|点选验证|图形验证码|依次点击|完成安全验证/i, "body:captcha-input"],
	[/unusual traffic|异常流量|访问过于频繁|访问异常/i, "body:traffic"],
	[/g-recaptcha|h-captcha|cf-turnstile|geetest|recaptcha\/api/i, "body:widget"],
	[/verify (?:you are|that you are) (?:a )?human|are you a robot|i'm not a robot|confirm you are not a robot/i, "body:human-check"],
	[/wappass\.baidu\.com|ds_svcp\.html|verify\.baidu\.com/i, "body:baidu-verify"],
	[/<title[^>]*>[^<]*(?:验证|验证码|限制访问|captcha|Access Denied)[^<]*<\/title>/i, "body:title-tag"]
];
function titleOfHtml(html) {
	const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
	return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 300) : "";
}
/** Pure signal scan over (finalUrl, html). Reports human-readable signal names. */
function detectVerificationPage(finalUrl, html) {
	const url = String(finalUrl ?? "");
	const body = String(html ?? "");
	const signals = [];
	for (const [re, tag] of SUSPECT_URL) if (re.test(url)) signals.push(tag);
	const title = titleOfHtml(body);
	if (title !== "") {
		for (const [re, tag] of SUSPECT_TITLE) if (re.test(title)) signals.push(tag);
	}
	const head = body.slice(0, 2e5);
	for (const [re, tag] of SUSPECT_BODY) if (re.test(head)) signals.push(tag);
	return {
		suspected: signals.length > 0,
		signals: [...new Set(signals)]
	};
}
function safeName(raw) {
	const cleaned = String(raw ?? "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
	return cleaned === "" ? "unknown" : cleaned;
}
function hostOf(url) {
	try {
		return new URL(url).host || "unknown-host";
	} catch {
		return "invalid-url";
	}
}
/** Write page.html + meta.json under rootDir/<host>-<timestamp>[-n]. Never throws. */
function saveAntibotEvidence(input) {
	try {
		const html = String(input.html ?? "");
		const rootDir = input.rootDir;
		const now = input.now ?? /* @__PURE__ */ new Date();
		const base = `${safeName(hostOf(input.finalUrl || input.url))}-${now.toISOString().replace(/[:.]/g, "-")}`;
		fs.mkdirSync(rootDir, { recursive: true });
		let dir = "";
		for (let i = 1; i <= 100; i++) {
			const candidate = path.join(rootDir, i === 1 ? base : `${base}-${i}`);
			try {
				fs.mkdirSync(candidate);
				dir = candidate;
				break;
			} catch (e) {
				if (e.code !== "EEXIST") throw e;
			}
		}
		if (dir === "") return {
			ok: false,
			error: "could not allocate evidence directory (100 name collisions)"
		};
		const meta = {
			schema: "browser-cdp-antibot-evidence/v1",
			capturedAt: now.toISOString(),
			url: input.url,
			finalUrl: input.finalUrl,
			statusCode: input.statusCode ?? null,
			humanCheck: input.humanCheck ?? null,
			signals: input.signals ?? [],
			title: titleOfHtml(html),
			htmlBytes: Buffer.byteLength(html, "utf8"),
			htmlTruncated: Boolean(input.htmlTruncated),
			files: ["page.html", "meta.json"],
			interrupt: {
				stop: true,
				retry: false,
				solveInPage: false,
				humanAction: "complete-verification-in-browser-then-retry"
			}
		};
		fs.writeFileSync(path.join(dir, "page.html"), html, "utf8");
		fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2) + "\n", "utf8");
		return {
			ok: true,
			dir,
			files: ["page.html", "meta.json"],
			signals: input.signals ?? []
		};
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : String(error)
		};
	}
}
/** Note appended to bot-wall/ok payloads: where evidence lives or why it could not be saved. */
function antibotEvidenceNote(ev, signals) {
	const sig = signals.length ? signals.join(", ") : "none";
	if (ev.ok) return ` | verification page evidence retained at ${ev.dir} (${ev.files.join(", ")}; signals: ${sig}); not solved automatically`;
	return ` | verification page evidence could not be saved (${ev.error}; signals: ${sig}); not solved automatically`;
}
/** Structured record for callers: detection + where it was saved. */
function verificationRecord(signals, evidence) {
	return {
		suspected: true,
		signals,
		evidence,
		note: antibotEvidenceNote(evidence, signals)
	};
}

//#endregion
//#region src/proxy-group.ts
/** The two fixed endpoints. Overridable only for tests / offline hosts. */
const OVERSEAS_ENDPOINT = "https://www.google.com/";
const DOMESTIC_ENDPOINT = "https://www.baidu.com/";
const DEFAULT_TIMEOUT_MS$1 = 3e3;
const REFUSED_MS = 1e3;
/**
* Accept `host:port`, `http://host:port`, or a SOCKS5 address.
*
* Anything else is an explicit error. The proxies people run here are HTTP
* CONNECT and SOCKS5; `https://` silently fails with a bare 000 that looks
* exactly like a dead proxy, so it is refused with its own message.
*
* 1.22.0: the SOCKS family was previously refused outright, which meant a
* perfectly good `socks5://` proxy could be configured in union-search but not
* here — and `proxyGroup` is the ORDER SOURCE that union-search follows. The
* aliases below are deliberately the same list union-search's
* `parseProxyEndpoint` (dsh-union-search/src/proxy-follow.ts, SCHEME_ALIASES)
* accepts, because that plugin reads these strings verbatim out of
* `settings.describe()`. Widening one side without the other produces either
* "the panel rejects what the host can run" or "the panel saves what the host
* calls unsupported" — see tests/proxy-scheme.test.ts, which drives both
* implementations with the same inputs.
*/
function parseProxy(raw) {
	const parsed = parseProxyEndpointLoose(raw);
	if (!parsed.ok) return parsed;
	return parsed;
}
/**
* Canonical scheme → the spelling we store.
*
* Aliases all collapse onto `socks5://`, so the same proxy typed as `sock:`,
* `socks:` or `socks5:` is ONE entry: the panel de-duplicates by normalised
* value (`sameProxyEntry`), and three spellings of one proxy would otherwise
* look like three candidates in doctor output and the probe matrix.
* `socks5h` keeps its own spelling because "resolve DNS at the proxy" is a
* real semantic difference the user may have asked for.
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
* Which protocol a proxy string speaks. Everything unknown/unschemed reads as
* `http` — that is the historical default and must not change, or every
* existing `host:port` entry silently becomes something else.
*/
function proxySchemeOf(raw) {
	const text = String(raw ?? "").trim();
	const matched = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text);
	if (matched === null) return "http";
	return PROXY_SCHEMES[`${matched[1].toLowerCase()}:`] ?? "http";
}
function parseProxyEndpointLoose(raw) {
	const text = String(raw ?? "").trim();
	if (text === "") return {
		ok: false,
		error: "empty proxy"
	};
	const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
	let url;
	try {
		url = new URL(withScheme);
	} catch {
		return {
			ok: false,
			error: `not a proxy address: ${text}`
		};
	}
	if (url.protocol === "https:") return {
		ok: false,
		error: "https is not a proxy protocol — these proxies are HTTP CONNECT or SOCKS5, use http://host:port or socks5://host:port"
	};
	if (url.protocol === "socks4:" || url.protocol === "socks4a:") return {
		ok: false,
		error: `${url.protocol.replace(":", "")} is not supported — only SOCKS5 is implemented (the probe handshake and union-search have no SOCKS4 path), use socks5://host:port`
	};
	const scheme = PROXY_SCHEMES[url.protocol];
	if (scheme === void 0) return {
		ok: false,
		error: `${url.protocol.replace(":", "")} is not supported — use http://host:port or socks5://host:port`
	};
	if (url.hostname === "" || url.port === "") return {
		ok: false,
		error: `proxy needs host and port: ${text}`
	};
	return {
		ok: true,
		proxy: `${scheme === "socks5h" ? "socks5h" : scheme}://${url.hostname}:${url.port}`
	};
}
/** One CONNECT tunnel, then a minimal GET. Never throws; failures come back as `code: 0`. */
async function getThroughProxy(proxy, target, timeoutMs = DEFAULT_TIMEOUT_MS$1) {
	const started = Date.now();
	const proxyUrl = new URL(proxy);
	const targetUrl = new URL(target);
	const authority = `${targetUrl.hostname}:${targetUrl.port || "443"}`;
	return await new Promise((resolve$1) => {
		let settled = false;
		const finish$1 = (attempt) => {
			if (settled) return;
			settled = true;
			resolve$1({
				...attempt,
				ms: attempt.ms > 0 ? attempt.ms : Date.now() - started
			});
		};
		const req = request({
			host: proxyUrl.hostname,
			port: Number(proxyUrl.port || "80"),
			method: "CONNECT",
			path: authority,
			headers: { host: authority },
			timeout: timeoutMs
		});
		const tunnelRef = { current: null };
		const hardTimer = setTimeout(() => {
			try {
				tunnelRef.current?.destroy();
			} catch {}
			finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "Operation timed out"
			});
		}, timeoutMs + 250);
		const settle = (attempt) => {
			clearTimeout(hardTimer);
			finish$1(attempt);
		};
		let connected = false;
		req.on("connect", (res, socket) => {
			connected = true;
			tunnelRef.current = socket;
			if (res.statusCode !== 200) {
				settle({
					code: 0,
					ms: Date.now() - started,
					error: `CONNECT tunnel failed, response ${res.statusCode}`
				});
				socket.destroy();
				return;
			}
			const tls = connect$1({
				socket,
				servername: targetUrl.hostname
			});
			tls.setTimeout(timeoutMs, () => {
				tls.destroy();
				settle({
					code: 0,
					ms: Date.now() - started,
					error: "Operation timed out"
				});
			});
			tls.on("secureConnect", () => {
				tls.write(`GET ${targetUrl.pathname || "/"} HTTP/1.1\r\nHost: ${targetUrl.host}\r\nUser-Agent: dsh-browser-cdp proxy probe\r\nAccept: */*\r\nConnection: close\r\n\r\n`);
			});
			tls.on("data", (chunk) => {
				const matched = /^HTTP\/1\.[01] (\d{3})/.exec(chunk.toString("latin1"));
				if (matched) settle({
					code: Number(matched[1]),
					ms: Date.now() - started
				});
			});
			tls.on("error", (error) => settle({
				code: 0,
				ms: Date.now() - started,
				error: error.message
			}));
			tls.on("end", () => settle({
				code: 0,
				ms: Date.now() - started,
				error: "tunnel closed before a response"
			}));
			tls.on("close", () => settle({
				code: 0,
				ms: Date.now() - started,
				error: "tunnel closed before a response"
			}));
		});
		req.on("timeout", () => {
			req.destroy();
			finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "Operation timed out"
			});
		});
		req.on("error", (error) => settle({
			code: 0,
			ms: Date.now() - started,
			error: error.message
		}));
		req.on("close", () => {
			if (!connected) settle({
				code: 0,
				ms: Date.now() - started,
				error: "connection closed before CONNECT response"
			});
		});
		req.end();
	});
}
/** HTTP status + elapsed time + error text → one verdict. The order matters. */
function classifyAttempt(attempt, timeoutMs = DEFAULT_TIMEOUT_MS$1) {
	if (attempt.code >= 200 && attempt.code < 400) return "ok";
	const error = String(attempt.error || "");
	if (/CONNECT tunnel failed/i.test(error)) return "proxy-tunnel-failed";
	if (/socks5|socks handshake|proxy could not reach the target/i.test(error)) return "proxy-tunnel-failed";
	if (attempt.code === 0) {
		if (/could not connect|ECONNREFUSED|ECONNRESET|connect failed|EHOSTUNREACH|ENOTFOUND/i.test(error)) return "proxy-unreachable";
		if (/timed out|ETIMEDOUT|timeout/i.test(error) || attempt.ms >= timeoutMs * .8) return "target-timeout";
		return "none";
	}
	if (attempt.ms < REFUSED_MS && (attempt.code === 0 || attempt.code >= 500)) return "proxy-unreachable";
	return "none";
}
/**
* Probe through whichever protocol the proxy speaks.
*
* 1.22.0: HTTP CONNECT and SOCKS5 are two different handshakes, so the probe
* dispatch is by scheme and the HTTP path is left byte-for-byte untouched.
* Widening `getThroughProxy` itself would have put the existing, working http
* path at regression risk for no gain.
*/
async function probeThrough(proxy, target, timeoutMs = DEFAULT_TIMEOUT_MS$1) {
	return proxySchemeOf(proxy) === "http" ? getThroughProxy(proxy, target, timeoutMs) : getThroughSocks5(proxy, target, timeoutMs);
}
/**
* One SOCKS5 probe: handshake (with optional user/pass auth), then an HTTPS GET
* over the resulting tunnel. Never throws; failures come back as `code: 0`.
*
* Why undici first: `Socks5ProxyAgent` is the same SOCKS implementation
* union-search's HTTP layer uses, so both plugins agree on what "this proxy
* works" means. It is NOT a declared dependency of this package, though, so the
* import is optional and the handshake below is the fallback — a missing
* optional module must not turn every socks proxy into "unreachable".
*
* `forceHandshake` exists so the fallback is testable at all: without it the
* hand-written path only runs on hosts where undici happens to be missing, i.e.
* exactly nowhere in CI. Both paths must produce the same verdicts; only the
* wording of a failure differs (undici surfaces its own error codes).
*/
async function getThroughSocks5(proxy, target, timeoutMs = DEFAULT_TIMEOUT_MS$1, options = {}) {
	if (options.forceHandshake !== true) {
		const viaUndici = await probeSocks5WithUndici(proxy, target, timeoutMs);
		if (viaUndici !== null) return viaUndici;
	}
	return await probeSocks5ByHand(proxy, target, timeoutMs);
}
/** undici path. Returns null when the module (or the agent class) is unavailable. */
async function probeSocks5WithUndici(proxy, target, timeoutMs) {
	let undici = null;
	try {
		undici = await import("./undici-DWRclhue.js").then(__toDynamicImportESM(1));
	} catch {
		return null;
	}
	const Agent = undici.Socks5ProxyAgent;
	if (typeof Agent !== "function") return null;
	const started = Date.now();
	let dispatcher = null;
	let deadlineTimer;
	const deadline = new Promise((resolve$1) => {
		deadlineTimer = setTimeout(() => resolve$1({
			code: 0,
			ms: Date.now() - started,
			error: "Operation timed out"
		}), timeoutMs + 250);
	});
	const attempt = async () => {
		dispatcher = new Agent(proxy);
		const response = await undici.fetch(target, {
			dispatcher,
			method: "GET",
			redirect: "manual",
			headers: {
				"user-agent": "dsh-browser-cdp proxy probe",
				accept: "*/*"
			},
			signal: AbortSignal.timeout(timeoutMs)
		});
		try {
			await response.body?.cancel();
		} catch {}
		return {
			code: response.status,
			ms: Date.now() - started
		};
	};
	try {
		return await Promise.race([attempt(), deadline]);
	} catch (error) {
		const message = describeFetchFailure(error);
		const timedOut = error?.name === "TimeoutError" || /timed out|timeout/i.test(message);
		return {
			code: 0,
			ms: Date.now() - started,
			error: timedOut ? "Operation timed out" : `socks5 probe failed: ${message}`
		};
	} finally {
		clearTimeout(deadlineTimer);
		try {
			dispatcher?.close?.();
		} catch {}
	}
}
/**
* undici's `fetch failed` hides the reason one level down in `cause`. Each of
* them is a different user action (wrong port vs. proxy refused vs. DNS), so
* flattening them to one string loses the whole point of probing.
*/
function describeFetchFailure(error) {
	const parts = [];
	let cursor = error;
	for (let depth = 0; depth < 4 && cursor !== null && cursor !== void 0; depth += 1) {
		const node = cursor;
		const piece = [typeof node.message === "string" ? node.message : "", typeof node.code === "string" ? node.code : ""].filter((value) => value !== "").join(" / ");
		if (piece !== "" && !parts.includes(piece)) parts.push(piece);
		cursor = node.cause;
	}
	return parts.length === 0 ? String(error) : parts.join(": ");
}
/** RFC 1928 (SOCKS5) + RFC 1929 (user/pass) handshake over a raw socket. */
async function probeSocks5ByHand(proxy, target, timeoutMs) {
	const started = Date.now();
	const proxyUrl = new URL(proxy);
	const targetUrl = new URL(target);
	const username = decodeURIComponent(proxyUrl.username ?? "");
	const password = decodeURIComponent(proxyUrl.password ?? "");
	const host = targetUrl.hostname;
	const port = Number(targetUrl.port || (targetUrl.protocol === "https:" ? "443" : "80"));
	const wantTls = targetUrl.protocol === "https:";
	return await new Promise((resolve$1) => {
		let settled = false;
		const finish$1 = (attempt) => {
			if (settled) return;
			settled = true;
			clearTimeout(hardTimer);
			resolve$1({
				...attempt,
				ms: attempt.ms > 0 ? attempt.ms : Date.now() - started
			});
		};
		const hardTimer = setTimeout(() => finish$1({
			code: 0,
			ms: Date.now() - started,
			error: "Operation timed out"
		}), timeoutMs + 250);
		let socket;
		try {
			socket = connect({
				host: proxyUrl.hostname,
				port: Number(proxyUrl.port || "1080")
			});
		} catch (error) {
			finish$1({
				code: 0,
				ms: Date.now() - started,
				error: `socks5 connect failed: ${error.message}`
			});
			return;
		}
		socket.setTimeout(timeoutMs, () => {
			socket.destroy();
			finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "Operation timed out"
			});
		});
		socket.on("error", (error) => finish$1({
			code: 0,
			ms: Date.now() - started,
			error: `socks5 connect failed: ${error.message}`
		}));
		/** Buffered reader: SOCKS replies arrive in small, differently-sized frames. */
		let buffer = Buffer.alloc(0);
		const waiters = [];
		const onData = (chunk) => {
			buffer = Buffer.concat([buffer, chunk]);
			for (const wake of waiters.splice(0)) wake();
		};
		socket.on("data", onData);
		const read = async (n) => {
			while (buffer.length < n) {
				if (settled) return null;
				await new Promise((wake) => waiters.push(wake));
			}
			const head = buffer.subarray(0, n);
			buffer = buffer.subarray(n);
			return head;
		};
		const write = (bytes) => {
			socket.write(Buffer.from(bytes));
		};
		(async () => {
			const methods = username === "" && password === "" ? [0] : [0, 2];
			write([
				5,
				methods.length,
				...methods
			]);
			const greeting = await read(2);
			if (greeting === null) return;
			if (greeting[0] !== 5) return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "socks5 proxy answered with a non-5 version"
			});
			const method = greeting[1];
			if (method === 255) return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "socks5 proxy rejected every offered auth method"
			});
			if (method === 2) {
				if (username === "") return finish$1({
					code: 0,
					ms: Date.now() - started,
					error: "socks5 proxy requires username/password but none was configured"
				});
				const user = Buffer.from(username, "utf8");
				const pass = Buffer.from(password, "utf8");
				write([
					1,
					user.length,
					...user,
					pass.length,
					...pass
				]);
				const auth = await read(2);
				if (auth === null) return;
				if (auth[1] !== 0) return finish$1({
					code: 0,
					ms: Date.now() - started,
					error: "socks5 username/password authentication failed"
				});
			} else if (method !== 0) return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: `socks5 proxy chose unsupported auth method 0x${method.toString(16)}`
			});
			const name$1 = Buffer.from(host, "utf8");
			write([
				5,
				1,
				0,
				3,
				name$1.length,
				...name$1,
				port >> 8 & 255,
				port & 255
			]);
			const replyHead = await read(4);
			if (replyHead === null) return;
			if (replyHead[0] !== 5) return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "socks5 reply with a non-5 version"
			});
			if (replyHead[1] !== 0) return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: `socks5 proxy could not reach the target: ${{
					1: "general failure",
					2: "connection not allowed",
					3: "network unreachable",
					4: "host unreachable",
					5: "connection refused",
					6: "TTL expired",
					7: "command not supported",
					8: "address type not supported"
				}[replyHead[1]] ?? `error 0x${replyHead[1].toString(16)}`}`
			});
			if (replyHead[3] === 1) {
				if (await read(6) === null) return;
			} else if (replyHead[3] === 4) {
				if (await read(18) === null) return;
			} else if (replyHead[3] === 3) {
				const lenByte = await read(1);
				if (lenByte === null) return;
				if (await read(lenByte[0] + 2) === null) return;
			} else return finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "socks5 reply used an unknown address type"
			});
			const request$1 = `GET ${targetUrl.pathname || "/"} HTTP/1.1\r\nHost: ${targetUrl.host}\r\nUser-Agent: dsh-browser-cdp proxy probe\r\nAccept: */*\r\nConnection: close\r\n\r\n`;
			let stream = socket;
			if (wantTls) {
				const tls = connect$1({
					socket,
					servername: host
				});
				stream = tls;
				tls.on("error", (error) => finish$1({
					code: 0,
					ms: Date.now() - started,
					error: `socks5 tunnel tls failed: ${error.message}`
				}));
				tls.once("secureConnect", () => tls.write(request$1));
			} else socket.write(request$1);
			let response = "";
			stream.on("data", (chunk) => {
				response += chunk.toString("latin1");
				const matched = /^HTTP\/1\.[01] (\d{3})/.exec(response);
				if (matched !== null) finish$1({
					code: Number(matched[1]),
					ms: Date.now() - started
				});
			});
			stream.on("close", () => finish$1({
				code: 0,
				ms: Date.now() - started,
				error: "socks5 tunnel closed before a response"
			}));
		})().catch((error) => finish$1({
			code: 0,
			ms: Date.now() - started,
			error: `socks5 handshake failed: ${error?.message ?? String(error)}`
		}));
	});
}
/** Both endpoints for one candidate. Never throws. */
async function probeProxy(raw, opts = {}) {
	const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS$1;
	const deps = opts.deps ?? {};
	const now = deps.now ?? Date.now;
	const parsed = parseProxy(raw);
	if (!parsed.ok) {
		const failure = {
			code: 0,
			ms: 0,
			error: parsed.error,
			verdict: "none"
		};
		return {
			raw: String(raw ?? ""),
			reachable: false,
			overseas: failure,
			domestic: failure,
			verdict: "none",
			checkedAt: now()
		};
	}
	const probe$6 = deps.probe ?? probeThrough;
	const [overseasRaw, domesticRaw] = await Promise.all([probe$6(parsed.proxy, deps.overseas ?? OVERSEAS_ENDPOINT, timeoutMs), probe$6(parsed.proxy, deps.domestic ?? DOMESTIC_ENDPOINT, timeoutMs)]);
	const overseas = {
		...overseasRaw,
		verdict: classifyAttempt(overseasRaw, timeoutMs)
	};
	const domestic = {
		...domesticRaw,
		verdict: classifyAttempt(domesticRaw, timeoutMs)
	};
	return {
		raw: parsed.proxy,
		reachable: !(overseas.verdict === "proxy-unreachable" && domestic.verdict === "proxy-unreachable"),
		overseas,
		domestic,
		verdict: combine(overseas.verdict, domestic.verdict),
		checkedAt: now()
	};
}
function combine(overseas, domestic) {
	if (overseas === "ok" && domestic === "ok") return "ok";
	if (overseas === "ok") return "overseas-only";
	if (domestic === "ok") return "domestic-only";
	for (const verdict of [
		"proxy-unreachable",
		"proxy-tunnel-failed",
		"target-timeout"
	]) if (overseas === verdict || domestic === verdict) return verdict;
	return "none";
}
/** Probe every candidate, in group order. */
async function probeProxyGroup(group, opts = {}) {
	return await Promise.all((group || []).map((raw) => probeProxy(raw, opts)));
}
const DEFAULT_CACHE_MS = 3e4;
/**
* Probe results are cached per (group, timeout) for 30 s. Without it every tool
* call would run four CONNECT tunnels against Google and Baidu, which is both
* slow and a good way to get rate-limited while debugging.
*/
const probeCache = /* @__PURE__ */ new Map();
/** Drop the cache — what the panel's manual "探测" button does before it re-probes. */
function clearProxyProbeCache() {
	probeCache.clear();
}
function groupKey(group, timeoutMs) {
	return `${timeoutMs}|${group.join(",")}`;
}
async function cachedProbeGroup(group, timeoutMs, cacheMs, deps, nowMs) {
	const key = groupKey(group, timeoutMs);
	const hit = probeCache.get(key);
	if (hit && nowMs - hit.at < cacheMs) return hit.candidates;
	const candidates = await probeProxyGroup(group, {
		timeoutMs,
		deps
	});
	probeCache.set(key, {
		at: nowMs,
		candidates
	});
	return candidates;
}
/**
* Pick a proxy for one purpose. `overseas` needs a candidate that actually
* reached Google; `domestic` needs one that reached Baidu.
*
* Selection is by capability, not "first that answers": a domestic-only proxy is
* perfectly alive and completely useless for an offshore engine, so the plain
* "first reachable" rule would hand back a proxy that fails on first use.
*/
async function selectProxyFor(purpose, group, opts = {}) {
	const clean = (group || []).map((raw) => String(raw ?? "").trim()).filter((raw) => raw !== "");
	if (clean.length === 0) return {
		proxy: null,
		candidate: null,
		degraded: false,
		degradedReason: "proxy group is empty"
	};
	const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS$1;
	const nowMs = opts.nowMs ?? Date.now();
	const candidates = await cachedProbeGroup(clean, timeoutMs, opts.cacheMs ?? DEFAULT_CACHE_MS, opts.deps, nowMs);
	const usable = (candidate) => purpose === "overseas" ? candidate.overseas.verdict === "ok" : candidate.domestic.verdict === "ok";
	const chosen = candidates.find(usable) ?? null;
	if (chosen) return {
		proxy: chosen.raw,
		candidate: chosen,
		degraded: false,
		degradedReason: ""
	};
	return {
		proxy: null,
		candidate: null,
		degraded: true,
		degradedReason: `no proxy can reach the ${purpose} endpoint (${candidates.map((c) => `${c.raw}: ${c.verdict}`).join("; ")})`
	};
}
/**
* Apply `proxyMode` on top of `selectProxyFor`.
*
*   direct → never a proxy, no probe, never degraded (it is what was asked for)
*   auto   → use one when it works; degrade to direct WITH a reason
*   proxy  → a candidate is mandatory: `ok: false` when none works, never silent
*
* The hard gate (baidu/360 families) and the engine default table live upstream
* in `browserEgress`; this function only decides within the group it is given.
*/
async function selectEgressProxy(config, purpose, opts = {}) {
	const mode = config?.proxyMode === "proxy" || config?.proxyMode === "direct" ? config.proxyMode : "auto";
	if (mode === "direct") return {
		ok: true,
		proxy: null,
		degraded: false,
		reason: "proxyMode=direct: never use a proxy",
		candidate: null
	};
	const selection = await selectProxyFor(purpose, config?.proxyGroup ?? [], {
		...opts,
		timeoutMs: opts.timeoutMs ?? config?.proxyProbeTimeoutMs ?? DEFAULT_TIMEOUT_MS$1
	});
	if (selection.proxy !== null) return {
		ok: true,
		proxy: selection.proxy,
		degraded: false,
		reason: "",
		candidate: selection.candidate
	};
	if (mode === "proxy") return {
		ok: false,
		proxy: null,
		degraded: true,
		reason: `proxyMode=proxy but no usable proxy: ${selection.degradedReason}`,
		candidate: null
	};
	return {
		ok: true,
		proxy: null,
		degraded: selection.degraded,
		reason: selection.degraded ? `degraded to direct: ${selection.degradedReason}` : selection.degradedReason,
		candidate: null
	};
}
/**
* Read the cache WITHOUT probing. `op=status` must never fire a network request
* (it is what the panel polls), so it asks here and reports "not probed yet"
* instead of quietly turning into a probe.
*/
function peekProxyProbeCache(group, timeoutMs = DEFAULT_TIMEOUT_MS$1) {
	const hit = probeCache.get(groupKey((group || []).map((raw) => String(raw ?? "").trim()).filter((raw) => raw !== ""), timeoutMs));
	return hit ? hit.candidates : null;
}

//#endregion
//#region src/slot-lock.ts
/**
* Serialize operations on one quick-search slot (key = statePathFor(stateDir, key)).
* FIFO; different keys run independently; a rejected task never poisons its queue.
*/
const tails = /* @__PURE__ */ new Map();
async function withSlotLock(key, fn) {
	const prev = tails.get(key) ?? Promise.resolve();
	let release;
	const gate = new Promise((resolve$1) => {
		release = resolve$1;
	});
	const tail = prev.then(() => gate);
	tails.set(key, tail);
	await prev;
	try {
		return await fn();
	} finally {
		release();
		if (tails.get(key) === tail) tails.delete(key);
	}
}

//#endregion
//#region src/search-chrome.ts
/**
* 归一化调用方给的形态值。
*
* 兼容 legacy 布尔（`true` → headless，`false` → headed，含手写 `'true'`/`'false'`）：
* browser-fetch 的 `quickSearchOptions.headless` 在 1.22.0 以前就是布尔，且是对外服务面，
* 不可能一夜之间要求所有调用方改签名。
*/
function normalizeQuickSearchWindowMode(value) {
	if (value === false || value === "false" || value === "headed") return "headed";
	if (value === true || value === "true" || value === "headless") return "headless";
	return "auto";
}
/**
* 该形态是否以**无头**起进程。`auto` 与 `headless` 都是无头起步——
* 两者的差别不在启动参数，而在「撞墙后允不允许升级成可见窗口」（由 browser-fetch 判定）。
*/
function quickSearchStartsWithHeadless(mode) {
	return mode !== "headed";
}
/**
* 全池。键 = slotKey，不是 engineId —— engineId → slotKey 由出口解析决定
* （union-search 的 `resolveBrowserEgress`）。槽按 key 常驻，各自独立计时。
*/
const slots = /* @__PURE__ */ new Map();
/** 默认槽：1.18.0 的单例行为落在这里，旧调用方无需改动。 */
const DEFAULT_SLOT_KEY = "direct";
const LAUNCH_TIMEOUT_MS = 2e4;
/**
* 槽键 → 文件名字段。仅保留 `[a-z0-9_-]`，其余转 `-`（防路径穿越：
* `engine:BRAVE/../../x` 这类键不得逃出 stateDir）。
*/
function sanitize(key) {
	const cleaned = key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
	return cleaned === "" ? "slot" : cleaned;
}
/** 槽的状态文件：`<stateDir>/search-chrome-<sanitized>.json`（按槽隔离，避免跨进程认错 pid）。 */
function statePathFor(stateDir, key) {
	return path.join(stateDir ?? resolveEgoStateDir(), `search-chrome-${sanitize(key)}.json`);
}
/** 槽的 profile：`<stateDir>/search-profile-<sanitized>`（按槽隔离，Chrome 有 profile 锁）。 */
function profileDirFor(stateDir, key) {
	return path.join(stateDir ?? resolveEgoStateDir(), `search-profile-${sanitize(key)}`);
}
/** 从已落盘/在内存的槽反推 stateDir（`<dir>/search-profile-<key>` 的父目录）。 */
function stateDirOf(slot) {
	return slot.record.profileDir === "" ? void 0 : path.dirname(slot.record.profileDir);
}
async function readRecord(file) {
	try {
		const raw = await fsp.readFile(file, "utf8");
		const j$2 = JSON.parse(raw);
		if (typeof j$2.pid !== "number" || typeof j$2.port !== "number" || typeof j$2.wsUrl !== "string") return null;
		return {
			pid: j$2.pid,
			port: j$2.port,
			wsUrl: j$2.wsUrl,
			profileDir: typeof j$2.profileDir === "string" ? j$2.profileDir : "",
			startedAt: typeof j$2.startedAt === "number" ? j$2.startedAt : 0,
			proxy: typeof j$2.proxy === "string" ? j$2.proxy : "",
			headless: j$2.headless === true,
			successStreak: typeof j$2.successStreak === "number" && j$2.successStreak > 0 ? j$2.successStreak : 0
		};
	} catch {
		return null;
	}
}
/**
* 落盘状态记录。**永不抛**：状态文件写失败（磁盘满/权限）不该毁掉这次搜索，
* 但内存里的槽仍然是准的（下次读盘时才缺少证据）。
*/
async function persistRecord(file, record) {
	try {
		await fsp.writeFile(file, JSON.stringify(record, null, 2), "utf8");
	} catch {}
}
function isAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === "EPERM";
	}
}
/** 探测端点是否真的应答（pid 活着 ≠ CDP 活着）。 */
async function endpointAnswers(wsUrl, timeoutMs = 1500) {
	const m = wsUrl.match(/ws:\/\/([^:/]+):(\d+)\//);
	if (!m) return false;
	try {
		const res = await fetch(`http://${m[1]}:${m[2]}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) return false;
		return typeof (await res.json()).webSocketDebuggerUrl === "string";
	} catch {
		return false;
	}
}
/** 从 Chrome 的 stderr 里读 `DevTools listening on ws://...`。 */
function watchDevtoolsUrl(child, timeoutMs) {
	return new Promise((resolve$1, reject) => {
		let buf = "";
		const timer = setTimeout(() => {
			cleanup();
			reject(/* @__PURE__ */ new Error(`quick-search chrome did not announce a DevTools endpoint within ${timeoutMs}ms`));
		}, timeoutMs);
		const cleanup = () => {
			clearTimeout(timer);
			child.stderr?.off("data", onData);
			child.off("exit", onExit);
			child.off("error", onError);
		};
		const onError = (error) => {
			cleanup();
			reject(/* @__PURE__ */ new Error(`quick-search chrome failed to spawn: ${error.message}`));
		};
		const onData = (chunk) => {
			buf += chunk.toString("utf8");
			const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
			if (m) {
				const wsUrl = m[1];
				const portMatch = wsUrl.match(/:(\d+)\//);
				cleanup();
				if (!portMatch) return reject(/* @__PURE__ */ new Error(`unparseable DevTools url: ${wsUrl}`));
				resolve$1({
					wsUrl,
					port: Number(portMatch[1])
				});
			}
		};
		const onExit = (code) => {
			cleanup();
			reject(/* @__PURE__ */ new Error(`quick-search chrome exited before announcing an endpoint (code ${code}); stderr: ${buf.slice(-500)}`));
		};
		child.stderr?.on("data", onData);
		child.once("exit", onExit);
		child.once("error", onError);
	});
}
/**
* 复用判据：出口一致 + pid 活 + CDP 真的应答。
*
* 顺序有意：**先比 proxy**（纯比较，不发网络）。代理不同时即使实例还活着也必须
* 杀旧建新 —— 拿旧代理的浏览器去跑新出口的查询是静默错误，比杀掉更贵。
*/
async function slotUsable(record, wantProxy) {
	if (record.proxy !== wantProxy) return false;
	if (!isAlive(record.pid)) return false;
	return endpointAnswers(record.wsUrl);
}
/**
* 确保指定槽有一个可用的 quick-search Chrome，返回其 CDP 端点。
*
* 幂等：同槽已有存活实例、CDP 应答、且**出口代理一致** → 直接复用（reused:true）。
* 并发安全：模块级 slots 保证同一槽同一时刻只起一个；不同槽互不影响。
*/
/**
* Decide which egress this slot gets, before anything is spawned.
*
* Priority is the upstream chain, restated where it is consumed:
* explicit `options.proxy` (egress already decided — includes its hard gate) >
* `proxyMode:'direct'` > `proxyMode:'proxy'` (mandatory) > `proxyMode:'auto'` >
* no group at all (= direct, the 1.20.0 behaviour).
*
* The chosen string feeds the SAME `--proxy-server` path as before, so the slot
* compare (`record.proxy !== wantProxy` → kill and rebuild) keeps working
* untouched: a group that starts selecting a different candidate today simply
* looks like "the proxy changed", which is exactly what it is.
*/
async function resolveSlotProxy(options = {}) {
	const explicit = (options.proxy ?? "").trim();
	if (explicit !== "") return {
		proxy: explicit,
		source: "explicit",
		degraded: false,
		reason: ""
	};
	const group = options.proxyGroup ?? [];
	const mode = options.proxyMode ?? "auto";
	if (mode === "direct" || group.length === 0) {
		if (mode === "proxy") return {
			proxy: "",
			source: "direct",
			degraded: true,
			reason: "proxyMode=proxy but proxyGroup is empty"
		};
		return {
			proxy: "",
			source: "direct",
			degraded: false,
			reason: ""
		};
	}
	const decision = await selectEgressProxy({
		proxyMode: mode,
		proxyGroup: group,
		proxyProbeTimeoutMs: options.proxyProbeTimeoutMs
	}, options.purpose ?? "overseas", options.proxyProbe ? { deps: options.proxyProbe } : {});
	if (!decision.ok) return {
		proxy: "",
		source: "direct",
		degraded: true,
		reason: decision.reason
	};
	const proxy = (decision.proxy ?? "").trim();
	return {
		proxy,
		source: proxy === "" ? "direct" : "group",
		degraded: decision.degraded,
		reason: decision.reason
	};
}
async function ensureQuickSearchChrome(options = {}) {
	const key = options.slotKey ?? DEFAULT_SLOT_KEY;
	return withSlotLock(statePathFor(options.stateDir, key), () => ensureQuickSearchChromeLocked(options));
}
async function ensureQuickSearchChromeLocked(options = {}) {
	const stateDir = options.stateDir;
	const key = options.slotKey ?? DEFAULT_SLOT_KEY;
	const resolved = await resolveSlotProxy(options);
	const proxy = resolved.proxy;
	/** 每个返回点都带上「出口是谁定的 / 是否降级」，否则上层只能猜。 */
	const annotate = (endpoint, reused) => ({
		...endpoint,
		reused,
		proxySource: resolved.source,
		...resolved.degraded ? { degradedReason: resolved.reason } : {}
	});
	const headless = quickSearchStartsWithHeadless(normalizeQuickSearchWindowMode(options.headless));
	const file = statePathFor(stateDir, key);
	if (options.reuse !== false) {
		const existing = slots.get(key);
		if (existing) {
			if (await slotUsable(existing.record, proxy)) {
				if (!(headless === false && existing.headless === true)) {
					armIdleTimer(existing, options.keepAliveMs);
					return annotate({
						...existing.record,
						reused: true
					}, true);
				}
				const switched = await respawnSlot(stateDir, key, existing.record, headless, {
					...options.keepAliveMs !== void 0 ? { keepAliveMs: options.keepAliveMs } : {},
					...options.chromePath !== void 0 ? { chromePath: options.chromePath } : {}
				});
				if (!switched.ok) throw new Error("mode-switch-failed: " + switched.reason);
				return annotate({
					...slots.get(key)?.record ?? existing.record,
					reused: false
				}, false);
			}
			await shutdownSlot(stateDir, key);
		}
		const rec = await readRecord(file);
		if (rec && await slotUsable(rec, proxy)) {
			if (!(headless === false && rec.headless === true)) {
				const slot$1 = {
					key,
					record: rec,
					child: null,
					idleTimer: null,
					headless: rec.headless,
					proxy
				};
				slots.set(key, slot$1);
				armIdleTimer(slot$1, options.keepAliveMs);
				return annotate({
					...rec,
					reused: true
				}, true);
			}
			const switched = await respawnSlot(stateDir, key, rec, headless, {
				...options.keepAliveMs !== void 0 ? { keepAliveMs: options.keepAliveMs } : {},
				...options.chromePath !== void 0 ? { chromePath: options.chromePath } : {}
			});
			if (!switched.ok) throw new Error("mode-switch-failed: " + switched.reason);
			return annotate({
				...slots.get(key)?.record ?? rec,
				reused: false
			}, false);
		}
	}
	const chromePath = options.chromePath || discoverChromeBinary("", process.platform, existsSync) || "";
	if (chromePath === "") throw new Error("no Chrome binary found for quick-search: set chromePath in dsh-browser-cdp settings, or install Chrome/Edge/Brave");
	const userDataDir = profileDirFor(stateDir, key);
	await fsp.mkdir(userDataDir, { recursive: true });
	const child = spawn(chromePath, buildLaunchArgs({
		userDataDir,
		port: 0,
		headless,
		chromeArgs: options.chromeArgs,
		proxy
	}), {
		stdio: [
			"ignore",
			"ignore",
			"pipe"
		],
		windowsHide: true
	});
	child.on("error", () => {});
	let announced;
	try {
		announced = await watchDevtoolsUrl(child, LAUNCH_TIMEOUT_MS);
	} catch (error) {
		try {
			child.kill();
		} catch {}
		throw error;
	}
	const record = {
		pid: child.pid ?? -1,
		port: announced.port,
		wsUrl: announced.wsUrl,
		profileDir: userDataDir,
		startedAt: Date.now(),
		proxy,
		headless,
		successStreak: 0
	};
	const slot = {
		key,
		record,
		child,
		idleTimer: null,
		headless,
		proxy
	};
	slots.set(key, slot);
	await persistRecord(file, record);
	armIdleTimer(slot, options.keepAliveMs);
	return annotate({
		...record,
		reused: false
	}, false);
}
/**
* 重置**该槽**的空闲自毁计时器。keepAliveMs<=0 表示不自动关。
*
* 按槽计时是有意的：直连槽空闲时自毁不得把正在跑外网引擎的代理槽一起带走。
*/
function armIdleTimer(slot, keepAliveMs) {
	if (slot.idleTimer) clearTimeout(slot.idleTimer);
	slot.idleTimer = null;
	const ms = keepAliveMs ?? 9e4;
	if (ms <= 0) return;
	const stateDir = stateDirOf(slot);
	slot.idleTimer = setTimeout(() => {
		withSlotLock(statePathFor(stateDir, slot.key), () => shutdownSlot(stateDir, slot.key));
	}, ms);
	slot.idleTimer.unref?.();
}
/**
* 关掉指定槽并清其状态文件。幂等，永不抛。
*
* 调用方必须已持有 `withSlotLock(statePathFor(stateDir, key))`。
* `stateDir` 缺省时从该槽的 `record.profileDir` 反推（profileDir 一定是 `<stateDir>/search-profile-…`）。
*/
async function shutdownSlot(stateDir, key) {
	const entry = slots.get(key);
	slots.delete(key);
	if (entry) {
		if (entry.idleTimer) clearTimeout(entry.idleTimer);
		if (entry.child) try {
			entry.child.kill();
		} catch {}
		else try {
			process.kill(entry.record.pid);
		} catch {}
	}
	try {
		await fsp.rm(statePathFor(stateDir ?? (entry ? stateDirOf(entry) : void 0), key), { force: true });
	} catch {}
}
/** 列出某目录下所有槽的状态文件（`search-chrome-*.json`）。 */
async function listSlotStateFiles(stateDir) {
	try {
		return (await fsp.readdir(stateDir)).filter((name$1) => name$1.startsWith("search-chrome-") && name$1.endsWith(".json")).map((name$1) => path.join(stateDir, name$1));
	} catch {
		return [];
	}
}
/**
* 杀掉**磁盘记录里的**残留实例（上一次进程被杀、内存池已空的情形）。
*
* 只凭 pid 杀是不够的：pid 会被系统回收，那个号现在可能是用户的编辑器。所以先要求
* 「pid 活」+「该记录的 CDP 端点真的应答」两条同时成立 —— 后者是唯一能证明「这个 pid
* 现在跑的还是我们那个 Chrome」的手段。证明不了就只删状态文件，不动进程。
*/
async function killStaleRecordFromDisk(file) {
	const rec = await readRecord(file);
	if (rec && rec.pid > 0 && isAlive(rec.pid) && await endpointAnswers(rec.wsUrl)) try {
		process.kill(rec.pid);
	} catch {}
	try {
		await fsp.rm(file, { force: true });
	} catch {}
}
/**
* 关掉 quick-search Chrome 并清状态。幂等，永不抛。
*
* **兼容语义（1.18.0）**：不带 `slotKey` 时只关 `'direct'` 槽——1.18.0 只有这一个槽，
* 老调用方（宿主卸载、smoke 测试）不该因为池化上线而顺手杀掉别的出口。
*/
async function shutdownQuickSearchChrome(stateDir, slotKey) {
	const key = slotKey ?? DEFAULT_SLOT_KEY;
	const slot = slots.get(key);
	const dir = stateDir ?? (slot ? stateDirOf(slot) : void 0);
	await withSlotLock(statePathFor(dir, key), () => shutdownSlot(dir, key));
}
/** 等某个 pid 真的消失。Windows 上 `kill` 是异步的，立刻重起会撞 profile 锁。 */
async function waitForPidGone(pid, timeoutMs = 5e3) {
	if (pid <= 0) return true;
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!isAlive(pid)) return true;
		await new Promise((resolve$1) => setTimeout(resolve$1, 50));
	}
	return !isAlive(pid);
}
/**
* 清掉 Chrome 在 profile 里留下的**单实例锁**。
*
* 强杀（Windows 的 TerminateProcess 不给进程清理机会）会留下 `Singleton*` 三件套，
* 新实例看到就认为「profile 已被占用」直接退出——表现为升级后一个窗口都不出现。
* 只删这三样，profile 的其余内容（含 cookie）一个字都不动。
*/
async function clearProfileLocks(profileDir) {
	for (const name$1 of [
		"SingletonLock",
		"SingletonCookie",
		"SingletonSocket"
	]) try {
		await fsp.rm(path.join(profileDir, name$1), { force: true });
	} catch {}
}
/**
* 把某个槽**原地换一种模式重起**（同 profile、同出口，只换 `headless`）。
*
* 接管（无头 → 有头）与回落（有头 → 无头）是同一件事的两个方向，共用这一条路径：
* 杀进程 → 等 pid 真消失 → 清单实例锁 → 同 profile 以目标模式重起。profile 一个字都不删，
* 所以已经攒下的 cookie（含人工过验证码后拿到的放行 cookie）跟着过去。
*
* 永不抛：起不来就 `{ok:false, reason}`，由调用方决定前缀（`escalate-failed:` / `revert-failed:`）。
* 调用方必须已持有 `withSlotLock(statePathFor(dir, key))`；内部走 Locked 版，避免重入死锁。
*/
async function respawnSlot(dir, key, rec, headless, options, profileBefore = rec.profileDir !== "" ? rec.profileDir : profileDirFor(dir, key)) {
	await shutdownSlot(dir, key);
	await waitForPidGone(rec.pid, options.timeoutMs);
	await clearProfileLocks(profileBefore);
	try {
		const endpoint = await ensureQuickSearchChromeLocked({
			stateDir: dir,
			slotKey: key,
			proxy: (rec.proxy ?? "").trim(),
			headless,
			reuse: false,
			...options.keepAliveMs !== void 0 ? { keepAliveMs: options.keepAliveMs } : {},
			...options.chromePath !== void 0 ? { chromePath: options.chromePath } : {}
		});
		return {
			ok: true,
			pid: endpoint.pid,
			port: endpoint.port,
			profileDir: endpoint.profileDir
		};
	} catch (error) {
		return {
			ok: false,
			reason: error?.message ?? String(error)
		};
	}
}
/**
* 把某个槽从无头切成有头（Phase 1B 的接管通道）。
*
* 用途：无头实例撞上人机验证（bot wall）时，同一个 profile 换成可见窗口重起，
* 让人工点一下复选框——无头是根本过不去的，不是重试能解决的事。
*
* 三条硬约束：
*  1. **不删 profile**：只 kill 进程，profile 目录连同它已经攒下的 cookie 全部保留；
*  2. **同一个 profile 路径**：`profileDirFor(stateDir, key)` 是确定性的，重起前后必须相等；
*  3. **不抛**：槽不存在/起不来都返回 `{ok:false, reason}`，调用方（ensure 的错误分支）不该被二次异常打断。
*
* 顺带处理两个真机坑：kill 是异步的（先等 pid 真消失，否则新实例抢不到 profile 锁）、
* 强杀会留下 `Singleton*` 锁文件（重起前清掉，见 `clearProfileLocks`）。
*/
async function escalateQuickSearchChromeToHeaded(stateDir, slotKey, options = {}) {
	const key = slotKey ?? DEFAULT_SLOT_KEY;
	const entry = slots.get(key);
	const dir = stateDir ?? (entry ? stateDirOf(entry) : void 0);
	return withSlotLock(statePathFor(dir, key), () => escalateQuickSearchChromeToHeadedLocked(dir, key, options));
}
async function escalateQuickSearchChromeToHeadedLocked(stateDir, slotKey, options) {
	const key = slotKey;
	const entry = slots.get(key);
	const rec = entry?.record ?? await readRecord(statePathFor(stateDir, key));
	if (!rec) return {
		ok: false,
		reason: "slot-not-running"
	};
	if (!entry && rec.pid > 0 && !isAlive(rec.pid)) return {
		ok: false,
		reason: "slot-not-running"
	};
	if (entry && !entry.headless) return {
		ok: true,
		pid: rec.pid,
		port: rec.port,
		profileDir: rec.profileDir,
		reused: true
	};
	const proxy = (entry?.proxy ?? rec.proxy ?? "").trim();
	const dir = stateDir ?? stateDirOf({ record: rec });
	const profileBefore = rec.profileDir !== "" ? rec.profileDir : profileDirFor(dir, key);
	const restarted = await respawnSlot(dir, key, {
		...rec,
		proxy
	}, false, options, profileBefore);
	if (!restarted.ok) return {
		ok: false,
		reason: `escalate-failed: ${restarted.reason}`
	};
	return {
		ok: true,
		pid: restarted.pid,
		port: restarted.port,
		profileDir: restarted.profileDir,
		reused: false
	};
}
/** 接管后连续成功几次就切回无头。3 次够说明「验证码那关过了」，又不会一直占着窗口。 */
const DEFAULT_REVERT_AFTER_SUCCESSES = 3;
/**
* 把某个槽从有头切回无头（rc.11 的回落通道）。
*
* 为什么必须有这条路：有头窗口是**人工过验证码**的临时手段，过了就该收摊。
* 一直挂着一个可见窗口既费资源，也把自动化指纹暴露在用户桌面上。
*
* 与 `escalateQuickSearchChromeToHeaded` 严格对称：同 profile、只换模式、不删任何东西；
* 已经是无头的槽幂等返回 `{ok:true, reverted:false}`（不重起，免得白丢页面）。
*
* 另一条回落路径是**空闲自毁**（`armIdleTimer` → `shutdownSlot`）：有头实例闲着没人用，
* 计时到点连进程和状态文件一起收掉；下次 `ensure` 按默认（无头）重起，profile 原样保留。
* 那条不需要新代码，只需要默认无头（rc.10 已翻）——测试见 `search-chrome-revert.test.ts`。
*/
async function revertQuickSearchChromeToHeadless(stateDir, slotKey, options = {}) {
	const key = slotKey ?? DEFAULT_SLOT_KEY;
	const entry = slots.get(key);
	const dir = stateDir ?? (entry ? stateDirOf(entry) : void 0);
	return withSlotLock(statePathFor(dir, key), () => revertQuickSearchChromeToHeadlessLocked(dir, key, options));
}
async function revertQuickSearchChromeToHeadlessLocked(stateDir, slotKey, options) {
	const key = slotKey;
	const entry = slots.get(key);
	const rec = entry?.record ?? await readRecord(statePathFor(stateDir, key));
	if (!rec) return {
		ok: false,
		reverted: false,
		successStreak: 0,
		headless: false,
		reason: "slot-not-running"
	};
	if (!entry && rec.pid > 0 && !isAlive(rec.pid)) return {
		ok: false,
		reverted: false,
		successStreak: rec.successStreak,
		headless: rec.headless,
		reason: "slot-not-running"
	};
	if (rec.headless) return {
		ok: true,
		reverted: false,
		successStreak: 0,
		headless: true,
		pid: rec.pid,
		port: rec.port,
		profileDir: rec.profileDir
	};
	const restarted = await respawnSlot(stateDir ?? stateDirOf({ record: rec }), key, rec, true, options);
	if (!restarted.ok) return {
		ok: false,
		reverted: false,
		successStreak: rec.successStreak,
		headless: false,
		reason: `revert-failed: ${restarted.reason}`
	};
	return {
		ok: true,
		reverted: true,
		successStreak: 0,
		headless: true,
		pid: restarted.pid,
		port: restarted.port,
		profileDir: restarted.profileDir
	};
}
/**
* 记一次成功（rc.11）：接管态下连续 N 次成功就自动切回无头。
*
* 由 `browser-fetch` 在每次 quickSearch 抓取成功后调用（唯一调用方 —— 没有调用方的
* 导出会被 tsdown 摇掉，rc.8/rc.9 已经踩过这个坑）。
*
* 无头实例直接返回 0，**不写盘**：回落目标已达成，计数没有意义。
* 进程不在（槽没起过 / 已自毁）也直接返回 `slot-not-running`，调用方不必区分。
*/
async function noteQuickSearchSuccess(stateDir, slotKey, options = {}) {
	const key = slotKey ?? DEFAULT_SLOT_KEY;
	const entry = slots.get(key);
	const dir = stateDir ?? (entry ? stateDirOf(entry) : void 0);
	return withSlotLock(statePathFor(dir, key), () => noteQuickSearchSuccessLocked(dir, key, options));
}
async function noteQuickSearchSuccessLocked(stateDir, slotKey, options) {
	const key = slotKey;
	const entry = slots.get(key);
	const dir = stateDir ?? (entry ? stateDirOf(entry) : void 0);
	const file = dir === void 0 ? null : statePathFor(dir, key);
	const rec = entry?.record ?? (file === null ? null : await readRecord(file));
	if (!rec) return {
		ok: false,
		reverted: false,
		successStreak: 0,
		headless: false,
		reason: "slot-not-running"
	};
	if (rec.headless) return {
		ok: true,
		reverted: false,
		successStreak: 0,
		headless: true,
		pid: rec.pid,
		port: rec.port,
		profileDir: rec.profileDir
	};
	const threshold = Math.max(1, Math.floor(options.revertAfter ?? DEFAULT_REVERT_AFTER_SUCCESSES));
	const streak = (rec.successStreak ?? 0) + 1;
	rec.successStreak = streak;
	if (file !== null) await persistRecord(file, rec);
	if (streak < threshold) return {
		ok: true,
		reverted: false,
		successStreak: streak,
		headless: false,
		pid: rec.pid,
		port: rec.port,
		profileDir: rec.profileDir
	};
	return revertQuickSearchChromeToHeadlessLocked(stateDir, key, options);
}
/**
* 关掉**所有**槽（插件卸载 / DSH 退出时用）。幂等，永不抛。
*
* 两遍扫：① 内存里的槽（有 child handle，直接 kill）；② 磁盘上残留的状态文件
* （跨进程遗产，或上一个宿主进程被强杀）。第二遍必须过「端点应答」校验，见
* `killStaleRecordFromDisk` —— 宁可留一个孤儿 Chrome，也不能误杀 pid 被回收后的无辜进程。
*/
async function shutdownAllQuickSearchChrome(stateDir) {
	for (const [key, slot] of [...slots.entries()]) {
		const dir$1 = stateDir ?? stateDirOf(slot);
		await withSlotLock(statePathFor(dir$1, key), () => shutdownSlot(dir$1, key));
	}
	const dir = stateDir ?? resolveEgoStateDir();
	for (const file of await listSlotStateFiles(dir)) await withSlotLock(file, () => killStaleRecordFromDisk(file));
}
function stateOf(running, headless) {
	if (!running) return "stopped";
	return headless ? "headless" : "headed-takeover";
}
/** 实例池状态（供 doctor / settings 展示）。 */
function quickSearchChromeStatus(stateDir) {
	const live = [];
	for (const slot of slots.values()) {
		const rec = slot.record;
		if (!isAlive(rec.pid)) continue;
		live.push({
			key: slot.key,
			running: true,
			state: stateOf(true, slot.headless),
			pid: rec.pid,
			port: rec.port,
			profileDir: rec.profileDir,
			proxy: slot.proxy,
			headless: slot.headless,
			successStreak: slot.headless ? 0 : rec.successStreak
		});
	}
	return {
		running: live.length > 0,
		slots: live
	};
}
/**
* 单个槽的状态，**含 `'stopped'`**。
*
* 为什么不并进 `quickSearchChromeStatus().slots`：那里的契约是「只列在跑的槽」
* （1.18.0 的调用方靠 `slots.length === 0` 判断要不要收拾，rc.4 的单测也钉着这条）。
* 但 doctor 要问的恰恰是「这个槽现在什么状态」，包括「它没在跑」——所以单槽视图
* 会去**磁盘记录**里找线索（跨进程/上次宿主被杀都还在），读不到就只报 `stopped`。
*/
async function quickSearchSlotStatus(stateDir, slotKey) {
	const entry = slots.get(slotKey);
	if (entry && isAlive(entry.record.pid)) {
		const rec$1 = entry.record;
		return {
			key: slotKey,
			running: true,
			state: stateOf(true, entry.headless),
			pid: rec$1.pid,
			port: rec$1.port,
			profileDir: rec$1.profileDir,
			proxy: entry.proxy,
			headless: entry.headless,
			successStreak: entry.headless ? 0 : rec$1.successStreak
		};
	}
	const rec = entry?.record ?? await readRecord(statePathFor(stateDir, slotKey));
	if (!rec) return {
		key: slotKey,
		running: false,
		state: "stopped",
		proxy: "",
		headless: false,
		successStreak: 0
	};
	return {
		key: slotKey,
		running: false,
		state: "stopped",
		pid: rec.pid,
		port: rec.port,
		profileDir: rec.profileDir,
		proxy: entry?.proxy ?? rec.proxy ?? "",
		headless: rec.headless,
		successStreak: rec.headless ? 0 : rec.successStreak
	};
}

//#endregion
//#region src/browser-fetch.ts
/** Ring capacity for the opt-in browser-fetch trace log (1.17.0). */
const TRACE_MAX_LINES = 200;
/** 1.17.0 trace helper: best-effort pid from browser.json (stale is fine). */
function readBrowserIdentity() {
	const dir = resolveEgoStateDir();
	try {
		const raw = fs.readFileSync(path.join(dir, "browser.json"), "utf8");
		const j$2 = JSON.parse(raw);
		return {
			pid: typeof j$2.pid === "number" ? j$2.pid : null,
			profileDir: typeof j$2.profileDir === "string" ? j$2.profileDir : path.join(dir, "profile")
		};
	} catch {
		return {
			pid: null,
			profileDir: path.join(dir, "profile")
		};
	}
}
const BROWSER_FETCH_SERVICE_NAME = "browser-fetch";
const MAX_BYTES_LIMIT = 2 * 1024 * 1024;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 2e4;
/** settle window for waitUntil:'idle' after load fired. */
const IDLE_SETTLE_MS = 800;
/** Loopback/private/reserved literals + well-known internal names → true (refuse). */
function isBlockedHost(host) {
	const h = host.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
	if (h === "") return true;
	if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localdomain") || h.endsWith(".onion")) return true;
	if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return isPrivateIpV4(h);
	if (h.includes(":")) {
		if (h === "::1" || h === "::") return true;
		const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
		if (mapped) return isPrivateIpV4(mapped[1]);
		const head = h.replace(/[^0-9a-f]/g, "").slice(0, 4);
		const hi = parseInt(head.padEnd(4, "0"), 16);
		if (!Number.isFinite(hi)) return true;
		if ((hi & 65024) === 64512) return true;
		if ((hi & 65472) === 65152) return true;
		return false;
	}
	return false;
}
function isPrivateIpV4(ip) {
	const parts = ip.split(".").map((n) => Number(n));
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
	const [a = 0, b = 0] = parts;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a >= 224) return true;
	return false;
}
/** Returns an explanation when blocked, '' when allowed. */
async function blockedTargetReason(urlObj) {
	if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") return `unsupported protocol "${urlObj.protocol}"`;
	if (isBlockedHost(urlObj.hostname)) return `${urlObj.hostname} is a loopback/private/reserved target`;
	try {
		const addrs = await dns.promises.lookup(urlObj.hostname, { all: true });
		for (const a of addrs) if (a.family === 4 ? isPrivateIpV4(a.address) : isBlockedHost(a.address)) return `${urlObj.hostname} resolves to private/reserved address ${a.address}`;
	} catch {
		return `cannot resolve ${urlObj.hostname}`;
	}
	return "";
}
const defaultConnect = async (wsUrl, timeoutMs) => {
	const WsImpl = globalThis.WebSocket;
	if (!WsImpl) throw new Error("global WebSocket is unavailable (Node >= 22 required)");
	const ws = new WsImpl(wsUrl);
	await new Promise((resolve$1, reject) => {
		const timer = setTimeout(() => reject(/* @__PURE__ */ new Error(`CDP websocket open timed out: ${wsUrl}`)), timeoutMs);
		ws.addEventListener("open", () => {
			clearTimeout(timer);
			resolve$1();
		}, { once: true });
		ws.addEventListener("error", () => {
			clearTimeout(timer);
			reject(/* @__PURE__ */ new Error(`CDP websocket connect failed: ${wsUrl}`));
		}, { once: true });
	});
	return {
		client: new CdpClient(ws),
		close: () => {
			try {
				ws.close();
			} catch {}
		}
	};
};
function createMainEndpointResolver(env = process.env) {
	const io = {
		statMtime: async (p) => {
			try {
				return (await fsp.stat(p)).mtimeMs;
			} catch {
				return -1;
			}
		},
		readJson: async (p) => {
			try {
				return JSON.parse(await fsp.readFile(p, "utf8"));
			} catch {
				return null;
			}
		},
		fetchVersion: async (u) => {
			try {
				const r = await fetch(u, { signal: AbortSignal.timeout(1e3) });
				if (!r.ok) return null;
				const j$2 = await r.json();
				return { wsUrl: typeof j$2.webSocketDebuggerUrl === "string" ? j$2.webSocketDebuggerUrl : void 0 };
			} catch {
				return null;
			}
		},
		isAlive: (pid) => {
			try {
				process.kill(pid, 0);
				return true;
			} catch {
				return false;
			}
		},
		env
	};
	const stateDir = resolveEgoStateDir(env);
	const resolver = createEndpointResolver(io, {
		browserStatePath: path.join(stateDir, "browser.json"),
		launcherStatePath: defaultLauncherStatePath()
	});
	return async () => {
		try {
			return (await resolver.resolve())?.wsUrl ?? null;
		} catch {
			return null;
		}
	};
}
function createBrowserFetchService(deps = {}) {
	const resolveEndpoint = deps.resolveEndpoint ?? createMainEndpointResolver();
	const connect$2 = deps.connect ?? defaultConnect;
	async function fetchOnce(wsUrl, req, budgetMs, byteCap, signal, onTarget) {
		let conn = null;
		let targetId = null;
		let sessionId = null;
		const bjIdentity = readBrowserIdentity();
		try {
			conn = await connect$2(wsUrl, 5e3);
			const client = conn.client;
			const created = await client.call("Target.createTarget", {
				url: "about:blank",
				background: true
			}, void 0, 8e3);
			targetId = typeof created?.targetId === "string" ? created.targetId : null;
			if (!targetId) return err("nav-failed", "Target.createTarget returned no targetId");
			onTarget?.(bjIdentity.pid, targetId);
			const attached = await client.call("Target.attachToTarget", {
				targetId,
				flatten: true
			}, void 0, 8e3);
			sessionId = typeof attached?.sessionId === "string" ? attached.sessionId : null;
			if (!sessionId) return err("nav-failed", "Target.attachToTarget returned no sessionId");
			await client.call("Page.enable", {}, sessionId, 5e3);
			await client.call("Network.enable", {}, sessionId, 5e3);
			if (req.headers && Object.keys(req.headers).length > 0) await client.call("Network.setExtraHTTPHeaders", { headers: req.headers }, sessionId, 5e3);
			let statusCode = null;
			let docUrl = null;
			const offResponse = client.on("Network.responseReceived", (params, sid) => {
				if (sid !== sessionId) return;
				const p = params;
				if (p?.type === "Document" && typeof p.response?.status === "number") {
					statusCode = p.response.status;
					if (typeof p.response.url === "string") docUrl = p.response.url;
				}
			});
			const loadWait = new Promise((resolve$1) => {
				const t = setTimeout(() => resolve$1("timeout"), budgetMs);
				const off = client.on("Page.loadEventFired", (_params, sid) => {
					if (sid !== sessionId) return;
					clearTimeout(t);
					off();
					resolve$1("loaded");
				});
				const onAb = () => {
					clearTimeout(t);
					off();
					resolve$1("aborted");
				};
				if (signal?.aborted) {
					onAb();
					return;
				}
				signal?.addEventListener("abort", onAb, { once: true });
			});
			await client.call("Page.navigate", { url: req.url }, sessionId, Math.min(budgetMs, 15e3));
			const waited = await loadWait;
			offResponse();
			if (waited === "aborted") return err("timeout", "aborted while waiting for page load");
			if (waited === "timeout") return err("timeout", `page load exceeded ${budgetMs}ms`);
			if (req.waitUntil === "idle") await sleep(IDLE_SETTLE_MS);
			let settledUrl = null;
			if (req.waitForUrlChange === true) {
				const deadline = Date.now() + Math.min(budgetMs, 15e3);
				while (Date.now() < deadline) {
					const cur = await client.call("Runtime.evaluate", {
						expression: "location.href",
						returnByValue: true
					}, sessionId, 5e3);
					const href = typeof cur?.result?.value === "string" ? cur.result.value : "";
					if (href !== "" && !href.startsWith("about:") && href !== req.url) {
						settledUrl = href;
						break;
					}
					await sleep(150);
				}
			}
			const payload = (await client.call("Runtime.evaluate", {
				expression: `(() => { const html = document.documentElement ? document.documentElement.outerHTML : ""; let hc = { detected: false, kind: null }; try { hc = ${HUMAN_CHECK_PROBE} } catch {} ; return { html, hc } })()`,
				returnByValue: true
			}, sessionId, 1e4))?.result?.value;
			const html = typeof payload?.html === "string" ? payload.html : typeof payload === "string" ? payload : "";
			const humanCheck = {
				detected: payload?.hc?.detected === true,
				kind: typeof payload?.hc?.kind === "string" ? payload.hc.kind : null
			};
			if (!html) return err("nav-failed", "rendered page produced empty DOM");
			const truncated = Buffer.byteLength(html, "utf8") > byteCap;
			const pageHtml = truncated ? clipUtf8(html, byteCap) : html;
			const pageUrl = settledUrl ?? docUrl ?? req.url;
			const detection = detectVerificationPage(pageUrl, html);
			const hcSignals = humanCheck.detected ? [`humanCheck:${humanCheck.kind ?? "generic"}`] : [];
			const signals = [...new Set([...detection.signals, ...hcSignals])];
			let verification;
			if (signals.length > 0) verification = verificationRecord(signals, saveAntibotEvidence({
				url: req.url,
				finalUrl: pageUrl,
				statusCode,
				html: pageHtml,
				humanCheck,
				htmlTruncated: truncated,
				signals,
				rootDir: path.join(deps.stateDir !== void 0 ? deps.stateDir : resolveEgoStateDir(), "anti-bot-evidence")
			}));
			return {
				ok: true,
				finalUrl: pageUrl,
				statusCode,
				html: pageHtml,
				truncated,
				humanCheck,
				...verification ? { verification } : {}
			};
		} catch (error) {
			return err("nav-failed", error instanceof Error ? error.message : String(error));
		} finally {
			if (conn) {
				if (targetId) try {
					await conn.client.call("Target.closeTarget", { targetId }, void 0, 3e3);
				} catch {}
				try {
					conn.close();
				} catch {}
			}
		}
	}
	const service = {
		async fetchRenderedHtml(req, signal) {
			const t0 = Date.now();
			let urlObj;
			try {
				urlObj = new URL(String(req?.url ?? ""));
			} catch {
				return err("bad-request", `invalid url: ${String(req?.url).slice(0, 120)}`);
			}
			const blocked = await blockedTargetReason(urlObj);
			if (blocked !== "") return err("blocked-target", blocked);
			const byteCap = Math.min(Math.max(Number(req.maxBytes) || DEFAULT_MAX_BYTES, 1024), MAX_BYTES_LIMIT);
			const budgetMs = Math.min(Math.max(Number(req.timeoutMs) || DEFAULT_TIMEOUT_MS, 1e3), 6e4);
			const headerWhitelist = [
				"referer",
				"user-agent",
				"accept-language"
			];
			for (const key of Object.keys(req.headers ?? {})) {
				if (key.toLowerCase() === "cookie") return err("bad-request", "headers.cookie is refused: the transport never writes login-state");
				if (!headerWhitelist.includes(key.toLowerCase())) delete req.headers[key];
			}
			let last$1 = err("no-browser", "no endpoint attempt made");
			let lastPort = null;
			let lastPid = null;
			let lastTargetId = null;
			/** 1.18.0：本次调用若由 quickSearch 起浏览器，记下它以便 runtime 如实上报。 */
			let quickEndpoint = null;
			/** 本次调用是否已经为过人机验证做过一次有头接管（决定 bot-wall 的文案）。 */
			let tookOver = false;
			for (let attempt = 0; attempt < 2; attempt++) {
				let wsUrl = await resolveEndpoint();
				if (wsUrl === null && req.quickSearch) try {
					const ep = await ensureQuickSearchChrome({
						...req.quickSearchOptions ?? {},
						...deps.stateDir !== void 0 ? { stateDir: deps.stateDir } : {}
					});
					wsUrl = ep.wsUrl;
					lastPid = ep.pid;
					lastPort = ep.port;
					quickEndpoint = {
						pid: ep.pid,
						port: ep.port,
						profileDir: ep.profileDir
					};
				} catch (error) {
					return finish$1(err("no-browser", `quick-search chrome could not start: ${error instanceof Error ? error.message : String(error)}`));
				}
				if (wsUrl === null) return err("no-browser", "no live browser endpoint (state files unprobed) — start the agent browser first, or pass quickSearch:true to let the transport launch a temporary Chrome");
				const portMatch = wsUrl.match(/127\.0\.0\.1:(\d+)/);
				lastPort = portMatch ? Number(portMatch[1]) : null;
				try {
					last$1 = await fetchOnce(wsUrl, req, budgetMs, byteCap, signal, (pid, targetId) => {
						lastPid = pid;
						lastTargetId = targetId;
					});
				} catch (error) {
					last$1 = err("nav-failed", error instanceof Error ? error.message : String(error));
				}
				if (last$1.ok === true) {
					const wallKind = last$1.humanCheck?.detected === true ? last$1.humanCheck.kind ?? "captcha" : null;
					if (wallKind !== null && req.quickSearch === true) {
						const qsOpts = req.quickSearchOptions ?? {};
						const windowMode = normalizeQuickSearchWindowMode(qsOpts.headless);
						const pinnedHeadless = windowMode === "headless";
						const allowTakeover = qsOpts.allowHeadedTakeover !== false && !pinnedHeadless;
						if (attempt === 0 && allowTakeover && quickEndpoint !== null) {
							const escalated = await escalateQuickSearchChromeToHeaded(deps.stateDir, qsOpts.slotKey, {
								...qsOpts.keepAliveMs !== void 0 ? { keepAliveMs: qsOpts.keepAliveMs } : {},
								...qsOpts.chromePath !== void 0 ? { chromePath: qsOpts.chromePath } : {}
							});
							if (escalated.ok) {
								tookOver = true;
								lastPid = escalated.pid ?? lastPid;
								lastPort = escalated.port ?? lastPort;
								quickEndpoint = {
									pid: escalated.pid ?? -1,
									port: escalated.port ?? -1,
									profileDir: escalated.profileDir ?? ""
								};
								continue;
							}
						}
						const wall = err("bot-wall", botWallMessage(req.url, wallKind, allowTakeover, tookOver, windowMode) + (last$1.verification?.note ?? ""));
						if (last$1.verification) wall.verification = last$1.verification;
						return finish$1(wall);
					}
					return finish$1(last$1);
				}
				if (last$1.error.code !== "nav-failed" || attempt === 1 || signal?.aborted) return finish$1(last$1);
			}
			return finish$1(last$1);
			/** 1.17.0: single exit records the trace line when req.trace is on. */
			async function finish$1(result) {
				if (result.ok) {
					if (quickEndpoint) result.runtime = {
						kind: "ego-lite",
						profileDir: quickEndpoint.profileDir,
						pid: quickEndpoint.pid,
						port: quickEndpoint.port
					};
					else {
						const id = readBrowserIdentity();
						result.runtime = {
							kind: "ego-lite",
							profileDir: id.profileDir,
							pid: id.pid ?? lastPid,
							port: lastPort
						};
					}
					if (req.quickSearch === true) {
						const qsOpts = req.quickSearchOptions ?? {};
						try {
							await noteQuickSearchSuccess(deps.stateDir, qsOpts.slotKey, {
								...qsOpts.keepAliveMs !== void 0 ? { keepAliveMs: qsOpts.keepAliveMs } : {},
								...qsOpts.chromePath !== void 0 ? { chromePath: qsOpts.chromePath } : {}
							});
						} catch {}
					}
				}
				if (req.trace) {
					const okLine = result.ok ? {
						statusCode: result.statusCode,
						bytes: Buffer.byteLength(result.html, "utf8"),
						humanCheck: result.humanCheck ?? null
					} : {
						statusCode: null,
						bytes: 0,
						humanCheck: null,
						errorCode: result.error.code
					};
					await appendTrace({
						ts: new Date(t0).toISOString(),
						port: lastPort,
						pid: lastPid,
						targetId: lastTargetId,
						url: String(urlObj.href).slice(0, 500),
						ms: Date.now() - t0,
						...okLine
					});
				}
				return result;
			}
		},
		async resolveUrl(req, signal) {
			const url = String(req?.url ?? "").trim();
			if (url === "") return err("bad-request", "url is required");
			const timeoutMs = Math.min(Math.max(Number(req?.timeoutMs) || 1e4, 1e3), 3e4);
			const res = await service.fetchRenderedHtml({
				url,
				waitUntil: "load",
				waitForUrlChange: true,
				maxBytes: 4096,
				timeoutMs,
				quickSearch: req.quickSearch === true,
				...req.quickSearchOptions ? { quickSearchOptions: req.quickSearchOptions } : {}
			}, signal);
			if (res.ok !== true) return err(res.error.code, res.error.message);
			const final = String(res.finalUrl ?? "").trim();
			if (final === "" || final === url || final.startsWith("chrome-error:")) return err("no-redirect", `${url} did not resolve to a new address (final: ${final || "(empty)"})`);
			if (res.humanCheck?.detected === true) {
				const wall = err("bot-wall", botWallMessage(final, res.humanCheck.kind ?? "captcha", req.quickSearchOptions?.allowHeadedTakeover !== false, false) + (res.verification?.note ?? ""));
				if (res.verification) wall.verification = res.verification;
				return wall;
			}
			return {
				ok: true,
				url: final
			};
		}
	};
	return service;
}
/** 1.17.0: opt-in ring trace; never called when req.trace is falsy. */
async function appendTrace(line) {
	try {
		const logPath = path.join(resolveEgoStateDir(), "browser-fetch.log");
		let lines = [];
		try {
			lines = (await fsp.readFile(logPath, "utf8")).split("\n").filter((l) => l.trim() !== "");
		} catch {}
		lines.push(JSON.stringify(line));
		if (lines.length > TRACE_MAX_LINES) lines = lines.slice(lines.length - TRACE_MAX_LINES);
		await fsp.writeFile(logPath, lines.join("\n") + "\n", "utf8");
	} catch {}
}
/**
* 人机验证墙的失败文案。
*
* 必须带三样：命中的 URL（用户要知道是哪个引擎/页面卡住）、验证类型（决定是拖滑块还是点复选框）、
* 以及**下一步该做什么**。这条文案会原样进 union-search 的引擎失败原因，是用户唯一能看到的东西。
*/
function botWallMessage(url, kind, takeoverAllowed, tookOver, windowMode = "auto") {
	const where = String(url).slice(0, 120);
	if (windowMode === "headless") return `人机验证（${kind}）拦住了 ${where}：本次窗口形态是 headless（钉死无头），不会弹出可见窗口。想让人工过验证码就把 quickSearchOptions.headless 改成 "auto"（撞墙才升级）或 "headed"（一上来就有头），然后重试。`;
	if (!takeoverAllowed) return `人机验证（${kind}）拦住了 ${where}：allowHeadedTakeover=false，未切换到可见窗口。想让人工过验证码就把该开关打开（默认开），或在本机浏览器里访问该页面后再重试。`;
	if (tookOver) return `人机验证（${kind}）拦住了 ${where}：已换成有头窗口重试仍未通过。请在弹出的浏览器窗口里完成验证（点复选框/拖滑块），然后重新发起这次搜索。`;
	return `人机验证（${kind}）拦住了 ${where}：无法切换到有头窗口（没有可升级的 quick-search 实例）。检查 quickSearch 是否启用、代理是否可用，或在本机浏览器里人工过验证后重试。`;
}
function err(code, message) {
	return {
		ok: false,
		error: {
			code,
			message: message.slice(0, 300)
		}
	};
}
function sleep(ms) {
	return new Promise((resolve$1) => setTimeout(resolve$1, ms));
}
/** UTF-8 safe clip at byteCap without splitting a multi-byte character. */
function clipUtf8(text, byteCap) {
	const buf = Buffer.from(text, "utf8");
	if (buf.length <= byteCap) return text;
	let end = byteCap;
	while (end > 0 && (buf[end] & 192) === 128) end--;
	return buf.subarray(0, end).toString("utf8");
}

//#endregion
//#region src/quick-search-service.ts
/** 跨插件服务名（`ctx.get(QUICK_SEARCH_SERVICE_NAME)`）。 */
const QUICK_SEARCH_SERVICE_NAME = "browser-quick-search";
/** 服务面版本：宿主/面板可以据此判断字段是否齐全（只增不改）。 */
const QUICK_SEARCH_SERVICE_VERSION = 1;
/**
* 造一个服务实例。纯装配，不碰文件、不起进程——真正的动作发生在方法被调用时，
* 这样 `apply()` 里 provide 一个是零成本的（DSH 里插件频繁挂载/卸载）。
*/
function createQuickSearchService(options = {}) {
	const dir = options.stateDir;
	const revertAfter = Math.max(1, Math.floor(options.revertAfter ?? DEFAULT_REVERT_AFTER_SUCCESSES));
	/** 只在真给了值时才带上可选字段（`exactOptionalPropertyTypes` 下传 `undefined` 不等价于缺省）。 */
	const restartOptions = () => ({
		...options.keepAliveMs !== void 0 ? { keepAliveMs: options.keepAliveMs } : {},
		...options.chromePath !== void 0 ? { chromePath: options.chromePath } : {},
		...options.timeoutMs !== void 0 ? { timeoutMs: options.timeoutMs } : {}
	});
	return {
		name: QUICK_SEARCH_SERVICE_NAME,
		version: QUICK_SEARCH_SERVICE_VERSION,
		revertAfterSuccesses: revertAfter,
		pool: () => quickSearchChromeStatus(dir),
		slot: (slotKey) => quickSearchSlotStatus(dir, slotKey ?? "direct"),
		escalate: (slotKey) => escalateQuickSearchChromeToHeaded(dir, slotKey ?? "direct", restartOptions()),
		revert: (slotKey) => revertQuickSearchChromeToHeadless(dir, slotKey ?? "direct", restartOptions()),
		noteSuccess: (slotKey) => noteQuickSearchSuccess(dir, slotKey ?? "direct", {
			...restartOptions(),
			revertAfter
		}),
		shutdown: (slotKey) => shutdownQuickSearchChrome(dir, slotKey ?? "direct"),
		shutdownAll: () => shutdownAllQuickSearchChrome(dir)
	};
}

//#endregion
//#region src/worker/window-size.ts
/** Chrome refuses slivers; below this a resize is not worth sending. */
const MIN_VIEWPORT_WIDTH = 320;
const MIN_VIEWPORT_HEIGHT = 200;
/** A sanity ceiling; the OS clamps to the display anyway. */
const MAX_VIEWPORT_WIDTH = 3840;
const MAX_VIEWPORT_HEIGHT = 2160;
/** Aspect-ratio presets offered by the panel (label → height/width ratio). */
const ASPECT_RATIOS = {
	"16:9": 9 / 16,
	"4:3": 3 / 4,
	"21:9": 9 / 21,
	"1:1": 1,
	"9:16": 16 / 9
};

//#endregion
//#region src/cast/panel-actions.ts
/** Sentinel the heredoc prints; carries the JSON outcome. */
const PANEL_SENTINEL = "@@BCDP_PANEL@@";
/**
* Embed a value as a JS literal. `JSON.stringify` alone leaves U+2028/U+2029
* raw, which is a syntax error inside the heredoc source.
*/
const js$1 = (v) => JSON.stringify(v).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
/** Only well-typed, known fields reach the heredoc (a body is client input). */
function pickTargetId(body) {
	return typeof body.targetId === "string" ? body.targetId.trim().slice(0, 200) : "";
}
/** Field whitelist for the window-size contract. */
function pickWindowRequest(body) {
	const out = {};
	for (const key of [
		"width",
		"height",
		"delta",
		"dy"
	]) {
		const v = body[key];
		if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
	}
	if (typeof body.aspect === "string" && body.aspect !== "") out.aspect = body.aspect;
	if (body.maximize === true) out.maximize = true;
	return out;
}
/** Same discipline as pickWindowRequest, for the navigate route. */
function pickNavigateRequest(body) {
	const out = {};
	if (body.reload === true) out.reload = true;
	if (body.ignoreCache === true) out.ignoreCache = true;
	if (typeof body.url === "string") {
		const url = body.url.trim();
		if (url !== "") out.url = url.slice(0, 4096);
	}
	return out;
}
/**
* Parse the newest sentinel line. Returns null when the script never reached
* its log (a cold start, a CLI crash, a truncated frame, …) so the caller can
* surface the runner's own error instead of a fake success.
*/
function parsePanelResult(stdout) {
	const lines = stdout.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const idx = lines[i].indexOf(PANEL_SENTINEL);
		if (idx === -1) continue;
		const payload = lines[i].slice(idx + 14).trim();
		if (payload === "") continue;
		try {
			const parsed = JSON.parse(payload);
			if (parsed === null || typeof parsed !== "object") return null;
			return {
				...parsed,
				ok: parsed.ok === true
			};
		} catch {
			return null;
		}
	}
	return null;
}
/**
* window-size heredoc. Mirrors the worker route arithmetic exactly:
* drag deltas apply to the CURRENT page viewport, aspect presets derive the
* height from the (possibly new) width, and the target window adds Chrome's own
* frame delta (bounds − viewport) so the PAGE lands at the requested size.
*
* `Browser.setWindowBounds` refuses width/height while the window is maximized,
* so a non-normal state is restored first.
*/
function buildEgoWindowSizeScript(spaceJson, body) {
	return `const __bcdpReq = ${js$1(pickWindowRequest(body))}\nconst __bcdpClampW = (w) => Math.min(${MAX_VIEWPORT_WIDTH}, Math.max(${MIN_VIEWPORT_WIDTH}, Math.round(w)))\nconst __bcdpClampH = (h) => Math.min(${MAX_VIEWPORT_HEIGHT}, Math.max(${MIN_VIEWPORT_HEIGHT}, Math.round(h)))\nconst __bcdpRatios = ${js$1(ASPECT_RATIOS)}\ntry {\n  await taskSpaces.useOrCreate(${spaceJson})\n  const __tab = await browser.currentTab()\n  const __info = await page.info()\n  let __win = null\n  try { __win = await cdp('Browser.getWindowForTarget', { targetId: __tab.targetId }) }\n  catch { __win = await cdp('Browser.getWindowForTarget', {}) }\n  const __windowId = __win && __win.windowId\n  if (typeof __windowId !== 'number') throw new Error('Browser.getWindowForTarget returned no windowId')\n  const __b = (__win && __win.bounds) || {}\n  if (__bcdpReq.maximize === true) {\n    await cdp('Browser.setWindowBounds', { windowId: __windowId, bounds: { windowState: 'maximized' } })\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, maximized: true, windowId: __windowId, targetId: __tab.targetId, url: __info.url || '' }))\n  } else {\n    const __curW = Number(__info.w) || 0\n    const __curH = Number(__info.h) || 0\n    const __cfW = Math.max(0, (Number(__b.width) || 0) - __curW)\n    const __cfH = Math.max(0, (Number(__b.height) || 0) - __curH)\n    let __w = typeof __bcdpReq.width === 'number' ? __bcdpReq.width : (typeof __bcdpReq.delta === 'number' ? __curW + __bcdpReq.delta : __curW)\n    let __h = typeof __bcdpReq.height === 'number' ? __bcdpReq.height : (typeof __bcdpReq.dy === 'number' ? __curH + __bcdpReq.dy : __curH)\n    if (typeof __bcdpReq.aspect === 'string' && typeof __bcdpRatios[__bcdpReq.aspect] === 'number') __h = Math.round(__w * __bcdpRatios[__bcdpReq.aspect])\n    __w = __bcdpClampW(__w)\n    __h = __bcdpClampH(__h)\n    if (__b.windowState && __b.windowState !== 'normal') {\n      await cdp('Browser.setWindowBounds', { windowId: __windowId, bounds: { windowState: 'normal' } })\n    }\n    const __bounds = { width: __w + __cfW, height: __h + __cfH, windowState: 'normal' }\n    if (typeof __b.left === 'number') __bounds.left = __b.left\n    if (typeof __b.top === 'number') __bounds.top = __b.top\n    await cdp('Browser.setWindowBounds', { windowId: __windowId, bounds: __bounds })\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, windowId: __windowId, targetId: __tab.targetId, viewport: { width: __w, height: __h } }))\n  }\n} catch (__bcdpErr) {\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, error: String((__bcdpErr && __bcdpErr.message) || __bcdpErr) }))\n}\n`;
}
/**
* switch-tab heredoc — the user clicked a tab in the panel.
*
* This is the ONE place a panel action deliberately mutates the browser: the
* click means "show me that tab", so activating it is the intent. `switchTab`
* also re-points the CLI session's preferred target, which keeps the agent and
* the panel looking at the same page instead of silently diverging.
*/
function buildEgoSwitchTabScript(spaceJson, body) {
	return `const __bcdpTarget = ${js$1(pickTargetId(body))}\ntry {\n  if (__bcdpTarget === '') throw new Error('targetId required')\n  await taskSpaces.useOrCreate(${spaceJson})\n  const __tabs = await browser.listTabs()\n  const __hit = __tabs.find((t) => t.targetId === __bcdpTarget)\n  if (!__hit) throw new Error('tab not found: ' + __bcdpTarget)\n  if (__hit.active !== true) await browser.switchTab({ targetId: __bcdpTarget })\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, targetId: __bcdpTarget, url: __hit.url || '', title: __hit.title || '' }))\n} catch (__bcdpErr) {\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, error: String((__bcdpErr && __bcdpErr.message) || __bcdpErr) }))\n}\n`;
}
/**
* tab-inventory heredoc — the panel's tab strip, read from the browser.
*
* Used after a structural change (a close) so the strip updates NOW instead of
* waiting for the next successful frame capture. Prints the raw rows as JSON
* behind the sentinel; the host maps them onto its CliSpaceRow contract.
*/
function buildEgoListTabsScript(spaceJson) {
	return `try {\n  await taskSpaces.useOrCreate(${spaceJson})\n  const __tabs = await browser.listTabs()\n  const __rows = __tabs.map((t) => ({ targetId: String(t.targetId || ''), url: String(t.url || ''), title: String(t.title || ''), active: t.active === true }))\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, tabs: __rows }))\n} catch (__bcdpErr) {\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, error: String((__bcdpErr && __bcdpErr.message) || __bcdpErr) }))\n}\n`;
}
/**
* close-tab heredoc — the user clicked × in the panel.
*
* An `ego-cli` link injects no CDP websocket, so `/api/bcdp/close` used to
* answer 409 `channel-cannot-close` for it: the × looked dead. The runtime does
* expose `browser.closeTab(targetId)` (measured: two tabs closed, inventory went
* 5 → 3), so the same operation runs here as a heredoc on the channel real tools
* use.
*
* Two guards, both learned the hard way:
*  - **Last tab is refused.** Closing the only page leaves the space with nothing
*    to show, and the panel renders a strip no tool can recover from without
*    opening a new tab first.
*  - **Only close what is really there.** A stale panel row (tab already gone from
*    another window) answers `tab-not-found` instead of throwing, so the client can
*    drop the row rather than retry forever.
*/
function buildEgoCloseTabScript(spaceJson, body) {
	return `const __bcdpTarget = ${js$1(pickTargetId(body))}\ntry {\n  if (__bcdpTarget === '') throw new Error('targetId required')\n  await taskSpaces.useOrCreate(${spaceJson})\n  const __tabs = await browser.listTabs()\n  const __hit = __tabs.find((t) => t.targetId === __bcdpTarget)\n  if (!__hit) {\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, reason: 'tab-not-found', targetId: __bcdpTarget }))\n  } else if (__tabs.length <= 1) {\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, reason: 'last-tab', targetId: __bcdpTarget }))\n  } else {\n    await browser.closeTab(__bcdpTarget)\n    const __left = await browser.listTabs()\n    const __gone = !__left.some((t) => t.targetId === __bcdpTarget)\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: __gone, closed: __gone, reason: __gone ? '' : 'still-open', targetId: __bcdpTarget, remaining: __left.length }))\n  }\n} catch (__bcdpErr) {\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, error: String((__bcdpErr && __bcdpErr.message) || __bcdpErr) }))\n}\n`;
}
/**
* navigate heredoc — panel refresh / manual URL. Uses the runtime facades
* (`page.reload` / `page.goto`) rather than raw CDP so the CLI keeps its own
* load-state semantics and navigation guards.
*/
function buildEgoNavigateScript(spaceJson, body) {
	return `const __bcdpReq = ${js$1(pickNavigateRequest(body))}\ntry {\n  await taskSpaces.useOrCreate(${spaceJson})\n  if (__bcdpReq.reload === true) {\n    await page.reload({ ignoreCache: __bcdpReq.ignoreCache === true })\n    let __u = ''\n    try { __u = await page.url() } catch {}\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, reloaded: true, url: __u }))\n  } else {\n    const __target = typeof __bcdpReq.url === 'string' ? __bcdpReq.url.trim() : ''\n    if (__target === '') throw new Error('url required')\n    await page.goto(__target)\n    let __after = ''\n    try { __after = await page.url() } catch {}\n    console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: true, url: __after || __target }))\n  }\n} catch (__bcdpErr) {\n  console.log(${js$1(PANEL_SENTINEL)} + JSON.stringify({ ok: false, error: String((__bcdpErr && __bcdpErr.message) || __bcdpErr) }))\n}\n`;
}

//#endregion
//#region src/jev/anchors.ts
/** Fixed prefix so an anchor is recognizable in a transcript at a glance. */
const ANCHOR_PREFIX = "sb-";
/** Hex length after the prefix — half a sha256, collision-safe for this use. */
const ANCHOR_HEX = 16;
/**
* Mint the anchor for one candidate inside one snapshot scope.
*
* `scope` is the frame identity (`frame.frameId`) in the current pipeline; any
* caller with a different snapshot notion passes its own scope string — the
* function only demands that different snapshots produce different scope
* strings, which is exactly what frameId guarantees.
*/
function anchorFor(scope, backendNodeId) {
	return `${ANCHOR_PREFIX}${createHash("sha256").update(`${scope}\0${backendNodeId}`).digest("hex").slice(0, ANCHOR_HEX)}`;
}

//#endregion
//#region src/jev/frame.ts
/** Roles worth numbering. Mirrors src/cdp/marks.ts so both paths agree. */
const INTERACTIVE_ROLES = [
	"button",
	"link",
	"textbox",
	"searchbox",
	"combobox",
	"checkbox",
	"radio",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"tab",
	"option",
	"switch",
	"slider"
];
function isInteractiveRole(role) {
	return INTERACTIVE_ROLES.includes(role);
}
/**
* A stable frame id.
*
* Built from facts that identify WHICH page state this is — target, document
* revision, capture sequence — rather than from a timestamp, so the same state
* captured twice hashes the same and a log can be re-derived. `seq` is what
* keeps two captures of an unchanged document distinct.
*/
function frameIdFor(target, documentRevision, seq) {
	return createHash("sha256").update(`${target.targetId}\u0000${documentRevision}\u0000${seq}`).digest("hex").slice(0, 16);
}
/** Default candidate cap. Matches the chunk ceiling — see THRESHOLD_BUCKETS. */
const DEFAULT_NODE_LIMIT = 20;
/**
* Number the interactive candidates and freeze them into a frame.
*
* Order is DOCUMENT order (the AX tree arrives in it), duplicates by backend
* node id are dropped, and `limit` caps the set BEFORE numbering — so `n = 1..N`
* is contiguous and a judge that answers `n = 7` is answering about a candidate
* the caller can find by index, always.
*/
function buildFrame(input) {
	const limit = input.limit ?? DEFAULT_NODE_LIMIT;
	const now = input.now ?? (() => Date.now());
	const seen = /* @__PURE__ */ new Set();
	const nodes = [];
	let skipped = 0;
	for (const candidate of input.nodes) {
		if (nodes.length >= limit) break;
		if (!isInteractiveRole(candidate.role)) {
			skipped += 1;
			continue;
		}
		if (seen.has(candidate.backendNodeId)) continue;
		seen.add(candidate.backendNodeId);
		nodes.push({
			n: nodes.length + 1,
			backendNodeId: candidate.backendNodeId,
			role: candidate.role,
			name: candidate.name,
			rect: candidate.rect ?? null,
			state: {
				disabled: candidate.disabled === true,
				checked: candidate.checked === true,
				expanded: candidate.expanded === true,
				focusable: candidate.focusable === true
			},
			container: candidate.container ?? "page",
			containerLabel: candidate.containerLabel ?? "the page itself"
		});
	}
	const interactive = input.nodes.filter((candidate) => isInteractiveRole(candidate.role)).length;
	return {
		frame: {
			frameId: frameIdFor(input.target, input.documentRevision, input.seq),
			capturedAt: now(),
			target: input.target,
			viewport: input.viewport,
			image: input.image,
			dom: {
				nodes,
				total: interactive,
				truncated: false,
				source: "ax-tree"
			}
		},
		skippedNonInteractive: skipped
	};
}
/**
* Decide whether this frame must be sliced.
*
* The order of the questions is deliberate: an image that fits and a candidate
* list that fits means NO slicing, and most real pages land there (measured
* 136.9 KiB / 26 candidates against a 1 MiB / 20-candidate set — the image is
* fine, the candidates are not, which is why both are asked separately).
*/
function planChunks(input) {
	const chunkSize = Math.max(1, input.chunkSize ?? DEFAULT_NODE_LIMIT);
	const overImage = input.imageBytes !== null && input.maxBytes > 0 && input.imageBytes > input.maxBytes;
	const overCandidates = input.candidateCount > chunkSize;
	if (!overImage && !overCandidates) return {
		chunkTotal: 1,
		chunkSize,
		reason: "fits",
		sizes: [input.candidateCount]
	};
	if (overImage && !overCandidates) return {
		chunkTotal: 1,
		chunkSize,
		reason: "image-over-budget",
		sizes: [input.candidateCount]
	};
	const chunkTotal = Math.ceil(input.candidateCount / chunkSize);
	const sizes = [];
	let remaining = input.candidateCount;
	while (remaining > 0) {
		const take = Math.min(chunkSize, remaining);
		sizes.push(take);
		remaining -= take;
	}
	return {
		chunkTotal,
		chunkSize,
		reason: overImage ? "both" : "too-many-candidates",
		sizes
	};
}
/**
* Slice a frame's candidates into chunks, preserving document order.
*
* Out-of-range chunk numbers return `null` rather than wrapping: a `next` at the
* boundary must surface as `no_more_chunks`, because a silent wrap turns a
* budget problem into an infinite loop.
*/
function sliceFrame(frame, plan, chunkIndex) {
	if (chunkIndex < 1 || chunkIndex > plan.chunkTotal) return null;
	const start = plan.sizes.slice(0, chunkIndex - 1).reduce((sum, size) => sum + size, 0);
	const count = plan.sizes[chunkIndex - 1] ?? 0;
	const nodes = frame.dom.nodes.slice(start, start + count);
	return {
		frameId: frame.frameId,
		chunkIndex,
		chunkTotal: plan.chunkTotal,
		itemCount: nodes.length,
		nodes,
		containerHint: dominantContainer(nodes)
	};
}
/** The container most of these nodes live in — the "is this chunk homogeneous" answer. */
function dominantContainer(nodes) {
	if (nodes.length === 0) return "other";
	const counts = /* @__PURE__ */ new Map();
	for (const node of nodes) counts.set(node.container, (counts.get(node.container) ?? 0) + 1);
	let best = "other";
	let bestCount = -1;
	for (const [container, count] of counts) if (count > bestCount) {
		best = container;
		bestCount = count;
	}
	return best;
}
/**
* Group candidates into chapters, in first-appearance order.
*
* Order is FIRST APPEARANCE, not alphabetical: a judge should be offered the
* chapters in the order the page presents them, which is how a human reads it.
*/
function chaptersOf(nodes) {
	const byKey = /* @__PURE__ */ new Map();
	for (const node of nodes) {
		const existing = byKey.get(node.container);
		if (existing === void 0) {
			byKey.set(node.container, {
				key: node.container,
				label: node.containerLabel,
				nodes: [node]
			});
			continue;
		}
		existing.nodes.push(node);
	}
	return [...byKey.values()];
}
/**
* Whether narrowing through a chapter question is worth a round trip.
*
* `false` when there is only ONE chapter: a question with a single option is not
* a question, it is a round trip that can only be answered one way. Skipping it
* keeps the loop at two rounds on simple pages and three on busy ones.
*/
function shouldAskChapter(nodes, chapterCount = chaptersOf(nodes).length) {
	return chapterCount > 1;
}

//#endregion
//#region src/cdp/session.ts
var CdpSessionError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "CdpSessionError";
		this.code = code;
	}
};
const DEFAULT_CONNECT_TIMEOUT_MS = 5e3;
const DEFAULT_COMMAND_TIMEOUT_MS = 6e3;
const DEFAULT_BACKOFF_SCHEDULE_MS = [
	250,
	500,
	1e3,
	2e3,
	4e3
];
const DEFAULT_TIMERS = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle)
};
function defaultCreateSocket(url) {
	const ctor = globalThis.WebSocket;
	if (ctor === void 0) throw new CdpSessionError("no-websocket", "no WebSocket implementation available — the host must supply createSocket (Node >= 22 provides a global WebSocket)");
	return new ctor(url);
}
var CdpSession = class {
	url;
	state = "idle";
	/** Replay failures from the most recent reconnect — surfaced, never swallowed. */
	lastReplayFailures = [];
	#options;
	#timers;
	#socket = null;
	#nextId = 0;
	#pending = /* @__PURE__ */ new Map();
	#events = /* @__PURE__ */ new Map();
	#replay = [];
	#attempt = 0;
	#intentionalClose = false;
	#reconnectTimer = null;
	constructor(options) {
		this.url = options.url;
		this.#options = {
			...options,
			connectTimeoutMs: options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
			commandTimeoutMs: options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS
		};
		this.#timers = options.timers ?? DEFAULT_TIMERS;
	}
	/**
	* The ordered enable sequence re-issued after every successful (re)connect.
	* M0.3 owns the ordering rules (`DOM.enable` before `Overlay.enable`); this
	* class only replays what it is handed, in the order it is handed.
	*/
	setReplay(methods) {
		this.#replay = [...methods];
	}
	/**
	* Subscribe to one CDP event method, or to `'*'` for every event — M0.3
	* routes by domain, which needs a catch-all. A wildcard handler additionally
	* receives the fired method as its third argument.
	*/
	on(method, handler) {
		if (!this.#events.has(method)) this.#events.set(method, /* @__PURE__ */ new Set());
		this.#events.get(method).add(handler);
		return () => {
			this.#events.get(method)?.delete(handler);
		};
	}
	#setState(state$1, detail) {
		this.state = state$1;
		this.#options.onStateChange?.(state$1, detail);
	}
	/** Dial and resolve once the socket is open. Rejects with a structured code. */
	connect() {
		if (this.state === "open") return Promise.resolve();
		if (this.state === "closed") return Promise.reject(new CdpSessionError("closed", "session was closed; create a new one instead of reusing it"));
		this.#setState("connecting");
		return this.#dial(this.#options.connectTimeoutMs);
	}
	#dial(timeoutMs) {
		return new Promise((resolve$1, reject) => {
			let settled = false;
			const finish$1 = (error) => {
				if (settled) return;
				settled = true;
				this.#timers.clearTimeout(timer);
				if (error) reject(error);
				else resolve$1();
			};
			const timer = this.#timers.setTimeout(() => {
				this.#teardown();
				finish$1(new CdpSessionError("connect-timeout", `no CDP open event from ${this.url} within ${timeoutMs}ms`));
			}, timeoutMs);
			let socket;
			try {
				socket = (this.#options.createSocket ?? defaultCreateSocket)(this.url);
			} catch (error) {
				finish$1(error instanceof CdpSessionError ? error : new CdpSessionError("connect-failed", String(error)));
				return;
			}
			this.#socket = socket;
			socket.addEventListener("open", () => {
				if (settled || this.#socket !== socket) return;
				this.#attempt = 0;
				this.#setState("open");
				finish$1();
				this.#replaySequence();
			});
			socket.addEventListener("message", (event) => {
				if (this.#socket !== socket) return;
				this.#handleMessage(event);
			});
			socket.addEventListener("close", () => {
				if (this.#socket !== socket) return;
				this.#handleUnexpectedClose("socket closed");
			});
			socket.addEventListener("error", (event) => {
				if (this.#socket !== socket) return;
				if (!settled) {
					this.#teardown();
					finish$1(new CdpSessionError("connect-failed", event?.message || `socket error dialing ${this.url}`));
					return;
				}
				this.#handleUnexpectedClose(event?.message || "socket error");
			});
		});
	}
	/**
	* Re-issue the enable sequence. Failures are recorded on
	* `lastReplayFailures` and reported through `onReplayError` — a silently
	* disabled domain is exactly the bug this method exists to prevent.
	*/
	async #replaySequence() {
		if (this.#replay.length === 0) return;
		this.lastReplayFailures = [];
		for (const method of this.#replay) try {
			await this.call(method, {});
		} catch (error) {
			const failure = {
				method,
				message: error instanceof Error ? error.message : String(error)
			};
			this.lastReplayFailures.push(failure);
			this.#options.onReplayError?.(failure);
		}
	}
	#handleMessage(event) {
		let message;
		try {
			message = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
		} catch {
			return;
		}
		if (typeof message.id === "number" && this.#pending.has(message.id)) {
			const pending = this.#pending.get(message.id);
			this.#pending.delete(message.id);
			this.#timers.clearTimeout(pending.timer);
			if (message.error) {
				const error = new Error(message.error.message || `CDP error ${message.error.code}`);
				error.code = message.error.code;
				error.data = message.error.data;
				pending.reject(error);
			} else pending.resolve(message.result || {});
			return;
		}
		if (message.method === void 0) return;
		const method = message.method;
		const params = message.params || {};
		for (const key of [method, "*"]) for (const handler of this.#events.get(key) || []) try {
			handler(params, message.sessionId, method);
		} catch {}
	}
	#handleUnexpectedClose(detail) {
		this.#teardown();
		if (this.#intentionalClose || this.state === "closed") return;
		this.#scheduleReconnect(detail);
	}
	#scheduleReconnect(detail) {
		const schedule = this.#options.backoffScheduleMs ?? DEFAULT_BACKOFF_SCHEDULE_MS;
		const attempt = this.#attempt;
		if (attempt >= schedule.length) {
			this.#setState("closed", `reconnect exhausted after ${schedule.length} attempts (${detail})`);
			return;
		}
		this.#attempt = attempt + 1;
		const delay = schedule[attempt];
		this.#setState("reconnecting", `${detail}; retrying in ${delay}ms`);
		this.#reconnectTimer = this.#timers.setTimeout(() => {
			this.#reconnectTimer = null;
			this.#dial(this.#options.connectTimeoutMs).catch((error) => {
				this.#handleUnexpectedClose(error.message);
			});
		}, delay);
	}
	/** Reject everything in flight and forget the socket. Pending is never left hanging. */
	#teardown() {
		const socket = this.#socket;
		this.#socket = null;
		if (socket) try {
			socket.close();
		} catch {}
		for (const pending of this.#pending.values()) {
			this.#timers.clearTimeout(pending.timer);
			pending.reject(new CdpSessionError("socket-error", `CDP connection closed while ${pending.method} was in flight`));
		}
		this.#pending.clear();
	}
	/**
	* Send one command and await its reply.
	*
	* A call made while the socket is not open fails FAST with `not-open` rather
	* than queueing: a queued command would either run against a freshly
	* reconnected session (wrong domain state) or hang past the caller's own
	* deadline. Callers that can tolerate a reconnect should retry explicitly.
	*/
	call(method, params = {}, options = {}) {
		if (this.#socket === null || this.state !== "open") return Promise.reject(new CdpSessionError("not-open", `cannot ${method}: session is ${this.state}, not open`));
		const timeoutMs = options.timeoutMs ?? this.#options.commandTimeoutMs;
		const id = ++this.#nextId;
		const payload = {
			id,
			method,
			params
		};
		if (options.sessionId !== void 0) payload.sessionId = options.sessionId;
		return new Promise((resolve$1, reject) => {
			const timer = this.#timers.setTimeout(() => {
				this.#pending.delete(id);
				reject(new CdpSessionError("command-timeout", `CDP ${method} timed out after ${timeoutMs}ms`));
			}, timeoutMs);
			this.#pending.set(id, {
				method,
				resolve: resolve$1,
				reject,
				timer
			});
			try {
				this.#socket.send(JSON.stringify(payload));
			} catch (error) {
				this.#timers.clearTimeout(timer);
				this.#pending.delete(id);
				reject(new CdpSessionError("socket-error", error instanceof Error ? error.message : String(error)));
			}
		});
	}
	/** Intentional shutdown: no reconnect, no retry. */
	close() {
		this.#intentionalClose = true;
		if (this.#reconnectTimer !== null) {
			this.#timers.clearTimeout(this.#reconnectTimer);
			this.#reconnectTimer = null;
		}
		this.#teardown();
		if (this.state !== "closed") this.#setState("closed", "closed by caller");
	}
};

//#endregion
//#region src/cdp/dom.ts
/** Which element is at a viewport point? Input coordinates, not document ones. */
async function nodeAtPoint(call, sessionId, x, y, timeoutMs) {
	if (!Number.isFinite(x) || !Number.isFinite(y)) return {
		ok: false,
		code: "invalid-point",
		message: `point must be finite numbers (got ${x},${y})`
	};
	try {
		const result = await call("DOM.getNodeForLocation", {
			x: Math.round(x),
			y: Math.round(y),
			includeUserAgentShadowDOM: false
		}, {
			...sessionId === void 0 ? {} : { sessionId },
			...timeoutMs === void 0 ? {} : { timeoutMs }
		});
		if (typeof result?.backendNodeId !== "number") return {
			ok: false,
			code: "no-node-at-point",
			message: `nothing resolved at ${x},${y}`
		};
		return {
			ok: true,
			backendNodeId: result.backendNodeId,
			nodeId: typeof result.nodeId === "number" ? result.nodeId : 0,
			frameId: typeof result.frameId === "string" ? result.frameId : ""
		};
	} catch (error) {
		return {
			ok: false,
			code: "hit-test-failed",
			message: error instanceof Error ? error.message : String(error)
		};
	}
}
/** A CDP quad is 8 numbers: x1,y1 .. x4,y4. */
function quadToRect(quad) {
	if (!Array.isArray(quad) || quad.length < 8) return null;
	const xs = [
		Number(quad[0]),
		Number(quad[2]),
		Number(quad[4]),
		Number(quad[6])
	];
	const ys = [
		Number(quad[1]),
		Number(quad[3]),
		Number(quad[5]),
		Number(quad[7])
	];
	if ([...xs, ...ys].some((value) => !Number.isFinite(value))) return null;
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return {
		x,
		y,
		width: Math.max(...xs) - x,
		height: Math.max(...ys) - y
	};
}
async function boxModel(call, sessionId, ref, options = {}) {
	if (ref.backendNodeId === void 0 && ref.nodeId === void 0) return {
		ok: false,
		code: "node-ref-missing",
		message: "boxModel needs a backendNodeId or a nodeId"
	};
	const params = {};
	if (ref.backendNodeId !== void 0) params.backendNodeId = ref.backendNodeId;
	else params.nodeId = ref.nodeId;
	try {
		const documentRect = quadToRect((await call("DOM.getBoxModel", params, {
			...sessionId === void 0 ? {} : { sessionId },
			...options.timeoutMs === void 0 ? {} : { timeoutMs: options.timeoutMs }
		}))?.model?.content);
		if (documentRect === null) return {
			ok: false,
			code: "no-box-model",
			message: "DOM.getBoxModel returned no usable content quad"
		};
		const scroll = options.scroll ?? {
			x: 0,
			y: 0
		};
		return {
			ok: true,
			documentRect,
			rect: {
				...documentRect,
				x: documentRect.x - scroll.x,
				y: documentRect.y - scroll.y
			}
		};
	} catch (error) {
		return {
			ok: false,
			code: "box-model-failed",
			message: error instanceof Error ? error.message : String(error)
		};
	}
}
/** Flatten `Accessibility.getFullAXTree` into the semantics the judge consumes. */
function flattenAxTree(nodes) {
	const out = [];
	for (const node of nodes) {
		const focusable = (node.properties ?? []).find((property) => property.name === "focusable");
		out.push({
			nodeId: typeof node.nodeId === "string" ? node.nodeId : "",
			backendNodeId: Number.parseInt(typeof node.nodeId === "string" ? node.nodeId : "", 10) || 0,
			role: typeof node.role?.value === "string" ? node.role.value : "",
			name: typeof node.name?.value === "string" ? node.name.value : "",
			ignored: node.ignored === true,
			keyboardFocusable: focusable?.value?.value === true
		});
	}
	return out;
}
async function accessibilityTree(call, sessionId, timeoutMs) {
	try {
		const result = await call("Accessibility.getFullAXTree", {}, {
			...sessionId === void 0 ? {} : { sessionId },
			...timeoutMs === void 0 ? {} : { timeoutMs }
		});
		if (!Array.isArray(result?.nodes)) return {
			ok: false,
			code: "ax-tree-missing",
			message: "Accessibility.getFullAXTree returned no nodes array"
		};
		return {
			ok: true,
			nodes: flattenAxTree(result.nodes)
		};
	} catch (error) {
		return {
			ok: false,
			code: "ax-tree-failed",
			message: error instanceof Error ? error.message : String(error)
		};
	}
}

//#endregion
//#region src/tab-report.ts
/** Report type the dock card keys on (`obj.type === TAB_REPORT_TYPE`). */
const TAB_REPORT_TYPE = "tab-anchor-report";
/** Hard ceiling: a huge page is TRUNCATED and the reader is told, never trimmed silently. */
const MAX_REPORT_ELEMENTS = 200;
/** Per-capture CDP deadline (plan 约束 §: 单次抓取超时 15s → capture-timeout). */
const TAB_REPORT_TIMEOUT_MS = 15e3;
/** File-name prefix — must not collide with the pick archive (`picks-…`). */
const TAB_REPORT_FILE_PREFIX = "tab-";
/** Domains the report needs, in the order CDP requires them (F10: DOM before anything that reads nodes). */
const REPORT_ENABLE_METHODS = ["DOM.enable", "Accessibility.enable"];
/** Engines that cannot answer a node query; a report from one degrades to URL+title only. */
const DEGRADED_ENGINE = "lightpanda";
var TabReportError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "TabReportError";
		this.code = code;
	}
};
/**
* The capture identity. `frameId` in the JE loop is a content hash of the page
* state; here there is no documentRevision to hash, so the plan's URL+timestamp
* combination is what guarantees two captures of the same page mint different
* anchors. Same page + same second = same scope (findings: accepted trade-off).
*/
function reportScope(pageUrl, capturedAt) {
	return createHash("sha256").update(`${pageUrl}\0${capturedAt}`).digest("hex").slice(0, 32);
}
/**
* Number the interactive candidates of one AX snapshot, in document order.
* Same rules as cdp/marks.ts: ignored nodes are skipped, duplicates dropped by
* node id, the ceiling caps the set, and the cap is REPORTED as `truncated`.
*/
function numberReportNodes(nodes, scope, maxElements = MAX_REPORT_ELEMENTS) {
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	let total = 0;
	for (const node of nodes) {
		if (node.ignored || !isInteractiveRole(node.role)) continue;
		if (node.backendNodeId === 0 || seen.has(node.backendNodeId)) continue;
		seen.add(node.backendNodeId);
		total += 1;
		if (out.length >= maxElements) continue;
		out.push({
			anchor: anchorFor(scope, node.backendNodeId),
			n: out.length + 1,
			role: node.role,
			name: node.name,
			...node.hint ? { hint: node.hint } : {},
			backendNodeId: node.backendNodeId
		});
	}
	return {
		elements: out,
		total,
		truncated: total > maxElements
	};
}
/**
* Open a SHORT-LIVED browser-level session, attach the one target, and read its
* accessibility tree. This does NOT touch the resident cast worker: a second
* CDP client on the same browser endpoint is normal (that is how the tools and
* the screencast already coexist). The meta (url/title) comes from a single
* `Runtime.evaluate` so the report is stamped at the SAME instant as its
* elements, not from a possibly-stale spaces row.
*/
async function defaultFetchAx(input, deps = {}) {
	if (input.engine === DEGRADED_ENGINE) return {
		pageUrl: input.urlHint ?? "",
		pageTitle: input.titleHint ?? "",
		nodes: [],
		degraded: true
	};
	const session = new CdpSession({
		url: input.wsUrl,
		commandTimeoutMs: TAB_REPORT_TIMEOUT_MS,
		...deps.createSocket ? { createSocket: deps.createSocket } : {}
	});
	await session.connect();
	try {
		const attached = await session.call("Target.attachToTarget", {
			targetId: input.targetId,
			flatten: true
		});
		const sessionId = typeof attached?.sessionId === "string" ? attached.sessionId : "";
		if (sessionId === "") throw new TabReportError("invalid-target", `no CDP session resolved for target ${input.targetId}`);
		for (const method of REPORT_ENABLE_METHODS) await session.call(method, {}, {
			sessionId,
			timeoutMs: TAB_REPORT_TIMEOUT_MS
		}).catch(() => {});
		const call = (method, params, options) => session.call(method, params, {
			sessionId: options?.sessionId ?? sessionId,
			timeoutMs: options?.timeoutMs ?? TAB_REPORT_TIMEOUT_MS
		});
		const value = (await call("Runtime.evaluate", {
			expression: "({href: location.href, title: document.title})",
			returnByValue: true
		}))?.result?.value ?? {};
		const pageUrl = typeof value.href === "string" ? value.href : input.urlHint ?? "";
		const pageTitle = typeof value.title === "string" ? value.title : input.titleHint ?? "";
		const tree = await accessibilityTree(call, sessionId, TAB_REPORT_TIMEOUT_MS);
		if (!tree.ok) return {
			pageUrl,
			pageTitle,
			nodes: [],
			degraded: false
		};
		return {
			pageUrl,
			pageTitle,
			nodes: tree.nodes,
			degraded: false
		};
	} finally {
		session.close();
	}
}
/**
* Build one tab-anchor report. Pure beyond the AX read: scope + numbering are
* `reportScope` / `numberReportNodes`, both already unit-testable in isolation.
*/
async function captureTabReport(input, deps = {}) {
	const capturedAt = deps.now?.() ?? Date.now();
	const snapshot$1 = await (deps.fetchAx ?? defaultFetchAx)(input, deps);
	const scope = reportScope(snapshot$1.pageUrl, capturedAt);
	const numbered = numberReportNodes(snapshot$1.nodes, scope, deps.maxElements ?? MAX_REPORT_ELEMENTS);
	return {
		type: TAB_REPORT_TYPE,
		cdpEndpoint: input.wsUrl,
		targetId: input.targetId,
		pageUrl: snapshot$1.pageUrl,
		pageTitle: snapshot$1.pageTitle,
		frameId: scope,
		capturedAt,
		elements: numbered.elements,
		truncated: numbered.truncated,
		...snapshot$1.degraded ? { degraded: "lightpanda" } : {}
	};
}

//#endregion
//#region src/cast/fallback-tab-report.ts
/** Sentinel the ego heredoc prints; carries the snapshot JSON. */
const AX_SENTINEL = "@@BCDP_AX@@";
/** Hard cap on candidates collected in one pass (DOM scan is O(n)). */
const MAX_COLLECTED = 400;
/**
* The in-page collector, shared byte-for-byte by the ego heredoc and the Tabbit
* Playwright snippet. Deliberately framework-agnostic DOM: interactive tags plus
* explicit ARIA roles, first 400 in document order, whitespace collapsed, name
* capped at 120 chars.
*
* Unnamed controls are KEPT. The old rule here was "a report of unnamed buttons
* helps nobody" — true of a report that only carried names, but the fix is to
* give them something to be called, not to drop them: an icon-only button is
* the only way to reach half the actions in a modern admin UI, and dropping it
* left the agent with a tree that simply did not mention the button it could
* see. Each unnamed node now carries a `hint` built from the same four
* segments as the ego-linux renderer (icon → img → identity → context), so the
* two read surfaces describe the same control the same way.
*/
const COLLECT_FN_SOURCE = `() => {
  const sel = 'a[href],button,input,select,textarea,[role],[contenteditable="true"],[onclick],[tabindex]'
  const out = []
  const seen = new Set()
  const squash = (v, n) => { const s = String(v == null ? '' : v).replace(/\\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
  const generated = (v) => { const s = String(v).trim(); return s.length < 4 || /^(?:el|node|root)?[-_]?\\d+\$/i.test(s) }
  const iconOf = (el) => {
    const own = el.getAttribute('data-icon')
    if (own) return own
    const ownClass = /(?:^|\\s)(?:lucide|fa|fas|far|fab|icon)-([^\\s]+)/.exec(String(el.className || ''))
    if (ownClass) return ownClass[1]
    const use = el.querySelector('svg use')
    if (use) { const href = use.getAttribute('href') || use.getAttribute('xlink:href') || ''; const at = href.indexOf('#'); if (at >= 0 && href.length > at + 1) return href.slice(at + 1) }
    const svg = el.querySelector('svg[id]')
    if (svg) return svg.getAttribute('id')
    const marked = el.querySelector('[data-icon]')
    if (marked) return marked.getAttribute('data-icon')
    const cls = el.querySelector('[class]')
    if (cls) { const m = /(?:^|\\s)(?:lucide|fa|fas|far|fab|icon)-([^\\s]+)/.exec(String(cls.className || '')); if (m) return m[1] }
    return ''
  }
  const imgOf = (el) => { const img = el.querySelector('img[src]'); if (!img) return ''; const src = String(img.getAttribute('src') || '').split(/[?#]/)[0]; const file = src.split('/').pop() || ''; return file.replace(/\\.[a-z0-9]+\$/i, '') }
  const identityOf = (el) => { for (const attr of ['data-testid', 'data-test', 'name', 'id']) { const v = el.getAttribute(attr); if (v && !generated(v)) return attr + ':' + String(v).trim() } return '' }
  const contextOf = (el) => { const holder = el.closest('tr,li,article'); if (!holder) return ''; return squash(holder.innerText || holder.textContent || '', 60) }
  const hintFor = (el) => {
    const parts = []
    const icon = iconOf(el)
    if (icon) parts.push('icon:' + icon)
    const img = imgOf(el)
    if (img) parts.push('img:' + img)
    const identity = identityOf(el)
    if (identity) parts.push(identity)
    const context = contextOf(el)
    if (context) parts.push('in:' + context)
    return squash(parts.join('; '), 80)
  }
  for (const el of document.querySelectorAll(sel)) {
    if (out.length >= ${MAX_COLLECTED}) break\n    if (seen.has(el)) continue\n    seen.add(el)\n    const role = String(el.getAttribute('role') || el.tagName.toLowerCase()).slice(0, 40)\n    const raw = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.innerText || el.value || ''\n    const name = String(raw).replace(/\\s+/g, ' ').trim().slice(0, 120)\n    const hint = name === '' ? hintFor(el) : ''\n    if (name === '' && hint === '') continue\n    out.push({ role: role, name: name, hint: hint })\n  }\n  return out\n}`;
/** Embed a value as a JS literal (U+2028/2029 are syntax errors in a heredoc). */
const js = (v) => JSON.stringify(v).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
/**
* ego heredoc: activate the agent's task space, read the CURRENT tab's url/title
* plus the in-page candidates, and print one sentinel line. Errors are reported
* through the sentinel (an `ok:false` line) so the host can distinguish "route
* unavailable" from "page returned nothing".
*/
function buildEgoAxScript(spaceJson) {
	return `try {\n  await taskSpaces.useOrCreate(${spaceJson})\n  const __tab = await browser.currentTab()\n  const __info = await page.info()\n  const __nodes = await page.evaluate(${COLLECT_FN_SOURCE})\n  console.log(${js(AX_SENTINEL)} + JSON.stringify({ ok: true, url: __info.url || '', title: __info.title || '', targetId: __tab.targetId || '', nodes: Array.isArray(__nodes) ? __nodes : [] }))\n} catch (__err) {\n  console.log(${js(AX_SENTINEL)} + JSON.stringify({ ok: false, error: String((__err && __err.message) || __err) }))\n}\n`;
}
/**
* Tabbit Playwright snippet. `page.evaluate` sees the same DOM the CLI's own
* observe tool would; the receipt carries only plain JSON so nothing is
* demoted to a resource.
*/
function buildTabbitAxSnippet() {
	return [`const __nodes = await page.evaluate(${COLLECT_FN_SOURCE});`, `return {url: page.url(), title: await page.title(), nodes: __nodes};`].join("\n");
}
/** Parse the newest sentinel line; null when the script never reached it. */
function parseAxSentinel(stdout) {
	const lines = stdout.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const idx = lines[i].indexOf(AX_SENTINEL);
		if (idx === -1) continue;
		const payload = lines[i].slice(idx + 11).trim();
		if (payload === "") continue;
		try {
			const parsed = JSON.parse(payload);
			if (parsed === null || typeof parsed !== "object") return null;
			const nodes = Array.isArray(parsed.nodes) ? parsed.nodes.map((n) => {
				const rec = n ?? {};
				const hint = typeof rec.hint === "string" ? rec.hint : "";
				return {
					role: typeof rec.role === "string" ? rec.role : "",
					name: typeof rec.name === "string" ? rec.name : "",
					...hint ? { hint } : {}
				};
			}).filter((n) => n.name !== "" || n.hint !== void 0) : [];
			return {
				ok: parsed.ok === true,
				...typeof parsed.url === "string" ? { url: parsed.url } : {},
				...typeof parsed.title === "string" ? { title: parsed.title } : {},
				...typeof parsed.targetId === "string" ? { targetId: parsed.targetId } : {},
				...typeof parsed.error === "string" ? { error: parsed.error } : {},
				nodes
			};
		} catch {
			return null;
		}
	}
	return null;
}
/**
* Turn one collected snapshot into a TabAnchorReport. Numbering, anchors and the
* truncation flag all come from the CDP path's own helpers so both routes agree.
*/
function composeFallbackReport(input) {
	const capturedAt = input.now ?? Date.now();
	const pageUrl = input.snapshot.url || "";
	const frameId = reportScope(pageUrl, capturedAt);
	const numbered = numberReportNodes(input.snapshot.nodes.map((n, i) => ({
		nodeId: String(i + 1),
		backendNodeId: i + 1,
		role: n.role || "generic",
		name: n.name,
		...n.hint ? { hint: n.hint } : {},
		ignored: false,
		keyboardFocusable: false
	})), frameId, input.maxElements ?? MAX_REPORT_ELEMENTS);
	return {
		type: TAB_REPORT_TYPE,
		cdpEndpoint: input.route,
		targetId: input.snapshot.targetId || input.targetId,
		pageUrl,
		pageTitle: input.snapshot.title || "",
		frameId,
		capturedAt,
		elements: numbered.elements,
		truncated: numbered.truncated,
		source: input.route,
		...input.degraded ? { degraded: input.degraded } : {}
	};
}

//#endregion
//#region src/config.ts
(() => {
	try {
		const proto = Object.getPrototypeOf(z.boolean());
		if (proto && typeof proto.volatile !== "function") proto.volatile = function() {
			return this;
		};
	} catch {}
})();
const backend = z.union([
	"auto",
	"cdp",
	"ffmpeg"
]);
const profile = z.union([
	"low",
	"balanced",
	"high"
]);
const cdpMode = z.union([
	"auto",
	"local",
	"remote"
]);
const toolInjection = z.union(["lazy", "always"]);
const tabTracking = z.union(["active", "all"]);
const DEFAULT_SPACE = "default";
const AUTO_SPACE_SENTINEL = ":auto";
const encoder = z.union([
	"auto",
	"software",
	"h264_mf",
	"h264_nvenc",
	"h264_qsv",
	"h264_amf",
	"h264_videotoolbox",
	"h264_vaapi"
]);
const Config$1 = z.object({
	isolateSpaces: z.boolean().description("Space isolation: false = persistent profile (keep logins across restarts); true = isolated sandbox.").volatile(),
	defaultSpace: z.string().description("Task space used when an bcdp_* call omits `space`. Default `:auto` = derive a per-session space `dsh-agent-<sessionId8>`, so concurrent sessions never share or hijack each other's browsing context. Set a fixed name (e.g. `default`) to reuse ONE shared slot across sessions — pass `space: \"default\"` on a single call for the same effect. Note this only names spaces; whether the browser profile itself persists is controlled by isolateSpaces.").volatile(),
	idleTimeoutMin: z.number().min(0).max(1440).step(1).description("Auto-stop the backing browser after N minutes without an bcdp_* call (0 = off). Relaunches on demand at the next call.").volatile(),
	chromePath: z.string().description("Path to Chrome/Chromium. Empty = auto-detect.").volatile(),
	captureBackend: backend.description("Capture backend: auto, cdp, or ffmpeg.").volatile(),
	multiSessionWatch: z.boolean().description("Watch panel follows the tab the CURRENT session last drove (recommended; concurrent sessions each see their own page). Turn off to restore the pre-1.14 behavior where every panel follows the browser foreground tab.").volatile(),
	streamProfile: profile.description("Capture quality profile.").volatile(),
	cdpFps: z.number().min(5).max(30).step(1).description("CDP preview FPS.").volatile(),
	cdpQuality: z.number().min(1).max(100).step(1).description("CDP JPEG quality.").volatile(),
	cdpMaxWidth: z.number().min(320).max(1920).step(40).description("CDP frame max width.").volatile(),
	cdpBackstopIntervalMs: z.number().min(1e3).max(1e4).step(100).description("CDP stalled-stream recovery interval (ms): restarts the screencast by default; only used as the screenshot cadence when cdpBackstopScreenshot is on.").volatile(),
	cdpBackstopScreenshot: z.boolean().default(false).description("CDP stalled-stream recovery: false (default) restarts the stalled screencast, no screenshot; true = legacy periodic Page.captureScreenshot backstop, which makes the observed page flash on some Chromium/GPU builds (issue #59).").volatile(),
	tabTracking: tabTracking.description("Watch-panel tab tracking: active = capture only the browser-active tab; all = capture every tab in the space (each gets its own picture, the active one is outlined green). CLI/Tabbit routes only.").volatile(),
	viewportWidth: z.number().min(0).max(3840).step(10).description("Fixed CSS viewport width for agent pages (e.g. 1440). 0 = use the browser window size.").volatile(),
	viewportHeight: z.number().min(0).max(2160).step(10).description("Fixed CSS viewport height for agent pages (e.g. 900). 0 = use the browser window size.").volatile(),
	deviceScaleFactor: z.number().min(0).max(4).step(.25).description("Device pixel ratio for the fixed viewport. 0 = the browser default.").volatile(),
	ffmpegFps: z.number().min(5).max(30).step(1).description("FFmpeg video FPS.").volatile(),
	ffmpegMaxWidth: z.number().min(320).max(1920).step(40).description("FFmpeg video max width.").volatile(),
	ffmpegBitrateKbps: z.number().min(500).max(2e4).step(250).description("FFmpeg target video bitrate in kbps.").volatile(),
	ffmpegEncoder: encoder.description("FFmpeg H.264 encoder.").volatile(),
	ffmpegPath: z.string().description("Custom FFmpeg path. Empty = detect PATH or managed install.").volatile(),
	githubMirror: z.string().description("HTTPS base replacing https://github.com for managed downloads.").volatile(),
	runtimeArgs: z.string().description("Extra args appended to the vendored runtime argv. Takes effect on the next bcdp_* call.").volatile(),
	chromeArgs: z.string().description("Extra args appended to the Chrome launch argv. Takes effect on the next browser cold start (the browser is a singleton).").volatile(),
	browserProxy: z.string().description("HTTP proxy for the managed browser as host:port or http://host:port. Bridged to EGO_LINUX_PROXY (also installs a loopback/private-range bypass list). Empty = direct. Takes effect on the next browser cold start.").volatile(),
	proxyGroup: z.array(z.string()).default([]).description("Ordered proxy candidates as host:port or http://host:port. Probed in order; the first one that can reach the endpoint the engine needs wins. Empty = direct.").volatile(),
	proxyMode: z.union([
		"auto",
		"proxy",
		"direct"
	]).default("auto").description("auto = use proxyGroup when a candidate works, else degrade to direct with a warning; proxy = require a candidate (fail loudly when none works); direct = never use a proxy.").volatile(),
	proxyProbeTimeoutMs: z.number().default(3e3).description("Per-endpoint probe timeout in ms (two endpoints are probed per candidate).").volatile(),
	links: z.array(z.union([
		z.object({
			kind: z.string(),
			id: z.string(),
			label: z.string(),
			windows: z.array(z.string()).default([]).description("Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind."),
			endpoint: z.string(),
			enabled: z.boolean(),
			note: z.string(),
			probeStatus: z.union([
				"unknown",
				"ok",
				"error"
			]),
			probeLatencyMs: z.number(),
			probeError: z.string(),
			probeCode: z.string(),
			probeAt: z.number(),
			probeEngine: z.union([
				"chrome",
				"lightpanda",
				"tabbit",
				"obscura",
				"moli",
				"unknown"
			])
		}),
		z.object({
			kind: z.string(),
			id: z.string(),
			label: z.string(),
			windows: z.array(z.string()).default([]).description("Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind."),
			cliPath: z.string(),
			useSdkPath: z.boolean().description("Deprecated: ALWAYS treated as true since v1.7.1-rc.5 — the native ego CLI has no taskSpaces facade, so without the bundled harness every call fails. Kept in the row shape so old profiles still validate; a stored false is healed on read."),
			enabled: z.boolean(),
			note: z.string(),
			probeStatus: z.union([
				"unknown",
				"ok",
				"error"
			]),
			probeLatencyMs: z.number(),
			probeError: z.string(),
			probeCode: z.string(),
			probeAt: z.number(),
			probeEngine: z.union([
				"chrome",
				"lightpanda",
				"tabbit",
				"obscura",
				"moli",
				"unknown"
			])
		}),
		z.object({
			kind: z.string(),
			id: z.string(),
			label: z.string(),
			windows: z.array(z.string()).default([]).description("Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind."),
			servePath: z.string(),
			enabled: z.boolean(),
			note: z.string(),
			probeStatus: z.union([
				"unknown",
				"ok",
				"error"
			]),
			probeLatencyMs: z.number(),
			probeError: z.string(),
			probeCode: z.string(),
			probeAt: z.number(),
			probeEngine: z.union([
				"chrome",
				"lightpanda",
				"tabbit",
				"obscura",
				"moli",
				"unknown"
			])
		}),
		z.object({
			kind: z.string(),
			id: z.string(),
			label: z.string(),
			servePath: z.string(),
			storageDir: z.string(),
			windows: z.array(z.string()).default([]).description("Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind."),
			stealth: z.boolean(),
			enabled: z.boolean(),
			note: z.string(),
			probeStatus: z.union([
				"unknown",
				"ok",
				"error"
			]),
			probeLatencyMs: z.number(),
			probeError: z.string(),
			probeCode: z.string(),
			probeAt: z.number(),
			probeEngine: z.union([
				"chrome",
				"lightpanda",
				"tabbit",
				"obscura",
				"moli",
				"unknown"
			])
		}),
		z.object({
			kind: z.string(),
			id: z.string(),
			label: z.string(),
			servePath: z.string(),
			storageDir: z.string(),
			windows: z.array(z.string()).default([]).description("Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind."),
			layout: z.union([
				"mock",
				"lazy",
				"realtime"
			]),
			enabled: z.boolean(),
			note: z.string(),
			probeStatus: z.union([
				"unknown",
				"ok",
				"error"
			]),
			probeLatencyMs: z.number(),
			probeError: z.string(),
			probeCode: z.string(),
			probeAt: z.number(),
			probeEngine: z.union([
				"chrome",
				"lightpanda",
				"tabbit",
				"obscura",
				"moli",
				"unknown"
			])
		})
	])).description("Ordered connection sequence: CDP endpoints and (at most one) local ego CLI link. The ACTIVATED entry receives every bcdp_* call; if the activation points at a disabled or removed entry, the FIRST enabled link in this order takes over (logged and shown by bcdp_doctor). Order IS the priority order.").volatile(),
	activeTargetId: z.string().description("Id of the activated entry in links. Empty = nothing activated (no silent adoption). A disabled/removed entry here falls back to the first enabled link in order.").volatile(),
	activeTargetIdHeaded: z.string().description("Id of the entry the HEADED reservation names. Empty = derived from the legacy activeTargetId alias. Shown by bcdp_doctor as activation: split|legacy.").volatile(),
	activeTargetIdHeadless: z.string().description("Id of the entry the HEADLESS reservation names. Empty = derived from the legacy activeTargetId alias. Shown by bcdp_doctor as activation: split|legacy.").volatile(),
	cdpMode: cdpMode.description("auto = use the activated target and never start a local browser silently; remote = only ever connect to the activated target; local = always use local browser control.").volatile(),
	cdpProbeTimeoutMs: z.number().min(200).max(3e4).step(100).description("Timeout for one CDP endpoint probe (http endpoints answer /json/version)."),
	cursorHud: z.boolean().description("Draw the agent cursor HUD into screenshots."),
	cursorName: z.string().description("Name label shown in the cursor HUD."),
	allowLocalFallback: z.boolean().description("auto mode may fall back to launching a local browser when the activated target is unreachable. Off by default: the fallback must be explicit.").volatile(),
	legacyEgoToolNames: z.boolean().description("ALSO register the tools under their old ego_* names for scripts written before the bcdp_* rename. Off by default; mutually exclusive with installing the upstream ego-browser plugin (same tool names)."),
	toolInjection: toolInjection.default("lazy").description("lazy = keep only bcdp_help resident (it is the unlock entry: the rest are injected after the first bcdp_* activity, and the idle reaper seals them back); always = register every allowed tool at mount (the historical behaviour).").volatile(),
	toolBrowse: z.boolean().default(true).description("Basic browsing tiers — act + observe + wait (19 tools: space / navigate / click / fill / key / hover / scroll / select / check / drag / tab / help / doctor / screenshot / page_info / read_element / js / snapshot / wait). Internally released in three waves. Off = sealed: removed from the model tool list.").volatile(),
	toolExtended: z.boolean().default(true).description("Extended tiers — power + session (8 tools: raw CDP / http / upload / download / dialog / captcha / auth_flush / login_import). Off = sealed even after browser activity.").volatile(),
	toolEscape: z.boolean().default(true).description("Escape-hatch tier (1 tool: script — run an arbitrary heredoc with page/browser/taskSpaces/fetch/cdp preloaded; verbatim:true reproduces the old bare-heredoc cli behaviour). Sealed until browser activity like every other non-core tier: call bcdp_help first, then it appears. Off = sealed.").volatile(),
	toolJudge: z.boolean().default(true).description("Judgement tier (5 bcdp_jev_* tools). On still requires a JEV or Laya key: without one they can only answer \"not configured\", so they stay sealed anyway.").volatile(),
	subagentAllow: z.array(z.string()).default([]).description("Tools (or the surface name `browser`) a SUBAGENT may see. Empty (default) = no bcdp_* tool is injected for subagents — not even the bcdp_help entry, because the entry is the switch that drags all 37 tools back into the context.").volatile(),
	sessionScopedPulse: z.boolean().default(true).description("DEPRECATED / always on: lazy unlock is per-session by construction now (the visibility decision runs per agent step). Kept only so old YAML still parses; the only place it still matters is a host without `when` support, where isolation degrades to instance level (doctor shows mode=legacy).").volatile(),
	localHeadless: z.union([
		z.const("auto"),
		z.const("headless"),
		z.const("headed"),
		z.boolean()
	]).default("auto").description("Launch shape of the locally launched browser. auto (default) = follow the platform: headed on Windows/macOS, headless on Linux without DISPLAY/WAYLAND_DISPLAY; on a human step (bcdp_wait_for_human / bcdp_space op=handoff) auto can promote the window when autoHeadedOnHuman is on. headless = always headless. headed = always visible. Windows headless falls back to software rendering, so the watch panel drops to roughly 1 fps while screenshots / read / click stay unaffected; for a fully silent browser prefer an obscura / lightpanda target.").volatile(),
	headlessShell: z.boolean().default(false).description("Headless form only: prefer chrome-headless-shell (Chrome's own no-UI kernel) over the auto-detected desktop Chrome. Same CDP, same engines, no window — and unlike the desktop binary under --headless=new it renders with the real compositor, so screenshots are not software-rendered. Ignored when the launch shape is headed; a user-set EGO_LINUX_CHROME or chromePath still wins. Install it with `puppeteer browsers install chrome-headless-shell` (Windows also probes the chrome-headless-shell folder under LOCALAPPDATA; every platform probes PATH). Falls back to desktop Chrome when the kernel is absent.").volatile(),
	prewarmFirst: z.boolean().default(false).description("Opt-in and OFF by default: warm the first locally launchable instance in the background at the first tool unlock, so the first page action does not pay the cold start. Never blocks a call. Skipped when localLaunchPolicy=manual, when the current form has no locally launchable channel, or when that instance is already running (ready, no second spawn). Leave off to attach first and start only when a real page call needs the page.").volatile(),
	mockKeychain: z.boolean().default(false).description("Diagnostic, darwin only: launch Chrome with --use-mock-keychain so its cookie jar uses the test keychain instead of the login keychain (issue #93, Chrome 156 leaving Default/Cookies empty). Weakens the at-rest encryption strength, so it stays off unless a cookie problem needs reproducing. ORed with the EGO_LINUX_USE_MOCK_KEYCHAIN environment variable: either one turns it on.").volatile(),
	autoHeadedOnHuman: z.boolean().default(true).description("auto mode only: when a human step is requested (bcdp_wait_for_human or bcdp_space op=handoff), promote the managed browser to a visible window first. On (default) = the window appears exactly when someone has to look at it; off = auto never changes the launch shape on its own. No effect when localHeadless is headless/headed.").volatile(),
	localLaunchPolicy: z.union([
		"eager",
		"on-demand",
		"manual"
	]).default("on-demand").description("When the managed local browser (cdpMode=local) is allowed to start. on-demand (default) = only on the first call that really touches a page, so DSH starts with no browser window; eager = at plugin mount, which is the pre-1.13 behaviour and pops a window on every start; manual = only via `/bcdp browser start`. Orthogonal to localHeadless: on-demand + headed is a meaningful combination (clean start, window appears on first page action).").volatile(),
	remoteEnabled: z.boolean().description("Master switch for REMOTE attach. Off = the configured target sequence is preserved but inert (nothing probes or connects remotely); flip back on any time. Does not affect cdpMode=local.").volatile(),
	allowProbeColdStart: z.boolean().description("Allow the ego-cli readiness probe to cold-start the backing browser. Off (default): the probe never launches the browser — when --status cannot prove the browser is already up, the heredoc round-trip is skipped and the browser starts on the first real bcdp_* call instead (no browser window at plugin startup). On: the probe verifies the SDK harness up front, which may launch the browser.").volatile(),
	cliFramePollEnabled: z.boolean().default(true).description("Degraded watch-panel frame source for the local ego-cli link: with no CDP screencast available, capture one viewport screenshot every 3s through the CLI channel and serve it to the panel. On (default): the poller runs ONLY while a watch panel is connected and the browser is alive — it never cold-starts an exited browser, and it stops itself after repeated capture failures. Off: the panel keeps its placeholder and no screenshot subprocess is spawned. Hot-applies without reloading the plugin.").volatile(),
	localUserDataDir: z.string().description("Profile dir for the locally launched browser. Empty = managed dir; never point at your daily Chrome profile.").volatile(),
	lightpandaArgs: z.string().description("Extra args appended to a managed `lightpanda serve` argv. --host/--port are managed and cannot be overridden.").volatile(),
	obscuraArgs: z.string().description("Extra args appended to a managed `obscura serve` argv. --host/--port/--workers/--ready-file are managed and cannot be overridden.").volatile(),
	obscuraFontDir: z.string().default("auto").description("Font directories for the managed `obscura serve` (its --font-dir, repeatable). auto (default) = the platform system font dirs that exist, which is what stops CJK screenshots from rendering as tofu; off = pass none (pre-1.24.0 behaviour); an absolute path = that directory verbatim. A --font-dir already present in obscuraArgs always wins.").volatile(),
	moliArgs: z.string().description("Extra args appended to a managed `moli serve` argv. --host/--port/--profile-dir/--cookie-jar/--screencast-interval-ms are managed and cannot be overridden.").volatile(),
	moliLayout: z.union([
		"mock",
		"lazy",
		"realtime"
	]).default("mock").description("Layout for the managed `moli serve`. mock (default) = deterministic compatibility geometry with zero layout/paint, so screenshot / screencast / coordinate input are reported unsupported; lazy = on-demand layout; realtime = keep layout live. Only lazy/realtime make Moli a pixel-capable engine.").volatile(),
	castFpsCap: z.number().min(0).max(60).step(1),
	screencastQuality: z.number().min(1).max(100).step(1),
	screencastMaxWidth: z.number().min(320).max(1920).step(40),
	backstopIntervalMs: z.number().min(200).max(1e4).step(100),
	jevUrl: z.string().description("JEV judge base URL, no path. Leave EMPTY: JEV cannot currently be registered, so the hop would only ever be skipped. Add it (and jev to the hop order) when registration opens.").volatile(),
	jevKey: z.string().description("Bearer key for the JEV judge. Empty = the jev hop is skipped (never sent, so no 401 round trip).").volatile(),
	jevModel: z.string().description("Model name sent in the request body.").volatile(),
	layaUrl: z.string().description("Laya judge base URL. The sidecar serves 8000; 7789 is a different tool and will not answer.").volatile(),
	layaKey: z.string().description("Bearer key for the Laya judge. REQUIRED: laya-api has no anonymous branch, so a keyless call is a guaranteed 401.").volatile(),
	layaModel: z.string().description("Model name sent to the Laya judge.").volatile(),
	judgePrefer: z.string().description("Judgement hop order, comma separated. Defaults to \"laya,rule\" because JEV cannot currently be registered. Unknown names are dropped; the terminal refusal hop cannot be removed.").volatile(),
	jevChunkSize: z.number().min(1).max(255).step(1).description("Candidate ceiling per judgement round. Bound to the probability threshold bucket, so raising it also tightens the gate.").volatile(),
	jevMaxImageBytes: z.number().min(0).step(1024).description("Frame byte budget. 0 = unbounded, which is the measured default: a full-page JPEG was 137 KiB, so chunking for bytes alone slices static pages for nothing.").volatile(),
	jevHistoryLimit: z.number().min(0).max(20).step(1).description("How many recent steps the judge is shown. Recency beats completeness in a loop.").volatile(),
	jevArchiveImage: z.boolean().description("Embed the base64 screenshot in the archived Laya bundle. Off by default: a bundle that always carries hundreds of KiB is a bundle nobody keeps.").volatile(),
	jevEvaluate: z.boolean().description("After every action, ask the judge whether the step actually advanced: inprogress / done / fail. inprogress continues silently; done is checked against successCriteria; fail hands back to the model for recovery (reload, re-capture, ...). Costs one judgement call per action.").volatile(),
	jevStepBudget: z.number().min(1).max(200).step(1).description("Judgement rounds allowed in one bcdp_jev_run before it stops as exhausted.").volatile(),
	jevWallMs: z.number().min(1e3).max(36e5).step(1e3).description("Wall-clock ceiling for one bcdp_jev_run, in ms.").volatile()
});
/** True when the value is a live volatile reference rather than plain data. */
function isVolatileRef(value) {
	return typeof value === "object" && value !== null && typeof value.get === "function";
}
/**
* Shallow-copy a raw config entry, replacing every live volatile reference
* with its current snapshot. 0.1.7 delivers volatile-only changes as ref
* updates (no plugin remount), so every read path must deref before the
* plain-value `typeof` gates in `resolveConfig` can see real data.
*/
function derefVolatileConfig(config) {
	const out = {};
	for (const [key, value] of Object.entries(config)) out[key] = isVolatileRef(value) ? value.get() : value;
	return out;
}
/**
* Flags the user must NOT put in `runtimeArgs`: these runtime subcommands
* exit before the heredoc runs (--status/--stop/--help/...) or steal the
* browser window (--open), so appending them would break every bcdp_* tool.
* `--headless` is managed by EGO_LINUX_HEADLESS; `--sdk-path` is allowed.
*/
const EGO_CLI_BLOCKED = new Set([
	"--status",
	"--stop",
	"--open",
	"--spaces",
	"--spaces-daemon",
	"--prune-spaces",
	"--import-chrome-profile",
	"--install-desktop-entry",
	"--help",
	"-h"
]);
/**
* Flags the user must NOT put in `chromeArgs`: these are managed by the
* launcher / EGO_LINUX_PROXY and overriding them would break CDP control,
* profile isolation, or the proxy bypass list. `--proxy-server` should go
* through EGO_LINUX_PROXY (which also sets the bypass list).
*/
const CHROME_BLOCKED = new Set([
	"--user-data-dir",
	"--remote-debugging-port",
	"--remote-allow-origins",
	"--headless",
	"--no-startup-window",
	"--proxy-server",
	"--proxy-bypass-list"
]);
/**
* Shell-like tokenizer for user-supplied arg strings. Handles single/double
* quotes and backslash escapes; bare whitespace separates tokens. Returns []
* for empty/whitespace-only input. Used for both `runtimeArgs` and `chromeArgs`
* (mirrored in runtime/ego-linux/src/chrome.mjs for the Chrome side, since the
* runtime must not import from src/).
*/
function tokenizeArgs(input) {
	if (typeof input !== "string") return [];
	const out = [];
	let cur = "";
	let i = 0;
	let quote = null;
	while (i < input.length) {
		const c = input[i];
		if (quote) {
			if (c === "\\") {
				const next = input[i + 1];
				if (next !== void 0) {
					cur += next;
					i += 2;
					continue;
				}
			} else if (c === quote) {
				quote = null;
				i += 1;
				continue;
			}
			cur += c;
			i += 1;
			continue;
		}
		if (c === "\"" || c === "'") {
			quote = c;
			i += 1;
			continue;
		}
		if (c === "\\") {
			const next = input[i + 1];
			if (next !== void 0) {
				cur += next;
				i += 2;
				continue;
			}
			i += 1;
			continue;
		}
		if (c === " " || c === "	" || c === "\n" || c === "\r") {
			if (cur !== "") {
				out.push(cur);
				cur = "";
			}
			i += 1;
			continue;
		}
		cur += c;
		i += 1;
	}
	if (cur !== "") out.push(cur);
	return out;
}
/**
* Split a raw arg string into tokens, dropping any token (and, for `--flag
* value` pairs, its value) that appears in `blocked`. A "blocked" token with a
* `=` attached (e.g. `--headless=new`) is also dropped. Returns the surviving
* tokens. Exposed for tests and for the runtime to mirror.
*/
function filterArgs(raw, blocked) {
	const tokens = tokenizeArgs(raw);
	const kept = [];
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i];
		const key = tok.includes("=") ? tok.slice(0, tok.indexOf("=")) : tok;
		if (blocked.has(key)) {
			if (!tok.includes("=") && i + 1 < tokens.length && !tokens[i + 1].startsWith("-")) i += 1;
			continue;
		}
		kept.push(tok);
	}
	return kept;
}
const finiteIn = (value, min, max) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
function oneOf(value, values, fallback) {
	return typeof value === "string" && values.includes(value) ? value : fallback;
}
/**
* A non-string (undefined, null, a number from a hand-edited row) becomes ''.
*
* Trimmed as well, because these values come from a settings panel that a user
* pastes URLs into, and `" http://…"` is a URL that fails to parse while looking
* perfectly fine in the field.
*/
const trimmed = (value) => typeof value === "string" ? value.trim() : "";
/**
* Pick out the judge-facing settings.
*
* `prefer` is passed through UNFILTERED on purpose, matching how `runtimeArgs`
* is handled: a saved preference is stored raw and filtered at the call site, so
* a later change to the legal hop list cannot retroactively mangle what the user
* typed. The filtering (and the rule that the terminal refusal hop cannot be
* removed) lives in `src/jev/client.ts`, where it is unit-tested.
*/
function judgeSettingsOf(config) {
	return {
		jevUrl: config.jevUrl,
		jevKey: config.jevKey,
		jevModel: config.jevModel,
		layaUrl: config.layaUrl,
		layaKey: config.layaKey,
		layaModel: config.layaModel,
		prefer: config.judgePrefer,
		chunkSize: config.jevChunkSize,
		maxImageBytes: config.jevMaxImageBytes,
		historyLimit: config.jevHistoryLimit,
		archiveImage: config.jevArchiveImage,
		evaluate: config.jevEvaluate,
		stepBudget: config.jevStepBudget,
		wallMs: config.jevWallMs
	};
}
/**
* 分级开关的默认极性 = 开放。只有显式的假值才是封印：`undefined`（用户从没碰
* 过表单）与手改 YAML 写出的 `'false'` / `0` 都得认，否则一个空字段就会把
* 14 个工具静默封掉。prime-memory 的 `v.toolRoom !== false` 同式，只是这里把
* 手改形状一并接住。
*/
const tierOpenByDefault = (value) => !(value === false || value === "false" || value === 0);
/** 显式假值（同 `tierOpenByDefault` 的档位判据，只是这里只问 false）。 */
const explicitFalse = (value) => value === false || value === "false" || value === 0;
/**
* Issue #22 M-B: is a headless launch the only sane default here?
*
* A Linux box with neither `DISPLAY` nor `WAYLAND_DISPLAY` has no desktop to
* draw a window on, so a headed Chromium exits immediately ("Missing X server
* or $DISPLAY"). Defaulting to headless is the dependency-free fix; the
* historical virtual-display-server route was rolled back as a Windows
* cold-start regression (CHANGELOG 1.15.2) and must not come back.
*
* ONLY a *missing* default is filled in here: an explicit `localHeadless: false`
* still wins (resolveConfig calls this only when the field is `undefined`).
* win32/darwin always have a desktop session in the shapes DSH runs in, so
* they keep the headed default.
*/
function defaultLocalHeadless(platform = process.platform, env = process.env) {
	if (platform !== "linux") return false;
	const hasDisplay = typeof env.DISPLAY === "string" && env.DISPLAY.trim() !== "";
	const hasWayland = typeof env.WAYLAND_DISPLAY === "string" && env.WAYLAND_DISPLAY.trim() !== "";
	return !hasDisplay && !hasWayland;
}
/**
* 1.22.0 F1 — normalize the raw `localHeadless` value to the three-state shape.
*
* Accepts the legacy boolean (`true` → `'headless'`, `false` → `'headed'`) and
* the hand-edited YAML string spellings (`'true'`/`'false'`), because the
* schema's legacy read-compat path and a hand-written profile patch both reach
* here. Anything unrecognized (including `undefined`) is `'auto'`: the field
* never had a value, so the platform probe decides — that is exactly the
* pre-1.22 semantics for a missing field.
*/
function normalizeHeadlessMode(value) {
	if (value === true || value === "true" || value === 1 || value === "1") return "headless";
	if (value === false || value === "false" || value === 0 || value === "0") return "headed";
	if (value === "headless" || value === "headed" || value === "auto") return value;
	return "auto";
}
/**
* Fold the three-state switch to the boolean every launch path already speaks.
* `auto` is the ONLY value that depends on the platform probe; an explicit
* `headless`/`headed` never does (a user who asked for a window on a display-less
* Linux box gets Chrome's own "Missing X server" error, which is honest).
*/
function headlessModeToBoolean(mode, platform = process.platform, env = process.env) {
	if (mode === "headless") return true;
	if (mode === "headed") return false;
	return defaultLocalHeadless(platform, env);
}
function resolveConfig(config = {}) {
	config = derefVolatileConfig(config);
	const legacyFps = finiteIn(config.castFpsCap, 0, 60) ? config.castFpsCap === 0 ? 20 : Math.max(5, Math.min(30, config.castFpsCap)) : 20;
	const selectedProfile = oneOf(config.streamProfile, [
		"low",
		"balanced",
		"high"
	], "balanced");
	const headlessMode = normalizeHeadlessMode(config.localHeadless);
	const profileDefaults = selectedProfile === "low" ? {
		fps: 15,
		width: 960,
		bitrateKbps: 2e3
	} : selectedProfile === "high" ? {
		fps: 30,
		width: 1600,
		bitrateKbps: 8e3
	} : {
		fps: 20,
		width: 1280,
		bitrateKbps: 4e3
	};
	const resolvedLinks = sanitizeLinks(config.links ?? config.cdpTargets).links.map(normalizeProbeState);
	const legacyTargetId = typeof config.activeTargetId === "string" ? config.activeTargetId : "";
	const headedSlot = typeof config.activeTargetIdHeaded === "string" ? config.activeTargetIdHeaded : "";
	const headlessSlot = typeof config.activeTargetIdHeadless === "string" ? config.activeTargetIdHeadless : "";
	const legacyLink = legacyTargetId === "" ? null : findLink(resolvedLinks, legacyTargetId);
	const legacyForms = legacyLink === null ? [] : formsOfLink(legacyLink);
	const legacyServesHeadless = legacyForms.includes("headless") || legacyForms.includes("headless-shell");
	const activeTargetIdHeaded = headedSlot !== "" ? headedSlot : legacyForms.includes("headed") ? legacyTargetId : "";
	const activeTargetIdHeadless = headlessSlot !== "" ? headlessSlot : legacyServesHeadless ? legacyTargetId : "";
	const activationSource = headedSlot !== "" || headlessSlot !== "" ? "split" : "legacy";
	const activeTargetId = legacyTargetId !== "" ? legacyTargetId : activeTargetIdHeaded !== "" ? activeTargetIdHeaded : activeTargetIdHeadless;
	return {
		chromePath: typeof config.chromePath === "string" ? config.chromePath : "",
		captureBackend: oneOf(config.captureBackend, [
			"auto",
			"cdp",
			"ffmpeg"
		], "auto"),
		multiSessionWatch: typeof config.multiSessionWatch === "boolean" ? config.multiSessionWatch : true,
		streamProfile: selectedProfile,
		cdpFps: finiteIn(config.cdpFps, 5, 30) ? config.cdpFps : legacyFps,
		cdpQuality: finiteIn(config.cdpQuality, 1, 100) ? config.cdpQuality : finiteIn(config.screencastQuality, 1, 100) ? config.screencastQuality : 55,
		cdpMaxWidth: finiteIn(config.cdpMaxWidth, 320, 1920) ? config.cdpMaxWidth : finiteIn(config.screencastMaxWidth, 320, 1920) ? config.screencastMaxWidth : 960,
		cdpBackstopIntervalMs: finiteIn(config.cdpBackstopIntervalMs, 1e3, 1e4) ? config.cdpBackstopIntervalMs : finiteIn(config.backstopIntervalMs, 200, 1e4) ? Math.max(1e3, config.backstopIntervalMs) : 3e3,
		cdpBackstopScreenshot: config.cdpBackstopScreenshot === true,
		tabTracking: config.tabTracking === "all" ? "all" : "active",
		viewportWidth: finiteIn(config.viewportWidth, 0, 3840) ? config.viewportWidth : 0,
		viewportHeight: finiteIn(config.viewportHeight, 0, 2160) ? config.viewportHeight : 0,
		deviceScaleFactor: finiteIn(config.deviceScaleFactor, 0, 4) ? config.deviceScaleFactor : 0,
		ffmpegFps: finiteIn(config.ffmpegFps, 5, 30) ? config.ffmpegFps : profileDefaults.fps,
		ffmpegMaxWidth: finiteIn(config.ffmpegMaxWidth, 320, 1920) ? config.ffmpegMaxWidth : profileDefaults.width,
		ffmpegBitrateKbps: finiteIn(config.ffmpegBitrateKbps, 500, 2e4) ? config.ffmpegBitrateKbps : profileDefaults.bitrateKbps,
		ffmpegEncoder: oneOf(config.ffmpegEncoder, [
			"auto",
			"software",
			"h264_mf",
			"h264_nvenc",
			"h264_qsv",
			"h264_amf",
			"h264_videotoolbox",
			"h264_vaapi"
		], "auto"),
		ffmpegPath: typeof config.ffmpegPath === "string" ? config.ffmpegPath : "",
		githubMirror: typeof config.githubMirror === "string" ? config.githubMirror : "",
		runtimeArgs: typeof config.runtimeArgs === "string" ? config.runtimeArgs : typeof config.egoCliArgs === "string" ? config.egoCliArgs : "",
		chromeArgs: typeof config.chromeArgs === "string" ? config.chromeArgs : "",
		browserProxy: typeof config.browserProxy === "string" ? config.browserProxy.trim() : "",
		proxyGroup: Array.isArray(config.proxyGroup) ? config.proxyGroup.map((raw) => String(raw ?? "").trim()).filter((raw) => raw !== "") : [],
		proxyMode: config.proxyMode === "proxy" || config.proxyMode === "direct" ? config.proxyMode : "auto",
		proxyProbeTimeoutMs: typeof config.proxyProbeTimeoutMs === "number" && Number.isFinite(config.proxyProbeTimeoutMs) && config.proxyProbeTimeoutMs > 0 ? config.proxyProbeTimeoutMs : 3e3,
		isolateSpaces: typeof config.isolateSpaces === "boolean" ? config.isolateSpaces : config.isolateSpaces === "true" || config.isolateSpaces === "1" || config.isolateSpaces === 1,
		defaultSpace: typeof config.defaultSpace === "string" && config.defaultSpace.trim() !== "" ? config.defaultSpace.trim() : AUTO_SPACE_SENTINEL,
		idleTimeoutMin: finiteIn(config.idleTimeoutMin, 0, 1440) ? config.idleTimeoutMin : 0,
		links: sanitizeLinks(config.links ?? config.cdpTargets).links.map(normalizeProbeState),
		activeTargetId,
		activeTargetIdHeaded,
		activeTargetIdHeadless,
		activationSource,
		cdpMode: oneOf(config.cdpMode, [
			"auto",
			"local",
			"remote"
		], "auto"),
		cdpProbeTimeoutMs: finiteIn(config.cdpProbeTimeoutMs, 200, 3e4) ? config.cdpProbeTimeoutMs : 3e3,
		cursorHud: config.cursorHud === void 0 ? true : Boolean(config.cursorHud),
		cursorName: typeof config.cursorName === "string" && config.cursorName.trim() !== "" ? config.cursorName : "DeepSeek",
		allowLocalFallback: config.allowLocalFallback === void 0 ? false : Boolean(config.allowLocalFallback),
		legacyEgoToolNames: Boolean(config.legacyEgoToolNames),
		toolInjection: oneOf(config.toolInjection, ["lazy", "always"], "lazy"),
		toolBrowse: tierOpenByDefault(config.toolBrowse),
		toolExtended: tierOpenByDefault(config.toolExtended),
		toolEscape: tierOpenByDefault(config.toolEscape),
		toolJudge: tierOpenByDefault(config.toolJudge),
		subagentAllow: Array.isArray(config.subagentAllow) ? [...new Set(config.subagentAllow.map((raw) => String(raw ?? "").trim()).filter((raw) => raw !== ""))] : [],
		sessionScopedPulse: tierOpenByDefault(config.sessionScopedPulse),
		headlessMode,
		localHeadless: headlessModeToBoolean(headlessMode),
		headlessShell: (() => {
			const raw = config.headlessShell;
			return raw === true || raw === "true" || raw === 1;
		})(),
		prewarmFirst: config.prewarmFirst === void 0 ? false : !explicitFalse(config.prewarmFirst),
		mockKeychain: (() => {
			const raw = config.mockKeychain;
			return raw === true || raw === "true" || raw === 1;
		})(),
		autoHeadedOnHuman: config.autoHeadedOnHuman === void 0 ? true : !explicitFalse(config.autoHeadedOnHuman),
		localLaunchPolicy: oneOf(config.localLaunchPolicy, [
			"eager",
			"on-demand",
			"manual"
		], "on-demand"),
		localUserDataDir: typeof config.localUserDataDir === "string" ? config.localUserDataDir : "",
		lightpandaArgs: trimmed(config.lightpandaArgs),
		moliArgs: trimmed(config.moliArgs),
		moliLayout: oneOf(config.moliLayout, [
			"mock",
			"lazy",
			"realtime"
		], "mock"),
		obscuraArgs: trimmed(config.obscuraArgs),
		obscuraFontDir: config.obscuraFontDir === void 0 ? "auto" : trimmed(config.obscuraFontDir),
		remoteEnabled: config.remoteEnabled === void 0 ? true : Boolean(config.remoteEnabled),
		allowProbeColdStart: config.allowProbeColdStart === true || config.allowProbeColdStart === "true",
		cliFramePollEnabled: config.cliFramePollEnabled !== false && config.cliFramePollEnabled !== "false",
		jevUrl: trimmed(config.jevUrl),
		jevKey: trimmed(config.jevKey),
		jevModel: trimmed(config.jevModel) === "" ? "jev" : trimmed(config.jevModel),
		layaUrl: trimmed(config.layaUrl) === "" ? "http://127.0.0.1:8000" : trimmed(config.layaUrl),
		layaKey: trimmed(config.layaKey),
		layaModel: trimmed(config.layaModel) === "" ? "laya" : trimmed(config.layaModel),
		judgePrefer: trimmed(config.judgePrefer) === "" ? "laya,rule" : trimmed(config.judgePrefer),
		jevChunkSize: finiteIn(config.jevChunkSize, 1, 255) ? config.jevChunkSize : 20,
		jevMaxImageBytes: finiteIn(config.jevMaxImageBytes, 0, 512 * 1024 * 1024) ? config.jevMaxImageBytes : 0,
		jevHistoryLimit: finiteIn(config.jevHistoryLimit, 0, 20) ? config.jevHistoryLimit : 5,
		jevArchiveImage: config.jevArchiveImage === void 0 ? false : Boolean(config.jevArchiveImage),
		jevEvaluate: config.jevEvaluate === void 0 ? true : Boolean(config.jevEvaluate),
		jevStepBudget: finiteIn(config.jevStepBudget, 1, 200) ? config.jevStepBudget : 20,
		jevWallMs: finiteIn(config.jevWallMs, 1e3, 36e5) ? config.jevWallMs : 12e4
	};
}
/**
* Fill the per-link probe fields so downstream code (panel badge, doctor
* output) can read them without a null-check ladder. Generic over the link
* union so the discriminating `kind` (and every kind-specific field) survives.
*/
function normalizeProbeState(link) {
	return {
		...link,
		probeStatus: link.probeStatus === "ok" || link.probeStatus === "error" ? link.probeStatus : "unknown",
		probeLatencyMs: typeof link.probeLatencyMs === "number" && Number.isFinite(link.probeLatencyMs) ? link.probeLatencyMs : 0,
		probeError: typeof link.probeError === "string" ? link.probeError : "",
		probeCode: typeof link.probeCode === "string" ? link.probeCode : "",
		probeAt: typeof link.probeAt === "number" && Number.isFinite(link.probeAt) ? link.probeAt : 0,
		probeEngine: link.probeEngine === "chrome" || link.probeEngine === "lightpanda" || link.probeEngine === "tabbit" || link.probeEngine === "obscura" || link.probeEngine === "moli" ? link.probeEngine : "unknown"
	};
}

//#endregion
//#region src/util.ts
/**
* src/util.ts — shared small helpers (sentinel / type coercion / JSON helpers).
*
* Factored out of index.ts for reuse by other modules. No ctx/cfg dependency,
* no side effects.
*/
const SENTINEL = "@@DSH_RESULT@@";
const j = (v) => JSON.stringify(v);
const str = (v, fallback) => typeof v === "string" && v !== "" ? v : fallback;
const num = (v, fallback) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
const bool = (v, fallback) => typeof v === "boolean" ? v : fallback;
/** Inline helper making arbitrary helper results JSON-safe for the payload. */
const SAFE_FN = "function safe(v){try{return JSON.parse(JSON.stringify(v))}catch{return String(v)}}\n";
/**
* Build an IN-PAGE wrapper that resolves a JS expression to a value that is
* already safe to cross the CDP boundary.
*
* WHY in-page, not outer: `page.evaluate` / `page.waitForFunction` serialize
* their result INSIDE the runtime's `handleMessage` (ego SDK index.js:539 — a
* hard reject, not a catchable throw), so a deeply-cyclic global like
* `window.top` kills the whole subprocess with "Object reference chain is too
* long" before any outer `safe()` could see the value. Doing the stringify/
* toString degradation inside the page (where the object graph actually lives)
* is the only place the reference chain can be bounded.
*
* Semantics preserved per-call:
*  - primitives and plain (non-cyclic) objects round-trip UNCHANGED;
*  - cyclic/DOM/global handles degrade to `Object.prototype.toString` or a
*    `<tagName>` hint;
*  - with `preserveFalsy`, a falsy result is returned as-is (the waitForFunction
*    truthiness contract depends on falsy meaning "not satisfied yet"), and a
*    truthy handle is always degraded to a TRUTHY string so the wait still
*    resolves.
*
* @internal exported for tests
*/
function safeEvalWrap(expr, preserveFalsy = false) {
	return `(() => {\nconst __v = (${expr});\n${preserveFalsy ? "if (!__v) return __v;\n" : ""}if (__v === null || typeof __v !== 'object') return __v;\ntry { const __s = JSON.stringify(__v); return __s === undefined ? Object.prototype.toString.call(__v) : JSON.parse(__s); }\ncatch { try { if (__v.tagName) return '<' + String(__v.tagName).toLowerCase() + '>' + (typeof __v.getAttribute === 'function' && __v.getAttribute('id') ? '#' + __v.getAttribute('id') : ''); return Object.prototype.toString.call(__v); } catch { return String(__v); } }\n})()`;
}
/** Read an entire subprocess reader's buffered output. */
function readAll(reader) {
	if (!reader) return "";
	return reader.readFrom(0).text;
}

//#endregion
//#region src/cdp/page.ts
/**
* A capture that never answers must not become a stuck task.
*
* Measured on both runtimes: the same tab answers in ~130 ms or never at all,
* so this is a stuck-capture valve, not a performance budget — it must never
* be read as "screenshots are slow". tabbit reads the same number for its
* in-snippet `Promise.race`, so the two mechanisms cannot drift apart.
*/
const CAPTURE_DEADLINE_MS = 3500;
/**
* Translate an option set into the exact wire parameters, or explain why it
* cannot be done. Exported because the decision — not the image — is what the
* callers and the fixtures need to reason about.
*/
function resolveClip(options) {
	const beyond = options.captureBeyondViewport ?? options.clip !== void 0;
	if (options.clip === void 0) return {
		ok: true,
		clip: null,
		captureBeyondViewport: beyond
	};
	const { x, y, width, height, scale } = options.clip;
	for (const [name$1, value] of Object.entries({
		x,
		y,
		width,
		height
	})) if (!Number.isFinite(value)) return {
		ok: false,
		code: "invalid-clip",
		message: `clip.${name$1} must be a finite number`
	};
	if (width <= 0 || height <= 0) return {
		ok: false,
		code: "invalid-clip",
		message: `clip width/height must be positive (got ${width}x${height})`
	};
	if (options.clipSpace === "viewport") {
		const scroll = options.scroll;
		if (scroll === void 0) return {
			ok: false,
			code: "missing-scroll",
			message: "a viewport clip needs the current scroll offset: CDP clip coordinates are document-relative, so cropping without it silently captures the wrong region"
		};
		if (!Number.isFinite(scroll.x) || !Number.isFinite(scroll.y)) return {
			ok: false,
			code: "missing-scroll",
			message: "scroll.x / scroll.y must be finite numbers"
		};
		return {
			ok: true,
			clip: {
				x: x + scroll.x,
				y: y + scroll.y,
				width,
				height,
				...scale === void 0 ? {} : { scale }
			},
			captureBeyondViewport: beyond
		};
	}
	return {
		ok: true,
		clip: {
			x,
			y,
			width,
			height,
			...scale === void 0 ? {} : { scale }
		},
		captureBeyondViewport: beyond
	};
}
async function captureScreenshot(call, sessionId, options = {}) {
	const resolved = resolveClip(options);
	if (!resolved.ok) return resolved;
	const deadlineMs = options.timeoutMs ?? CAPTURE_DEADLINE_MS;
	const params = {
		format: options.format ?? "png",
		captureBeyondViewport: resolved.captureBeyondViewport
	};
	if (params.format === "jpeg" && options.quality !== void 0) params.quality = options.quality;
	if (resolved.clip !== null) params.clip = resolved.clip;
	try {
		const result = await call("Page.captureScreenshot", params, {
			...sessionId === void 0 ? {} : { sessionId },
			timeoutMs: deadlineMs
		});
		const data = typeof result?.data === "string" ? result.data : "";
		if (data === "") return {
			ok: false,
			code: "empty-screenshot",
			message: "Page.captureScreenshot returned no data"
		};
		return {
			ok: true,
			data,
			bytes: Buffer.byteLength(data, "base64"),
			clip: resolved.clip,
			captureBeyondViewport: resolved.captureBeyondViewport
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (error?.code === "command-timeout" || /timed out after \d+ms/.test(message)) return {
			ok: false,
			code: "capture-timeout",
			message: `Page.captureScreenshot did not answer within ${deadlineMs}ms. The tab is still alive — retry the call, or use bcdp_script to check whether the page is responsive.`
		};
		return {
			ok: false,
			code: "screenshot-failed",
			message
		};
	}
}

//#endregion
//#region src/cdp/tabbit-cli-link.ts
/**
* Three-tier detection for tabbit-cli:
* 1. Explicit cfg.cliPath (from link row)
* 2. Windows LOCALAPPDATA standard install path
* 3. POSIX ~/.local/bin or PATH
*/
function resolveTabbitCli(cliPath) {
	if (cliPath && cliPath.trim() !== "") {
		const p = cliPath.trim();
		if (existsSync(p)) return {
			found: true,
			cliPath: p
		};
		return {
			found: false,
			cliPath: p,
			error: `explicit path not found: ${p}`
		};
	}
	const e = process.env;
	const isWin = process.platform === "win32";
	if (isWin) {
		const localAppData = e.LOCALAPPDATA || "";
		const candidates = [join(localAppData, "Tabbit", "LocalAgent", "bin", "tabbit-cli.exe"), join(localAppData, "Tabbit", "LocalAgent", "bin", "tabbit-cli")];
		for (const c of candidates) if (existsSync(c)) return {
			found: true,
			cliPath: c
		};
	} else {
		const posixCandidates = [join(e.HOME || e.USERPROFILE || "", ".local", "bin", "tabbit-cli"), "/usr/local/bin/tabbit-cli"];
		for (const c of posixCandidates) if (existsSync(c)) return {
			found: true,
			cliPath: c
		};
	}
	return {
		found: false,
		cliPath: "",
		error: isWin ? `tabbit-cli.exe not found at %LOCALAPPDATA%\\Tabbit\\LocalAgent\\bin\\` : "tabbit-cli not found in ~/.local/bin or /usr/local/bin"
	};
}
/**
* Parse stdout from `tabbit-cli nodejs` — expects a single JSON object
* matching the receipt schema from SKILL.md.
* Pure JSON.parse, no sentinel needed.
*/
function parseTabbitReceipt(stdout) {
	const trimmed$1 = stdout.trim();
	if (trimmed$1 === "") return {
		ok: false,
		status: "failed",
		error: {
			code: "EMPTY_OUTPUT",
			message: "tabbit-cli produced no stdout"
		}
	};
	let parsed;
	try {
		parsed = JSON.parse(trimmed$1);
	} catch {
		const lines = trimmed$1.split("\n");
		for (let i = lines.length - 1; i >= 0; i--) try {
			parsed = JSON.parse(lines[i]);
			break;
		} catch {}
		if (!parsed) return {
			ok: false,
			status: "failed",
			error: {
				code: "PARSE_ERROR",
				message: `cannot parse tabbit receipt: ${trimmed$1.slice(0, 200)}`
			}
		};
	}
	const obj = parsed;
	const status = String(obj.status ?? "failed");
	const resultAt = obj.result;
	const requestId = typeof obj.requestId === "string" ? obj.requestId : typeof resultAt?.requestId === "string" ? resultAt.requestId : void 0;
	const acqTabs = resultAt?.acquisition?.tabIds;
	const tabIds = Array.isArray(acqTabs) ? acqTabs.filter((n) => typeof n === "number") : void 0;
	const tabField = tabIds && tabIds.length > 0 ? { tabIds } : {};
	if (status === "succeeded") {
		const result = obj.result;
		return {
			ok: true,
			status,
			data: result?.value ?? result ?? obj,
			requestId,
			...tabField
		};
	}
	if (status === "queued" || status === "running") return {
		ok: false,
		status,
		requestId,
		...tabField
	};
	const errObj = obj.error;
	const errMsg = typeof obj.error === "string" ? obj.error : typeof resultAt?.error === "string" ? resultAt.error : typeof errObj?.message === "string" ? errObj.message : typeof obj.message === "string" ? obj.message : "unknown error";
	return {
		ok: false,
		status,
		error: {
			code: typeof obj.code === "string" ? obj.code : typeof errObj?.code === "string" ? errObj.code : /timeout/i.test(errMsg) ? "TIMEOUT" : /not attached|not found|no element/i.test(errMsg) ? "ELEMENT_NOT_FOUND" : /ERR_|net::|navigation/i.test(errMsg) ? "NAVIGATION_FAILED" : "EXECUTION_FAILED",
			message: errMsg
		},
		requestId,
		...tabField
	};
}
/**
* `--timeout-ms` accepted range, straight from the CLI's own rejection message:
*
*   "--timeout-ms must be from 60000 through 180000; the default is 60000, so
*    omit it unless the program needs longer"
*
* Anything shorter makes the CLI refuse the whole request with REQUEST_FAILED
* and never run the snippet. This is a hard contract, so it is enforced here
* once instead of at every call site — the 3 s frame poller used to pass 10 s /
* 15 s and therefore NEVER captured a frame, which is invisible because the
* rejection surfaces as an ordinary "failed" receipt rather than an exception.
*/
const TABBIT_MIN_TIMEOUT_MS = 6e4;
const TABBIT_MAX_TIMEOUT_MS = 18e4;
/**
* Execute a Playwright JS snippet via tabbit-cli nodejs.
* Writes JS code to stdin, collects stdout JSON receipt.
*/
async function runTabbitSnippet(subprocess, jsCode, opts) {
	const args = [
		"nodejs",
		"--task",
		opts.taskName,
		"--request-id",
		opts.requestId
	];
	const timeout = opts.timeoutMs === void 0 ? void 0 : Math.min(TABBIT_MAX_TIMEOUT_MS, Math.max(TABBIT_MIN_TIMEOUT_MS, opts.timeoutMs));
	if (timeout !== void 0) args.push("--timeout-ms", String(timeout));
	if (opts.tabId !== void 0) args.push("--tab", String(opts.tabId));
	if (opts.groupId !== void 0) args.push("--group", String(opts.groupId));
	const handle = subprocess.spawn({
		argv: [opts.cliPath, ...args],
		cwd: process.cwd(),
		env: { ...process.env },
		stdio: {
			stdin: { data: jsCode },
			stdout: { maxBytes: 4 * 1024 * 1024 },
			stderr: { maxBytes: 64 * 1024 }
		},
		graceMs: (timeout ?? TABBIT_MIN_TIMEOUT_MS) + 15e3
	});
	const { exitCode } = await handle.done;
	const receipt = parseTabbitReceipt(readAll(handle.collected.stdout));
	if (receipt.ok) {
		const ref = tabbitResourceRef(receipt.data);
		if (ref !== null) {
			const { text, complete } = await readTabbitResource(subprocess, opts.cliPath, opts.taskName, ref.resourceId);
			if (text !== "") try {
				receipt.data = JSON.parse(text);
			} catch {
				receipt.data = text;
			}
			else receipt.data = null;
			if (!complete) {
				receipt.dataTruncated = true;
				receipt.dataByteLength = ref.byteLength;
			}
		}
	}
	return {
		receipt,
		exitCode: exitCode ?? 1
	};
}
/** 我们自己定的读回上限（不是厂商的 16 KiB inline 阈值，那个改不了）。 */
const TABBIT_RESOURCE_MAX_BYTES = 2e6;
/** 厂商单页上限 MAX_RESOURCE_READ_BYTES = 64 KiB，超过会拆成多页。 */
const TABBIT_RESOURCE_PAGE_BYTES = 64 * 1024;
/**
* 判断一份 `data` 是不是「被降级成资源」的载荷。
*
* 要同时命中 `resourceId`（非空字符串）与数字 `byteLength`，且不得有 `value` 键：
* 页面代码真的可能返回一个带 resourceId 的对象，单字段判据会误伤。
*/
const tabbitResourceRef = (data) => {
	if (typeof data !== "object" || data === null) return null;
	const o = data;
	if (typeof o.resourceId !== "string" || o.resourceId === "") return null;
	if (typeof o.byteLength !== "number") return null;
	if ("value" in o) return null;
	return {
		resourceId: o.resourceId,
		byteLength: o.byteLength
	};
};
/**
* 用 `resource` 子命令分块读回一个溢出结果。
*
* 实测扁平形状：`{data, nextOffset, eof, offset, offsetUnit:"byte", byteLength, resourceId, encoding}`，
* 其中 `data` 就是结果值的 JSON 文本。偏移按**字节**计且服务端要求起始偏移落在
* 字符边界上（`startingOffsetMustBeBoundary`），所以下一跳必须用服务给的 `nextOffset`
* 原值，不能自己累加长度。畸形块（无 nextOffset / 空 data / 不前进）一律当
* 「没读完」收手，绝不自旋。
*/
async function readTabbitResource(subprocess, cliPath, taskName, resourceId, maxBytes = TABBIT_RESOURCE_MAX_BYTES) {
	let offset = 0;
	let text = "";
	for (let guard = 0; guard < 4096; guard += 1) {
		const handle = subprocess.spawn({
			argv: [
				cliPath,
				"resource",
				"--task",
				taskName,
				"--resource",
				resourceId,
				"--offset",
				String(offset),
				"--max-bytes",
				String(TABBIT_RESOURCE_PAGE_BYTES)
			],
			cwd: process.cwd(),
			env: { ...process.env },
			stdio: {
				stdin: { data: "" },
				stdout: { maxBytes: 4 * 1024 * 1024 },
				stderr: { maxBytes: 64 * 1024 }
			},
			graceMs: 4e4
		});
		const { exitCode } = await handle.done;
		const stdout = readAll(handle.collected.stdout).trim();
		if ((exitCode ?? 1) !== 0 || stdout === "") return {
			text,
			complete: false
		};
		let chunk;
		try {
			chunk = JSON.parse(stdout);
		} catch {
			return {
				text,
				complete: false
			};
		}
		const piece = typeof chunk.data === "string" ? chunk.data : "";
		if (chunk.eof === true) return {
			text: text + piece,
			complete: true
		};
		if (piece === "") return {
			text,
			complete: false
		};
		const next = typeof chunk.nextOffset === "number" ? chunk.nextOffset : NaN;
		if (!Number.isFinite(next) || next <= offset) return {
			text,
			complete: false
		};
		text += piece;
		offset = next;
		if (offset >= maxBytes) return {
			text,
			complete: false
		};
	}
	return {
		text,
		complete: false
	};
}
/**
* Poll a pending receipt (queued/running) up to maxWait ms.
* Returns the final receipt or a timeout error.
*/
async function pollTabbitPending(subprocess, opts) {
	const maxWait = opts.maxWaitMs ?? 6e4;
	const pollInterval = 5e3;
	const start = Date.now();
	while (Date.now() - start < maxWait) {
		const args = [
			"receipt",
			"--task",
			opts.taskName,
			"--request-id",
			opts.requestId,
			"--wait-ms",
			String(pollInterval)
		];
		const handle = subprocess.spawn({
			argv: [opts.cliPath, ...args],
			cwd: process.cwd(),
			env: { ...process.env },
			stdio: {
				stdin: { data: "" },
				stdout: { maxBytes: 4 * 1024 * 1024 },
				stderr: { maxBytes: 64 * 1024 }
			},
			graceMs: pollInterval + 1e4
		});
		await handle.done;
		const receipt = parseTabbitReceipt(readAll(handle.collected.stdout));
		if (receipt.status !== "queued" && receipt.status !== "running") return receipt;
	}
	return {
		ok: false,
		status: "interrupted",
		error: {
			code: "POLL_TIMEOUT",
			message: `receipt still pending after ${maxWait}ms`
		}
	};
}
/** Create a task (档位 A: returns inventory without acquiring) */
async function tabbitCreateTask(subprocess, cliPath, taskName) {
	const handle = subprocess.spawn({
		argv: [
			cliPath,
			"create",
			"--task",
			taskName
		],
		cwd: process.cwd(),
		env: { ...process.env },
		stdio: {
			stdin: { data: "" },
			stdout: { maxBytes: 1024 * 1024 },
			stderr: { maxBytes: 64 * 1024 }
		},
		graceMs: 1e4
	});
	await handle.done;
	const stdout = readAll(handle.collected.stdout);
	try {
		const parsed = JSON.parse(stdout.trim());
		return {
			tabs: Array.isArray(parsed.tabs) ? parsed.tabs : [],
			currentTabId: typeof parsed.currentTabId === "number" ? parsed.currentTabId : null,
			total: typeof parsed.total === "number" ? parsed.total : 0,
			complete: parsed.complete === true
		};
	} catch {
		return {
			tabs: [],
			currentTabId: null,
			total: 0,
			complete: false
		};
	}
}
/** Finish a task (retain tabs by default) */
async function tabbitFinishTask(subprocess, cliPath, taskName, discard = false) {
	const args = [
		"finish",
		"--task",
		taskName
	];
	if (discard) args.push("--discard");
	await subprocess.spawn({
		argv: [cliPath, ...args],
		cwd: process.cwd(),
		env: { ...process.env },
		stdio: {
			stdin: { data: "" },
			stdout: { maxBytes: 64 * 1024 },
			stderr: { maxBytes: 64 * 1024 }
		},
		graceMs: 1e4
	}).done;
	return { released: true };
}
/** List tabs with optional state filter */
async function tabbitListTabs(subprocess, cliPath, taskName, stateFilter) {
	const args = [
		"tabs",
		"--task",
		taskName
	];
	if (stateFilter) args.push("--state", stateFilter);
	const handle = subprocess.spawn({
		argv: [cliPath, ...args],
		cwd: process.cwd(),
		env: { ...process.env },
		stdio: {
			stdin: { data: "" },
			stdout: { maxBytes: 1024 * 1024 },
			stderr: { maxBytes: 64 * 1024 }
		},
		graceMs: 1e4
	});
	await handle.done;
	const stdout = readAll(handle.collected.stdout);
	try {
		const parsed = JSON.parse(stdout.trim());
		return {
			tabs: Array.isArray(parsed.tabs) ? parsed.tabs : [],
			total: typeof parsed.total === "number" ? parsed.total : 0,
			complete: parsed.complete === true,
			focusedWindowId: typeof parsed.focusedWindowId === "number" ? parsed.focusedWindowId : 0
		};
	} catch {
		return {
			tabs: [],
			total: 0,
			complete: false,
			focusedWindowId: 0
		};
	}
}
/**
* Parse `diagnose` into the task→owned-tabs map.
*
* Needed because tab ownership is PER TASK: a tab owned by `dsh-<session>` (created
* by a tool call) cannot be acquired by the panel's `dsh-panel` task, so a close
* issued from the panel silently failed. The owner has to be looked up first.
* Tolerant by design: any unparseable line is skipped, never thrown.
*/
function parseTabbitTasks(raw) {
	const lines = raw.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("{"));
	for (let i = lines.length - 1; i >= 0; i -= 1) try {
		const parsed = JSON.parse(lines[i]);
		if (!Array.isArray(parsed.tasks)) continue;
		return parsed.tasks.filter((task) => typeof task === "object" && task !== null).map((task) => ({
			taskName: typeof task.taskName === "string" ? task.taskName : "",
			taskId: typeof task.taskId === "string" ? task.taskId : "",
			ownedTabIds: Array.isArray(task.ownedTabIds) ? task.ownedTabIds.filter((id) => typeof id === "number") : []
		})).filter((task) => task.taskName !== "");
	} catch {}
	return [];
}
async function tabbitDiagnose(subprocess, cliPath) {
	const handle = subprocess.spawn({
		argv: [cliPath, "diagnose"],
		cwd: process.cwd(),
		env: { ...process.env },
		stdio: {
			stdin: { data: "" },
			stdout: { maxBytes: 128 * 1024 },
			stderr: { maxBytes: 128 * 1024 }
		},
		graceMs: 2e4
	});
	const { exitCode } = await handle.done;
	const stdout = readAll(handle.collected.stdout);
	return {
		reachable: (exitCode ?? 1) === 0,
		raw: stdout
	};
}
function buildNavigateSnippet(url, waitUntil) {
	return `await page.goto(${JSON.stringify(url)}, {waitUntil: ${JSON.stringify(waitUntil)}}); return {url: page.url(), title: await page.title()};`;
}
/**
* `bcdp_snapshot` 的 observe 封装。
*
* 契约（运行时自描述 docs.mjs，capabilityVersion 20）：`tabbit.observe()` 返回的是
* 对象 `{page, pages, frames, snapshot, snapshotTruncated, …}`，**文本在 `snapshot`**，
* 直接 `String()` 整个对象只会得到 `[object Object]`。同时把 `snapshotTruncated`
* 透出去：截断后的快照不能当作完整清单用。
*/
function buildObserveSnippet(maxChars) {
	return [`const __o = await tabbit.observe({frames: "none", maxChars: ${maxChars}});`, `return { snapshot: (__o && typeof __o.snapshot === "string") ? __o.snapshot : "", truncated: !!(__o && __o.snapshotTruncated) };`].join("\n");
}
function buildClickSnippet(plan) {
	return `${plan.normalize ? `const el = await ${plan.expr}.normalize();` : `const el = ${plan.expr};`}\nawait el.click();\nreturn {clicked: true, normalized: ${plan.normalize}};`;
}
function buildFillSnippet(plan, value) {
	return `${plan.normalize ? `const el = await ${plan.expr}.normalize();` : `const el = ${plan.expr};`}\nawait el.fill(${JSON.stringify(value)});\nreturn {filled: true, normalized: ${plan.normalize}};`;
}
/** `bcdp_http` 响应体在浏览器侧就截断，避免超大资源拖爆上下文。 */
const TABBIT_HTTP_BODY_CHARS = 8e3;
/**
* 被截断时的出路指引。
*
* 实测用例里就有整份 CSS（找 @font-face 解字体加密）——那种响应远超本上限，
* 只给 `truncated:true` 会让模型拿残缺正文反复重试；得告诉它文件落盘这条真路。
*/
const TABBIT_HTTP_CLIP_HINT = "body clipped at the inline budget; for larger payloads use bcdp_script with page.fetch(url, {as: \"file\", savePath: artifactPath(\"name\")}) and read the saved file.";
/**
* `bcdp_js`：单表达式求值。
*
* 必须包成 IIFE：Playwright 的 `evaluate` 收字符串时按【表达式】求值，直接传
* `() => x` 会得到一个函数对象（不可序列化）。表达式内部的 `//` 行注释会
* 吃掉收尾括号，属于调用方需避免的写法（错误会由 CLI 原样冒出来）。
*/
function buildJsSnippet(expression) {
	const wrapped = `(() => (${expression}))()`;
	return [`const __v = await page.evaluate(${JSON.stringify(wrapped)});`, `return { ok: true, result: __v };`].join("\n");
}
/**
* `bcdp_http`：走 Tabbit 的 `page.fetch`（带浏览器 cookie / CORS / CSP）。
*
* 契约（docs.mjs `networkHelper`）：返回的是 **HTTP 元数据对象**，不是 Response——
* `{ok, status, statusText, url, redirected, bytes, contentType, headers, via, text?, json?, path?}`，
* 文本在 `__r.text` 属性上（写成 `__r.text()` 会 TypeError）；HTTP 错误返回 `ok:false`
* 而不抛异常，所以 `ok` 必须透传而不能写死 true。
* `as:"text"` 显式索要文本；不传 `maxBytes`（那个是尺寸上限，超了会 reject 而非截断），
* 截断由本 snippet 自己完成。
*/
function buildHttpSnippet(url, init) {
	const opts = {
		...init,
		as: "text"
	};
	return [
		`const __r = await page.fetch(${JSON.stringify(url)}, ${JSON.stringify(opts)});`,
		`const __t = (typeof __r.text === "string") ? __r.text : "";`,
		`const __clip = __t.length > ${TABBIT_HTTP_BODY_CHARS};`,
		`return { ok: __r.ok !== false, status: __r.status, body: __t.slice(0, ${TABBIT_HTTP_BODY_CHARS}), truncated: __clip, contentType: __r.contentType, ...(__clip ? { hint: ${JSON.stringify(TABBIT_HTTP_CLIP_HINT)} } : {}) };`
	].join("\n");
}
/**
* `bcdp_script`：把内容包进 async IIFE 执行。
*
* 两件事必须做对：
*  1. 捕获 `console.log` —— 既有 description 承诺「可用 console.log(JSON.stringify())
*     拿 result」，而 Tabbit 通道默认丢弃 console 输出；
*  2. body 后强制换行 —— 否则末行 `//` 注释会把收尾的 `})();` 一起注释掉。
*/
function buildScriptSnippet(body) {
	return [
		"const __lines = [];",
		"const __log = console.log;",
		"console.log = (...a) => { try { __lines.push(a.map(x => typeof x === \"string\" ? x : JSON.stringify(x)).join(\" \")) } catch {} };",
		"let __ret = null, __err = null;",
		"try {",
		`  __ret = await (async () => { ${body}\n })();`,
		"} catch (e) { __err = String((e && e.message) || e); }",
		"finally { console.log = __log; }",
		"return { stdout: __lines.join(\"\\n\"), result: __ret, ...(__err !== null ? { error: __err } : {}) };"
	].join("\n");
}
/**
* In-snippet capture deadline (ms).
*
* `Page.captureScreenshot` is NOT reliably fast in this runtime: the same tab
* that answers in 132 ms can also never answer at all, and an unanswered send
* blocks the whole evaluation until the CLI's hard deadline, which takes the
* executor down and kills every other call in that task. A short `Promise.race`
* inside the snippet keeps a stuck capture from becoming a stuck task.
*/
const TABBIT_CAPTURE_DEADLINE_MS = CAPTURE_DEADLINE_MS;
/** The race-guarded capture expression shared by both snippet builders. */
function captureWithDeadline(format, quality, deadlineMs) {
	return [
		`const c = await context.newCDPSession(page);`,
		`let r = null, capErr = null;`,
		`try {`,
		`  r = await Promise.race([`,
		`    c.send("Page.captureScreenshot", ${`{format: "${format}"${quality === void 0 ? "" : `, quality: ${quality}`}, fromSurface: true}`}),`,
		`    new Promise((_, reject) => setTimeout(() => reject(new Error("capture-deadline")), ${deadlineMs})),`,
		`  ]);`,
		`} catch (e) { capErr = String((e && e.message) || e); }`,
		`try { await c.detach(); } catch {}`,
		`if (capErr !== null || !r) return {skipped: "capture-timeout", error: capErr, url: page.url()};`
	];
}
function buildScreenshotSnippet(outPath, deadlineMs = TABBIT_CAPTURE_DEADLINE_MS) {
	const p = JSON.stringify(outPath);
	return [
		...captureWithDeadline("png", void 0, deadlineMs),
		`const buf = Buffer.from(r.data, "base64");`,
		`const fs = await import("node:fs");`,
		`fs.writeFileSync(${p}, buf);`,
		`return {path: ${p}, bytes: buf.length, url: page.url(), title: await page.title()};`
	].join("\n");
}
/** JPEG quality for the live watch-panel frame stream. */
const TABBIT_FRAME_JPEG_QUALITY = 50;
/**
* Build the live watch-panel frame-capture snippet.
*
* The bytes go to `outPath` INSIDE the CLI process and only the path travels
* back in the receipt, for the same resource-demotion reason as
* `buildScreenshotSnippet`. The old snippet returned the raw base64, which over
* threshold became a `resource`; the poller then found no `receipt.data.base64`,
* broadcast nothing, and — because the receipt still said `succeeded` — logged
* nothing either. That is exactly how the panel stayed empty while every tool
* call reported success.
*
* JPEG (not PNG) because the panel refreshes on a 3 s cadence: a PNG of a heavy
* page takes ~2.6 s to encode, JPEG/q50 a fraction of that and ~3× smaller over
* SSE.
*
* A blank page is skipped instead of captured: `about:blank` hangs the CLI until
* its hard deadline (observed: 60 s EVALUATION_TIMEOUT), and a blank frame tells
* the panel nothing anyway.
*/
function buildFrameCaptureSnippet(outPath, quality = TABBIT_FRAME_JPEG_QUALITY, deadlineMs = TABBIT_CAPTURE_DEADLINE_MS) {
	const p = JSON.stringify(outPath);
	return [
		`const url = page.url();`,
		`if (!url || url === "about:blank") return {skipped: "blank", url: url || ""};`,
		...captureWithDeadline("jpeg", quality, deadlineMs),
		`const buf = Buffer.from(r.data, "base64");`,
		`const fs = await import("node:fs");`,
		`fs.writeFileSync(${p}, buf);`,
		`return {path: ${p}, url, title: await page.title(), bytes: buf.length};`
	].join("\n");
}
/**
* Translate a bcdp_* locator/ref format into a locator plan.
* - `loc=role:button[name="Save"]` → `page.getByRole("button", {name: "Save", exact: true})`
* - `loc=css:.btn-submit` → `page.locator(".btn-submit")`
* - `loc=href:/x` → `page.locator('a[href="/x"]')`
* - `@e3` / `e3` / `@3` / `3` / `ref=e3` / `ref=3` → `page.locator("aria-ref=e3")` + normalize
* - 其它裸 CSS → `page.locator(sel)`
* - 无法识别 → null
*
* aria-ref 是 Tabbit 快照 ref 的原生定位器；此前猜成 `[data-ref="N"]` 属性，
* 绝大多数页面不存在该属性，等于 ref 永远点不中。
*/
function translateLocator(selector) {
	if (!selector) return null;
	const roleMatch = selector.match(/^loc=role:(\w+)\[name="(.+?)"\]$/);
	if (roleMatch) return {
		expr: `page.getByRole(${JSON.stringify(roleMatch[1])}, {name: ${JSON.stringify(roleMatch[2])}, exact: true})`,
		normalize: false
	};
	const cssMatch = selector.match(/^loc=css:(.+)$/);
	if (cssMatch) return {
		expr: `page.locator(${JSON.stringify(cssMatch[1])})`,
		normalize: false
	};
	const hrefMatch = selector.match(/^loc=href:(.+)$/);
	if (hrefMatch) return {
		expr: `page.locator(${JSON.stringify(`a[href="${hrefMatch[1]}"]`)})`,
		normalize: false
	};
	const refMatch = selector.match(/^(?:ref\s*=\s*|@\s*)?\s*(?:e\s*)?(\d+)$/i);
	if (refMatch) return {
		expr: `page.locator("aria-ref=e${refMatch[1]}")`,
		normalize: true
	};
	if (!selector.startsWith("@") && !selector.startsWith("loc=")) return {
		expr: `page.locator(${JSON.stringify(selector)})`,
		normalize: false
	};
	return null;
}

//#endregion
//#region src/gateway.ts
/** HTTP route prefix owning every ego-browser API request. */
const API_PREFIX = "/bcdp/api";
/**
* Register the `/bcdp/api` HTTP route on the host's web server.
*
* The route reads/writes the `ego-browser` settings namespace in-process
* through the bridge + `ctx.settings`. The settings service is optional:
* when absent, `get` degrades to the entry source and `set` returns a
* clear error.
*/
function registerEgoBrowserGateway(ctx, bridge, ffmpegManager, picks) {
	ctx.effect?.(() => {
		const webServer = ctx.get?.("webServer");
		if (!webServer || typeof webServer.register !== "function") return;
		return webServer.register({
			kind: "prefix",
			path: API_PREFIX,
			handler: async (reqRaw, resRaw) => {
				const req = reqRaw;
				const res = resRaw;
				if (req.method !== "POST") {
					writeJson(res, 405, envelopeError("method-not-allowed", "POST only"));
					return;
				}
				const origin = req.headers.origin;
				if (origin) {
					let originHost;
					try {
						originHost = new URL(origin).host;
					} catch {
						writeJson(res, 400, envelopeError("invalid-origin", "invalid Origin header"));
						return;
					}
					if (!req.headers.host || originHost !== req.headers.host) {
						writeJson(res, 403, envelopeError("origin-not-allowed", "same-origin requests only"));
						return;
					}
				}
				if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
					writeJson(res, 415, envelopeError("content-type-not-supported", "application/json required"));
					return;
				}
				const pathname = new URL(req.url ?? "/", "http://dsh.internal").pathname;
				const method = pathname.startsWith(`${API_PREFIX}/`) ? pathname.slice(`${API_PREFIX}/`.length) : void 0;
				if (method === void 0 || method.includes("/")) {
					writeJson(res, 404, envelopeError("not-found", "unknown ego-browser API method"));
					return;
				}
				try {
					const body = await readJsonBody(req);
					if (method === "get") {
						const config = resolveConfig(bridge.source());
						writeJson(res, 200, envelopeOk({
							config,
							ffmpegStatus: ffmpegManager ? await ffmpegManager.check({
								configuredPath: config.ffmpegPath,
								requestedEncoder: config.ffmpegEncoder
							}) : null
						}));
					} else if (method === "set") writeJson(res, 410, {
						ok: false,
						error: {
							code: "GONE",
							message: "config writes moved to the 0.1.7 settings form"
						}
					});
					else if (method === "ffmpeg-status") writeJson(res, 200, envelopeOk({ ffmpegStatus: ffmpegManager?.status() || null }));
					else if (method === "ffmpeg-check") {
						const config = resolveConfig(bridge.source());
						writeJson(res, 200, envelopeOk({ ffmpegStatus: await ffmpegManager?.check({
							configuredPath: config.ffmpegPath,
							requestedEncoder: config.ffmpegEncoder
						}) || null }));
					} else if (method === "ffmpeg-install") {
						const config = resolveConfig(bridge.source());
						const githubMirror = typeof body.githubMirror === "string" ? body.githubMirror : config.githubMirror;
						const ffmpegStatus = ffmpegManager?.startInstall({
							githubMirror,
							configuredPath: config.ffmpegPath,
							requestedEncoder: config.ffmpegEncoder
						});
						writeJson(res, 200, envelopeOk({ ffmpegStatus: ffmpegStatus || null }));
					} else if (method === "cdp-status") writeJson(res, 200, envelopeOk({ attach: defaultAttachCache.get() }));
					else if (method === "cdp-refresh") {
						const cfg = resolveConfig(bridge.source());
						const attach = cfg.cdpMode === "local" ? await refreshLocalProbe({
							cache: defaultAttachCache,
							timeoutMs: cfg.cdpProbeTimeoutMs
						}) : await refreshAttach({
							targets: cfg.links,
							activeTargetId: cfg.activeTargetId,
							mode: cfg.cdpMode,
							timeoutMs: cfg.cdpProbeTimeoutMs,
							cache: defaultAttachCache,
							cliIo: createSubprocessCliIo(ctx.subprocess),
							sdkPath: fileURLToPath(new URL("../runtime/ego-browser/dist/out/index.js", import.meta.url)),
							bundledCli: fileURLToPath(new URL("../runtime/ego-linux/bin/ego-browser.mjs", import.meta.url)),
							lightpandaArgs: cfg.lightpandaArgs,
							cliProbeColdStart: cfg.allowProbeColdStart === true,
							tabbitProbe: (link) => {
								const cli = resolveTabbitCli(link.cliPath);
								return cli.found ? {
									ok: true,
									cliPath: cli.cliPath
								} : {
									ok: false,
									cliPath: cli.cliPath,
									code: "tabbit-cli-missing",
									message: cli.error
								};
							}
						});
						if (setAttachEndpoint(attach.status === "ready" && attach.wsUrl !== "" ? attach.wsUrl : null, attach.status === "ready" ? attach.engine ?? "unknown" : null)) recycleWorker("cdp manual refresh").catch(() => null);
						writeJson(res, 200, envelopeOk({ attach }));
					} else if (method === "cdp-probe") {
						const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
						if (endpoint === "") {
							writeJson(res, 400, envelopeError("invalid-endpoint", "endpoint is required"));
							return;
						}
						writeJson(res, 200, envelopeOk({ outcome: await probeEndpoint(endpoint, { timeoutMs: typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) ? body.timeoutMs : void 0 }) }));
					} else if (method === "picks-save") {
						const picksSession = typeof body.session === "string" ? body.session : void 0;
						const picksDir0 = picks ? picks.resolveDir(picksSession) : void 0;
						if (!picksDir0) {
							writeJson(res, 409, envelopeError("no-workspace", "no registered workspace resolves for this session"));
							return;
						}
						const saveBody = body;
						const block = typeof saveBody.block === "string" ? saveBody.block : "";
						if (block === "") {
							writeJson(res, 400, envelopeError("invalid-block", "block is required"));
							return;
						}
						const file = typeof saveBody.file === "string" && /^[A-Za-z0-9._-]+\.json$/.test(saveBody.file) ? saveBody.file : `picks-${Date.now()}.json`;
						const dir = picksDir0;
						await mkdir(dir, { recursive: true });
						const target = resolve(dir, file);
						if (!target.startsWith(resolve(dir))) {
							writeJson(res, 400, envelopeError("invalid-path", "path escapes the picks dir"));
							return;
						}
						await writeFile(target, block, "utf8");
						writeJson(res, 200, envelopeOk({
							path: target,
							file
						}));
					} else if (method === "picks-load") {
						const loadSession = typeof body.session === "string" ? body.session : void 0;
						const loadDir0 = picks ? picks.resolveDir(loadSession) : void 0;
						if (!loadDir0) {
							writeJson(res, 409, envelopeError("no-workspace", "no registered workspace resolves for this session"));
							return;
						}
						const loadBody = body;
						const file = typeof loadBody.file === "string" && /^[A-Za-z0-9._-]+\.json$/.test(loadBody.file) ? loadBody.file : "";
						if (file === "") {
							writeJson(res, 400, envelopeError("invalid-file", "file is required"));
							return;
						}
						try {
							writeJson(res, 200, envelopeOk({ content: await readFile(resolve(loadDir0, file), "utf8") }));
						} catch (error) {
							writeJson(res, 404, envelopeError("not-found", error instanceof Error ? error.message : String(error)));
						}
					} else if (method === "tab-anchor-report") {
						const repSession = typeof body.session === "string" ? body.session : void 0;
						const repDir = picks ? picks.resolveDir(repSession) : void 0;
						if (!repDir) {
							writeJson(res, 409, envelopeError("no-workspace", "no registered workspace resolves for this session"));
							return;
						}
						const repTargetId = typeof body.targetId === "string" ? body.targetId : "";
						if (repTargetId === "") {
							writeJson(res, 400, envelopeError("invalid-target", "targetId is required"));
							return;
						}
						const attach = defaultAttachCache.get();
						const urlHint = typeof body.url === "string" ? body.url : "";
						const titleHint = typeof body.title === "string" ? body.title : "";
						let report = null;
						try {
							if (attach.status === "ready" && attach.wsUrl !== "") report = await captureTabReport({
								wsUrl: attach.wsUrl,
								targetId: repTargetId,
								engine: attach.engine,
								urlHint,
								titleHint
							});
							else if (picks?.fallbackTabReport) report = await picks.fallbackTabReport({
								targetId: repTargetId,
								urlHint,
								titleHint
							});
						} catch (error) {
							const code = error?.code || "capture-failed";
							writeJson(res, code === "invalid-target" ? 409 : 502, envelopeError(code, error instanceof Error ? error.message : String(error)));
							return;
						}
						if (report === null) {
							writeJson(res, 409, envelopeError("attach-not-ready", "no live CDP attach and no CLI fallback; activate a target and let the probe finish first"));
							return;
						}
						const repFile = typeof body.file === "string" && /^[A-Za-z0-9._-]+\.json$/.test(body.file) ? body.file : `${TAB_REPORT_FILE_PREFIX}${(report.targetId || repTargetId).slice(0, 8)}-${Date.now()}.json`;
						await mkdir(repDir, { recursive: true });
						const repTargetPath = resolve(repDir, repFile);
						if (!repTargetPath.startsWith(resolve(repDir))) {
							writeJson(res, 400, envelopeError("invalid-path", "path escapes the picks dir"));
							return;
						}
						await writeFile(repTargetPath, JSON.stringify(report, null, 2), "utf8");
						writeJson(res, 200, envelopeOk({
							file: repFile,
							token: `@"picks/${repFile}"`,
							count: report.elements.length,
							truncated: report.truncated,
							degraded: report.degraded ?? null
						}));
					} else writeJson(res, 404, envelopeError("not-found", `unknown ego-browser API method "${method}"`));
				} catch (error) {
					const e = error;
					const message = e instanceof Error ? e.message : String(error);
					writeJson(res, e?.code === "ffmpeg-unavailable" ? 409 : e?.code === "ffmpeg-mirror-invalid" ? 400 : 500, envelopeError(e?.code || "internal", message));
				}
			}
		});
	}, "ego-browser: /bcdp/api routes");
}
/**
* Extract and validate the patch from the request body.
*
* JSON wire boundary: null = "delete" (filtered), undefined never crosses
* JSON. Unknown keys are dropped (the settings service is non-strict and
* would otherwise store them). String keys (chromePath) are accepted.
*/
/**
* Keep only JSON-safe primitives (string/number/boolean), arrays, and plain
* objects. Anything else (functions, undefined, class instances) is dropped so
* the value is safe to hand to the settings service. Returns null for a value
* that could not be made safe.
*/
/** Read and parse a JSON body from a node:http request. */
async function readJsonBody(req, maxBytes = 16384) {
	const chunks = [];
	let bytes = 0;
	for await (const chunk of req) {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += buffer.length;
		if (bytes > maxBytes) throw new Error("request body too large");
		chunks.push(buffer);
	}
	const text = Buffer.concat(chunks).toString("utf8");
	if (text === "") return {};
	return JSON.parse(text);
}
/** Write a JSON response envelope. */
function writeJson(res, status, body) {
	const json = JSON.stringify(body);
	res.writeHead(status, { "content-type": "application/json" });
	res.end(json);
}
/** Build a success envelope. */
function envelopeOk(value) {
	return {
		ok: true,
		value
	};
}
/** Build an error envelope. */
function envelopeError(code, message) {
	return {
		ok: false,
		error: {
			code,
			message
		}
	};
}
/** Narrow unknown to a non-null object. */

//#endregion
//#region src/tui-command.ts
const MAX_LINES = 40;
const MAX_WIDTH = 80;
/** 解析 `sub arg --flag --json --yes --all`（命令层不接 --key=value，够用即可）。 */
function parseBcdpArgs(rawInput) {
	const argv = [];
	let json = false;
	let yes = false;
	let all = false;
	for (const token of String(rawInput ?? "").trim().split(/\s+/).filter(Boolean)) {
		if (!token.startsWith("--")) {
			argv.push(token);
			continue;
		}
		if (token === "--json") json = true;
		else if (token === "--yes") yes = true;
		else if (token === "--all") all = true;
	}
	return {
		argv,
		json,
		yes,
		all,
		dry: !yes
	};
}
/** 单行裁剪：notice 是单块文本，横向撑爆会折行错位。
*  注意只折叠换行、不折叠内部空格 —— 两空格对齐是输出契约的一部分。 */
function clip(text, width = MAX_WIDTH) {
	const value = String(text ?? "").replace(/[\r\n]+/g, " ").replace(/\s+$/, "");
	return value.length <= width ? value : `${value.slice(0, width - 1)}…`;
}
/** 行裁剪 + 溢出提示。 */
function renderLines(lines, limit = MAX_LINES) {
	const clipped = lines.map((line) => clip(line));
	if (clipped.length <= limit) return clipped.join("\n");
	const kept = clipped.slice(0, limit - 1);
	return [...kept, `… 还有 ${clipped.length - kept.length} 行，加 --all 查看`].join("\n");
}
const ok = (lines) => ({
	kind: "success",
	text: renderLines(lines)
});
const fail = (reason, next) => ({
	kind: "error",
	text: renderLines([reason, ...next ? [`  ${next}`] : []])
});
function ageLabel(ms) {
	if (ms === null) return "none";
	if (ms < 1e3) return `${ms}ms`;
	if (ms < 6e4) return `${Math.round(ms / 1e3)}s`;
	return `${Math.round(ms / 6e4)}m`;
}
/** status — 通道 / 工具面 / 帧轮询 / watch 计数，全部读缓存，不 spawn。 */
function statusCommand(deps) {
	const attach = deps.attach();
	const link = deps.link();
	const face = deps.surface();
	const cfg = deps.config();
	const poll = deps.poll();
	const watch = deps.watch();
	const local = deps.localBrowser.status();
	const status = attach.status || "unknown";
	const lines = [
		`bcdp status — ${status}${attach.message ? `: ${clip(attach.message, 48)}` : ""}`,
		`  channel   mode=${attach.mode || "—"}  backend=${link?.kind ?? "none"}  target=${attach.linkId || attach.targetId || "—"}`,
		`  endpoint  ${attach.endpoint || "—"}${attach.endpointSource ? `  (${attach.endpointSource})` : ""}`,
		`  cli       ${attach.cliPath || cfg.egoBin || "—"}${attach.latencyMs ? `  ${attach.latencyMs}ms` : ""}`,
		`  tools     live ${face.live.length} / sealed ${face.sealed.length}  injection=${cfg.toolInjection}`,
		`  prewarm   ${local.prewarm}  local=${local.running ? "running" : "not-started"}  policy=${local.policy}  power=${local.power}`,
		`  frames    ${poll.running ? "polling" : "idle"}  age=${ageLabel(poll.lastFrameAgeMs)}  seq=${poll.frameSeq}`,
		`  watch     calls ${watch.calls}  refused ${watch.refused}`
	];
	if (status !== "ready") lines.push(`  next      浏览器侧未就绪：先跑任意 bcdp_* 工具唤醒通道（或 bcdp_status refresh），再回来看这里`);
	if (face.sealed.length > 0) lines.push(`  sealed    ${clip(face.sealed.slice(0, 8).join(" "), 80)}${face.sealed.length > 8 ? " …" : ""}`);
	return ok(lines);
}
/** config — 注入面开关与空间；不含任何密钥明文。 */
function configCommand(deps) {
	const cfg = deps.config();
	const face = deps.surface();
	const flags = [
		`browse=${cfg.toolBrowse ? "open" : "sealed"}`,
		`extended=${cfg.toolExtended ? "open" : "sealed"}`,
		`escape=${cfg.toolEscape ? "open" : "sealed"}`,
		`judge=${cfg.toolJudge ? "open" : "sealed"}${cfg.judgeConfigured ? "" : " (key missing)"}`
	];
	return ok([
		`bcdp config — injection=${cfg.toolInjection}`,
		`  switches  ${flags.join("  ")}`,
		`  space     ${cfg.activeSpace || "—"}`,
		`  face      live ${face.live.length} / sealed ${face.sealed.length}`,
		`  note      改开关走插件设置（Desktop 设置页 / profile 配置），命令层只读`
	]);
}
/** link — 已配置链路与激活项。 */
function linkCommand(deps) {
	const rows = deps.links();
	const active$1 = deps.link();
	if (rows.length === 0) return ok(["bcdp link — 未配置链路", "  next      默认走内置 ego 运行时；要接管本机 Chrome/Edge 请在设置里加连接项"]);
	const lines = [`bcdp link — ${rows.length} 条链路，active=${active$1?.id ?? "—"} (${active$1?.kind ?? "none"})`];
	for (const row$1 of rows.slice(0, 12)) lines.push(`  ${row$1.active ? "*" : " "} ${row$1.id}  kind=${row$1.kind}`);
	if (rows.length > 12) lines.push(`  … 还有 ${rows.length - 12} 条`);
	return ok(lines);
}
/** doctor — 静态体检（不 spawn）：通道、CLI、注入面、帧轮询逐项给 pass/warn。 */
function doctorCommand(deps) {
	const attach = deps.attach();
	const cfg = deps.config();
	const face = deps.surface();
	const poll = deps.poll();
	const checks = [
		[
			"attach ready",
			attach.status === "ready",
			`status=${attach.status}${attach.code ? ` code=${attach.code}` : ""}`
		],
		[
			"cli resolvable",
			Boolean(attach.cliPath || cfg.egoBin),
			attach.cliPath || cfg.egoBin || "no path"
		],
		[
			"tool face open",
			face.live.length > 0,
			`live ${face.live.length} / sealed ${face.sealed.length}`
		],
		[
			"frame poller",
			poll.running,
			poll.running ? `age=${ageLabel(poll.lastFrameAgeMs)}` : "idle（无 GUI 时正常）"
		]
	];
	const bad = checks.filter(([, pass]) => !pass);
	const lines = [`bcdp doctor — ${checks.length - bad.length}/${checks.length} pass（静态检查，未 spawn 探测）`];
	for (const [name$1, pass, detail] of checks) lines.push(`  ${pass ? "PASS" : "WARN"}  ${name$1.padEnd(14)} ${detail}`);
	if (bad.length > 0) lines.push("  next      通道未就绪时先跑 bcdp_status 唤醒；仍失败用 bcdp_doctor 工具看完整探测");
	return ok(lines);
}
const HELP_LINES = [
	"bcdp — CDP 浏览器的终端面（宿主命令；Desktop 命令面板同样可见）",
	"  /bcdp                 等同 status",
	"  /bcdp status          通道状态、工具面、帧轮询（读缓存，不 spawn）",
	"  /bcdp tabs            已开标签页（走 bcdp_tab op=list）",
	"  /bcdp shot [path]     截图落盘，默认 <cwd>/.dsh-tui/shots/<ts>.png",
	"  /bcdp nav <url>       在当前 space 打开页面（走 bcdp_navigate）",
	"  /bcdp attach <id>     切换激活连接项（默认 dry，--yes 写 activeTargetId）",
	"  /bcdp config          注入面开关与当前空间（只读）",
	"  /bcdp link            已配置链路与激活项",
	"  /bcdp doctor          静态体检（attach / cli / 工具面 / 帧轮询）",
	"  /bcdp browser [on|off|start|status]  受管本地浏览器开关（本会话，不落盘）",
	"  flags                 --json 单行 JSON 输出",
	"  note                  其它页面动作仍走 bcdp_* 工具"
];
/** tabs — 复用 `bcdp_tab op=list`（同一 buildScript，不另造探测）。 */
async function tabsCommand(deps) {
	let value;
	try {
		value = await deps.runTool("bcdp_tab", { op: "list" });
	} catch (error) {
		return fail(`bcdp tabs: 调用 bcdp_tab 失败：${error.message}`, "next: /bcdp doctor");
	}
	const payload = value ?? {};
	if (payload.ok === false) return fail(`bcdp tabs: ${clip(payload.reason || payload.error || "bcdp_tab 返回失败", 80)}`, "next: /bcdp status");
	const tabs = Array.isArray(payload.tabs) ? payload.tabs : [];
	if (tabs.length === 0) return ok(["bcdp tabs — 没有已开标签页", "  next 用 bcdp_navigate 打开一个页面"]);
	const lines = [`bcdp tabs — ${tabs.length} 个`];
	for (const tab of tabs.slice(0, 12)) {
		const mark = tab.active ? "*" : " ";
		const idx = String(tab.index ?? "").padStart(2, " ");
		lines.push(`  ${mark}${idx}  ${clip(tab.title || "(untitled)", 40)}  ${clip(tab.url || "", 55)}`);
	}
	if (tabs.length > 12) lines.push(`  … 还有 ${tabs.length - 12} 个，加 --all 查看`);
	return ok(lines);
}
/** shot — 复用 `bcdp_screenshot`；默认落到工作区内 `.dsh-tui/shots/`。 */
async function shotCommand(deps, target) {
	const path$1 = target.trim() === "" ? join(process.cwd(), ".dsh-tui", "shots", `${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.png`) : isAbsolute(target.trim()) ? target.trim() : join(process.cwd(), target.trim());
	try {
		mkdirSync(dirname(path$1), { recursive: true });
		const value = await deps.runTool("bcdp_screenshot", { path: path$1 });
		if (value && value.ok === false) return fail(`bcdp shot: ${clip(value.reason || "截图失败", 80)}`, "next: /bcdp status");
		return ok([
			`bcdp shot — 已保存`,
			`  ${value?.path ?? path$1}`,
			"  用图像工具读取该 PNG；本命令不再回传像素"
		]);
	} catch (error) {
		return fail(`bcdp shot: ${error.message}`, "next: /bcdp doctor");
	}
}
/** nav — 复用 `bcdp_navigate`。 */
async function navCommand(deps, url) {
	const target = url.trim();
	if (target === "") return fail("bcdp nav: 缺少 URL", "next: /bcdp nav https://example.com");
	try {
		const value = await deps.runTool("bcdp_navigate", { url: target });
		if (value && value.ok === false) return fail(`bcdp nav: ${clip(value.reason || "导航失败", 80)}`, "next: /bcdp status");
		const page = value?.page;
		return ok([
			`bcdp nav — 已打开`,
			`  url        ${clip(page?.url ?? target, 70)}`,
			`  title      ${clip(page?.title ?? "(untitled)", 60)}`
		]);
	} catch (error) {
		return fail(`bcdp nav: ${error.message}`, "next: /bcdp doctor");
	}
}
/** attach — 切换激活连接项（写设置节 activeTargetId）。 */
async function attachCommand(deps, target, yes) {
	const wanted = target.trim();
	const links = deps.links();
	if (wanted === "") {
		const lines = [`bcdp attach — 需要指定连接项 id${links.length === 0 ? "（当前没有任何连接项）" : ""}`];
		for (const row$1 of links.slice(0, 10)) lines.push(`  ${row$1.active ? "*" : " "} ${row$1.id}  kind=${row$1.kind}`);
		lines.push("  next  /bcdp attach <id>   （默认 dry；加 --yes 才切换）");
		return ok(lines);
	}
	const hit = links.find((row$1) => row$1.id === wanted);
	if (hit === void 0) return fail(`bcdp attach: 没有 id="${wanted}" 的连接项`, "next: /bcdp link");
	if (hit.active) return ok([`bcdp attach — ${wanted} 已是激活项`]);
	const outcome = await deps.setActiveTarget(hit.id, !yes);
	if (!outcome.ok) return fail(`bcdp attach: ${outcome.reason ?? "写入失败"}`, "next: 在 Desktop 设置里切换连接项");
	return yes ? ok([`bcdp attach — 已切换到 ${hit.id}`, "  next /bcdp status 看通道是否就绪"]) : ok([`bcdp attach — dry run：将切换到 ${hit.id}（当前 ${links.find((row$1) => row$1.active)?.id ?? "—"}）`, "  确认后加 --yes 执行"]);
}
/**
* browser — 受管本地浏览器的运行期开关（issue #14）。
*
* 子命令语义：
*  - `status`（默认，只读）：浏览器是否在跑 + 配置策略 + 本会话开关；
*  - `off`：立刻停掉，且本会话不再自动起（不落盘）；
*  - `on`：解除本会话限制（回到 `auto`，仍听配置策略）；
*  - `start`：现在就起（manual 策略下的唯一入口）。
*
* `--yes` 对 off/start 不是必需（都不是破坏性写盘操作），但保留以和其它子命令
* 的手感一致；真正写盘的是 `attach --yes`。
*/
async function browserCommand(deps, raw, _yes) {
	const sub = (raw ?? "status").toLowerCase();
	const st = deps.localBrowser.status();
	if (sub === "status") return ok([
		`bcdp browser — ${st.running ? "running" : "stopped"}`,
		`  policy   ${st.policy}   （设置面板 localLaunchPolicy，持久）`,
		`  power    ${st.power}    （本会话开关，不落盘）`,
		`  endpoint ${st.endpoint ?? "—"}`
	]);
	if (sub === "off") {
		const out = await deps.localBrowser.stop();
		return out.ok ? ok(["bcdp browser — 已停止，本会话不再自动启动", "  next /bcdp browser on 恢复"]) : fail(`bcdp browser off: ${out.reason ?? "停止失败"}`, "next 手动结束 chrome.exe 后重试");
	}
	if (sub === "on") {
		const out = await deps.localBrowser.start();
		return out.ok ? ok([`bcdp browser — 本会话已允许启动（policy=${st.policy}）`]) : fail(`bcdp browser on: ${out.reason ?? "失败"}`, "next /bcdp browser status 查看当前策略");
	}
	if (sub === "start") {
		const out = await deps.localBrowser.start();
		return out.ok ? ok(["bcdp browser — 已启动受管本地浏览器", "  next /bcdp tabs 看标签页"]) : fail(`bcdp browser start: ${out.reason ?? "启动失败"}`, "next /bcdp doctor 看 Chrome 路径与端口");
	}
	return fail(`bcdp browser: 未知子命令 "${sub}"`, "next /bcdp browser [on|off|start|status]");
}
/** 纯函数入口：单测直接打这里，不挂 cordis。tabs/shot/nav/attach 走异步 runTool。 */
async function runBcdpCommand(rawInput, deps) {
	const parsed = parseBcdpArgs(rawInput);
	const sub = (parsed.argv[0] ?? "status").toLowerCase();
	let result;
	switch (sub) {
		case "status":
			result = statusCommand(deps);
			break;
		case "tabs":
		case "tab":
			result = await tabsCommand(deps);
			break;
		case "shot":
		case "screenshot":
			result = await shotCommand(deps, parsed.argv.slice(1).join(" "));
			break;
		case "nav":
		case "navigate":
		case "goto":
			result = await navCommand(deps, parsed.argv.slice(1).join(" "));
			break;
		case "attach":
			result = await attachCommand(deps, parsed.argv.slice(1).join(" "), parsed.yes);
			break;
		case "config":
			result = configCommand(deps);
			break;
		case "link":
		case "links":
			result = linkCommand(deps);
			break;
		case "doctor":
			result = doctorCommand(deps);
			break;
		case "browser":
			result = await browserCommand(deps, parsed.argv[1], parsed.yes);
			break;
		case "help":
		case "?":
			result = ok(HELP_LINES);
			break;
		default: result = fail(`bcdp: 未知子命令 "${sub}"`, "next: /bcdp help");
	}
	if (!parsed.json) return result;
	const attach = deps.attach();
	const face = deps.surface();
	const polls = deps.poll();
	const payload = result.kind === "error" ? {
		ok: false,
		cmd: "bcdp",
		sub,
		error: { message: result.text.split("\n")[0] ?? result.text }
	} : {
		ok: true,
		cmd: "bcdp",
		sub,
		data: {
			attach: {
				status: attach.status,
				mode: attach.mode,
				linkId: attach.linkId ?? "",
				targetId: attach.targetId,
				code: attach.code,
				message: attach.message
			},
			link: deps.link() ? {
				id: deps.link().id,
				kind: deps.link().kind
			} : null,
			face: {
				live: face.live.length,
				sealed: face.sealed.length
			},
			frames: {
				running: polls.running,
				ageMs: polls.lastFrameAgeMs,
				seq: polls.frameSeq
			}
		}
	};
	return {
		kind: result.kind,
		text: JSON.stringify(payload)
	};
}
/**
* 注册 `/bcdp`。调用侧保证 commands 服务存在（ctx.inject(['commands'])），
* 老线没有该服务时不会走到这里 —— 也就不需要 try/catch。
*/
function registerBcdpCommand(ctx, deps) {
	const registry = ctx.commands;
	if (!registry || typeof registry.register !== "function") return;
	registry.register({
		definitionId: "dsh-browser-cdp",
		name: "bcdp",
		description: "CDP browser console: status / config / link / doctor (read-only; page actions stay in bcdp_* tools)",
		input: { hint: "[status|tabs|shot <path>|nav <url>|attach <id>|config|link|doctor] [--json] [--yes]" },
		handler: (invocation) => runBcdpCommand(invocation?.rawInput ?? "", deps)
	});
}

//#endregion
//#region src/help.ts
/**
* src/help.ts — tool index copy (EGO_HELP_INDEX).
*
* Pure data module: the `topic` lookup table for the bcdp_help tool. When you
* add/change a tool, remember to sync an entry here or bcdp_help won't find it.
*/
const EGO_HELP_INDEX = {
	overview: "CDP 浏览器代理：结构化浏览器工具。导航/交互/观察/表单/网络/等待/键鼠皆有专项工具，另提供 bcdp_help(本索引)、bcdp_doctor(体检)、bcdp_script(自由脚本逃生舱；verbatim:true 为裸 heredoc)。连接与激活见 topic=links。If a bcdp_* tool is missing from your list, read topic=injection first: tools are tiered and only core stays resident. 分类见: tools / navigate / observe / input / keyboard-mouse / form / wait / network / login / script / doctor / lightpanda / moli / injection。用 `topic` 查询，或直接给工具名。",
	tools: "工具清单: bcdp_status, bcdp_space(+op:open/close/list/handoff/takeover), bcdp_snapshot, bcdp_navigate, bcdp_tab, bcdp_click(+double), bcdp_fill, bcdp_js, bcdp_cdp, bcdp_screenshot(+selector), bcdp_page_info, bcdp_wait(+op:duration/selector/url/response/load/function/request/event), bcdp_key(+text/type/insert), bcdp_hover, bcdp_read_element, bcdp_select, bcdp_drag, bcdp_scroll, bcdp_upload, bcdp_check, bcdp_dialog, bcdp_download, bcdp_http, bcdp_captcha, bcdp_auth_flush, bcdp_login_import, bcdp_help, bcdp_doctor, bcdp_console(+op:drain/peek), bcdp_script(+verbatim), bcdp_jev_status, bcdp_jev_frame, bcdp_jev_attempt, bcdp_jev_ask, bcdp_jev_run。",
	links: "连接序列（设置面板）：有序列表，顺序即优先级，被激活的一项驱动每一次 bcdp_* 调用。两种类型——CDP 端点（注入 EGO_LINUX_CDP_URL，指向已开调试端口的浏览器）与 本机 ego CLI（不注入端点，由本机 ego CLI 直接驱动 ego 浏览器；仅限本机，全局至多一条）。cdpMode: auto=按激活项；remote=仅接受 CDP 端点；local=受管本地启动器。cdpMode=remote 与「本机 ego CLI」组合会显式报 mode-kind-mismatch。remoteEnabled 只管远端 CDP，不影响本机 CLI 连接。",
	navigate: "bcdp_navigate: 打开URL或切tab(同任务复用当前tab)。bcdp_wait op=url: 等跳转(登录/分页)。",
	observe: "bcdp_snapshot: 整页语义树(带[ref]/loc/hint供点击; depth/maxElements 裁剪、interactive:false 保留可见文本); bcdp_page_info: url/标题/视口/滚动/对话框/人机验证; bcdp_read_element: 读单元素文本/HTML/值/属性/可见性/计数; bcdp_screenshot(+selector): 整页或元素截图; bcdp_console: 页面 console 与未捕获异常环形缓冲(200 条, op=drain|peek) —— 仅 obscura 通道有常驻 CDP 会话; ego/tabbit 会明确报不可用并给 bcdp_js 兜底。",
	input: "bcdp_click(selector/坐标, double双击); bcdp_fill(填框); bcdp_key(press组合键 或 text连续键入); bcdp_check(勾选/取消); bcdp_select(下拉); bcdp_upload(文件上传); bcdp_dialog(接受/取消JS对话框)。",
	"keyboard-mouse": "bcdp_key: 键盘(press/text); bcdp_hover: 悬停; bcdp_drag: 拖拽(元素或坐标); bcdp_scroll: 滚轮/滚到元素; bcdp_click: 点击/双击。",
	form: "bcdp_fill 填输入框; bcdp_select 下拉; bcdp_check checkbox/radio; bcdp_upload 文件; bcdp_key 回车/Tab导航; bcdp_dialog 处理提交弹窗。",
	wait: "bcdp_wait 一个工具八个 op：duration(固定毫秒); selector(等元素出现/消失, 可带 state); url(等跳转); response(等网络响应, body=text|json 可读体); load(等加载状态); function(页内表达式变真); request(等请求); event(等下载)。",
	network: "bcdp_http: 发HTTP请求(默认浏览器上下文 fetch.browser, mode=server走Node fetch.server); bcdp_wait op=response: 等并读接口响应。",
	download: "bcdp_download 两条路：① 等下载事件(triggerSelector 点击 / triggerScript 片段 + 可选 savePath)；② 直取(linkSelector 读当前页面某锚点的真实 href，或 url 直接给地址) —— 内嵌资源(如 Content-Disposition: inline 的 PDF)不产生下载事件，只有这条路能拿到；直取必须给 savePath，会建父目录、不覆盖已存在文件，且需要 cdp 端点(tabbit/obscura/lightpanda 会报 engine-unsupported)。",
	captcha: "bcdp_captcha: 检测页面人机验证(CAPTCHA)并返回{detected,kind}; 检测到请让用户去 ego 浏览器完成; bcdp_page_info 也附带 humanCheck。",
	login: "bcdp_auth_flush: 把登录cookie落盘到ego profile; 观察窗登录引导条+『已登录,保存』按钮触发同一动作。bcdp_login_import: 从系统浏览器(Chrome/Edge/Brave)按域名导入登录cookie(source/domains/dryRun; 先dryRun看可导入项; ego浏览器须已在运行)。",
	script: "bcdp_script: 原样运行任意内置运行时 heredoc 脚本(page/browser/taskSpaces/site/fetch/cdp预载)。默认加 preamble(选区+激活真实 tab)并额外返回 duration/timedOut; verbatim:true 则完全原样、无 preamble(原 bcdp_cli 行为, 需自行 taskSpaces.useOrCreate)。",
	doctor: "bcdp_doctor: 体检环境（浏览器候选、vendored runtime、状态目录、CDP端口、任务空间、引擎与降级清单）；首行附工具注入面快照。",
	injection: "SEALED TOOLS — read this first when a bcdp_* tool you expect is missing from your tool list. Under toolInjection=lazy (the default) only bcdp_help stays registered — it is the unlock entry: calling it re-opens the other batches for this session. Every other batch (act / observe / wait / power / session / escape / judge) is deregistered until browser activity re-opens them; an idle reaper pass or a restart seals them again. Missing from the list = sealed, not broken, and not a wrong name. A second gate is the ACTIVATED CHANNEL (link kind): on tabbit-cli only the tools that channel can translate are registered at all — bcdp_status, help, doctor, space, navigate, snapshot, click, fill, screenshot, tab, js, http, script. Everything else stays sealed there even after browser activity, because a call could only fail. On that channel reach for bcdp_js (single expression, e.g. window.scrollBy(0,600)) or bcdp_script (multi-step) instead. Other channels (cdp / ego-cli / lightpanda) are not narrowed by kind. Fix: call bcdp_help (the resident unlock entry — calling it advances the batches), then retry the tool. A call made before that fails with \"unknown tool\" at the harness level, before this plugin sees it. To keep all 34 resident instead, set toolInjection=always in the profile config. —— 以下为原说明：工具分级注入（不是工具，是出现时机）：34 个 bcdp_* 分八批——core（只 bcdp_help 一个：常驻且是解锁入口，不给开关）/ act（空间/导航/点击填写键鼠拖拽/tab 标签管理/指南/预检，13 个）/ observe（截图/页面信息/读取/js/snapshot，5 个）/ wait（bcdp_wait 全 op，1 个）/ power（裸CDP/HTTP/上传/下载/对话框，5 个）/ session（验证码/登录落盘/登录导入，3 个）/ escape（script 逃生舱，1 个）/ judge（bcdp_jev_*，5 个）——1+13+5+1+5+3+1+5=34。设置旋钮（全 volatile）：toolInjection = lazy（默认，只常驻 bcdp_help，首次 bcdp_* 调用后按批次铺开）/ always（挂载即全量，历史行为）；toolBrowse（act+observe+wait=19，内部按 act→observe→wait 三波放行）/ toolExtended（power+session=8）/ toolEscape（script=1）/ toolJudge（judge=5）四把开关——开 = 开放注册，关 = 该批从工具列表移除（core 级不给开关，封了就没解锁入口）；judge 级即使开了仍需配 JEV/Laya Key。**1.7.0 起 escape 与其它非 core 批同闸**：script 不再冷启动可用——先调 bcdp_help 即可拿到它；要回到「始终可达」，设 toolInjection=always。封印 = 从工具列表里反注册，不是执行期报错；lazy 下闲置回收会把扩展面收回。**若某个 bcdp_* 工具不在你的工具列表里**：它被分级封印了——先跑常驻的 bcdp_help（它是唯一 core 常驻解锁入口，调用即把面铺开），或让用户在设置页「工具封印」里打开对应档位的开关；别猜测不存在的工具名。",
	lightpanda: "Lightpanda 作为后端（无头文本渲染引擎，beta）：设置面板「添加 Lightpanda（受管）」——受管 serve 行（本机单例，插件负责拉起/复用/停止；win32 经 WSL2，linux/mac 本机直装），激活后 probe 自动识别 engine 并全链降级；也可用普通 CDP 端点接已自起的 serve（http://127.0.0.1:9222）。**有头/无头与顺序语义**：CDP 端点/本机 Chrome/ego CLI 是有头类型——可人工兜底（手动输账号、过验证码），是兜底主力；Lightpanda 是无头类型——无法人工介入，只适合快速试验。顺序即优先级：把 Lightpanda 排在前面 = 快速场景优先用它；排在有头类型后面 = 有头兜底优先，Lightpanda 实际不会被启用。安装——linux/macOS：`curl -fsSL https://pkg.lightpanda.io/install.sh | bash`（装入 ~/.local/bin，确保 PATH 含它），`lightpanda serve --host 127.0.0.1 --port 9222`；Windows：无原生版，用 WSL2（管理员 `wsl --install`，WSL 内同上；WSL2 自动把端口映射到宿主 localhost）或 Docker（`docker run -d -p 127.0.0.1:9222:9222 lightpanda/browser:nightly`）。可用：navigate/js/click/fill/key/snapshot(AX树)/http/login_import 等；降级：截图=PNG 文本渲染（jev 输出带 engine/rendering 元数据）；关闭：观察窗实时画面、面板点选、bcdp_download（调用即结构化报错）、auth_flush（返回 degraded）",
	moli: "Moli 作为后端（受管无头 Rust/rusty_v8 引擎，1.1.x）：设置面板「添加 Moli（受管）」→ 受管 serve 行（本机单例：复用/拉起/停止由插件负责）+ 可配 `layout`；激活后 `bcdp_*` 走 ego 注入路径（一个 serve 进程 = 一个浏览器上下文，所以每次调用共享同一个暖浏览器）。**只探测不代下载**：`servePath` 留空 = 按 PATH → %LOCALAPPDATA%\\Programs\\moli → Program Files 探测；探测不到就是不可用，插件不会替你跑官方的 curl|sh 安装脚本。**layout 是能力开关，不是性能档**：`mock`（默认）= 无布局/不渲染 → 截图 / 实时画面 / 坐标点击一律 `-32000`（错误会直接说「把 moliLayout 改成 lazy/realtime」，不要换后端重试）；`lazy` = 按需布局（要像素能力就选它）；`realtime` = 保持布局常开（实验性）。这是唯一能开观察窗的轻量引擎（前提 layout≠mock）。**不支持就显式报错，绝不回退**：moli 通道上不可用的工具返回结构化错误码（BACKEND_UNSUPPORTED 等），不会静默落到 ego/Chrome 路径——这是刻意设计，迁移时按 references/recovery.md 换后端，而不是重试。cookie/IndexedDB 落在 `--profile-dir` 指定的受管目录（默认 <stateDir>/moli-profile）；不传会落到 %TEMP%，本机 ACL 下直接 os error 5。",
	judge: "JEV/Laya 判定（阶段 10）：机械采集「截图 + 编号 DOM + 意图 + 操作进度」→ 组装问题 → 取选择 → 执行 → 验证。判定器只能回传编号，绝不给选择器（幻觉选择器在结构上不可能）。四件套：bcdp_jev_status（先跑这个：判定链可用性 + 配置体检，不发任何请求）/ bcdp_jev_frame（采一帧，看判定器会看到什么）/bcdp_jev_ask（组装请求体；dryRun 默认 true，可指定 round=control|chapter|pick|evaluate 逐级看）/ bcdp_jev_run（跑循环，返回逐步 trace）。bcdp_jev_attempt（平的尝试循环）：给 url + goal，开页后每轮选项 = DOM 候选 + end 项，判定模型在 maxActions（默认 5）预算内行动或自选 end 结束，回执含每步 anchor；判定上下文只走 DOM 树文本（模型不读截图），完成后你用 bcdp_cdp/bcdp_screenshot 按 targetId 自行核验——回执是报告不是证明。**三级缩小**：control（要不要动手，固定 5 项）→ chapter（哪个章节，按 AX 容器聚簇）→ pick（章节内哪个编号 + 风险度）。分章节不是装饰：阈值按候选数分桶，把 20 选 1 拆成「几选 1 × 几选 1」会让两轮都落在更严的桶里。单章节时不问章节轮。**判定上下文是隔离的**：只允许 INTENT / PROGRESS / FRAME / HISTORY 四段，**绝不带 agent 会话 session 前缀**；多出任何一段都会在组装时直接抛错（不靠约定，靠断言）。PROGRESS 由循环自己机械生成，不让模型写（模型写的进度是第二个人幻觉通道）。**评估开关 jevEvaluate（默认开）**：每步执行后判定器再判进度 inprogress/done/fail；fail 或「未验真的 done」不猜下一步，直接 escalate——带有序 RecoveryOption（reload 排第一，因陈旧渲染会藏住已写入的确认），交回你来恢复或停手。被操作元素会保留 class 等定位特征（只剥离检视器外壳 token）随 escalate 回传，便于恢复。**默认链路是 laya -> rule**：JEV 目前无法注册，所以默认不写它；将来可用时把 jev 加回跳序并填 URL 即可。不可用的跳**跳过不调用**（laya-api 强制鉴权无匿名分支，缺 key 必然 401），每一跳的跳过与失败都记进 trace，绝不静默回落；refuse 是结果不是异常。阈值一律用选中项概率 top（不是 confidence：后者是归一化熵，2 选 1 与 20 选 1 不可比）。设置面板键：layaUrl/layaKey/layaModel（laya 端口 8000，不是 7789）、judgePrefer、jevChunkSize、jevMaxImageBytes、jevHistoryLimit、jevArchiveImage、jevStepBudget、jevWallMs；jevUrl/jevKey/jevModel 留空即可（JEV 未开放注册）。"
};

//#endregion
//#region src/support/dialog-recipes.ts
/**
* THE FILE PICKER. The page clicks a file input; Windows opens the common dialog (`#32770`) owned by
* the browser's process. The path is put on the clipboard and pasted, because typing a long path
* keystroke by keystroke is both slower and more fragile than one paste.
*/
const FILE_PICKER = {
	id: "file-picker",
	title: "Native file picker (the page asked for a file)",
	trigger: `(() => {
    const el = document.querySelector('input[type=file]');
    if (!el) return { ok: false, why: 'no input[type=file] on the page' };
    el.click();
    return { ok: true };
  })()`,
	detect: {
		mode: "window-title",
		pattern: /^(open|打开|開|abrir|ouvrir|öffnen|открыть|열기)\b/i,
		className: "#32770"
	},
	steps: [
		{
			tool: "wpm_clipboard",
			args: {
				op: "write",
				text: "$value"
			}
		},
		{
			tool: "wpm_key",
			args: {
				hwnd: "$hwnd",
				key: "v",
				modifiers: ["Ctrl"]
			}
		},
		{
			tool: "wpm_key",
			args: {
				hwnd: "$hwnd",
				key: "Enter"
			}
		}
	],
	verify: `(() => {
    const el = document.querySelector('input[type=file]');
    return { ok: !!el && el.files && el.files.length > 0, count: el && el.files ? el.files.length : 0 };
  })()`,
	waitMs: 6e3,
	hint: "If the picker never appeared, the page may ask without a user gesture, which Windows refuses to show."
};
/**
* THE CLIENT-CERTIFICATE PICKER. Same common-dialog class, different title, and the outcome is proven by
* the PAGE moving on (a client certificate is what lets the navigation complete), not by a field.
*/
const CLIENT_CERTIFICATE = {
	id: "client-certificate",
	title: "Native certificate picker (the site asked for a certificate)",
	trigger: `(() => {
    const el = document.querySelector('input[type=file]');
    // A certificate prompt is raised by the SERVER during navigation, not by a page element: the
    // trigger here is the navigation itself. Reported so the caller knows nothing was clicked.
    return { ok: true, note: 'navigation raises this dialog; no page click is involved', hadInput: !!el };
  })()`,
	detect: {
		mode: "window-title",
		pattern: /(certificate|证书|証明書|인증서)/i,
		className: "#32770"
	},
	steps: [{
		tool: "wpm_key",
		args: {
			hwnd: "$hwnd",
			key: "Enter"
		}
	}],
	verify: `(() => ({ ok: document.readyState === 'complete' && !/certificate|证书/i.test(document.title) }))()`,
	waitMs: 8e3,
	hint: "A certificate picker that cannot be answered leaves the navigation hanging; hand the window to a person."
};
/**
* THE PERMISSION BUBBLE. Chrome draws this itself, inside its own window -- there is no second hwnd, so
* the "window" in `element-text` mode is the browser window and the decision is an element label. Note
* it is answered by an element NAME, not a coordinate: the same bubble sits in a different place on
* every profile, and a coordinate would be a click on whatever else moved there.
*/
const PERMISSION_BUBBLE = {
	id: "permission-bubble",
	title: "Browser permission bubble (location / camera / notifications)",
	trigger: `(() => {
    try {
      if (navigator.geolocation && navigator.geolocation.getCurrentPosition) {
        navigator.geolocation.getCurrentPosition(() => {}, () => {}, { timeout: 1000 });
      }
      return { ok: true };
    } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
  })()`,
	detect: {
		mode: "element-text",
		pattern: /^(allow|block|允许|阻止|許可|차단)/i
	},
	steps: [{
		tool: "wpm_click",
		args: {
			hwnd: "$hwnd",
			label: "$label"
		}
	}],
	verify: `(() => {
    if (!navigator.permissions || !navigator.permissions.query) return { ok: false, why: 'no permissions API' };
    return navigator.permissions.query({ name: 'geolocation' })
      .then((s) => ({ ok: s.state !== 'prompt', state: s.state }))
      .catch((e) => ({ ok: false, why: String(e && e.message || e) }));
  })()`,
	waitMs: 6e3,
	hint: "If the bubble is absent, the profile may already have decided this permission; check the site settings."
};
const DIALOG_RECIPES = {
	"file-picker": FILE_PICKER,
	"client-certificate": CLIENT_CERTIFICATE,
	"permission-bubble": PERMISSION_BUBBLE
};
/** Resolve a recipe id; unknown ids answer null so the caller can refuse instead of guessing. */
function dialogRecipe(id) {
	return Object.prototype.hasOwnProperty.call(DIALOG_RECIPES, id) ? DIALOG_RECIPES[id] : null;
}
/**
* Substitute the runtime values into one step.
*
* A step whose value is still missing refuses the WHOLE scenario rather than running with `undefined`:
* a paste of the string "undefined" into a file picker is worse than no attempt, because it looks like
* an answer.
*/
function bindStep(step$1, values) {
	const out = {};
	for (const [k, v] of Object.entries(step$1.args)) {
		if (typeof v !== "string" || !v.startsWith("$")) {
			out[k] = v;
			continue;
		}
		const name$1 = v.slice(1);
		const filled = values[name$1];
		if (filled === void 0 || filled === "") return {
			ok: false,
			missing: name$1
		};
		out[k] = filled;
	}
	return {
		ok: true,
		args: out
	};
}

//#endregion
//#region src/support/dialog-runner.ts
/** Refusals of THIS runner (the support vocabulary stays untouched). */
const DIALOG_UNKNOWN = "dialog_unknown";
const DIALOG_TRIGGER_FAILED = "dialog_trigger_failed";
const DIALOG_NOT_FOUND = "dialog_not_found";
const DIALOG_STEP_MISSING = "dialog_step_missing";
const DIALOG_UNVERIFIED = "dialog_unverified";
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The window list, as the support channel reports it. Tolerant: the shape is the sibling plugin's. */
function windowsOf(data) {
	const d = data;
	return (Array.isArray(d?.windows) ? d.windows : Array.isArray(d?.result?.windows) ? d.result.windows : []).filter((w) => !!w && typeof w === "object");
}
function matchesTitle(row$1, recipe) {
	const title = String(row$1.title ?? "");
	if (!recipe.detect.pattern.test(title)) return false;
	const cls = String(row$1.className ?? row$1.class ?? "");
	if (recipe.detect.className && cls && !cls.toLowerCase().includes(recipe.detect.className.toLowerCase())) return false;
	return true;
}
/** Element labels from a snapshot result, whichever shape the sibling plugin answered with. */
function labelsOf(data) {
	const d = data;
	return (Array.isArray(d?.elements) ? d.elements : Array.isArray(d?.result?.elements) ? d.result.elements : []).filter((e) => !!e && typeof e === "object");
}
/**
* Find the dialog. Polls because a dialog is another process's window: it appears when Windows has
* finished creating it, which is after the page's click returns.
*/
async function findDialog(recipe, support, opts) {
	const deadline = Date.now() + opts.waitMs;
	for (;;) {
		const list = await support.call({
			tool: "wpm_windows",
			args: {}
		});
		if (list.ok) {
			const rows = windowsOf(list.data);
			if (recipe.detect.mode === "window-title") {
				const hit = rows.find((r) => matchesTitle(r, recipe));
				if (hit?.hwnd) return {
					hwnd: String(hit.hwnd),
					detectedBy: "window-title"
				};
			} else for (const host of rows.slice(0, 6)) {
				if (!host.hwnd) continue;
				const snap = await support.call({
					tool: "wpm_snapshot",
					args: { hwnd: String(host.hwnd) }
				});
				if (!snap.ok) continue;
				const hit = labelsOf(snap.data).find((e) => recipe.detect.pattern.test(String(e.label ?? e.name ?? "")));
				if (hit) return {
					hwnd: String(host.hwnd),
					label: String(hit.label ?? hit.name ?? ""),
					detectedBy: "element-text"
				};
			}
		}
		if (Date.now() >= deadline) return null;
		await opts.sleep(opts.pollMs);
	}
}
/**
* Run one scenario. Never throws: every exit is a result with a code, because the caller is a tool call
* and a thrown error would be reported as an internal failure instead of "the dialog did not appear".
*/
async function runDialogScenario(id, page, support, options = {}) {
	const base = {
		ok: false,
		scenario: id,
		via: "support",
		text: "",
		steps: []
	};
	const recipe = dialogRecipe(id);
	if (!recipe) return {
		...base,
		refusal: DIALOG_UNKNOWN,
		text: `${DIALOG_UNKNOWN}: no scenario named '${id}'. Known: file-picker, client-certificate, permission-bubble`
	};
	let triggered;
	try {
		triggered = await page.evaluate(recipe.trigger);
	} catch (err$1) {
		return {
			...base,
			refusal: DIALOG_TRIGGER_FAILED,
			text: `${DIALOG_TRIGGER_FAILED}: the page could not raise the dialog (${err$1?.message ?? err$1})`
		};
	}
	const trig = triggered;
	if (trig && trig.ok === false) return {
		...base,
		refusal: DIALOG_TRIGGER_FAILED,
		text: `${DIALOG_TRIGGER_FAILED}: ${trig.why ?? "the page refused to raise it"}`
	};
	const sleep$2 = options.sleep ?? realSleep;
	const found = await findDialog(recipe, support, {
		waitMs: options.waitMs ?? recipe.waitMs,
		pollMs: options.pollMs ?? 250,
		sleep: sleep$2
	});
	if (!found) return {
		...base,
		refusal: DIALOG_NOT_FOUND,
		text: `${DIALOG_NOT_FOUND}: no window matched ${String(recipe.detect.pattern)} within ${options.waitMs ?? recipe.waitMs}ms. ${recipe.hint}`
	};
	const steps = [];
	for (const step$1 of recipe.steps) {
		const bound = bindStep(step$1, {
			hwnd: found.hwnd,
			value: options.value,
			accept: options.accept,
			label: found.label
		});
		if (!bound.ok) return {
			...base,
			refusal: DIALOG_STEP_MISSING,
			hwnd: found.hwnd,
			detectedBy: found.detectedBy,
			steps,
			text: `${DIALOG_STEP_MISSING}: ${step$1.tool} needs a value for '${bound.missing}' and none was supplied. Nothing was clicked.`
		};
		const out = await support.call({
			tool: step$1.tool,
			args: bound.args
		});
		steps.push({
			tool: step$1.tool,
			ok: out.ok,
			...out.refusal ? { refusal: out.refusal } : {}
		});
		if (!out.ok) return {
			...base,
			refusal: out.refusal ?? "support_failed",
			hwnd: found.hwnd,
			detectedBy: found.detectedBy,
			steps,
			text: `${out.refusal ?? "support_failed"}: ${step$1.tool} was refused on the dialog. ${String(out.text ?? "").slice(0, 300)}`
		};
	}
	let verify;
	try {
		verify = await page.evaluate(recipe.verify);
	} catch (err$1) {
		verify = {
			ok: false,
			why: String(err$1?.message ?? err$1)
		};
	}
	const verdict = verify;
	if (!verdict || verdict.ok !== true) return {
		...base,
		refusal: DIALOG_UNVERIFIED,
		hwnd: found.hwnd,
		detectedBy: found.detectedBy,
		steps,
		verify,
		text: `${DIALOG_UNVERIFIED}: the desktop steps ran but the page did not confirm the outcome${verdict?.why ? ` (${verdict.why})` : ""}. ${recipe.hint}`
	};
	return {
		ok: true,
		scenario: id,
		via: "support",
		hwnd: found.hwnd,
		detectedBy: found.detectedBy,
		steps,
		verify,
		text: `${id}: answered on the desktop side (${found.detectedBy}) and confirmed by the page.`
	};
}

//#endregion
//#region src/support/desktop-support.ts
/** Refusal vocabulary of THIS channel. Distinct from the bcdp_* failure codes on purpose: these say
*  "the desktop side did not run it", which is not the same as "the page call failed". */
const SUPPORT_UNAVAILABLE = "support_unavailable";
const SUPPORT_DENIED = "support_denied";
const SUPPORT_POLICY = "policy_denied";
const SUPPORT_FAILED = "support_failed";
/**
* The white-listed subset of the `wpm` surface, keyed by MCP tool name.
*
* `worstLevel` is copied from `WPM/src/schema/tools.json` and is asserted against it by the test, so
* the two cannot drift: a silent change to a wpm action's loudest fallback shows up as a red test here
* rather than as a ceiling that quietly stopped meaning anything.
*
* Deliberately ABSENT, with the reason each one is absent:
*   wpm_launch    starts programs -- a browsing session must not decide what runs on the desktop.
*   wpm_drag      free-form pointer paths; a dialog is answered by clicking a control, not by tracing.
*   wpm_mouse     button down/up with no target: usable without any lease ever being visible.
*   wpm_sequence  batches the above in one request, which would route around every per-action check.
*/
const SUPPORT_TOOLS = {
	wpm_status: {
		worstLevel: 4,
		why: "read the focus/queue table before acting"
	},
	wpm_windows: {
		worstLevel: 4,
		why: "find the dialog window in the first place"
	},
	wpm_monitors: {
		worstLevel: 4,
		why: "place a click in physical pixels"
	},
	wpm_snapshot: {
		worstLevel: 4,
		why: "read the dialog as an element table"
	},
	wpm_preview: {
		worstLevel: 4,
		why: "confirm what is under a point before clicking it"
	},
	wpm_screenshot: {
		worstLevel: 4,
		why: "show a human what the model sees"
	},
	wpm_get: {
		worstLevel: 4,
		why: "read one property back to verify a write"
	},
	wpm_wait: {
		worstLevel: 4,
		why: "let the dialog finish opening"
	},
	wpm_hover: {
		worstLevel: 4,
		why: "surface a hint without pressing anything"
	},
	wpm_click: {
		worstLevel: 2,
		why: "press the dialog button"
	},
	wpm_type: {
		worstLevel: 2,
		why: "fill the dialog field"
	},
	wpm_key: {
		worstLevel: 1,
		why: "the one dialog that only answers to a raw keystroke"
	},
	wpm_focus: {
		worstLevel: 2,
		why: "bring the dialog forward without a cursor move"
	},
	wpm_scroll: {
		worstLevel: 2,
		why: "reach a control below the fold of a long dialog"
	},
	wpm_clipboard: {
		worstLevel: 2,
		why: "hand a path to the file picker"
	},
	wpm_window: {
		worstLevel: 3,
		why: "restore a minimised dialog window"
	},
	wpm_handoff: {
		worstLevel: 2,
		why: "put the desktop under the same human lease as the page"
	}
};
/** Default ceiling: every door down to L2 is allowed, L1 injection is not.
*  A dialog that genuinely needs a raw keystroke makes the caller raise its own policy first --
*  the support channel never raises it on the caller's behalf. */
const DEFAULT_CEILING = 2;
/** True when the action may travel at all. Kept as a function so the test can prove the direction. */
function isAllowedTool(tool) {
	return Object.prototype.hasOwnProperty.call(SUPPORT_TOOLS, tool);
}
/**
* The policy verdict for one tool, without running anything.
*
* Level numbers are LOUDNESS: 1 is real system input, 4 is silent. A ceiling of 2 means "L2 and
* quieter", so the test is `worstLevel < ceiling`. Getting this backwards would deny every read and
* allow every keystroke, which is why it is one named function rather than an inline comparison.
*/
function policyVerdict(tool, ceiling) {
	if (!isAllowedTool(tool)) return {
		ok: false,
		refusal: SUPPORT_DENIED,
		text: `${SUPPORT_DENIED}: ${tool} is not on the support whitelist. Allowed: ${Object.keys(SUPPORT_TOOLS).sort().join(", ")}`
	};
	const worstLevel = SUPPORT_TOOLS[tool].worstLevel;
	if (worstLevel < ceiling) return {
		ok: false,
		refusal: SUPPORT_POLICY,
		text: `${SUPPORT_POLICY}: ${tool} may fall back to level ${worstLevel}, louder than the caller's ceiling ${ceiling}. Nothing was dispatched. Raise the policy at the caller, not here.`
	};
	return {
		ok: true,
		worstLevel
	};
}
const WIN_EXTS = [
	".cmd",
	".bat",
	".exe",
	""
];
/**
* Find the sidecar binary. Pure (given an env map) so the "is it installed" answer is testable
* without a desktop session:
*   DSH_WPM_MCP / opts.binary  -> used as-is;
*   otherwise                  -> `wpm-mcp` looked up on PATH, preferring a Windows shim
*                                 (`.cmd` needs `cmd.exe` to run, `.exe` does not).
* Returns null when nothing matched -- the caller turns that into `support_unavailable`.
*/
function resolveBinary(env, explicit) {
	const direct = explicit ?? env.DSH_WPM_MCP;
	if (direct && direct.trim()) {
		const command = direct.trim();
		if (process.platform === "win32" && /\.(cmd|bat)$/i.test(command)) return {
			command: env.ComSpec ?? "cmd.exe",
			args: [
				"/d",
				"/s",
				"/c",
				command
			],
			source: "env"
		};
		return {
			command,
			args: [],
			source: "env"
		};
	}
	const win = process.platform === "win32";
	const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
	const exts = win ? WIN_EXTS : [""];
	let shim = null;
	for (const dir of dirs) {
		for (const ext of exts) {
			const candidate = join(dir, "wpm-mcp" + ext);
			if (!existsSync(candidate)) continue;
			if (win && ext === "") continue;
			if (!win || ext === ".exe") return {
				command: candidate,
				args: [],
				source: "path-exe"
			};
			if (!shim) shim = {
				command: env.ComSpec ?? "cmd.exe",
				args: [
					"/d",
					"/s",
					"/c",
					`"${candidate}"`
				],
				source: "path-shim"
			};
		}
		if (shim) break;
	}
	return shim;
}
function childTransport(child) {
	let buf = "";
	const lineHandlers = [];
	const exitHandlers = [];
	child.stdout?.on("data", (chunk) => {
		buf += chunk.toString("utf8");
		let i;
		while ((i = buf.indexOf("\n")) >= 0) {
			const raw = buf.slice(0, i).trim();
			buf = buf.slice(i + 1);
			if (!raw) continue;
			let msg;
			try {
				msg = JSON.parse(raw);
			} catch {
				for (const h of exitHandlers) h("non-JSON line on stdout");
				continue;
			}
			for (const h of lineHandlers) h(msg);
		}
	});
	child.on("error", (err$1) => {
		for (const h of exitHandlers) h(err$1.message);
	});
	child.on("exit", (code) => {
		for (const h of exitHandlers) h(`exited with code ${code}`);
	});
	return {
		send: (line) => Boolean(child.stdin?.write(line + "\n")),
		onLine: (h) => lineHandlers.push(h),
		onExit: (h) => exitHandlers.push(h),
		kill: () => {
			try {
				child.kill();
			} catch {}
		}
	};
}
/**
* The channel. `call()` is the whole public surface: it never throws and it always answers with a
* `via: 'support'` result, so a caller can log one row without branching on exceptions.
*/
var DesktopSupport = class {
	caller;
	ceiling;
	opts;
	transport = null;
	pending = /* @__PURE__ */ new Map();
	seq = 0;
	dead = false;
	deadDetail = "";
	ready = null;
	constructor(opts = {}) {
		this.opts = opts;
		this.caller = opts.caller ?? "bcdp";
		this.ceiling = opts.ceiling ?? DEFAULT_CEILING;
	}
	/** Whether a sidecar could be found at all, without spawning it. */
	available() {
		return resolveBinary(this.opts.env ?? process.env, this.opts.binary) !== null;
	}
	async call(call) {
		const base = {
			tool: call.tool,
			via: "support",
			caller: this.caller,
			origin: this.opts.origin,
			reason: this.opts.reason
		};
		const verdict = policyVerdict(call.tool, this.ceiling);
		if (!verdict.ok) {
			this.audit({
				tool: call.tool,
				ok: false,
				refusal: verdict.refusal,
				worstLevel: -1
			});
			return {
				...base,
				ok: false,
				refusal: verdict.refusal,
				text: verdict.text
			};
		}
		const notReady = await (this.ready ?? (this.ready = this.start()));
		if (notReady) {
			this.audit({
				tool: call.tool,
				ok: false,
				refusal: notReady.refusal,
				worstLevel: verdict.worstLevel
			});
			return {
				...base,
				ok: false,
				refusal: notReady.refusal,
				text: notReady.text
			};
		}
		const reply = await this.request("tools/call", {
			name: call.tool,
			arguments: call.args ?? {}
		});
		if (!reply) {
			const text$1 = `${SUPPORT_FAILED}: the sidecar did not answer ${call.tool}${this.deadDetail ? ` (${this.deadDetail})` : ""}`;
			this.audit({
				tool: call.tool,
				ok: false,
				refusal: SUPPORT_FAILED,
				worstLevel: verdict.worstLevel
			});
			return {
				...base,
				ok: false,
				refusal: SUPPORT_FAILED,
				text: text$1
			};
		}
		if (reply.error) {
			const text$1 = `${SUPPORT_FAILED}: ${reply.error.message ?? "the sidecar returned an error"}`;
			this.audit({
				tool: call.tool,
				ok: false,
				refusal: SUPPORT_FAILED,
				worstLevel: verdict.worstLevel
			});
			return {
				...base,
				ok: false,
				refusal: SUPPORT_FAILED,
				text: text$1
			};
		}
		const { text, data, isError } = unpackToolResult(reply.result);
		this.audit({
			tool: call.tool,
			ok: !isError,
			worstLevel: verdict.worstLevel
		});
		return {
			...base,
			ok: !isError,
			...isError ? { refusal: SUPPORT_FAILED } : {},
			text,
			data
		};
	}
	close() {
		this.dead = true;
		this.deadDetail = "closed by the caller";
		this.transport?.kill();
		this.transport = null;
		this.pending.clear();
	}
	audit(row$1) {
		const full = {
			at: (this.opts.now ?? Date.now)(),
			caller: this.caller,
			origin: this.opts.origin,
			reason: this.opts.reason,
			ceiling: this.ceiling,
			...row$1
		};
		noteSupportCall({
			tool: full.tool,
			caller: full.caller,
			ok: full.ok,
			refusal: full.refusal,
			at: full.at
		});
		this.opts.audit?.(full);
	}
	/** Start the child and complete the MCP handshake. Resolves to null on success, or a refusal. */
	async start() {
		const resolved = resolveBinary(this.opts.env ?? process.env, this.opts.binary);
		if (!resolved) return {
			refusal: SUPPORT_UNAVAILABLE,
			text: `${SUPPORT_UNAVAILABLE}: no wpm-mcp on PATH and no DSH_WPM_MCP override. The desktop side is not installed, so nothing was dispatched.`
		};
		const spawnFn = this.opts.spawn ?? spawn;
		let child;
		try {
			child = spawnFn(resolved.command, resolved.args, {
				stdio: [
					"pipe",
					"pipe",
					"ignore"
				],
				windowsHide: true
			});
		} catch (err$1) {
			return {
				refusal: SUPPORT_UNAVAILABLE,
				text: `${SUPPORT_UNAVAILABLE}: ${resolved.command} could not be started (${err$1.message}).`
			};
		}
		const transport = childTransport(child);
		this.transport = transport;
		transport.onExit((detail) => {
			this.dead = true;
			this.deadDetail = detail;
			for (const [, res] of this.pending) res({ error: { message: detail } });
			this.pending.clear();
		});
		transport.onLine((msg) => {
			const id = msg.id;
			if (typeof id !== "number") return;
			const res = this.pending.get(id);
			if (res) {
				this.pending.delete(id);
				res(msg);
			}
		});
		const init = await this.request("initialize", {
			protocolVersion: "2024-11-05",
			capabilities: {},
			clientInfo: {
				name: "dsh-browser-cdp/support",
				version: "1"
			}
		});
		if (!init || init.error) {
			this.transport?.kill();
			this.transport = null;
			this.transport = null;
			return {
				refusal: SUPPORT_UNAVAILABLE,
				text: `${SUPPORT_UNAVAILABLE}: wpm-mcp did not complete the MCP handshake${init?.error?.message ? ` (${init.error.message})` : ""}.`
			};
		}
		this.transport.send(JSON.stringify({
			jsonrpc: "2.0",
			method: "notifications/initialized"
		}));
		return null;
	}
	/** One JSON-RPC round trip with a timeout. Returns null when no answer arrived in budget. */
	request(method, params) {
		const transport = this.transport;
		if (!transport || this.dead) return Promise.resolve(null);
		const id = ++this.seq;
		const budget = this.opts.timeoutMs ?? 15e3;
		return new Promise((resolve$1) => {
			let done = false;
			const finish$1 = (msg) => {
				if (done) return;
				done = true;
				this.pending.delete(id);
				clearTimeout(timer);
				resolve$1(msg);
			};
			const timer = setTimeout(() => {
				this.deadDetail = `${method} timed out after ${budget}ms`;
				finish$1(null);
			}, budget);
			this.pending.set(id, finish$1);
			if (!transport.send(JSON.stringify({
				jsonrpc: "2.0",
				id,
				method,
				params
			}))) {
				this.deadDetail = "the sidecar stdin is closed";
				finish$1(null);
			}
		});
	}
};
/** MCP wraps a tool answer as `{ content: [{type:'text',text}], structuredContent?, isError? }`. */
function unpackToolResult(result) {
	const r = result ?? {};
	return {
		text: (Array.isArray(r.content) ? r.content : []).filter((p) => p && p.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n"),
		data: r.structuredContent,
		isError: r.isError === true
	};
}

//#endregion
//#region src/worker/page-info.ts
/**
* Compose the script.
* @param prefix    `useSpace(...)` + `ensureRealTab()` -- the runtime-specific head the caller owns.
* @param sentinel  Marker the CLI prints before the JSON payload.
* @param probe     The human-check probe expression (usually HUMAN_CHECK_PROBE).
*/
function pageInfoScript(prefix, sentinel, probe$6) {
	return prefix + `const pginfo = await page.info()
let __hc = null
try { __hc = await page.evaluate(${probe$6}).catch(() => null); } catch { __hc = null }\nconst __needsHuman = !!(__hc && __hc.detected === true)\nconsole.log('${sentinel}' + JSON.stringify({ ok: true, page: pginfo, humanCheck: __hc, needsHuman: __needsHuman, canPromote: __needsHuman ? 'headed' : null }))\n`;
}

//#endregion
//#region src/settings.ts
/**
* Wrap the `apply()` composition entry into a live config source.
*
* `source()` dereferences volatile fields on EVERY call, so consumers that
* re-read per operation (the `cfg` getters) always see the latest user-layer
* values without any re-registration. `onChange()` listeners are notified
* once per `loader/volatile-update`; the subscription is disposed with the
* plugin fiber.
*/
function installEgoBrowserSettings(ctx, config) {
	const listeners = /* @__PURE__ */ new Set();
	const notify = () => {
		for (const listener of [...listeners]) listener();
	};
	const disposeUpdate = ctx.on?.("loader/volatile-update", () => notify());
	ctx.effect?.(() => () => {
		disposeUpdate?.();
	});
	return {
		source: () => derefVolatileConfig(config),
		onChange: (cb) => {
			listeners.add(cb);
			return () => {
				listeners.delete(cb);
			};
		}
	};
}
function installSettingsAuto(ctx, config) {
	const legacySettings = ctx.settings;
	const legacyModule = (() => {
		try {
			return createRequire(import.meta.url)("@deepseek-ai/dsh-settings");
		} catch {
			return;
		}
	})();
	if (typeof legacyModule?.installSettingsSection === "function" && typeof legacyModule?.settingsNamespace === "function") {
		const listeners = /* @__PURE__ */ new Set();
		let current = derefVolatileConfig(config);
		const notify = () => {
			for (const listener of [...listeners]) listener();
		};
		const ns = legacyModule.settingsNamespace("dsh-browser-cdp");
		legacyModule.installSettingsSection(ctx, ns, Config$1, current, {
			setSource: (source) => {
				current = derefVolatileConfig((typeof source === "function" ? source() : source) ?? {});
			},
			onChange: () => {
				notify();
			}
		});
		return {
			source: () => current,
			onChange: (cb) => {
				listeners.add(cb);
				return () => {
					listeners.delete(cb);
				};
			}
		};
	}
	if (legacySettings && typeof legacySettings.installSection === "function") {
		const listeners = /* @__PURE__ */ new Set();
		let current = derefVolatileConfig(config);
		const notify = () => {
			for (const listener of [...listeners]) listener();
		};
		legacySettings.installSection(ctx, "dsh-browser-cdp", Config$1, current, {
			setSource: (source) => {
				current = derefVolatileConfig((typeof source === "function" ? source() : source) ?? {});
			},
			onChange: () => {
				notify();
			}
		});
		return {
			source: () => current,
			onChange: (cb) => {
				listeners.add(cb);
				return () => {
					listeners.delete(cb);
				};
			}
		};
	}
	return installEgoBrowserSettings(ctx, config);
}
const SETTINGS_BRIDGE_NS = "dsh-browser-cdp";
function bridgeSendJson(res, code, body) {
	res.writeHead(code, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-cache"
	});
	res.end(JSON.stringify(body));
}
function bridgeReadJson(req) {
	return new Promise((resolve$1, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (chunk) => {
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			size += buf.length;
			if (size > 256 * 1024) {
				reject(/* @__PURE__ */ new Error("bridge body too large"));
				if (typeof req.resume === "function") req.resume();
				return;
			}
			chunks.push(buf);
		});
		req.on("end", () => {
			const raw = Buffer.concat(chunks).toString("utf8");
			if (raw === "") {
				resolve$1({});
				return;
			}
			try {
				resolve$1(JSON.parse(raw));
			} catch (e) {
				reject(e instanceof Error ? e : new Error(String(e)));
			}
		});
		req.on("error", reject);
	});
}
function bridgeDescribeNs(svc, ns) {
	return svc.describe?.({ redactSecrets: true }).find((d) => d.ns === ns);
}
/**
* 注册 /api/dsh-browser-cdp/settings/{describe,mutate} 两端点（kind:'exact'）。
* 宿主 settings 服务经惰性 ctx.get 取（cordis get 永不 throw；服务未解析时
* describe 回 settings-unavailable，client 桥按瞬态重试）。webServer 缺席的
* 宿主（TUI/headless）整段 no-op。
*/
function registerSettingsBridge(wctx, ctx) {
	const ws = wctx;
	if (!ws || typeof ws.register !== "function") return;
	const c = ctx;
	const getSettingsSvc = () => {
		try {
			return typeof c?.get === "function" ? c.get("settings") : void 0;
		} catch {
			return;
		}
	};
	ws.register({
		kind: "exact",
		path: `/api/${SETTINGS_BRIDGE_NS}/settings/describe`,
		handler: (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			if (req.method !== "POST") {
				bridgeSendJson(res, 405, {
					ok: false,
					code: "method-not-allowed"
				});
				return;
			}
			const svc = getSettingsSvc();
			if (!svc || typeof svc.describe !== "function") {
				bridgeSendJson(res, 200, {
					ok: false,
					code: "settings-unavailable",
					message: "settings service not resolved yet"
				});
				return;
			}
			try {
				const descriptor = bridgeDescribeNs(svc, SETTINGS_BRIDGE_NS);
				if (descriptor === void 0) {
					bridgeSendJson(res, 200, {
						ok: false,
						code: "ns-not-registered",
						message: `settings namespace "${SETTINGS_BRIDGE_NS}" is not registered`
					});
					return;
				}
				bridgeSendJson(res, 200, {
					ok: true,
					value: {
						descriptor,
						writable: svc.writable !== false
					}
				});
			} catch (e) {
				bridgeSendJson(res, 200, {
					ok: false,
					code: "internal",
					message: e instanceof Error ? e.message : String(e)
				});
			}
		}
	});
	ws.register({
		kind: "exact",
		path: `/api/${SETTINGS_BRIDGE_NS}/settings/mutate`,
		handler: (reqRaw, resRaw) => {
			const req = reqRaw;
			const res = resRaw;
			if (req.method !== "POST") {
				bridgeSendJson(res, 405, {
					ok: false,
					code: "method-not-allowed"
				});
				return;
			}
			const svc = getSettingsSvc();
			if (!svc || typeof svc.mutate !== "function") {
				bridgeSendJson(res, 200, {
					ok: false,
					code: "settings-unavailable",
					message: "settings service mutate not available"
				});
				return;
			}
			bridgeReadJson(req).then((body) => {
				const ops = body?.ops;
				if (!(Array.isArray(ops) && ops.every((op) => op !== null && typeof op === "object" && (op.op === "set" || op.op === "unset")))) {
					bridgeSendJson(res, 200, {
						ok: false,
						code: "settings-rejected",
						message: "malformed bridge mutate ops"
					});
					return;
				}
				const expectedRevision = typeof body.expectedRevision === "number" ? body.expectedRevision : void 0;
				Promise.resolve(svc.mutate?.(SETTINGS_BRIDGE_NS, ops, expectedRevision)).then(() => {
					const descriptor = bridgeDescribeNs(svc, SETTINGS_BRIDGE_NS);
					if (descriptor === void 0) {
						bridgeSendJson(res, 200, {
							ok: false,
							code: "internal",
							message: `namespace "${SETTINGS_BRIDGE_NS}" disposed after mutate`
						});
						return;
					}
					bridgeSendJson(res, 200, {
						ok: true,
						value: { descriptor }
					});
				}).catch((e) => {
					const msg = e instanceof Error ? e.message : String(e);
					bridgeSendJson(res, 200, e instanceof Error && /conflict|revision/i.test(msg) ? {
						ok: false,
						code: "settings-conflict",
						message: msg
					} : {
						ok: false,
						code: "internal",
						message: msg
					});
				});
			}).catch((e) => {
				bridgeSendJson(res, 200, {
					ok: false,
					code: "bad-request",
					message: e instanceof Error ? e.message : String(e)
				});
			});
		}
	});
}

//#endregion
//#region src/toolKinds.ts
/**
* tabbit-cli 通道能翻译的工具（13 项）。
*
* 排除项与理由：
*  - `bcdp_cdp`：snippet 运行时没有 `cdp()` 形参，且 Tabbit 拒绝 `Browser.*`/`Target.*`
*  - `bcdp_captcha` / `wait_for_human` / `auth_flush` / `login_import`：待 P1 接入
*  - `bcdp_upload` / `download` / `dialog`：依赖 Playwright 事件，Tabbit 连接模式不提供
*  - `bcdp_jev_*`：需评审 Key
*  - `bcdp_key` / `hover` / `select` / `check` / `drag` / `scroll` / `wait`：待 P1；
*    期间由 `bcdp_js` 兜底（见 bcdp_status 的迁移指引）
*
* 与 src/index.ts 的 `tryTabbitExecute` case 集合必须保持同向：表是子集上界，
* 测试断言"case 集合 ⊆ 表"，漏登记会让工具被误封。
*/
const TABBIT_CLI_TOOLS = [
	"bcdp_status",
	"bcdp_help",
	"bcdp_doctor",
	"bcdp_space",
	"bcdp_navigate",
	"bcdp_snapshot",
	"bcdp_click",
	"bcdp_fill",
	"bcdp_screenshot",
	"bcdp_tab",
	"bcdp_js",
	"bcdp_http",
	"bcdp_script"
];
/**
* obscura 通道能翻译的工具（21 项）。
*
* 与 tabbit 的关键差别：obscura 是**真 CDP**（渲染 JS），所以 Input./DOM./
* Runtime./Page. 全族都能用 —— 排除项只剩「依赖真窗口或宿主进程」的那些：
*  - `bcdp_captcha` / `wait_for_human`：无窗口，人没法在 obscura 上解验证码；
*  - `bcdp_upload` / `download` / `dialog`：需要宿主侧文件系统与浏览器 UI 事件；
*  - `bcdp_auth_flush` / `login_import`：cookie 只在**进程重启后**才恢复
*    （findings §2.2），伪造一个「已保存登录态」的承诺比不支持更糟；
*  - `bcdp_drag`：无真视口，拖拽的手势序列没有可验证的落点；
*  - `bcdp_cdp`：原样透传原始 CDP 帧会绕过本通道的单连接语义；
*  - `bcdp_jev_*`：需评审 Key，与通道无关。
*
* 与 `src/obscura/tools.ts` 的 `OBSCURA_SUPPORTED` 必须保持同向（测试断言两者相等）。
*/
const OBSCURA_TOOLS = [
	"bcdp_status",
	"bcdp_help",
	"bcdp_doctor",
	"bcdp_space",
	"bcdp_navigate",
	"bcdp_snapshot",
	"bcdp_page_info",
	"bcdp_read_element",
	"bcdp_click",
	"bcdp_fill",
	"bcdp_key",
	"bcdp_hover",
	"bcdp_select",
	"bcdp_check",
	"bcdp_scroll",
	"bcdp_screenshot",
	"bcdp_tab",
	"bcdp_js",
	"bcdp_http",
	"bcdp_script",
	"bcdp_wait",
	"bcdp_console"
];
/**
* 通道 → 工具支持面。`'all'` = 该通道不按 kind 收窄（历史行为，零变化）。
* 未激活（`none`）同样全开：用户刚装、还没连任何链路时不该被封印。
*/
const KIND_TOOL_SUPPORT = {
	cdp: "all",
	"ego-cli": "all",
	lightpanda: "all",
	none: "all",
	"tabbit-cli": new Set(TABBIT_CLI_TOOLS),
	obscura: new Set(OBSCURA_TOOLS),
	moli: "all"
};
/** tabbit-cli 支持面（只读清单；测试、`bcdp_status`、`bcdp_help` 共用同一真值）。 */
const TABBIT_CLI_SUPPORTED = TABBIT_CLI_TOOLS;
/** obscura 支持面（只读清单；与 `src/obscura/tools.ts` 的 OBSCURA_SUPPORTED 同向）。 */
const OBSCURA_SUPPORTED = OBSCURA_TOOLS;
/** 该通道能否翻译这个工具。`'all'` 通道恒真。 */
const kindSupportsTool = (name$1, kind) => {
	const support = KIND_TOOL_SUPPORT[kind];
	return support === "all" ? true : support.has(name$1);
};
/**
* 从激活链路的 `kind` 派生通道类型。
* 未知 kind 一律按 `'cdp'`（全开）——宁可多给不可误封；缺省/空串 = 未激活。
*/
const KNOWN_KINDS = [
	"cdp",
	"ego-cli",
	"lightpanda",
	"tabbit-cli",
	"obscura",
	"moli"
];
const backendKindOf = (linkKind) => {
	if (linkKind === null || linkKind === void 0 || linkKind === "") return "none";
	return KNOWN_KINDS.find((k) => k === linkKind) ?? "cdp";
};

//#endregion
//#region src/toolTiers.ts
const CORE = ["bcdp_help"];
const ACT = [
	"bcdp_space",
	"bcdp_navigate",
	"bcdp_click",
	"bcdp_fill",
	"bcdp_key",
	"bcdp_hover",
	"bcdp_scroll",
	"bcdp_select",
	"bcdp_check",
	"bcdp_drag",
	"bcdp_tab",
	"bcdp_status",
	"bcdp_doctor"
];
const OBSERVE = [
	"bcdp_screenshot",
	"bcdp_page_info",
	"bcdp_read_element",
	"bcdp_js",
	"bcdp_snapshot",
	"bcdp_proxy",
	"bcdp_console"
];
const WAIT = ["bcdp_wait"];
const POWER = [
	"bcdp_cdp",
	"bcdp_http",
	"bcdp_upload",
	"bcdp_download",
	"bcdp_dialog"
];
const SESSION = [
	"bcdp_captcha",
	"bcdp_wait_for_human",
	"bcdp_auth_flush",
	"bcdp_login_import",
	"bcdp_vault"
];
const ESCAPE = ["bcdp_script"];
const JUDGE = [
	"bcdp_jev_status",
	"bcdp_jev_ask",
	"bcdp_jev_frame",
	"bcdp_jev_run",
	"bcdp_jev_attempt"
];
/** 工具名 → 分级。`ego_*` 旧名（legacyEgoToolNames 别名）与 bcdp_* 同名同组。 */
const TIER_OF_TOOL = new Map([
	["core", CORE],
	["act", ACT],
	["observe", OBSERVE],
	["wait", WAIT],
	["power", POWER],
	["session", SESSION],
	["escape", ESCAPE],
	["judge", JUDGE]
].flatMap(([tier, names]) => names.map((n) => [n, tier])));
/** 去掉 `bcdp_`/`ego_` 前缀后的裸名，便于策略表保持前缀无关。 */
const bareToolName = (name$1) => name$1.replace(/^(?:bcdp|ego)_/, "");
/** 批次放行顺序（索引即 rank）。 */
const BATCH_ORDER = [
	"act",
	"observe",
	"wait"
];
/** 某工具的注入批次；非渐进制分级一律归 'act'（前缀无关）。 */
const batchOfTool = (name$1) => {
	const tier = tierOfTool(name$1);
	return BATCH_ORDER.includes(tier) ? tier : "act";
};
/**
* 工具所属分级。未登记的名字落到 `power`（最严的一档：宁可等活动解锁，也不
* 让新工具悄悄回到常驻面）；调用方应当在启动时打一条 warn，见
* `unknownTieredTools`。分级表漂移由 `tests/tool-tiers.test.ts` 的覆盖率断言
* 兜住，这里只是运行期兜底。
*/
function tierOfTool(name$1) {
	const bare = bareToolName(name$1);
	for (const [known, tier] of TIER_OF_TOOL) if (bareToolName(known) === bare) return tier;
	return "power";
}
/** 名单里所有查不到分级登记的工具名（启动自检 / 测试用）。 */
const unknownTieredTools = (names) => names.filter((n) => ![...TIER_OF_TOOL.keys()].some((k) => bareToolName(k) === bareToolName(n)));
/**
* 评审链是否「已配置」：至少有一个可用的 key。`layaUrl` 有默认值（sidecar
* 本机 8000），所以 URL 非空说明不了任何事——只有 key 才是配置证据。
* 两个 hop 独立可达，任一有 key 就算配置（见 config.ts 的 jev/laya 分离说明）。
*/
const judgeConfigured = (c) => (c.jevKey ?? "").trim() !== "" || (c.layaKey ?? "").trim() !== "";
/** 某级开关的当前极性；`core` 恒开放。 */
const tierOpen = (tier, p) => {
	switch (tier) {
		case "core": return true;
		case "act":
		case "observe":
		case "wait": return p.toolBrowse;
		case "power":
		case "session": return p.toolExtended;
		case "escape": return p.toolEscape;
		case "judge": return p.toolJudge;
	}
};
/**
* 该分级此刻是否允许注册。
*
* 四条独立闸，任一不过即封印：
* ① 本级开关（见 tierOpen）；
* ② 评审级额外要求已配 Key（没 Key 的 `bcdp_jev_*` 只能回「未配置」）；
* ③ 会话深度闸：`lazy` 下非 core 级要本会话已解锁（`sessionDepth > 0`），
*    `always` 下不设时机闸；
* ④ 批次闸：只在 act/observe/wait 三批上按 `sessionDepth` 递增放行。
*
* depth=0 时连 act 也被封，所以唯一常驻的 `bcdp_help` 必须推进本会话深度，
* 否则 lazy 模式下没有任何解锁路径（决策与收益见
* `.agents/plans/bcdp-core-narrowing/`）。
*
* `escape` 的「不吃③」豁免已移除：现在它与其它非 core 批同样等解锁。豁免时期的
* 理由是「结构化工具没覆盖时手里没逃生手段」，而现在该手段需要先调一次入口工具
* 才能拿到——代价是 ≈1,620 字符/轮，换为常驻面收窄的主要一块。
*
* 注意这里**只有分级语义**：「哪个会话解锁到第几批」由 src/toolGate.ts 决定，
* 深度由调用方按 agent 求出后传入（缺省 0 = 未解锁）。
*/
function tierAllowed(tier, p) {
	if (tier === "core") return true;
	if (!tierOpen(tier, p)) return false;
	if (tier === "judge" && !p.judgeConfigured) return false;
	if (p.injection === "always") return true;
	const depth = p.sessionDepth ?? 0;
	if (depth <= 0) return false;
	if (tier === "act" || tier === "observe" || tier === "wait") return BATCH_ORDER.indexOf(tier) < depth;
	return true;
}
/**
* 某工具此刻是否允许注册（名字 → 分级 → 策略）。
*
* 除分级闸外还叠一条 kind 闸：该通道根本翻译不了的工具不进注入面——「注入了
* 但一调就报错」比「不在列表里」更糟（模型会反复重试，错误文案还污染上下文）。
* `core` 级不参与：`bcdp_help` 是 lazy 下唯一的常驻解锁入口，也是解释「工具为何
* 不在」的唯一渠道。（`bcdp_status` 自 1.10.0 起降入 act 批——它要探通道，tabbit
* 线还会跑 diagnose，不适合当入口。）
*/
const toolAllowed = (name$1, p) => {
	const tier = tierOfTool(name$1);
	if (p.backendKind !== void 0 && tier !== "core" && !kindSupportsTool(name$1, p.backendKind)) return false;
	return tierAllowed(tier, p);
};

//#endregion
//#region src/toolGate.ts
/** 常驻入口工具（根会话唯一无条件可见的一项）。 */
const ALLOW_ENTRY = "bcdp_help";
/** 面名：本插件只有一个面（浏览器）。子代理白名单里写它 = 全开。 */
const BROWSER_SURFACE = "browser";
const createGateState = () => ({ sessions: /* @__PURE__ */ new Map() });
/** agent 的会话 key：优先 session.id，其次 id；都缺 = 空串（全局槽，永不解锁）。 */
const sessionKeyOf = (a) => {
	const sid = a?.session?.id;
	if (typeof sid === "string" && sid !== "") return sid;
	const id = a?.id;
	return typeof id === "string" ? id : "";
};
/** 委派深度（子代理 > 0）。缺失/非法一律 0（按根会话处理，fail-open）。 */
const depthOf = (a) => {
	const raw = a?.session?.header?.delegationDepth;
	return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
};
/**
* 白名单命中：工具全名（`bcdp_click`）、裸名（`click`，前缀无关）或面名
* （`browser`）任一命中即放行。undefined / 非字符串项被忽略，不抛错。
*/
function allowListed(list, tool) {
	if (!Array.isArray(list) || list.length === 0) return false;
	const bare = bareToolName(tool);
	for (const raw of list) {
		if (typeof raw !== "string") continue;
		const item = raw.trim();
		if (item === "") continue;
		if (item === tool || item === BROWSER_SURFACE) return true;
		if (bareToolName(item) === bare) return true;
	}
	return false;
}
/**
* 唯一的可见性判定。异常一律 fail-open——判定绝不能让整步准备失败。
*/
function gateAllows(agent, tool, state$1, p) {
	try {
		if (agent == null) return true;
		const child = depthOf(agent) > 0;
		if (child && !allowListed(p.subagentAllow, tool)) return false;
		if (!child && bareToolName(tool) === bareToolName(ALLOW_ENTRY)) return true;
		const tier = tierOfTool(tool);
		if (tier !== "core") {
			if (!p.tierOpen(tool)) return false;
			if (!p.kindSupports(tool)) return false;
			if (tier === "judge" && !p.judgeConfigured) return false;
		}
		if (child) return true;
		if (p.injection === "always") return true;
		const depth = state$1.sessions.get(sessionKeyOf(agent))?.depth ?? 0;
		if (depth <= 0) return false;
		if (tier === "core") return true;
		const rank = BATCH_ORDER.indexOf(batchOfTool(tool));
		if (rank >= 0) return rank < depth;
		return true;
	} catch {
		return true;
	}
}
/**
* 推进一个会话的解锁深度（幂等，封顶 BATCH_ORDER.length）。
* **没有 sessionId 的调用不解锁**：否则全局/后台调用会把所有人一起解锁。
* @returns 新的深度（0 = 未解锁）
*/
function pulseSession(state$1, sessionId, now = Date.now()) {
	if (typeof sessionId !== "string" || sessionId === "") return 0;
	const cur = state$1.sessions.get(sessionId);
	const depth = Math.min(BATCH_ORDER.length, (cur?.depth ?? 0) + 1);
	state$1.sessions.set(sessionId, {
		depth,
		lastAt: now
	});
	return depth;
}
/**
* 逐会话 idle 回收：删掉 lastAt 早于 now-ttlMs 的会话。
* @returns 被清掉的会话 key（测试与 doctor 用）
*/
function pruneSessions(state$1, ttlMs, now = Date.now()) {
	const removed = [];
	for (const [key, s] of state$1.sessions) if (now - s.lastAt >= ttlMs) {
		state$1.sessions.delete(key);
		removed.push(key);
	}
	return removed;
}
/** 任一会话解锁过？（doctor / 面板用） */
const anyUnlocked = (state$1) => {
	for (const s of state$1.sessions.values()) if (s.depth > 0) return true;
	return false;
};
/**
* 宿主是否支持 `when`（ToolRegistrationOptions）。两种判据取并：
*  - `tools.resolve` 存在（step 时激活解析器与 `when` 同批引入）；
*  - `register` 声明了两个形参（`register(def, options)`；注意带默认值的参数
*    不计入 `Function.length`，所以这只是辅助判据）。
* 判不出 = false → 调用方退化到实例级并**明确 warn**，绝不静默。
*/
function hostSupportsWhen(tools) {
	const t = tools;
	if (t == null || typeof t.register !== "function") return false;
	if (typeof t.resolve === "function") return true;
	return t.register.length >= 2;
}
/**
* 宿主是否走「作用域注册表」面（0.2.3-alpha.3+ 的 `AgentToolRegistry`）。
* 判据只有一个：`ctx.tools.include(registry)` 存在——注册表要能被宿主 include 才
* 有意义，也才谈得上「逐 agent 收窄」。
*
* 与 {@link hostSupportsWhen} 在 tag 上**互斥**（2026-12-13 七 tag 复核）：
* `<= 0.2.3-alpha.2` 是 `register(definition, {when})`、无 `include`；
* `>= 0.2.3-alpha.3` 是 `register(tool)` + `include(registry)`、**没有** `when`。
* 两条判据同时为真只可能出现在过渡型宿主上，此时 `when` 优先（它更细：逐 step）。
*/
function hostScopedRegistries(tools) {
	const t = tools;
	return t != null && typeof t.include === "function";
}
/** doctor 用的一行摘要：`mode=when|registry|legacy sessions=N depth=<sid8>=d ...`。 */
function describeGate(state$1, mode) {
	const rows = [...state$1.sessions.entries()].filter(([, s]) => s.depth > 0).sort((a, b) => b[1].lastAt - a[1].lastAt).slice(0, 4).map(([key, s]) => `${key.slice(0, 8)}=${s.depth}`);
	return `tool gate: mode=${mode} sessions=${state$1.sessions.size} depth=${rows.length > 0 ? rows.join(" ") : "none"}`;
}
/**
* 某深度下根会话应当看见的工具名（`AgentToolRegistry.set()` 的入参）：
* 直接复用 {@link gateAllows}，保证「注册表模式」与「when 模式」判定同源。
* 结果去重、保插入序，**永不含空集**——入口工具缺席等于把开关锁在门后。
*
* @param names - 候选工具全名（生产侧是已注册句柄的名字）。
* @param depth - 该会话的解锁深度（0 = 未解锁）。
* @param p - 与 agent 无关的那部分判定事实。
* @returns 收窄后的名字表。
*/
function namesAtDepth(names, depth, p) {
	const key = "\0names";
	const state$1 = { sessions: new Map([[key, {
		depth,
		lastAt: 0
	}]]) };
	const agent = {
		id: key,
		session: { id: key }
	};
	const out = [];
	for (const name$1 of names) {
		if (typeof name$1 !== "string" || name$1 === "" || out.includes(name$1)) continue;
		if (gateAllows(agent, name$1, state$1, p)) out.push(name$1);
	}
	if (!out.includes(ALLOW_ENTRY)) out.unshift(ALLOW_ENTRY);
	return out;
}

//#endregion
//#region src/toolSink.ts
/**
* 选一条路径并造出 sink。
* @param ctx - 宿主上下文（至少 ctx.tools）。
* @param hostWhen - hostSupportsWhen(ctx.tools) 的结果（A 路径判据）。
* @param namesFor - 调用方注入的「某深度下该 agent 能看见的名字」（toolSink 不反向依赖 index.ts）。
* @returns 三路 sink；mode 供 doctor 与状态行使用。
*/
function createToolSink(ctx, hostWhen, namesFor, loadRegistry = loadPipelineRegistry) {
	const tools = ctx.tools;
	if (hostWhen) return {
		mode: "when",
		register: (tool, when) => callRegister(tools, tool, when ? { when } : void 0),
		bind: () => void 0,
		sync: () => void 0
	};
	const registry = typeof tools.include === "function" ? loadRegistry(ctx) : void 0;
	if (registry === void 0) return {
		mode: "legacy",
		register: (tool) => callRegister(tools, tool, void 0),
		bind: () => void 0,
		sync: () => void 0
	};
	/** 已被注册表拒绝的 agent：保持全量可见（fail-open），不再重复 warn。 */
	const full = /* @__PURE__ */ new WeakSet();
	const setOne = (agent, names) => {
		if (agent === null || typeof agent !== "object") return;
		if (full.has(agent)) return;
		try {
			registry.set(agent, names);
		} catch (error) {
			full.add(agent);
			ctx.logger?.warn?.(`dsh-browser-cdp: tool registry refused the tool set for one agent (${error.message}); that agent keeps every bcdp_* tool visible (fail-open).`);
		}
	};
	return {
		mode: "registry",
		register: (tool) => registry.register(tool),
		bind: () => {
			if (typeof tools.include === "function") {
				const dispose = tools.include.call(tools, registry);
				ctx.effect?.(() => dispose);
			}
			const on = ctx.on;
			if (typeof on === "function") {
				const handler = (payload) => {
					const agent = payload?.agent;
					if (agent !== void 0) setOne(agent, namesFor(0));
				};
				const off = on.call(ctx, "agent/created", handler);
				if (typeof off === "function") ctx.effect?.(() => off);
			}
		},
		sync: (agent, names) => setOne(agent, names)
	};
}
/**
* 取宿主 `agents` 服务（可能不存在，也可能**读一下就抛**）。
*
* cordis 对未 `inject` 的服务做属性访问会直接抛（`cannot get property "agents"
* without inject`），`?.` 拦不住「读取本身抛错」。0.3.0-alpha.1 的 headless 实测
* 就是这样把 `bcdp_help` 整只工具打挂的（会话 JSONL：`tool/result` 原文如此）。
*
* @param ctx - 任意宿主上下文（结构型）。
* @returns 服务对象，或 `undefined`（当作「这台宿主没有该服务」）。
*/
function safeAgents(ctx) {
	try {
		return ctx?.agents;
	} catch {
		return;
	}
}
/**
* Pick the Agent a pulse should rewrite the visible set for.
*
* The calling tool already carries its own Agent (`ToolRunContext.agent`), and
* that is the only reliable source: `ctx.agents` cannot be read unless the
* plugin injects the service, and cordis throws on the read when it does not —
* `safeAgents` swallows that, so a lookup-only pulse silently never synced and
* every registry-mode host (0.2.3-alpha.3+, including 0.3.0-rc.1) stayed on the
* creation-time face. Fall back to the service for calls that carry no Agent.
* @param callingAgent - `exec.agent` of the tool call that pulsed, if any.
* @param sessionId - session id of that call, used for the fallback lookup.
* @param service - `ctx.agents` if it was readable, else undefined.
* @returns the Agent to narrow, or undefined when neither source has it.
*/
function pulseAgent(callingAgent, sessionId, service) {
	if (callingAgent !== void 0) return callingAgent;
	if (typeof sessionId !== "string" || sessionId === "") return void 0;
	return service?.get?.(sessionId);
}
/** Member call, never a detached reference: the host closes over `this`. */
function callRegister(tools, tool, options) {
	return tools.register.call(tools, tool, options);
}
const PIPELINE_SPECIFIER = "@deepseek-ai/dsh-tools/pipeline";
/**
* 惰性解析 @deepseek-ai/dsh-tools/pipeline 的 AgentToolRegistry（默认加载器）。
*
* 解析不到时**不退回实例级**：0.3.0-alpha.1 的 `include()` 只要求
* `Pick<ToolRegistry, 'get' | 'getAll'>`，所以本文件自带一个同形注册表即可，
* 逐 agent 收窄照样成立。实测（farm 0.3.0-alpha.1 格）：从插件目录
* `createRequire(import.meta.url)('@deepseek-ai/dsh-tools/pipeline')` 会解析到上层
* node_modules 的旧副本（0.2.x，无 AgentToolRegistry、`register.length === 1` 但无
* include），若把它当成「宿主不支持」就会把 38 个工具放回每个 agent——本函数存在的
* 理由就是不让一次脆弱的模块解析决定门控成败。
*/
function loadPipelineRegistry(_ctx) {
	try {
		const Ctor = resolveAgentToolRegistry();
		if (typeof Ctor === "function") {
			const reg = new Ctor();
			if (typeof reg.set === "function") return reg;
		}
	} catch {}
	return createLocalRegistry();
}
/** 取 AgentToolRegistry 构造器：先按 import.meta.url，再按宿主包根。 */
function resolveAgentToolRegistry() {
	const attempts = [() => createRequire(import.meta.url)(PIPELINE_SPECIFIER), () => createRequire(createRequire(import.meta.url).resolve("@deepseek-ai/dsh-tools/package.json"))(PIPELINE_SPECIFIER)];
	for (const attempt of attempts) try {
		const Ctor = attempt()?.AgentToolRegistry;
		if (typeof Ctor === "function") return Ctor;
	} catch {}
}
/**
* 自带的最小注册表：语义对齐宿主的 `AgentToolRegistry`——
* `set(agent, names)` 只接受**已登记**的名字（否则抛错，与宿主同文案），
* `get/getAll` 按 agent 收窄，无 scope 时给出全部（供 include 的静态名单与目录使用）。
*
* @returns 可以直接交给 `ctx.tools.include()` 的注册表。
*/
function createLocalRegistry() {
	const entries$1 = [];
	const byName = /* @__PURE__ */ new Map();
	const added = /* @__PURE__ */ new WeakMap();
	const nameOf = (tool) => String(tool?.name ?? "");
	return {
		register: (tool) => {
			const name$1 = nameOf(tool);
			if (name$1 === "" || byName.has(name$1)) throw new Error(`tool "${name$1}" is already registered`);
			entries$1.push(tool);
			byName.set(name$1, tool);
			return () => {
				const idx = entries$1.indexOf(tool);
				if (idx >= 0) entries$1.splice(idx, 1);
				byName.delete(name$1);
			};
		},
		get: (name$1, scope) => {
			if (scope !== void 0 && scope !== null && (typeof scope === "object" || typeof scope === "function") && added.get(scope)?.has(name$1) !== true) return void 0;
			return byName.get(name$1);
		},
		getAll: (scope) => {
			const all = entries$1;
			if (scope === void 0 || scope === null) return all;
			const names = typeof scope === "object" || typeof scope === "function" ? added.get(scope) : void 0;
			return names === void 0 ? [] : all.filter((tool) => names.has(String(tool.name)));
		},
		set: (agent, names) => {
			if (agent === null || typeof agent !== "object" && typeof agent !== "function") throw new Error("cannot add tools to a non-object agent");
			const unknown = names.filter((name$1) => !byName.has(name$1));
			if (unknown.length > 0) throw new Error(`cannot add unregistered tool${unknown.length > 1 ? "s" : ""} ${unknown.map((n) => `"${n}"`).join(", ")} to an Agent`);
			added.set(agent, new Set(names));
		}
	};
}

//#endregion
//#region src/ffmpeg-manifest.ts
const BTBN_TAG = "autobuild-2026-08-17-13-05";
const BTBN_BASE = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${BTBN_TAG}`;
const STATIC_BASE = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1";
const FFMPEG_MANIFEST = Object.freeze({
	"win32-x64": Object.freeze({
		provider: "btbn",
		buildId: BTBN_TAG,
		archiveType: "tar",
		size: 170641412,
		url: `${BTBN_BASE}/ffmpeg-N-126188-g426841da9d-win64-gpl.zip`,
		sha256: "423d30b197e52e20e0702278a30bc63e006cc383c968935874c4c13dda9eb299",
		executableName: "ffmpeg.exe",
		archiveExecutable: /(?:^|\/)bin\/ffmpeg\.exe$/i
	}),
	"win32-arm64": Object.freeze({
		provider: "btbn",
		buildId: BTBN_TAG,
		archiveType: "tar",
		size: 116275753,
		url: `${BTBN_BASE}/ffmpeg-N-126188-g426841da9d-winarm64-gpl.zip`,
		sha256: "451d181c0774f19dc7c30711911f3aad4f4ee4feb1cecb7b5efc1b895e093c67",
		executableName: "ffmpeg.exe",
		archiveExecutable: /(?:^|\/)bin\/ffmpeg\.exe$/i
	}),
	"linux-x64": Object.freeze({
		provider: "btbn",
		buildId: BTBN_TAG,
		archiveType: "tar",
		size: 127977972,
		url: `${BTBN_BASE}/ffmpeg-N-126188-g426841da9d-linux64-gpl.tar.xz`,
		sha256: "646080fba1f295446fdf35fbdd4bad6ab934a30f9fcb86f3e96ad50eaff06c82",
		executableName: "ffmpeg",
		archiveExecutable: /(?:^|\/)bin\/ffmpeg$/
	}),
	"linux-arm64": Object.freeze({
		provider: "btbn",
		buildId: BTBN_TAG,
		archiveType: "tar",
		size: 109615592,
		url: `${BTBN_BASE}/ffmpeg-N-126188-g426841da9d-linuxarm64-gpl.tar.xz`,
		sha256: "7cda2218fe0107e449631eb6b850146a4522ebf4ed13733010d0aada9858b119",
		executableName: "ffmpeg",
		archiveExecutable: /(?:^|\/)bin\/ffmpeg$/
	}),
	"darwin-x64": Object.freeze({
		provider: "evermeet",
		buildId: "ffmpeg-static-b6.1.1",
		archiveType: "gzip",
		size: 25296431,
		url: `${STATIC_BASE}/ffmpeg-darwin-x64.gz`,
		sha256: "929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106",
		executableName: "ffmpeg"
	}),
	"darwin-arm64": Object.freeze({
		provider: "osxexperts",
		buildId: "ffmpeg-static-b6.1.1",
		archiveType: "gzip",
		size: 19246198,
		url: `${STATIC_BASE}/ffmpeg-darwin-arm64.gz`,
		sha256: "8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa",
		executableName: "ffmpeg"
	})
});
function platformManifest(platform = process.platform, arch = process.arch) {
	return FFMPEG_MANIFEST[`${platform}-${arch}`] ?? null;
}
function rewriteGithubUrl(url, mirror = "") {
	if (!mirror || !url.startsWith("https://github.com/")) return url;
	let parsed;
	try {
		parsed = new URL(mirror);
	} catch {
		throw codedError$3("ffmpeg-mirror-invalid", "GitHub mirror must be a valid HTTPS URL");
	}
	if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) throw codedError$3("ffmpeg-mirror-invalid", "GitHub mirror must be an HTTPS base URL without credentials, query, or fragment");
	return `${parsed.toString().replace(/\/+$/, "")}${url.slice(18)}`;
}
function codedError$3(code, message) {
	const error = new Error(message);
	error.code = code;
	return error;
}

//#endregion
//#region src/ffmpeg-probe.ts
function runFfmpegProbe(path$1, argv, { spawn: spawn$1 = spawn, timeoutMs = 3e3 } = {}) {
	return new Promise((resolve$1) => {
		let child;
		let output = "";
		let settled = false;
		const finish$1 = (ok$1) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve$1({
				ok: ok$1,
				output
			});
		};
		try {
			child = spawn$1(path$1, argv, {
				shell: false,
				windowsHide: true,
				stdio: [
					"ignore",
					"pipe",
					"pipe"
				]
			});
		} catch {
			resolve$1({
				ok: false,
				output
			});
			return;
		}
		child.stdout?.on("data", (chunk) => {
			output += chunk.toString();
		});
		child.stderr?.on("data", (chunk) => {
			output += chunk.toString();
		});
		child.once("error", () => finish$1(false));
		child.once("exit", (code) => finish$1(code === 0));
		const timer = setTimeout(() => {
			try {
				child.kill("SIGTERM");
			} catch {}
			finish$1(false);
		}, timeoutMs);
	});
}
async function probeFfmpeg(path$1, { platform = process.platform, env = process.env, spawn: spawn$1 = spawn, requestedEncoder = "auto" } = {}) {
	const versionResult = await runFfmpegProbe(path$1, ["-version"], { spawn: spawn$1 });
	if (!versionResult.ok) throw codedError$2("ffmpeg-not-executable", `FFmpeg is not executable: ${path$1}`);
	const version = versionResult.output.split(/\r?\n/, 1)[0] || "FFmpeg";
	if (platform === "win32") {
		const support = await runFfmpegProbe(path$1, [
			"-hide_banner",
			"-h",
			"filter=gfxcapture"
		], { spawn: spawn$1 });
		if (!support.ok || !/Filter gfxcapture\b/.test(support.output)) throw codedError$2("ffmpeg-gfxcapture-unavailable", "FFmpeg does not support Windows gfxcapture");
	} else if (platform === "darwin") {
		const devices = await runFfmpegProbe(path$1, ["-hide_banner", "-devices"], { spawn: spawn$1 });
		if (!devices.ok || !/avfoundation/i.test(devices.output)) throw codedError$2("ffmpeg-capture-input-unavailable", "FFmpeg does not support avfoundation capture");
		const tcc = await runFfmpegProbe(path$1, [
			"-hide_banner",
			"-f",
			"avfoundation",
			"-list_devices",
			"true",
			"-i",
			""
		], { spawn: spawn$1 });
		if (!tcc.ok && isScreenRecordingDenial(tcc.output)) throw codedError$2("macos-screen-recording-permission", "grant Screen Recording to DSH in System Settings → Privacy & Security → Screen Recording");
	} else if (platform === "linux") {
		if (env.XDG_SESSION_TYPE === "wayland" || env.WAYLAND_DISPLAY) throw codedError$2("ffmpeg-platform-unsupported", "Wayland capture is not supported");
		const devices = await runFfmpegProbe(path$1, ["-hide_banner", "-devices"], { spawn: spawn$1 });
		if (!devices.ok || !/x11grab/i.test(devices.output)) throw codedError$2("ffmpeg-capture-input-unavailable", "FFmpeg does not support x11grab capture");
	}
	const encoders = requestedEncoder === "auto" ? platform === "win32" ? [
		"h264_mf",
		"h264_nvenc",
		"h264_qsv",
		"h264_amf",
		"libx264"
	] : platform === "darwin" ? ["h264_videotoolbox", "libx264"] : [
		"h264_nvenc",
		"h264_vaapi",
		"h264_qsv",
		"libx264"
	] : [requestedEncoder === "software" ? "libx264" : requestedEncoder];
	for (const encoder$1 of encoders) if ((await runFfmpegProbe(path$1, [
		"-hide_banner",
		"-loglevel",
		"error",
		"-f",
		"lavfi",
		"-i",
		"color=size=64x64:rate=1",
		"-frames:v",
		"1",
		"-c:v",
		encoder$1,
		"-f",
		"null",
		"-"
	], {
		spawn: spawn$1,
		timeoutMs: 5e3
	})).ok) return {
		version,
		encoder: encoder$1
	};
	throw codedError$2("ffmpeg-encoder-unavailable", "FFmpeg has no usable H.264 encoder");
}
/** The stderr shapes macOS emits when Screen Recording has not been granted (T16). */
function isScreenRecordingDenial(output) {
	return /Input[/]output error|Operation not permitted|not authorized/i.test(output);
}
function codedError$2(code, message) {
	const error = new Error(message);
	error.code = code;
	return error;
}

//#endregion
//#region src/ffmpeg-installation.ts
/**
* `<home>/cache/dsh-browser-cdp/ffmpeg`, under the harness home — `$DSH_HOME`
* when set, else `~/.dsh`. The optional `home` argument predates this and is
* kept for callers that pass one; it names the OS home, not the harness home.
*/
function defaultFfmpegCacheRoot(home) {
	if (home !== void 0 && home !== homedir()) return join(home, ".dsh", "cache", "dsh-browser-cdp", "ffmpeg");
	return join(pluginCacheRoot(), "ffmpeg");
}
const SHARED_MANAGERS_KEY = Symbol.for("dsh-browser-cdp.ffmpeg-installation-managers");
function getSharedManagers() {
	const existing = globalThis[SHARED_MANAGERS_KEY];
	if (existing) return existing;
	const fresh$1 = /* @__PURE__ */ new Map();
	globalThis[SHARED_MANAGERS_KEY] = fresh$1;
	return fresh$1;
}
function getSharedFfmpegInstallationManager(options = {}) {
	const platform = options.platform || process.platform;
	const arch = options.arch || process.arch;
	const cacheRoot = options.cacheRoot || defaultFfmpegCacheRoot();
	const key = `${platform}:${arch}:${cacheRoot}`;
	const managers = getSharedManagers();
	if (!managers.has(key)) managers.set(key, new FfmpegInstallationManager({
		...options,
		platform,
		arch,
		cacheRoot
	}));
	return managers.get(key);
}
var FfmpegInstallationManager = class {
	getConfig;
	platform;
	arch;
	env;
	cacheRoot;
	fetch;
	spawn;
	manifest;
	installPromise;
	checkPromise;
	checkKey;
	statusValue;
	constructor({ getConfig = () => ({}), platform = process.platform, arch = process.arch, env = process.env, cacheRoot = defaultFfmpegCacheRoot(), fetchImpl = globalThis.fetch, spawn: spawn$1 = spawn } = {}) {
		this.getConfig = getConfig;
		this.platform = platform;
		this.arch = arch;
		this.env = env;
		this.cacheRoot = cacheRoot;
		this.fetch = fetchImpl;
		this.spawn = spawn$1;
		this.manifest = platformManifest(platform, arch);
		this.installPromise = null;
		this.checkPromise = null;
		this.checkKey = null;
		this.statusValue = this.#baseStatus();
	}
	#baseStatus() {
		const unsupported = this.platform === "linux" && (this.env.XDG_SESSION_TYPE === "wayland" || this.env.WAYLAND_DISPLAY);
		return {
			state: unsupported ? "unsupported" : "missing",
			source: null,
			path: null,
			version: null,
			encoder: null,
			progress: null,
			canDownload: !unsupported && !!this.manifest,
			canSelectFfmpeg: false,
			updateAvailable: false,
			reason: unsupported ? "Wayland capture is not supported" : null,
			candidates: [],
			platform: this.platform,
			arch: this.arch,
			buildId: this.manifest?.buildId || null
		};
	}
	status() {
		return structuredClone(this.statusValue);
	}
	managedPath() {
		if (!this.manifest) return null;
		return join(this.cacheRoot, `${this.platform}-${this.arch}`, this.manifest.buildId, this.manifest.executableName);
	}
	async check({ configuredPath, requestedEncoder = "auto" } = {}) {
		if (this.installPromise) return this.status();
		const key = JSON.stringify([configuredPath ?? "", requestedEncoder]);
		if (this.checkPromise) {
			if (this.checkKey === key) return this.checkPromise;
			await this.checkPromise.catch(() => {});
		}
		if (this.statusValue.state === "unsupported") return this.status();
		this.checkKey = key;
		const promise = this.#check(configuredPath, requestedEncoder).finally(() => {
			if (this.checkPromise === promise) {
				this.checkPromise = null;
				this.checkKey = null;
			}
		});
		this.checkPromise = promise;
		return this.checkPromise;
	}
	async #check(configuredPath, requestedEncoder = "auto") {
		this.#set({
			state: "checking",
			reason: null,
			progress: null,
			canSelectFfmpeg: false
		});
		const custom = configuredPath ?? this.getConfig().ffmpegPath ?? "";
		const candidates = [];
		if (custom) candidates.push({
			source: "custom",
			path: custom
		});
		candidates.push({
			source: "system",
			path: "ffmpeg"
		});
		const managed = this.managedPath();
		if (managed) candidates.push({
			source: "managed",
			path: managed
		});
		const results = [];
		for (const candidate of candidates) try {
			const probe$6 = await probeFfmpeg(candidate.path, {
				platform: this.platform,
				env: this.env,
				spawn: this.spawn,
				requestedEncoder
			});
			results.push({
				...candidate,
				usable: true,
				version: probe$6.version,
				encoder: probe$6.encoder
			});
			this.#set({
				state: "ready",
				source: candidate.source,
				path: candidate.path,
				version: probe$6.version,
				encoder: probe$6.encoder,
				canSelectFfmpeg: true,
				canDownload: !!this.manifest,
				reason: null,
				candidates: results,
				updateAvailable: candidate.source === "managed" && !normalize(candidate.path).includes(normalize(this.manifest?.buildId || ""))
			});
			return this.status();
		} catch (error) {
			const e = error;
			results.push({
				...candidate,
				usable: false,
				code: e.code || "ffmpeg-unavailable",
				reason: e.message
			});
		}
		this.#set({
			...this.#baseStatus(),
			state: "missing",
			candidates: results,
			reason: results[0]?.reason || "No compatible FFmpeg installation was found"
		});
		return this.status();
	}
	async resolvedPath() {
		const status = this.statusValue.state === "ready" ? this.status() : await this.check();
		return status.canSelectFfmpeg ? status.path : null;
	}
	install({ githubMirror, configuredPath, requestedEncoder = "auto" } = {}) {
		if (this.installPromise) return this.installPromise;
		if (!this.manifest) return Promise.reject(codedError$1("ffmpeg-platform-unsupported", `No managed FFmpeg build for ${this.platform}-${this.arch}`));
		this.installPromise = this.#install(githubMirror ?? this.getConfig().githubMirror ?? "", configuredPath ?? this.getConfig().ffmpegPath ?? "", requestedEncoder).finally(() => {
			this.installPromise = null;
		});
		return this.installPromise;
	}
	startInstall(options = {}) {
		this.install(options).catch(() => {});
		return this.status();
	}
	async #install(githubMirror, configuredPath, requestedEncoder) {
		const manifest = this.manifest;
		const platformRoot = join(this.cacheRoot, `${this.platform}-${this.arch}`);
		const tempRoot = join(platformRoot, `.install-${randomUUID()}`);
		const archivePath = join(tempRoot, `archive.${manifest.archiveType === "gzip" ? "gz" : "pkg"}`);
		const extractedPath = join(tempRoot, manifest.executableName);
		const finalRoot = join(platformRoot, manifest.buildId);
		const finalPath = join(finalRoot, manifest.executableName);
		let releaseLock = null;
		let backup = null;
		let published = false;
		try {
			await mkdir(platformRoot, { recursive: true });
			releaseLock = await acquireInstallLock(platformRoot);
			await cleanupInterruptedInstalls(platformRoot);
			if (manifest.archiveType === "tar") await ensureTarAvailable(this.spawn);
			await mkdir(tempRoot, { recursive: true });
			const url = rewriteGithubUrl(manifest.url, githubMirror);
			this.#set({
				state: "downloading",
				reason: null,
				progress: {
					receivedBytes: 0,
					totalBytes: manifest.size,
					percent: 0
				},
				canSelectFfmpeg: false
			});
			const digest = await downloadFile(url, archivePath, {
				fetchImpl: this.fetch,
				expectedSize: manifest.size,
				onProgress: (progress) => this.#set({
					state: "downloading",
					progress
				})
			});
			this.#set({
				state: "verifying",
				progress: null
			});
			if (digest !== manifest.sha256) throw codedError$1("ffmpeg-checksum-mismatch", "Downloaded FFmpeg archive failed SHA-256 verification");
			this.#set({ state: "extracting" });
			if (manifest.archiveType === "gzip") await pipeline(createReadStream(archivePath), createGunzip(), createWriteStream(extractedPath, { mode: 493 }));
			else await extractWithTar(archivePath, tempRoot, extractedPath, manifest.archiveExecutable, this.spawn);
			if (this.platform !== "win32") await chmod(extractedPath, 493);
			if (this.platform === "darwin") await prepareMacExecutable(extractedPath, this.arch, this.spawn);
			this.#set({ state: "probing" });
			const probe$6 = await probeFfmpeg(extractedPath, {
				platform: this.platform,
				env: this.env,
				spawn: this.spawn,
				requestedEncoder
			});
			const executableSha256 = await hashFile(extractedPath);
			await writeFile(join(tempRoot, "install.json"), JSON.stringify({
				provider: manifest.provider,
				buildId: manifest.buildId,
				archiveSha256: manifest.sha256,
				executableSha256,
				installedAt: (/* @__PURE__ */ new Date()).toISOString(),
				version: probe$6.version,
				encoder: probe$6.encoder
			}, null, 2));
			await rm(archivePath, { force: true });
			backup = `${finalRoot}.old-${randomUUID()}`;
			let hadExisting = false;
			try {
				await rename(finalRoot, backup);
				hadExisting = true;
			} catch (error) {
				if (error.code !== "ENOENT") throw error;
			}
			await mkdir(dirname(finalRoot), { recursive: true });
			await rename(tempRoot, finalRoot);
			published = true;
			await access(finalPath, this.platform === "win32" ? constants.F_OK : constants.X_OK);
			if (hadExisting) await rm(backup, {
				recursive: true,
				force: true
			});
			backup = null;
			return await this.#check(configuredPath, requestedEncoder);
		} catch (error) {
			if (published) await rm(finalRoot, {
				recursive: true,
				force: true
			}).catch(() => {});
			if (backup) await rename(backup, finalRoot).catch(() => {});
			await rm(tempRoot, {
				recursive: true,
				force: true
			}).catch(() => {});
			const e = error;
			this.#set({
				state: "failed",
				reason: e.message,
				progress: null,
				canSelectFfmpeg: false,
				canDownload: true
			});
			throw error;
		} finally {
			await releaseLock?.();
		}
	}
	#set(patch) {
		this.statusValue = {
			...this.statusValue,
			...patch
		};
	}
};
async function acquireInstallLock(platformRoot) {
	const lockPath = join(platformRoot, ".install.lock");
	const token = randomUUID();
	for (let attempt = 0; attempt < 2; attempt += 1) try {
		const handle = await open(lockPath, "wx");
		await handle.writeFile(JSON.stringify({
			token,
			pid: process.pid,
			createdAt: (/* @__PURE__ */ new Date()).toISOString()
		}));
		return async () => {
			await handle.close().catch(() => {});
			if ((await readFile(lockPath, "utf8").then((text) => JSON.parse(text)).catch(() => null))?.token === token) await rm(lockPath, { force: true }).catch(() => {});
		};
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
		const owner = await readFile(lockPath, "utf8").then((text) => JSON.parse(text)).catch(() => null);
		if (!owner?.pid || !isProcessAlive(owner.pid)) {
			await rm(lockPath, { force: true });
			continue;
		}
		throw codedError$1("ffmpeg-install-busy", "Another FFmpeg installation is already running");
	}
	throw codedError$1("ffmpeg-install-busy", "Another FFmpeg installation is already running");
}
function isProcessAlive(pid) {
	try {
		process.kill(Number(pid), 0);
		return true;
	} catch (error) {
		return error?.code === "EPERM";
	}
}
async function cleanupInterruptedInstalls(platformRoot) {
	const entries$1 = await readdir(platformRoot, { withFileTypes: true }).catch((error) => {
		return error.code === "ENOENT" ? [] : Promise.reject(error);
	});
	await Promise.all(entries$1.filter((entry) => entry.isDirectory() && entry.name.startsWith(".install-")).map((entry) => rm(join(platformRoot, entry.name), {
		recursive: true,
		force: true
	})));
}
async function downloadFile(url, target, { fetchImpl = globalThis.fetch, expectedSize = null, onProgress = () => {}, maxBytes = 250 * 1024 * 1024 } = {}) {
	let current = url;
	let response;
	for (let redirects = 0; redirects <= 5; redirects += 1) {
		assertSafeDownloadUrl(current);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 15e3);
		try {
			response = await fetchImpl(current, {
				redirect: "manual",
				signal: controller.signal
			});
		} finally {
			clearTimeout(timer);
		}
		if (![
			301,
			302,
			303,
			307,
			308
		].includes(response.status)) break;
		const location = response.headers.get("location");
		if (!location) throw codedError$1("ffmpeg-download-failed", "FFmpeg download redirect omitted Location");
		current = new URL(location, current).toString();
		await response.body?.cancel().catch(() => {});
		if (!current.startsWith("https://")) throw codedError$1("ffmpeg-download-failed", "FFmpeg download refused a non-HTTPS redirect");
		if (redirects === 5) throw codedError$1("ffmpeg-download-failed", "Too many FFmpeg download redirects");
	}
	if (!response?.ok || !response.body) throw codedError$1("ffmpeg-download-failed", `FFmpeg download failed with HTTP ${response?.status || 0}`);
	const declared = Number(response.headers.get("content-length")) || expectedSize || null;
	const hash = createHash("sha256");
	const file = await open(target, "w");
	let received = 0;
	const reader = response.body.getReader();
	try {
		while (true) {
			const { done, value } = await readChunk(reader, 3e4);
			if (done) break;
			const buffer = Buffer.from(value);
			received += buffer.length;
			if (received > maxBytes) throw codedError$1("ffmpeg-download-failed", "FFmpeg archive exceeds the allowed size");
			hash.update(buffer);
			await file.write(buffer);
			onProgress({
				receivedBytes: received,
				totalBytes: declared,
				percent: declared ? Math.min(100, Math.round(received * 100 / declared)) : null
			});
		}
	} finally {
		await reader.cancel().catch(() => {});
		await file.close();
	}
	return hash.digest("hex");
}
async function ensureTarAvailable(spawn$1) {
	try {
		await runCommand("tar", ["--version"], spawn$1, 5e3);
	} catch {
		throw codedError$1("ffmpeg-extractor-unavailable", "The managed FFmpeg archive requires the system tar extractor");
	}
}
function assertSafeDownloadUrl(value) {
	const url = new URL(value);
	const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (url.protocol !== "https:" || host === "localhost" || host.endsWith(".localhost") || isPrivateIp(host)) throw codedError$1("ffmpeg-download-failed", "FFmpeg downloads require a public HTTPS destination");
}
function isPrivateIp(host) {
	const family = isIP(host);
	if (family === 4) {
		const [a, b] = host.split(".").map(Number);
		return a === 10 || a === 127 || a === 0 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168;
	}
	if (family === 6) return host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd");
	return false;
}
async function extractWithTar(archivePath, tempRoot, destination, matcher, spawn$1) {
	const matches = (await runCommand("tar", ["-tf", archivePath], spawn$1, 15e3)).stdout.split(/\r?\n/).filter(Boolean).filter((entry$1) => safeArchiveEntry(entry$1) && matcher.test(entry$1));
	if (matches.length !== 1) throw codedError$1("ffmpeg-executable-missing", `Expected one FFmpeg executable in archive, found ${matches.length}`);
	const entry = matches[0];
	await runCommand("tar", [
		"-xf",
		archivePath,
		"-C",
		tempRoot,
		entry
	], spawn$1, 6e4);
	const extracted = resolve(tempRoot, normalize(entry));
	if (!extracted.startsWith(resolve(tempRoot) + sep)) throw codedError$1("ffmpeg-archive-unsafe", "FFmpeg archive path escaped the install directory");
	await copyFile(extracted, destination);
}
function safeArchiveEntry(entry) {
	const value = entry.replaceAll("\\", "/");
	return value !== "" && !value.startsWith("/") && !/^[A-Za-z]:/.test(value) && !value.split("/").includes("..");
}
async function prepareMacExecutable(path$1, arch, spawn$1) {
	await runCommand("xattr", [
		"-d",
		"com.apple.quarantine",
		path$1
	], spawn$1, 5e3).catch(() => {});
	if (arch === "arm64") await runCommand("codesign", [
		"--force",
		"--sign",
		"-",
		path$1
	], spawn$1, 15e3).catch(() => {});
}
async function hashFile(path$1) {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path$1)) hash.update(chunk);
	return hash.digest("hex");
}
function readChunk(reader, timeoutMs) {
	return new Promise((resolvePromise, reject) => {
		const timer = setTimeout(() => reject(codedError$1("ffmpeg-download-timeout", "FFmpeg download stalled")), timeoutMs);
		reader.read().then((value) => {
			clearTimeout(timer);
			resolvePromise(value);
		}, (error) => {
			clearTimeout(timer);
			reject(error);
		});
	});
}
function runCommand(command, argv, spawn$1, timeoutMs) {
	return new Promise((resolvePromise, reject) => {
		const child = spawn$1(command, argv, {
			shell: false,
			windowsHide: true,
			stdio: [
				"ignore",
				"pipe",
				"pipe"
			]
		});
		let stdout = "";
		let stderr = "";
		let settled = false;
		const finish$1 = (callback, value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			callback(value);
		};
		child.stdout?.on("data", (chunk) => {
			stdout += chunk;
		});
		child.stderr?.on("data", (chunk) => {
			stderr += chunk;
		});
		child.once("error", (error) => finish$1(reject, error));
		child.once("exit", (code) => code === 0 ? finish$1(resolvePromise, {
			stdout,
			stderr
		}) : finish$1(reject, codedError$1("ffmpeg-archive-invalid", stderr || `${command} exited with ${code}`)));
		const timer = setTimeout(() => {
			try {
				child.kill("SIGKILL");
			} catch {}
			finish$1(reject, codedError$1("ffmpeg-archive-invalid", `${command} timed out`));
		}, timeoutMs);
	});
}
function codedError$1(code, message) {
	const error = new Error(message);
	error.code = code;
	return error;
}

//#endregion
//#region src/ref-generations.ts
/** How many generations stay resolvable. `[0]` current, `[1]` previous. */
const GENERATION_CAPACITY = 2;
/** Newest first. Exported for tests; production code goes through the helpers. */
const generations = [];
let sequence = 0;
/**
* Mint a snapshot id. The timestamp keeps ids ordered in a log; the sequence
* keeps two snapshots inside the same millisecond distinguishable, which a bare
* timestamp does not.
*/
function mintSnapId(now = Date.now()) {
	sequence += 1;
	return `snap-${now}-${sequence}`;
}
/** Record a generation and drop the ones that fell out of the window. */
function remember(snapId, backendNodeIds, lines) {
	const ids = /* @__PURE__ */ new Set();
	const anchors = /* @__PURE__ */ new Set();
	for (const id of backendNodeIds) {
		if (!Number.isFinite(id)) continue;
		ids.add(id);
		anchors.add(anchorFor(snapId, id));
	}
	const generation = {
		snapId,
		anchors,
		backendNodeIds: ids,
		lines: lines ?? /* @__PURE__ */ new Map()
	};
	const existing = generations.findIndex((entry) => entry.snapId === snapId);
	if (existing !== -1) generations.splice(existing, 1);
	generations.unshift(generation);
	generations.length = Math.min(generations.length, GENERATION_CAPACITY);
	return generation;
}
/**
* True when the snapId is still inside the window (current or previous).
* Anything older — or anything this process never minted — is stale.
*/
function isKnown(snapId) {
	return generations.some((entry) => entry.snapId === snapId);
}
function deltaBetween(sinceSnapId, current) {
	const before = generations.find((entry) => entry.snapId === sinceSnapId);
	if (!before) return null;
	const added = [];
	const removed = [];
	const changed = [];
	let unchanged = 0;
	for (const [id, line] of current.lines) {
		if (!before.lines.has(id)) {
			added.push({
				backendNodeId: id,
				line
			});
			continue;
		}
		const previous = before.lines.get(id) ?? "";
		if (previous === line) unchanged += 1;
		else changed.push({
			backendNodeId: id,
			before: previous,
			after: line
		});
	}
	for (const [id, line] of before.lines) if (!current.lines.has(id)) removed.push({
		backendNodeId: id,
		line
	});
	return {
		sinceSnapId,
		snapId: current.snapId,
		added,
		removed,
		changed,
		unchanged
	};
}
/**
* Render a delta as the text the model reads.
*
* Three lines maximum when nothing moved, and only the changed rows otherwise:
* the entire reason for this feature is that the previous tree was already paid
* for once and does not need paying for again.
*/
function renderDelta(delta) {
	const head = `delta since ${delta.sinceSnapId} -> ${delta.snapId}: +${delta.added.length} added, -${delta.removed.length} removed, ~${delta.changed.length} changed, ${delta.unchanged} unchanged`;
	if (delta.added.length === 0 && delta.removed.length === 0 && delta.changed.length === 0) return `${head}\nno changes since ${delta.sinceSnapId}`;
	const rows = [head];
	for (const entry of delta.added) rows.push(`+ ${entry.line}`);
	for (const entry of delta.removed) rows.push(`- ${entry.line}`);
	for (const entry of delta.changed) rows.push(`~ ${entry.before}  =>  ${entry.after}`);
	return rows.join("\n");
}

//#endregion
//#region src/errors.ts
/** Schema fragment for the four fields; spread into strict output schemas. */
const FAILURE_PROPS = {
	code: { type: "string" },
	retry: { type: "string" },
	actionSent: { type: "boolean" },
	hint: { type: "string" }
};
/**
* Declare the four failure fields on a strict object schema.
*
* A schema with `additionalProperties: false` that does not declare
* `FAILURE_PROPS` rejects the failure `normalizeFailure` just built: the host
* answers `"value.code" is not a declared property` and the real `error` /
* `stderr` never reaches the caller (issue #30 — bcdp_script declared `hint`
* but not `code` / `retry` / `actionSent`).
*
* Applied once in `registerTool` rather than at every definition site, so a new
* tool cannot reintroduce the gap. Non-strict and non-object schemas already
* accept unknown keys and are returned untouched (identity, so callers can
* detect "nothing to do"). Adding a key only widens what the tool may return;
* `required` and `additionalProperties: false` are preserved.
*/
function withFailureProps(schema) {
	if (schema === null || typeof schema !== "object") return schema;
	const shape = schema;
	if (shape.type !== "object" || shape.additionalProperties !== false) return schema;
	const properties = shape.properties ?? {};
	const missing = Object.entries(FAILURE_PROPS).filter(([key]) => !(key in properties));
	if (missing.length === 0) return schema;
	return {
		...shape,
		properties: {
			...properties,
			...Object.fromEntries(missing)
		}
	};
}
/**
* Tools whose failure MAY have already changed the page.
*
* Deliberately conservative: a false `actionSent` invites a blind retry that
* duplicates a submit/click, while a superfluous `true` only costs one extra
* observation. Observers (snapshot / page_info / screenshot / read_element /
* wait / help / doctor / http / jev_*) are absent on purpose.
*/
const MUTATING_TOOLS = new Set([
	"bcdp_navigate",
	"bcdp_click",
	"bcdp_fill",
	"bcdp_key",
	"bcdp_hover",
	"bcdp_select",
	"bcdp_check",
	"bcdp_drag",
	"bcdp_scroll",
	"bcdp_upload",
	"bcdp_download",
	"bcdp_dialog",
	"bcdp_space",
	"bcdp_tab",
	"bcdp_js",
	"bcdp_cdp",
	"bcdp_script",
	"bcdp_auth_flush",
	"bcdp_login_import",
	"bcdp_captcha"
]);
/** Heuristic classification from the legacy `error` / `text` strings. */
function classifyFailure(message) {
	const m = message.toLowerCase();
	if (/stale ref|belongs to an older snapshot|no longer one of the last/.test(m)) return "STALE_REF";
	if (isMoliLayoutRefusal(message)) return "BACKEND_UNSUPPORTED";
	if (/^-?32000\b|"code":-32000/.test(m)) return "BACKEND_UNSUPPORTED";
	if (/covered by|is covered|occluded|拦截遮挡/.test(m)) return "COVERED";
	if (/not supported|unsupported|not available on|被拒/.test(m)) return "BACKEND_UNSUPPORTED";
	if (/locator|not found|no such element|ref .*invalid|stale ref/.test(m)) return "LOCATOR_NOT_FOUND";
	if (/timeout|timed out|etimedout/.test(m)) return "TIMEOUT";
	if (/dialog/.test(m)) return "DIALOG_BLOCKING";
	if (/captcha|人机验证/.test(m)) return "CAPTCHA";
	if (/cross[_ -]?layer|desktop layer acted|桌面层刚动过/.test(m)) return "CROSS_LAYER_CONFLICT";
	if (/user .*control|handoff|taking over|用户.*控制/.test(m)) return "USER_CONTROLLING";
	if (/space .*(stale|gone|expired)|stale space/.test(m)) return "SPACE_STALE";
	if (/not reachable|channel is closed|econnrefused|econnreset|browser .*down|no agent browser page/.test(m)) return "BROWSER_DOWN";
	if (/navigation|net::err|failed to load|err_name_not_resolved/.test(m)) return "NAVIGATION_FAILED";
	if (/payload|no result|sentinel|no result from/.test(m)) return "NO_PAYLOAD";
	if (/required|invalid arg|expected .*got|must be/.test(m)) return "INVALID_ARGS";
	return "UNKNOWN";
}
/** What the caller should do next. Four codes are terminal on purpose. */
function retryAdvice(code) {
	if (code === "CAPTCHA" || code === "USER_CONTROLLING" || code === "BACKEND_UNSUPPORTED" || code === "INVALID_ARGS") return "never";
	if (code === "STALE_REF" || code === "COVERED" || code === "CROSS_LAYER_CONFLICT") return "reobserve";
	if (code === "TIMEOUT" || code === "LOCATOR_NOT_FOUND" || code === "NO_PAYLOAD") return "reobserve";
	return "retry";
}
/** The `-32000` layout refusal Moli answers in `mock` mode (findings §4.1-④). */
function isMoliLayoutRefusal(message) {
	return /-32000/.test(message) && /renderer layout is disabled|start moli with --lazy|--realtime/.test(message.toLowerCase());
}
/** One concrete next step per code. Generated from the code, never concatenated
* from the error string: page content is untrusted data and must not end up in
* the instruction position. The moli layout refusal gets its own hint because
* "switch backends" is the wrong advice — the same backend works with one
* setting changed. */
function hintFor(code, message) {
	return code === "BACKEND_UNSUPPORTED" && isMoliLayoutRefusal(message) ? MOLI_LAYOUT_HINT : FAILURE_HINTS[code];
}
const MOLI_LAYOUT_HINT = "把设置 moliLayout 改成 lazy 或 realtime，重开 Moli 行（mock 无布局：截图/截屏/坐标点击不可用）。";
const FAILURE_HINTS = {
	TIMEOUT: "先 bcdp_snapshot 看当前状态，再决定是否重试。",
	LOCATOR_NOT_FOUND: "重新 bcdp_snapshot 取新的 loc=，不要复用旧 ref。",
	NAVIGATION_FAILED: "核对 URL 与网络；不要连续重试同一地址。",
	DIALOG_BLOCKING: "对话框仅由触发调用处置（dialog 参数）；卡死用 bcdp_tab op=close 重建。",
	CAPTCHA: "交给人：bcdp_captcha 或 bcdp_wait_for_human。",
	USER_CONTROLLING: "停下等用户交还控制权（bcdp_space op=takeover）。",
	CROSS_LAYER_CONFLICT: "先 bcdp_page_info 重读页面（桌面侧刚动过），再重新定位后动作；不要复用旧 ref。",
	SPACE_STALE: "用 bcdp_space op=open 重建空间后重试一次。",
	BROWSER_DOWN: "跑 bcdp_doctor，确认通道与浏览器进程。",
	BACKEND_UNSUPPORTED: "读 references/recovery.md 换后端，不要重试。",
	NO_PAYLOAD: "先 bcdp_page_info 确认页面可读。",
	INVALID_ARGS: "按返回的字段要求修正参数。",
	STALE_REF: "重新 bcdp_snapshot 取当前 snapId 与新的 @N；跨调用优先用 loc=（loc 不随快照变化）。",
	COVERED: "目标被别的元素盖住（弹窗/浮层）：先关掉遮挡物或 bcdp_snapshot 找到真正可点的节点，不要重试同一坐标。",
	UNKNOWN: "先 bcdp_page_info 观察，再决定。"
};
/** True when `value` already carries an explicit classification. */
function hasExplicitContract(v) {
	return typeof v.code === "string" && typeof v.retry === "string";
}
/**
* Add the failure contract to a tool result.
*
* Success values, non-objects and already-classified failures pass through
* untouched — this is the zero-regression guarantee, and it also makes the
* wrapper idempotent when a tool (or a legacy alias) was wrapped twice.
*/
function normalizeFailure(toolName, value) {
	if (value === null || typeof value !== "object") return value;
	const v = value;
	if (v.ok !== false) return value;
	if (hasExplicitContract(v)) return value;
	const message = String(v.error ?? v.text ?? v.reason ?? "");
	const code = classifyFailure(message);
	return {
		...v,
		code,
		retry: retryAdvice(code),
		actionSent: MUTATING_TOOLS.has(toolName),
		hint: hintFor(code, message)
	};
}

//#endregion
//#region src/support/cross-layer.ts
/** The failure code, in the plugin's own vocabulary (`src/errors.ts` declares it). */
const CROSS_LAYER_CONFLICT = "CROSS_LAYER_CONFLICT";
/** Same window as the desktop half: one UI settle plus one round trip, short enough that a person's own
*  two-handed work never trips it. */
const DEFAULT_CONFLICT_WINDOW_MS = 1200;
/** Tools that WRITE to the page. Reads are exempt: looking cannot disturb anything, and refusing a read
*  would hide the very state that explains the refusal. */
const CROSS_LAYER_WRITES = new Set([
	"bcdp_click",
	"bcdp_type",
	"bcdp_key",
	"bcdp_hover",
	"bcdp_scroll",
	"bcdp_drag",
	"bcdp_upload",
	"bcdp_download",
	"bcdp_navigate",
	"bcdp_script",
	"bcdp_js",
	"bcdp_press",
	"bcdp_select_option",
	"bcdp_fill",
	"bcdp_eval",
	"bcdp_space"
]);
/**
* The verdict. Pure, so both sides and the tests agree without a clock or a file.
*
* Three answers that must not collapse into two:
*   * no timestamp      -> no conflict (nothing to conflict with);
*   * a future timestamp -> no conflict (clock skew; a wedge would be worse than a missed guard);
*   * inside the window  -> conflict, with the age and the window in the sentence.
*/
function crossLayerVerdict(input = {}) {
	const windowMs = Number.isFinite(Number(input.windowMs)) && Number(input.windowMs) >= 0 ? Number(input.windowMs) : DEFAULT_CONFLICT_WINDOW_MS;
	const now = Number.isFinite(Number(input.now)) ? Number(input.now) : Date.now();
	const raw = input.peerLastActivityAt;
	const peer = Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : null;
	if (peer === null) return {
		conflict: false,
		code: "",
		ageMs: null,
		windowMs,
		reason: "the desktop layer has no recorded activity (no timestamp) -- nothing to conflict with"
	};
	const age = now - peer;
	if (age < 0) return {
		conflict: false,
		code: "",
		ageMs: age,
		windowMs,
		reason: `the desktop layer's timestamp is ${-age}ms in the future (clock skew) -- not treated as a conflict`
	};
	if (age > windowMs) return {
		conflict: false,
		code: "",
		ageMs: age,
		windowMs,
		reason: `the desktop layer last acted ${age}ms ago, outside the ${windowMs}ms window`
	};
	return {
		conflict: true,
		code: CROSS_LAYER_CONFLICT,
		ageMs: age,
		windowMs,
		reason: `the desktop layer acted ${age}ms ago (window ${windowMs}ms), so the page may already have moved under this call; nothing was sent. Re-read the page with bcdp_page_info, then act again -- repeating the same ref is a click on whatever is there now`
	};
}
/**
* The desktop layer's last activity, from its own audit log tail.
*
* Never throws, never reads the whole file (the log grows without bound and this runs per write), and
* skips a half-written trailing line instead of reporting "no activity".
*/
function readPeerActivity(file, fs$1 = {
	existsSync,
	readFileSync
}, tailBytes = 16 * 1024) {
	if (!fs$1.existsSync(file)) return {
		at: null,
		file,
		why: "the desktop layer's audit log does not exist (never ran, or rotated away)"
	};
	let text;
	try {
		text = String(fs$1.readFileSync(file, "utf8"));
	} catch (err$1) {
		return {
			at: null,
			file,
			why: `the desktop layer's audit log could not be read (${err$1?.message ?? err$1})`
		};
	}
	const sliced = text.length > tailBytes;
	const lines = (sliced ? text.slice(text.length - tailBytes) : text).split("\n");
	const candidates = sliced ? lines.slice(1) : lines;
	for (let i = candidates.length - 1; i >= 0; i -= 1) {
		const line = candidates[i].trim();
		if (!line) continue;
		try {
			const row$1 = JSON.parse(line);
			const ts = Number(row$1?.ts);
			if (Number.isFinite(ts) && ts > 0) return {
				at: ts,
				file,
				why: ""
			};
		} catch {}
	}
	return {
		at: null,
		file,
		why: "no row in the tail carried a numeric ts"
	};
}
/** Where the desktop plugin writes: `%LOCALAPPDATA%\wpm\audit.log` (its lib/audit.js owns the path). */
function desktopAuditPath(env = process.env) {
	return join(env.LOCALAPPDATA || join(env.USERPROFILE || env.HOME || "", "AppData", "Local"), "wpm", "audit.log");
}

//#endregion
//#region src/download-source.ts
/** Generated heredocs are line-oriented; one constant keeps the builders readable. */
const NL = "\n";
/** Hard ceiling for one fetched body. A bigger answer is a bug, not a download. */
const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;
const TERMINAL_CODES = new Set([
	"bad-args",
	"no-match",
	"multiple-match",
	"bad-href",
	"non-http-url",
	"html-response",
	"not-pdf",
	"save-exists",
	"engine-unsupported",
	"fetch-unsupported"
]);
/** The next-step advice that rides with the code (mirrors errors.ts vocabulary). */
function retryForDownloadCode(code) {
	if (TERMINAL_CODES.has(code)) return "never";
	if (code === "timeout") return "reobserve";
	return "retry";
}
function downloadError(code, message) {
	return {
		ok: false,
		code,
		message,
		retry: retryForDownloadCode(code)
	};
}
/**
* The event lane heredoc. The save step is NOT allowed to swallow: a failed
* saveAs throws a message that names the path and says the file arrived but was
* not written, and an empty path() is a failure instead of a null result.
*/
function buildEventDownloadScript(input) {
	const j$2 = (value) => JSON.stringify(value);
	const trigger = input.triggerSelector !== "" ? "await page.locator(" + j$2(input.triggerSelector) + ").click()\n" : input.triggerScript !== "" ? "await page.evaluate(() => { " + input.triggerScript + " })\n" : "/* no trigger given - the download may be started by an earlier navigation */" + NL;
	const save = input.savePath !== "" ? "let __final = null" + NL + "try { __final = await __dl.saveAs(" + j$2(input.savePath) + ") }\ncatch (__e) { throw new Error(\"download save-failed: could not write \" + " + j$2(input.savePath) + " + \" — \" + (__e && __e.message ? __e.message : String(__e)) + \" (the file was downloaded but not saved; check the parent directory and permissions, then retry with savePath)\") }\n" : "let __final = null" + NL + "try { __final = await __dl.path() }\ncatch (__e) { throw new Error(\"download path-failed: \" + (__e && __e.message ? __e.message : String(__e))) }\nif (!__final) throw new Error(\"download path-failed: the runtime reported no local path and no error — treat the file as unavailable and re-trigger the download\")\n";
	return input.pre + "const __dlPromise = page.waitForEvent(\"download\", { timeout: " + input.timeoutMs + " })\n" + trigger + "const __dl = await __dlPromise\nconst __name = typeof __dl.suggestedFilename === \"function\" ? __dl.suggestedFilename() : null\nconst __url = typeof __dl.url === \"function\" ? __dl.url() : null\n" + save + "console.log('" + input.sentinel + "' + JSON.stringify({ ok: true, path: __final, suggestedFilename: __name, url: __url }))\n";
}
const asText = (value) => typeof value === "string" ? value.trim() : "";
/**
* Decide which lane this call takes. The two fetch params are mutually
* exclusive with each other AND with the click-trigger params: one contract
* clicks and waits, the other reads bytes — merging them would let a caller ask
* for two different things in one call.
*/
function parseFetchSource(args) {
	const url = asText(args.url);
	const linkSelector = asText(args.linkSelector);
	const savePath = asText(args.savePath);
	if (url === "" && linkSelector === "") return {
		ok: true,
		enabled: false
	};
	if (url !== "" && linkSelector !== "") return downloadError("bad-args", "give either url (a fetch target) or linkSelector (read an anchor href from the page), not both — they are two different lanes");
	const lane = url !== "" ? "url" : "linkSelector";
	if (asText(args.triggerSelector) !== "" || asText(args.triggerScript) !== "") return downloadError("bad-args", lane + " reads the resource directly; it cannot be combined with triggerSelector/triggerScript (that is the click-and-wait lane). Drop the trigger params.");
	if (savePath === "") return downloadError("bad-args", lane + " mode has no download temp file to fall back on, so savePath is required (absolute path to write).");
	if (url !== "") {
		let parsed;
		try {
			parsed = new URL(url);
		} catch {
			return downloadError("bad-args", "url must be an absolute http(s) URL; for a relative link on the page use linkSelector, which resolves it against the page location (got: " + url + ")");
		}
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return downloadError("non-http-url", "url must be http(s) — " + parsed.protocol + " cannot be fetched from the browser network stack");
		return {
			ok: true,
			enabled: true,
			mode: "url",
			url: parsed.href,
			savePath
		};
	}
	return {
		ok: true,
		enabled: true,
		mode: "link",
		linkSelector,
		savePath
	};
}
function buildHrefProbeScript(input) {
	return input.pre + "const __probe = await page.evaluate((sel) => {\n  const list = Array.from(document.querySelectorAll(sel))\n  const first = list.length === 1 ? list[0] : null\n  const attr = first ? first.getAttribute(\"href\") : null\n  let href = null\n  if (attr) { try { href = new URL(attr, location.href).href } catch (e) { href = null } }\n  return { n: list.length, attr: attr, href: href }\n}, " + JSON.stringify(input.selector) + ")\nconsole.log('" + input.sentinel + "' + JSON.stringify({ ok: true, n: __probe.n, attr: __probe.attr, href: __probe.href }))\n";
}
/** Turn the probe payload into one absolute href or a coded refusal. */
function parseHrefProbe(value) {
	if (value === null || typeof value !== "object") return downloadError("probe-failed", "the page did not answer the href probe (no result line). Re-run bcdp_page_info to confirm a page is open, then retry.");
	const payload = value;
	const n = typeof payload.n === "number" ? payload.n : Number(payload.n);
	if (!Number.isFinite(n)) return downloadError("probe-failed", "the href probe result carried no match count — the page script was replaced or blocked. Reload the page and retry.");
	if (n === 0) return downloadError("no-match", "linkSelector matched nothing on the current page. Read the real href from the page: bcdp_snapshot to find the current element, or pass the absolute url instead.");
	if (n > 1) return downloadError("multiple-match", "linkSelector matched " + n + " elements; bcdp_download needs exactly one. Read the real href from the page (bcdp_snapshot) and narrow the selector, or pass the absolute url instead.");
	const href = typeof payload.href === "string" ? payload.href.trim() : "";
	const attr = typeof payload.attr === "string" ? payload.attr.trim().toLowerCase() : "";
	if (href === "" || attr.startsWith("javascript:") || attr.startsWith("#")) return downloadError("bad-href", "the matched element has no fetchable href (" + (attr === "" ? "no href attribute" : attr) + "). Read the real href from the page: it may be a JS-only button — use bcdp_script to fetch from the page, or pass an absolute url.");
	if (!/^https?:/i.test(href)) return downloadError("non-http-url", "the matched href resolves to " + href + ", which is not http(s) and cannot be fetched from the browser network stack");
	return {
		ok: true,
		href
	};
}
const ENDPOINT_TIMEOUT_MS = 2e3;
async function probeWebSocketDebuggerUrl(base) {
	try {
		const response = await fetch(base.replace(/\/+$/, "") + "/json/version", { signal: AbortSignal.timeout(ENDPOINT_TIMEOUT_MS) });
		if (!response.ok) return null;
		const payload = await response.json();
		return typeof payload.webSocketDebuggerUrl === "string" ? payload.webSocketDebuggerUrl : null;
	} catch {
		return null;
	}
}
/**
* Which CDP websocket this call may use. Only an ACTIVE cdp link has one: the
* ego-cli / tabbit / lightpanda / obscura channels speak their own protocol and
* expose no browser endpoint, so they answer engine-unsupported instead of
* pretending.
*/
async function resolveDownloadEndpoint(link, probe$6 = probeWebSocketDebuggerUrl) {
	const kind = typeof link?.kind === "string" ? link.kind : "";
	if (!link || kind !== "cdp") return downloadError("engine-unsupported", "the active channel is " + (kind === "" ? "not a CDP endpoint" : kind) + "; there is no CDP endpoint to fetch the bytes from. Switch the active link to a cdp target, or read the resource in-page with bcdp_script (page.fetch).");
	const raw = typeof link.endpoint === "string" ? link.endpoint.trim() : "";
	if (raw === "") return downloadError("engine-unsupported", "the active cdp link has an empty endpoint; open the browser or re-point the link, then retry.");
	if (/^wss?:/i.test(raw)) return {
		ok: true,
		wsUrl: raw
	};
	if (!/^https?:/i.test(raw)) return downloadError("engine-unsupported", "the cdp endpoint " + raw + " is neither http(s) nor ws(s); cannot derive a debugger websocket from it.");
	const wsUrl = await probe$6(raw);
	if (wsUrl === null) return downloadError("fetch-failed", "the cdp endpoint " + raw + " did not answer /json/version, so there is no live browser to fetch from. Start the browser (bcdp_status) and retry.");
	return {
		ok: true,
		wsUrl
	};
}
/** Same shape as browser-fetch defaultConnect (kept local: see the file header). */
const defaultDownloadConnect = async (wsUrl, timeoutMs) => {
	const WsImpl = globalThis.WebSocket;
	if (!WsImpl) throw new Error("global WebSocket is unavailable (Node >= 22 required)");
	const ws = new WsImpl(wsUrl);
	await new Promise((resolve$1, reject) => {
		const timer = setTimeout(() => reject(/* @__PURE__ */ new Error("CDP websocket open timed out: " + wsUrl)), timeoutMs);
		ws.addEventListener("open", () => {
			clearTimeout(timer);
			resolve$1();
		}, { once: true });
		ws.addEventListener("error", () => {
			clearTimeout(timer);
			reject(/* @__PURE__ */ new Error("CDP websocket connect failed: " + wsUrl));
		}, { once: true });
	});
	return {
		client: new CdpClient(ws),
		close: () => {
			try {
				ws.close();
			} catch {}
		}
	};
};
/** %PDF- magic, else an HTML sniff, else opaque binary. */
function sniffContentType(bytes) {
	if (bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
	const head = bytes.subarray(0, 1024).toString("latin1").replace(/^\uFEFF/, "").trimStart().toLowerCase();
	if (head.startsWith("<!doctype html") || head.startsWith("<html") || head.startsWith("<") && /<(head|body|title|meta)\b/.test(head)) return "text/html";
	return "application/octet-stream";
}
const isCommandMissing = (error) => /wasn't found|was not found|method not found|not supported/i.test(String(error?.message ?? error));
/**
* Fetch url as bytes through the browser's own network stack.
*
* The primary route is Network.loadNetworkResource: it reads the resource with
* the profile cookie jar (includeCredentials: true), does NOT navigate, and
* hands back a stream we drain in chunks so a large body never materializes as
* one string. Only when that command does not exist does it fall back to
* navigate + Page.getResourceContent; a real failure is reported as-is, never
* silently downgraded.
*/
async function fetchUrlBytes(input) {
	const timeoutMs = Math.max(1e3, Math.min(input.timeoutMs ?? 3e4, 12e4));
	const connect$2 = input.connect ?? defaultDownloadConnect;
	let conn = null;
	let targetId = "";
	try {
		try {
			conn = await connect$2(input.wsUrl, 5e3);
		} catch (error) {
			return downloadError("fetch-failed", "could not open the CDP connection (" + String(error?.message ?? error) + "). Start the browser (bcdp_status) and retry.");
		}
		const client = conn.client;
		const created = await client.call("Target.createTarget", {
			url: "about:blank",
			background: true
		}, void 0, Math.min(timeoutMs, 15e3));
		targetId = typeof created?.targetId === "string" ? created.targetId : "";
		if (targetId === "") return downloadError("fetch-failed", "the browser refused to open a background tab (Target.createTarget returned no targetId). Use bcdp_tab op=list to see whether the tab limit is reached.");
		const attached = await client.call("Target.attachToTarget", {
			targetId,
			flatten: true
		}, void 0, Math.min(timeoutMs, 15e3));
		const sessionId = typeof attached?.sessionId === "string" ? attached.sessionId : "";
		if (sessionId === "") return downloadError("fetch-failed", "the browser opened a tab but refused to attach a CDP session to it.");
		let primary = null;
		try {
			primary = await loadResource(client, sessionId, input.url, timeoutMs);
			if (primary.ok) return primary;
		} catch (error) {
			if (!isCommandMissing(error)) return downloadError("fetch-failed", "Network.loadNetworkResource failed: " + String(error?.message ?? error));
		}
		if (primary !== null && primary.ok === false && primary.code !== "fetch-unsupported") return primary;
		return await navigateResource(client, sessionId, input.url, timeoutMs);
	} catch (error) {
		const message = String(error?.message ?? error);
		return downloadError(/timed out|timeout/i.test(message) ? "timeout" : "fetch-failed", "fetch failed: " + message);
	} finally {
		if (conn !== null) {
			if (targetId !== "") await conn.client.call("Target.closeTarget", { targetId }, void 0, 5e3).catch(() => null);
			conn.close();
		}
	}
}
async function readStream(client, sessionId, handle, timeoutMs) {
	const chunks = [];
	let total = 0;
	for (;;) {
		const chunk = await client.call("IO.read", { handle }, sessionId, timeoutMs);
		const data = typeof chunk?.data === "string" ? chunk.data : "";
		const buffer = chunk?.base64Encoded === false ? Buffer.from(data, "utf8") : Buffer.from(data, "base64");
		total += buffer.length;
		if (total > MAX_DOWNLOAD_BYTES) {
			await client.call("IO.close", { handle }, sessionId, 5e3).catch(() => null);
			return downloadError("too-large", "the resource is larger than " + Math.round(MAX_DOWNLOAD_BYTES / 1024 / 1024) + "MB; bcdp_download will not buffer it in memory. Fetch it with curl or your own tool instead.");
		}
		chunks.push(buffer);
		if (chunk?.eof === true) break;
	}
	await client.call("IO.close", { handle }, sessionId, 5e3).catch(() => null);
	return Buffer.concat(chunks, total);
}
async function loadResource(client, sessionId, url, timeoutMs) {
	const tree = await client.call("Page.getFrameTree", {}, sessionId, timeoutMs);
	const frameId = typeof tree?.frameTree?.frame?.id === "string" ? tree.frameTree.frame.id : "";
	if (frameId === "") return downloadError("fetch-unsupported", "the background tab reported no main frame; cannot load the resource.");
	const resource = (await client.call("Network.loadNetworkResource", {
		frameId,
		url,
		options: {
			includeCredentials: true,
			disableCache: true
		}
	}, sessionId, timeoutMs))?.resource ?? {};
	if (resource.success !== true) {
		const reason = typeof resource.netErrorName === "string" && resource.netErrorName !== "" ? resource.netErrorName : "unknown network error";
		return downloadError("fetch-failed", "the browser could not load " + url + " (" + reason + "). Check the URL and the login state, then retry.");
	}
	const status = typeof resource.httpStatusCode === "number" ? resource.httpStatusCode : 200;
	if (status < 200 || status >= 300) return downloadError("http-status", "the server answered " + status + " for " + url + ". A login wall or a moved resource looks like this: open the page in the browser, confirm you are signed in, then retry.");
	const handle = typeof resource.stream === "string" ? resource.stream : "";
	if (handle === "") return downloadError("fetch-unsupported", "Network.loadNetworkResource returned no stream handle on this build; the navigate fallback will be tried.");
	const bytes = await readStream(client, sessionId, handle, timeoutMs).catch((error) => downloadError("fetch-failed", "could not drain the resource stream: " + String(error?.message ?? error)));
	if (!Buffer.isBuffer(bytes)) return bytes;
	return {
		ok: true,
		status,
		contentType: sniffContentType(bytes),
		bytes,
		finalUrl: url,
		via: "load-resource"
	};
}
async function navigateResource(client, sessionId, url, timeoutMs) {
	try {
		await client.call("Page.enable", {}, sessionId, timeoutMs);
		const loaded = new Promise((resolve$1) => {
			const off = client.on("Page.loadEventFired", () => {
				off();
				resolve$1();
			});
			setTimeout(() => {
				off();
				resolve$1();
			}, Math.min(timeoutMs, 15e3)).unref?.();
		});
		const nav = await client.call("Page.navigate", { url }, sessionId, timeoutMs);
		if (typeof nav?.errorText === "string" && nav.errorText !== "") return downloadError("fetch-failed", "the browser refused to navigate to " + url + " (" + nav.errorText + ").");
		await loaded;
		const tree = await client.call("Page.getFrameTree", {}, sessionId, timeoutMs);
		const frameId = typeof tree?.frameTree?.frame?.id === "string" ? tree.frameTree.frame.id : "";
		const finalUrl = typeof tree?.frameTree?.frame?.url === "string" && tree.frameTree.frame.url !== "" ? tree.frameTree.frame.url : url;
		if (frameId === "") return downloadError("fetch-unsupported", "the navigated tab reported no main frame; cannot read the resource body.");
		const got = await client.call("Page.getResourceContent", {
			frameId,
			url: finalUrl
		}, sessionId, timeoutMs);
		const content = typeof got?.content === "string" ? got.content : "";
		if (content === "") return downloadError("fetch-unsupported", "this browser build supports neither Network.loadNetworkResource nor a readable Page.getResourceContent for " + finalUrl + ". Read it in-page with bcdp_script (page.fetch) instead.");
		const bytes = got?.base64Encoded === true ? Buffer.from(content, "base64") : Buffer.from(content, "utf8");
		return {
			ok: true,
			status: 200,
			contentType: sniffContentType(bytes),
			bytes,
			finalUrl,
			via: "navigate"
		};
	} catch (error) {
		if (isCommandMissing(error)) return downloadError("fetch-unsupported", "this browser build supports neither Network.loadNetworkResource nor Page.getResourceContent, so bcdp_download cannot fetch " + url + " directly. Use bcdp_script with page.fetch instead.");
		return downloadError("fetch-failed", "the navigate fallback failed: " + String(error?.message ?? error));
	}
}
/**
* Write the fetched body without ever leaving a half file or clobbering one.
*
* Order matters and is asserted by tests: content checks first (a refusal
* writes nothing), then the no-overwrite guard, then the parent directory is
* created, then the body lands in a temp sibling and is renamed into place. The
* mkdir is issue #35 root cause — saveAs only copies and never created the
* parent, so a missing directory surfaced as ENOENT.
*/
async function saveBytes(input) {
	const savePath = input.savePath.trim();
	if (savePath === "") return downloadError("bad-args", "savePath is required.");
	const bytes = input.bytes;
	if (bytes.length === 0) return downloadError("empty-body", "the server answered with an empty body for this request — nothing was written to " + savePath + ".");
	if ((input.contentType ?? sniffContentType(bytes)).toLowerCase().includes("text/html")) {
		const preview = bytes.subarray(0, 200).toString("utf8").replace(/\s+/g, " ").trim().slice(0, 120);
		return downloadError("html-response", "the server answered with an HTML page instead of a file — usually a login wall or a redirect gateway. Sign in in the browser (bcdp_wait_for_human), confirm the link needs no session, then retry. Nothing was written to " + savePath + ". Page starts with: " + preview);
	}
	if (/\.pdf$/i.test(savePath) && !(bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1") === "%PDF-")) return downloadError("not-pdf", "savePath ends in .pdf but the body is not a PDF (first bytes: " + bytes.subarray(0, 24).toString("hex") + "). The server may be returning an error document or a different file; nothing was written to " + savePath + ".");
	if (await fsp.stat(savePath).then(() => true, () => false)) return downloadError("save-exists", savePath + " already exists; bcdp_download never overwrites a file. Pick another savePath (or delete the old file) and retry.");
	const temp = savePath + ".part-" + process.pid + "-" + Math.random().toString(36).slice(2, 8);
	try {
		await fsp.mkdir(path.dirname(savePath), { recursive: true });
		await fsp.writeFile(temp, bytes);
		await fsp.rename(temp, savePath);
		return {
			ok: true,
			path: savePath,
			bytes: bytes.length
		};
	} catch (error) {
		await fsp.rm(temp, { force: true }).catch(() => null);
		const message = String(error?.message ?? error);
		return downloadError("save-failed", "could not write " + savePath + ": " + message + ". Check the directory permissions and that the path is on a writable volume, then retry.");
	}
}

//#endregion
//#region src/cookie-vault.ts
/** The only schema version this build understands. */
const VAULT_VERSION = 1;
/** Where the vault lives, plus the two scratch names an atomic write needs. */
function vaultPaths(stateDir) {
	const file = join(stateDir && stateDir !== "" ? stateDir : resolveEgoStateDir(), "cookie-vault.json");
	return {
		file,
		tmp: `${file}.tmp`,
		bak: `${file}.bak`
	};
}
function emptyVault() {
	return {
		version: VAULT_VERSION,
		domains: {}
	};
}
/**
* Read the vault. Never throws: a missing, empty or corrupt main file falls back
* to the `.bak` snapshot of the previous write, and only then to an empty vault.
*/
async function readVault(stateDir) {
	const { file, bak } = vaultPaths(stateDir);
	return parseVaultFile(file) ?? parseVaultFile(bak) ?? emptyVault();
}
/**
* Replace the vault atomically: write `.tmp`, keep the previous file as `.bak`,
* then rename — a crash mid-write leaves either the old file or the old backup,
* never a half-written JSON.
*/
async function writeVault(vault, stateDir) {
	const { file, tmp, bak } = vaultPaths(stateDir);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(tmp, JSON.stringify({
		version: VAULT_VERSION,
		domains: vault?.domains ?? {}
	}, null, 2), "utf8");
	if (existsSync(file)) try {
		copyFileSync(file, bak);
	} catch {}
	renameSync(tmp, file);
	applyFileMode(file);
}
/**
* Merge cookies into the vault. Same `name + domain + path` replaces in place,
* everything else appends; a cookie that fails validation is counted, not thrown.
*/
async function upsertCookies(cookies, stateDir) {
	const vault = await readVault(stateDir);
	const now = Math.floor(Date.now() / 1e3);
	let added = 0;
	let replaced = 0;
	let skipped = 0;
	for (const raw of cookies) {
		const cookie = normalizeCookie(raw);
		if (!cookie) {
			skipped += 1;
			continue;
		}
		const key = domainKey(cookie.domain);
		const bucket = vault.domains[key] ?? {
			domain: cookie.domain,
			cookies: [],
			updatedAt: now
		};
		const at = bucket.cookies.findIndex((held) => held.name === cookie.name && held.domain === cookie.domain && held.path === cookie.path);
		if (at >= 0) {
			bucket.cookies[at] = cookie;
			replaced += 1;
		} else {
			bucket.cookies.push(cookie);
			added += 1;
		}
		bucket.updatedAt = now;
		vault.domains[key] = bucket;
	}
	if (added + replaced > 0) await writeVault(vault, stateDir);
	return {
		added,
		replaced,
		skipped
	};
}
/** A session cookie (`expires` absent or 0) never expires; only a positive past epoch does. */
function isExpired(cookie, now = Math.floor(Date.now() / 1e3)) {
	return typeof cookie.expires === "number" && cookie.expires > 0 && cookie.expires <= now;
}
/** Drop every expired cookie; a bucket that empties disappears with them. */
async function purgeExpired(stateDir, now = Math.floor(Date.now() / 1e3)) {
	const vault = await readVault(stateDir);
	let removed = 0;
	for (const [key, bucket] of Object.entries(vault.domains)) {
		const kept = bucket.cookies.filter((cookie) => !isExpired(cookie, now));
		removed += bucket.cookies.length - kept.length;
		if (kept.length === 0) delete vault.domains[key];
		else if (kept.length !== bucket.cookies.length) {
			bucket.cookies = kept;
			bucket.updatedAt = now;
		}
	}
	if (removed > 0) await writeVault(vault, stateDir);
	return { removed };
}
/** Forget one domain bucket. Returns whether anything was there. */
async function removeDomain(domain, stateDir) {
	const vault = await readVault(stateDir);
	const key = domainKey(domain);
	if (!vault.domains[key]) return false;
	delete vault.domains[key];
	await writeVault(vault, stateDir);
	return true;
}
/**
* One row per domain — counts and timestamps only, **never a value**: this is
* what the panel and the tools render.
*/
async function listDomains(stateDir) {
	const vault = await readVault(stateDir);
	return Object.values(vault.domains).map((bucket) => {
		const stamps = bucket.cookies.map((cookie) => cookie.capturedAt).filter((n) => Number.isFinite(n) && n > 0);
		return {
			domain: bucket.domain,
			count: bucket.cookies.length,
			oldest: stamps.length > 0 ? Math.min(...stamps) : 0,
			newest: stamps.length > 0 ? Math.max(...stamps) : 0
		};
	}).sort((a, b) => a.domain.localeCompare(b.domain));
}
/**
* Restrict the vault to its owner (0600). Windows has no chmod — there the file
* inherits the profile directory's ACL and the panel says "stored in clear text"
* instead of promising a mode (rc.21).
*/
function applyFileMode(file, platform = process.platform) {
	if (platform === "win32") return;
	try {
		chmodSync(file, 384);
	} catch {}
}
/** Domain bucket key: no leading dot, lower case — `.A.com` and `a.com` share one bucket. */
function domainKey(domain) {
	return String(domain || "").replace(/^\./, "").trim().toLowerCase();
}
function parseVaultFile(file) {
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return null;
	}
	if (text.trim() === "") return null;
	try {
		return normalizeVault(JSON.parse(text));
	} catch {
		return null;
	}
}
function normalizeVault(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const box = raw;
	const src = box.domains && typeof box.domains === "object" && !Array.isArray(box.domains) ? box.domains : {};
	const domains = {};
	for (const [key, value] of Object.entries(src)) {
		if (!value || typeof value !== "object") continue;
		const bucket = value;
		const cookies = [];
		for (const entry of Array.isArray(bucket.cookies) ? bucket.cookies : []) {
			const cookie = normalizeCookie(entry);
			if (cookie) cookies.push(cookie);
		}
		if (cookies.length === 0) continue;
		domains[key] = {
			domain: typeof bucket.domain === "string" && bucket.domain !== "" ? bucket.domain : key,
			cookies,
			updatedAt: typeof bucket.updatedAt === "number" ? bucket.updatedAt : 0
		};
	}
	return {
		version: VAULT_VERSION,
		domains
	};
}
/** Validate one stored cookie. A cookie without name / domain / value is dropped, not repaired. */
function normalizeCookie(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const c = raw;
	if (typeof c.name !== "string" || c.name === "") return null;
	if (typeof c.domain !== "string" || c.domain === "") return null;
	if (typeof c.value !== "string") return null;
	const out = {
		name: c.name,
		value: c.value,
		domain: c.domain,
		path: typeof c.path === "string" && c.path !== "" ? c.path : "/",
		capturedAt: typeof c.capturedAt === "number" ? c.capturedAt : 0
	};
	if (typeof c.expires === "number" && c.expires > 0) out.expires = c.expires;
	if (c.httpOnly === true) out.httpOnly = true;
	if (c.secure === true) out.secure = true;
	if (c.sameSite === "Strict" || c.sameSite === "Lax" || c.sameSite === "None") out.sameSite = c.sameSite;
	if (typeof c.source === "string" && c.source !== "") out.source = c.source;
	return out;
}

//#endregion
//#region src/proxy-tool.ts
const PROXY_OPS = ["probe", "status"];
/** One candidate, flattened for the model: verdict + both endpoint codes/timings. */
function row(candidate) {
	return {
		proxy: candidate.raw,
		verdict: candidate.verdict,
		reachable: candidate.reachable,
		overseas: {
			ok: candidate.overseas.verdict === "ok",
			code: candidate.overseas.code,
			ms: candidate.overseas.ms
		},
		domestic: {
			ok: candidate.domestic.verdict === "ok",
			code: candidate.domestic.code,
			ms: candidate.domestic.ms
		},
		checkedAt: candidate.checkedAt
	};
}
async function runProxyOp(op, config, deps = {}) {
	if (op === "status") {
		const cached = peekProxyProbeCache(config.group, config.timeoutMs);
		return {
			ok: true,
			mode: config.mode,
			group: config.group,
			cached: cached !== null,
			candidates: cached === null ? [] : cached.map(row),
			...cached === null ? { note: "not probed yet — run op=probe (status never touches the network)" } : {}
		};
	}
	if (op !== "probe") return {
		ok: false,
		error: `unsupported op "${String(op)}" — use one of ${PROXY_OPS.join("|")}`
	};
	if (config.group.length === 0) return {
		ok: true,
		mode: config.mode,
		group: [],
		candidates: [],
		note: "proxyGroup is empty — traffic goes direct"
	};
	clearProxyProbeCache();
	const candidates = await probeProxyGroup(config.group, {
		timeoutMs: config.timeoutMs,
		...deps.probe ? { deps: deps.probe } : {}
	});
	const overseas = await selectEgressProxy({
		proxyMode: config.mode,
		proxyGroup: config.group,
		proxyProbeTimeoutMs: config.timeoutMs
	}, "overseas", { ...deps.probe ? { deps: deps.probe } : {} });
	return {
		ok: true,
		mode: config.mode,
		group: config.group,
		candidates: candidates.map(row),
		active: overseas.proxy,
		degraded: overseas.degraded,
		reason: overseas.reason
	};
}

//#endregion
//#region src/cookie-bridge.ts
const CONNECT_TIMEOUT_MS = 1e4;
/** Open a CDP websocket and wrap it in the shared client. Mirrors login-import.ts, one socket. */
async function connectCdp(wsUrl, timeoutMs) {
	const WsImpl = globalThis.WebSocket;
	if (!WsImpl) throw new Error("global WebSocket is unavailable (Node >= 22 required)");
	if (!/^wss?:\/\//.test(wsUrl)) throw new Error("bridge endpoint must be a ws:// or wss:// URL");
	const ws = new WsImpl(wsUrl);
	await new Promise((resolve$1, reject) => {
		const timer = setTimeout(() => reject(/* @__PURE__ */ new Error("CDP websocket open timed out")), timeoutMs);
		ws.addEventListener("open", () => {
			clearTimeout(timer);
			resolve$1();
		}, { once: true });
		ws.addEventListener("error", () => {
			clearTimeout(timer);
			reject(/* @__PURE__ */ new Error("CDP websocket connect failed"));
		}, { once: true });
	});
	return {
		client: new CdpClient(ws),
		close: () => {
			try {
				ws.close();
			} catch {}
		}
	};
}
/** CDP cookie → vault cookie. `null` for an entry the vault would reject anyway. */
function toVaultCookie(raw, label, capturedAt) {
	if (!raw || typeof raw.name !== "string" || raw.name === "") return null;
	if (typeof raw.value !== "string" || typeof raw.domain !== "string" || raw.domain === "") return null;
	const cookie = {
		name: raw.name,
		value: raw.value,
		domain: raw.domain,
		path: typeof raw.path === "string" && raw.path !== "" ? raw.path : "/",
		capturedAt
	};
	if (typeof raw.expires === "number" && raw.expires > 0 && raw.session !== true) cookie.expires = raw.expires;
	if (raw.httpOnly === true) cookie.httpOnly = true;
	if (raw.secure === true) cookie.secure = true;
	if (raw.sameSite === "Strict" || raw.sameSite === "Lax" || raw.sameSite === "None") cookie.sameSite = raw.sameSite;
	cookie.source = label;
	return cookie;
}
/**
* Read the source browser's cookies over CDP and merge them into the vault.
*
* Never throws: a bad URL, a dead socket or a CDP error comes back as
* `{ ok: false, error }`. `degraded` is set when the carried snapshot cannot be
* complete — today that means "no CDP, document.cookie only", which the caller
* must surface instead of pretending the session moved.
*/
async function captureCookiesToVault(source, stateDir, deps = {}) {
	const wsUrl = String(source?.wsUrl || "").trim();
	if (wsUrl === "") return {
		ok: false,
		captured: 0,
		domains: [],
		degraded: false,
		error: "missing CDP websocket URL"
	};
	const connect$2 = deps.connect ?? connectCdp;
	const now = deps.now ?? Date.now;
	let session = null;
	try {
		session = await connect$2(wsUrl, CONNECT_TIMEOUT_MS);
		const answer = await session.client.call("Storage.getCookies");
		const matched = (Array.isArray(answer?.cookies) ? answer.cookies : []).filter((cookie) => cookieMatchesDomains(cookie.domain, source.domains || []));
		const capturedAt = Math.floor(now() / 1e3);
		const label = source.label || "imported";
		const cookies = matched.map((cookie) => toVaultCookie(cookie, label, capturedAt)).filter((cookie) => cookie !== null);
		const written = await upsertCookies(cookies, stateDir);
		const domains = [...new Set(cookies.map((cookie) => cookie.domain))].sort();
		return {
			ok: true,
			captured: written.added + written.replaced,
			domains
		};
	} catch (error) {
		return {
			ok: false,
			captured: 0,
			domains: [],
			degraded: false,
			error: error?.message || "capture failed"
		};
	} finally {
		try {
			session?.close();
		} catch {}
	}
}
/**
* Push the vault into the target browser.
*
* Two rules that are not negotiable (spec 约束): a cookie is only injected into a
* domain it was captured from — asking for \`a.com\` must never hand \`b.com\`'s
* session to the target — and an expired cookie is skipped, not revived
* (\`skippedExpired\` is reported so the panel can say why the count is short).
*/
async function injectCookiesFromVault(target, stateDir, deps = {}) {
	const wsUrl = String(target?.wsUrl || "").trim();
	if (wsUrl === "") return {
		ok: false,
		injected: 0,
		skippedExpired: 0,
		error: "missing CDP websocket URL"
	};
	const now = Math.floor((deps.now ?? Date.now)() / 1e3);
	const vault = await readVault(stateDir);
	const params = [];
	let skippedExpired = 0;
	for (const bucket of Object.values(vault.domains)) for (const cookie of bucket.cookies) {
		if (!cookieMatchesDomains(cookie.domain, target.domains || [])) continue;
		if (isExpired(cookie, now)) {
			skippedExpired += 1;
			continue;
		}
		const param = toCookieParam(cookie);
		if (param) params.push(param);
	}
	if (params.length === 0) return {
		ok: true,
		injected: 0,
		skippedExpired
	};
	const connect$2 = deps.connect ?? connectCdp;
	let session = null;
	try {
		session = await connect$2(wsUrl, CONNECT_TIMEOUT_MS);
		for (let index = 0; index < params.length; index += COOKIE_BATCH) await session.client.call("Storage.setCookies", { cookies: params.slice(index, index + COOKIE_BATCH) });
		return {
			ok: true,
			injected: params.length,
			skippedExpired
		};
	} catch (error) {
		return {
			ok: false,
			injected: 0,
			skippedExpired,
			error: error?.message || "inject failed"
		};
	} finally {
		try {
			session?.close();
		} catch {}
	}
}
/**
* One step: source → vault → target.
*
* Kept as a separate export because the two halves are useful alone (capture
* once, inject into several targets later) — this is only the convenience path,
* and it reports the capture count even when the injection half fails.
*/
async function bridgeCookies(source, target, stateDir, deps = {}) {
	const captured = await captureCookiesToVault(source, stateDir, deps);
	if (!captured.ok) return {
		ok: false,
		captured: 0,
		injected: 0,
		skippedExpired: 0,
		error: captured.error
	};
	const injected = await injectCookiesFromVault(target, stateDir, deps);
	if (!injected.ok) return {
		ok: false,
		captured: captured.captured,
		injected: 0,
		skippedExpired: injected.skippedExpired,
		error: injected.error
	};
	return {
		ok: true,
		captured: captured.captured,
		injected: injected.injected,
		skippedExpired: injected.skippedExpired
	};
}

//#endregion
//#region src/vault-tool.ts
const VAULT_OPS = [
	"list",
	"purge",
	"remove",
	"capture",
	"inject",
	"bridge"
];
/** `"a.com, b.com"` and `["a.com","b.com"]` both mean the same two domains. */
function domainsOf(raw) {
	if (Array.isArray(raw)) return raw.map((item) => String(item ?? "").trim()).filter((item) => item !== "");
	if (typeof raw === "string") return raw.split(",").map((item) => item.trim()).filter((item) => item !== "");
	return [];
}
/** Build an endpoint from tool args, or explain what is missing. */
function endpointOf(args, prefix) {
	const wsUrl = String(args[`${prefix}WsUrl`] ?? "").trim();
	if (wsUrl === "") return {
		ok: false,
		error: `${prefix}WsUrl is required for this op`
	};
	const endpoint = {
		wsUrl,
		domains: domainsOf(args.domains ?? args.domain)
	};
	const label = String(args.label ?? "").trim();
	if (label !== "") endpoint.label = label;
	return {
		ok: true,
		value: endpoint
	};
}
async function runVaultOp(op, args = {}, deps = {}) {
	const stateDir = deps.stateDir ?? resolveEgoStateDir();
	const bridge = deps.bridge ?? {};
	switch (op) {
		case "list": {
			const domains = await listDomains(stateDir);
			return {
				ok: true,
				domains,
				total: domains.reduce((sum, row$1) => sum + row$1.count, 0)
			};
		}
		case "purge": return {
			ok: true,
			removed: (await purgeExpired(stateDir)).removed
		};
		case "remove": {
			const domain = String(args.domain ?? "").trim();
			if (domain === "") return {
				ok: false,
				error: "remove needs domain"
			};
			return {
				ok: true,
				domain,
				removed: await removeDomain(domain, stateDir)
			};
		}
		case "capture": {
			const endpoint = endpointOf(args, "source");
			if (!endpoint.ok) return {
				ok: false,
				error: endpoint.error
			};
			return { ...await captureCookiesToVault(endpoint.value, stateDir, bridge) };
		}
		case "inject": {
			const endpoint = endpointOf(args, "target");
			if (!endpoint.ok) return {
				ok: false,
				error: endpoint.error
			};
			return { ...await injectCookiesFromVault(endpoint.value, stateDir, bridge) };
		}
		case "bridge": {
			const source = endpointOf(args, "source");
			if (!source.ok) return {
				ok: false,
				error: source.error
			};
			const target = endpointOf(args, "target");
			if (!target.ok) return {
				ok: false,
				error: target.error
			};
			return { ...await bridgeCookies(source.value, target.value, stateDir, bridge) };
		}
		default: return {
			ok: false,
			error: `unsupported op "${String(op)}" — use one of ${VAULT_OPS.join("|")}`
		};
	}
}

//#endregion
//#region src/channel-ladder.ts
/** The one-line legend the doctor prints. Static on purpose: it is a map, not state. */
function describeChannelLadderLegend() {
	return "channel ladder: 1 obscura(text) → 2 headless chrome(pixels) → 3 headed chrome(hard walls) → 4 ego(logged-in) → 5 tabbit(last resort) | only *_browser engines have tiers/fallback; API engines such as google have neither | google_browser skips tier 2";
}

//#endregion
//#region src/cdp/input.ts
function inputFailure(code, message) {
	return {
		ok: false,
		code,
		message,
		value: null
	};
}
const BUTTON_MASK = {
	none: 0,
	left: 1,
	middle: 4,
	right: 2,
	back: 8,
	forward: 16
};
/**
* Build the wire params for one mouse event.
*
* `buttons` (the bitmask of what is currently held) is derived from the event
* type and button unless the caller overrides it — Chrome distinguishes "which
* button changed" from "which buttons are down", and getting that wrong makes
* drags silently do nothing.
*/
function mouseParams(options) {
	const button = options.button ?? (options.type === "mouseMoved" || options.type === "mouseWheel" ? "none" : "left");
	const held = options.buttons ?? (options.type === "mousePressed" ? BUTTON_MASK[button] : 0);
	const params = {
		type: options.type,
		x: Math.round(options.x),
		y: Math.round(options.y),
		button,
		buttons: held,
		clickCount: options.clickCount ?? (options.type === "mouseMoved" ? 0 : 1),
		modifiers: options.modifiers ?? 0
	};
	if (options.type === "mouseWheel") {
		params.deltaX = options.deltaX ?? 0;
		params.deltaY = options.deltaY ?? 0;
	}
	return params;
}
async function dispatchMouse(call, sessionId, options) {
	if (!Number.isFinite(options.x) || !Number.isFinite(options.y)) return inputFailure("invalid-point", `mouse point must be finite numbers (got ${options.x},${options.y})`);
	const timeoutMs = options.timeoutMs ?? 5e3;
	try {
		return {
			ok: true,
			code: "ok",
			message: "",
			value: await call("Input.dispatchMouseEvent", mouseParams(options), {
				...sessionId === void 0 ? {} : { sessionId },
				timeoutMs
			})
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return inputFailure(/timed out/i.test(message) ? "input-timeout" : "input-failed", `${options.type} at ${options.x},${options.y}: ${message}`);
	}
}
const wheel = (call, sessionId, options) => dispatchMouse(call, sessionId, {
	...options,
	type: "mouseWheel"
});
/** Insert text as a real input event. The ONLY text path this module offers. */
async function insertText(call, sessionId, text, timeoutMs = 5e3) {
	if (text === "") return inputFailure("empty-text", "insertText called with nothing to insert");
	try {
		return {
			ok: true,
			code: "ok",
			message: "",
			value: await call("Input.insertText", { text }, {
				...sessionId === void 0 ? {} : { sessionId },
				timeoutMs
			})
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return inputFailure(/timed out/i.test(message) ? "input-timeout" : "input-failed", message);
	}
}
/** Focus a node so a following `insertText` lands in the right field. */
async function focusNode(call, sessionId, backendNodeId, timeoutMs = 5e3) {
	try {
		return {
			ok: true,
			code: "ok",
			message: "",
			value: await call("DOM.focus", { backendNodeId }, {
				...sessionId === void 0 ? {} : { sessionId },
				timeoutMs
			})
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return inputFailure(/timed out/i.test(message) ? "input-timeout" : "focus-failed", message);
	}
}
/** Focus, then insert. Text is never assigned to `.value` directly. */
async function fillText(call, sessionId, backendNodeId, text, timeoutMs = 5e3) {
	const focused = await focusNode(call, sessionId, backendNodeId, timeoutMs);
	if (!focused.ok) return focused;
	return insertText(call, sessionId, text, timeoutMs);
}
/**
* Move → press → release, each step individually timed out, then re-check the
* hit. Returns which step failed instead of a bare boolean, so a caller can
* tell "the input channel is stuck" from "the page moved under me".
*/
async function clickAt(call, sessionId, options) {
	const { point } = options;
	const timeoutMs = options.timeoutMs ?? 5e3;
	const steps = [];
	const base = {
		x: point.x,
		y: point.y,
		...options.button === void 0 ? {} : { button: options.button },
		...options.clickCount === void 0 ? {} : { clickCount: options.clickCount },
		timeoutMs
	};
	for (const type of [
		"mouseMoved",
		"mousePressed",
		"mouseReleased"
	]) {
		const outcome = await dispatchMouse(call, sessionId, {
			...base,
			type
		});
		if (!outcome.ok) return {
			ok: false,
			code: outcome.code,
			message: `${type} step failed: ${outcome.message}`
		};
		steps.push(type);
	}
	const hit = await nodeAtPoint(call, sessionId, point.x, point.y, timeoutMs);
	if (!hit.ok) return {
		ok: false,
		code: hit.code,
		message: `hit re-check after click: ${hit.message}`
	};
	if (options.expectedBackendNodeId !== void 0 && hit.backendNodeId !== options.expectedBackendNodeId) return {
		ok: false,
		code: "click-missed",
		message: `click dispatched but ${point.x},${point.y} resolves to backendNodeId ${hit.backendNodeId}, not the expected ${options.expectedBackendNodeId}`
	};
	return {
		ok: true,
		point,
		hit: options.expectedBackendNodeId === void 0 ? "unverified" : "verified",
		backendNodeId: hit.backendNodeId,
		steps
	};
}

//#endregion
//#region src/console-buffer.ts
/** Capacity. A page load plus the failure that follows fits; a leak does not. */
const CONSOLE_CAPACITY = 200;
/**
* Per-entry cap. A console.log of a 2 MB object would otherwise be the largest
* thing in the conversation, and the useful part of it is the first line.
*/
const CONSOLE_TEXT_LIMIT = 500;
/** Newest LAST, so a reader scans forward in time. */
const entries = [];
let dropped = 0;
function squash(value) {
	const text = String(value ?? "").replace(/\s+/g, " ").trim();
	return text.length > CONSOLE_TEXT_LIMIT ? `${text.slice(0, CONSOLE_TEXT_LIMIT - 1)}…` : text;
}
/** Record one event. Returns false when the entry was unusable (dropped). */
function push(level, value, url, now = Date.now()) {
	const text = squash(value);
	if (text === "") return false;
	entries.push({
		level,
		text,
		ts: now,
		...url ? { url } : {}
	});
	while (entries.length > CONSOLE_CAPACITY) {
		entries.shift();
		dropped += 1;
	}
	return true;
}
/** Take everything recorded so far and clear it (the usual "read the log" call). */
function drain() {
	const taken = entries.splice(0, entries.length);
	const lost = dropped;
	dropped = 0;
	return {
		entries: taken,
		dropped: lost,
		truncated: lost > 0
	};
}
/** Peek without clearing. */
function snapshot() {
	return {
		entries: [...entries],
		dropped,
		truncated: dropped > 0
	};
}
/**
* Render a drained buffer for the model. Level and text only — the timestamp is
* noise unless it is the only way to order two events, and the URL is already
* in the tool result.
*/
function renderConsole(entries$1, dropped$1 = 0) {
	if (entries$1.length === 0) return "no console output captured";
	const lines = entries$1.map((entry) => `[${entry.level}] ${entry.text}`);
	if (dropped$1 > 0) lines.unshift(`(${dropped$1} older entries dropped: buffer holds ${CONSOLE_CAPACITY})`);
	return lines.join("\n");
}

//#endregion
//#region src/obscura/session.ts
/** `Target not found` and friends: the handle named a page of a DEAD connection. */
const STALE_TARGET = /target not found|no target with given id|session not found/i;
function isStaleTargetError(error) {
	return STALE_TARGET.test(error instanceof Error ? error.message : String(error));
}
var ObscuraSession = class {
	#options;
	#client = null;
	#connecting = null;
	/** targetId → sessionId for THIS socket. Cleared on every drop. */
	#targets = /* @__PURE__ */ new Map();
	#current = null;
	/** When the socket dropped (ms). null = never dropped / already re-dialled. */
	#downAt = null;
	#disposed = false;
	constructor(options) {
		this.#options = {
			reconnectDelayMs: 2e3,
			timeoutMs: 15e3,
			...options,
			endpoint: options.endpoint
		};
	}
	get endpoint() {
		return this.#options.endpoint;
	}
	/** The target this session is currently driving, or null. */
	get current() {
		return this.#current;
	}
	/** Live target→session map (copy; never hand out the internal Map). */
	get targets() {
		return new Map(this.#targets);
	}
	/** True when a socket is dialled and not known to be dead. */
	get connected() {
		return this.#client !== null;
	}
	#now() {
		return this.#options.now?.() ?? Date.now();
	}
	async #sleep(ms) {
		if (this.#options.sleep) return this.#options.sleep(ms);
		await new Promise((resolve$1) => setTimeout(resolve$1, ms));
	}
	/**
	* Dial (or reuse) the single socket. Idempotent under concurrency: every
	* caller awaiting the same dial shares one connection.
	*/
	async ensure() {
		if (this.#disposed) throw new Error("obscura session is disposed");
		if (this.#client !== null) return this.#client;
		if (this.#connecting !== null) return this.#connecting;
		if (this.#downAt !== null) {
			const wait = this.#options.reconnectDelayMs - (this.#now() - this.#downAt);
			if (wait > 0) await this.#sleep(wait);
		}
		this.#connecting = this.#dial().finally(() => {
			this.#connecting = null;
		});
		return this.#connecting;
	}
	async #dial() {
		const url = this.#options.wsUrl !== void 0 && this.#options.wsUrl !== "" ? this.#options.wsUrl : this.#options.endpoint.replace(/^http/i, "ws") + "/devtools/browser";
		const connection = await (this.#options.dial ? this.#options.dial(url) : defaultDial(url));
		const drop = () => {
			if (this.#client !== connection.client) return;
			this.#client = null;
			this.#targets.clear();
			this.#current = null;
			this.#downAt = this.#now();
		};
		connection.socket.addEventListener("close", drop, { once: true });
		connection.socket.addEventListener("error", drop, { once: true });
		this.#client = connection.client;
		this.#downAt = null;
		return connection.client;
	}
	/** One CDP command on this socket (optionally bound to a page session). */
	async call(method, params = {}, sessionId, timeoutMs) {
		return (await this.ensure()).call(method, params, sessionId, timeoutMs ?? this.#options.timeoutMs);
	}
	/**
	* Attach to `targetId` and remember its session. A handle from a previous
	* socket fails with `Target not found`; the stale map entry is dropped so the
	* next `ensureTarget()` creates a fresh page instead of retrying a ghost.
	*/
	async use(targetId) {
		try {
			const result = await this.call("Target.attachToTarget", {
				targetId,
				flatten: true
			});
			const sessionId = typeof result?.sessionId === "string" ? result.sessionId : "";
			if (sessionId === "") throw new Error("Target.attachToTarget returned no sessionId");
			this.#targets.set(targetId, sessionId);
			this.#current = targetId;
			return sessionId;
		} catch (error) {
			if (isStaleTargetError(error)) this.#targets.delete(targetId);
			throw error;
		}
	}
	/**
	* The page this channel drives. Creates one only when there is none.
	*
	* `Target.createTarget` is ALWAYS called with `about:blank`: passing a real URL
	* was observed to hang for 20 s on this build (findings R2), while navigation
	* through `Page.navigate` is reliable.
	*/
	async ensureTarget() {
		const current = this.#current;
		if (current !== null) {
			const known = this.#targets.get(current);
			if (known !== void 0) return {
				targetId: current,
				sessionId: known
			};
		}
		const created = await this.call("Target.createTarget", { url: "about:blank" });
		const targetId = typeof created?.targetId === "string" ? created.targetId : "";
		if (targetId === "") throw new Error("Target.createTarget returned no targetId");
		const sessionId = await this.use(targetId);
		await this.#enableDomains(sessionId);
		return {
			targetId,
			sessionId
		};
	}
	/** Enable the three domains every page tool path needs. */
	async #enableDomains(sessionId) {
		for (const domain of [
			"Page",
			"Runtime",
			"DOM"
		]) try {
			await this.call(`${domain}.enable`, {}, sessionId);
		} catch {}
	}
	/** Close one page. Closing the CURRENT page leaves the session without one. */
	async closeTarget(targetId) {
		try {
			await this.call("Target.closeTarget", { targetId });
		} finally {
			this.#targets.delete(targetId);
			if (this.#current === targetId) this.#current = null;
		}
	}
	/** Pages visible to THIS socket (obscura never exposes another's). */
	async listTargets() {
		const result = await this.call("Target.getTargets");
		const infos = Array.isArray(result?.targetInfos) ? result.targetInfos : [];
		const out = [];
		for (const info of infos) {
			if (typeof info?.targetId !== "string") continue;
			if (typeof info.type === "string" && info.type !== "page") continue;
			out.push({
				targetId: info.targetId,
				url: typeof info.url === "string" ? info.url : "",
				title: typeof info.title === "string" ? info.title : ""
			});
		}
		return out;
	}
	/** Browser identity (`Browser.getVersion`). */
	async version() {
		const result = await this.call("Browser.getVersion");
		return {
			product: typeof result?.product === "string" ? result.product : "",
			userAgent: typeof result?.userAgent === "string" ? result.userAgent : ""
		};
	}
	/** Close the socket and forget every handle. Safe to call twice. */
	async dispose() {
		this.#disposed = true;
		const client = this.#client;
		this.#client = null;
		this.#targets.clear();
		this.#current = null;
		if (client === null) return;
		try {
			client.ws.close();
		} catch {}
	}
};
/** Production dial: one `ws` client + `CdpClient` over it. */
async function defaultDial(url) {
	const { WebSocket } = await import("./wrapper-C7Si58mc.js");
	const socket = new WebSocket(url);
	await new Promise((resolve$1, reject) => {
		socket.addEventListener("open", () => resolve$1(), { once: true });
		socket.addEventListener("error", () => reject(/* @__PURE__ */ new Error(`obscura ws dial failed: ${url}`)), { once: true });
	});
	return {
		client: new CdpClient(socket),
		socket
	};
}

//#endregion
//#region src/obscura/tools.ts
/**
* Tools this channel does NOT answer, with the reason stated in the error.
*
* Kept as data so the refusal message, the sealed tool list and the tests all
* read the same table.
*/
const OBSCURA_UNSUPPORTED_REASONS = {
	bcdp_upload: "it needs a host-side file input channel the headless serve does not expose",
	bcdp_download: "it needs a browser download UI, and a headless serve has none",
	bcdp_dialog: "native browser dialogs only exist when there is a browser UI to attach to",
	bcdp_captcha: "the serve runs windowless, so a detected challenge could never be completed — use a headed link (cdp / ego-cli) for that",
	wait_for_human: "the serve runs windowless, so no human can act on its page — use a headed link for that",
	auth_flush: "cookies are only reloaded from disk when the serve process restarts, so flushing them mid-session would promise something the engine cannot deliver",
	login_import: "importing a system-browser profile needs the engine's own profile format; restart the serve with a copied storage-dir instead",
	bcdp_drag: "a windowless serve has no verifiable drop target for a synthetic drag sequence",
	bcdp_cdp: "raw protocol frames would bypass this channel's single-connection contract"
};
/** Explicitly refused tool families (matched by prefix, e.g. `bcdp_jev_*`). */
const UNSUPPORTED_PREFIXES = [{
	prefix: "bcdp_jev_",
	reason: "the judgement tools need a review key and are unrelated to the transport"
}];
function str$1(value, fallback = "") {
	return typeof value === "string" ? value : fallback;
}
function num$1(value, fallback) {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function j$1(value) {
	return JSON.stringify(value);
}
function errorText(error) {
	const message = error instanceof Error ? error.message : String(error);
	if (isStaleTargetError(message) || isStaleTargetError(error)) return `${message} — the page belonged to a previous connection. obscura scopes state per websocket, so re-run the call and a fresh page is created.`;
	return message;
}
let active = null;
/** The session for `endpoint` (dialled lazily; a changed endpoint replaces it). */
function obscuraSessionFor(endpoint, wsUrl) {
	const key = `${endpoint}\u0000${wsUrl ?? ""}`;
	if (active !== null && active.key === key) return active.session;
	if (active !== null) active.session.dispose();
	const session = new ObscuraSession({
		endpoint,
		...wsUrl === void 0 || wsUrl === "" ? {} : { wsUrl }
	});
	active = {
		key,
		session
	};
	return session;
}
/** Drop the live session (plugin unmount / serve stop). */
async function disposeObscuraSession() {
	const current = active;
	active = null;
	if (current !== null) await current.session.dispose();
}
function pageCall(session) {
	return async (method, params, options) => session.call(method, params, options?.sessionId, options?.timeoutMs);
}
async function evaluate(session, sessionId, expression, options = {}) {
	const result = await session.call("Runtime.evaluate", {
		expression,
		returnByValue: options.returnByValue !== false,
		awaitPromise: options.awaitPromise === true,
		userGesture: true
	}, sessionId);
	if (result?.exceptionDetails !== void 0) {
		const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "evaluation threw";
		throw new Error(detail);
	}
	return result?.result?.value;
}
async function pageIdentity(session, sessionId) {
	const value = await evaluate(session, sessionId, "({ url: location.href, title: document.title })");
	return {
		url: typeof value?.url === "string" ? value.url : "",
		title: typeof value?.title === "string" ? value.title : ""
	};
}
/** `nodeId` + `backendNodeId` for a CSS selector. */
async function nodeFor(session, sessionId, selector) {
	const rootId = (await session.call("DOM.getDocument", {
		depth: 0,
		pierce: false
	}, sessionId))?.root?.nodeId;
	if (typeof rootId !== "number") throw new Error("DOM.getDocument returned no root node");
	const found = await session.call("DOM.querySelector", {
		nodeId: rootId,
		selector
	}, sessionId);
	const nodeId = typeof found?.nodeId === "number" ? found.nodeId : 0;
	if (nodeId === 0) throw new Error(`no element matches "${selector}"`);
	const backendNodeId = (await session.call("DOM.describeNode", {
		nodeId,
		depth: 0
	}, sessionId))?.node?.backendNodeId;
	if (typeof backendNodeId !== "number") throw new Error(`DOM.describeNode carried no backendNodeId for "${selector}"`);
	return {
		nodeId,
		backendNodeId
	};
}
async function scrollOffset(session, sessionId) {
	const value = await evaluate(session, sessionId, "({ x: window.scrollX || 0, y: window.scrollY || 0 })");
	return {
		x: num$1(value?.x, 0),
		y: num$1(value?.y, 0)
	};
}
/** Viewport-space centre of an element (what Input.* expects). */
async function centreOf(session, sessionId, selector) {
	const ref = await nodeFor(session, sessionId, selector);
	const box = await boxModel(pageCall(session), sessionId, { backendNodeId: ref.backendNodeId }, { scroll: await scrollOffset(session, sessionId) });
	if (!box.ok) throw new Error(`element "${selector}" has no box model: ${box.message}`);
	return {
		x: box.rect.x + box.rect.width / 2,
		y: box.rect.y + box.rect.height / 2,
		backendNodeId: ref.backendNodeId
	};
}
async function waitForLoad(session, sessionId, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const state$1 = await evaluate(session, sessionId, "document.readyState").catch(() => "loading");
		if (state$1 === "complete" || state$1 === "interactive") return;
		if (Date.now() >= deadline) return;
		await new Promise((resolve$1) => setTimeout(resolve$1, 100));
	}
}
/**
* R5 — subscribe the session to console/exception events, once.
*
* CDP pushes these events; there is no "read the past" call. So the
* subscription has to be made before the failure that will be read, and the
* tool therefore enables it on FIRST USE and never disables it. The alternative
* — enabling it only inside bcdp_console — would make every first call answer
* "nothing captured", which is the exact wrong answer.
*
* Returns whether the subscription is in place, so the reply can say so rather
* than implying a clean page.
*/
const consoleSubscribed = /* @__PURE__ */ new WeakSet();
async function ensureConsoleSubscription(session, sessionId) {
	if (consoleSubscribed.has(session)) return true;
	try {
		const sink = session;
		const subscribe = sink.on ?? sink.subscribe;
		if (typeof subscribe !== "function") return false;
		subscribe.call(session, "Runtime.consoleAPICalled", (payload) => {
			const event = payload;
			push(consoleLevelOf(event.type), (Array.isArray(event.args) ? event.args : []).map((arg) => consoleArgText(arg)).filter((part) => part !== "").join(" "));
		});
		subscribe.call(session, "Runtime.exceptionThrown", (payload) => {
			const details = payload.exceptionDetails ?? {};
			push("exception", details.exception?.description ?? details.text ?? "");
		});
		await session.call("Runtime.enable", {}, sessionId);
		consoleSubscribed.add(session);
		return true;
	} catch {
		return false;
	}
}
/** CDP console types → our four-ish levels. */
function consoleLevelOf(type) {
	switch (String(type ?? "").toLowerCase()) {
		case "warning":
		case "warn": return "warn";
		case "error":
		case "assert": return "error";
		case "info": return "info";
		case "debug": return "debug";
		default: return "log";
	}
}
/** A RemoteObject's printable form: value first, description for objects/errors. */
function consoleArgText(arg) {
	const remote = arg ?? {};
	if (typeof remote.value === "string") return remote.value;
	if (remote.value !== void 0 && remote.value !== null) return String(remote.value);
	if (typeof remote.unserializableValue === "string") return remote.unserializableValue;
	if (typeof remote.description === "string") return remote.description;
	return "";
}
async function navigate(session, url, timeoutMs) {
	const { targetId, sessionId } = await session.ensureTarget();
	await session.call("Page.navigate", { url }, sessionId, Math.max(timeoutMs, 15e3));
	await waitForLoad(session, sessionId, timeoutMs);
	const identity = await pageIdentity(session, sessionId);
	return {
		targetId,
		url: identity.url === "" ? url : identity.url,
		title: identity.title
	};
}
/**
* R6 decision, extracted so it can be asserted without a live session: given the
* element the selector resolved to and the element actually under the click
* point, is this a covered target? `null` = proceed.
*
* Kept pure and exported on purpose — the interesting part of "covered must
* fail" is the decision, and a decision that can only be tested by driving a
* real browser is a decision that stops being tested.
*/
function coveredFailure(input) {
	const { selector, expectedBackendNodeId, underPoint, point } = input;
	if (!underPoint.ok) return null;
	if (underPoint.backendNodeId === expectedBackendNodeId) return null;
	return {
		ok: false,
		code: "COVERED",
		retry: "reobserve",
		actionSent: false,
		selector,
		expectedBackendNodeId,
		underPointBackendNodeId: underPoint.backendNodeId,
		text: `click target is covered: the point (${point.x}, ${point.y}) belongs to element ${underPoint.backendNodeId}, not element ${expectedBackendNodeId} which this selector resolved to. No input was dispatched. An overlay, a modal or a sticky header is in the way - dismiss it, or target what is actually on top.`,
		hint: "Find and close the overlay first (bcdp_snapshot shows it), then click again."
	};
}
async function clickSelector(session, sessionId, selector) {
	const centre = await centreOf(session, sessionId, selector);
	const before = await nodeAtPoint(pageCall(session), sessionId, centre.x, centre.y);
	const covered = coveredFailure({
		selector,
		expectedBackendNodeId: centre.backendNodeId,
		underPoint: before,
		point: centre
	});
	if (covered) return covered;
	const clicked = await clickAt(pageCall(session), sessionId, { point: {
		x: centre.x,
		y: centre.y
	} });
	if (!clicked.ok) return {
		ok: false,
		text: `click failed: ${clicked.message}`
	};
	return {
		ok: true,
		selector,
		point: clicked.point,
		expectedBackendNodeId: centre.backendNodeId,
		...before.ok ? { underPointBackendNodeId: before.backendNodeId } : {}
	};
}
async function fillSelector(session, sessionId, selector, text) {
	const ref = await nodeFor(session, sessionId, selector);
	const filled = await fillText(pageCall(session), sessionId, ref.backendNodeId, text);
	if (!filled.ok) return {
		ok: false,
		text: `fill failed: ${filled.message}`
	};
	return {
		ok: true,
		selector,
		text
	};
}
const KEY_CODES = {
	Enter: 13,
	Tab: 9,
	Escape: 27,
	Backspace: 8,
	Delete: 46,
	ArrowLeft: 37,
	ArrowUp: 38,
	ArrowRight: 39,
	ArrowDown: 40,
	Home: 36,
	End: 35,
	PageUp: 33,
	PageDown: 34,
	" ": 32
};
/** Parse `Control+a` / `Shift+Tab` into a key plus the CDP modifier bitmask. */
function parseKeyCombo(combo) {
	const parts = combo.split("+").filter((part) => part !== "");
	const key = parts.pop() ?? combo;
	let modifiers = 0;
	for (const part of parts) {
		const lower = part.toLowerCase();
		if (lower === "alt") modifiers |= 1;
		else if (lower === "ctrl" || lower === "control") modifiers |= 2;
		else if (lower === "meta" || lower === "cmd") modifiers |= 4;
		else if (lower === "shift") modifiers |= 8;
	}
	const code = KEY_CODES[key];
	return {
		key: key === "Space" ? " " : key,
		modifiers,
		...code === void 0 ? {} : { windowsVirtualKeyCode: code }
	};
}
async function pressKey(session, sessionId, combo) {
	const parsed = parseKeyCombo(combo);
	const base = {
		key: parsed.key,
		modifiers: parsed.modifiers,
		...parsed.windowsVirtualKeyCode === void 0 ? {} : {
			windowsVirtualKeyCode: parsed.windowsVirtualKeyCode,
			nativeVirtualKeyCode: parsed.windowsVirtualKeyCode
		}
	};
	await session.call("Input.dispatchKeyEvent", {
		type: "keyDown",
		...base
	}, sessionId);
	await session.call("Input.dispatchKeyEvent", {
		type: "keyUp",
		...base
	}, sessionId);
	return {
		ok: true,
		key: combo
	};
}
/**
* Run ONE `bcdp_*` call against the obscura serve. Never returns null: an
* unknown or refused tool answers with an explicit error payload.
*/
async function executeObscuraTool(session, toolName, args, meta = {}) {
	try {
		return await dispatch(session, toolName, args, meta);
	} catch (error) {
		return {
			ok: false,
			text: `${toolName}: ${errorText(error)}`,
			backend: "obscura"
		};
	}
}
async function dispatch(session, toolName, args, meta) {
	switch (toolName) {
		case "bcdp_status": {
			const version = await session.version();
			const targets = await session.listTargets();
			return {
				ok: true,
				available: true,
				backend: "obscura",
				path: session.endpoint,
				backendKind: "obscura",
				raw: `${version.product || "obscura"}; targets=${JSON.stringify(targets)}`,
				guidance: "obscura is a windowless managed serve: pages render JS, cookies survive a serve RESTART only, and captchas cannot be completed here.",
				overlay: "activity-driven screencast: the watch panel refreshes when the page changes, not on a fixed clock"
			};
		}
		case "bcdp_help": return {
			ok: true,
			backend: "obscura",
			text: [
				`obscura backend active (${session.endpoint}).`,
				`Supported tools (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(", ")}.`,
				"Not available here: upload, download, dialog, captcha, wait_for_human, auth_flush, login_import, drag, cdp, jev_*. For those, activate a headed link (cdp / ego-cli).",
				"One connection = one browser context: tabs and cookies stay coherent within this session, and the connection is rebuilt on demand after a drop."
			].join("\n")
		};
		case "bcdp_doctor": {
			const version = await session.version();
			const { localBrowserInfo: localBrowserInfo$1 } = await import("./launcher-BimPnhQm.js");
			const live = await localBrowserInfo$1();
			const storageDir = meta.storageDir !== void 0 && meta.storageDir !== "" ? meta.storageDir : "";
			return {
				ok: true,
				backend: "obscura",
				text: [
					"backend: obscura (managed headless serve)",
					`endpoint: ${session.endpoint}`,
					`product: ${version.product || "unknown"}`,
					`userAgent: ${version.userAgent || "unknown"}`,
					`servePath: ${meta.servePath !== void 0 && meta.servePath !== "" ? meta.servePath : "(auto-resolved)"}`,
					`pid: ${live?.pid ?? "not recorded"}`,
					`storageDir: ${storageDir === "" ? "(default <stateDir>/obscura-profile)" : storageDir}`,
					"distinct from lightpanda (no JS) and from the ego links (those drive a real window)"
				].join("\n")
			};
		}
		case "bcdp_space": {
			const op = str$1(args.op, "open");
			if (op === "list") return {
				ok: true,
				backend: "obscura",
				spaces: (await session.listTargets()).map((target) => ({
					targetId: target.targetId,
					url: target.url,
					title: target.title
				}))
			};
			if (op === "open") return {
				ok: true,
				space: "obscura",
				note: "one implicit space — this connecton owns a single browser context"
			};
			if (op === "close") {
				const targets = await session.listTargets();
				for (const target of targets) await session.closeTarget(target.targetId);
				return {
					ok: true,
					released: true,
					closed: targets.length
				};
			}
			return {
				ok: false,
				text: `bcdp_space: unsupported op=${op} on the obscura backend`
			};
		}
		case "bcdp_navigate": {
			const url = str$1(args.url, "");
			if (url === "") return {
				ok: false,
				text: "bcdp_navigate: url is required"
			};
			const result = await navigate(session, url, num$1(args.timeoutMs, 3e4));
			return {
				ok: true,
				url: result.url,
				title: result.title,
				targetId: result.targetId,
				backend: "obscura"
			};
		}
		case "bcdp_snapshot": {
			const requested = num$1(args.maxChars, 8e3);
			const maxChars = Math.min(2e4, Math.max(256, Math.trunc(requested)));
			const { sessionId, targetId } = await session.ensureTarget();
			const identity = await pageIdentity(session, sessionId);
			const ax = await session.call("Accessibility.getFullAXTree", {}, sessionId);
			const nodes = flattenAxTree(Array.isArray(ax?.nodes) ? ax.nodes : []);
			const lines = [];
			for (const node of nodes) {
				if (node.ignored) continue;
				const name$1 = node.name.trim();
				const role = node.role.trim();
				if (role === "" && name$1 === "") continue;
				if (role === "StaticText" && name$1 === "") continue;
				lines.push(name$1 === "" ? role : `${role}: ${name$1}`);
			}
			const header = [
				`url: ${identity.url}`,
				`title: ${identity.title}`,
				`targetId: ${targetId}`
			];
			const body = lines.join("\n");
			const text = `${header.join("\n")}\n\n${body}`;
			return {
				ok: true,
				text: text.length > maxChars ? `${text.slice(0, maxChars)}\n... (truncated)` : text,
				format: "plaintext",
				url: identity.url,
				title: identity.title,
				targetId,
				...text.length > maxChars ? {
					truncated: true,
					maxCharsUsed: maxChars
				} : {},
				backend: "obscura"
			};
		}
		case "bcdp_page_info": {
			const { sessionId, targetId } = await session.ensureTarget();
			const value = await evaluate(session, sessionId, `({
        url: location.href, title: document.title,
        w: window.innerWidth, h: window.innerHeight,
        sx: window.scrollX || 0, sy: window.scrollY || 0,
        pw: document.documentElement ? document.documentElement.scrollWidth : 0,
        ph: document.documentElement ? document.documentElement.scrollHeight : 0,
      })`);
			const detected = /captcha|security verification|安全验证|unusual traffic/i.test(`${str$1(value?.url)}${str$1(value?.title)}`);
			return {
				ok: true,
				page: {
					...value,
					targetId
				},
				humanCheck: {
					detected,
					kind: detected ? "domestic-bot-wall" : null
				},
				backend: "obscura"
			};
		}
		case "bcdp_read_element": {
			const selector = str$1(args.selector, "");
			if (selector === "") return {
				ok: false,
				text: "bcdp_read_element: selector is required"
			};
			const what = str$1(args.what, "text");
			const { sessionId } = await session.ensureTarget();
			const sel = j$1(selector);
			const value = await evaluate(session, sessionId, what === "count" ? `document.querySelectorAll(${sel}).length` : `(() => {
            const el = document.querySelector(${sel});
            if (!el) return null;
            switch (${j$1(what)}) {
              case 'html': return el.outerHTML;
              case 'value': return 'value' in el ? el.value : null;
              case 'attribute': return el.getAttribute(${j$1(str$1(args.attribute, ""))});
              case 'visible': {
                const style = window.getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return style.visibility !== 'hidden' && style.display !== 'none' && (rect.width > 0 || rect.height > 0);
              }
              case 'enabled': return !('disabled' in el) || el.disabled !== true;
              default: return el.innerText !== undefined ? el.innerText : el.textContent;
            }
          })()`);
			if (value === null && what !== "count") return {
				ok: false,
				text: `bcdp_read_element: no element matches "${selector}"`
			};
			return {
				ok: true,
				selector,
				what,
				[what === "count" ? "count" : "value"]: value,
				backend: "obscura"
			};
		}
		case "bcdp_js": {
			const expression = str$1(args.expression, "");
			if (expression === "") return {
				ok: false,
				text: "bcdp_js: expression is required",
				backend: "obscura"
			};
			const { sessionId } = await session.ensureTarget();
			return {
				ok: true,
				result: await evaluate(session, sessionId, expression, { awaitPromise: true }) ?? null,
				backend: "obscura"
			};
		}
		case "bcdp_click": {
			const { sessionId } = await session.ensureTarget();
			const selector = str$1(args.selector, str$1(args.loc, ""));
			if (selector === "") {
				const x = num$1(args.x, NaN);
				const y = num$1(args.y, NaN);
				if (!Number.isFinite(x) || !Number.isFinite(y)) return {
					ok: false,
					text: "bcdp_click: pass a selector (or x and y viewport coordinates)"
				};
				const clicked = await clickAt(pageCall(session), sessionId, {
					point: {
						x,
						y
					},
					...args.double === true ? { clickCount: 2 } : {}
				});
				if (!clicked.ok) return {
					ok: false,
					text: `click failed: ${clicked.message}`
				};
				return {
					ok: true,
					point: clicked.point,
					hit: clicked.hit,
					backend: "obscura"
				};
			}
			return {
				...await clickSelector(session, sessionId, selector),
				backend: "obscura"
			};
		}
		case "bcdp_fill": {
			const selector = str$1(args.selector, str$1(args.loc, ""));
			if (selector === "") return {
				ok: false,
				text: "bcdp_fill: selector is required"
			};
			const text = str$1(args.text, str$1(args.value, ""));
			const { sessionId } = await session.ensureTarget();
			return {
				...await fillSelector(session, sessionId, selector, text),
				backend: "obscura"
			};
		}
		case "bcdp_key": {
			const { sessionId } = await session.ensureTarget();
			const text = str$1(args.text, "");
			if (text !== "") {
				const inserted = await insertText(pageCall(session), sessionId, text);
				if (!inserted.ok) return {
					ok: false,
					text: `bcdp_key: ${inserted.message}`
				};
				return {
					ok: true,
					text: text.length,
					backend: "obscura"
				};
			}
			const key = str$1(args.key, "");
			if (key === "") return {
				ok: false,
				text: "bcdp_key: pass key (e.g. Enter, Control+a) or text"
			};
			return {
				...await pressKey(session, sessionId, key),
				backend: "obscura"
			};
		}
		case "bcdp_hover": {
			const { sessionId } = await session.ensureTarget();
			const selector = str$1(args.selector, "");
			let point;
			if (selector === "") point = {
				x: num$1(args.x, 0),
				y: num$1(args.y, 0)
			};
			else {
				const centre = await centreOf(session, sessionId, selector);
				point = {
					x: centre.x,
					y: centre.y
				};
			}
			await session.call("Input.dispatchMouseEvent", {
				type: "mouseMoved",
				x: point.x,
				y: point.y
			}, sessionId);
			return {
				ok: true,
				point,
				backend: "obscura"
			};
		}
		case "bcdp_select": {
			const selector = str$1(args.selector, "");
			if (selector === "") return {
				ok: false,
				text: "bcdp_select: selector is required"
			};
			const values = args.value === void 0 ? [] : Array.isArray(args.value) ? args.value : [args.value];
			const { sessionId } = await session.ensureTarget();
			const wanted = values.map((entry) => {
				if (typeof entry === "object" && entry !== null) {
					const rec = entry;
					return str$1(rec.value, str$1(rec.label, ""));
				}
				return String(entry);
			});
			const value = await evaluate(session, sessionId, `(() => {
        const el = document.querySelector(${j$1(selector)});
        if (!el) return null;
        const wanted = ${j$1(wanted)};
        let chosen = '';
        for (const option of Array.from(el.options || [])) {
          if (wanted.includes(option.value) || wanted.includes(option.text)) {
            option.selected = true;
            chosen = option.value;
            if (!el.multiple) break;
          }
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { chosen, value: el.value };
      })()`);
			if (value === null) return {
				ok: false,
				text: `bcdp_select: no element matches "${selector}"`
			};
			return {
				ok: true,
				selector,
				...value,
				backend: "obscura"
			};
		}
		case "bcdp_check": {
			const selector = str$1(args.selector, "");
			if (selector === "") return {
				ok: false,
				text: "bcdp_check: selector is required"
			};
			const want = args.checked !== false;
			const { sessionId } = await session.ensureTarget();
			const value = await evaluate(session, sessionId, `(() => {
        const el = document.querySelector(${j$1(selector)});
        if (!el) return null;
        const want = ${j$1(want)};
        if (el.checked !== want) el.click();
        return { checked: el.checked === true, changed: el.checked === want };
      })()`);
			if (value === null) return {
				ok: false,
				text: `bcdp_check: no element matches "${selector}"`
			};
			return {
				ok: true,
				selector,
				...value,
				backend: "obscura"
			};
		}
		case "bcdp_scroll": {
			const { sessionId } = await session.ensureTarget();
			const selector = str$1(args.selector, "");
			if (selector !== "") {
				if (await evaluate(session, sessionId, `(() => {
          const el = document.querySelector(${j$1(selector)});
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          return true;
        })()`) !== true) return {
					ok: false,
					text: `bcdp_scroll: no element matches "${selector}"`
				};
				return {
					ok: true,
					selector,
					scrolledIntoView: true,
					backend: "obscura"
				};
			}
			const deltaX = num$1(args.deltaX, 0);
			const deltaY = num$1(args.deltaY, 0);
			const scroll = await scrollOffset(session, sessionId);
			const viewport = await evaluate(session, sessionId, "({ w: window.innerWidth, h: window.innerHeight })");
			const centre = {
				x: num$1(viewport?.w, 1280) / 2,
				y: num$1(viewport?.h, 720) / 2
			};
			const wheeled = await wheel(pageCall(session), sessionId, {
				x: centre.x,
				y: centre.y,
				deltaX,
				deltaY
			});
			if (!wheeled.ok) return {
				ok: false,
				text: `bcdp_scroll: ${wheeled.message}`
			};
			return {
				ok: true,
				from: scroll,
				to: await scrollOffset(session, sessionId),
				backend: "obscura"
			};
		}
		case "bcdp_console": {
			const { sessionId } = await session.ensureTarget();
			const op = str$1(args.op, "drain");
			const subscribed = await ensureConsoleSubscription(session, sessionId);
			const taken = op === "peek" ? snapshot() : drain();
			return {
				ok: true,
				op,
				subscribed,
				count: taken.entries.length,
				truncated: taken.truncated,
				...taken.dropped > 0 ? { dropped: taken.dropped } : {},
				text: renderConsole(taken.entries, taken.dropped)
			};
		}
		case "bcdp_screenshot": {
			const { sessionId } = await session.ensureTarget();
			const format = str$1(args.format, "png") === "jpeg" ? "jpeg" : "png";
			const shot = await captureScreenshot(pageCall(session), sessionId, {
				format,
				...format === "jpeg" ? { quality: num$1(args.quality, 80) } : {}
			});
			if (!shot.ok) return {
				ok: false,
				text: `bcdp_screenshot: ${shot.message}`
			};
			const requested = str$1(args.path, "");
			const path$1 = requested !== "" ? requested : join(tmpdir(), `dsh-browser-cdp-obscura-shot-${Date.now()}.${format === "jpeg" ? "jpg" : "png"}`);
			try {
				writeFileSync(path$1, Buffer.from(shot.data, "base64"));
			} catch (error) {
				return {
					ok: false,
					text: `bcdp_screenshot: cannot write ${path$1}: ${errorText(error)}`
				};
			}
			const identity = await pageIdentity(session, sessionId).catch(() => ({
				url: "",
				title: ""
			}));
			return {
				ok: true,
				path: path$1,
				base64: shot.data,
				bytes: shot.bytes,
				url: identity.url,
				title: identity.title,
				backend: "obscura"
			};
		}
		case "bcdp_tab": {
			const op = str$1(args.op, "list");
			if (op === "list") {
				const targets = await session.listTargets();
				return {
					ok: true,
					tabs: targets.map((target) => ({
						...target,
						active: target.targetId === session.current
					})),
					total: targets.length,
					complete: true,
					backend: "obscura"
				};
			}
			if (op === "current") {
				const { targetId } = await session.ensureTarget();
				return {
					ok: true,
					tab: (await session.listTargets()).find((target) => target.targetId === targetId) ?? {
						targetId,
						url: "",
						title: ""
					},
					backend: "obscura"
				};
			}
			if (op === "new") {
				const url = str$1(args.url, "");
				if (url !== "") return {
					ok: true,
					tab: await navigate(session, url, num$1(args.timeoutMs, 3e4)),
					backend: "obscura"
				};
				const created = await session.call("Target.createTarget", { url: "about:blank" });
				const targetId = typeof created?.targetId === "string" ? created.targetId : "";
				await session.use(targetId);
				return {
					ok: true,
					tab: {
						targetId,
						url: "about:blank",
						title: ""
					},
					backend: "obscura"
				};
			}
			if (op === "switch") {
				const wanted = str$1(args.target, "");
				if (wanted === "") return {
					ok: false,
					text: "bcdp_tab op=switch: pass target (targetId or a URL substring)"
				};
				const targets = await session.listTargets();
				const match = targets.find((target) => target.targetId === wanted) ?? targets.find((target) => target.url.includes(wanted) || target.title.includes(wanted));
				if (match === void 0) return {
					ok: false,
					text: `bcdp_tab op=switch: no tab matches "${wanted}"`
				};
				await session.use(match.targetId);
				return {
					ok: true,
					tab: match,
					backend: "obscura"
				};
			}
			if (op === "close") {
				const wanted = str$1(args.target, session.current ?? "");
				const targets = await session.listTargets();
				if (targets.length <= 1) return {
					ok: false,
					text: "bcdp_tab op=close: this is the last page, and it is not closed (obscura keeps one page per space)"
				};
				const match = targets.find((target) => target.targetId === wanted) ?? targets.find((target) => target.url.includes(wanted) || target.title.includes(wanted));
				if (match === void 0) return {
					ok: false,
					text: `bcdp_tab op=close: no tab matches "${wanted}"`
				};
				await session.closeTarget(match.targetId);
				return {
					ok: true,
					closed: match,
					remaining: (await session.listTargets()).length,
					backend: "obscura"
				};
			}
			return {
				ok: false,
				text: `bcdp_tab: unsupported op=${op} on the obscura backend`
			};
		}
		case "bcdp_http": {
			if (str$1(args.mode, "browser") === "server") return {
				ok: false,
				text: "bcdp_http: mode=server needs Node-side fetch, which this channel does not provide; use mode=browser (the serve sends the request with its own cookies/CORS rules)"
			};
			const url = str$1(args.url, "");
			if (url === "") return {
				ok: false,
				text: "bcdp_http: url is required"
			};
			const { sessionId } = await session.ensureTarget();
			const init = { method: str$1(args.method, "GET").toUpperCase() };
			if (args.headers !== void 0) init.headers = args.headers;
			if (args.body !== void 0) init.body = str$1(args.body, "");
			return {
				ok: true,
				...await evaluate(session, sessionId, `(async () => {
        const response = await fetch(${j$1(url)}, ${j$1(init)});
        const body = await response.text();
        return { ok: response.ok, status: response.status, headers: Array.from(response.headers.entries()), body: body.slice(0, 200000) };
      })()`, { awaitPromise: true }) ?? {},
				backend: "obscura"
			};
		}
		case "bcdp_wait": {
			const op = str$1(args.op, "duration");
			const timeoutMs = num$1(args.timeoutMs, 1e4);
			const { sessionId } = await session.ensureTarget();
			if (op === "duration") {
				const ms = num$1(args.ms, 1e3);
				await new Promise((resolve$1) => setTimeout(resolve$1, Math.max(0, Math.min(ms, timeoutMs))));
				return {
					ok: true,
					waitedMs: ms,
					backend: "obscura"
				};
			}
			if (op === "selector") {
				const selector = str$1(args.selector, "");
				if (selector === "") return {
					ok: false,
					text: "bcdp_wait op=selector: selector is required"
				};
				const state$1 = str$1(args.state, "visible");
				const deadline = Date.now() + timeoutMs;
				for (;;) {
					if (await evaluate(session, sessionId, `(() => {
            const el = document.querySelector(${j$1(selector)});
            if (!el) return false;
            if (${j$1(state$1)} === 'attached') return true;
            if (${j$1(state$1)} === 'hidden') return false;
            if (${j$1(state$1)} === 'detached') return false;
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.visibility !== 'hidden' && style.display !== 'none' && (rect.width > 0 || rect.height > 0);
          })()`) === true) return {
						ok: true,
						selector,
						state: state$1,
						backend: "obscura"
					};
					if (Date.now() >= deadline) return {
						ok: false,
						text: `bcdp_wait op=selector: "${selector}" did not reach state "${state$1}" within ${timeoutMs} ms`
					};
					await new Promise((resolve$1) => setTimeout(resolve$1, 100));
				}
			}
			if (op === "function") {
				const expression = str$1(args.expression, "");
				if (expression === "") return {
					ok: false,
					text: "bcdp_wait op=function: expression is required"
				};
				const deadline = Date.now() + timeoutMs;
				for (;;) {
					if (await evaluate(session, sessionId, `Boolean(${expression})`, { awaitPromise: true }) === true) return {
						ok: true,
						expression,
						backend: "obscura"
					};
					if (Date.now() >= deadline) return {
						ok: false,
						text: `bcdp_wait op=function: expression stayed falsy for ${timeoutMs} ms`
					};
					await new Promise((resolve$1) => setTimeout(resolve$1, 100));
				}
			}
			if (op === "load") {
				await waitForLoad(session, sessionId, timeoutMs);
				return {
					ok: true,
					state: str$1(args.state, "load"),
					backend: "obscura"
				};
			}
			if (op === "url") {
				const pattern = str$1(args.pattern, "");
				const deadline = Date.now() + timeoutMs;
				for (;;) {
					const current = str$1(await evaluate(session, sessionId, "location.href"));
					if (pattern === "" || current.includes(pattern)) return {
						ok: true,
						url: current,
						backend: "obscura"
					};
					if (Date.now() >= deadline) return {
						ok: false,
						text: `bcdp_wait op=url: "${pattern}" not reached within ${timeoutMs} ms (still at ${current})`
					};
					await new Promise((resolve$1) => setTimeout(resolve$1, 150));
				}
			}
			return {
				ok: false,
				text: `bcdp_wait: op=${op} is not available on the obscura backend (supported: duration, selector, function, load, url)`
			};
		}
		case "bcdp_script": {
			const script = str$1(args.script, "");
			if (script === "") return {
				ok: false,
				text: "bcdp_script: script is required",
				backend: "obscura"
			};
			if (args.verbatim === true) return {
				ok: false,
				text: "bcdp_script: verbatim:true promises a bare ego heredoc, which has no equivalent here. Drop verbatim, or activate an ego-cli/CDP link.",
				backend: "obscura"
			};
			const timeoutMs = num$1(args.timeoutMs, 12e4);
			const { sessionId } = await session.ensureTarget();
			return await runScript(session, sessionId, script, timeoutMs);
		}
		default: {
			const reason = UNSUPPORTED_PREFIXES.find((entry) => toolName.startsWith(entry.prefix))?.reason ?? OBSCURA_UNSUPPORTED_REASONS[toolName];
			if (reason !== void 0) return {
				ok: false,
				backend: "obscura",
				text: `${toolName} is not available on the obscura backend: ${reason}. Available here (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(", ")}.`
			};
			return {
				ok: false,
				backend: "obscura",
				text: `${toolName} is not available on the obscura backend. Available here (${OBSCURA_SUPPORTED.length}): ${OBSCURA_SUPPORTED.join(", ")}.`
			};
		}
	}
}
/**
* `bcdp_script` on obscura: the body runs in the HOST process, and every page
* operation is a CDP round trip on the one live connection.
*
* The preloaded surface is deliberately page-shaped (`page.goto` /
* `page.evaluate` / `page.click` …) rather than the ego SDK's task-space
* facade: there are no task spaces on a single-context serve, and pretending
* otherwise would break the first line of every script written for ego.
*/
async function runScript(session, sessionId, body, timeoutMs) {
	const logs = [];
	const format = (value) => typeof value === "string" ? value : (() => {
		try {
			return JSON.stringify(value);
		} catch {
			return String(value);
		}
	})();
	const record = (...values) => {
		logs.push(values.map(format).join(" "));
	};
	const shimConsole = {
		log: record,
		info: record,
		warn: record,
		error: record,
		debug: record
	};
	const page = {
		goto: async (url) => navigate(session, url, Math.min(timeoutMs, 3e4)),
		url: async () => String(await evaluate(session, sessionId, "location.href")),
		title: async () => String(await evaluate(session, sessionId, "document.title")),
		evaluate: async (fnOrExpression, ...rest) => {
			return await evaluate(session, sessionId, typeof fnOrExpression === "function" ? `(${fnOrExpression.toString()})(${rest.map((value) => j$1(value)).join(", ")})` : String(fnOrExpression), { awaitPromise: true });
		},
		text: async (selector) => await evaluate(session, sessionId, `document.querySelector(${j$1(selector)})?.innerText ?? null`),
		content: async () => String(await evaluate(session, sessionId, "document.documentElement ? document.documentElement.outerHTML : \"\"")),
		click: async (selector) => await clickSelector(session, sessionId, selector),
		fill: async (selector, text) => await fillSelector(session, sessionId, selector, text),
		press: async (key) => await pressKey(session, sessionId, key),
		screenshot: async (path$1) => {
			const shot = await captureScreenshot(pageCall(session), sessionId, { format: "png" });
			if (!shot.ok) throw new Error(shot.message);
			const target = path$1 !== void 0 && path$1 !== "" ? path$1 : join(tmpdir(), `dsh-browser-cdp-obscura-script-${Date.now()}.png`);
			writeFileSync(target, Buffer.from(shot.data, "base64"));
			return target;
		},
		waitForSelector: async (selector, waitMs = 1e4) => {
			const deadline = Date.now() + waitMs;
			for (;;) {
				if (await evaluate(session, sessionId, `Boolean(document.querySelector(${j$1(selector)}))`) === true) return true;
				if (Date.now() >= deadline) return false;
				await new Promise((resolve$1) => setTimeout(resolve$1, 100));
			}
		},
		sleep: async (ms) => {
			await new Promise((resolve$1) => setTimeout(resolve$1, ms));
		},
		waitForTimeout: async (ms) => {
			await new Promise((resolve$1) => setTimeout(resolve$1, ms));
		}
	};
	let timer;
	try {
		const factory = new Function("page", "console", "browser", "cdp", `return (async () => { ${body}\n })()`);
		const result = await Promise.race([Promise.resolve(factory(page, shimConsole, void 0, void 0)), new Promise((_, reject) => {
			timer = setTimeout(() => reject(/* @__PURE__ */ new Error(`script timed out after ${timeoutMs} ms`)), timeoutMs);
		})]);
		return {
			ok: true,
			stdout: logs.join("\n"),
			result: result ?? null,
			backend: "obscura"
		};
	} catch (error) {
		const message = errorText(error);
		const hint = /is not defined/.test(message) && /taskSpaces|\bcdp\(/.test(message) ? " (bcdp_script on obscura runs in the host process with page/console preloaded: there are no taskSpaces and no global cdp() on a single-context serve.)" : "";
		return {
			ok: false,
			stdout: logs.join("\n"),
			stderr: message + hint,
			output: message + hint,
			result: null,
			error: message + hint,
			backend: "obscura"
		};
	} finally {
		if (timer !== void 0) clearTimeout(timer);
	}
}

//#endregion
//#region src/cdp/tabbit-receipts.ts
/**
* src/cdp/tabbit-receipts.ts — the per-task receipt budget, tracked locally.
*
* Measured incident (2026-11-13): a Tabbit task accepts 1024 receipts and, once
* full, EVERY `nodejs` call answers with no stdout. The plugin used to burn them
* on the frame poller — one `frame-<ts>-<tab>` receipt every 3 s, ~51 minutes
* per tab — so the WATCH PANEL starved the TOOL PATH: `bcdp_*` all died with
* "tabbit-cli produced no stdout" and nothing could self-heal (the CLI keeps
* receipts; there is no delete).
*
* Two consequences shape this module:
*
*   1. Receipts must be COUNTED where they are created, not asked for later.
*      We create exactly one per `nodejs` run, so a local counter is exact and
*      free; asking the CLI would cost another subprocess per tick.
*   2. The budget must be recycled BEFORE it is empty, because the failure mode
*      is total and opaque. `finish --task X` hands the task back and the next
*      `nodejs` run recreates it on demand (measured: acquisition recycle works),
*      which is why recycling at 80% is a no-op for the caller.
*
* Pure and host-free: the caller decides how to finish/recreate.
*/
/** Receipts a single Tabbit task accepts (measured on tabbit-cli 1.21.21). */
const TABBIT_RECEIPT_QUOTA = 1024;
/** Recycle before the wall, leaving headroom for the finish + retry round trip. */
const TABBIT_RECYCLE_AT = Math.floor(TABBIT_RECEIPT_QUOTA * .8);
function createReceiptLedger(quota = TABBIT_RECEIPT_QUOTA) {
	const used = /* @__PURE__ */ new Map();
	let recycleCount = 0;
	return {
		count: (task) => used.get(task) ?? 0,
		note(task) {
			const next = (used.get(task) ?? 0) + 1;
			used.set(task, next);
			return next;
		},
		reset(task) {
			used.delete(task);
		},
		needsRecycle(task, at) {
			const threshold = at ?? TABBIT_RECYCLE_AT;
			return (used.get(task) ?? 0) >= threshold;
		},
		remaining: (task) => Math.max(0, quota - (used.get(task) ?? 0)),
		recycles: () => recycleCount,
		noteRecycle() {
			recycleCount += 1;
			return recycleCount;
		}
	};
}
/**
* Which browser window the panel should show.
*
* Tabbit reports EVERY tab of EVERY window, so two windows holding the same two
* pages rendered as duplicated pills (“全模式双重” bug). The panel follows the
* window the agent works in:
*
*   1. the window of the tab the agent last drove  (authoritative)
*   2. else the browser's focused window
*   3. else the first tab's window
*   4. else 0 = unscoped
*
* `||`, never `??`: `focusedWindowId` comes back as null on this CLI build and
* is normalised to 0, and 0 is not nullish — a `??` chain would stop there and
* silently leave the strip unscoped (that is how the bug survived one round).
*/
function chooseTabbitWindow(tabs, lastActiveTabId, focusedWindowId) {
	return (lastActiveTabId === null ? void 0 : tabs.find((tab) => tab.tabId === lastActiveTabId))?.windowId || focusedWindowId || tabs[0]?.windowId || 0;
}
/**
* One-line state for the doctor: how close this task is to the wall, and how
* many times we already recycled. Deliberately terse — it lives in `bcdp_doctor`
* output, not in the always-resident schema.
*/
function describeReceipts(ledger, task, quota = TABBIT_RECEIPT_QUOTA) {
	if (task === "") return "none yet (no tabbit task established)";
	return `${ledger.count(task)}/${quota} used, ${ledger.remaining(task)} left, recycles=${ledger.recycles()}`;
}

//#endregion
//#region src/runtime/refresh-sync.ts
function planRefreshSync(input) {
	const { kind, hasTask, allowColdStart: _allowColdStart } = input;
	if (kind === "cdp") return {
		list: false,
		frame: false,
		adopt: false,
		reason: "worker-attach"
	};
	if (kind === "tabbit-cli") {
		if (hasTask) return {
			list: true,
			frame: true,
			adopt: false,
			reason: "task-live"
		};
		return {
			list: true,
			frame: false,
			adopt: false,
			reason: "list-only-needs-task"
		};
	}
	if (kind === "ego-cli" || kind === "lightpanda") return {
		list: false,
		frame: false,
		adopt: false,
		reason: "probe-only"
	};
	return {
		list: false,
		frame: false,
		adopt: false,
		reason: "no-active-link"
	};
}
/**
* Run the plan. Kept dependency-injected so the ordering (list → pick → frame →
* publish, never publish-then-frame) is testable without a browser.
*/
async function runRefreshSync(plan, deps) {
	if (!plan.list) return {
		listed: 0,
		framed: false,
		adopted: false,
		reason: plan.reason
	};
	const inv = await deps.listTabs();
	if (inv === null || inv.tabs.length === 0) return {
		listed: 0,
		framed: false,
		adopted: false,
		reason: "no-tabs"
	};
	const rows = inv.tabs.map((tab) => ({
		targetId: String(tab.tabId),
		active: tab.active === true
	}));
	deps.publish(rows);
	if (!plan.frame) return {
		listed: rows.length,
		framed: false,
		adopted: false,
		reason: plan.reason
	};
	const activeId = deps.pickActive(rows);
	if (activeId === null) return {
		listed: rows.length,
		framed: false,
		adopted: false,
		reason: "no-active-row"
	};
	const tabId = Number(activeId);
	if (!Number.isFinite(tabId) || tabId <= 0) return {
		listed: rows.length,
		framed: false,
		adopted: false,
		reason: "bad-active-id"
	};
	if (plan.adopt) deps.rememberTask();
	const framed = await deps.captureFrame(tabId);
	return {
		listed: rows.length,
		framed: framed.ok,
		adopted: plan.adopt && framed.ok,
		reason: framed.ok ? plan.adopt ? "adopted-and-framed" : "framed" : "frame-failed"
	};
}

//#endregion
//#region src/runtime/close-plan.ts
const CLOSE_SCRATCH_TASK = "dsh-panel-shot";
function planCloseTasks(tasks, tabId, lastTaskName) {
	const ordered = [
		tasks.find((task) => task.ownedTabIds.includes(tabId))?.taskName ?? "",
		lastTaskName,
		CLOSE_SCRATCH_TASK
	].map((name$1) => name$1.trim()).filter((name$1) => name$1 !== "");
	return [...new Set(ordered)];
}

//#endregion
//#region src/cast/run-queue.ts
function createRunQueue(options = {}) {
	const lanes = /* @__PURE__ */ new Map();
	const emit = (key, event) => {
		options.onEvent?.(key, event);
	};
	const lane = (key) => {
		const existing = lanes.get(key);
		if (existing) return existing;
		const created = {
			queue: [],
			latest: null,
			busy: false,
			running: null
		};
		lanes.set(key, created);
		return created;
	};
	const pumpLater = (key) => {
		queueMicrotask(() => {
			pump(key);
		});
	};
	const pump = (key) => {
		const target = lane(key);
		if (target.busy) return;
		target.busy = true;
		(async () => {
			try {
				while (target.queue.length > 0 || target.latest !== null) {
					const next = target.queue.shift() ?? target.latest;
					if (next === null) break;
					if (next === target.latest) target.latest = null;
					target.running = next;
					const controller = new AbortController();
					let timer = null;
					if (next.deadlineMs !== void 0 && next.deadlineMs > 0) timer = setTimeout(() => {
						emit(key, "aborted");
						try {
							controller.abort();
						} catch {}
					}, next.deadlineMs);
					let outcome;
					try {
						outcome = {
							ok: true,
							value: await next.run(controller.signal)
						};
					} catch (error) {
						outcome = {
							ok: false,
							error
						};
					}
					if (timer !== null) clearTimeout(timer);
					target.running = null;
					if (outcome.ok) {
						emit(key, "ran");
						next.resolve(outcome.value);
					} else {
						emit(key, "failed");
						next.reject(outcome.error);
					}
				}
			} finally {
				target.running = null;
				target.busy = false;
				if (target.queue.length > 0 || target.latest !== null) pump(key);
			}
		})();
	};
	const submit = (job, priority) => {
		const target = lane(job.key);
		const deferred = (resolve$1, reject) => ({
			run: job.run,
			resolve: (value) => resolve$1(value),
			reject,
			...job.deadlineMs === void 0 ? {} : { deadlineMs: job.deadlineMs }
		});
		if (priority === "must-run") return new Promise((resolve$1, reject) => {
			target.queue.push(deferred(resolve$1, reject));
			emit(job.key, "enqueued");
			pump(job.key);
		});
		if (target.busy) {
			emit(job.key, "dropped-busy");
			return Promise.resolve(null);
		}
		return new Promise((resolve$1, reject) => {
			if (target.latest !== null) {
				emit(job.key, "replaced");
				target.latest.resolve(null);
			}
			target.latest = deferred(resolve$1, reject);
			emit(job.key, "enqueued");
			pumpLater(job.key);
		});
	};
	return {
		run: (job) => submit(job, "must-run"),
		latest: (job) => submit(job, "opportunistic"),
		isBusy: (key) => lanes.get(key)?.running != null,
		depth: (key) => {
			if (key === void 0) {
				let total = 0;
				for (const value$1 of lanes.values()) total += value$1.queue.length + (value$1.latest === null ? 0 : 1);
				return total;
			}
			const value = lanes.get(key);
			return value === void 0 ? 0 : value.queue.length + (value.latest === null ? 0 : 1);
		}
	};
}

//#endregion
//#region src/runtime/probe-scheduler.ts
function createProbeScheduler(run, options = {}) {
	const debounceMs = options.debounceMs ?? 300;
	const minIntervalMs = options.minIntervalMs ?? 1e3;
	const now = options.now ?? (() => Date.now());
	let running = null;
	let waiters = [];
	let timer = null;
	let queued = false;
	let lastStartedAt = 0;
	/** Run exactly one pass and answer everyone who queued up for it. */
	const fire = async () => {
		const mine = waiters;
		waiters = [];
		lastStartedAt = now();
		const startedAt = now();
		running = run();
		let result = false;
		try {
			result = await running;
			options.onPass?.(now() - startedAt);
		} catch (error) {
			options.onError?.(error, now() - startedAt);
		} finally {
			running = null;
		}
		for (const resolve$1 of mine) resolve$1(result);
		if (queued) {
			queued = false;
			trigger();
		}
	};
	const trigger = () => {
		if (running !== null) {
			queued = true;
			return running;
		}
		const settled = new Promise((resolve$1) => {
			waiters.push(resolve$1);
		});
		if (timer === null) {
			const wait = Math.max(0, debounceMs, minIntervalMs - (now() - lastStartedAt));
			timer = setTimeout(() => {
				timer = null;
				fire();
			}, wait);
		}
		return settled;
	};
	trigger.dispose = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		const parked = waiters;
		waiters = [];
		for (const resolve$1 of parked) resolve$1(false);
	};
	trigger.isRunning = () => running !== null;
	return trigger;
}

//#endregion
//#region src/jev/wire.ts
const noul = (instructions, criteria) => criteria === void 0 ? {
	type: "noul",
	instructions
} : {
	type: "noul",
	instructions,
	criteria
};
const choice = (instructions, criteria) => ({
	type: "choice",
	instructions,
	criteria
});
/** `choice` options: an option table is a fixed head budget, so more is worse. */
const MAX_CHOICE_OPTIONS = 255;
/** `score` levels: ≥2 to be a scale at all, ≤10 per the protocol. */
const MIN_SCORE_LEVELS = 2;
const MAX_SCORE_LEVELS = 10;
const MAX_QUESTIONS = 256;
/**
* Validate a question set against the SERVER's rules.
*
* Returns every issue rather than the first, because a caller fixing one 422 at
* a time over a network round trip is the slowest possible way to converge.
* `over`-limits are separated from `invalid`-shapes: an over-limit table is a
* design decision to revisit, a wrong shape is a bug.
*/
function validateQuestions(questions) {
	const issues = [];
	const ids = Object.keys(questions);
	if (ids.length === 0) issues.push({
		code: "questions-empty",
		message: "a request needs at least one question",
		questionId: ""
	});
	if (ids.length > MAX_QUESTIONS) issues.push({
		code: "questions-over-limit",
		message: `${ids.length} questions exceeds the protocol limit of ${MAX_QUESTIONS}`,
		questionId: ""
	});
	for (const id of ids) {
		const question = questions[id];
		if (question === void 0) continue;
		if (question.type === "noul") {
			if (question.instructions.trim() === "") issues.push({
				code: "noul-instructions-empty",
				message: "noul needs instructions",
				questionId: id
			});
			continue;
		}
		if (question.type === "choice") {
			const keys = Object.keys(question.criteria);
			if (keys.length === 0) issues.push({
				code: "choice-criteria-empty",
				message: "a choice question needs a non-empty option table — an empty candidate list is not a valid question",
				questionId: id
			});
			else if (keys.length > MAX_CHOICE_OPTIONS) issues.push({
				code: "choice-criteria-over-limit",
				message: `${keys.length} options exceeds the protocol limit of ${MAX_CHOICE_OPTIONS}`,
				questionId: id
			});
			continue;
		}
		const levels = question.criteria;
		if (levels.length < MIN_SCORE_LEVELS || levels.length > MAX_SCORE_LEVELS) issues.push({
			code: "score-criteria-out-of-range",
			message: `a score question needs ${MIN_SCORE_LEVELS}..${MAX_SCORE_LEVELS} levels (got ${levels.length})`,
			questionId: id
		});
	}
	return issues;
}
/** Build the request body. Only the three allowed keys are ever emitted. */
function buildSystemOneRequest(state$1, questions, model) {
	return {
		model,
		state: state$1,
		questions
	};
}
/**
* Coerce a server answer set into ours, and REPORT what it could not use.
*
* The rule this follows was learned in JevLoop's own parser and is worth
* repeating: a malformed answer is MORE dangerous than a failed request. A
* failure is caught by the fallback chain; a fabricated `0` is a definite
* "no" that silently steers the loop. So a value-free answer is DROPPED and
* named, never defaulted.
*/
function normalizeAnswers(raw, expected) {
	const answers = {};
	const dropped$1 = [];
	if (raw === null || typeof raw !== "object") return {
		answers,
		dropped: dropped$1,
		missing: [...expected]
	};
	for (const [id, value] of Object.entries(raw)) {
		if (value === null || typeof value !== "object") {
			dropped$1.push(id);
			continue;
		}
		const record = value;
		if (isFiniteNumber(record.noul)) {
			answers[id] = {
				type: "noul",
				noul: clamp(record.noul, 0, 1)
			};
			continue;
		}
		if (typeof record.choice === "string" && record.choice !== "") {
			const probabilities = numberMap(record.probabilities);
			answers[id] = {
				type: "choice",
				choice: record.choice,
				probabilities,
				confidence: isFiniteNumber(record.confidence) ? record.confidence : maxOf(probabilities)
			};
			continue;
		}
		if (isFiniteNumber(record.score)) {
			const probabilities = numberMap(record.probabilities);
			answers[id] = {
				type: "score",
				score: record.score,
				legend: stringMap(record.legend),
				probabilities,
				confidence: isFiniteNumber(record.confidence) ? record.confidence : maxOf(probabilities)
			};
			continue;
		}
		dropped$1.push(id);
	}
	return {
		answers,
		dropped: dropped$1,
		missing: expected.filter((id) => !(id in answers))
	};
}
/**
* The probability of the option that was picked.
*
* This — not `confidence` — is the number a threshold may use. `confidence` is
* a normalised entropy (`1 - H/log(k)`), so the same threshold means something
* different at 2 options and at 20; a bare `top` threshold does not move when
* the option table grows.
*/
function topProbability(answer) {
	if (answer === void 0) return 0;
	if (answer.type === "choice") return answer.probabilities[answer.choice] ?? 0;
	if (answer.type === "noul") return Math.max(answer.noul, 1 - answer.noul);
	return answer.confidence ?? 0;
}
/** The runner-up's probability — what a margin threshold compares against. */
function runnerUpProbability(answer) {
	if (answer === void 0 || answer.type !== "choice") return 0;
	return Object.values(answer.probabilities).sort((a, b) => b - a)[1] ?? 0;
}
/**
* The choice gate: `top ≥ minTop` AND (`top - runnerUp ≥ minMargin`).
*
* Both halves are required. A top of 0.8 with a runner-up of 0.79 is a coin
* flip wearing a confident number, and acting on it is how an agent clicks the
* wrong button while every metric says it was sure.
*/
function checkChoiceMargin(answer, minTop, minMargin) {
	if (answer === void 0) return {
		ok: false,
		top: 0,
		runnerUp: 0,
		margin: 0,
		code: "no-answer"
	};
	const top = topProbability(answer);
	const second = runnerUpProbability(answer);
	const margin = Math.max(0, top - second);
	if (top < minTop) return {
		ok: false,
		top,
		runnerUp: second,
		margin,
		code: "below-top"
	};
	if (margin < minMargin) return {
		ok: false,
		top,
		runnerUp: second,
		margin,
		code: "below-margin"
	};
	return {
		ok: true,
		top,
		runnerUp: second,
		margin,
		code: ""
	};
}
const THRESHOLD_BUCKETS = [
	{
		maxCandidates: 5,
		minTop: .6,
		minMargin: 0
	},
	{
		maxCandidates: 8,
		minTop: .6,
		minMargin: .1
	},
	{
		maxCandidates: 20,
		minTop: .5,
		minMargin: .15
	}
];
/** The bucket for a candidate count. Above the last bucket, the strictest applies. */
function bucketFor(candidateCount) {
	for (const bucket of THRESHOLD_BUCKETS) if (candidateCount <= bucket.maxCandidates) return bucket;
	return THRESHOLD_BUCKETS[THRESHOLD_BUCKETS.length - 1] ?? {
		maxCandidates: 20,
		minTop: .5,
		minMargin: .15
	};
}
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
function numberMap(value) {
	const out = {};
	if (value === null || typeof value !== "object") return out;
	for (const [key, raw] of Object.entries(value)) {
		const num$3 = Number(raw);
		if (Number.isFinite(num$3)) out[key] = num$3;
	}
	return out;
}
function stringMap(value) {
	const out = {};
	if (value === null || typeof value !== "object") return out;
	for (const [key, raw] of Object.entries(value)) if (typeof raw === "string") out[key] = raw;
	return out;
}
function maxOf(map) {
	const values = Object.values(map);
	return values.length === 0 ? 0 : Math.max(...values);
}

//#endregion
//#region src/jev/judge.ts
/** The canonical provider order. Index order is priority order. */
const PROVIDER_ORDER = [
	"jev",
	"laya",
	"rule",
	"refuse"
];
const defaultJudgeDeps = () => ({
	fetch: (...args) => globalThis.fetch(...args),
	now: () => Date.now()
});
/**
* One HTTP judge. `jev` and `laya` are the same class with different config,
* because they ARE the same protocol — the only differences that matter are the
* endpoint, the key, and the model name.
*/
var HttpJudgeProvider = class {
	name;
	config;
	constructor(name$1, config) {
		this.name = name$1;
		this.config = config;
	}
	available() {
		if (this.config.baseUrl.trim() === "") return {
			ok: false,
			reason: `${this.name}-no-base-url`
		};
		if (this.config.apiKey.trim() === "") return {
			ok: false,
			reason: `${this.name}-no-api-key`
		};
		if (this.config.model.trim() === "") return {
			ok: false,
			reason: `${this.name}-no-model`
		};
		return {
			ok: true,
			reason: ""
		};
	}
	async decide(req, deps) {
		const started = deps.now();
		const fatal = validateQuestions(req.questions).filter((issue) => issue.code !== "choice-criteria-over-limit");
		if (fatal.length > 0) return refuse(this.name, started, deps.now(), fatal.map((issue) => `${issue.code}:${issue.questionId}`));
		const body = buildSystemOneRequest(req.state, req.questions, this.config.model);
		const url = `${this.config.baseUrl.replace(/\/+$/, "")}/v1/systemone`;
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
		try {
			const response = await deps.fetch(url, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${this.config.apiKey}`
				},
				body: JSON.stringify(body),
				signal: controller.signal
			});
			if (!response.ok) return refuse(this.name, started, deps.now(), [`http-${response.status}`]);
			const payload = await response.json();
			const normalized = normalizeAnswers(payload.answers, Object.keys(req.questions));
			const latencyMs = deps.now() - started;
			const warnings = [];
			if (normalized.dropped.length > 0) warnings.push({
				code: "answers-dropped",
				message: `${this.name} returned unusable values for: ${normalized.dropped.join(", ")}`,
				provider: this.name
			});
			return {
				answers: normalized.answers,
				provider: this.name,
				model: typeof payload.model === "string" ? payload.model : this.config.model,
				latencyMs,
				usage: payload.usage === void 0 ? void 0 : { raw: payload.usage },
				degraded: false,
				trace: [],
				warnings,
				dropped: normalized.dropped,
				missing: normalized.missing
			};
		} catch (error) {
			const code = controller.signal.aborted ? "timeout" : "network";
			return refuse(this.name, started, deps.now(), [`${code}:${messageOf$2(error)}`]);
		} finally {
			clearTimeout(timer);
		}
	}
};
var RuleJudgeProvider = class {
	name = "rule";
	rule;
	constructor(rule) {
		this.rule = rule;
	}
	available() {
		return {
			ok: true,
			reason: ""
		};
	}
	async decide(req, deps) {
		const started = deps.now();
		let answers = {};
		const warnings = [];
		try {
			answers = this.rule(req);
		} catch (error) {
			warnings.push({
				code: "rule-threw",
				message: messageOf$2(error),
				provider: "rule"
			});
		}
		const normalized = normalizeAnswers(answers, Object.keys(req.questions));
		return {
			answers: normalized.answers,
			provider: "rule",
			model: "rule",
			latencyMs: deps.now() - started,
			degraded: true,
			trace: [],
			warnings,
			dropped: normalized.dropped,
			missing: normalized.missing
		};
	}
};
/**
* The terminal hop. It never answers — it reports that no provider could.
*
* Kept as a provider rather than an exception so the chain has ONE return shape
* and a caller cannot accidentally treat "unavailable" as "no action needed".
* `answers` is empty and `missing` names every question that went unanswered.
*/
var RefuseJudgeProvider = class {
	name = "refuse";
	reasons;
	constructor(reasons) {
		this.reasons = [...reasons];
	}
	available() {
		return {
			ok: true,
			reason: ""
		};
	}
	async decide(req, _deps) {
		return {
			answers: {},
			provider: "refuse",
			model: "",
			latencyMs: 0,
			degraded: true,
			trace: [...this.reasons],
			warnings: [{
				code: "judge-unavailable",
				message: "no configured provider could answer",
				provider: "refuse"
			}],
			dropped: [],
			missing: Object.keys(req.questions)
		};
	}
};
/**
* Resolve the chain, then run it IN ORDER until one hop answers.
*
* The two behaviours worth stating explicitly:
*
*  - A provider that is unavailable for a NAMED reason is skipped, not called,
*    which is how a missing key costs zero round trips instead of one 401.
*  - A provider that is called and fails DOES fall through to the next hop, but
*    the failure is recorded. Silent fall-through is the defect this file exists
*    to avoid; loud fall-through is the feature.
*/
var JudgeChain = class {
	config;
	deps;
	constructor(config, deps = defaultJudgeDeps()) {
		this.config = config;
		this.deps = deps;
	}
	/** The providers in priority order, each with its availability verdict. */
	resolve() {
		const prefer = this.config.prefer ?? PROVIDER_ORDER;
		const byName = /* @__PURE__ */ new Map();
		if (this.config.jev !== null) byName.set("jev", new HttpJudgeProvider("jev", this.config.jev));
		if (this.config.laya !== null) byName.set("laya", new HttpJudgeProvider("laya", this.config.laya));
		if (this.config.rule !== null) byName.set("rule", new RuleJudgeProvider(this.config.rule));
		const out = [];
		for (const name$1 of prefer) {
			if (name$1 === "refuse") continue;
			const provider = byName.get(name$1);
			if (provider === void 0) continue;
			const verdict = provider.available();
			out.push({
				provider,
				available: verdict.ok,
				reason: verdict.reason
			});
		}
		return out;
	}
	async decide(req) {
		const chain = [];
		const trace = [];
		const warnings = [];
		const started = this.deps.now();
		const hops = this.resolve();
		const firstConfigured = hops[0]?.provider.name ?? null;
		for (const hop of hops) {
			if (!hop.available) {
				chain.push(`${hop.provider.name}:skipped`);
				trace.push(`${hop.provider.name}-skipped:${hop.reason}`);
				warnings.push({
					code: "provider-skipped",
					message: hop.reason,
					provider: hop.provider.name
				});
				continue;
			}
			const response = await hop.provider.decide(req, this.deps);
			warnings.push(...response.warnings);
			if (response.provider === "refuse") {
				chain.push(`${hop.provider.name}:failed`);
				trace.push(...response.trace.map((entry) => `${hop.provider.name}-${entry}`));
				continue;
			}
			chain.push(`${hop.provider.name}:answered`);
			return {
				...response,
				degraded: hop.provider.name !== firstConfigured || response.degraded,
				trace,
				warnings,
				chain,
				latencyMs: this.deps.now() - started
			};
		}
		const refused = await new RefuseJudgeProvider(trace).decide(req, this.deps);
		chain.push("refuse:terminal");
		return {
			...refused,
			warnings: [...warnings, ...refused.warnings],
			chain,
			latencyMs: this.deps.now() - started
		};
	}
};
function refuse(provider, started, ended, reasons) {
	return {
		answers: {},
		provider: "refuse",
		model: "",
		latencyMs: Math.max(0, ended - started),
		degraded: true,
		trace: reasons,
		warnings: [],
		dropped: [],
		missing: []
	};
}
function messageOf$2(error) {
	if (error instanceof Error) return error.message;
	return String(error);
}

//#endregion
//#region src/jev/client.ts
/**
* Parse the saved `judgePrefer` string into a legal hop order.
*
* See the header for the three rules. Note that an EMPTY result is not an error:
* with nothing legal left, the order is just `[refuse]`, which is a truthful
* description of "the user disabled every hop".
*/
function resolvePreferOrder(raw) {
	const legal = PROVIDER_ORDER.filter((name$1) => name$1 !== "refuse");
	const seen = [];
	for (const token of raw.split(",")) {
		const name$1 = token.trim();
		if (name$1 === "refuse") continue;
		if (!legal.includes(name$1)) continue;
		if (seen.includes(name$1)) continue;
		seen.push(name$1);
	}
	return [...seen, "refuse"];
}
/** A rule judge that is deliberately, visibly trivial. */
function defaultRuleJudge() {
	return (req) => {
		const answers = {};
		for (const [id, question] of Object.entries(req.questions)) {
			if (question.type !== "choice") continue;
			const first = Object.keys(question.criteria)[0];
			if (first === void 0) continue;
			const choice$1 = "wait" in question.criteria ? "wait" : first;
			answers[id] = {
				type: "choice",
				choice: choice$1,
				probabilities: { [choice$1]: 1 },
				confidence: 1
			};
		}
		return answers;
	};
}
/**
* Build the judge runtime from settings.
*
* A hop is configured only when it has a URL: an empty `jevUrl` means the user
* has no JEV judge, which is a different fact from "the JEV judge is
* misconfigured". The first should be silent and the second should be reported,
* and this is the branch that keeps them apart.
*/
function buildJudgeRuntime(settings, options = {}) {
	const order = resolvePreferOrder(settings.prefer);
	const jev = settings.jevUrl.trim() === "" ? null : httpConfig(settings.jevUrl, settings.jevKey, settings.jevModel);
	const laya = settings.layaUrl.trim() === "" ? null : httpConfig(settings.layaUrl, settings.layaKey, settings.layaModel);
	const deps = {
		fetch: options.fetch ?? ((...args) => globalThis.fetch(...args)),
		now: options.now ?? (() => Date.now())
	};
	return {
		chain: new JudgeChain({
			jev,
			laya,
			rule: options.withoutRule === true ? null : options.rule ?? defaultRuleJudge(),
			prefer: order
		}, deps),
		settings,
		order,
		hops: []
	};
}
const httpConfig = (baseUrl, apiKey, model) => ({
	baseUrl: baseUrl.trim(),
	apiKey: apiKey.trim(),
	model: model.trim() === "" ? "laya" : model.trim(),
	timeoutMs: 15e3
});
/**
* Assemble the request body for one hop.
*
* Returns the issues ALONGSIDE the body rather than throwing: a caller that is
* previewing a body (`dryRun`) wants to see what is wrong with it, and a caller
* about to send needs to refuse. Splitting those two decisions between the
* assembler and the sender is what keeps "preview" and "send" from drifting into
* two different encoders.
*/
function assembleSystemOneBody(input, hop) {
	return {
		body: buildSystemOneRequest(input.state, input.questions, input.model),
		issues: validateQuestions(input.questions),
		url: `${hop.baseUrl.replace(/\/+$/, "")}/v1/systemone`
	};
}
/** Send one already-assembled body through the chain, refusing an invalid one. */
async function sendJudge(runtime, request$1) {
	const fatal = validateQuestions(request$1.questions).filter((issue) => issue.code !== "choice-criteria-over-limit");
	if (fatal.length > 0) return {
		answers: {},
		provider: "refuse",
		model: "",
		latencyMs: 0,
		degraded: true,
		trace: fatal.map((issue) => `invalid-questions:${issue.code}:${issue.questionId}`),
		warnings: [],
		dropped: [],
		missing: Object.keys(request$1.questions),
		chain: ["local:refused"]
	};
	return runtime.chain.decide(request$1);
}
/**
* A one-line-per-hop description of the chain, for `bcdp_jev_status`.
*
* Computed WITHOUT calling anything, because a status tool that performs a
* request every time it is asked for status is a status tool nobody runs.
*/
function describeJudge(runtime) {
	const lines = [];
	const resolved = runtime.chain.resolve();
	for (const name$1 of runtime.order) {
		if (name$1 === "refuse") {
			lines.push("refuse    terminal (always available; a refusal is a result, not an error)");
			continue;
		}
		const hop = resolved.find((entry) => entry.provider.name === name$1);
		if (hop === void 0) {
			lines.push(`${pad(name$1)} not configured`);
			continue;
		}
		lines.push(hop.available ? `${pad(name$1)} ready` : `${pad(name$1)} SKIPPED (${hop.reason})`);
	}
	return lines;
}
const pad = (name$1) => (name$1 + "        ").slice(0, 9);

//#endregion
//#region src/jev/prompt.ts
const DEFAULT_HISTORY_LIMIT = 5;
/**
* Assemble the `state` string handed to a judge.
*
* Deterministic: same inputs, same string, byte for byte. That matters more
* than it looks — a prompt that varies run to run makes a judge's change of
* mind unattributable, and this pipeline is judged on being debuggable.
*/
function buildIntentState(input) {
	const limit = input.historyLimit ?? DEFAULT_HISTORY_LIMIT;
	const excluded = new Set(input.excluded ?? []);
	const sections = [];
	sections.push(buildIntentSection(input.intent));
	if (input.progress !== void 0) sections.push(buildProgressSection(input.progress));
	sections.push(buildFrameSection(input));
	const history = buildHistorySection(input.history ?? [], limit, excluded);
	if (history !== "") sections.push(history);
	const state$1 = sections.join("\n\n");
	assertJudgeIsolation(state$1);
	return state$1;
}
/** The only headings a judge context may contain. */
const JUDGE_SECTIONS = [
	"INTENT",
	"PROGRESS",
	"FRAME",
	"HISTORY"
];
/**
* Throw if the composed judge context carries a section outside the allow-list.
*
* This is the enforcement half of "the UI-controlling judge must not carry the
* agent's session". Without it, isolation is a convention that holds until
* somebody adds a helpful extra section; with it, that addition fails loudly on
* the first run instead of silently inflating every judgement.
*/
function assertJudgeIsolation(state$1) {
	for (const line of state$1.split("\n")) {
		if (!line.startsWith("# ")) continue;
		const heading = line.slice(2).trim();
		if (!/^[A-Z][A-Z_-]*$/.test(heading)) continue;
		if (!JUDGE_SECTIONS.includes(heading)) throw new Error(`judge context leaked a non-judge section: "# ${heading}". Allowed: ${JUDGE_SECTIONS.join(", ")}. The judge must see the intent, the page, the progress and the local history — never the agent session.`);
	}
}
function buildProgressSection(progress) {
	const lines = [
		"# PROGRESS",
		`step: ${progress.step} of ${progress.stepBudget}`,
		`budget left: judge=${progress.judgeLeft} captures=${progress.capturesLeft}`
	];
	if (progress.chapters.length === 0) lines.push("chapters entered: none yet");
	else {
		lines.push("chapters entered:");
		for (const chapter of progress.chapters) lines.push(`  - ${chapter.key}: ${chapter.attempts} attempt(s), ${chapter.outcome}`);
	}
	if (progress.completed.length === 0) lines.push("actions that succeeded: none yet");
	else {
		lines.push("actions that succeeded:");
		for (const done of progress.completed) lines.push(`  - ${done}`);
	}
	if (progress.note !== "") lines.push(`note: ${progress.note}`);
	return lines.join("\n");
}
function buildIntentSection(intent) {
	const lines = [
		"# INTENT",
		`goal: ${intent.goal}`,
		`kind: ${intent.kind}`,
		`source: ${intent.source}`
	];
	if (intent.targetHints.length > 0) {
		lines.push("targets:");
		for (const hint of intent.targetHints) lines.push(`  - ${hint}`);
	}
	if (intent.successCriteria.length > 0) {
		lines.push("done when:");
		for (const criterion of intent.successCriteria) lines.push(`  - ${criterion}`);
	}
	if (intent.stopConditions.length > 0) {
		lines.push("stop when:");
		for (const condition of intent.stopConditions) lines.push(`  - ${condition}`);
	}
	return lines.join("\n");
}
function buildFrameSection(input) {
	const { frame } = input;
	const chunk = input.chunk ?? null;
	const lines = [
		"# FRAME",
		`frameId: ${frame.frameId}`,
		`url: ${frame.target.url}`,
		frame.target.title === "" ? "" : `title: ${frame.target.title}`,
		`viewport: ${frame.viewport.width}x${frame.viewport.height} @${frame.viewport.devicePixelRatio}x scroll(${frame.viewport.scrollX},${frame.viewport.scrollY})`,
		frame.image === null ? "screenshot: none (judge from the list below)" : `screenshot: attached (${frame.image.format})`,
		`candidates: ${frame.dom.total}${frame.dom.truncated ? " (TRUNCATED — more exist than are listed)" : ""}`
	];
	if (chunk !== null) lines.push(`chunk: ${chunk.chunkIndex}/${chunk.chunkTotal} (${chunk.itemCount} items, mostly in ${chunk.containerHint})`);
	const chapter = input.chapter ?? null;
	if (chapter !== null) {
		lines.push(`chapter: ${chapter.key} — ${chapter.label}`);
		lines.push(`  (this is ONE section of the page; ${chapter.total} other candidate(s) live elsewhere and were NOT re-listed)`);
	}
	const nodes = input.nodes ?? (chunk === null ? frame.dom.nodes : chunk.nodes);
	lines.push("", ...nodes.map(formatNode));
	return lines.filter((line) => line !== "").join("\n");
}
/**
* One candidate line: `7. button "Sign in" [nav] (disabled)`.
*
* Field order is fixed and role precedes name because that is how a screen
* reader announces it — the same order a model has seen millions of times.
*/
function formatNode(node) {
	const flags = [];
	if (node.state.disabled) flags.push("disabled");
	if (node.state.checked) flags.push("checked");
	if (node.state.expanded) flags.push("expanded");
	const suffix = flags.length === 0 ? "" : ` (${flags.join(", ")})`;
	return `${node.n}. ${node.role} "${node.name}" [${node.container}]${suffix}`;
}
/**
* Render the HISTORY section, or `''` when there is nothing to say.
*
* Returning `''` for the empty case is deliberate rather than tidiness: a judge
* shown an empty `# HISTORY` header on the very first frame is being told the
* loop has a past when it does not, and "excluded:" with nothing after it reads
* as "everything is excluded" to a careless reader. Nothing is omitted that
* would change a decision.
*/
function buildHistorySection(history, limit, excluded) {
	const recent = history.slice(-limit);
	if (recent.length === 0 && excluded.size === 0) return "";
	const lines = ["# HISTORY"];
	if (recent.length === 0) lines.push("(no actions taken yet — this is the first judgement on this frame)");
	else for (const step$1 of recent) {
		const target = step$1.n === 0 ? "" : ` n=${step$1.n}`;
		const acted = step$1.acted === void 0 ? "" : ` — <${step$1.acted.tagName}${step$1.acted.className ? ` class="${step$1.acted.className}"` : ""}>${step$1.acted.text}</${step$1.acted.tagName}>`;
		lines.push(`- ${step$1.action}${target} ${step$1.ok ? "ok" : "FAILED"}: ${step$1.note}${acted}`);
	}
	if (excluded.size > 0) {
		const ids = [...excluded].sort((a, b) => a - b);
		lines.push(`excluded (do not propose these): ${ids.join(", ")}`);
	}
	return lines.join("\n");
}
/** The fixed control question. Exactly 5 options — it anchors a threshold bucket. */
const CONTROL_CHOICE_ID = "control";
/**
* The control question: what should happen next, at the coarsest granularity.
*
* Five options is not arbitrary. It is the smallest set that covers the five
* real outcomes (we are finished / act on something visible / look elsewhere /
* wait for a change / cannot proceed), and staying at five keeps it in the
* loosest threshold bucket — a 20-way question needs a much higher bar.
*
* `blocked` is separate from `done` on purpose. "Finished" and "stuck" both mean
* stop, but conflating them turns an unrecoverable stuck state into a success.
*/
function controlQuestion(canScroll$1) {
	const criteria = {
		done: "the intent is already satisfied by what is on screen; no further action is needed",
		act: "an element in the candidate list should be clicked or filled to make progress",
		wait: "the page is mid-transition or loading; the same frame should be looked at again shortly",
		blocked: "the intent cannot be progressed from this state — a login wall, a hard error, or a missing precondition"
	};
	if (canScroll$1) criteria.scroll = "the needed element is not in this list but the page can be scrolled to reveal more";
	return choice("Decide the next step towards the intent. Pick exactly one option.", criteria);
}
/**
* The chapter question: WHICH PART of the page should we look in.
*
* This is the "narrow the search" level, and it exists because of how the
* thresholds work rather than out of tidiness: every gate in `wire.ts` is
* bucketed by candidate count, so a 20-way question is judged with a looser bar
* than a 5-way one. Asking "which section" (a handful of options) and then
* "which element in it" (a handful more) puts BOTH rounds in stricter buckets
* than one 20-way round — the accuracy gain follows from the counts.
*
* The value of each option is written as a CONDITION, like every other choice
* here. Writing it as a noun label ("the nav bar") is the standard way to make a
* routing question useless: the judge then matches the label against the goal
* text instead of reasoning about where the intent can be satisfied.
*/
function chapterQuestion(chapters) {
	if (chapters.length === 0) throw new Error("chapterQuestion needs at least one chapter — an empty table is not a valid question");
	const criteria = {};
	for (const chapter of chapters) {
		const sample = chapter.nodes.slice(0, 4).map((node) => `${node.role} "${node.name}"`).join(", ");
		const more = chapter.nodes.length > 4 ? `, +${chapter.nodes.length - 4} more` : "";
		criteria[chapter.key] = `${chapter.label} holds the control this intent needs — it contains ${chapter.nodes.length} candidate(s): ${sample}${more}`;
	}
	return choice("Which part of the page should be searched for the next action? Answer with the section key.", criteria);
}
/** The in-chunk question: which numbered candidate to act on. */
function pickQuestion(nodes) {
	if (nodes.length === 0) throw new Error("pickQuestion needs at least one candidate — an empty table is not a valid question");
	const criteria = {};
	for (const node of nodes) criteria[String(node.n)] = `act on ${node.role} "${node.name}"${node.state.disabled ? " (currently disabled)" : ""}`;
	return choice("Pick the single candidate to act on next. Answer with its number.", criteria);
}
/** The completion gate. A `noul` because it is a yes/no, not a choice. */
function doneQuestion(successCriteria) {
	return noul("Is the intent satisfied by the current frame alone, with no further action?", {
		true: successCriteria.length === 0 ? "the intent is satisfied" : `all of: ${successCriteria.join("; ")}`,
		false: "at least one condition is not yet observable on screen"
	});
}
/** The danger `score` question. 5 levels — the protocol allows 10, accuracy does not. */
const DANGER_LEVELS = [
	"harmless — reading or navigating only",
	"minor — reversible, no data changed",
	"moderate — changes page state but is undoable",
	"serious — submits data or changes an account setting",
	"irreversible — deletes, pays, or publishes"
];
function dangerQuestion() {
	return {
		type: "score",
		instructions: "How risky is acting on the chosen candidate? Choose the level.",
		criteria: [...DANGER_LEVELS]
	};
}
/**
* Ask the control question alone.
*
* The first round is always control-only. Asking "which of these 20 elements"
* before knowing whether we should act at all is how a loop clicks things on a
* page it was supposed to leave alone.
*/
function controlQuestions(canScroll$1) {
	return { [CONTROL_CHOICE_ID]: controlQuestion(canScroll$1) };
}
/** The evaluation round's question id. */
const EVALUATION_CHOICE_ID = "progress";
/** The three progress verdicts. Deliberately three, and deliberately not a score. */
const PROGRESS_VERDICTS = [
	"inprogress",
	"done",
	"fail"
];
/**
* The progress evaluation, asked AFTER an action.
*
* Three options rather than a `score`, because the three outcomes lead to three
* different PLACES and an ordinal scale cannot express that:
*
*   inprogress → the loop continues by itself, nobody is told
*   done       → checked against successCriteria, then the run ends
*   fail       → handed back to the model with recovery options
*
* A `score` of 0..4 would need a threshold on top, and the threshold would then
* be the thing deciding whether to hand back — one more number to calibrate for
* no gain over simply naming the three states.
*
* The question is about the STEP, not the goal: `done` here means "the action I
* just took finished the job", which is why it is worth re-checking rather than
* believing. The failure it catches is the commonest one of all — an action that
* reports success and changes nothing.
*/
function evaluationQuestion() {
	return choice("The action above has just been carried out. Did it move the intent forward? Pick exactly one.", {
		inprogress: "the action had an effect and the intent is closer, but more steps are still needed — continue",
		done: "the intent is now fully satisfied by what is on screen, so no further action is required",
		fail: "the action did not achieve what it was for, or the page did not change as expected — this needs a different approach"
	});
}
/** The evaluation round's question set. */
function evaluationQuestions() {
	return { [EVALUATION_CHOICE_ID]: evaluationQuestion() };
}
/** The chapter round's question set: one question, keyed `chapter`. */
const CHAPTER_CHOICE_ID = "chapter";
function chapterQuestions(chapters) {
	return { [CHAPTER_CHOICE_ID]: chapterQuestion(chapters) };
}
/** The full second-round question set: an element to act on, and how risky it is. */
function pickQuestions(nodes) {
	return {
		candidate: pickQuestion(nodes),
		danger: dangerQuestion()
	};
}
/** Can this frame scroll — i.e. is "scroll" a meaningful control option? */
function canScroll(frame) {
	return frame.viewport.scrollY > 0 || frame.viewport.scrollX > 0 || frame.dom.total === 0;
}

//#endregion
//#region src/jev/render.ts
const DEFAULT_RENDER_TUNING = {
	timeoutMs: 15e3,
	graceMs: 3e4,
	stdoutMaxBytes: 4 * 1024 * 1024,
	stderrMaxBytes: 64 * 1024
};
/** `node` is assumed present: the worker is our own JS and the host runs Node. */
const defaultNodePath = () => process.execPath;
/**
* Build the stdin script: connect first, then each step, all as separate lines.
*
* `id` values are 1..N in emission order so the replies can be matched by id
* rather than by position — a worker that logs an unsolicited line cannot shift
* the mapping.
*/
function buildWorkerScript(options) {
	const lines = [];
	lines.push(JSON.stringify({
		id: 1,
		method: "connect",
		params: {
			wsUrl: options.wsUrl,
			...options.targetId === void 0 || options.targetId === "" ? {} : { targetId: options.targetId }
		}
	}));
	options.steps.forEach((step$1, index) => {
		lines.push(JSON.stringify({
			id: index + 2,
			method: step$1.method,
			params: step$1.params ?? {}
		}));
	});
	return `${lines.join("\n")}\n`;
}
/**
* Parse the worker's stdout into replies, keyed by id.
*
* Tolerant on purpose: a shebang banner, a stray log line, or a truncated final
* line must not lose the replies that DID arrive. Unparsable lines are skipped;
* a missing reply for a requested id surfaces as an explicit failure at the
* call site instead of an `undefined` that reads like an empty result.
*/
function parseWorkerReplies(stdout) {
	const replies = /* @__PURE__ */ new Map();
	for (const raw of stdout.split("\n")) {
		const line = raw.trim();
		if (line === "" || line[0] !== "{") continue;
		let parsed;
		try {
			parsed = JSON.parse(line);
		} catch {
			continue;
		}
		if (typeof parsed.id === "number") replies.set(parsed.id, parsed);
	}
	return replies;
}
/**
* Run one render call: spawn the worker, run connect + the steps, collect.
*
* Never throws for a worker-level failure. A failure is DATA here — the caller
* decides whether a dead connection is fatal, and mixing "could not spawn" with
* "the page had no candidates" into one exception path is how a retry loop ends
* up retrying the wrong thing.
*/
async function runRenderCall(subprocess, options) {
	const tuning = {
		...DEFAULT_RENDER_TUNING,
		...options.tuning
	};
	const spec = {
		argv: [options.nodePath ?? defaultNodePath(), options.workerPath],
		cwd: options.cwd ?? process.cwd(),
		...options.env === void 0 ? {} : { env: options.env },
		stdio: {
			stdin: { data: buildWorkerScript(options) },
			stdout: { maxBytes: tuning.stdoutMaxBytes },
			stderr: { maxBytes: tuning.stderrMaxBytes }
		},
		graceMs: tuning.graceMs
	};
	const handle = subprocess.spawn(spec);
	const exit = await handle.done;
	const stdout = readAll$1(handle.collected.stdout);
	const log = readAll$1(handle.collected.stderr);
	const replies = parseWorkerReplies(stdout);
	const connectReply = replies.get(1);
	return {
		connected: connectReply !== void 0 && connectReply.ok ? connectReply.result : null,
		steps: options.steps.map((step$1, index) => {
			const reply = replies.get(index + 2);
			if (reply === void 0) return {
				method: step$1.method,
				ok: false,
				error: `the worker returned no reply for ${step$1.method}`
			};
			return reply.ok ? {
				method: step$1.method,
				ok: true,
				result: reply.result
			} : {
				method: step$1.method,
				ok: false,
				error: reply.error?.message ?? "unknown worker error"
			};
		}),
		log,
		exitCode: exit.exitCode
	};
}
/** Read a collect reader from the start. Missing reader = empty, not an error. */
function readAll$1(reader) {
	if (reader === void 0) return "";
	try {
		return reader.readFrom(0).text;
	} catch {
		return "";
	}
}

//#endregion
//#region src/jev/effects.ts
/**
* Build the effects the loop runs on.
*
* A `sequence` counter feeds `frameIdFor`, so two captures of an unchanged
* document get DIFFERENT frame ids. That is the point: `seq` is what makes a
* frame id identify a capture rather than merely a page state, and a log where
* two different screenshots share an id cannot be replayed.
*/
function makeJudgeEffects(deps) {
	const frames = [];
	let sequence$1 = 0;
	const caps = capabilitiesFor(deps.engine ?? "unknown");
	let numbering = /* @__PURE__ */ new Map();
	let error = "";
	const captureWithWorker = async () => {
		const call = await runRenderCall(deps.subprocess, {
			workerPath: deps.workerPath,
			wsUrl: deps.wsUrl,
			...deps.targetId === void 0 || deps.targetId === "" ? {} : { targetId: deps.targetId },
			steps: [{
				method: "capture",
				params: {
					format: caps.imageFormat,
					...caps.imageFormat === "jpeg" ? { quality: 72 } : {},
					maxBytes: deps.maxImageBytes,
					limit: deps.candidateLimit,
					marks: true
				}
			}]
		});
		const step$1 = call.steps[0];
		if (step$1 === void 0 || !step$1.ok) {
			error = step$1?.error ?? (call.connected === null ? "the render worker could not attach to the page" : "the render worker returned no capture");
			throw new Error(error);
		}
		const reply = step$1.result;
		sequence$1 += 1;
		const target = {
			endpoint: deps.wsUrl,
			targetId: reply.targetId,
			url: reply.targetUrl,
			title: ""
		};
		const revision = revisionOf(reply);
		const nodes = reply.marks.map((mark) => ({
			backendNodeId: mark.backendNodeId,
			role: mark.role,
			name: mark.name,
			container: mark.container ?? "page",
			containerLabel: mark.containerLabel ?? "the page itself",
			rect: null
		}));
		const { frame } = buildFrame({
			target,
			viewport: reply.viewport,
			image: {
				format: caps.imageFormat,
				bytes: reply.bytes,
				dataBase64: reply.data,
				quality: reply.quality,
				overBudget: reply.overBudget,
				maxBytes: deps.maxImageBytes
			},
			nodes,
			documentRevision: revision,
			seq: sequence$1,
			limit: deps.candidateLimit,
			now: deps.now
		});
		numbering = new Map(frame.dom.nodes.map((node) => [node.n, node.backendNodeId]));
		frames.push(frame);
		deps.onFrame?.(frame);
		return {
			frame,
			documentRevision: revision
		};
	};
	return {
		frames: () => frames,
		lastError: () => error,
		async navigate(url, timeoutMs = 25e3) {
			const call = await runRenderCall(deps.subprocess, {
				workerPath: deps.workerPath,
				wsUrl: deps.wsUrl,
				...deps.targetId === void 0 || deps.targetId === "" ? {} : { targetId: deps.targetId },
				steps: [{
					method: "navigate",
					params: {
						url,
						timeoutMs
					}
				}]
			});
			const step$1 = call.steps[0];
			if (step$1 !== void 0 && step$1.ok) {
				const reply = step$1.result;
				return {
					ok: true,
					url: reply.url,
					loaded: reply.loaded
				};
			}
			const why = step$1?.error ?? (call.connected === null ? "the render worker could not attach to the page" : "the render worker returned no result");
			error = why;
			return {
				ok: false,
				url: "",
				loaded: false,
				error: why
			};
		},
		async capture() {
			return captureWithWorker();
		},
		async judge(request$1) {
			return sendJudge(deps.judge, request$1);
		},
		async act(request$1) {
			const backendNodeId = request$1.action === "scroll" ? 0 : numbering.get(request$1.n);
			if (request$1.action !== "scroll" && backendNodeId === void 0) return {
				ok: false,
				code: "candidate-not-found",
				message: `candidate ${request$1.n} is not in the current frame`,
				n: request$1.n
			};
			const step$1 = (await runRenderCall(deps.subprocess, {
				workerPath: deps.workerPath,
				wsUrl: deps.wsUrl,
				steps: [{
					method: "act",
					params: {
						action: request$1.action === "scroll" ? "scroll" : request$1.action === "fill" ? "fill" : "click",
						backendNodeId,
						deltaY: 600,
						...request$1.text === void 0 ? {} : { text: request$1.text }
					}
				}]
			})).steps[0];
			if (step$1 === void 0 || !step$1.ok) return {
				ok: false,
				code: "input-failed",
				message: step$1?.error ?? "the render worker returned no action result",
				n: request$1.n
			};
			const reply = step$1.result;
			if (!reply.ok) return {
				ok: false,
				code: codeOf(reply.code),
				message: reply.message ?? reply.code,
				n: request$1.n
			};
			return {
				ok: true,
				code: "ok",
				action: reply.action ?? "click",
				n: request$1.n,
				backendNodeId: reply.backendNodeId ?? backendNodeId ?? 0,
				point: reply.point ?? {
					x: 0,
					y: 0
				},
				measured: reply.measured ?? {
					x: 0,
					y: 0,
					width: 0,
					height: 0
				},
				drift: reply.drift ?? 0,
				...reply.scroll === void 0 ? {} : { scroll: reply.scroll },
				...reply.recorded === void 0 ? {} : { recorded: reply.recorded }
			};
		},
		async verify(intent) {
			let frame;
			try {
				frame = (await captureWithWorker()).frame;
			} catch (captureError) {
				return {
					satisfied: false,
					note: `could not re-capture to verify: ${messageOf$1(captureError)}`
				};
			}
			const question = doneQuestion(intent.successCriteria);
			const result = await sendJudge(deps.judge, {
				questions: { satisfied: question },
				state: JSON.stringify({
					intent: intent.goal,
					criteria: intent.successCriteria,
					url: frame.target.url,
					candidates: frame.dom.nodes.map((node) => `${node.n}. ${node.role} "${node.name}"`)
				})
			});
			const answer = result.answers.satisfied;
			if (answer === void 0 || answer.type !== "noul") return {
				satisfied: false,
				note: `verification did not return a usable answer (${result.provider})`
			};
			return {
				satisfied: answer.noul >= .5,
				note: `verification ${answer.noul.toFixed(2)} from ${result.provider}`
			};
		},
		now: deps.now,
		sleep: deps.sleep
	};
}
/**
* A content-derived document revision.
*
* Hashes the target plus the DECODED BYTE COUNT and the candidate set, not the
* base64 string: base64 of identical bytes is identical, so hashing it would
* work, but it would also means hashing ~190 KB per capture to answer a question
* that a three-number tuple answers just as reliably for this purpose.
*/
function revisionOf(reply) {
	return createHash("sha1").update(`${reply.targetId}\u0000${reply.targetUrl}\u0000${reply.bytes}`).update(reply.marks.map((mark) => `${mark.backendNodeId}:${mark.role}:${mark.name}`).join("|")).digest().readUInt32BE(0);
}
/**
* Narrow a worker error code to one `act.ts` declares.
*
* `ActCode` is the single vocabulary for action outcomes, so an unrecognised
* code from the worker becomes `input-failed` rather than being passed through.
* Passing it through would let a new worker code silently become a code the
* caller's `switch` has no branch for — the outcome would then fall into
* whatever `default` happens to do.
*/
const FAILURE_CODES = [
	"no-answer",
	"candidate-not-found",
	"candidate-excluded",
	"candidate-disabled",
	"no-box-model",
	"click-missed",
	"input-timeout",
	"input-failed",
	"hit-test-failed"
];
function codeOf(code) {
	return FAILURE_CODES.includes(code) ? code : "input-failed";
}
const messageOf$1 = (value) => value instanceof Error ? value.message : String(value);

//#endregion
//#region src/jev/attempt.ts
/** Fixed question id; the judge's answer key for every round. */
const ATTEMPT_QUESTION_ID = "pick";
/** The option key that means "I choose to stop". */
const ATTEMPT_END_KEY = "end";
/** One candidate, as BOTH a FRAME list line and an option-table value. */
function candidateLine(node) {
	return `${node.role} "${node.name}" [${node.containerLabel}]`;
}
function endOptionText() {
	return "the goal is already achieved, or nothing on this page can advance it — stop and report back";
}
function buildAttemptState(frame, intent, actions, maxActions) {
	const nodes = frame.dom.nodes;
	const lines = [];
	lines.push("# INTENT");
	lines.push(`goal: ${intent.goal}`);
	for (const criterion of intent.successCriteria) lines.push(`success criterion: ${criterion}`);
	lines.push(`actions left: ${Math.max(0, maxActions - actions.length)}`);
	lines.push("");
	lines.push("# FRAME");
	lines.push(`url: ${frame.target.url}`);
	if (frame.dom.truncated) lines.push(`(candidate list truncated: showing ${nodes.length} of ${frame.dom.total})`);
	for (const node of nodes) lines.push(`${node.n}. ${candidateLine(node)}`);
	if (actions.length > 0) {
		lines.push("");
		lines.push("# HISTORY");
		for (const step$1 of actions) lines.push(`${step$1.ok ? "ok" : "FAILED"}: ${step$1.label}`);
	}
	const state$1 = lines.join("\n");
	assertJudgeIsolation(state$1);
	return state$1;
}
function attemptQuestion(nodes) {
	const criteria = { [ATTEMPT_END_KEY]: endOptionText() };
	for (const node of nodes) criteria[String(node.n)] = candidateLine(node);
	return choice(`Pick the NUMBER of the element your next click should act on to advance the goal, or pick "${ATTEMPT_END_KEY}" when it applies.`, criteria);
}
async function runAttempt(input) {
	const maxActions = input.maxActions ?? 5;
	const actions = [];
	let lastFrameId = "";
	let lastUrl = "";
	let candidates = 0;
	for (;;) {
		let frame;
		try {
			frame = (await input.effects.capture()).frame;
		} catch (error) {
			return {
				status: "error",
				reason: `capture failed: ${error instanceof Error ? error.message : String(error)}`,
				actions,
				candidates,
				lastFrameId,
				lastUrl
			};
		}
		lastFrameId = frame.frameId;
		lastUrl = frame.target.url;
		candidates = frame.dom.nodes.length;
		if (candidates === 0) return {
			status: "blocked",
			reason: "the DOM tree offered no interactive candidates — nothing to choose from",
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
		const request$1 = {
			questions: { [ATTEMPT_QUESTION_ID]: attemptQuestion(frame.dom.nodes) },
			state: buildAttemptState(frame, input.intent, actions, maxActions)
		};
		let result;
		try {
			result = await input.effects.judge(request$1);
		} catch (error) {
			return {
				status: "unavailable",
				reason: `the judge chain threw: ${error instanceof Error ? error.message : String(error)}`,
				actions,
				candidates,
				lastFrameId,
				lastUrl
			};
		}
		const answer = result.answers[ATTEMPT_QUESTION_ID];
		if (answer === void 0 || answer.type !== "choice" || typeof answer.choice !== "string" || answer.choice === "") return {
			status: "unavailable",
			reason: `no usable pick answer from ${result.provider} (chain: ${result.chain.join(" → ")})`,
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
		if (answer.choice === ATTEMPT_END_KEY) return {
			status: "ended",
			reason: "the decision model chose to end by itself",
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
		const n = Number.parseInt(answer.choice, 10);
		const node = frame.dom.nodes.find((candidate) => candidate.n === n);
		if (node === void 0) return {
			status: "unclear",
			reason: `the judge named "${answer.choice}", which is not an offered option`,
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
		const bucket = bucketFor(candidates + 1);
		const margin = checkChoiceMargin(answer, bucket.minTop, bucket.minMargin);
		if (!margin.ok) return {
			status: "unclear",
			reason: `the pick for ${node.role} "${node.name}" did not clear its bucket (top=${margin.top.toFixed(2)}, runner-up=${margin.runnerUp.toFixed(2)}, margin=${margin.margin.toFixed(2)}, needs top≥${bucket.minTop}${bucket.minMargin > 0 ? ` margin≥${bucket.minMargin}` : ""})`,
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
		const outcome = await input.effects.act({
			frame,
			n,
			action: "click"
		});
		const label = `click ${node.role} "${node.name}" [${node.containerLabel}]`;
		actions.push({
			index: actions.length + 1,
			n,
			ok: outcome.ok,
			label: outcome.ok ? label : `${label} — failed: ${outcome.message}`,
			provider: result.provider,
			degraded: result.degraded,
			top: margin.top,
			...outcome.ok ? { anchor: anchorFor(frame.frameId, outcome.backendNodeId) } : {}
		});
		if (actions.length >= maxActions) return {
			status: "exhausted",
			reason: `the action budget (${maxActions}) was spent`,
			actions,
			candidates,
			lastFrameId,
			lastUrl
		};
	}
}

//#endregion
//#region src/jev/act.ts
/**
* Build a history line for the loop from an outcome.
*
* Lives here rather than in `prompt.ts` because it is a projection of THIS
* module's result shape; `prompt.ts` only needs the small `HistoryStep`.
*/
function toHistoryNote(outcome) {
	const acted = outcome.ok && outcome.recorded !== void 0 ? {
		tagName: outcome.recorded.tagName,
		className: outcome.recorded.className,
		text: outcome.recorded.text
	} : void 0;
	if (outcome.ok) {
		if (outcome.action === "scroll") return {
			action: "scroll",
			n: 0,
			ok: true,
			note: "page scrolled; the frame will be recaptured",
			...acted === void 0 ? {} : { acted }
		};
		const drift = outcome.drift > 1 ? ` (element had drifted ${outcome.drift}px since capture)` : "";
		return {
			action: outcome.action,
			n: outcome.n,
			ok: true,
			note: `${outcome.action} dispatched${drift}`,
			...acted === void 0 ? {} : { acted }
		};
	}
	return {
		action: "none",
		n: outcome.n,
		ok: false,
		note: `${outcome.code}: ${outcome.message}`,
		...acted === void 0 ? {} : { acted }
	};
}

//#endregion
//#region src/jev/pipe.ts
const DEFAULT_PIPE_CONFIG = {
	model: "laya",
	chunkSize: 20,
	maxImageBytes: 0,
	historyLimit: 5,
	archiveImageBudget: 0
};
/**
* Assemble one round from a frame and an intent.
*
* Pure: no network, no clock. The judge is a separate call, which is what makes
* the encoder testable against a fixture and the archived bundle reproducible.
*/
function buildRound(input) {
	const config = {
		...DEFAULT_PIPE_CONFIG,
		...input.config
	};
	const plan = planChunks({
		candidateCount: input.frame.dom.nodes.length,
		imageBytes: input.frame.image?.bytes ?? null,
		maxBytes: config.maxImageBytes,
		chunkSize: config.chunkSize
	});
	const chunkIndex = input.round === "control" ? 1 : Math.max(1, input.chunkIndex ?? 1);
	const chunk = plan.chunkTotal > 1 || input.round !== "control" ? sliceFrame(input.frame, plan, chunkIndex) : null;
	if (input.round !== "control" && chunk === null) throw new Error(`pick round asked for chunk ${chunkIndex} but the plan has ${plan.chunkTotal} chunk(s)`);
	const excluded = new Set(input.excluded ?? []);
	const inChunk = chunk?.nodes ?? input.frame.dom.nodes;
	const offered = input.round === "control" ? [] : input.round === "chapter" ? [] : inChunk.filter((node) => !excluded.has(node.n) && (input.chapterKey === void 0 || node.container === input.chapterKey));
	const chapters = chaptersOf(input.round === "chapter" ? inChunk.filter((node) => !excluded.has(node.n)) : offered);
	const chosenChapter = input.round === "pick" && input.chapterKey !== void 0 ? chapters.find((entry) => entry.key === input.chapterKey) ?? null : null;
	const elsewhere = chosenChapter === null ? 0 : inChunk.filter((node) => node.container !== chosenChapter.key).length;
	const state$1 = buildIntentState({
		intent: input.intent,
		frame: input.frame,
		chunk,
		history: input.history ?? [],
		excluded: input.excluded ?? [],
		historyLimit: config.historyLimit,
		...input.progress === void 0 ? {} : { progress: input.progress },
		nodes: input.round === "control" ? input.frame.dom.nodes : offered,
		chapter: chosenChapter === null ? null : {
			key: chosenChapter.key,
			label: chosenChapter.label,
			total: elsewhere
		}
	});
	const questions = input.round === "control" ? controlQuestions(canScroll(input.frame)) : input.round === "evaluate" ? evaluationQuestions() : input.round === "chapter" ? chapterQuestions(chapters) : pickQuestions(offered);
	const issues = validateQuestions(questions);
	const body = buildSystemOneRequest(state$1, questions, config.model);
	return {
		round: input.round,
		frameId: input.frame.frameId,
		state: state$1,
		questions,
		issues,
		plan,
		chunkIndex,
		jev: {
			kind: "jev-wire",
			endpoint: input.endpoint ?? "",
			body
		},
		laya: {
			kind: "laya-frame",
			frameId: input.frame.frameId,
			intent: input.intent,
			round: input.round,
			frame: {
				target: input.frame.target,
				viewport: input.frame.viewport,
				image: input.frame.image === null ? null : {
					format: input.frame.image.format,
					bytes: input.frame.image.bytes,
					quality: input.frame.image.quality,
					overBudget: input.frame.image.overBudget
				},
				nodes: input.round === "control" ? chunk?.nodes ?? input.frame.dom.nodes : offered,
				truncated: input.frame.dom.truncated,
				total: input.frame.dom.total
			},
			chunk: chunk === null ? null : {
				index: chunk.chunkIndex,
				total: chunk.chunkTotal,
				itemCount: offered.length === 0 ? chunk.itemCount : offered.length,
				containerHint: chunk.containerHint
			},
			questions,
			...config.archiveImageBudget !== 0 && input.frame.image !== null && input.frame.image.dataBase64 !== "" ? { imageBase64: input.frame.image.dataBase64 } : {}
		}
	};
}
/**
* Read round 1's control answer into a decision.
*
* The distinction that matters most here is `no-answer` vs `unavailable`:
* "the model was asked and gave nothing" and "no model was reachable" look
* identical if both collapse to "no action", and they call for opposite
* responses — one is a prompt problem, the other is a configuration problem.
*
* `unclear` (a low-confidence answer) is likewise its own outcome: it means the
* judge DID answer, just not decisively, so a caller can retry with a tighter
* question rather than treating the element as ruled out.
*/
function readControl(result) {
	if (result.provider === "refuse") return {
		kind: "unavailable",
		trace: result.trace
	};
	const answer = result.answers[CONTROL_CHOICE_ID];
	if (answer === void 0) return {
		kind: "no-answer",
		missing: result.missing
	};
	const bucket = bucketFor(CONTROL_OPTION_COUNT);
	const margin = checkChoiceMargin(answer, bucket.minTop, bucket.minMargin);
	if (!margin.ok) return {
		kind: "unclear",
		code: margin.code,
		top: margin.top,
		margin: margin.margin
	};
	if (answer.type !== "choice") return {
		kind: "no-answer",
		missing: [CONTROL_CHOICE_ID]
	};
	switch (answer.choice) {
		case "done": return {
			kind: "done",
			top: margin.top
		};
		case "act": return {
			kind: "act",
			top: margin.top
		};
		case "scroll": return {
			kind: "scroll",
			top: margin.top
		};
		case "wait": return {
			kind: "wait",
			top: margin.top
		};
		case "blocked": return {
			kind: "blocked",
			top: margin.top
		};
		default: return {
			kind: "unclear",
			code: `unknown-option:${answer.choice}`,
			top: margin.top,
			margin: margin.margin
		};
	}
}
/** The control table's size, used to pick the threshold bucket. */
const CONTROL_OPTION_COUNT = 5;
/**
* Read the chapter answer.
*
* An unknown section key is its own outcome rather than a fallback to "look
* everywhere": falling back would silently undo the narrowing while the trace
* claimed it happened, which is worse than admitting the answer was unusable.
*/
function readChapter(result, chapters) {
	if (result.provider === "refuse") return {
		kind: "unavailable",
		trace: result.trace
	};
	const answer = result.answers[CHAPTER_CHOICE_ID];
	if (answer === void 0 || answer.type !== "choice") return {
		kind: "no-answer",
		missing: result.missing
	};
	const bucket = bucketFor(chapters.length);
	const margin = checkChoiceMargin(answer, bucket.minTop, bucket.minMargin);
	if (!margin.ok) return {
		kind: "unclear",
		code: margin.code,
		top: margin.top,
		margin: margin.margin
	};
	const chosen = chapters.find((chapter) => chapter.key === answer.choice);
	if (chosen === void 0) return {
		kind: "unknown-chapter",
		key: answer.choice,
		top: margin.top,
		margin: margin.margin
	};
	return {
		kind: "chapter",
		key: chosen.key,
		label: chosen.label,
		nodes: chosen.nodes,
		top: margin.top,
		margin: margin.margin
	};
}
/**
* Read the progress verdict.
*
* The option count is FIXED at three, so its bucket is the strictest one: a
* three-way question must be answered decisively, because a hesitant verdict is
* exactly the case where continuing automatically is worst. Anything unclear
* therefore escalates rather than continuing on a coin flip.
*/
function readEvaluation(result) {
	if (result.provider === "refuse") return {
		kind: "unavailable",
		trace: result.trace
	};
	const answer = result.answers[EVALUATION_CHOICE_ID];
	if (answer === void 0 || answer.type !== "choice") return {
		kind: "no-answer",
		missing: result.missing
	};
	const bucket = bucketFor(PROGRESS_VERDICTS.length);
	const margin = checkChoiceMargin(answer, bucket.minTop, bucket.minMargin);
	if (!margin.ok) return {
		kind: "unclear",
		code: margin.code,
		top: margin.top,
		margin: margin.margin
	};
	if (!PROGRESS_VERDICTS.includes(answer.choice)) return {
		kind: "unclear",
		code: `unknown-verdict:${answer.choice}`,
		top: margin.top,
		margin: margin.margin
	};
	return {
		kind: "verdict",
		verdict: answer.choice,
		top: margin.top,
		margin: margin.margin
	};
}
/**
* Read round 2's answer into an actionable reference.
*
* The `out-of-frame` case is worth its own outcome: a judge that returns `n`
* beyond the candidate list is exactly the failure the numbering scheme exists
* to make visible, and reporting it as `out-of-frame` is what keeps it from
* being clamped into a click on the last element.
*/
function readPick(result, candidates) {
	if (result.provider === "refuse") return {
		kind: "unavailable",
		trace: result.trace
	};
	const answer = result.answers.candidate;
	if (answer === void 0 || answer.type !== "choice") return {
		kind: "no-answer",
		missing: result.missing
	};
	const bucket = bucketFor(candidates.length);
	const margin = checkChoiceMargin(answer, bucket.minTop, bucket.minMargin);
	if (!margin.ok) return {
		kind: "unclear",
		code: margin.code,
		top: margin.top,
		margin: margin.margin
	};
	const n = Number.parseInt(answer.choice, 10);
	if (!Number.isFinite(n)) return {
		kind: "unclear",
		code: `non-numeric:${answer.choice}`,
		top: margin.top,
		margin: margin.margin
	};
	const node = candidates.find((candidate) => candidate.n === n);
	if (node === void 0) return {
		kind: "out-of-frame",
		n
	};
	const dangerAnswer = result.answers.danger;
	const danger = dangerAnswer !== void 0 && dangerAnswer.type === "score" ? dangerAnswer.score : null;
	return {
		kind: "pick",
		n,
		top: margin.top,
		margin: margin.margin,
		danger,
		node
	};
}
/** The Laya exit as JSON. Stable key order comes from the object literal. */
function serializeLaya(round) {
	return JSON.stringify(round.laya, null, 2);
}

//#endregion
//#region src/jev/loop.ts
const DEFAULT_BUDGETS = {
	steps: 20,
	judge: 60,
	captures: 5,
	chunksPerCapture: 8,
	wallMs: 12e4
};
/**
* The ledger.
*
* `spend()` REFUSES rather than decrementing past zero, and `check()` lets a
* caller verify before doing expensive work. That ordering matters: a budget
* checked after the call it was meant to prevent is a report, not a budget.
*/
var BudgetLedger = class {
	limits;
	used = {
		steps: 0,
		judge: 0,
		captures: 0,
		chunksPerCapture: 0,
		wallMs: 0
	};
	now;
	startedAt;
	constructor(limits, now) {
		this.limits = limits;
		this.now = now;
		this.startedAt = now();
	}
	/** Would this spend fit? Checked BEFORE the work, never after. */
	check(kind, amount = 1) {
		const spent = kind === "wallMs" ? this.elapsed() : this.used[kind];
		const limit = this.limits[kind];
		if (spent + amount > limit) return {
			ok: false,
			kind,
			remaining: Math.max(0, limit - spent)
		};
		return { ok: true };
	}
	/** Charge a spend. Throws only on programmer error — use `check` first. */
	spend(kind, amount = 1) {
		if (kind !== "wallMs") this.used[kind] += amount;
	}
	elapsed() {
		return Math.max(0, this.now() - this.startedAt);
	}
	snapshot() {
		return {
			steps: this.limits.steps - this.used.steps,
			judge: this.limits.judge - this.used.judge,
			captures: this.limits.captures - this.used.captures,
			chunksPerCapture: this.limits.chunksPerCapture,
			wallMs: Math.max(0, this.limits.wallMs - this.elapsed())
		};
	}
	/** The first exhausted budget, or `null`. Reported verbatim on `exhausted`. */
	exhausted() {
		for (const kind of [
			"steps",
			"judge",
			"captures",
			"wallMs"
		]) if (!this.check(kind).ok) return kind;
		return null;
	}
};
const DEFAULT_UNCLEAR_LIMIT = 3;
const DEFAULT_STALLED_LIMIT = 3;
/** Node names that mean "this candidate is not the one". Excluded when chosen. */
/**
* Run the loop.
*
* See the module header for what it refuses to do; the short version is that
* every exit is enumerated, every claim of success is verified, and every budget
* is checked before the work rather than after it.
*/
async function runLoop(input) {
	const budgets = {
		...DEFAULT_BUDGETS,
		...input.budgets
	};
	const ledger = new BudgetLedger(budgets, input.effects.now);
	const unclearLimit = input.unclearLimit ?? DEFAULT_UNCLEAR_LIMIT;
	const stalledLimit = input.stalledLimit ?? DEFAULT_STALLED_LIMIT;
	const evaluate$1 = input.evaluate === true;
	const history = [];
	const excluded = [];
	const steps = [];
	const chapterLog = /* @__PURE__ */ new Map();
	const completed = [];
	let progressNote = "";
	const progressOf = () => ({
		step: steps.length + 1,
		stepBudget: budgets.steps,
		judgeLeft: Math.max(0, ledger.snapshot().judge),
		capturesLeft: Math.max(0, ledger.snapshot().captures),
		chapters: [...chapterLog.values()],
		completed: [...completed],
		note: progressNote
	});
	let degraded = false;
	let consecutiveUnclear = 0;
	let consecutiveStalls = 0;
	let lastRevision = -1;
	let frame = null;
	let revision = -1;
	while (true) {
		const exhausted = ledger.exhausted();
		if (exhausted !== null) return finish("exhausted", `budget exhausted: ${exhausted}`, excluded, steps, degraded, ledger, exhausted);
		const stepGate = ledger.check("steps");
		if (!stepGate.ok) return finish("exhausted", `budget exhausted: steps (${stepGate.remaining} left)`, excluded, steps, degraded, ledger, "steps");
		ledger.spend("steps");
		if (frame === null || revision !== lastRevision) {
			if (!ledger.check("captures").ok) return finish("exhausted", "budget exhausted: captures", excluded, steps, degraded, ledger, "captures");
			ledger.spend("captures");
			let captured;
			try {
				captured = await input.effects.capture();
			} catch (error) {
				return finish("error", `capture failed: ${messageOf(error)}`, excluded, steps, degraded, ledger);
			}
			frame = captured.frame;
			revision = captured.documentRevision;
			lastRevision = captured.documentRevision;
		}
		const controlRound = buildRound({
			frame,
			intent: input.intent,
			round: "control",
			history,
			excluded,
			progress: progressOf(),
			config: input.pipe
		});
		const controlAsked = await ask(ledger, input.effects, controlRound);
		if (!controlAsked.ok) return finish("exhausted", `budget exhausted: ${controlAsked.blockedBy}`, excluded, steps, degraded, ledger, controlAsked.blockedBy);
		const controlAnswer = controlAsked.result;
		degraded = degraded || controlAnswer.degraded;
		const control = readControl(controlAnswer);
		if (control.kind === "unavailable") return finish("unavailable", `no judge could answer (${controlAnswer.trace.join(", ") || "no trace"})`, excluded, steps, degraded, ledger);
		if (control.kind === "no-answer") {
			consecutiveUnclear += 1;
			if (consecutiveUnclear >= unclearLimit) return finish("stuck", `control question went unanswered ${consecutiveUnclear}×`, excluded, steps, degraded, ledger);
			steps.push(step(ledger, steps.length, "no-answer", 0, "none", false, "judge returned no usable control answer", controlAnswer));
			continue;
		}
		if (control.kind === "unclear") {
			consecutiveUnclear += 1;
			if (consecutiveUnclear >= unclearLimit) return finish("stuck", `control answer unclear ${consecutiveUnclear}× (${control.code})`, excluded, steps, degraded, ledger);
			steps.push(step(ledger, steps.length, `unclear:${control.code}`, 0, "none", false, `top=${control.top.toFixed(2)} margin=${control.margin.toFixed(2)}`, controlAnswer));
			continue;
		}
		consecutiveUnclear = 0;
		if (control.kind === "blocked") return finish("blocked", "the judge reports the intent cannot be progressed from this state", excluded, steps, degraded, ledger);
		if (control.kind === "done") {
			let verdict;
			try {
				verdict = await input.effects.verify(input.intent);
			} catch (error) {
				return finish("error", `verification threw: ${messageOf(error)}`, excluded, steps, degraded, ledger);
			}
			if (verdict.satisfied) {
				steps.push(step(ledger, steps.length, "done", 0, "verify", true, verdict.note, controlAnswer));
				return finish("done", verdict.note, excluded, steps, degraded, ledger);
			}
			consecutiveStalls += 1;
			history.push({
				action: "verify",
				n: 0,
				ok: false,
				note: `judge claimed done but: ${verdict.note}`
			});
			steps.push(step(ledger, steps.length, "done-unverified", 0, "verify", false, verdict.note, controlAnswer));
			if (consecutiveStalls >= stalledLimit) return finish("stuck", `judge claimed done ${consecutiveStalls}× without the criteria holding`, excluded, steps, degraded, ledger);
			continue;
		}
		if (control.kind === "wait") {
			await input.effects.sleep(300);
			steps.push(step(ledger, steps.length, "wait", 0, "wait", true, "waited for the page to settle", controlAnswer));
			lastRevision = -1;
			history.push({
				action: "wait",
				n: 0,
				ok: true,
				note: "waited for the page to settle"
			});
			continue;
		}
		if (control.kind === "scroll") {
			const scrolled = await input.effects.act({
				frame,
				n: 0,
				action: "scroll"
			});
			history.push(toHistoryNote(scrolled));
			steps.push(step(ledger, steps.length, "scroll", 0, "scroll", scrolled.ok, scrolled.ok ? "scrolled; frame will be recaptured" : scrolled.message, controlAnswer));
			lastRevision = -1;
			excluded.length = 0;
			continue;
		}
		const outcome = await walkNarrowing(ledger, input.effects, frame, input.intent, history, excluded, input.pipe, progressOf, chapterLog);
		if (!outcome.ok) return finish("exhausted", `budget exhausted: ${outcome.blockedBy}`, excluded, steps, degraded, ledger, outcome.blockedBy);
		degraded = degraded || outcome.degraded;
		if (outcome.kind === "candidates-exhausted") {
			consecutiveStalls += 1;
			steps.push(step(ledger, steps.length, "no-candidates", 0, "none", false, "every candidate in this frame was ruled out", outcome.result));
			if (consecutiveStalls >= stalledLimit) return finish("stuck", "all candidates ruled out on this frame", excluded, steps, degraded, ledger);
			lastRevision = -1;
			continue;
		}
		if (outcome.kind !== "pick") {
			if (outcome.kind === "unavailable") return finish("unavailable", "no judge could answer the candidate question", excluded, steps, degraded, ledger);
			if (outcome.kind === "out-of-frame") {
				consecutiveStalls += 1;
				history.push({
					action: "none",
					n: outcome.n,
					ok: false,
					note: `judge named candidate ${outcome.n}, which is not in this frame`
				});
				steps.push(step(ledger, steps.length, "out-of-frame", outcome.n, "none", false, `candidate ${outcome.n} is out of frame`, outcome.result));
				if (consecutiveStalls >= stalledLimit) return finish("stuck", "judge repeatedly named candidates outside the frame", excluded, steps, degraded, ledger);
				continue;
			}
			if (outcome.kind === "unknown-chapter") {
				consecutiveStalls += 1;
				history.push({
					action: "none",
					n: 0,
					ok: false,
					note: `judge named section ${outcome.key}, which is not in this frame`
				});
				steps.push(step(ledger, steps.length, "unknown-chapter", 0, "none", false, `section ${outcome.key} is not in the table the judge was given`, outcome.result));
				if (consecutiveStalls >= stalledLimit) return finish("stuck", "judge repeatedly named sections outside the frame", excluded, steps, degraded, ledger);
				continue;
			}
			consecutiveUnclear += 1;
			steps.push(step(ledger, steps.length, `narrowing-${outcome.kind}`, 0, "none", false, "no usable answer while narrowing", outcome.result));
			if (consecutiveUnclear >= unclearLimit) return finish("stuck", `no usable answer while narrowing ${consecutiveUnclear}×`, excluded, steps, degraded, ledger);
			continue;
		}
		const action = await input.effects.act({
			frame,
			n: outcome.n,
			action: "click"
		});
		history.push(toHistoryNote(action));
		if (!action.ok) {
			excluded.push(outcome.n);
			consecutiveStalls += 1;
			steps.push(step(ledger, steps.length, `act-failed:${action.code}`, outcome.n, "click", false, action.message, outcome.result, outcome.danger));
			if (consecutiveStalls >= stalledLimit) return finish("stuck", `action failed ${consecutiveStalls}× (${action.code})`, excluded, steps, degraded, ledger);
			continue;
		}
		consecutiveStalls = 0;
		const actionLabel = `${action.action} ${describeNodeName(outcome.node)}`;
		completed.push(`${actionLabel} in ${outcome.chapterKey ?? "the page"}`);
		progressNote = "";
		steps.push(step(ledger, steps.length, "act", outcome.n, action.action, true, describeNodeName(outcome.node), outcome.result, outcome.danger, anchorFor(frame.frameId, action.backendNodeId)));
		if (evaluate$1) {
			const evalRound = buildRound({
				frame,
				intent: input.intent,
				round: "evaluate",
				history,
				excluded,
				progress: progressOf(),
				config: input.pipe
			});
			const askedEval = await ask(ledger, input.effects, evalRound);
			if (!askedEval.ok) return finish("exhausted", `budget exhausted: ${askedEval.blockedBy}`, excluded, steps, degraded, ledger, askedEval.blockedBy);
			degraded = degraded || askedEval.result.degraded;
			const verdict = readEvaluation(askedEval.result);
			if (verdict.kind === "verdict" && verdict.verdict === "inprogress") {
				steps.push(step(ledger, steps.length, "evaluate:inprogress", outcome.n, "evaluate", true, `step advanced (top ${verdict.top.toFixed(2)})`, askedEval.result, outcome.danger));
				lastRevision = -1;
				continue;
			}
			if (verdict.kind === "verdict" && verdict.verdict === "done") {
				let checked;
				try {
					checked = await input.effects.verify(input.intent);
				} catch (error) {
					return finish("error", `verification threw: ${messageOf(error)}`, excluded, steps, degraded, ledger);
				}
				if (checked.satisfied) {
					steps.push(step(ledger, steps.length, "evaluate:done", outcome.n, "verify", true, checked.note, askedEval.result, outcome.danger));
					return finish("done", checked.note, excluded, steps, degraded, ledger);
				}
				steps.push(step(ledger, steps.length, "evaluate:done-unverified", outcome.n, "verify", false, checked.note, askedEval.result, outcome.danger));
				return finishEscalated({
					reason: "done-unverified",
					lastAction: actionLabel,
					verdict: `judge reported done, but the criteria do not hold on the page (${checked.note})`,
					recovery: recoveryFor("done-unverified", action.action),
					suggest: "The judge believes the goal is met while the page disagrees. Re-capture and re-check, or correct the successCriteria if they are wrong.",
					...action.recorded === void 0 ? {} : { acted: action.recorded }
				}, excluded, steps, degraded, ledger);
			}
			if (verdict.kind === "verdict" && verdict.verdict === "fail") {
				steps.push(step(ledger, steps.length, "evaluate:fail", outcome.n, "evaluate", false, `step did not advance (top ${verdict.top.toFixed(2)})`, askedEval.result, outcome.danger));
				return finishEscalated({
					reason: "step-failed",
					lastAction: actionLabel,
					verdict: "the judge reports the step did not advance",
					recovery: recoveryFor("step-failed", action.action),
					suggest: `The step "${actionLabel}" did not work. Pick a recovery and resume, or stop and report.`,
					...action.recorded === void 0 ? {} : { acted: action.recorded }
				}, excluded, steps, degraded, ledger);
			}
			if (verdict.kind === "unavailable") return finish("unavailable", "no judge could answer the progress evaluation", excluded, steps, degraded, ledger);
			const detail = verdict.kind === "unclear" ? verdict.code : verdict.kind;
			steps.push(step(ledger, steps.length, `evaluate:${verdict.kind}`, outcome.n, "evaluate", false, `verdict unusable (${detail})`, askedEval.result, outcome.danger));
			return finishEscalated({
				reason: verdict.kind === "no-answer" ? "no-verdict" : "evaluation-unclear",
				lastAction: actionLabel,
				verdict: `the progress verdict was unusable: ${detail}`,
				recovery: recoveryFor("evaluation-unclear", action.action),
				suggest: "The judge could not say whether the step advanced. Re-capture and re-evaluate, or take over.",
				...action.recorded === void 0 ? {} : { acted: action.recorded }
			}, excluded, steps, degraded, ledger);
		}
		lastRevision = -1;
	}
}
/**
* The recovery options for a failure, DERIVED from what failed.
*
* Mechanical on purpose, and always non-empty: a hand-back with no suggested
* action pushes the whole problem onto the caller, and the caller in practice is
* a model that will then guess. Naming `reload` first for a step that failed is
* the cheap, high-yield move — a page that half-rendered or lost its session
* state is repaired by a reload far more often than by a cleverer selector.
*/
function recoveryFor(reason, lastAction) {
	if (reason === "done-unverified") return [
		{
			action: "recapture",
			why: "the page may have changed after the last capture, so the criteria could now hold"
		},
		{
			action: "scroll",
			why: "the thing that would prove completion may be below the fold"
		},
		{
			action: "reload",
			why: "a stale render can hide the confirmation that was actually written"
		},
		{
			action: "abandon",
			why: "if the criteria are simply wrong, fix the intent rather than the page"
		}
	];
	if (reason === "judge-unavailable") return [{
		action: "abandon",
		why: "no judge answered, which is a configuration problem and not a page problem"
	}];
	const reloadable = lastAction === "click" || lastAction === "fill";
	const options = [];
	if (reloadable) options.push({
		action: "reload",
		why: "a failed interaction often means the page is in a stale or half-loaded state"
	});
	options.push({
		action: "recapture",
		why: "the frame the judge decided on may no longer match the page"
	}, {
		action: "scroll",
		why: "the target may have moved out of the captured region"
	}, {
		action: "back",
		why: "the last action may have navigated somewhere unhelpful"
	}, {
		action: "abandon",
		why: "the intent may not be achievable on this page at all"
	});
	return options;
}
/** Wrap up as a hand-back, with the escalation attached. */
function finishEscalated(escalation, excluded, steps, degraded, ledger) {
	return {
		status: "escalate",
		reason: escalation.suggest,
		steps,
		excluded: [...excluded],
		remaining: ledger.snapshot(),
		degraded,
		escalation,
		...escalation.acted === void 0 ? {} : { actedOn: escalation.acted }
	};
}
/**
* Narrow the page down: chunk → chapter → candidate.
*
* Why chapters at all, given the extra round trip: every gate in `wire.ts` is
* bucketed by CANDIDATE COUNT, so a 20-way question is judged against a looser
* bar than a 5-way one. Splitting 20 options into (5 sections) × (4 candidates)
* puts BOTH rounds in stricter buckets. The accuracy gain follows from the
* counts, not from a hope about the model.
*
* The chapter round is SKIPPED when the frame has one chapter: a question with a
* single option is a round trip that can only go one way.
*/
async function walkNarrowing(ledger, effects, frame, intent, history, excluded, pipe, progressOf, chapterLog) {
	const chunkSize = buildRound({
		frame,
		intent,
		round: "control",
		history,
		excluded,
		config: pipe
	}).plan.chunkSize;
	const total = frame.dom.nodes.length;
	const chunkTotal = Math.max(1, Math.ceil(total / chunkSize));
	const excludedSet = new Set(excluded);
	let last$1 = null;
	for (let index = 1; index <= chunkTotal; index += 1) {
		if (!ledger.check("chunksPerCapture").ok) return {
			ok: false,
			blockedBy: "chunksPerCapture"
		};
		const start = (index - 1) * chunkSize;
		const live = frame.dom.nodes.slice(start, start + chunkSize).filter((node) => !excludedSet.has(node.n));
		if (live.length === 0) continue;
		ledger.spend("chunksPerCapture");
		const chapters = chaptersOf(live);
		const askChapter = shouldAskChapter(live, chapters.length);
		let targets = chapters;
		if (askChapter) {
			const asked = await ask(ledger, effects, buildRound({
				frame,
				intent,
				round: "chapter",
				chunkIndex: index,
				history,
				excluded,
				progress: progressOf(),
				config: pipe
			}));
			if (!asked.ok) return {
				ok: false,
				blockedBy: asked.blockedBy
			};
			const answer = asked.result;
			const read = readChapter(answer, chapters);
			if (read.kind === "unavailable") return {
				ok: true,
				kind: "unavailable",
				result: answer,
				degraded: answer.degraded
			};
			if (read.kind === "no-answer" || read.kind === "unclear" || read.kind === "unknown-chapter") {
				recordChapter(chapterLog, `chunk${index}`, "could not choose a section");
				if (read.kind === "unknown-chapter") return {
					ok: true,
					kind: "unknown-chapter",
					key: read.key,
					result: answer,
					degraded: answer.degraded
				};
				return {
					ok: true,
					kind: read.kind,
					code: read.kind === "unclear" ? read.code : "no-answer",
					result: answer,
					degraded: answer.degraded
				};
			}
			recordChapter(chapterLog, read.key, `chosen (top ${read.top.toFixed(2)})`);
			last$1 = answer;
			targets = chapters.filter((chapter) => chapter.key === read.key);
		}
		for (const chapter of targets) {
			if (chapter.nodes.filter((node) => !excludedSet.has(node.n)).length === 0) {
				recordChapter(chapterLog, chapter.key, "every candidate ruled out");
				continue;
			}
			const round = buildRound({
				frame,
				intent,
				round: "pick",
				chunkIndex: index,
				chapterKey: askChapter ? chapter.key : void 0,
				history,
				excluded,
				progress: progressOf(),
				config: pipe
			});
			const asked = await ask(ledger, effects, round);
			if (!asked.ok) return {
				ok: false,
				blockedBy: asked.blockedBy
			};
			const answer = asked.result;
			const read = readPick(answer, round.laya.frame.nodes);
			if (read.kind === "pick") {
				if (askChapter) recordChapter(chapterLog, chapter.key, `acting on ${describeNodeName(read.node)}`);
				return {
					ok: true,
					kind: "pick",
					n: read.n,
					danger: read.danger,
					node: read.node,
					chapterKey: askChapter ? chapter.key : null,
					result: answer,
					degraded: answer.degraded
				};
			}
			if (read.kind === "unavailable") return {
				ok: true,
				kind: "unavailable",
				result: answer,
				degraded: answer.degraded
			};
			if (read.kind === "out-of-frame") return {
				ok: true,
				kind: "out-of-frame",
				n: read.n,
				result: answer,
				degraded: answer.degraded
			};
			if (read.kind === "unclear") {
				if (askChapter) recordChapter(chapterLog, chapter.key, `no clear candidate (${read.code})`);
				return {
					ok: true,
					kind: "unclear",
					code: read.code,
					result: answer,
					degraded: answer.degraded
				};
			}
			last$1 = answer;
		}
	}
	if (last$1 === null) return {
		ok: true,
		kind: "candidates-exhausted",
		result: NO_JUDGE_CALL,
		degraded: false
	};
	return {
		ok: true,
		kind: "candidates-exhausted",
		result: last$1,
		degraded: last$1.degraded
	};
}
/** Count an attempt against a chapter, keeping the most recent outcome. */
function recordChapter(log, key, outcome) {
	const existing = log.get(key);
	if (existing === void 0) log.set(key, {
		key,
		attempts: 1,
		outcome
	});
	else {
		existing.attempts += 1;
		existing.outcome = outcome;
	}
}
/**
* A stand-in response for "we never asked".
*
* `provider: 'refuse'` is the honest value: nothing answered, and every reader
* of a `JudgeChainResult` already handles that case. Using a fabricated
* `provider: 'rule'` would make an unasked question look like a heuristic answer.
*/
const NO_JUDGE_CALL = {
	answers: {},
	provider: "refuse",
	model: "",
	latencyMs: 0,
	degraded: false,
	trace: ["no-judge-call: every candidate in this frame was excluded"],
	warnings: [],
	dropped: [],
	missing: [],
	chain: []
};
async function ask(ledger, effects, round) {
	if (!ledger.check("judge").ok) return {
		ok: false,
		blockedBy: "judge"
	};
	if (!ledger.check("wallMs").ok) return {
		ok: false,
		blockedBy: "wallMs"
	};
	ledger.spend("judge");
	return {
		ok: true,
		result: await effects.judge({
			questions: round.questions,
			state: round.state
		})
	};
}
function step(ledger, index, control, n, action, ok$1, note, result, danger, anchor) {
	return {
		index,
		control,
		n,
		action,
		ok: ok$1,
		note: danger === void 0 || danger === null ? note : `${note} (danger ${danger}/4)`,
		provider: result.provider,
		degraded: result.degraded,
		latencyMs: result.latencyMs,
		budget: ledger.snapshot(),
		...anchor === void 0 ? {} : { anchor }
	};
}
function finish(status, reason, excluded, steps, degraded, ledger, budget) {
	return {
		status,
		reason,
		...budget === void 0 ? {} : { exhaustedKind: budget },
		steps,
		excluded: [...excluded],
		remaining: ledger.snapshot(),
		degraded
	};
}
/** A candidate's label, for a trace line a human will read. */
function describeNodeName(node) {
	const name$1 = node.name === "" ? "(unnamed)" : `"${node.name}"`;
	return `${node.role} ${name$1}`;
}
const messageOf = (error) => error instanceof Error ? error.message : String(error);

//#endregion
//#region src/local-launch.ts
/**
* 不碰页面的工具：调用它们永不触发启动。
*
* 显式白名单而非黑名单：新增工具默认归「碰页面」，宁可多起一次浏览器，
* 也不让一个真正要页面的工具静默失败（失败面朝安全方向）。
*/
const NON_PAGE_TOOLS = new Set([
	"bcdp_status",
	"bcdp_help",
	"bcdp_doctor",
	"bcdp_jev_status"
]);
/**
* 只读 op：同名工具在特定 op 下不碰页面。
*
* `bcdp_tab op=list` 只列举、`bcdp_space op=list` 只读表 —— 它们若走 heredoc
* 会顺带冷启动浏览器（issue #14 的「/bcdp tabs 不是只读子命令」）。列进这里
* 之后它们改走缓存/worker，不再需要浏览器。
*/
const NON_PAGE_OPS = {
	bcdp_tab: ["list"],
	bcdp_space: [
		"list",
		"close",
		"window"
	]
};
/** 归一化工具名：`ego_navigate` 与 `bcdp_navigate` 视为同一个（legacy 别名）。 */
const canonicalToolName = (name$1) => `bcdp_${String(name$1 ?? "").replace(/^(?:bcdp|ego)_/, "")}`;
/**
* 执行期谓词：这次调用会不会真的碰页面。
*
* @param name 工具名（`bcdp_*` 或 legacy `ego_*`）
* @param args 本次调用的实参（用于判只读 op）
*/
function toolTouchesPage(name$1, args = {}) {
	const canonical = canonicalToolName(name$1);
	if (NON_PAGE_TOOLS.has(canonical)) return false;
	const readonlyOps = NON_PAGE_OPS[canonical];
	if (readonlyOps !== void 0) {
		const raw = args["op"];
		if (typeof raw !== "string") return canonical !== "bcdp_tab";
		return !readonlyOps.includes(raw);
	}
	return true;
}
/**
* 挂载 / 设置变更时是否允许 launcher 起浏览器。
*
* `off` 优先于 `on`：运行期关闭是本会话最强的意图，不能被配置轴的 eager 覆盖。
*/
function shouldLaunchOnMount(policy, power) {
	if (power === "off") return false;
	if (power === "on") return true;
	return policy === "eager";
}
/**
* 一次工具调用前是否允许起浏览器。
*
* 与挂载判定的差别：`on-demand` 在这里放行（调用方已经过 `toolTouchesPage`），
* `manual` 在这里仍拒绝 —— manual 的语义是「只有显式命令能起」。
*/
function shouldLaunchOnCall(policy, power, name$1, args = {}) {
	if (!toolTouchesPage(name$1, args)) return false;
	if (power === "off") return false;
	if (power === "on") return true;
	return policy !== "manual";
}
/**
* 拒绝启动时的可行动文案。
*
* 三条分支各自给出**下一步命令**，不用「稍后再试」这种无法执行的措辞：
* 模型读到它应当能直接决定是调 `/bcdp browser on` 还是改配置。
*/
function notStartedMessage(policy, power) {
	if (power === "off") return "local browser is switched OFF for this session: run `/bcdp browser on` to re-enable it, or restart DSH (the switch is not persisted).";
	if (policy === "manual") return "local browser launch is set to manual: run `/bcdp browser start`, or set localLaunchPolicy to eager/on-demand in the plugin settings.";
	return "local browser is not started yet.";
}
/**
* Doctor `runtime identity` line: name the browser the active channel really
* drives. A user-owned CLI channel (ego-cli / tabbit-cli) drives the user's own
* browser; only CDP channels use the vendored ego-LITE runtime.
*/
function runtimeIdentityLine(input) {
	const lite = `LITE browser: ${input.liteAlive ? `RUNNING pid=${input.litePid} port=${input.litePort}` : "not running"} profile=${input.liteProfile}`;
	if (input.userOwnedKind !== null) return `runtime identity: active channel ${input.userOwnedKind} drives YOUR browser through its own CLI — NOT the vendored ego-LITE runtime — ${lite} | vendored LITE is launched only for CDP channels`;
	return `runtime identity: bcdp drives the ego-LITE runtime (system Chrome --class=ego-lite-linux), NOT your ego app — ${lite} | ego app (space-button UI, separate cookies) is a different program the agent tools never attach to`;
}

//#endregion
//#region src/prewarm.ts
/**
* 三互斥规则的唯一判定点。顺序有意义：关掉 → 人说过不许 → 没通道 → 已在跑。
* `alreadyRunning` 由调用方的探针给（预热时先查一次，避免和首调用抢同一实例）。
*/
function decidePrewarm(input) {
	if (!input.enabled) return {
		action: "skip",
		reason: "disabled"
	};
	if (input.policy === "manual") return {
		action: "skip",
		reason: "manual"
	};
	if (!input.localLinkAvailable) return {
		action: "skip",
		reason: "no-local-link"
	};
	if (input.alreadyRunning) return {
		action: "ready",
		reason: "already-running"
	};
	return { action: "spawn" };
}
function createPrewarmer(deps) {
	let status = "idle";
	let reason = "";
	let inFlight = null;
	const finish$1 = (next, why) => {
		status = next;
		reason = why;
	};
	const runOnce = async (input) => {
		try {
			let up = false;
			try {
				up = await deps.isUp();
			} catch {
				up = false;
			}
			const decision = decidePrewarm({
				...input,
				alreadyRunning: up
			});
			if (decision.action === "ready") {
				finish$1("ready", decision.reason);
				return;
			}
			if (decision.action === "skip") {
				finish$1("skipped", decision.reason);
				return;
			}
			const started = await deps.start();
			if (started.ok) {
				finish$1("ready", "");
				return;
			}
			finish$1("failed", started.message ?? "start-failed");
			deps.log?.(`dsh-browser-cdp: prewarm failed (${reason})`);
		} catch (err$1) {
			finish$1("failed", err$1 instanceof Error ? err$1.message : String(err$1));
			deps.log?.(`dsh-browser-cdp: prewarm failed (${reason})`);
		}
	};
	const trigger = (input) => {
		if (inFlight !== null || status === "ready") return status;
		const pre = decidePrewarm({
			...input,
			alreadyRunning: false
		});
		if (pre.action !== "spawn") {
			finish$1(pre.action === "ready" ? "ready" : "skipped", pre.reason);
			return status;
		}
		finish$1("warming", "");
		const done = runOnce(input).then(() => void 0, () => void 0);
		inFlight = done;
		done.then(() => {
			inFlight = null;
		});
		return status;
	};
	return {
		trigger,
		view: () => ({
			status,
			reason
		}),
		reset: () => {
			if (inFlight === null) finish$1("idle", "");
		},
		settle: () => inFlight ?? Promise.resolve()
	};
}

//#endregion
//#region src/index.ts
const name = "dsh-browser-cdp";
const inject = [
	"tools",
	"subprocess",
	"settings"
];
const Config = Config$1;
/**
* Declare the four failure fields on the tool's own output schema.
*
* The failure wrapper in `registerTool` adds `code` / `retry` / `actionSent` /
* `hint` to every `ok:false` result, so a strict (`additionalProperties: false`)
* schema that does not declare them makes the host reject the failure itself —
* the caller then sees `"value.code" is not a declared property` instead of the
* error (issue #30: `bcdp_script`). Done here, at the one place every tool and
* legacy alias passes through, instead of at 37 definition sites.
*
* Returns the same handle when there is nothing to declare (non-strict schema,
* non-object schema, or already declared), so the common path allocates nothing.
*/
function declareFailureProps(tool) {
	const output = tool.output;
	if (output === void 0 || output.schema === void 0) return tool;
	const schema = withFailureProps(output.schema);
	if (schema === output.schema) return tool;
	return {
		...tool,
		output: {
			...output,
			schema
		}
	};
}
/**
* THE CROSS-LAYER FENCE (task_53), asked once per write tool call.
*
* The desktop half can press a native window while this half is typing into the page -- sometimes the
* very same app (an Electron window with a native dialog over it). Each side publishes its actions as an
* append-only audit log with a numeric `ts`, so the question "did the other layer act in the last
* ~1s?" is one file-tail read. Inside that window a write is refused with CROSS_LAYER_CONFLICT and
* actionSent:false: the call did not happen, and repeating it unchanged is what the model must not do.
*
* Reads are exempt (looking disturbs nothing and would hide the state that explains the refusal), and a
* missing/unreadable peer log means NO conflict -- a rotated log must not disable the browser.
* Knobs: BCDP_CROSS_LAYER=0 disables, BCDP_CROSS_LAYER_WINDOW_MS resizes the window.
*/
function crossLayerFence(name$1) {
	if (!CROSS_LAYER_WRITES.has(name$1)) return null;
	if (process.env.BCDP_CROSS_LAYER === "0") return null;
	const verdict = crossLayerVerdict({
		peerLastActivityAt: readPeerActivity(desktopAuditPath(), {
			existsSync,
			readFileSync
		}).at,
		now: Date.now(),
		windowMs: Number(process.env.BCDP_CROSS_LAYER_WINDOW_MS) || void 0
	});
	if (!verdict.conflict) return null;
	return {
		ok: false,
		error: `${CROSS_LAYER_CONFLICT}: ${verdict.reason}`
	};
}
/**
* The humanised drag body (G-17 opt-in). A drag through N points becomes a drag through N points plus an
* interpolated walk between each pair; the buttons go down at the first point and up at the last, exactly
* as `page.mouse.drag` does.
*
* WHY IT IS A SCRIPT STRING AND NOT A LOOP HERE. The moves have to happen in the BROWSER (the page's own
* event loop is what the app sees); this file only writes the program that does them.
*/
function buildHumanizedDrag(pts) {
	const pairs = [];
	for (let i = 0; i + 1 < pts.length; i += 2) pairs.push([pts[i], pts[i + 1]]);
	const lines = [];
	const first = pairs[0];
	if (!first) return "await page.mouse.drag([])\n";
	lines.push(`await page.mouse.move(${first[0]}, ${first[1]})`);
	lines.push("await page.mouse.down()");
	for (let i = 1; i < pairs.length; i += 1) {
		const path$1 = humanizePath({
			x: pairs[i - 1][0],
			y: pairs[i - 1][1]
		}, {
			x: pairs[i][0],
			y: pairs[i][1]
		}, { seed: 1 + i });
		lines.push(humanizedDragScript(path$1).trimEnd());
	}
	const last$1 = pairs[pairs.length - 1];
	lines.push(`await page.mouse.move(${last$1[0]}, ${last$1[1]})`);
	lines.push("await page.mouse.up()");
	return lines.join("\n") + "\n";
}
/** Vendored ego-linux CLI shipped inside this plugin (runtime/ego-linux/bin/). */
const VENDORED_EGO_BIN = fileURLToPath(new URL("../runtime/ego-linux/bin/ego-browser.mjs", import.meta.url));
const DEFAULT_EGO_BIN = VENDORED_EGO_BIN;
/** Harness bundle injected into a native ego CLI when `useSdkPath` is on. */
const PLUGIN_SDK_PATH = fileURLToPath(new URL("../runtime/ego-browser/dist/out/index.js", import.meta.url));
const AUTO_SPACE_PREFIX = "dsh-agent-";
const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DEFAULT_GRACE_MS = 15e3;
const TOOL_TIMEOUT_MS = 12e4;
/**
* 页面内活动覆盖层（CDP 路径）：agent 每次真正碰页面前，先在页面右上角挂一个
* 「DSH · 正在读取页面 / 点击 / 输入 …」的小徽标，让正在看同一屏的人知道
* 浏览器正在被谁驱动、在做什么。
*
* 约束（都是为了不污染 agent 自己的读取面）：
* - **closed shadow DOM**：页面 innerText / 正文抽取看不到覆盖层文字；
* - `aria-hidden="true"`：AX 树 / bcdp_snapshot 的元素编号不会把徽标算进去；
* - `pointer-events:none`：绝不挡住真实点击；
* - 全部 try/catch + 4s 自动淡出：覆盖层失败绝不影响工具本身。
*
* 只在 ego/CDP 通道的 buildScript 前缀里注入（tabbit 的 exec 面不走此路径）。
*/
const OVERLAY_ACTIONS = TOOL_ACTION_LABELS;
/** 页面内覆盖层更新表达式（`page.evaluate` 的字符串形式）。 */
function pageOverlayExpr(zh, en) {
	return `(function(){
  try {
    var __zh = ((navigator.language||'').toLowerCase().indexOf('zh') === 0);
    var __label = __zh ? ${j(zh)} : ${j(en)};
    var host = document.getElementById('__dsh_overlay__');
    if (!host) {
      host = document.createElement('div');
      host.id = '__dsh_overlay__';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483647;pointer-events:none;transition:opacity .25s;';
      var root = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : host;
      root.innerHTML = '<style>#b{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgba(17,24,39,.92);color:#fff;font:12px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.28);white-space:nowrap}#d{width:6px;height:6px;border-radius:50%;background:#60a5fa;display:inline-block}</style><div id="b"><span id="d"></span><span id="t"></span></div>';
      document.documentElement.appendChild(host);
      window.__dshOverlayRoot = root;
    }
    var r = window.__dshOverlayRoot || host;
    var t = r.querySelector ? r.querySelector('#t') : null;
    if (t) t.textContent = 'DSH · ' + __label;
    host.style.opacity = '1';
    clearTimeout(window.__dshOverlayTimer);
    window.__dshOverlayTimer = setTimeout(function(){ try { host.style.opacity = '0'; } catch(e){} }, 4000);
  } catch (e) {}
})()`;
}
/** 给脚本加一行覆盖层更新前缀；未知工具原样返回（零开销）。 */
/**
* 页面覆盖层**不接**的工具（词表里仍有它们，见下方注释）。
*
* `bcdp_wait` 的 `op=function` 脚本必须让 `waitForFunction(...)` 处在最外层——
* 包裹在 try 里会撞 SDK 的 "Object reference chain is too long"（P0-2 实测）。
* 覆盖层前缀本身就是一个 try 块，两者不能共存；因此页面侧让位，
* 而**面板药丸照旧显示「正在等待」**——面板不往页面里塞脚本，没有这条约束。
*/
const PAGE_OVERLAY_EXCLUDED = new Set(["bcdp_wait"]);
function withPageOverlay(name$1, script) {
	if (PAGE_OVERLAY_EXCLUDED.has(name$1)) return script;
	const action = OVERLAY_ACTIONS[name$1];
	if (action === void 0) return script;
	return `try { await page.evaluate(${j(pageOverlayExpr(action.zh, action.en))}) } catch (__ov) {}\n` + script;
}
/** Build the script that runs the probe and emits a sentinel payload. */
function humanCheckScript(space) {
	return `${useSpace(space)}${ensureRealTab()}let __hc = null\ntry { __hc = await page.evaluate(${j(HUMAN_CHECK_PROBE)}) } catch { __hc = null }\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, humanCheck: __hc }))\n`;
}
/**
* Script that blocks until the human clears a challenge.
*
* Polls the page (rather than sleeping once) so it returns as soon as the user
* solves the CAPTCHA or completes the login. When `selector` is given, that
* element must also exist — the usual "logged in now" signal. Returns a
* structured payload, never an error: `resolved:false` is the honest answer
* when the deadline passes.
*/
function waitForHumanScript(space, opts) {
	const pollMs = opts.pollMs ?? 2e3;
	const selector = opts.selector ?? "";
	const selectorCheck = selector === "" ? "  const __selOk = true\n" : `  let __selOk = false\n  try { __selOk = !!(await page.evaluate(${j(`document.querySelector(${JSON.stringify(selector)}) != null`)})) } catch { __selOk = false }\n`;
	return `${useSpace(space)}${ensureRealTab()}const __wb = Date.now()\nlet __saw = false, __resolved = false, __polls = 0, __last = null\nfor (;;) {\n  let __hc = null\n  try { __hc = await page.evaluate(${j(HUMAN_CHECK_PROBE)}) } catch { __hc = null }\n  if (__hc && __hc.detected) __saw = true\n  __last = __hc\n` + selectorCheck + `  if (!(__hc && __hc.detected) && __selOk) { __resolved = true; break }\n  if (Date.now() - __wb >= ${opts.timeoutMs}) break\n  __polls++\n  await page.waitForTimeout(${pollMs})\n}\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, needed: __saw, resolved: __resolved, waitedMs: Date.now() - __wb, polls: __polls, detected: !!(__last && __last.detected), kind: (__last && __last.kind) || null, url: await page.url().catch(() => null) }))\n`;
}
function createActiveSpaceTracker(defaultSpace = DEFAULT_SPACE) {
	let activeSpace = defaultSpace;
	let activeName = typeof defaultSpace === "string" ? defaultSpace : null;
	return {
		current: () => activeSpace,
		opened: (args, result) => {
			activeName = result?.name ?? str(args?.name, defaultSpace) ?? null;
			activeSpace = result?.id ?? activeName ?? defaultSpace;
		},
		selected: (space) => {
			if (space !== void 0 && space !== "") {
				activeSpace = space;
				activeName = typeof space === "string" ? space : null;
			}
		},
		closed: (space, done) => {
			if (done && (String(space) === String(activeSpace) || activeName !== null && String(space) === String(activeName))) {
				activeSpace = defaultSpace;
				activeName = typeof defaultSpace === "string" ? defaultSpace : null;
			}
		},
		resetToName: () => {
			activeSpace = activeName ?? defaultSpace;
		}
	};
}
const GLOBAL_SESSION_KEY = "__global__";
/**
* C — resolve the fallback slot name for a session.
*
* v1.6.0 — SESSION ISOLATION IS THE DEFAULT. `defaultSpace` ships as `:auto`,
* so a call that omits `space` lands in a per-session task space
* `dsh-agent-<sid8>` instead of the shared `default` slot. The sentinel is
* honoured regardless of `isolateSpaces`, because space NAMING and PROFILE
* persistence are two different axes: `isolateSpaces` only decides whether the
* browser profile lives on disk or in an in-memory sandbox.
*
* A caller that deliberately wants the shared slot sets `defaultSpace` to a
* named value (e.g. `default`) or passes `space: 'default'` on a call — the
* tracker then pins that session to it. Calls carrying NO session id always
* fall back to the named shared slot so pre-existing behaviour keeps working.
* Any other configured value passes through verbatim.
* @internal exported for tests
*/
function deriveSlotDefaultName(rc, sessionKey) {
	const name$1 = rc.defaultSpace;
	if (name$1 === AUTO_SPACE_SENTINEL) {
		if (sessionKey === GLOBAL_SESSION_KEY) return DEFAULT_SPACE;
		return AUTO_SPACE_PREFIX + sessionSpaceToken(sessionKey);
	}
	return name$1;
}
/**
* A stable, space-name-safe 8-char token for a DSH session id.
*
* DSH session ids look like `session-52adc205-3251-…`, so the old
* `slice(0, 8)` yielded the literal `session-` for EVERY session — silently
* collapsing all sessions into one space, i.e. exactly the failure this
* feature exists to prevent. The known prefix is stripped and
* hyphens kept, other non-alphanumerics dropped, then sliced to 8; a short id
* is used as-is (still unique), and only a degenerate/empty id falls back to a
* deterministic FNV-1a hash so the name is never empty.
* @internal exported for tests
*/
function sessionSpaceToken(sessionId) {
	const bare = sessionId.replace(/^session-/, "").replace(/[^A-Za-z0-9-]/g, "");
	if (bare.length > 0) return bare.slice(0, 8);
	let h = 2166136261;
	for (let i = 0; i < sessionId.length; i += 1) {
		h ^= sessionId.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h.toString(16).padStart(8, "0").slice(0, 8);
}
function createSessionSpaceTracker(defaultNameFor = () => DEFAULT_SPACE) {
	const slots$1 = /* @__PURE__ */ new Map();
	let sessionKey = GLOBAL_SESSION_KEY;
	let session;
	let linkScope = "";
	let lastRealKey = null;
	/**
	* Compose the full slot key. When linkScope is '' (legacy / single-backend),
	* the key equals sessionKey so all pre-existing behaviour is preserved.
	*/
	const composeKey = () => linkScope ? `${sessionKey}\x00${linkScope}` : sessionKey;
	const noteReal = () => {
		if (sessionKey !== GLOBAL_SESSION_KEY) lastRealKey = composeKey();
	};
	const slotOf = (key) => {
		let s = slots$1.get(key);
		if (!s) {
			const bareSession = key.split("\0")[0];
			const def = defaultNameFor(bareSession);
			s = {
				activeSpace: def,
				activeName: typeof def === "string" ? def : null
			};
			slots$1.set(key, s);
		}
		return s;
	};
	const withSlot = (fn) => {
		fn(slotOf(composeKey()), defaultNameFor(sessionKey));
	};
	return {
		setCurrentSession: (id, newLinkScope) => {
			session = id;
			sessionKey = id ?? GLOBAL_SESSION_KEY;
			if (newLinkScope !== void 0) linkScope = newLinkScope;
			noteReal();
		},
		currentSession: () => session,
		current: () => slotOf(composeKey()).activeSpace,
		lastActiveSpace: () => lastRealKey === null ? null : slotOf(lastRealKey).activeSpace,
		opened: (args, result) => {
			noteReal();
			withSlot((s, def) => {
				s.activeName = result?.name ?? str(args?.name, def) ?? null;
				s.activeSpace = result?.id ?? s.activeName ?? def;
			});
		},
		selected: (space) => {
			if (space !== void 0 && space !== "") {
				noteReal();
				withSlot((s) => {
					s.activeSpace = space;
					s.activeName = typeof space === "string" ? space : null;
				});
			}
		},
		closed: (space, done) => {
			withSlot((s, def) => {
				if (done && (String(space) === String(s.activeSpace) || s.activeName !== null && String(space) === String(s.activeName))) {
					s.activeSpace = def;
					s.activeName = typeof def === "string" ? def : null;
				}
			});
		},
		resetToName: () => {
			withSlot((s, def) => {
				s.activeSpace = s.activeName ?? def;
			});
		}
	};
}
/**
* The bundled runtime host is a single persistent browser shared by every tool
* call; concurrent tool executions would race on the same task space / tabs. All
* bcdp_* executions are therefore serialized through ONE queue lane.
*
* The lane is shared with the automatic sources (tab inventory, frame capture),
* which run at `opportunistic` priority: they are dropped while a tool call owns
* the lane instead of queueing behind it. Before this, the pollers did not take
* the lock at all — they only LOOKED at it — so a 2.6 s capture and a tool call
* could hit the same browser concurrently.
*/
const BACKEND_LANE = "backend";
const backendQueue = createRunQueue({ onEvent: (_key, event) => bumpQueue(event) });
/**
* How many bcdp_* executions are currently inside the lock body (0 = idle).
* The CLI frame poller reads this via `egoLockBusy()` to skip a tick while a
* real tool call owns the browser — a passive observer must never contend with
* an action. Incremented the moment the queued job starts, decremented when its
* body settles, so a queued-but-not-yet-run call does not falsely read busy.
*/
let egoLockDepth = 0;
/** When the body now inside the lane took it (epoch ms; 0 = lane idle). */
let egoLockAcquiredAt = 0;
/**
* Bumped on every forced release. A body that outlives its budget may return
* (or never) LONG after the lane was handed to someone else; the epoch lets its
* `finally` decrement nothing instead of corrupting the new holder's depth.
*/
let egoLockEpoch = 0;
/**
* How long a body may hold the lane before it is declared leaked. A normal tool
* call finishes in well under a second, and the slowest legitimate one (a cold
* browser start) is ~20 s. 120 s therefore means only a body that never settles
* is affected — and such a body must not blind the frame poller's `busy` gate
* forever (that is the second, equally silent stall path behind the frozen panel).
*/
let egoLockBudgetMs = 12e4;
/** Override the leak budget (tests; a host that knows its slowest call). */
function setEgoLockBudgetMs(ms) {
	egoLockBudgetMs = Number.isFinite(ms) && ms > 0 ? ms : 12e4;
}
/** True when the lane is held AND has not outlived its budget. */
function egoLockBusy() {
	if (egoLockDepth <= 0) return false;
	if (egoLockAcquiredAt > 0 && Date.now() - egoLockAcquiredAt > egoLockBudgetMs) {
		egoLockDepth = 0;
		egoLockAcquiredAt = 0;
		egoLockEpoch += 1;
		noteStatsError(`ego lock held beyond ${egoLockBudgetMs}ms; force-released`);
		return false;
	}
	return true;
}
/**
* 本会话的受管浏览器运行期开关（`/bcdp browser on|off`）。
*
* **刻意不落盘、不进 `ResolvedConfig`**：落盘会让它和 `localLaunchPolicy`
* 形成两个真相源。它的语义就是「本会话临时覆盖」，重启回到配置值 ——
* 所以它是模块级可变状态，与 `defaultAttachCache` 同款既有模式。
*
* `auto` = 听配置轴；`on` = 无视 on-demand 立即允许；`off` = 本会话一律不起
* （并且下一次启动请求会被拒绝，文案指向 `/bcdp browser on`）。
*/
let localBrowserPower = "auto";
/** 读当前运行期开关（命令面 `/bcdp browser status` 用）。 */
function localBrowserPowerState() {
	return localBrowserPower;
}
/** 写运行期开关（命令面 `/bcdp browser on|off` 用；`auto` = 恢复听配置）。 */
function setLocalBrowserPower(next) {
	localBrowserPower = next;
}
function withEgoLock(fn) {
	return backendQueue.run({
		key: BACKEND_LANE,
		run: async () => {
			egoLockDepth += 1;
			egoLockAcquiredAt = Date.now();
			const epoch = egoLockEpoch;
			try {
				return await fn();
			} finally {
				if (epoch === egoLockEpoch) {
					egoLockDepth = Math.max(0, egoLockDepth - 1);
					if (egoLockDepth === 0) egoLockAcquiredAt = 0;
				}
			}
		}
	});
}
/**
* Build the env handed to `ego-browser nodejs` spawns.
*
* The vendored ego-linux CLI reads EGO_LINUX_CHROME (bare Chrome binary/wrapper
* path) and EGO_LINUX_HEADLESS (=1 to run headless) from the process env. When a
* host does not set them — the common case on root / Docker / CI boxes — Chrome
* silently fails to start, and consumers see a 20s `DevTools port` timeout.
*
* This function makes the plugin self-sufficient WITHOUT touching the host or
* other plugins:
*
*  - It is a pure function: only reads the current process env, never mutates
*    it, never writes files, and returns a fresh env to pass to the one spawn.
*  - It INCREMENTALLY FILLS GAPS: it uses `??` on every value, so an env var the
*    user already set is always respected and never overridden ("user wins").
*  - It only compensates for missing pieces, so behavior on a correctly set-up
*    host is byte-for-byte identical to before.
*  - It is idempotent: the same env yields the same result every call.
*  - An opt-out switch EGO_BROWSER_AUTO_ADAPT (set to "0"/"false"/"no") restores
*    the original "inherit host env verbatim" behavior.
*/
/** 阶段 10 — the render worker: the ONLY thing that can see a page. */
const RENDER_WORKER_BIN = fileURLToPath(new URL("../bin/cdp-render-worker.mjs", import.meta.url));
const BUNDLED_WRAPPER = fileURLToPath(new URL("../bin/cdp-chrome-wrapper.sh", import.meta.url));
const IS_WIN = process.platform === "win32";
const IS_DARWIN = process.platform === "darwin";
const AUTO_ADAPT_OFF = /^(0|false|no)$/i.test(process.env.EGO_BROWSER_AUTO_ADAPT ?? "");
/** Windows registry-free probe of the usual install dirs (no subprocess). */
function windowsChromeCandidates() {
	return chromeCandidatesFor("win32", process.env);
}
/**
* macOS registry-free probe of the usual `.app` bundles (no subprocess).
*
* Delegates to the launcher's canonical bundle list (issue #19 family): the
* launcher lives inside the bundle at `<App>.app/Contents/MacOS/<binary>`.
* Both the system-wide and per-user `/Applications` locations are probed,
* Chrome first so that a machine with several browsers picks the same one the
* README documents.
*/
function darwinChromeCandidates() {
	return chromeCandidatesFor("darwin", process.env);
}
/** Find a usable Chrome binary by scanning PATH + common fixed locations. */
function findChromeBinary() {
	if (process.env.EGO_LINUX_CHROME) return process.env.EGO_LINUX_CHROME;
	if (IS_WIN) {
		for (const p of windowsChromeCandidates()) try {
			if (existsSync(p)) return p;
		} catch {}
		const exts = (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean).map((e) => e.startsWith(".") ? e.toLowerCase() : `.${e.toLowerCase()}`);
		const dirs = (process.env.PATH ?? "").split(";").map((d) => d.replace(/^"|"$/g, "")).filter(Boolean);
		for (const dir of dirs) for (const name$1 of [
			"chrome",
			"msedge",
			"brave"
		]) for (const ext of exts) try {
			const p = `${dir}\\${name$1}${ext}`;
			if (existsSync(p)) return p;
		} catch {}
		return;
	}
	if (IS_DARWIN) {
		for (const p of darwinChromeCandidates()) try {
			if (existsSync(p)) return p;
		} catch {}
		return;
	}
	for (const p of chromeCandidatesFor(process.platform, process.env)) try {
		if (existsSync(p)) return p;
	} catch {}
}
/** Root detection only makes sense on POSIX; Windows doesn't gate on sandbox. */
function isPosixRoot(platform = process.platform) {
	const uid = process.getuid?.();
	return typeof uid === "number" && uid === 0 && platform !== "win32";
}
/** No display server — headless is required (Linux/macOS headless servers). */
function isHeadlessDetected(platform = process.platform, env = process.env) {
	if (platform === "win32" || platform === "darwin") return false;
	return env.DISPLAY === void 0 || env.DISPLAY === "";
}
/**
* Build the env handed to `ego-browser nodejs` spawns. See the block comment
* above ("environment self-adaptation") for the design contract.
*
* Platform/env are injectable for testing; production calls use process defaults.
*/
/**
* Bridge the per-call dialog policy into the harness env.
*
* Three spawn channels (ego, ego-linux, ego-cli) all funnel through
* `resolveEgoEnv`, so this is the one place that has to know about it. Returns
* the SAME object when there is nothing to inject, so the no-policy env stays
* byte-identical to the pre-#28 behaviour.
* @internal exported for tests
*/
function applyDialogPolicy(env, dialogPolicy) {
	if (dialogPolicy === void 0 || dialogPolicy.policy === "ignore") return env;
	const next = {
		...env,
		BCDP_DIALOG_POLICY: dialogPolicy.policy
	};
	if (typeof dialogPolicy.text === "string" && dialogPolicy.text !== "") next.BCDP_DIALOG_TEXT = dialogPolicy.text;
	return next;
}
/**
* Find chrome-headless-shell with the same exists() discipline as
* `findChromeBinary`. A separate probe because the canonical chain ranks
* desktop browsers first (a user's daily Chrome must win by default); this one
* is consulted only when `headlessShell` explicitly asks for the kernel.
*/
function findHeadlessShellBinary() {
	for (const candidate of headlessShellCandidates(process.platform, process.env)) try {
		if (existsSync(candidate)) return candidate;
	} catch {}
}
function resolveEgoEnv(cfg, { platform = process.platform, baseEnv = process.env, findShell = findHeadlessShellBinary } = {}, dialogPolicy) {
	if (AUTO_ADAPT_OFF) return applyDialogPolicy(baseEnv, dialogPolicy);
	const env = { ...baseEnv };
	if (process.versions.electron && env.ELECTRON_RUN_AS_NODE === void 0) env.ELECTRON_RUN_AS_NODE = "1";
	const chrome = findChromeBinary();
	const headlessIntent = isHeadlessDetected(platform, env) || (headlessRuntimeOverride ?? cfg?.localHeadless === true);
	const configChrome = cfg?.chromePath;
	if (env.EGO_LINUX_CHROME === void 0 && configChrome) env.EGO_LINUX_CHROME = configChrome;
	if (platform === "darwin" && cfg?.mockKeychain === true) env.EGO_LINUX_USE_MOCK_KEYCHAIN = "1";
	if (env.EGO_LINUX_CHROME === void 0 && isPosixRoot(platform) && chrome) env.EGO_LINUX_CHROME = BUNDLED_WRAPPER;
	const wantsShellKernel = cfg?.headlessShell === true || windowFormRuntimeOverride === "headless-shell";
	if (env.EGO_LINUX_CHROME === void 0 && headlessIntent && wantsShellKernel) {
		const shell = findShell();
		if (shell !== void 0 && shell !== "") env.EGO_LINUX_CHROME = shell;
	}
	if (env.EGO_LINUX_CHROME === void 0 && (platform === "win32" || platform === "darwin") && chrome) env.EGO_LINUX_CHROME = chrome;
	const wantsHeadless = headlessIntent;
	if (env.EGO_LINUX_HEADLESS === void 0 && wantsHeadless) env.EGO_LINUX_HEADLESS = "1";
	const configChromeArgs = cfg?.chromeArgs;
	if (env.EGO_LINUX_EXTRA_ARGS === void 0 && typeof configChromeArgs === "string" && configChromeArgs.trim() !== "") env.EGO_LINUX_EXTRA_ARGS = configChromeArgs;
	const configProxy = cfg?.browserProxy;
	if (env.EGO_LINUX_PROXY === void 0 && typeof configProxy === "string" && configProxy.trim() !== "") env.EGO_LINUX_PROXY = configProxy.trim();
	if (env.EGO_ISOLATE_SPACES === void 0 && cfg?.isolateSpaces !== void 0) env.EGO_ISOLATE_SPACES = cfg.isolateSpaces ? "1" : "0";
	const decision = decideCdpAttach(cfg);
	delete env.EGO_LINUX_CDP_MANAGED;
	if (decision.kind === "inject") {
		env[EGO_LINUX_CDP_URL] = decision.wsUrl;
		const { endpointSource } = defaultAttachCache.get();
		if (endpointSource === "local" || endpointSource === "local-launch" || endpointSource === "local-fallback") env.EGO_LINUX_CDP_MANAGED = "1";
	}
	if (env.EGO_LINUX_CURSOR === void 0 && cfg?.cursorHud !== void 0) env.EGO_LINUX_CURSOR = cfg.cursorHud ? "1" : "0";
	if (env.EGO_LINUX_CURSOR_NAME === void 0 && typeof cfg?.cursorName === "string" && cfg.cursorName !== "") env.EGO_LINUX_CURSOR_NAME = cfg.cursorName;
	return applyDialogPolicy(env, dialogPolicy);
}
/**
* 「托管浏览器现在到底走不走代理」——一句话说清，含**来源**。
*
* doctor 的价值在于回答「我以为配了，为什么没生效」。所以这行必须同时给出：
* 生效值、来源（settings / 用户环境变量 / 都没配）、以及"下次冷启动生效"这个时间点。
* 用户环境变量覆盖设置是**有意**的逃生门（与 chromePath / chromeArgs 同一条规则），
* 但覆盖发生时必须喊出来，否则设置面板上那个值看起来像被吃掉了。
*/
/**
* cookie-proxy（rc.22 / task_4.5）：代理组与 cookie 库的两三行体检。
*
* 纯函数：doctor 与单测共用同一段文案，避免「doctor 说的」和「测试验的」分叉。
* 只报事实（配置值 / 缓存判定 / 库体量与路径），**从不**带 cookie 值。
*/
function proxyGroupDoctorLines(cfg, cached, vault) {
	const lines = [];
	if (vault !== void 0) lines.push("error" in vault ? `cookie vault: unreadable (${vault.error})` : `cookie vault: ${vault.domains} domain(s) / ${vault.cookies} cookie(s) at ${vault.path}`);
	const group = (cfg.proxyGroup ?? []).map((raw) => String(raw ?? "").trim()).filter((raw) => raw !== "");
	const mode = cfg.proxyMode ?? "auto";
	const timeout = cfg.proxyProbeTimeoutMs ?? 3e3;
	const cachedText = cached === null ? "not probed (bcdp_proxy op=probe)" : cached.length === 0 ? "no candidates" : cached.map((row$1) => `${row$1.raw}=${row$1.verdict}`).join(", ");
	lines.push(`proxy group: ${group.length === 0 ? "(empty → direct)" : group.join(", ")} | mode=${mode} timeout=${timeout}ms | ${cachedText}`);
	const overseas = cached === null ? null : cached.find((row$1) => row$1.overseas.verdict === "ok");
	lines.push("proxy active(overseas): " + (overseas ? overseas.raw : mode === "direct" ? "direct (proxyMode=direct)" : group.length === 0 ? "direct (no group)" : "none usable — offshore engines will fail or degrade"));
	return lines;
}
function describeBrowserProxy(cfg, env = process.env) {
	const configured = typeof cfg.browserProxy === "string" ? cfg.browserProxy.trim() : "";
	const rawEnv = typeof env.EGO_LINUX_PROXY === "string" ? env.EGO_LINUX_PROXY.trim() : "";
	const fromEnv = rawEnv !== "" ? rawEnv : void 0;
	const fromCfg = configured !== "" ? configured : void 0;
	const effective = fromEnv ?? fromCfg;
	if (effective === void 0) return "browser proxy: (direct) — nothing configured; --proxy-server in chromeArgs is filtered on purpose, set the browserProxy field (or EGO_LINUX_PROXY) to route the managed browser";
	const source = fromEnv === void 0 ? "settings" : fromCfg !== void 0 && fromCfg !== fromEnv ? `user env EGO_LINUX_PROXY, OVERRIDES settings ${fromCfg}` : "user env EGO_LINUX_PROXY";
	const scheme = proxySchemeOf(effective);
	return `browser proxy: ${effective} (source: ${source}) → --proxy-server (${scheme === "socks5h" ? "SOCKS5 (remote DNS)" : scheme === "socks5" ? "SOCKS5" : scheme.toUpperCase()}) + loopback/private bypass on the next browser cold start${/@/.test(effective) && scheme !== "http" ? " — WARNING: Chromium ignores userinfo in --proxy-server, so the credentials will NOT be sent and the browser cannot authenticate" : ""}`;
}
/**
* 从 ctx 上取回 quick-search 服务（doctor 专用）。
*
* 为什么不去闭包里抓 createQuickSearchService() 的实例：provide() 发生在 apply()，
* 而工具注册在另一个作用域里。走 ctx 是**唯一**诚实的方式——服务没 provide 时说明宿主
* 面真的不存在，此时 doctor 应该报「拿不到」，而不是凭空显示三行停摆的槽。
* 形状校验也在这里做：旧版宿主可能 provide 一个字段更少的实现（契约只增不改，但 doctor
* 不能假设），形状不符就当「没有」。
*/
function quickSearchServiceFrom(ctx) {
	const get = ctx?.get;
	if (typeof get !== "function") return void 0;
	let svc;
	try {
		svc = get.call(ctx, QUICK_SEARCH_SERVICE_NAME);
	} catch {
		return;
	}
	const candidate = svc;
	if (!candidate || typeof candidate.pool !== "function" || typeof candidate.slot !== "function") return void 0;
	if (typeof candidate.revertAfterSuccesses !== "number") return void 0;
	return svc;
}
/**
* doctor 的两行 egress 体检合在一起（browser proxy / quick-search slots）。
*
* 单独成一函数而不是在 doctor 里连写两行：这样「体检内容」可以被测，doctor 里只剩一次调用，
* 而 tsc 保证那次调用的入参形状。ctx 只用来取服务——见 quickSearchServiceFrom。
*/
async function egressDoctorLines(cfg, ctx, env = process.env) {
	const svc = quickSearchServiceFrom(ctx);
	return [describeBrowserProxy(cfg, env), svc ? await describeQuickSearchPool(svc) : "quick-search slots: (browser-quick-search service not provided on this host)"];
}
/**
* R3 — the resolved obscura font value, in the doctor.
*
* The failure this line exists for: the user sets `obscuraFontDir`, forgets that
* these fields are volatile (no cold start = no new serve), and concludes the flag
* does nothing. Reporting the RESOLVED value (dirs vs off vs unresolved vs
* "your obscuraArgs won") makes "did it actually take?" answerable without reading
* source or re-deriving the platform table in your head.
*/
function obscuraFontLine(cfg, probe$6 = {
	platform: process.platform,
	env: process.env,
	exists: existsSync
}) {
	return describeObscuraFonts(resolveObscuraFontPlan(cfg.obscuraFontDir, probe$6, cfg.obscuraArgs));
}
/**
* The doctor's version of the same line (array-shaped, because doctor lines are
* a flat list). ONE formatter serves both surfaces: 1.25.0 fixed the wording
* once ("resolved value, not the configured string"), and a status that answers
* with a different sentence would be a brand-new support question.
*/
function obscuraFontDoctorLines(cfg, probe$6 = {
	platform: process.platform,
	env: process.env,
	exists: existsSync
}) {
	return [obscuraFontLine(cfg, probe$6)];
}
/**
* 实例池逐槽状态：**含没在跑的槽**（doctor 要的恰恰是"为什么它没跑/为什么还开着"）。
*
* 键面 = 固定两槽（direct / proxy，恒定报出，stopped 也报）+ 池里出现的 engine:<id> 槽
* （那些是调用方临时建的，只有真起过才存在于内存/磁盘）。顺序固定，便于贴进 issue 对比。
*/
async function describeQuickSearchPool(svc) {
	const pool = svc.pool();
	const keys = ["direct", "proxy"];
	for (const s of pool.slots) if (!keys.includes(s.key)) keys.push(s.key);
	const rows = [];
	for (const key of keys) {
		const st = await svc.slot(key);
		if (st.state === "stopped") {
			if (key === "direct" || key === "proxy") rows.push(`${key}: stopped`);
			continue;
		}
		const exit = st.proxy === "" ? "direct" : st.proxy;
		rows.push(`${key}: ${st.state} pid=${st.pid} port=${st.port} egress=${exit}` + (st.headless ? "" : ` (headed; ${st.successStreak}/${svc.revertAfterSuccesses} successful calls → auto-revert)`));
	}
	return `quick-search slots: ${pool.running ? `${pool.slots.length} running` : "none running"} | ${rows.join(" · ")}`;
}
/**
* The channel that owns routing right now: `resolveEffectiveLink` over the
* CURRENT config (activation first, sequence order as the visible fallback),
* plus the attach cache SCOPED to that link. After any links event
* (enable/activation toggle, reorder, add, remove) the async refresh may still
* be probing; a cache row describing the PREVIOUS owner must not leak its
* linkKind/cliPath/wsUrl into the new channel's spawn decisions.
*/
function effectiveChannel(cfg) {
	const effective = resolveEffectiveLinkForConfig(cfg.links ?? [], cfg);
	const form = windowFormOf(cfg);
	const live = defaultAttachCache.get();
	if ((cfg.cdpMode ?? "auto") === "local") return {
		effective,
		attach: form === null ? live : {
			...live,
			windowForm: form
		}
	};
	const attach = effective && attachMatchesLink(live, effective.link) ? live : emptyAttachState();
	return {
		effective,
		attach: form === null ? attach : {
			...attach,
			windowForm: form
		}
	};
}
/**
* The window form routing answers for right now (P1-C / T9 observability).
*
* Split mode names it from the resolution (`EffectiveLink.form`); local mode
* derives it from what the launcher will actually spawn. `auto` headless mode
* is decided at spawn time by display detection, so it reports NOTHING instead
* of guessing - a wrong form here would be a wrong claim about a window. The
* local `headless-shell` form needs the opt-in: the launcher consults
* `headlessShell` only for a headless spawn, so a windowless mode without it
* is the ordinary `headless` form, not the kernel.
*/
function windowFormOf(cfg) {
	if ((cfg.cdpMode ?? "auto") === "local") {
		if (windowFormRuntimeOverride !== void 0) return windowFormRuntimeOverride;
		if (cfg.headlessMode === "headed") return "headed";
		if (cfg.headlessMode === "headless") return cfg.headlessShell === true ? "headless-shell" : "headless";
		return null;
	}
	return resolveEffectiveLinkForConfig(cfg.links ?? [], cfg)?.form ?? null;
}
/**
* Read the attach decision for the CURRENTLY configured mode/activation.
* Pure over (cfg, cache) — the decision table itself lives in cdp-targets.ts.
*/
function decideCdpAttach(cfg) {
	const { effective, attach } = effectiveChannel(cfg);
	return decideAttach({
		mode: cfg?.cdpMode ?? "auto",
		hasActive: effective !== null,
		status: attach.status,
		wsUrl: attach.wsUrl,
		code: attach.code,
		message: attach.message,
		allowLocalFallback: Boolean(cfg?.allowLocalFallback),
		remoteDisabled: cfg?.remoteEnabled === false,
		...effective ? {
			ownsBrowser: runtimeOfLink(effective.link)?.ownsUserBrowser === true,
			injectsEndpoint: runtimeOfLink(effective.link)?.injectsEndpoint === true
		} : {},
		localLauncherReady: true
	});
}
/**
* Gating helper for every browser-driving spawn. Returns a human-readable
* reason when the call must NOT reach the runtime, or null when it may
* proceed. `local` decisions always pass: that is the explicit escape hatch
* the user asked for.
*/
function cdpAttachError(cfg) {
	const decision = decideCdpAttach(cfg);
	if (decision.kind === "error") return `${decision.code}: ${decision.message}`;
	return null;
}
function describeStderr(stderr) {
	const tail = stderr.trim();
	return tail === "" ? "" : `\n--- ego-browser stderr (tail) ---\n${tail.slice(-2e3)}`;
}
function describeSpawnFailure(err$1) {
	const msg = err$1 instanceof Error ? err$1.message : String(err$1);
	if (/ENOENT|spawn .* ENOENT|not found|could not load|cannot find module/i.test(msg)) return "ego-browser CLI could not be started. For the vendored runtime, make sure a Chrome/Chromium is reachable (PATH, or set EGO_LINUX_CHROME; root users need a --no-sandbox wrapper, see AGENTS.md). To use an official host instead, set egoBin to your `ego-browser` command. " + msg;
	return `failed to start ego-browser: ${msg}`;
}
/**
* Error signatures that indicate a TRANSIENT browser cold-start / channel
* not-yet-ready problem rather than a real defect. The bundled runtime host is a
* single persistent Chromium that cold-starts on the first tool call of a
* session; a probe that arrives while the DevTools/CDP channel is still
* coming up can fail with one of these. Such failures are safe to retry
* briefly (the browser keeps warming up in the background). Anything else
* must pass through immediately — never mask a genuine error.
*/
const COLD_START_SIGNS = [
	/CDP channel is not open/i,
	/DevTools.*(port|timeout|active)/i,
	/could not connect to/i,
	/browser (was |is )?not (reachable|running|ready)/i,
	/target.*(closed|not found|detached|crashed)/i,
	/ECONNREFUSED/i
];
function isColdStartError(message) {
	return COLD_START_SIGNS.some((re) => re.test(message));
}
/**
* Run `fn` (a per-call `ego-browser` spawn) up to `tries` times with a short
* backoff, retrying ONLY when the failure matches a transient cold-start
* signature. Real errors return on their first occurrence so they are never
* masked. Each retry re-spawns a fresh process, which is exactly what lets a
* warmed-up browser connect on a later attempt.
*/
async function withWarmupRetry(fn, { tries = 3, baseDelayMs = 600 } = {}) {
	let last$1;
	for (let i = 0; i < tries; i++) {
		const result = await fn();
		if (result.ok || !isColdStartError(result.error ?? "")) return result;
		last$1 = result;
		if (i < tries - 1) await new Promise((resolve$1) => setTimeout(resolve$1, baseDelayMs * (i + 1)));
	}
	return last$1;
}
/**
* Run an ego script, recovering once from a stale space pointer: a browser
* restart wipes the runtime's space table, so the tracker's remembered numeric
* id dangles and the runtime hard-fails with "task space not found: N".
* Reset the tracker to the space's name (useOrCreate recreates it) and retry.
*/
/**
* Idle reaper decision (issue #47), pure for tests. Reaps only when the
* feature is on AND at least one bcdp_* call has ever happened (a never-used
* browser is not running anyway).
* @internal exported for tests
*/
function shouldReapBrowser(nowMs, lastActivityMs, idleTimeoutMin) {
	if (!(idleTimeoutMin > 0) || !(lastActivityMs > 0)) return false;
	return nowMs - lastActivityMs > idleTimeoutMin * 6e4;
}
/**
* Pop the agent browser out as a REAL visible window (issue #51). The
* runtime's `--open` subcommand replaces a headless instance with a headed
* one on the same profile (tabs restore) or just raises the existing window.
* `--open` is on the runtimeArgs blocklist only because USER-supplied args
* must not steal the window — here it is an explicit user action from the
* watch panel. --open stops+relaunches when headless, so give it real time.
*/
async function openAgentWindow(ctx, cfg) {
	try {
		const gate = cdpAttachError(cfg);
		if (gate) return {
			ok: false,
			error: gate
		};
		if (effectiveChannel(cfg).effective?.link.kind === EGO_CLI_KIND) {
			ctx.logger?.info?.("dsh-browser-cdp: ego-cli: browser already visible, skipping --open");
			return { ok: true };
		}
		const handle = ctx.subprocess.spawn({
			argv: [...cfg.egoArgvPrefix, "--open"],
			cwd: process.cwd(),
			env: resolveEgoEnv(cfg),
			stdio: {
				stdin: { data: "" },
				stdout: { maxBytes: 4096 },
				stderr: { maxBytes: 4096 }
			},
			graceMs: 25e3
		});
		const outcome = await handle.done;
		if (outcome.exitCode !== 0) return {
			ok: false,
			error: readAll(handle.collected.stderr).trim() || `ego-browser --open exited with code ${outcome.exitCode}`
		};
		return { ok: true };
	} catch (err$1) {
		return {
			ok: false,
			error: describeSpawnFailure(err$1)
		};
	}
}
/**
* Runtime override of the launch shape (1.22.0).
*
* Why an in-process variable instead of writing the config: a shape switch is a
* SESSION-level intent ("I want to look at this page now"), not a preference.
* Persisting it would silently rewrite the user's setting on every handoff and
* survive a restart the user never asked to change. Reset on unmount, so a hot
* reload or a restart returns to whatever `localHeadless` says.
*
* One value, not one per session: the managed Chromium is a singleton, so there
* is exactly one launch shape to describe. When spaces are not isolated, a
* switch therefore affects every session watching that browser — which is why
* every switch result carries `affectsOtherSessions`.
*/
let headlessRuntimeOverride;
/**
* T10 — the FORM the model switched to, kept BESIDE the boolean.
*
* `headless` and `headless-shell` are the same boolean and a different binary,
* so the boolean cannot carry the form. Both overrides are set and cleared
* together; `windowFormOf` and the launcher env read this one.
*/
let windowFormRuntimeOverride;
/** @internal exported for tests */
function setWindowFormRuntimeOverride(value) {
	windowFormRuntimeOverride = value;
}
/** @internal exported for tests */
function getWindowFormRuntimeOverride() {
	return windowFormRuntimeOverride;
}
/** @internal exported for tests */
function setHeadlessRuntimeOverride(value) {
	headlessRuntimeOverride = value;
}
/** @internal exported for tests */
function getHeadlessRuntimeOverride() {
	return headlessRuntimeOverride;
}
/** Back to the configured value (mount / unmount); never writes the config file. */
function resetHeadlessRuntimeOverride() {
	headlessRuntimeOverride = void 0;
	windowFormRuntimeOverride = void 0;
}
/**
* The launch shape the NEXT spawn will use, in priority order:
*   1. no display server → headless, always (there is nowhere to draw a window);
*   2. the runtime override → the shape the model switched to in this session;
*   3. the resolved config → `localHeadless` (headlessMode folded to a boolean).
*/
function effectiveLocalHeadless(cfg, platform = process.platform, env = process.env) {
	if (isHeadlessDetected(platform, env)) return true;
	return headlessRuntimeOverride ?? cfg.localHeadless === true;
}
/**
* R2 decision (pure, so the "auto promotes exactly once" contract is testable
* without a browser): promote on a human step only when
*   - the CONFIGURED mode is `auto` (an explicit headless/headed pin is never
*     overridden — the user said what they want),
*   - `autoHeadedOnHuman` is on,
*   - the instance is currently headless, and
*   - a display exists to draw the window on.
*
* "Exactly once" falls out of the state, not a flag: the promotion sets the
* runtime override to headed, after which `effectiveLocalHeadless` is false and
* the next human step answers `promote: false`.
*/
function shouldPromoteOnHumanStep(cfg, platform = process.platform, env = process.env) {
	if (cfg.autoHeadedOnHuman !== true) return false;
	if (cfg.headlessMode !== "auto") return false;
	if (isHeadlessDetected(platform, env)) return false;
	return effectiveLocalHeadless(cfg, platform, env) === true;
}
/**
* R2 — promote the managed instance to a visible window before a human step.
*
* Never throws and never blocks the human step on a failure: a browser that is
* ALREADY headless-and-unpromotable means the user simply cannot see the page,
* which is worth a log line and a `promoted:false` in the result, not a failed
* handoff. `openWindow` is injectable so the "called exactly once" contract can
* be unit-tested without spawning anything.
*/
async function maybeUpgradeToHeaded(ctx, cfg, reason, openWindow = openAgentWindow, platform = process.platform, env = process.env) {
	if (!shouldPromoteOnHumanStep(cfg, platform, env)) return {
		promoted: false,
		skipped: cfg.autoHeadedOnHuman !== true ? "autoHeadedOnHuman is off" : cfg.headlessMode !== "auto" ? `headlessMode is ${cfg.headlessMode}` : isHeadlessDetected(platform, env) ? "no display to draw a window on" : "already headed"
	};
	const opened = await openWindow(ctx, cfg);
	if (!opened.ok) {
		ctx.logger?.info?.(`dsh-browser-cdp: ${reason}: could not promote to headed: ${opened.error ?? "unknown error"}`);
		return {
			promoted: false,
			error: opened.error ?? "could not open a window"
		};
	}
	setHeadlessRuntimeOverride(false);
	ctx.logger?.info?.(`dsh-browser-cdp: ${reason}: promoted the managed browser to a visible window (auto + autoHeadedOnHuman)`);
	return { promoted: true };
}
/**
* T12 (P1-D) — the tools that carry an explicit `headed?: boolean`.
*
* Deliberately the 12 that a human actually LOOKS AT or VERIFIES. Every other
* tool keeps its schema free of the flag: an instance promoted for a call nobody
* watches is a window that steals focus for nothing, and the schema bytes are
* paid by every request. `bcdp_space` already carries `headed` for `op=window`
* (the legacy form switch), so the gate below never re-interprets it.
*/
const HEADED_GATED_TOOLS = [
	"bcdp_navigate",
	"bcdp_snapshot",
	"bcdp_screenshot",
	"bcdp_read_element",
	"bcdp_click",
	"bcdp_fill",
	"bcdp_key",
	"bcdp_scroll",
	"bcdp_captcha",
	"bcdp_page_info",
	"bcdp_wait_for_human"
];
/** The shared `headed` parameter spec (one object, so the wording cannot drift). */
const headedParam = {
	type: "boolean",
	description: "Visible window: promote the managed browser before this call (idempotent; overrode:\"headless\" when pinned)."
};
/**
* D1 decision, made pure so the shape can be tested without a browser: an
* EXPLICIT `headed:true` is the human's own request, so it outranks every
* setting that only governs IMPLICIT promotion (`autoHeadedOnHuman=false`),
* and it overrides a pinned `headlessMode` while SAYING SO (`overrode`).
*
* It still cannot conjure a display, cannot re-promote an already-headed
* instance, and has nothing to do on a channel that is already visible.
*/
function shouldPromoteExplicitly(cfg, platform = process.platform, env = process.env) {
	if (isHeadlessDetected(platform, env)) return {
		promote: false,
		skipped: "no display to draw a window on"
	};
	if (effectiveLocalHeadless(cfg, platform, env) !== true) return {
		promote: false,
		skipped: "already headed"
	};
	return {
		promote: true,
		...cfg.headlessMode === "headless" ? { overrode: "headless" } : {}
	};
}
/**
* Promote for an explicit `headed:true`. Never throws: a window that cannot be
* opened degrades to `{promoted:false, skipped}` — the call still runs, exactly
* like the human-step path (a failed promotion is worth a log line, not a
* failed tool call).
*/
async function promoteExplicitly(ctx, cfg, openWindow = openAgentWindow, platform = process.platform, env = process.env) {
	if (effectiveChannel(cfg).effective?.link.kind === EGO_CLI_KIND) return {
		promoted: false,
		skipped: "ego-cli: the window is already visible"
	};
	const decision = shouldPromoteExplicitly(cfg, platform, env);
	if (!decision.promote) return {
		promoted: false,
		skipped: decision.skipped
	};
	const opened = await openWindow(ctx, cfg);
	if (!opened.ok) {
		ctx.logger?.info?.(`dsh-browser-cdp: explicit headed: could not promote: ${opened.error ?? "unknown error"}`);
		return {
			promoted: false,
			skipped: opened.error ?? "could not open a window"
		};
	}
	setHeadlessRuntimeOverride(false);
	ctx.logger?.info?.("dsh-browser-cdp: explicit headed: promoted the managed browser to a visible window");
	return {
		promoted: true,
		...decision.overrode ? { overrode: decision.overrode } : {}
	};
}
/**
* The decorator (D1, T12): promote on an explicit request, then run the call,
* and put the receipt in the result so the model can tell "I asked for a window"
* from "a window was already there". Calls without `headed:true` are untouched
* — no extra branch on the hot path, no promotion for an invisible call.
*/
function withHeadedGate(ctx, cfg, handler, deps = {}) {
	return async (args, exec) => {
		if (args.headed !== true) return handler(args, exec);
		const receipt = await promoteExplicitly(ctx, cfg, deps.openWindow, deps.platform, deps.env);
		const out = await handler(args, exec);
		if (out === null || typeof out !== "object" || Array.isArray(out)) return out;
		return {
			...out,
			promoted: receipt.promoted,
			...receipt.skipped ? { promoteSkipped: receipt.skipped } : {},
			...receipt.overrode ? { overrode: receipt.overrode } : {}
		};
	};
}
/**
* Registration-time gate: give a listed tool the shared `headed` parameter and
* wrap its `execute`. Done on a COPY so the original handle (and the unit tests
* that inspect it) keep the shape they were built with.
*/
function gateToolForHeaded(ctx, cfg, tool) {
	const name$1 = String(tool.name ?? "");
	if (!HEADED_GATED_TOOLS.includes(name$1)) return tool;
	const original = tool;
	const execute = original.execute;
	if (typeof execute !== "function") return tool;
	return {
		...tool,
		parameters: {
			...original.parameters ?? {},
			headed: headedParam
		},
		execute: withHeadedGate(ctx, cfg, execute.bind(original))
	};
}
/** Anything that is not a real page. Restoring one of these is pointless. */
const isBlankPageUrl = (url) => url === "" || /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(url);
/** The URL the given space currently shows, or '' when there is no live page. */
async function readSpaceUrl(ctx, cfg, space, exec = {}) {
	const script = `${useSpace(space)}let __u = ''\ntry { const __i = await page.info(); __u = String(__i?.url ?? '') } catch {}\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, url: __u }))\n`;
	const result = await runEgoScript(ctx.subprocess, script, exec, cfg, 2e4);
	if (!result.ok) return "";
	const payload = parseSentinel(mergeCliOutput({
		stdout: result.stdout,
		stderr: result.stderr
	}));
	return typeof payload?.url === "string" ? payload.url : "";
}
/** Reopen `url` in the given space; returns whether a live page reported back. */
async function reopenSpaceUrl(ctx, cfg, space, url, exec = {}) {
	const script = `${useSpace(space)}${ensureRealTab()}await page.goto(${j(url)}, { wait: true, timeout: 20000 })\nconst __i = await page.info()\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, url: String(__i?.url ?? '') }))\n`;
	const result = await runEgoScript(ctx.subprocess, script, exec, cfg, 3e4);
	if (!result.ok) return false;
	return parseSentinel(mergeCliOutput({
		stdout: result.stdout,
		stderr: result.stderr
	}))?.ok === true;
}
/** Graceful `--stop` of the managed instance (the same paths the idle reaper uses). */
async function stopManagedBrowser(ctx, cfg) {
	let stoppedSomething = false;
	try {
		const { localBrowserInfo: localBrowserInfo$1, stopLocalBrowser: stopLocalBrowser$1 } = await import("./launcher-BimPnhQm.js");
		if (await localBrowserInfo$1()) {
			await stopLocalBrowser$1();
			stoppedSomething = true;
		}
	} catch {}
	try {
		const handle = ctx.subprocess.spawn({
			argv: [
				process.execPath,
				cfg.egoBin,
				"--stop"
			],
			cwd: process.cwd(),
			env: resolveEgoEnv(cfg),
			stdio: {
				stdin: { data: "" },
				stdout: { maxBytes: 2048 },
				stderr: { maxBytes: 2048 }
			},
			graceMs: 2e4
		});
		const outcome = await handle.done;
		if (outcome.exitCode === 0) return { ok: true };
		const stderr = readAll(handle.collected.stderr).trim();
		if (!stoppedSomething && /no (?:running )?browser|not running|ENOENT/i.test(stderr)) return { ok: true };
		return {
			ok: false,
			error: stderr || `ego-browser --stop exited with code ${outcome.exitCode}`
		};
	} catch (err$1) {
		if (stoppedSomething) return { ok: true };
		return {
			ok: false,
			error: describeSpawnFailure(err$1)
		};
	}
}
/**
* T10 — fold the two request shapes into one decision, purely.
*
* `form` (three values) is the 1.34 shape; `headed` is kept because every
* pre-1.34 caller sends it. When both arrive `form` wins and `overrode` says
* so — the point is that the caller can TELL its boolean was not obeyed, rather
* than a silent preference. An unrecognised `form` is never up-cast into a
* neighbour: it yields `form: null` and the switch refuses to guess.
*/
function resolveSwitchRequest(opts) {
	if (isWindowForm(opts.form)) return opts.headed !== void 0 && opts.headed === true !== (opts.form === "headed") ? {
		form: opts.form,
		overrode: "headed"
	} : { form: opts.form };
	if (opts.form !== void 0 && opts.form !== null) return { form: null };
	if (opts.headed === true) return { form: "headed" };
	if (opts.headed === false) return { form: "headless" };
	return { form: null };
}
/**
* F3 — switch the managed browser between headless and headed AT RUNTIME.
*
* headed direction reuses the runtime's own `--open`, which replaces a headless
* instance with a headed one on the same profile (the panic path #51 already
* relies on). headless direction has no such subcommand: the instance is
* stopped and the override makes the next attach relaunch it headless. In both
* directions the page the space was showing is put back, because a shape switch
* that loses the page is a switch nobody would use twice.
*/
async function switchBrowserMode(ctx, cfg, opts, exec = {}) {
	const request$1 = resolveSwitchRequest(opts);
	const previousForm = windowFormOf(cfg);
	const previousHeadless = effectiveLocalHeadless(cfg);
	if (request$1.form === null) return {
		ok: false,
		headed: false,
		form: previousForm ?? "headless",
		changed: false,
		previousHeadless,
		reopen: false,
		reopenedUrl: "",
		affectsOtherSessions: cfg.isolateSpaces !== true,
		framesMayLag: true,
		error: "nothing was changed: pass form \"headed\" | \"headless\" | \"headless-shell\" (or headed:true|false)"
	};
	const form = request$1.form;
	const headed = form === "headed";
	const space = opts.space !== void 0 && opts.space !== "" ? opts.space : cfg.activeSpace;
	const result = {
		ok: true,
		headed,
		form,
		...request$1.overrode !== void 0 ? { overrode: request$1.overrode } : {},
		changed: false,
		previousHeadless,
		reopen: false,
		reopenedUrl: "",
		affectsOtherSessions: cfg.isolateSpaces !== true,
		framesMayLag: !headed
	};
	const link = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link;
	if (runtimeOfLink(link)?.channel.egoRuntime === false) return {
		...result,
		skipped: `${link?.kind ?? "this"} channel drives a browser we do not launch — its launch shape is not ours to change`,
		framesMayLag: false
	};
	if (previousForm !== null ? previousForm === form : result.previousHeadless === !headed && form !== "headless-shell") return {
		...result,
		hint: `already ${form}`
	};
	if (headed && isHeadlessDetected()) return {
		...result,
		ok: false,
		error: "no DISPLAY / WAYLAND_DISPLAY on this host: there is no desktop to draw a visible window on"
	};
	const beforeUrl = await readSpaceUrl(ctx, cfg, space, exec);
	if (headed) {
		const opened = await openAgentWindow(ctx, cfg);
		if (!opened.ok) return {
			...result,
			ok: false,
			error: opened.error ?? "could not open a window"
		};
		setHeadlessRuntimeOverride(false);
		setWindowFormRuntimeOverride("headed");
	} else {
		const stopped = await stopManagedBrowser(ctx, cfg);
		setHeadlessRuntimeOverride(true);
		setWindowFormRuntimeOverride(form);
		if (!stopped.ok) return {
			...result,
			ok: false,
			changed: false,
			error: stopped.error ?? "could not stop the headed instance",
			hint: "the switch is recorded — the next browser relaunch will be headless"
		};
	}
	result.changed = true;
	if (!isBlankPageUrl(beforeUrl)) {
		const afterUrl = await readSpaceUrl(ctx, cfg, space, exec);
		if (afterUrl === beforeUrl) {
			result.reopen = true;
			result.reopenedUrl = afterUrl;
		} else {
			const reopened = await reopenSpaceUrl(ctx, cfg, space, beforeUrl, exec);
			result.reopen = reopened;
			result.reopenedUrl = reopened ? beforeUrl : "";
		}
	}
	return result;
}
/** @internal exported for tests */
async function runWithStaleSpaceRetry(ctx, cfg, exec, buildScript, graceOverrideMs) {
	let result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs));
	if (!result.ok && /task space not found: \d+/.test(result.error ?? "")) {
		cfg.spaceTracker.resetToName();
		result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs));
	}
	if (!result.ok && CDP_CONNECT_FAIL_RE.test(result.error ?? "")) {
		if (await cfg.refreshAttach?.() === true) result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs));
	}
	if (result.ok) maybeKickCliPoller(cfg);
	return result;
}
/** Last time we nudged a re-probe to start the degraded CLI frame poller. */
let lastCliPollerKick = 0;
/**
* Start the ego-cli 3s frame poller after a successful tool call when it failed
* to start at mount (browser cold-started by the tool, not by the probe).
* No-op for the screencast route (a resolved CDP ws serves frames itself) and
* while the poller is already running. Coalesced to at most once per 5s so a
* burst of tool calls cannot re-probe repeatedly.
*/
function maybeKickCliPoller(cfg) {
	if (getAttachEndpoint() !== null) return;
	if (getCliPollStatus().running) return;
	const now = Date.now();
	if (now - lastCliPollerKick < 5e3) return;
	lastCliPollerKick = now;
	cfg.refreshAttach?.();
}
/**
* F — navigate self-heal. A page whose renderer/main thread is wedged makes
* `page.goto`/`page.reload` hang until the subprocess times out, and the SAME
* stuck target is re-selected on the next call, so a plain retry never helps.
* This revives the tab FIRST (open a fresh blank target, then close the wedged
* active one — order matters: closing last would trip the last-tab guard and
* leave the dead tab in place), then retries buildScript exactly once.
*
* Hard cap is one revive: a second hung attempt is returned verbatim rather
* than looping, so a genuine error is never masked by tab churn.
* @internal exported for tests
*/
const TAB_STUCK_RE = /no active tab|navigation (?:timed out|timeout)|page\.goto[\s\S]*timeout|timed out after \d+ms|net::ERR_|waiting for (?:document|load) timed out|TimeoutError|target closed|no dialog is showing[\s\S]*cdp request timed out: page\.enable/i;
/**
* A dead cached ws (the browser was relaunched behind the SAME endpoint) surfaces
* as this one runtime message — see `runtime/ego-linux/src/transport.mjs`. It is
* deliberately NOT folded into `TAB_STUCK_RE`: the fix is a re-probe of the link,
* not a tab swap, so the two recoveries must stay distinguishable.
*/
const CDP_CONNECT_FAIL_RE = /failed to connect to CDP endpoint/i;
/** True when a failed run looks like a wedged/absent tab rather than a cold start. */
function isTabStuckFailure(result) {
	const hay = `${result.error ?? ""}\n${result.stderr ?? ""}`;
	return TAB_STUCK_RE.test(hay);
}
/** Heredoc that swaps the stuck target for a fresh blank one (see runWithTabRevive). */
function tabReviveScript() {
	return `const __before = await browser.listTabs()
const __stuck = __before.find(t => t.active) ?? __before[0]
await browser.openOrReuseTab('about:blank', { wait: true, timeout: 8000 })
if (__stuck) { await browser.closeTab(__stuck.targetId) }
console.log('${SENTINEL}' + JSON.stringify({ ok: true, revived: true, closed: __stuck?.targetId ?? null }))\n`;
}
/**
* @internal exported for tests. Returns the final WarmupResult plus what it
* recovered from (null on the normal path, so the tool result always carries
* a `recoveredFrom` field the model can see).
*/
async function runWithTabRevive(ctx, cfg, exec, buildScript, graceOverrideMs) {
	const first = await runWithStaleSpaceRetry(ctx, cfg, exec, buildScript, graceOverrideMs);
	if (first.ok || !isTabStuckFailure(first)) return {
		result: first,
		recoveredFrom: null
	};
	const recoveredFrom = (first.error ?? first.stderr ?? "tab stuck").trim().slice(0, 500);
	await runEgoScript(ctx.subprocess, tabReviveScript(), exec, cfg, graceOverrideMs);
	return {
		result: await runWithStaleSpaceRetry(ctx, cfg, exec, buildScript, graceOverrideMs),
		recoveredFrom
	};
}
/**
* Find the last line carrying the sentinel and JSON-parse its payload.
*
* Fallback: `bcdp_script` (with verbatim:true) runs user-authored heredocs, which
* tool descriptions tell the model to "end with console.log(JSON.stringify(...))"
* — without the sentinel prefix. A script written to that instruction used to
* succeed and still be reported as a failure ("no @@DSH_RESULT@@ payload"), so
* when no sentinel line exists we accept the last line that parses as a JSON
* object. The sentinel still wins whenever it is present (it marks the payload
* deliberately, across any amount of surrounding log noise).
*
* @internal exported for tests
*/
function parseSentinel(stdout) {
	const lines = stdout.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const idx = lines[i].indexOf(SENTINEL);
		if (idx === -1) continue;
		const payload = lines[i].slice(idx + SENTINEL.length).trim();
		try {
			return JSON.parse(payload);
		} catch {
			return;
		}
	}
	return lastJsonObject(stdout);
}
/**
* The last balanced `{...}` run in `text` that parses as a JSON object.
*
* Tracks double-quoted strings (JSON's only string syntax) so braces inside a
* string value do not unbalance the scan. Invalid candidates are skipped, not
* fatal: log noise before the payload is common.
*
* A candidate must begin its own line (leading whitespace is fine). That keeps
* pretty-printed payloads working while refusing an object merely mentioned in
* prose: `[warn] retrying {"attempt":2}` must not become the result, because a
* silently wrong payload is worse than no payload at all.
*/
function lastJsonObject(text) {
	let best;
	let depth = 0;
	let start = -1;
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === "\"") inString = false;
			continue;
		}
		if (c === "\"") {
			inString = true;
			continue;
		}
		if (c === "{") {
			if (depth === 0) start = i;
			depth += 1;
			continue;
		}
		if (c !== "}") continue;
		if (depth === 0) continue;
		depth -= 1;
		if (depth !== 0 || start < 0) continue;
		let p = start - 1;
		while (p >= 0 && (text[p] === " " || text[p] === "	" || text[p] === "\r")) p -= 1;
		const atLineStart = p < 0 || text[p] === "\n";
		try {
			const parsed = atLineStart ? JSON.parse(text.slice(start, i + 1)) : null;
			if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) best = parsed;
		} catch {}
		start = -1;
	}
	return best;
}
/** R2/R3 — sentinel + payload for the `bcdp_status` facade probe. @internal exported for tests */
const STATUS_FACADE_SENTINEL = "__BCDP_STATUS__";
/** @internal exported for tests — the exact heredoc the status probe runs. */
const STATUS_FACADE_SCRIPT = `console.log(${JSON.stringify(STATUS_FACADE_SENTINEL)} + JSON.stringify({ taskSpaces: typeof taskSpaces, browser: typeof browser, page: typeof page }))
`;
/**
* Parse the facade payload the status probe prints; `undefined` if absent.
* @internal exported for tests
*/
function parseStatusFacades(stdout) {
	const lines = stdout.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const idx = lines[i].indexOf(STATUS_FACADE_SENTINEL);
		if (idx === -1) continue;
		const payload = lines[i].slice(idx + 15).trim();
		try {
			const parsed = JSON.parse(payload);
			return {
				taskSpaces: typeof parsed.taskSpaces === "string" ? parsed.taskSpaces : "undefined",
				browser: typeof parsed.browser === "string" ? parsed.browser : "undefined",
				page: typeof parsed.page === "string" ? parsed.page : "undefined"
			};
		} catch {
			return;
		}
	}
}
/**
* R7 — is the old dsh-ego-browser plugin installed anywhere under this DSH home?
*
* Reported (never enforced): the two plugins can coexist now that tool names
* and routes no longer overlap, but both driving ONE local ego browser would
* fight over the same task spaces, and that plugin's handoff API has no
* ownership check. A warning is the honest limit of what we can do here.
*/
function findUpstreamPluginInstall(home = dshHomePath()) {
	const profiles = join(home, "profiles");
	try {
		for (const profile$1 of readdirSync(profiles)) {
			const dir = `${profiles}/${profile$1}/node_modules/dsh-ego-browser`;
			if (existsSync(dir)) return dir;
		}
	} catch {}
	return "";
}
/**
* Derive the dialog policy for one tool call (issue #28).
*
* Only the two input tools can open a dialog synchronously, and only they get a
* policy: everything else (including `bcdp_js`/`bcdp_navigate`, whose dialogs
* need a different race design) runs under `ignore`, which is byte-identical
* to the pre-#28 behaviour.
* @internal exported for tests
*/
function dialogPolicyFor(name$1, args) {
	if (name$1 !== "bcdp_click" && name$1 !== "bcdp_key") return { policy: "ignore" };
	const policy = str(args.dialog, "").trim().toLowerCase() === "accept" ? "accept" : "dismiss";
	const text = str(args.dialogText, "");
	return text === "" ? { policy } : {
		policy,
		text
	};
}
function dialogAcceptRequested(args) {
	return str(args.dialog, "").trim().toLowerCase() === "accept";
}
/**
* Issue #28 native-CLI bridge: native ego-cli runs the heredoc in the ego
* app's embedded runtime, which does not inherit the CLI child's env (so
* BCDP_DIALOG_POLICY arrives undefined and the harness defaults to dismiss).
* For an explicit accept, also answer the dialog concurrently from this
* script. Whichever answer wins settles it; the loser gets a harmless "no
* dialog" rejection. Dismiss stays on the existing harness path untouched.
*/
function dialogAcceptWatcher(args) {
	if (!dialogAcceptRequested(args)) return "";
	const text = str(args.dialogText, "");
	return `let __bcdpDialogWon = false
let __bcdpDialogBusy = false
let __bcdpDialogTries = 0
const __bcdpDialogTimer = setInterval(async () => {
  if (__bcdpDialogWon || __bcdpDialogBusy || __bcdpDialogTries >= 200) return
  __bcdpDialogBusy = true
  __bcdpDialogTries += 1
  try { await cdp('Page.handleJavaScriptDialog', ${text === "" ? "{ accept: true }" : `{ accept: true, promptText: ${j(text)} }`}); __bcdpDialogWon = true } catch {}\n  __bcdpDialogBusy = false\n}, 25)\n`;
}
function dialogAcceptAction(args, action) {
	if (!dialogAcceptRequested(args)) return `${action}\n`;
	return dialogAcceptWatcher(args) + `try {\n${action}\n} finally {\n  clearInterval(__bcdpDialogTimer)\n  while (__bcdpDialogBusy) await new Promise((__r) => setTimeout(__r, 5))\n}\n`;
}
function dialogAcceptMark(args) {
	if (!dialogAcceptRequested(args)) return "";
	const text = str(args.dialogText, "");
	return `if (__bcdpDialogWon && !pginfo.lastDialog) pginfo.lastDialog = ${j({
		type: "unknown",
		message: "",
		accept: true,
		handled: true,
		...text === "" ? {} : { promptText: text }
	})}\n`;
}
/**
* `bcdp_dialog` failure hints (issue #28). Page content never enters these —
* they are fixed instructions, and `dialog.message` is only ever reported as a
* data field.
* @internal exported for tests
*/
const DIALOG_OWNERSHIP_HINT = "each bcdp_* call runs in its own CDP session, so only the call that triggered a dialog can answer it: bcdp_click / bcdp_key settle it by default (add dialog:\"accept\" to confirm, dialogText for prompts). No dialog is waiting for this call — re-run the action that opens it instead of calling bcdp_dialog.";
/** @internal exported for tests */
const DIALOG_WEDGED_HINT = "this tab no longer answers Page.enable or Runtime.evaluate: a dialog was opened by an earlier call that disconnected before answering it, and a dialog can only be answered by the call that opened it. This tab cannot be recovered in place — close it (bcdp_tab op=close target=<target.targetId above>) and open the page again.";
/**
* R1 — argv for one tool run. Single source of truth for the `--sdk-path`
* injection: `bcdp_status` and `runEgoScript` must probe/run under the exact
* same conditions, otherwise "available" and "actually works" diverge again.
* @internal exported for tests
*/
function buildEgoToolArgv(prefix, attach, runtimeArgs) {
	const extraCliArgs = filterArgs(runtimeArgs, EGO_CLI_BLOCKED);
	const sdkArgs = (attach.sdkPath ?? "") !== "" ? ["--sdk-path", attach.sdkPath] : [];
	return [
		...prefix,
		"nodejs",
		...sdkArgs,
		...extraCliArgs
	];
}
/**
* R1 — argv prefix for an ego tool run. A configured (or legacy label-stored)
* CLI path is used immediately, before the async probe has populated `attach`;
* only a channel with no stored path at all may reach the bundled-runtime
* fallback. The probed shape wins when it belongs to the same path.
*/
function selectEgoArgvPrefix(link, attach, egoBin) {
	if (link?.kind === EGO_CLI_KIND) {
		const configured = storedCliPath(link);
		const attached = attach?.cliPath ?? "";
		const cliPath = configured !== "" ? configured : attached;
		if (cliPath !== "") return spawnArgvFor(attach?.cliPath === cliPath && (attach.cliShape === "node" || attach.cliShape === "direct") ? attach.cliShape : preferredShape(cliPath), cliPath, []);
	}
	return [process.execPath, egoBin];
}
/**
* R1 — give tool runs the plugin harness before the first probe resolves.
* An unprobed ego-cli row with `useSdkPath` (always on after coercion) must
* not run `nodejs` without `--sdk-path` during the mount-probe race; bounded
* to `resolvedAt === 0` so a probe that later rejects the flag keeps `sdkPath=''`.
*/
function attachWithSdk(link, attach, defaultSdkPath) {
	if ((attach.sdkPath ?? "") !== "") return attach;
	if (link?.kind === EGO_CLI_KIND && link.useSdkPath === true && attach.resolvedAt === 0) return {
		...attach,
		sdkPath: defaultSdkPath
	};
	return attach;
}
async function runEgoScript(subprocess, script, exec, cfg, graceOverrideMs) {
	if (runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link)?.channel.egoRuntime === false) return {
		ok: false,
		error: "the activated CLI channel does not use the ego runtime (no Chrome fallback)",
		stdout: "",
		stderr: ""
	};
	let handle;
	try {
		const { effective, attach } = effectiveChannel(cfg);
		const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH);
		handle = subprocess.spawn({
			argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ""),
			cwd: process.cwd(),
			env: resolveEgoEnv(cfg, void 0, exec.dialogPolicy),
			stdio: {
				stdin: { data: script },
				stdout: {
					maxBytes: cfg.maxOutputBytes,
					spill: { maxBytes: cfg.maxOutputBytes }
				},
				stderr: {
					maxBytes: cfg.maxOutputBytes,
					spill: { maxBytes: cfg.maxOutputBytes }
				}
			},
			graceMs: Number.isFinite(graceOverrideMs) && graceOverrideMs > 0 ? graceOverrideMs : cfg.graceMs,
			...exec.signal !== void 0 ? { signal: exec.signal } : {}
		});
	} catch (err$1) {
		return {
			ok: false,
			error: describeSpawnFailure(err$1),
			stdout: "",
			stderr: ""
		};
	}
	let outcome;
	try {
		outcome = await handle.done;
	} catch (err$1) {
		return {
			ok: false,
			error: describeSpawnFailure(err$1),
			stdout: "",
			stderr: ""
		};
	}
	const stdout = readAll(handle.collected.stdout);
	const stderr = readAll(handle.collected.stderr);
	if (exec.signal !== void 0 && exec.signal.aborted) return {
		ok: false,
		error: "ego-browser tool aborted (harness timeout or cancellation)",
		stdout,
		stderr
	};
	if (outcome.exitCode !== 0) return {
		ok: false,
		error: /Cannot find module|MODULE_NOT_FOUND/i.test(stderr) ? describeSpawnFailure(/* @__PURE__ */ new Error(`node could not load ${cfg.egoBin}`)) : `ego-browser exited with ${outcome.exitCode !== null ? `code ${outcome.exitCode}` : `signal ${String(outcome.signal)}`}${describeStderr(stderr)}`,
		stdout,
		stderr
	};
	return {
		ok: true,
		value: parseSentinel(mergeCliOutput({
			stdout,
			stderr
		})),
		stdout,
		stderr
	};
}
/**
* ego-cli degraded frame source: run the poller heredoc through the SAME CLI
* channel real tools use and resolve the merged stdout (which carries the
* `@@BCDP_FRAME@@` payload). Kept separate from `runEgoScript` because that one
* parses `@@DSH_RESULT@@` and needs an exec/abort context a passive poller has
* none of. A failed or non-zero run resolves '' — the poller treats '' as "no
* new frame" and keeps the previous one, so a transient cold start never blanks
* the panel.
*/
const CLI_FRAME_MAX_BYTES = 12 * 1024 * 1024;
let lastCliFrameDiag = null;
/** @internal last ego-cli frame capture diagnostic (null until one runs). */
function getCliFrameDiag() {
	return lastCliFrameDiag;
}
/**
* Which task space a host-initiated ego-cli script should drive.
*
* Both the passive frame poller and the panel actions (size sync / navigate)
* must observe the SAME space the calling session's tools act on, so the rule
* lives in one place: use the tracker's last active space, and when it lagged
* (no tool has run yet in this session) derive the per-session namespace
* `dsh-agent-<sid8>` from the persisted current session. A global/unknown
* session yields null: the caller then skips rather than binding the shared
* `default` slot.
* @internal exported for tests
*/
function resolveCliPanelSpace(cfg, space) {
	let next = space ?? cfg.spaceTracker.lastActiveSpace();
	if (next === null || next === void 0 || next === "") {
		const sid = cfg.spaceTracker.currentSession();
		if (sid !== void 0 && sid !== "" && sid !== GLOBAL_SESSION_KEY) next = deriveSlotDefaultName({
			defaultSpace: cfg.defaultSpace,
			isolateSpaces: cfg.isolateSpaces
		}, sid);
	}
	return next === null || next === void 0 || next === "" ? null : next;
}
/**
* ego-cli panel actions (size sync / presets / maximize / refresh / URL).
*
* The CDP-worker route answers /api/window-size + /api/navigate natively; an
* `ego-cli` link injects no websocket, so the same two operations run as short
* heredocs on the exact channel real tools use (see cast/panel-actions.ts).
* Serialized behind the plugin lock so a drag never races a tool call, and the
* poller (which skips while busy) cannot screenshot a half-resized window.
*/
function makePanelActions(ctx, cfg) {
	const run = (build) => {
		const space = resolveCliPanelSpace(cfg);
		if (space === null) return Promise.resolve({
			ok: false,
			error: "no agent browser page yet — run a bcdp_* tool to open one first"
		});
		const script = build(j(space));
		return withEgoLock(async () => {
			const result = await runEgoScript(ctx.subprocess, script, {}, cfg);
			const parsed = parsePanelResult(mergeCliOutput({
				stdout: result.stdout ?? "",
				stderr: result.stderr ?? ""
			}));
			if (parsed !== null) return parsed;
			return {
				ok: false,
				error: result.error ?? "panel action produced no result (ego-cli sentinel missing)"
			};
		});
	};
	return {
		windowSize: (body) => run((spaceJson) => buildEgoWindowSizeScript(spaceJson, body)),
		navigate: (body) => run((spaceJson) => buildEgoNavigateScript(spaceJson, body)),
		switchTab: (body) => run((spaceJson) => buildEgoSwitchTabScript(spaceJson, body)),
		closeTab: (body) => run((spaceJson) => buildEgoCloseTabScript(spaceJson, body)),
		listTabs: async () => {
			if (resolveCliPanelSpace(cfg) === null) return [];
			const parsed = await run((spaceJson) => buildEgoListTabsScript(spaceJson));
			const raw = parsed.tabs;
			if (parsed.ok !== true || !Array.isArray(raw)) return [];
			const now = Date.now();
			return raw.filter((t) => typeof t.targetId === "string" && t.targetId !== "").map((t) => ({
				targetId: String(t.targetId),
				url: String(t.url ?? ""),
				title: String(t.title ?? ""),
				active: t.active === true,
				lastActive: now
			}));
		}
	};
}
/**
* Tabbit's available tabs, for the panel's shared tab bucket.
*
* The 3s inventory poller already caches them (`_tabbitTabCache`); the watch
* panel had no idea they existed, so a Tabbit session showed an empty strip and
* nothing to @-quote. Rows use the CLI's `tabId` as targetId so a quote can be
* traced back to the exact tab.
*/
function tabbitSpaceRows(scope = "all") {
	const updatedAt = _tabbitTabCache.updatedAt;
	const scoped = scope === "all" || _tabbitWindowId === 0 ? _tabbitTabCache.tabs : _tabbitTabCache.tabs.filter((t) => (t.windowId ?? 0) === _tabbitWindowId);
	return {
		tabs: (scoped.length > 0 ? scoped : _tabbitTabCache.tabs).map((t) => ({
			targetId: String(t.tabId),
			url: t.url || "",
			title: t.title || "",
			active: t.active === true,
			lastActive: updatedAt,
			windowId: t.windowId ?? 0
		})),
		updatedAt,
		complete: _tabbitTabCache.complete
	};
}
/**
* 把「本轮真的有图」的那个 tab 标成 active 行。
*
* 不是美化：客户端 `renderSpaces` 在仅激活模式下只保留 `active === true` 那一行，
* 然后拿这份名单去淘汰 `frameCache`。而 CLI 给的 `active` 是**浏览器 MRU tab**，
* 轮询拍的却是 **agent 正在驱动的那个 tab**——两者不一致时，刚拍到的帧会被当场
* 逐出，视图又切到一个从没拍过的行（“无截图”）；1s 心跳重播把帧塞回来，下个
* 3s `spaces` 再逐出——就是每轮一次的画/空闪跳。把主拍 tab 标为 active 后，
* 面板跟随的行永远有图。
*
* primaryTargetId 为空或在名单里找不到时原样返回（保持旧行为兼容，不凭空造 active）。
*/
function rowsWithPrimaryActive(rows, primaryTargetId) {
	if (primaryTargetId === "" || !rows.some((r) => r.targetId === primaryTargetId)) return [...rows];
	return rows.map((r) => r.targetId === primaryTargetId ? {
		...r,
		active: true
	} : {
		...r,
		active: false
	});
}
/** Error carrying the envelope code the gateway maps to a status. */
function codedError(code, message) {
	return Object.assign(new Error(message), { code });
}
/**
* Tab-anchor report for the routes that own no CDP websocket.
*
* The CDP route reads the Accessibility tree over a socket; ego-cli and Tabbit
* cannot, so both collect interactive candidates with the SAME in-page DOM scan
* (`cast/fallback-tab-report.ts`) and hand them to the CDP path's own numbering
* + anchor helpers. A route that cannot read the page at all still returns a
* URL+title report marked degraded — an @ object with no elements beats a 409.
*/
function makeFallbackTabReport(ctx, cfg) {
	return async (input) => {
		const { effective } = effectiveChannel(cfg);
		if (runtimeOfLink(effective?.link)?.channel.egoRuntime === false) {
			const cli = resolveTabbitCli((effective?.link)?.cliPath);
			if (!cli.found) throw codedError("cli-not-found", `tabbit-cli not found: ${cli.error}`);
			const tabId = Number(input.targetId);
			const { receipt } = await runTabbitSnippet$1(ctx.subprocess, buildTabbitAxSnippet(), {
				cliPath: cli.cliPath,
				taskName: _tabbitLastTaskName || "dsh-browser-cdp",
				requestId: `anchor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
				timeoutMs: 12e4,
				...Number.isFinite(tabId) && tabId > 0 ? { tabId } : {}
			});
			if (!receipt.ok) return composeFallbackReport({
				route: "tabbit-cli",
				targetId: input.targetId,
				degraded: "tabbit-cli",
				snapshot: {
					url: input.urlHint,
					title: input.titleHint,
					targetId: input.targetId,
					nodes: []
				}
			});
			const data = receipt.data || {};
			const snapshot$1 = {
				url: str(data.url, input.urlHint),
				title: str(data.title, input.titleHint),
				targetId: input.targetId,
				nodes: Array.isArray(data.nodes) ? data.nodes : []
			};
			return composeFallbackReport({
				route: "tabbit-cli",
				targetId: input.targetId,
				snapshot: snapshot$1
			});
		}
		if (runtimeOfLink(effective?.link)?.channel.frames === "ego-cli-poll") {
			const space = resolveCliPanelSpace(cfg);
			if (space === null) throw codedError("attach-not-ready", "no agent browser space yet — open a page with a bcdp_* tool first");
			const result = await withEgoLock(() => runEgoScript(ctx.subprocess, buildEgoAxScript(j(space)), {}, cfg));
			const parsed = parseAxSentinel(mergeCliOutput({
				stdout: result.stdout ?? "",
				stderr: result.stderr ?? ""
			}));
			if (parsed === null || parsed.ok !== true) return composeFallbackReport({
				route: "ego-cli",
				targetId: input.targetId,
				degraded: "ego-cli",
				snapshot: {
					url: input.urlHint,
					title: input.titleHint,
					targetId: input.targetId,
					nodes: []
				}
			});
			return composeFallbackReport({
				route: "ego-cli",
				targetId: input.targetId,
				snapshot: {
					url: parsed.url ?? input.urlHint,
					title: parsed.title ?? input.titleHint,
					targetId: parsed.targetId || input.targetId,
					nodes: parsed.nodes ?? []
				}
			});
		}
		throw codedError("attach-not-ready", "no live CDP attach and no CLI fallback for this link kind");
	};
}
async function spawnCliFrameCapture(subprocess, cfg, space) {
	space = resolveCliPanelSpace(cfg, space);
	if (space === null) return "";
	const { effective, attach } = effectiveChannel(cfg);
	const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH);
	const script = buildFrameScript(j(space), { all: getCliTrackAll(cfg.tabTracking === "all") });
	try {
		const handle = subprocess.spawn({
			argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ""),
			cwd: process.cwd(),
			env: resolveEgoEnv(cfg),
			stdio: {
				stdin: { data: script },
				stdout: {
					maxBytes: CLI_FRAME_MAX_BYTES,
					spill: { maxBytes: CLI_FRAME_MAX_BYTES }
				},
				stderr: {
					maxBytes: CLI_FRAME_MAX_BYTES,
					spill: { maxBytes: CLI_FRAME_MAX_BYTES }
				}
			},
			graceMs: cfg.graceMs
		});
		const outcome = await handle.done;
		const stdout = readAll(handle.collected.stdout);
		const stderr = readAll(handle.collected.stderr);
		const merged = mergeCliOutput({
			stdout,
			stderr
		});
		lastCliFrameDiag = {
			at: Date.now(),
			exitCode: typeof outcome.exitCode === "number" ? outcome.exitCode : null,
			stdoutLen: stdout.length,
			hasSentinel: merged.includes(FRAME_SENTINEL),
			stderrTail: stderr.slice(-300)
		};
		return merged;
	} catch {
		return "";
	}
}
/** How much raw stdout a tool may hand back when a script emitted no JSON. */
const TOOL_RAW_STDOUT_MAX = 4e3;
/**
* The payload a bcdp_* tool returns for a successful run.
*
* Dropping `undefined` straight into the tool result would show the model an
* empty outcome for a script that actually ran, so fall back to the (bounded)
* raw stdout plus a note naming the reason. Structured tools always emit a
* sentinel payload and never take this branch.
*/
/**
* Every bcdp_* result says who held the page when it ran (task_36).
*
* ADDITIVE ONLY: the payload's own keys are never renamed, dropped or reordered -- two new keys ride on
* top. `owner` is the lease owner at call time (`agent` | `human` | `none`), `lastHumanAt` the last moment
* a person held it (0 = never since this process started). A non-object payload is returned untouched:
* wrapping a string would change a shape callers already parse, and inventing fields there would be a lie
* about a result that has no place to put them.
*/
function withHandoffFields(note, value, lease = panelLease) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
	const state$1 = lease.status();
	const out = {
		...value,
		owner: state$1.owner,
		lastHumanAt: state$1.lastHumanAt ?? 0
	};
	if (note !== null) out.handoffNote = note;
	return out;
}
function toolPayload(result) {
	if (result.value !== void 0) return result.value;
	return {
		ok: true,
		stdout: (result.stdout ?? "").trim().slice(0, TOOL_RAW_STDOUT_MAX),
		note: "no JSON payload on stdout; raw output returned"
	};
}
/** JS snippet that pins an action tool to one task space. */
const useSpace = (name$1) => `const task = await taskSpaces.useOrCreate(${j(name$1)})\n`;
/** Viewport applied by `ensureRealTab()` for the current buildScript call. */
let pendingViewport;
const viewportPrelude = (spec) => {
	const width = Math.round(spec.viewportWidth ?? 0);
	const height = Math.round(spec.viewportHeight ?? 0);
	if (!(width > 0) || !(height > 0)) return "";
	return `if (__real) { try { await cdp('Emulation.setDeviceMetricsOverride', { width: ${width}, height: ${height}, deviceScaleFactor: ${spec.deviceScaleFactor !== void 0 && spec.deviceScaleFactor > 0 ? spec.deviceScaleFactor : 1}, mobile: false }) } catch {} }\n`;
};
const ensureRealTab = () => "let __tabs = []\ntry { __tabs = await browser.listTabs() } catch (__e) { if (!/Not allowed|Managed Pages/i.test(String(__e?.message ?? __e))) throw __e }\nif (!Array.isArray(__tabs)) __tabs = []\nif (__tabs.length === 0) {\n  if (typeof browser.newTab === 'function') await browser.newTab('about:blank')\n  else await browser.openOrReuseTab('about:blank', { wait: false })\n  __tabs = await browser.listTabs()\n}\nconst __blank = (u) => /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(String(u || ''))\nconst __real = __tabs.find(t => t.active === true && !__blank(t.url))\n  ?? __tabs.find(t => !__blank(t.url))\n  ?? __tabs.find(t => t.active === true)\n  ?? __tabs[0]\nif (__real && __real.active !== true) await browser.switchTab(__real.targetId)\n" + (pendingViewport !== void 0 ? viewportPrelude(pendingViewport) : "");
/**
* G — a raw heredoc (`bcdp_script` with verbatim:true) that touches `page.*` without
* first selecting a task space dies with the runtime's "no active tab to attach
* session". Structured bcdp_* tools never hit this because each wraps its body
* in `useSpace(...)` + `ensureRealTab()`; a hand-written heredoc has no such
* preamble. Detect the signature and append a one-line how-to-fix, so the error
* names the escape (call `taskSpaces.useOrCreate(name)` first) instead of
* leaving the model to rediscover it.
* @internal exported for tests
*/
const ATTACH_SESSION_HINT = "hint: call `await taskSpaces.useOrCreate(name)` (and `browser.switchTab(...)` if the space has no real tab) before using page.* in a raw heredoc — structured bcdp_* tools do this for you.";
function attachSessionHint(errorText$1) {
	const t = errorText$1 ?? "";
	if (!/no active tab to attach session/.test(t)) return t;
	return t.includes(ATTACH_SESSION_HINT) ? t : `${t}\n${ATTACH_SESSION_HINT}`;
}
function renderText(_args, value) {
	const v = value;
	if (v !== null && typeof v === "object" && v.ok === true && typeof v.text === "string") return [{
		type: "text",
		text: v.text
	}];
	return [{
		type: "text",
		text: JSON.stringify(value, null, 2)
	}];
}
const commonOutputSchema = {
	type: "object",
	additionalProperties: true,
	properties: {
		ok: {
			type: "boolean",
			required: true
		},
		snapId: { type: "string" },
		refCount: { type: "integer" },
		truncated: { type: "boolean" },
		truncatedReason: { type: "string" },
		total: { type: "integer" },
		delta: {
			type: "object",
			additionalProperties: true
		},
		deltaMissing: { type: "string" },
		owner: { type: "string" },
		lastHumanAt: { type: "integer" },
		handoffNote: { type: "string" }
	}
};
/**
* The calling session id — the scope the client's sidebar auto-open binds to.
* Read structurally (`exec.agent` is typed `unknown` in this plugin's own
* seam); a call with no initiating agent simply leaves the open unscoped.
*/
/**
* Move the operation focus to whatever tab the tool just reported.
*
* #15 — a session id scopes the write into that session's focus slot; a call
* with no session (operator paths, old clients) keeps the global store. The
* global write stays best-effort exactly as before.
*
* The same session id also rides on the focus EVENT (M6): this function is the
* only place that holds a targetId and its sessionId at the same time, so it is
* the only place that can pair them for the panel's "who is driving" line.
*/
function noteToolFocus(value, sessionId) {
	const targetId = focusIdFrom(value);
	if (targetId === null) return;
	const sid = typeof sessionId === "string" ? sessionId.trim() : "";
	if (sid !== "") sessionFocusStores.for(sid).set(targetId, "agent");
	pushFocus(targetId, "agent", sid === "" ? void 0 : sid).catch(() => null);
}
function callingSessionId(exec) {
	const id = (exec?.agent)?.session?.id;
	return typeof id === "string" && id !== "" ? id : void 0;
}
/**
* Tabbit tab inventory cache (module-level, written by 3s poller, read by tool handlers).
* @internal
*/
const _tabbitTabCache = {
	tabs: [],
	total: 0,
	complete: false,
	updatedAt: 0
};
/**
* Which browser WINDOW the panel shows.
*
* Tabbit reports every tab of every window. Two windows that happen to hold the
* same two pages then look like DUPLICATED tabs in the strip (“全模式双重” bug).
* The agent works in one window, so the strip follows that window: the one
* holding the tab the agent last drove, else the browser's focused window.
* 0 = unscoped (fall back to every tab).
*/
let _tabbitWindowId = 0;
/**
* Task name the PANEL owns when no tool call has established one.
*
* Screenshots used to be gated on the conversation: no `bcdp_*` → no task →
* `no-owner` → empty frame forever. The panel now adopts this name as soon as
* somebody watches it, and tool calls reuse whatever owner already exists — so
* frames and tools still share exactly one tabbit task.
*/
const TABBIT_PANEL_TASK = "dsh-panel";
/** Upper bound on pages one task may own; each extra page slows every call. */
const TABBIT_MAX_OWNED_PAGES = 2;
/** How long the close guard may stay armed. A tabbit snippet that never resolves
* must not stall the frame poller forever; 15 s is comfortably past the measured
* fast path (~560 ms) and the claim-release path (~47 ms + close). */
const CLOSE_INFLIGHT_MAX_MS = 15e3;
/** Last close attempt, echoed in the stats snapshot: the panel's × is verified by
* INVENTORY, not by the receipt status (page.close() kills the receipt). */
let lastClose = null;
/** A close is in flight: the poller must yield the executor or the receipt queues. */
let _closeInFlight = false;
/** On-demand capture single-flight (see captureTabbitTab). */
let _tabbitShotInFlight = false;
/**
* tabId → task that OWNS it, refreshed from `diagnose`.
*
* Ownership is per task and `--tab` must run as the owner: a tab owned by
* `dsh-panel` answers `TAB_OWNERSHIP_CONFLICT` to any other task, which is why
* both close AND capture failed while the panel task held every tab. Cached for a
* few seconds because `diagnose` is a process spawn and the tick runs every 3 s.
*/
let _tabbitOwnerCache = {
	at: 0,
	owners: /* @__PURE__ */ new Map()
};
/**
* Which task owns `tabId`, cached for 20 s.
*
* `--tab` must run as the owner or tabbit answers `TAB_OWNERSHIP_CONFLICT` — the
* single reason both the panel's × and its per-tab capture silently died while
* `dsh-panel` held every tab.
*/
async function tabbitOwnerOf(ctx, cliPath, tabId) {
	const now = Date.now();
	if (now - _tabbitOwnerCache.at > 2e4) try {
		const diag = await tabbitDiagnose(ctx.subprocess, cliPath);
		const owners = /* @__PURE__ */ new Map();
		for (const task of parseTabbitTasks(diag.raw)) for (const id of task.ownedTabIds) owners.set(id, task.taskName);
		_tabbitOwnerCache = {
			at: now,
			owners
		};
	} catch {
		_tabbitOwnerCache = {
			at: now,
			owners: _tabbitOwnerCache.owners
		};
	}
	return _tabbitOwnerCache.owners.get(tabId) ?? "";
}
/**
* Keep the panel task's ownership at ONE page.
*
* Every `nodejs --tab <id>` ADDS the tab to the task's owned set, and tabbit waits
* for ALL owned pages to attach before running the snippet. A panel that captured
* its way through nine tabs therefore hit `PAGE_ATTACHMENT_TIMEOUT` after 30 s on
* every single call — measured: "Timed out waiting for 9 owned Playwright Pages".
* `finish` (keep) releases them without closing anything, so the next capture
* re-acquires exactly the tab it needs (108 ms in the same test).
*/
async function releaseOverOwnedPanelTask(ctx, cliPath) {
	if (_tabbitLastTaskName !== TABBIT_PANEL_TASK) return;
	if ([..._tabbitOwnerCache.owners.values()].filter((name$1) => name$1 === TABBIT_PANEL_TASK).length <= TABBIT_MAX_OWNED_PAGES) return;
	await tabbitFinishTask(ctx.subprocess, cliPath, TABBIT_PANEL_TASK, false).catch(() => void 0);
	_tabbitOwnerCache = {
		at: 0,
		owners: /* @__PURE__ */ new Map()
	};
}
/** When the last panel watcher disappeared (0 = someone is watching). */
let _tabbitWatcherGoneAt = 0;
/**
* The last tab ID the agent actively operated on (set by navigate/acquire).
* The frame poller uses this to screenshot the correct page.
* @internal
*/
let _tabbitLastActiveTabId = null;
/**
* The task name used by the last tool call (frame poller must reuse it to access owned tabs).
* @internal
*/
let _tabbitLastTaskName = "";
/**
* Tabbit backend dispatcher: when the active link is tabbit-cli, route the tool
* call through tabbit-cli nodejs instead of the ego SDK subprocess path.
* Returns {ok, ...data} matching toolPayload contract, or null to fall through
* to the ego path (e.g. non-tabbit links, unsupported tools).
*/
/**
* The per-task receipt budget (measured: 1024, and a full task fails EVERY
* `nodejs` run with empty stdout). Tracked locally because we create exactly
* one receipt per run; asked nowhere else because that would cost another
* subprocess. Recycled at 80% so the caller never sees the wall.
*/
const tabbitReceipts = createReceiptLedger();
/** Set inside apply() so a recycle can also drop the frame poller's local rows. */
let tabbitOnRecycle = null;
/** Tab ids and rows belong to the finished task; nothing from it survives. */
function forgetTabbitTaskState() {
	_tabbitTabCache.tabs = [];
	_tabbitTabCache.total = 0;
	_tabbitTabCache.complete = false;
	_tabbitTabCache.updatedAt = 0;
	_tabbitWindowId = 0;
	_tabbitLastActiveTabId = null;
	try {
		tabbitOnRecycle?.();
	} catch {}
}
/**
* Hand the task back (tabs retained: `finish` without `--discard`) and forget
* it. The next `nodejs` run recreates the task on demand — measured to work,
* which is what makes this a caller-invisible operation.
*/
async function recycleTabbitTask(subprocess, cliPath, taskName) {
	try {
		await tabbitFinishTask(subprocess, cliPath, taskName, false);
	} catch {
		return false;
	}
	tabbitReceipts.reset(taskName);
	tabbitReceipts.noteRecycle();
	forgetTabbitTaskState();
	return true;
}
/**
* Every tabbit run goes through here.
*
* The frame poller used to burn the whole budget on its own (one receipt every
* 3 s, ~51 min per tab), so the WATCH PANEL starved the TOOL PATH and nothing
* could heal: the CLI keeps receipts and the old code never recycled. Now the
* budget is counted, recycled before the wall, and retried once when the wall
* is already hit.
*/
async function runTabbitSnippet$1(subprocess, jsCode, opts) {
	const task = opts.taskName;
	if (tabbitReceipts.needsRecycle(task)) {
		if (await recycleTabbitTask(subprocess, opts.cliPath, task)) ctx_logTabbitRecycleHint(task, "proactive");
	}
	tabbitReceipts.note(task);
	let out = await runTabbitSnippet(subprocess, jsCode, opts);
	if (out.receipt.ok) return out;
	const empty = out.receipt.error?.code === "EMPTY_OUTPUT";
	const used = tabbitReceipts.count(task);
	if (empty && used + 1 >= TABBIT_RECYCLE_AT) {
		if (await recycleTabbitTask(subprocess, opts.cliPath, task)) {
			tabbitReceipts.note(task);
			out = await runTabbitSnippet(subprocess, jsCode, {
				...opts,
				requestId: `${opts.requestId}-r`
			});
			if (out.receipt.ok) return out;
		}
	}
	if (!empty) return out;
	return {
		...out,
		receipt: {
			...out.receipt,
			error: {
				code: "tabbit-task-stalled",
				message: `${out.receipt.error?.message ?? "no stdout"} (task receipts ${used}/${TABBIT_RECEIPT_QUOTA}; finish+recreate attempted — if this persists, close the agent page with bcdp_space op=close)`
			}
		}
	};
}
/** Logged once per recycle, through the only logger this module can reach. */
function ctx_logTabbitRecycleHint(task, why) {
	process.stderr.write(`[dsh-browser-cdp] tabbit task recycled (${why}): ${task} — receipts ${TABBIT_RECEIPT_QUOTA} budget, ${tabbitReceipts.recycles()} recycle(s)\n`);
}
/**
* The obscura channel's tool dispatcher.
*
* Only answers when the ACTIVATED link is an obscura row AND its managed serve
* has been probed ready: a not-ready serve gets ONE structured error instead of
* a spawn attempt per tool call (the probe is the only place allowed to
* launch). Returning null here would fall through to the ego path and drive the
* user's own browser — that is the exact failure mode this channel exists to
* avoid, so every other branch answers explicitly.
*/
async function tryObscuraExecute(ctx, cfg, toolName, args, _taskName) {
	const { effective, attach } = effectiveChannel(cfg);
	const link = effective?.link ?? null;
	if (link === null || link.kind !== "obscura") return null;
	if (attach.status !== "ready" || attach.endpoint === "") {
		const detail = attach.code !== "" ? `${attach.code}: ${attach.message}` : attach.message;
		return {
			ok: false,
			backend: "obscura",
			text: `obscura is the activated backend but its managed serve is not ready (${detail === "" ? "no probe result yet" : detail}). Pull bcdp_status with refresh:true to re-probe, or open bcdp_doctor for the resolved servePath.`
		};
	}
	return executeObscuraTool(obscuraSessionFor(attach.endpoint, attach.wsUrl), toolName, args, {
		storageDir: link.storageDir,
		servePath: link.servePath
	});
}
async function tryTabbitExecute(ctx, cfg, toolName, args, taskName) {
	const { effective } = effectiveChannel(cfg);
	if (!effective || runtimeOfLink(effective.link)?.channel.egoRuntime !== false) return null;
	const cli = resolveTabbitCli(effective.link.cliPath);
	if (!cli.found) return {
		ok: false,
		text: `tabbit-cli not found: ${cli.error}`
	};
	const sub = ctx.subprocess;
	if (toolName !== "bcdp_status") _tabbitLastTaskName = taskName;
	const reqId = `${toolName}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
	const trackRun = (receipt) => {
		const ids = receipt.tabIds;
		if (ids && ids.length > 0) _tabbitLastActiveTabId = ids[ids.length - 1];
	};
	switch (toolName) {
		case "bcdp_status": {
			const diag = await tabbitDiagnose(sub, cli.cliPath);
			return {
				ok: diag.reachable,
				available: diag.reachable,
				backend: "tabbit-cli",
				raw: diag.raw.slice(0, 500),
				path: cli.cliPath
			};
		}
		case "bcdp_help": return {
			ok: true,
			text: [
				`Tabbit backend active (${cli.cliPath}).`,
				`Supported tools (${TABBIT_CLI_SUPPORTED.length}): ${TABBIT_CLI_SUPPORTED.join(", ")}.`,
				"Not available on this backend (sealed from the tool list): bcdp_cdp, bcdp_key, bcdp_scroll, hover/select/check/drag, bcdp_wait, upload/download/dialog, captcha/auth/login_import, bcdp_jev_*.",
				"Fallback: bcdp_js for a single expression (e.g. window.scrollBy(0,600)), bcdp_script for multi-step work.",
				"Unsupported tools return errors (no ego fallback)."
			].join("\n"),
			backend: "tabbit-cli"
		};
		case "bcdp_doctor": {
			const diag = await tabbitDiagnose(sub, cli.cliPath);
			return {
				ok: true,
				text: `backend: tabbit-cli\ncliPath: ${cli.cliPath}\nreachable: ${diag.reachable}\nraw: ${diag.raw.slice(0, 300)}`,
				backend: "tabbit-cli"
			};
		}
		case "bcdp_space": {
			const op = str(args.op, "open");
			if (op === "open") return {
				ok: true,
				...await tabbitCreateTask(sub, cli.cliPath, taskName),
				backend: "tabbit-cli"
			};
			if (op === "close") {
				await tabbitFinishTask(sub, cli.cliPath, taskName, Boolean(args.discard));
				return {
					ok: true,
					released: true,
					backend: "tabbit-cli"
				};
			}
			if (op === "list") {
				const diag = await tabbitDiagnose(sub, cli.cliPath);
				return {
					ok: diag.reachable,
					raw: diag.raw,
					backend: "tabbit-cli"
				};
			}
			return {
				ok: false,
				text: `bcdp_space: unsupported op=${op} on tabbit backend`
			};
		}
		case "bcdp_tab": {
			const op = str(args.op, "list");
			if (op === "list") {
				if (Date.now() - _tabbitTabCache.updatedAt < 5e3 && _tabbitTabCache.tabs.length > 0) return {
					ok: true,
					tabs: _tabbitTabCache.tabs,
					total: _tabbitTabCache.total,
					complete: _tabbitTabCache.complete,
					cached: true,
					backend: "tabbit-cli"
				};
				const stateArg = str(args.state, "");
				return {
					ok: true,
					...await tabbitListTabs(sub, cli.cliPath, taskName, stateArg || void 0),
					backend: "tabbit-cli"
				};
			}
			return {
				ok: false,
				text: `bcdp_tab: op=${op} not yet supported on tabbit backend`
			};
		}
		case "bcdp_navigate": {
			const url = str(args.url, "");
			if (url === "") return {
				ok: false,
				text: "bcdp_navigate: url is required"
			};
			const js$2 = buildNavigateSnippet(url, str(args.waitUntil, "domcontentloaded"));
			const navTabId = typeof args.tab === "number" ? args.tab : void 0;
			const { receipt } = await runTabbitSnippet$1(sub, js$2, {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId,
				timeoutMs: 12e4,
				tabId: navTabId
			});
			if (receipt.ok) {
				if (navTabId) _tabbitLastActiveTabId = navTabId;
				trackRun(receipt);
				return {
					ok: true,
					...receipt.data,
					backend: "tabbit-playwright"
				};
			}
			if (receipt.status === "queued" || receipt.status === "running") {
				const final = await pollTabbitPending(sub, {
					cliPath: cli.cliPath,
					taskName,
					requestId: reqId
				});
				if (final.ok) {
					trackRun(final);
					return {
						ok: true,
						...final.data,
						backend: "tabbit-playwright"
					};
				}
				return {
					ok: false,
					text: `navigate pending then ${final.status}: ${final.error?.message ?? ""}`
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "navigation failed"
			};
		}
		case "bcdp_snapshot": {
			const requested = typeof args.maxChars === "number" ? args.maxChars : 8e3;
			const maxChars = Math.min(2e4, Math.max(256, Math.trunc(requested)));
			const { receipt } = await runTabbitSnippet$1(sub, buildObserveSnippet(maxChars), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId
			});
			if (receipt.ok) {
				trackRun(receipt);
				const d = receipt.data;
				return {
					ok: true,
					text: typeof d?.snapshot === "string" ? d.snapshot : "",
					...d?.truncated === true ? { truncated: true } : {},
					...maxChars !== requested ? { maxCharsUsed: maxChars } : {},
					...receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {},
					format: "plaintext",
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "observe failed"
			};
		}
		case "bcdp_click": {
			const selector = str(args.selector, str(args.loc, ""));
			const plan = translateLocator(selector);
			if (!plan) return {
				ok: false,
				text: `bcdp_click: cannot resolve selector "${selector}" on the tabbit backend (use loc=role:…, loc=css:…, loc=href:…, or a snapshot ref like @e3)`
			};
			const { receipt } = await runTabbitSnippet$1(sub, buildClickSnippet(plan), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId
			});
			if (receipt.ok) {
				trackRun(receipt);
				return {
					ok: true,
					...receipt.data,
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "click failed"
			};
		}
		case "bcdp_fill": {
			const selector = str(args.selector, str(args.loc, ""));
			const value = str(args.text, str(args.value, ""));
			const plan = translateLocator(selector);
			if (!plan) return {
				ok: false,
				text: `bcdp_fill: cannot resolve selector "${selector}" on the tabbit backend (use loc=role:…, loc=css:…, loc=href:…, or a snapshot ref like @e3)`
			};
			const { receipt } = await runTabbitSnippet$1(sub, buildFillSnippet(plan, value), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId
			});
			if (receipt.ok) {
				trackRun(receipt);
				return {
					ok: true,
					...receipt.data,
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "fill failed"
			};
		}
		case "bcdp_screenshot": {
			const requested = str(args.path, "");
			const { receipt } = await runTabbitSnippet$1(sub, buildScreenshotSnippet(requested !== "" ? requested : join(tmpdir(), `dsh-browser-cdp-shot-${Date.now()}.png`)), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId,
				timeoutMs: 12e4
			});
			if (receipt.ok) {
				trackRun(receipt);
				const d = receipt.data;
				if (d?.skipped !== void 0) return {
					ok: false,
					text: `bcdp_screenshot: capture did not complete (${d.skipped}${d.error ? `: ${d.error}` : ""}) on ${d.url ?? "unknown page"}. The page may still be loading or the renderer is not producing frames.`
				};
				if (typeof d?.path !== "string") return {
					ok: false,
					text: `bcdp_screenshot: receipt carried no path (status=${receipt.status}, data=${JSON.stringify(d ?? null).slice(0, 160)})`
				};
				let base64;
				try {
					base64 = readFileSync(d.path).toString("base64");
				} catch (err$1) {
					return {
						ok: false,
						text: `bcdp_screenshot: cannot read ${d.path}: ${String(err$1?.message ?? err$1)}`
					};
				}
				return {
					ok: true,
					path: d.path,
					base64,
					bytes: d.bytes,
					url: d.url,
					title: d.title,
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "screenshot failed"
			};
		}
		case "bcdp_js": {
			const expr = str(args.expression, "");
			if (expr === "") return {
				ok: false,
				text: "bcdp_js: expression is required",
				backend: "tabbit-playwright"
			};
			const { receipt } = await runTabbitSnippet$1(sub, buildJsSnippet(expr), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId
			});
			if (receipt.ok) {
				trackRun(receipt);
				return {
					ok: true,
					result: receipt.data?.result ?? null,
					...receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {},
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: receipt.error?.message ?? "js evaluation failed",
				backend: "tabbit-playwright"
			};
		}
		case "bcdp_http": {
			const url = str(args.url, "");
			if (url === "") return {
				ok: false,
				text: "bcdp_http: url is required",
				backend: "tabbit-playwright"
			};
			if (str(args.mode, "browser") === "server") return {
				ok: false,
				text: "bcdp_http: mode=server is unavailable on the tabbit backend (no Node-side fetch in the snippet runtime). Use mode=browser, which sends the request through page.fetch with the browser profile's cookies/CORS.",
				backend: "tabbit-playwright"
			};
			const init = { method: str(args.method, "GET").toUpperCase() };
			if (args.headers !== void 0 && typeof args.headers === "object" && args.headers !== null) init.headers = args.headers;
			if (args.body !== void 0) init.body = str(args.body, "");
			const { receipt } = await runTabbitSnippet$1(sub, buildHttpSnippet(url, init), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId
			});
			if (receipt.ok) {
				trackRun(receipt);
				return {
					ok: true,
					...receipt.data,
					backend: "tabbit-playwright"
				};
			}
			return {
				ok: false,
				text: friendlyTabbitFetchError(receipt.error?.message ?? "http request failed"),
				backend: "tabbit-playwright"
			};
		}
		case "bcdp_script": {
			const script = str(args.script, "");
			if (script === "") return {
				ok: false,
				text: "bcdp_script: script is required",
				backend: "tabbit-playwright"
			};
			if (args.verbatim === true) return {
				ok: false,
				text: "bcdp_script: verbatim:true is ego-only (it promises a bare ego heredoc with no preamble). Drop verbatim, or switch to an ego-cli/CDP link.",
				backend: "tabbit-playwright"
			};
			const timeoutMs = typeof args.timeoutMs === "number" ? args.timeoutMs : 12e4;
			const { receipt } = await runTabbitSnippet$1(sub, buildScriptSnippet(script), {
				cliPath: cli.cliPath,
				taskName,
				requestId: reqId,
				timeoutMs
			});
			if (receipt.ok) {
				trackRun(receipt);
				const d = receipt.data;
				if (typeof d?.error === "string" && d.error !== "") return {
					ok: false,
					stdout: d?.stdout ?? "",
					stderr: friendlyTabbitScriptError(d.error),
					output: friendlyTabbitScriptError(d.error),
					result: null,
					error: friendlyTabbitScriptError(d.error),
					backend: "tabbit-playwright"
				};
				return {
					ok: true,
					stdout: d?.stdout ?? "",
					result: d?.result ?? null,
					...receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {},
					backend: "tabbit-playwright"
				};
			}
			{
				const msg = friendlyTabbitScriptError(receipt.error?.message ?? "script failed");
				return {
					ok: false,
					stdout: "",
					stderr: msg,
					output: msg,
					result: null,
					error: msg,
					backend: "tabbit-playwright"
				};
			}
		}
		default: return {
			ok: false,
			text: `bcdp tool "${toolName}" is not supported on the tabbit-cli backend. Supported (${TABBIT_CLI_SUPPORTED.length}): ${TABBIT_CLI_SUPPORTED.join(", ")}. Fallback: bcdp_js (single expression) or bcdp_script (multi-step).`
		};
	}
}
/**
* 溢出结果只读回了一部分时的可行动提示。文案跟厂商自己的建议对齐
* （`RESULT_TOO_LARGE` 那行：return bounded data or save … to an artifact path
* and return only the path）——静默截断会退化成“模型拿残缺正文反复重试”。
*/
const TABBIT_OVERFLOW_HINT = {
	resultTruncated: true,
	hint: "result exceeded the read-back cap and was truncated; return bounded data, or save it via artifactPath() (page.fetch as:\"file\") and return only the path"
};
/**
* `page.fetch` 受页面源的 CORS / CSP 约束，跳源被拒时浏览器只给一句
* `TypeError: Failed to fetch`——不解释归因的话，模型会当成工具坏了反复重试
* （真机实测撞过：页面已导航到另一域名后再抓原域接口）。
*/
function friendlyTabbitFetchError(message) {
	if (/failed to fetch|ERR_|net::|cors|networkerror/i.test(message)) return message + " (page.fetch obeys the current page origin's CORS/CSP rules — a cross-origin URL only works when the server allows it. Either be on that origin first, use a CORS-enabled endpoint, or drive it from bcdp_script.)";
	return message;
}
/**
* Tabbit 的 snippet 运行时没有 ego SDK 全局（taskSpaces / cdp / fetch）。
* 命中这类 ReferenceError 时补一句环境差异，否则模型会误判工具坏了。
*/
function friendlyTabbitScriptError(message) {
	if (/is not defined/i.test(message) && /\b(taskSpaces|cdp|fetch)\b/.test(message)) return message + " (bcdp_script on the tabbit backend runs in the browser Playwright runtime: taskSpaces / global cdp() / fetch.browser|server do not exist there. Available: page, context, browser, pages(), usePage, tabbit, expect, assert, artifactPath, page.fetch.)";
	return message;
}
/** 受管本地浏览器是否已经起着（纯读，不 spawn）。 */
async function managedBrowserIsUp() {
	const { localBrowserInfo: localBrowserInfo$1 } = await import("./launcher-BimPnhQm.js");
	return await localBrowserInfo$1() !== null;
}
/**
* 只读 op 在「浏览器没起」时的空结果。
*
* 不 spawn、不进 heredoc：`bcdp_tab op=list` 与 `bcdp_space op=list` 的语义是
* 「看看现在有什么」，没起浏览器时正确答案是「什么都没有」+ 怎么起，而不是
* 悄悄把一个浏览器拉起来再列它自己的一个空标签页。
*/
function emptyListResultFor(name$1, args, cfg) {
	const note = notStartedMessage(cfg.localLaunchPolicy, localBrowserPower);
	const op = typeof args["op"] === "string" ? args["op"] : "";
	if (name$1.replace(/^(?:bcdp|ego)_/, "") === "tab") return {
		ok: true,
		text: `tabs: (none — the managed browser is not running)\n${note}`
	};
	if (op === "close") return {
		ok: false,
		text: `space close: the managed browser is not running, so there is nothing to close. ${note}`
	};
	return {
		ok: true,
		text: `spaces: (none — the managed browser is not running)\n${note}`
	};
}
/**
* 按需拉起受管本地浏览器（issue #14 的 on-demand 路径）。**幂等**。
*
* 三种结果：
*  - `ok:true`  —— 已经起着（复用），或刚刚起好并被探活；
*  - `ok:false` —— 本会话被 `/bcdp browser off` 关掉 / manual 策略拒绝启动，
*                  文案里带可执行命令（`notStartedMessage`）；
*  - `ok:false` —— launcher 起不来（找不到 Chrome、端口不通等），文案来自 launcher。
*
* 为什么先 `localBrowserInfo()` 再 refreshAttach：前者是纯读（端点应答且身份相符即认），
* 后者会走完整的 launch→probe 流程。已经起着的时候不该再付一次启动开销。
*/
/**
* Issue #22 M-C: port of a live agent-browser instance from `browser.json`, or
* null. Advisory only — used to append "another instance is up, you could
* attach to it" to a FAILED local launch. It never changes the route
* (worker/endpoint-authority.ts: local mode only trusts launcher.json).
*/
function liveBrowserStatePort() {
	try {
		const e = process.env;
		const isWin = process.platform === "win32";
		const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || "" : homedir());
		const stateDir = e.EGO_LINUX_STATE_DIR || (isWin ? `${e.LOCALAPPDATA || `${home}\\AppData\\Local`}\\ego-lite-linux` : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`);
		const raw = JSON.parse(readFileSync(`${stateDir}/browser.json`, "utf8"));
		return typeof raw.port === "number" && raw.port > 0 ? raw.port : null;
	} catch {
		return null;
	}
}
async function ensureManagedBrowser(ctx, cfg, options = {}) {
	if (cfg.cdpMode !== "local") return { ok: true };
	if (!options.force && (localBrowserPower === "off" || cfg.localLaunchPolicy === "manual")) return {
		ok: false,
		message: notStartedMessage(cfg.localLaunchPolicy, localBrowserPower)
	};
	const { localBrowserInfo: localBrowserInfo$1 } = await import("./launcher-BimPnhQm.js");
	if (await localBrowserInfo$1() !== null) return { ok: true };
	const attach = await refreshAttach({
		targets: cfg.links,
		activeTargetId: cfg.activeTargetId,
		mode: "local",
		timeoutMs: cfg.cdpProbeTimeoutMs,
		cache: defaultAttachCache,
		fallback: {
			enabled: cfg.allowLocalFallback === true,
			chromePath: cfg.chromePath,
			chromeArgs: cfg.chromeArgs,
			localHeadless: cfg.localHeadless,
			headlessShell: cfg.headlessShell,
			userDataDir: cfg.localUserDataDir
		},
		useLauncher: true,
		liveInstancePort: liveBrowserStatePort
	});
	if (attach.status === "ready" && attach.wsUrl !== "") {
		if (setAttachEndpoint(attach.wsUrl, attach.engine ?? "unknown")) recycleWorker("on-demand launch").catch(() => null);
		ctx.logger?.info?.("dsh-browser-cdp: on-demand launch started the managed browser");
		return { ok: true };
	}
	return {
		ok: false,
		message: `could not start the managed local browser: ${attach.code === "" ? attach.message : `${attach.code}: ${attach.message}`}`
	};
}
function defineEgoTool(ctx, cfg, opts) {
	return defineTool({
		name: opts.name,
		description: opts.description,
		parameters: opts.parameters,
		output: {
			schema: commonOutputSchema,
			render: renderText
		},
		timeoutMs: TOOL_TIMEOUT_MS,
		execute: async (args, exec) => withEgoLock(async () => {
			exec.dialogPolicy = dialogPolicyFor(opts.name, args);
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), opts.name);
			pendingViewport = cfg;
			const handoffKind = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? "cdp";
			const handoff = handoffGate(opts.name, panelLease, { enforce: handoffEnforced(handoffKind) });
			if (handoff !== null) return {
				ok: false,
				code: handoff.code,
				retry: handoff.retry,
				handoffActive: true,
				retryInMs: handoff.retryInMs,
				text: handoff.text
			};
			const handoffNote = handoffEnforced(handoffKind) ? null : handoffAdvisoryNote(opts.name, handoffKind);
			if (typeof opts.gate === "function") {
				const blocked = opts.gate(args);
				if (blocked !== null && blocked !== "") return {
					ok: false,
					text: blocked
				};
			}
			if (typeof opts.hostExecute === "function") {
				const handled = await opts.hostExecute(args, exec);
				if (handled !== void 0) return withHandoffFields(handoffNote, handled);
			}
			if (typeof opts.beforeExecute === "function") await opts.beforeExecute(args, exec);
			if (shouldLaunchOnCall(cfg.localLaunchPolicy, localBrowserPower, opts.name, args)) {
				const started = await ensureManagedBrowser(ctx, cfg);
				if (!started.ok) return {
					ok: false,
					text: started.message
				};
			} else if (cfg.cdpMode === "local" && !await managedBrowserIsUp()) return emptyListResultFor(opts.name, args, cfg);
			{
				const ownerRuntime = runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link);
				if (ownerRuntime?.exec) {
					const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? "")}`;
					return withHandoffFields(handoffNote, await ownerRuntime.exec({
						tool: opts.name,
						args,
						task: tabName
					}) ?? {
						ok: false,
						text: `the activated backend owns this channel but tool "${opts.name}" dispatch failed unexpectedly. Not falling back to ego.`
					});
				}
			}
			if (opts.tabRevive) {
				const { result: result$1, recoveredFrom } = await runWithTabRevive(ctx, cfg, exec, () => withPageOverlay(opts.name, opts.buildScript(args)));
				if (!result$1.ok) throw new Error(recoveredFrom ? `${result$1.error}\n${recoveredFrom}` : result$1.error);
				if (result$1.value && typeof result$1.value === "object") result$1.value.recoveredFrom = recoveredFrom;
				if (typeof opts.afterExecute === "function") opts.afterExecute(args, result$1.value);
				noteToolFocus(result$1.value, callingSessionId(exec));
				return toolPayload(result$1);
			}
			const result = await runWithStaleSpaceRetry(ctx, cfg, exec, () => withPageOverlay(opts.name, opts.buildScript(args)));
			if (!result.ok) throw new Error(result.error);
			if (typeof opts.afterExecute === "function") opts.afterExecute(args, result.value);
			noteToolFocus(result.value, callingSessionId(exec));
			return withHandoffFields(handoffNote, toolPayload(result));
		}),
		presentCall: () => ({
			card: "generic",
			title: opts.name,
			kind: "other",
			rawInput: null
		})
	});
}
const scopeProbe = {
	restrictType: "n/a",
	onType: "n/a",
	agentsSvc: "n/a",
	agentCount: -1,
	createdEvents: 0,
	agentHasCtx: "n/a",
	agentCtxRestrict: "n/a",
	agentCtxTools: "n/a",
	error: ""
};
/** Inspect one agent handle (host-side shape varies) and remember what we reached. */
function probeAgent(agent) {
	if (agent == null) return;
	const handle = agent;
	scopeProbe.agentHasCtx = String(handle.ctx != null);
	scopeProbe.agentCtxTools = typeof handle.ctx?.tools;
	scopeProbe.agentCtxRestrict = typeof handle.ctx?.tools?.restrict;
}
/** Install the probe once per mount: capability types + live agent enumeration + lifecycle event. */
function installScopeProbe(ctx) {
	try {
		const probeCtx = ctx;
		scopeProbe.restrictType = typeof probeCtx?.tools?.restrict;
		scopeProbe.onType = typeof probeCtx?.on;
		const agents = typeof probeCtx.get === "function" ? probeCtx.get("agents") : void 0;
		scopeProbe.agentsSvc = agents == null ? "absent" : "present";
		if (agents != null) {
			const list = typeof agents.roots === "function" ? agents.roots() : typeof agents.list === "function" ? agents.list() : [];
			scopeProbe.agentCount = Array.isArray(list) ? list.length : -2;
			probeAgent(Array.isArray(list) ? list[0] : void 0);
		}
		if (scopeProbe.onType === "function") {
			const off = probeCtx.on?.("agent/created", (payload) => {
				scopeProbe.createdEvents += 1;
				probeAgent(payload?.agent ?? payload);
			});
			ctx.effect?.(() => typeof off === "function" ? off : () => void 0);
		}
	} catch (err$1) {
		scopeProbe.error = err$1 instanceof Error ? err$1.message.slice(0, 120) : String(err$1).slice(0, 120);
	}
}
/** One-line render for the doctor report. */
function scopeProbeLine() {
	return `scope probe: tools.restrict=${scopeProbe.restrictType} ctx.on=${scopeProbe.onType} agentsSvc=${scopeProbe.agentsSvc} agentCount=${scopeProbe.agentCount} agentCreatedEvents=${scopeProbe.createdEvents} agentHasCtx=${scopeProbe.agentHasCtx} agent.ctx.tools=${scopeProbe.agentCtxTools} agent.ctx.tools.restrict=${scopeProbe.agentCtxRestrict}` + (scopeProbe.error !== "" ? ` error=${scopeProbe.error}` : "");
}
function apply(ctx, config = {}) {
	installScopeProbe(ctx);
	let installHttpSurface = null;
	const pendingHttpCtx = [];
	try {
		ctx.inject?.(["webServer"], (wctx) => {
			if (installHttpSurface) installHttpSurface(wctx);
			else pendingHttpCtx.push(wctx);
		});
	} catch (error) {
		ctx.logger?.warn?.(`dsh-browser-cdp: webServer inject unavailable: ${error?.message ?? error}`);
	}
	const bridge = installSettingsAuto(ctx, config);
	const ffmpegManager = getSharedFfmpegInstallationManager();
	const initialFfmpegConfig = resolveConfig(bridge.source());
	ffmpegManager.check({
		configuredPath: initialFfmpegConfig.ffmpegPath,
		requestedEncoder: initialFfmpegConfig.ffmpegEncoder
	}).catch(() => {});
	const spaceTracker = createSessionSpaceTracker((sessionKey) => deriveSlotDefaultName(resolveConfig(bridge.source()), sessionKey));
	let triggerCdpRef;
	const cfg = {
		refreshAttach: () => triggerCdpRef?.() ?? Promise.resolve(false),
		egoBin: typeof config.egoBin === "string" && config.egoBin !== "" ? config.egoBin : DEFAULT_EGO_BIN,
		get configuredDefaultSpace() {
			return resolveConfig(bridge.source()).defaultSpace;
		},
		spaceTracker,
		get defaultSpace() {
			return resolveConfig(bridge.source()).defaultSpace;
		},
		get activeSpace() {
			return this.spaceTracker.current();
		},
		maxOutputBytes: config.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
		graceMs: config.graceMs ?? DEFAULT_GRACE_MS,
		get chromePath() {
			return resolveConfig(bridge.source()).chromePath;
		},
		get captureBackend() {
			return resolveConfig(bridge.source()).captureBackend;
		},
		get streamProfile() {
			return resolveConfig(bridge.source()).streamProfile;
		},
		get cdpFps() {
			return resolveConfig(bridge.source()).cdpFps;
		},
		get cdpQuality() {
			return resolveConfig(bridge.source()).cdpQuality;
		},
		get cdpMaxWidth() {
			return resolveConfig(bridge.source()).cdpMaxWidth;
		},
		get cdpBackstopIntervalMs() {
			return resolveConfig(bridge.source()).cdpBackstopIntervalMs;
		},
		get cdpBackstopScreenshot() {
			return resolveConfig(bridge.source()).cdpBackstopScreenshot;
		},
		get tabTracking() {
			return resolveConfig(bridge.source()).tabTracking;
		},
		get multiSessionWatch() {
			return resolveConfig(bridge.source()).multiSessionWatch;
		},
		get viewportWidth() {
			return resolveConfig(bridge.source()).viewportWidth;
		},
		get viewportHeight() {
			return resolveConfig(bridge.source()).viewportHeight;
		},
		get deviceScaleFactor() {
			return resolveConfig(bridge.source()).deviceScaleFactor;
		},
		get ffmpegFps() {
			return resolveConfig(bridge.source()).ffmpegFps;
		},
		get ffmpegMaxWidth() {
			return resolveConfig(bridge.source()).ffmpegMaxWidth;
		},
		get ffmpegBitrateKbps() {
			return resolveConfig(bridge.source()).ffmpegBitrateKbps;
		},
		get ffmpegEncoder() {
			return resolveConfig(bridge.source()).ffmpegEncoder;
		},
		get ffmpegPath() {
			return resolveConfig(bridge.source()).ffmpegPath;
		},
		get githubMirror() {
			return resolveConfig(bridge.source()).githubMirror;
		},
		get runtimeArgs() {
			return resolveConfig(bridge.source()).runtimeArgs;
		},
		get chromeArgs() {
			return resolveConfig(bridge.source()).chromeArgs;
		},
		get browserProxy() {
			return resolveConfig(bridge.source()).browserProxy;
		},
		get proxyGroup() {
			return resolveConfig(bridge.source()).proxyGroup;
		},
		get proxyMode() {
			return resolveConfig(bridge.source()).proxyMode;
		},
		get proxyProbeTimeoutMs() {
			return resolveConfig(bridge.source()).proxyProbeTimeoutMs;
		},
		get isolateSpaces() {
			return resolveConfig(bridge.source()).isolateSpaces;
		},
		get idleTimeoutMin() {
			return resolveConfig(bridge.source()).idleTimeoutMin;
		},
		get toolInjection() {
			return resolveConfig(bridge.source()).toolInjection;
		},
		get toolBrowse() {
			return resolveConfig(bridge.source()).toolBrowse;
		},
		get toolExtended() {
			return resolveConfig(bridge.source()).toolExtended;
		},
		get toolEscape() {
			return resolveConfig(bridge.source()).toolEscape;
		},
		get toolJudge() {
			return resolveConfig(bridge.source()).toolJudge;
		},
		get sessionScopedPulse() {
			return resolveConfig(bridge.source()).sessionScopedPulse;
		},
		get subagentAllow() {
			return resolveConfig(bridge.source()).subagentAllow;
		},
		get links() {
			return resolveConfig(bridge.source()).links;
		},
		get droppedEgoCli() {
			const raw = bridge.source();
			return sanitizeLinks(raw.links ?? raw.cdpTargets).droppedEgoCli;
		},
		get egoArgvPrefix() {
			const { effective, attach } = effectiveChannel(this);
			return selectEgoArgvPrefix(effective?.link, attach, this.egoBin);
		},
		get activeTargetId() {
			return resolveConfig(bridge.source()).activeTargetId;
		},
		get activeTargetIdHeaded() {
			return resolveConfig(bridge.source()).activeTargetIdHeaded;
		},
		get activeTargetIdHeadless() {
			return resolveConfig(bridge.source()).activeTargetIdHeadless;
		},
		get activationSource() {
			return resolveConfig(bridge.source()).activationSource;
		},
		get cdpMode() {
			return resolveConfig(bridge.source()).cdpMode;
		},
		get cdpProbeTimeoutMs() {
			return resolveConfig(bridge.source()).cdpProbeTimeoutMs;
		},
		get cursorHud() {
			return resolveConfig(bridge.source()).cursorHud;
		},
		get cursorName() {
			return resolveConfig(bridge.source()).cursorName;
		},
		get allowLocalFallback() {
			return resolveConfig(bridge.source()).allowLocalFallback;
		},
		get legacyEgoToolNames() {
			return resolveConfig(bridge.source()).legacyEgoToolNames;
		},
		get localHeadless() {
			return resolveConfig(bridge.source()).localHeadless;
		},
		get headlessMode() {
			return resolveConfig(bridge.source()).headlessMode;
		},
		get autoHeadedOnHuman() {
			return resolveConfig(bridge.source()).autoHeadedOnHuman;
		},
		get headlessShell() {
			return resolveConfig(bridge.source()).headlessShell;
		},
		get localLaunchPolicy() {
			return resolveConfig(bridge.source()).localLaunchPolicy;
		},
		get prewarmFirst() {
			return resolveConfig(bridge.source()).prewarmFirst;
		},
		get mockKeychain() {
			return resolveConfig(bridge.source()).mockKeychain;
		},
		get remoteEnabled() {
			return resolveConfig(bridge.source()).remoteEnabled;
		},
		get localUserDataDir() {
			return resolveConfig(bridge.source()).localUserDataDir;
		},
		get lightpandaArgs() {
			return resolveConfig(bridge.source()).lightpandaArgs;
		},
		get obscuraArgs() {
			return resolveConfig(bridge.source()).obscuraArgs;
		},
		get obscuraFontDir() {
			return resolveConfig(bridge.source()).obscuraFontDir;
		},
		get moliArgs() {
			return resolveConfig(bridge.source()).moliArgs;
		},
		get moliLayout() {
			return resolveConfig(bridge.source()).moliLayout;
		},
		get allowProbeColdStart() {
			return resolveConfig(bridge.source()).allowProbeColdStart;
		},
		get cliFramePollEnabled() {
			return resolveConfig(bridge.source()).cliFramePollEnabled;
		},
		get jevUrl() {
			return judgeSettingsOf(resolveConfig(bridge.source())).jevUrl;
		},
		get jevKey() {
			return judgeSettingsOf(resolveConfig(bridge.source())).jevKey;
		},
		get jevModel() {
			return judgeSettingsOf(resolveConfig(bridge.source())).jevModel;
		},
		get layaUrl() {
			return judgeSettingsOf(resolveConfig(bridge.source())).layaUrl;
		},
		get layaKey() {
			return judgeSettingsOf(resolveConfig(bridge.source())).layaKey;
		},
		get layaModel() {
			return judgeSettingsOf(resolveConfig(bridge.source())).layaModel;
		},
		get judgePrefer() {
			return judgeSettingsOf(resolveConfig(bridge.source())).prefer;
		},
		get jevChunkSize() {
			return judgeSettingsOf(resolveConfig(bridge.source())).chunkSize;
		},
		get jevMaxImageBytes() {
			return judgeSettingsOf(resolveConfig(bridge.source())).maxImageBytes;
		},
		get jevHistoryLimit() {
			return judgeSettingsOf(resolveConfig(bridge.source())).historyLimit;
		},
		get jevArchiveImage() {
			return judgeSettingsOf(resolveConfig(bridge.source())).archiveImage;
		},
		get jevEvaluate() {
			return judgeSettingsOf(resolveConfig(bridge.source())).evaluate;
		},
		get jevStepBudget() {
			return judgeSettingsOf(resolveConfig(bridge.source())).stepBudget;
		},
		get jevWallMs() {
			return judgeSettingsOf(resolveConfig(bridge.source())).wallMs;
		}
	};
	const gateState = createGateState();
	const toolHandles = /* @__PURE__ */ new Map();
	/**
	* 宿主能力探测。判不出 = 退化到实例级（全部注册、不按会话收窄）并**明确
	* warn** + doctor 行，绝不静默——when 是 0.2.2 线才有的注册选项。
	*/
	const hostWhen = hostSupportsWhen(ctx.tools);
	const hostScoped = !hostWhen && hostScopedRegistries(ctx.tools);
	if (!hostWhen && !hostScoped) ctx.logger?.warn?.("dsh-browser-cdp: host does not support tools.register(def,{when}) — per-session tool gating unavailable; every bcdp_* tool stays registered for every agent (instance level). Hosts on the 0.2.2+ line support it; nothing else changes.");
	/** 某会话深度下的分级策略快照（每次重读 volatile 活引用）。 */
	const tierPolicyAt = (sessionDepth) => ({
		injection: cfg.toolInjection,
		toolBrowse: cfg.toolBrowse,
		toolExtended: cfg.toolExtended,
		toolEscape: cfg.toolEscape,
		toolJudge: cfg.toolJudge,
		judgeConfigured: judgeConfigured({
			jevKey: cfg.jevKey,
			layaKey: cfg.layaKey
		}),
		backendKind: backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind),
		sessionDepth
	});
	/** 与 agent 无关的那部分判定事实（分级开关 + kind 可翻译性 + 评审配置）。 */
	const gatePolicy = () => {
		const base = tierPolicyAt(0);
		return {
			injection: base.injection,
			subagentAllow: cfg.subagentAllow ?? [],
			judgeConfigured: base.judgeConfigured,
			tierOpen: (tool) => tierOpen(tierOfTool(tool), base),
			kindSupports: (tool) => kindSupportsTool(tool, base.backendKind ?? "none")
		};
	};
	/** 宿主的 when 谓词工厂；不支持 when 的宿主返回 undefined（注册时不传第二参）。 */
	const whenFor = (name$1) => hostWhen ? (c) => gateAllows(c?.agent, name$1, gateState, gatePolicy()) : void 0;
	/**
	* 某深度下该 agent 应当看见的工具名（registered-registry 路径的唯一真值）：
	* core 级恒在 + 该深度下的分级开关。**永不含空集**——`bcdp_help` 是「把 37 个
	* 工具拖回上下文」的唯一开关，收窄到空等于把门反锁在门后。
	* 名字按 toolHandles 的插入序去重（别名 ego_* 与本体并存时各算一项）。
	*/
	const namesFor = (depth) => namesAtDepth(toolHandles.keys(), depth, gatePolicy());
	/** 取宿主 `agents` 服务；未 inject 时读属性会抛，交给 safeAgents 兜住（见 toolSink.ts）。 */
	const agentsOf = () => safeAgents(ctx);
	/**
	* 注册面分派（A when / B registry / C legacy）。判据与失败方向都在
	* src/toolSink.ts；这里只注入 namesFor，避免 sink 反向依赖本文件。
	*/
	const sink = createToolSink(ctx, hostWhen, namesFor);
	/**
	* 一次活动脉冲：只推进**该会话**的解锁深度。没有 sessionId 的调用（全局 / 后台）
	* 不改变任何会话的深度——否则一次全局调用会把所有人一起解锁。
	*/
	/**
	* P1-E (T14) — 暖实例。发射后不管：`trigger` 同步返回、spawn 在后台跑，
	* 首业务调用永远不 await 它（预热带锁比不预热更糟）。失败原因只进日志，
	* `bcdp_status` / `/bcdp status` 只读状态字段。
	*/
	const prewarm = createPrewarmer({
		isUp: () => managedBrowserIsUp(),
		start: () => ensureManagedBrowser(ctx, cfg, { force: true }),
		log: (line) => ctx.logger?.info?.(line)
	});
	/**
	* 当前形态下是否存在「可本地启动」的 link：用户自己的 ego-cli / tabbit 不是
	* 本地启动路径的产物（那两条 attach 的是用户的浏览器），预热跳过它们。
	*/
	const prewarmLinkAvailable = () => {
		if (cfg.cdpMode !== "local") return false;
		const effective = resolveEffectiveLinkForConfig(cfg.links, cfg);
		if (effective !== null) return runtimeOfLink(effective.link)?.ownsUserBrowser !== true;
		return cfg.allowLocalFallback === true;
	};
	const prewarmLine = () => prewarm.view().status;
	const pulseActivity = (sessionId, callingAgent) => {
		const depth = pulseSession(gateState, sessionId);
		if (depth > 0) prewarm.trigger({
			enabled: cfg.prewarmFirst && localBrowserPower !== "off",
			policy: cfg.localLaunchPolicy,
			localLinkAvailable: prewarmLinkAvailable()
		});
		if (sink.mode !== "registry") return;
		if (typeof sessionId !== "string" || sessionId === "") return;
		const agent = pulseAgent(callingAgent, sessionId, agentsOf());
		if (agent !== void 0) sink.sync(agent, namesFor(depth));
	};
	{
		const offActivity = onEgoActivity(pulseActivity);
		ctx.effect?.(() => offActivity);
	}
	/** idle 回收：逐会话清掉超时的解锁，其它会话不受影响（以前是全局清空）。 */
	const sealAfterReap = () => {
		const reaped = pruneSessions(gateState, Math.max(1, cfg.idleTimeoutMin) * 6e4);
		if (sink.mode !== "registry" || reaped.length === 0) return;
		const agents = agentsOf();
		if (agents == null) return;
		for (const sessionId of reaped) {
			const agent = agents.get?.(sessionId);
			if (agent !== void 0) sink.sync(agent, namesFor(0));
		}
	};
	/**
	* 注入面（诊断 / 面板 / bcdp_status 用）：按「未解锁的根会话」算 live/sealed
	* —— 就是模型冷启动看到的面。真正的可见性仍由 when 逐 agent 判定。
	*/
	const surfaceNow = () => {
		const p = tierPolicyAt(0);
		const live = [];
		const sealed = [];
		for (const key of toolHandles.keys()) (toolAllowed(key, p) ? live : sealed).push(key);
		return {
			live,
			sealed
		};
	};
	const tierView = {
		pulse: pulseActivity,
		active: () => anyUnlocked(gateState),
		surface: surfaceNow,
		gateLine: () => describeGate(gateState, sink.mode) + ` subagent=${cfg.subagentAllow.length === 0 ? "off" : cfg.subagentAllow.join(",")}`
	};
	let registeredOk = 0;
	let lastRegisteredName = "";
	/**
	* 一次性注册（**永不反注册**）：失败归一化包装 + `when` 谓词。
	*
	* `when` 只回答「这一步看不看得见」；注册面本身固定，所以 preset `toolFilter`
	* / `ctx.tools.restrict()` 的静态名单永远有效——这正是过去「封印 = 反注册」
	* 最坏的副作用。
	*/
	const registerTool = (tool) => {
		const name$1 = String(tool.name ?? "");
		const declared = declareFailureProps(tool);
		const original = declared.execute;
		const registered = typeof original === "function" ? {
			...declared,
			execute: async (a, e) => {
				const blocked = crossLayerFence(name$1);
				if (blocked) return normalizeFailure(name$1, blocked);
				return normalizeFailure(name$1, await original(a, e));
			}
		} : tool;
		const when = whenFor(name$1);
		const dispose = sink.register(registered, when);
		registeredOk += 1;
		lastRegisteredName = name$1;
		ctx.effect?.(() => dispose);
	};
	const reg = (tool) => {
		const gated = gateToolForHeaded(ctx, cfg, tool);
		toolHandles.set(gated.name, gated);
		registerTool(gated);
		if (cfg.legacyEgoToolNames && typeof tool.name === "string" && tool.name.startsWith("bcdp_")) {
			const alias = {
				...gated,
				name: "ego_" + gated.name.slice(5)
			};
			try {
				registerTool(alias);
			} catch (error) {
				ctx.logger?.warn?.(`dsh-browser-cdp: legacy alias ${alias.name} not registered: ${error.message}`);
			}
		}
	};
	setTabbitExecutor((req) => tryTabbitExecute(ctx, cfg, req.tool, req.args, req.task));
	setObscuraExecutor((req) => tryObscuraExecute(ctx, cfg, req.tool, req.args, req.task));
	try {
		sink.bind();
	} catch (error) {
		ctx.logger?.warn?.(`dsh-browser-cdp: tool sink binding failed (tools stay instance level): ${error.message}`);
	}
	try {
		registerEgoStatus(ctx, cfg, reg, tierView, prewarmLine);
		registerAuthFlush(ctx, cfg, reg);
		registerLoginImport(ctx, cfg, reg);
		registerActionTools(ctx, cfg, reg);
		registerHelpAndDoctor(ctx, cfg, reg, tierView);
	} catch (error) {
		ctx.logger?.warn?.(`dsh-browser-cdp: tool surface assembly degraded (HTTP surface unaffected): ${registeredOk} tool(s) registered before failure${lastRegisteredName ? ` (last=${lastRegisteredName})` : ""}: ${error.message}`);
	}
	{
		const s = surfaceNow();
		const unlisted = unknownTieredTools([...s.live, ...s.sealed]);
		if (unlisted.length > 0) ctx.logger?.warn?.(`dsh-browser-cdp: tools missing from the tier table (defaulted to power): ${unlisted.join(" ")}`);
		ctx.logger?.info?.(`dsh-browser-cdp: tool surface ${s.live.length}/${s.live.length + s.sealed.length} gate=${sink.mode} (injection=${cfg.toolInjection}, switches browse=${cfg.toolBrowse ? "open" : "sealed"} extended=${cfg.toolExtended ? "open" : "sealed"} escape=${cfg.toolEscape ? "open" : "sealed"} judge=${cfg.toolJudge ? "open" : "sealed"}, judgeConfigured=${judgeConfigured({
			jevKey: cfg.jevKey,
			layaKey: cfg.layaKey
		})})`);
	}
	try {
		const injectable = ctx.inject;
		if (typeof injectable === "function") {
			const commandDeps = {
				attach: () => effectiveChannel(cfg).attach,
				link: () => resolveEffectiveLinkForConfig(cfg.links, cfg)?.link ?? null,
				links: () => (cfg.links ?? []).map((entry) => ({
					id: entry.id,
					kind: entry.kind ?? "unknown",
					active: entry.id === cfg.activeTargetId
				})),
				surface: () => tierView.surface(),
				config: () => ({
					egoBin: String(cfg.egoBin ?? ""),
					toolInjection: cfg.toolInjection,
					activeSpace: String(cfg.activeSpace ?? ""),
					toolBrowse: cfg.toolBrowse,
					toolExtended: cfg.toolExtended,
					toolEscape: cfg.toolEscape,
					toolJudge: cfg.toolJudge,
					judgeConfigured: judgeConfigured({
						jevKey: cfg.jevKey,
						layaKey: cfg.layaKey
					})
				}),
				poll: getCliPollStatus,
				watch: getWatchCounters,
				localBrowser: {
					status: () => {
						const attach = effectiveChannel(cfg).attach;
						return {
							running: cfg.cdpMode === "local" && attach.status === "ready",
							policy: cfg.localLaunchPolicy,
							power: localBrowserPower,
							prewarm: prewarm.view().status,
							endpoint: attach.status === "ready" && attach.endpoint !== "" ? attach.endpoint : null
						};
					},
					start: async () => {
						if (cfg.cdpMode !== "local") return {
							ok: false,
							reason: "cdpMode is not local — the managed launcher only serves local mode"
						};
						localBrowserPower = "auto";
						const started = await ensureManagedBrowser(ctx, cfg, { force: true });
						return started.ok ? { ok: true } : {
							ok: false,
							reason: started.message
						};
					},
					stop: async () => {
						localBrowserPower = "off";
						try {
							const { localBrowserInfo: localBrowserInfo$1, stopLocalBrowser: stopLocalBrowser$1 } = await import("./launcher-BimPnhQm.js");
							if (await localBrowserInfo$1() === null) return { ok: true };
							const out = await stopLocalBrowser$1();
							if (out.ok) {
								prewarm.reset();
								await refreshLocalProbe({ cache: defaultAttachCache });
								recycleWorker("local browser switched off").catch(() => null);
							}
							return out.ok ? { ok: true } : {
								ok: false,
								reason: out.code
							};
						} catch (error) {
							return {
								ok: false,
								reason: error.message
							};
						}
					}
				},
				runTool: async (name$1, args) => {
					const handle = toolHandles.get(name$1);
					if (!handle) throw new Error(`tool ${name$1} 未注册（可能被分级注入封印）`);
					return await handle.execute(args, {
						callId: `cmd-${name$1}-${Date.now()}`,
						name: name$1,
						arguments: args,
						signal: new AbortController().signal
					});
				},
				setActiveTarget: async (targetId, dry) => {
					if (dry) return { ok: true };
					const settings = ctx.get?.("settings");
					if (typeof settings?.update !== "function") return {
						ok: false,
						reason: "宿主不提供 settings.update"
					};
					let raw;
					try {
						raw = settings.describe?.() ?? [];
					} catch {
						raw = [];
					}
					const hit = (Array.isArray(raw) ? raw : raw?.namespaces ?? []).find((entry) => entry.ns === "dsh-browser-cdp");
					if (hit === void 0) return {
						ok: false,
						reason: "设置节 dsh-browser-cdp 不在 profile 文档里"
					};
					await settings.update("dsh-browser-cdp", {
						activeTargetIdHeaded: targetId,
						activeTargetIdHeadless: targetId,
						activeTargetId: ""
					}, hit.revision ?? 0);
					await cfg.refreshAttach?.();
					return { ok: true };
				}
			};
			injectable.call(ctx, ["commands"], (commandCtx) => {
				registerBcdpCommand(commandCtx, commandDeps);
			});
		}
	} catch (error) {
		ctx.logger?.warn?.(`dsh-browser-cdp: /bcdp command unavailable: ${error.message}`);
	}
	bridge.onChange(() => {});
	const CLI_FRAME_INTERVAL_MS = 3e3;
	const cliLivenessIo = createSubprocessCliIo(ctx.subprocess);
	const probeCliSourceAlive = async () => {
		try {
			const resolvedNow = resolveConfig(bridge.source());
			const eff = resolveEffectiveLinkForConfig(resolvedNow.links, resolvedNow);
			const resolvedCli = resolveCliBinary({
				cliPath: eff?.link?.kind === "ego-cli" ? storedCliPath(eff.link) : "",
				bundled: VENDORED_EGO_BIN
			}, cliLivenessIo);
			return await probeCliBrowserRunning({
				cliPath: resolvedCli.ok ? resolvedCli.path : "",
				runStatus: async (path$1) => {
					const attempt = await cliLivenessIo.run({
						argv: spawnArgvFor(preferredShape(path$1), path$1, ["--status"]),
						stdin: "",
						timeoutMs: 2e3
					});
					return {
						stdout: attempt.stdout,
						stderr: attempt.stderr,
						exitCode: attempt.exitCode,
						timedOut: attempt.timedOut,
						spawnErrorCode: attempt.spawnErrorCode
					};
				},
				listProcesses: async () => {
					const argv = process.platform === "win32" ? [
						"tasklist",
						"/FO",
						"CSV",
						"/NH"
					] : [
						"ps",
						"-A",
						"-o",
						"comm="
					];
					const attempt = await cliLivenessIo.run({
						argv,
						stdin: "",
						timeoutMs: 2500
					});
					if (attempt.timedOut || attempt.spawnErrorCode !== void 0 || attempt.exitCode !== 0) return void 0;
					return attempt.stdout;
				}
			});
		} catch {
			return;
		}
	};
	const cliPoller = new CliFramePoller({
		intervalMs: CLI_FRAME_INTERVAL_MS,
		capture: () => spawnCliFrameCapture(ctx.subprocess, cfg, cfg.spaceTracker.lastActiveSpace()),
		isBusy: egoLockBusy,
		isSourceAlive: probeCliSourceAlive,
		onFrame: (frame) => broadcastCliFrames(frame.frames.map((f) => ({
			targetId: f.targetId,
			png: f.png,
			fmt: f.fmt,
			url: f.url,
			title: f.title
		})), frame.tabs.length > 0 ? frame.tabs.map((t) => ({
			targetId: t.targetId,
			url: t.url,
			title: t.title,
			active: t.active,
			lastActive: frame.updatedAt
		})) : void 0, frame.updatedAt, CLI_FRAME_INTERVAL_MS * 2)
	});
	ctx.effect?.(() => () => cliPoller.stop());
	/** Read-only inventory broadcast shared by ⟳ sync and the pre-tool alignment. */
	const tabbitSyncDeps = (cliPath) => ({
		listTabs: async () => {
			const name$1 = _tabbitLastTaskName || "dsh-panel-read";
			const res = await tabbitListTabs(ctx.subprocess, cliPath, name$1);
			if (!res || res.tabs.length === 0) return null;
			const nextWindow = chooseTabbitWindow(res.tabs, _tabbitLastActiveTabId, res.focusedWindowId);
			if (nextWindow !== _tabbitWindowId) {
				_tabbitWindowId = nextWindow;
				_tabbitGoodRows = [];
				_tabbitGoodRowsAt = 0;
			}
			Object.assign(_tabbitTabCache, res, { updatedAt: Date.now() });
			bumpTick("ran");
			return res;
		},
		captureFrame: async () => {
			const before = snapshotStats().frame.total;
			await tabbitFrameTick();
			return {
				ok: snapshotStats().frame.total > before,
				bytes: 0
			};
		},
		rememberTask: () => {},
		publish: () => {
			const rows = tabbitSpaceRows("all").tabs;
			if (rows.length === 0) return;
			_tabbitGoodRows = rows;
			_tabbitGoodRowsAt = Date.now();
			broadcastCliSpaces(rows);
		},
		pickActive: (rows) => _tabbitLastActiveTabId !== null ? String(_tabbitLastActiveTabId) : rows.find((row$1) => row$1.active)?.targetId ?? rows[0]?.targetId ?? ""
	});
	/**
	* "Align the panel to the browser BEFORE the LLM acts."
	*
	* The tool call itself is what changes the browser, so the strip must not lag by
	* a whole action: each `bcdp_*` starts with a read-only inventory pass (one
	* `tabs` process, no receipts, no ownership), so the panel already shows the tab
	* set the call is about to work on. Fire-and-forget: tool latency must not wait
	* for it.
	*/
	/**
	* \"Is anyone watching the panel?\" — the gate for every automatic source.
	*
	* `DSH_BCDP_FAKE_WATCHER=1` is a TEST HOOK (off by default): the host otherwise
	* cannot observe its own frame throughput without an authenticated panel
	* websocket, and that is exactly what 60s acceptance runs need. It only widens
	* the gate; it starts no browser and captures nothing by itself.
	*/
	const watchersActive = () => panelWatcherCount() > 0 || process.env.DSH_BCDP_FAKE_WATCHER === "1";
	const fakeWatcher = process.env.DSH_BCDP_FAKE_WATCHER === "1";
	if (fakeWatcher) ctx.logger?.warn?.("dsh-browser-cdp: DSH_BCDP_FAKE_WATCHER=1 — treating the panel as watched (test hook)");
	/**
	* Issue #60 — last eligibility snapshot the refresh pass computed, minus the
	* watcher term. `syncCliPoller()` re-evaluates the FULL predicate
	* (`cliFramePollActive`) at the end of every refresh pass and whenever the
	* panel watcher count changes, so the poller starts when a watcher connects
	* and stops the moment the last one leaves (or the browser is gone).
	*/
	let cliPollGate = {
		ws: null,
		frames: void 0,
		attachStatus: "unreachable",
		enabled: false
	};
	const syncCliPoller = () => {
		if (cliFramePollActive({
			...cliPollGate,
			watchers: panelWatcherCount(),
			fakeWatcher
		})) cliPoller.start();
		else cliPoller.stop();
	};
	ctx.effect?.(() => onPanelWatcherChange(() => syncCliPoller()));
	/**
	* Snapshot of the automatic sources, refreshed every 30 s while anyone watches.
	*
	* Written to `~/.dsh/bcdp-panel-stats.json` because the web API needs a session
	* token that expires, and the app's stdout is truncated after boot — two reasons
	* \"frame rate\" and \"tab coverage\" could not be measured from outside.
	*/
	let lastSnapshotAt = 0;
	const writeStatsSnapshot = () => {
		const now = Date.now();
		if (now - lastSnapshotAt < 3e4) return;
		lastSnapshotAt = now;
		try {
			const snap = snapshotStats();
			const rows = tabbitSpaceRows();
			const covered = [..._tabbitFrameCovered.entries()].map(([id, at]) => ({
				targetId: String(id),
				at
			})).sort((a, b) => b.at - a.at).slice(0, 40);
			const payload = {
				at: new Date(now).toISOString(),
				link: resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? "",
				task: _tabbitLastTaskName,
				fakeWatcher,
				tabs: rows.tabs.length,
				tabsWithWindow: rows.tabs.filter((t) => (t.windowId ?? 0) > 0).length,
				tabsCapturable: rows.tabs.filter((t) => !/^(about:|chrome:|edge:|devtools:|data:)/.test(t.url || "") && !/\/newtab$/.test(t.url || "")).length,
				frame: snap.frame,
				tick: snap.tick,
				watch: getWatchCounters(),
				close: lastClose,
				coveredLast30min: covered.map((c) => c.targetId),
				receipts: describeReceipts(tabbitReceipts, _tabbitLastTaskName)
			};
			appendFileSync(dshHomePath("bcdp-panel-stats.json"), `${JSON.stringify(payload)}\n`);
		} catch {}
	};
	const preToolAlign = () => {
		if (!watchersActive()) return;
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		if (!eff || runtimeOfLink(eff.link)?.channel.tabbitInventory !== true) return;
		const cli = resolveTabbitCli(eff.link?.cliPath);
		if (!cli.found) return;
		runRefreshSync({
			list: true,
			frame: false,
			adopt: false,
			reason: "pre-tool-align"
		}, tabbitSyncDeps(cli.cliPath)).catch(() => {});
	};
	{
		const offAlign = onEgoActivity(() => {
			preToolAlign();
		});
		ctx.effect?.(() => offAlign);
	}
	/**
	* One on-demand capture of a specific tab (the panel's "刷新页面" / tab click).
	*
	* A tab that was never captured used to stay "暂无截图" forever, because frames
	* only ever followed the ACTIVE tab. Two details matter:
	*  - without a live task the capture has to create one (that is how tabbit
	*    works); we use a scratch name and `finish` it right after, so ownership is
	*    released and the next tool task can still acquire the tab;
	*  - the frame is broadcast before that release, so the picture stays.
	*/
	const captureTabbitTab = async (tabId) => {
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		if (!eff || runtimeOfLink(eff.link)?.channel.tabbitInventory !== true) return {
			ok: false,
			url: "",
			title: "",
			bytes: 0
		};
		const cli = resolveTabbitCli(eff.link?.cliPath);
		if (!cli.found) return {
			ok: false,
			url: "",
			title: "",
			bytes: 0
		};
		if (_tabbitShotInFlight) return {
			ok: false,
			url: "",
			title: "",
			bytes: 0
		};
		_tabbitShotInFlight = true;
		const ownTask = _tabbitLastTaskName !== "";
		const ownerTask = await tabbitOwnerOf(ctx, cli.cliPath, tabId);
		await releaseOverOwnedPanelTask(ctx, cli.cliPath);
		const taskName = ownerTask || (ownTask ? _tabbitLastTaskName : CLOSE_SCRATCH_TASK);
		const scratchCreated = taskName === CLOSE_SCRATCH_TASK && ownerTask === "";
		const outPath = tabbitFramePathFor(tabId);
		try {
			const { receipt } = await runTabbitSnippet$1(ctx.subprocess, buildFrameCaptureSnippet(outPath, void 0, 8e3), {
				cliPath: cli.cliPath,
				taskName,
				requestId: `shot-${Date.now()}-${tabId}`,
				tabId
			});
			const data = receipt.data;
			if (!receipt.ok || typeof data?.path !== "string") return {
				ok: false,
				url: data?.url ?? "",
				title: data?.title ?? "",
				bytes: 0
			};
			const png = readFileSync(data.path);
			broadcastCliFrames([{
				targetId: String(tabId),
				png,
				fmt: "jpeg",
				url: data.url ?? "",
				title: data.title ?? ""
			}], tabbitSpaceRows().tabs, Date.now());
			return {
				ok: true,
				url: data.url ?? "",
				title: data.title ?? "",
				bytes: png.length
			};
		} catch {
			return {
				ok: false,
				url: "",
				title: "",
				bytes: 0
			};
		} finally {
			_tabbitShotInFlight = false;
			if (scratchCreated) await tabbitFinishTask(ctx.subprocess, cli.cliPath, taskName, false).catch(() => void 0);
		}
	};
	const captureOnDemand = async (targetId) => {
		const tabId = Number(targetId);
		if (!Number.isFinite(tabId) || tabId <= 0) return {
			ok: false,
			reason: "bad-target"
		};
		const shot = await captureTabbitTab(tabId);
		return {
			ok: shot.ok,
			action: "capture",
			targetId,
			bytes: shot.bytes,
			url: shot.url,
			title: shot.title
		};
	};
	/**
	* POST /api/bcdp/sync — what the panel's ⟳ should mean: "show me the active
	* object now", without waiting for a tool call. The header button never had a
	* handler, so a restart left the panel empty until the agent happened to run a
	* `bcdp_*` — which is exactly the complaint this answers.
	*
	* Per channel (see runtime/refresh-sync.ts for the measured CLI semantics):
	*  - cdp: re-run the attach pass, so the worker re-reads spaces;
	*  - tabbit: read-only `tabs --task` (no task, no ownership, no browser launch)
	*    → the strip appears immediately; a frame only when a task already exists,
	*    because adopting needs the real `dsh-<session>` name we do not have here;
	*  - ego-cli / lightpanda: probe only, gated by `allowProbeColdStart`.
	*/
	const syncOnRefresh = async () => {
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		const kind = eff?.link?.kind ?? "";
		const plan = planRefreshSync({
			kind,
			hasTask: _tabbitLastTaskName !== "",
			allowColdStart: cfg.allowProbeColdStart === true
		});
		if (plan.reason === "worker-attach" || plan.reason === "probe-only") {
			const ready = await runCdpRefreshPass();
			return {
				ok: true,
				action: plan.reason === "worker-attach" ? "attach" : "probe",
				ready,
				reason: plan.reason
			};
		}
		if (kind !== "tabbit-cli" || !eff) return {
			ok: false,
			reason: plan.reason
		};
		const cli = resolveTabbitCli(eff.link?.cliPath);
		if (!cli.found) return {
			ok: false,
			reason: "tabbit-cli-missing",
			error: cli.error
		};
		return {
			ok: true,
			action: "tabbit-sync",
			...await runRefreshSync(plan, tabbitSyncDeps(cli.cliPath))
		};
	};
	const tabbitTabTimer = setInterval(async () => {
		bumpTick("scheduled");
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		if (runtimeOfLink(eff?.link)?.channel.tabbitInventory !== true || !eff) return;
		if (!watchersActive()) {
			bumpTick("no-watchers");
			if (_tabbitLastTaskName === TABBIT_PANEL_TASK) {
				if (_tabbitWatcherGoneAt === 0) _tabbitWatcherGoneAt = Date.now();
				if (Date.now() - _tabbitWatcherGoneAt > 6e4) {
					_tabbitWatcherGoneAt = 0;
					const cliX = resolveTabbitCli(eff.link?.cliPath);
					_tabbitLastTaskName = "";
					if (cliX.found) tabbitFinishTask(ctx.subprocess, cliX.cliPath, TABBIT_PANEL_TASK, false).catch(() => void 0);
				}
			}
			return;
		}
		_tabbitWatcherGoneAt = 0;
		writeStatsSnapshot();
		const cli = resolveTabbitCli(eff.link?.cliPath);
		if (!cli.found) {
			bumpTick("no-cli");
			return;
		}
		if (_tabbitLastTaskName === "" && watchersActive()) {
			_tabbitLastTaskName = TABBIT_PANEL_TASK;
			bumpTick("adopted");
		}
		const ownerTask = _tabbitLastTaskName;
		if (ownerTask === "") {
			bumpTick("no-owner");
			return;
		}
		let result;
		try {
			result = await backendQueue.latest({
				key: BACKEND_LANE,
				run: () => tabbitListTabs(ctx.subprocess, cli.cliPath, ownerTask)
			});
		} catch {
			bumpTick("error");
			return;
		}
		if (result === null) {
			bumpTick("dropped-busy");
			return;
		}
		if (result.tabs.length > 0) {
			const nextWindow = chooseTabbitWindow(result.tabs, _tabbitLastActiveTabId, result.focusedWindowId);
			if (nextWindow !== _tabbitWindowId) {
				_tabbitWindowId = nextWindow;
				_tabbitGoodRows = [];
				_tabbitGoodRowsAt = 0;
			}
			Object.assign(_tabbitTabCache, result, { updatedAt: Date.now() });
			bumpTick("ran");
			try {
				await tabbitFrameTick();
			} catch {}
		} else {
			bumpTick("empty");
			if (_tabbitTabCache.tabs.length > 0) ctx.logger?.info?.("dsh-browser-cdp: tabbit inventory returned empty; keeping the previous list");
		}
	}, 3e3);
	ctx.effect?.(() => () => clearInterval(tabbitTabTimer));
	let tabbitFrameSkipLogged = "";
	const tabbitFramePathFor = (tabId) => join(tmpdir(), `dsh-browser-cdp-frame-${process.pid}-${String(tabId)}.jpg`);
	/** Round-robin cursor: superseded by _tabbitFrameCovered (kept for the 仅激活 path). */
	/** tabId → last successful capture. Drives coverage (oldest-first) in 全模式. */
	const _tabbitFrameCovered = /* @__PURE__ */ new Map();
	/** 上一份非空的 tab 清单：瞬时拉不到列表时用它撑住面板，避免退到合成单行。 */
	let _tabbitGoodRows = [];
	let _tabbitGoodRowsAt = 0;
	let tabbitFrameNextAt = 0;
	let tabbitFrameStreak = 0;
	let tabbitFrameDigest = "";
	tabbitOnRecycle = () => {
		tabbitFrameNextAt = 0;
		tabbitFrameStreak = 0;
		tabbitFrameDigest = "";
		_tabbitGoodRows = [];
		_tabbitGoodRowsAt = 0;
	};
	const tabbitFrameTick = async () => {
		const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
		if (runtimeOfLink(eff?.link)?.channel.frames !== "tabbit-poll" || !eff) {
			bumpFrame("not-tabbit");
			return;
		}
		if (_closeInFlight) {
			bumpFrame("closing");
			return;
		}
		if (!watchersActive()) {
			bumpFrame("no-watchers");
			return;
		}
		if (Date.now() < tabbitFrameNextAt) {
			bumpFrame("backoff");
			return;
		}
		const cli = resolveTabbitCli(eff.link?.cliPath);
		if (!cli.found) {
			bumpFrame("no-cli");
			return;
		}
		if (!_tabbitLastTaskName) {
			bumpFrame("no-owner");
			return;
		}
		try {
			const inv = tabbitSpaceRows();
			const rowActive = inv.tabs.find((row$1) => row$1.active === true)?.targetId;
			const activeTab = _tabbitLastActiveTabId ?? (rowActive === void 0 ? void 0 : Number(rowActive));
			if (inv.tabs.length > 0) {
				_tabbitGoodRows = inv.tabs;
				_tabbitGoodRowsAt = Date.now();
			}
			const rows = inv.tabs.length > 0 ? inv.tabs : Date.now() - _tabbitGoodRowsAt < 3e4 ? _tabbitGoodRows : [];
			const plan = [typeof activeTab === "number" ? activeTab : void 0];
			const images = [];
			let sawSkip = "";
			let sawNoPath = null;
			for (const tabId of images.length > 0 ? [] : plan) {
				const js$2 = buildFrameCaptureSnippet(tabbitFramePathFor(tabId ?? "active"));
				const { receipt } = await runTabbitSnippet$1(ctx.subprocess, js$2, {
					cliPath: cli.cliPath,
					taskName: await (async () => {
						if (typeof tabId !== "number") return _tabbitLastTaskName;
						const owner = await tabbitOwnerOf(ctx, cli.cliPath, tabId);
						await releaseOverOwnedPanelTask(ctx, cli.cliPath);
						return owner || _tabbitLastTaskName;
					})(),
					requestId: `frame-${Date.now()}-${tabId ?? "active"}`,
					...typeof tabId === "number" ? { tabId } : {}
				});
				const data = receipt.data;
				if (receipt.ok && data?.skipped !== void 0) {
					sawSkip = `${data.skipped}:${data.error ?? ""}`;
					bumpFrame("skipped");
					continue;
				}
				if (receipt.ok && typeof data?.path === "string") {
					_tabbitFrameCovered.set(tabId ?? -1, Date.now());
					images.push({
						targetId: tabId === void 0 ? "" : String(tabId),
						png: readFileSync(data.path),
						fmt: "jpeg",
						url: data.url ?? "",
						title: data.title ?? ""
					});
					continue;
				}
				if (receipt.ok) sawNoPath = data ?? null;
				else if (receipt.status !== "queued" && receipt.status !== "running") ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame capture failed: ${receipt.error?.message ?? receipt.status}`);
			}
			if (images.length === 0) {
				if (sawSkip !== "" && tabbitFrameSkipLogged !== sawSkip) {
					tabbitFrameSkipLogged = sawSkip;
					ctx.logger?.info?.(`dsh-browser-cdp: tabbit frame skipped (${sawSkip})`);
				} else if (sawNoPath !== null) ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame receipt carried no path (data=${JSON.stringify(sawNoPath).slice(0, 120)})`);
				return;
			}
			tabbitFrameSkipLogged = "";
			bumpFrame("ok");
			const digest = images.map((image) => `${image.targetId}:${image.png.length}:${image.png.subarray(0, 8).toString("hex")}:${image.png.subarray(-8).toString("hex")}`).join("|");
			if (digest === tabbitFrameDigest) tabbitFrameStreak += 1;
			else {
				tabbitFrameDigest = digest;
				tabbitFrameStreak = 0;
			}
			tabbitFrameNextAt = tabbitFrameStreak >= 6 ? Date.now() + 12e3 : tabbitFrameStreak >= 3 ? Date.now() + 6e3 : 0;
			{
				const seen = /* @__PURE__ */ new Set();
				for (let i = images.length - 1; i >= 0; i -= 1) {
					const key = images[i].targetId || `url:${images[i].url}`;
					if (seen.has(key)) images.splice(i, 1);
					else seen.add(key);
				}
			}
			broadcastCliFrames(images, rowsWithPrimaryActive(rows, typeof plan[0] === "number" ? String(plan[0]) : images[0]?.targetId ?? ""), Date.now());
		} catch (err$1) {
			ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame poller error: ${String(err$1?.message ?? err$1)}`);
		}
	};
	/** Last ws handed to the worker; a differ means the browser was relaunched. */
	let lastAttachWs = null;
	/** Last channel owner (id|reason); a differ is logged so takeovers are visible. */
	let lastOwnerKey = null;
	const runCdpRefreshPass = async () => {
		let changed = false;
		try {
			const resolved = resolveConfig(bridge.source());
			const owner = resolveEffectiveLinkForConfig(resolved.links, resolved);
			const ownerKey = owner ? `${owner.link.id}|${owner.reason}` : "none";
			if (ownerKey !== lastOwnerKey) {
				lastOwnerKey = ownerKey;
				ctx.logger?.info?.(owner ? `dsh-browser-cdp: channel owner: ${owner.link.label} [${owner.link.id}] (${owner.reason}${owner.demotedId ? `, over ${owner.demotedId}` : ""})` : "dsh-browser-cdp: channel owner: none (no enabled link owns routing)");
			}
			const attach = await refreshAttach({
				targets: resolved.links,
				activeTargetId: resolved.activeTargetId,
				mode: resolved.cdpMode,
				timeoutMs: resolved.cdpProbeTimeoutMs,
				cache: defaultAttachCache,
				fallback: {
					enabled: resolved.allowLocalFallback === true,
					chromePath: resolved.chromePath,
					chromeArgs: resolved.chromeArgs,
					localHeadless: resolved.localHeadless,
					headlessShell: resolved.headlessShell,
					userDataDir: resolved.localUserDataDir
				},
				remoteEnabled: resolved.remoteEnabled,
				useLauncher: shouldLaunchOnMount(resolved.localLaunchPolicy, localBrowserPower),
				liveInstancePort: liveBrowserStatePort,
				cliProbeColdStart: resolved.allowProbeColdStart === true,
				tabbitProbe: (link) => {
					const cli = resolveTabbitCli(link.cliPath);
					return cli.found ? {
						ok: true,
						cliPath: cli.cliPath
					} : {
						ok: false,
						cliPath: cli.cliPath,
						code: "tabbit-cli-missing",
						message: cli.error
					};
				},
				lightpandaArgs: resolved.lightpandaArgs,
				obscuraArgs: resolved.obscuraArgs,
				obscuraFontDir: resolved.obscuraFontDir,
				moliArgs: resolved.moliArgs,
				cliIo: createSubprocessCliIo(ctx.subprocess),
				sdkPath: PLUGIN_SDK_PATH,
				bundledCli: VENDORED_EGO_BIN
			});
			const ws = attach.status === "ready" && attach.wsUrl !== "" ? attach.wsUrl : null;
			if (ws !== null && ws !== lastAttachWs) lastAttachWs = ws;
			if (setAttachEndpoint(ws, attach.status === "ready" ? attach.engine ?? "unknown" : null)) {
				changed = true;
				recycleWorker("cdp activation change").catch(() => null);
			}
			cliPollGate = {
				ws,
				frames: runtimeOfLink(resolveEffectiveLinkForConfig(resolved.links, resolved)?.link)?.channel.frames,
				attachStatus: attach.status,
				enabled: resolved.cliFramePollEnabled === true
			};
			syncCliPoller();
		} catch {}
		return changed;
	};
	const triggerCdpRefresh = createProbeScheduler(runCdpRefreshPass, {
		onPass: (latencyMs) => bumpProbe("run", latencyMs),
		onError: (error, latencyMs) => {
			bumpProbe("error", latencyMs);
			noteStatsError(String(error?.message ?? error));
		}
	});
	triggerCdpRef = triggerCdpRefresh;
	const offSettingsChange = bridge.onChange(() => void triggerCdpRefresh());
	triggerCdpRefresh();
	ctx.effect?.(() => () => {
		triggerCdpRefresh.dispose();
		try {
			offSettingsChange();
		} catch {}
		localBrowserPower = "auto";
		resetHeadlessRuntimeOverride();
		setTabbitExecutor(null);
		setObscuraExecutor(null);
		disposeObscuraSession().catch(() => null);
		triggerCdpRef = void 0;
		defaultAttachCache.reset();
		defaultFocusStore.clear();
		resetStats();
	});
	installHttpSurface = (wctx) => {
		try {
			const panelActions = makePanelActions(ctx, cfg);
			initCastServer(wctx, cfg, bridge, ffmpegManager, () => openAgentWindow(ctx, cfg), (opts) => importLoginCookies(opts, { subprocess: ctx.subprocess }), cliPoller, panelActions, () => tabbitSpaceRows(), async (targetId) => {
				const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
				const __ch = runtimeOfLink(eff?.link)?.channel;
				if (__ch?.tabbitInventory !== true) {
					if (__ch?.egoRuntime === true) {
						const out = await panelActions.closeTab({ targetId });
						if (out.ok === true) {
							(async () => {
								try {
									const tabs = await panelActions.listTabs();
									if (tabs.length > 0) broadcastCliSpaces(tabs);
								} catch {}
							})();
							return {
								ok: true,
								reason: "closed"
							};
						}
						return {
							ok: false,
							reason: typeof out.reason === "string" && out.reason !== "" ? out.reason : "close-failed"
						};
					}
					return {
						ok: false,
						reason: "channel-cannot-close"
					};
				}
				const cli = resolveTabbitCli((eff?.link)?.cliPath);
				if (!cli.found) return {
					ok: false,
					reason: "tabbit-cli-missing"
				};
				const tabId = Number(targetId);
				if (!Number.isFinite(tabId) || tabId <= 0) return {
					ok: false,
					reason: "bad-target"
				};
				const invNow = tabbitSpaceRows();
				if (invNow.tabs.length <= 1 && invNow.complete) return {
					ok: false,
					reason: "last-tab"
				};
				const startedAt = Date.now();
				const withDeadline = async (work, ms, fallback) => {
					return Promise.race([work, new Promise((resolve$1) => setTimeout(() => resolve$1(fallback), ms))]);
				};
				_closeInFlight = true;
				let released = false;
				const release = () => {
					if (released) return;
					released = true;
					_closeInFlight = false;
				};
				const watchdog = setTimeout(release, CLOSE_INFLIGHT_MAX_MS);
				let state$1 = "";
				let closer = CLOSE_SCRATCH_TASK;
				let owner;
				try {
					const inv = await withDeadline(tabbitListTabs(ctx.subprocess, cli.cliPath, TABBIT_PANEL_TASK), 3e3, null);
					state$1 = String(inv?.tabs.find((t) => t.tabId === tabId)?.state ?? "");
					if (state$1 === "owned" || state$1 === "claimed") {
						let tasks = _tabbitOwnerCache.at !== 0 && _tabbitOwnerCache.owners.has(tabId) ? [{
							taskName: String(_tabbitOwnerCache.owners.get(tabId) ?? ""),
							ownedTabIds: [tabId]
						}] : [];
						if (tasks.length === 0) {
							const diag = await withDeadline(tabbitDiagnose(ctx.subprocess, cli.cliPath), 3e3, null);
							if (diag) tasks = parseTabbitTasks(diag.raw);
						}
						owner = planCloseTasks(tasks, tabId, _tabbitLastTaskName)[0] ?? "";
						if (state$1 === "owned" && owner !== "") {
							await withDeadline(tabbitFinishTask(ctx.subprocess, cli.cliPath, owner, false), 3e3, void 0);
							forgetTabbitTaskState();
							if (_tabbitLastTaskName === owner) _tabbitLastTaskName = "";
							_tabbitOwnerCache = {
								at: 0,
								owners: /* @__PURE__ */ new Map()
							};
						}
						if (owner !== "") closer = owner;
					}
				} catch {}
				runTabbitSnippet$1(ctx.subprocess, "await page.close().catch(() => {}); return { closed: page.isClosed() };", {
					cliPath: cli.cliPath,
					taskName: closer,
					requestId: `close-${Date.now()}`,
					tabId
				}).then(async (fired) => {
					let stillThere = true;
					try {
						stillThere = (await tabbitListTabs(ctx.subprocess, cli.cliPath, TABBIT_PANEL_TASK)).tabs.some((t) => t.tabId === tabId);
					} catch {}
					lastClose = {
						tabId,
						task: closer,
						state: state$1 || "unknown",
						status: String(fired.receipt.status),
						closedByReceipt: !stillThere,
						stillThere,
						ms: Date.now() - startedAt,
						at: Date.now()
					};
					if (!stillThere) {
						if (_tabbitLastActiveTabId === tabId) _tabbitLastActiveTabId = null;
						_tabbitTabCache.tabs = _tabbitTabCache.tabs.filter((t) => t.tabId !== tabId);
						_tabbitTabCache.total = _tabbitTabCache.tabs.length;
						broadcastCliSpaces(tabbitSpaceRows().tabs);
					} else ctx.logger?.info?.(`dsh-browser-cdp: close tab ${tabId} via ${closer} did not close (${fired.receipt.status})`);
				}).catch(() => {
					lastClose = {
						tabId,
						task: closer,
						state: state$1 || "unknown",
						status: "error",
						closedByReceipt: false,
						stillThere: true,
						ms: Date.now() - startedAt,
						at: Date.now()
					};
				}).finally(() => {
					clearTimeout(watchdog);
					release();
				});
				return {
					ok: true,
					reason: "dispatched"
				};
			}, async (action) => {
				const eff = resolveEffectiveLinkForConfig(cfg.links, cfg);
				if (runtimeOfLink(eff?.link)?.channel.tabbitInventory !== true) return {
					ok: false,
					reason: "unsupported-channel"
				};
				const cli = resolveTabbitCli((eff?.link)?.cliPath);
				if (!cli.found) return {
					ok: false,
					reason: "tabbit-cli-missing"
				};
				const tabId = Number(action.targetId);
				if (!Number.isFinite(tabId) || tabId <= 0) return {
					ok: false,
					reason: "bad-target"
				};
				_closeInFlight = true;
				const owner = await tabbitOwnerOf(ctx, cli.cliPath, tabId);
				await releaseOverOwnedPanelTask(ctx, cli.cliPath);
				const taskName = owner || _tabbitLastTaskName || CLOSE_SCRATCH_TASK;
				const isNavigate = action.type === "navigate";
				const url = typeof action.url === "string" ? action.url : "";
				const known = _tabbitTabCache.tabs.find((t) => t.tabId === tabId);
				const knownUrl = String(known?.url ?? "");
				if (/^(about:|chrome:|edge:|devtools:|data:)/.test(knownUrl) || /\/newtab$/.test(knownUrl)) return {
					ok: false,
					reason: "blank-tab",
					error: "该标签是浏览器自带的新标签页，无法被接管；请切到真实网页再操作"
				};
				const script = isNavigate ? url !== "" ? `const cdp = await page.context().newCDPSession(page); await cdp.send('Page.navigate', { url: ${JSON.stringify(url)} }); return { ok: true, url: ${JSON.stringify(url)} };` : `const cdp = await page.context().newCDPSession(page); await cdp.send('Page.reload', { ignoreCache: false }); return { ok: true, url: page.url() };` : `await page.bringToFront(); return { ok: true };`;
				let receiptOut;
				try {
					receiptOut = (await runTabbitSnippet$1(ctx.subprocess, script, {
						cliPath: cli.cliPath,
						taskName,
						requestId: `${action.type ?? "action"}-${Date.now()}`,
						tabId
					})).receipt;
				} finally {
					_closeInFlight = false;
				}
				const receipt = receiptOut;
				if (!receipt.ok) {
					const st = String(receipt.status);
					if (st === "pending" || st === "running" || st === "queued" || st === "interrupted") {
						await tabbitFinishTask(ctx.subprocess, cli.cliPath, taskName, false).catch(() => void 0);
						_tabbitOwnerCache = {
							at: 0,
							owners: /* @__PURE__ */ new Map()
						};
					}
					return {
						ok: false,
						reason: `tabbit-${st}`
					};
				}
				if (isNavigate) {
					_tabbitLastActiveTabId = tabId;
					captureTabbitTab(tabId);
				}
				return {
					ok: true,
					url: receipt.data?.url ?? ""
				};
			}, syncOnRefresh, captureOnDemand);
		} catch (err$1) {
			ctx.logger?.warn?.(`dsh-browser-cdp: cast server init failed: ${err$1?.message ?? err$1}`);
		}
		try {
			registerEgoBrowserGateway(wctx, bridge, ffmpegManager, {
				resolveDir: (sessionId) => {
					try {
						const registry = typeof ctx.get === "function" ? ctx.get("workspaceRegistry") : void 0;
						const workspaces = (registry ? registry.list() : []) ?? [];
						if (workspaces.length === 0) return void 0;
						if (sessionId) {
							const owned = workspaces.find((w) => w.sessionIds.includes(sessionId));
							if (owned) {
								const dir = workspaceMainDirectory(registry, owned);
								return dir === void 0 ? void 0 : dir + "/picks";
							}
						}
						if (workspaces.length === 1) {
							const dir = workspaceMainDirectory(registry, workspaces[0]);
							return dir === void 0 ? void 0 : dir + "/picks";
						}
						return;
					} catch {
						return;
					}
				},
				fallbackTabReport: makeFallbackTabReport(ctx, cfg)
			});
		} catch (err$1) {
			ctx.logger?.warn?.(`dsh-browser-cdp: capability gateway init failed: ${err$1?.message ?? err$1}`);
		}
		try {
			registerSettingsBridge(wctx, ctx);
		} catch (err$1) {
			ctx.logger?.warn?.(`dsh-browser-cdp: settings bridge init failed: ${err$1?.message ?? err$1}`);
		}
	};
	for (const pending of pendingHttpCtx.splice(0)) installHttpSurface(pending);
	ctx.effect?.(() => {
		if (cfg.idleTimeoutMin <= 0) return;
		let reapedFor = 0;
		const timer = setInterval(() => {
			(async () => {
				try {
					const last$1 = getLastEgoActivity();
					if (!shouldReapBrowser(Date.now(), last$1, cfg.idleTimeoutMin)) return;
					if (last$1 <= reapedFor) return;
					const reaperLink = effectiveChannel(cfg).effective?.link;
					if (runtimeOfLink(reaperLink)?.ownsUserBrowser === true) {
						reapedFor = last$1;
						ctx.logger?.info?.(`dsh-browser-cdp: idle reaper skipped: ${reaperLink?.kind} owns the user's browser (never --stop it)`);
						return;
					}
					try {
						const { localBrowserInfo: localBrowserInfo$1, stopLocalBrowser: stopLocalBrowser$1 } = await import("./launcher-BimPnhQm.js");
						if (await localBrowserInfo$1()) {
							await stopLocalBrowser$1();
							ctx.logger?.info?.("dsh-browser-cdp: idle reaper stopped the locally launched browser");
						}
					} catch {}
					prewarm.reset();
					const e = process.env;
					const isWin = process.platform === "win32";
					const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || "" : homedir());
					const stateDir = e.EGO_LINUX_STATE_DIR || (isWin ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + "\\ego-lite-linux" : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`);
					const { readFile: readFile$1 } = await import("node:fs/promises");
					try {
						await readFile$1(`${stateDir}/browser.json`, "utf8");
					} catch {
						return;
					}
					reapedFor = last$1;
					ctx.logger?.info?.(`dsh-browser-cdp: idle reaper stopping the backing browser after ${cfg.idleTimeoutMin}min without bcdp_* activity`);
					ctx.subprocess.spawn({
						argv: [
							process.execPath,
							cfg.egoBin,
							"--stop"
						],
						cwd: process.cwd(),
						env: resolveEgoEnv(cfg),
						stdio: {
							stdin: { data: "" },
							stdout: { maxBytes: 1024 },
							stderr: { maxBytes: 1024 }
						},
						graceMs: 8e3
					}).done.catch(() => null);
					sealAfterReap();
				} catch {}
			})();
		}, 6e4);
		return () => clearInterval(timer);
	}, "dsh-browser-cdp: idle reaper");
	ctx.effect?.(() => {
		try {
			if (runtimeOfLink(effectiveChannel(cfg).effective?.link)?.ownsUserBrowser === true) {
				ctx.logger?.info?.("dsh-browser-cdp: teardown skipped --stop: the activated channel owns the user's browser (CLI / managed serve)");
				return;
			}
			ctx.subprocess.spawn({
				argv: [
					process.execPath,
					cfg.egoBin,
					"--stop"
				],
				cwd: process.cwd(),
				env: resolveEgoEnv(cfg),
				stdio: {
					stdin: { data: "" },
					stdout: { maxBytes: 1024 },
					stderr: { maxBytes: 1024 }
				},
				graceMs: 8e3
			}).done.catch(() => {});
		} catch {}
	});
	const provideOutcome = {
		provideApi: "missing",
		provided: [],
		failed: []
	};
	const recordProvide = (name$1, factory) => {
		try {
			const value = factory();
			const provide = ctx.provide;
			provideOutcome.provideApi = typeof provide === "function" ? "function" : "missing";
			if (typeof provide === "function") {
				provide(name$1, value);
				provideOutcome.provided.push(name$1);
			}
		} catch (error) {
			provideOutcome.failed.push(name$1);
			ctx.logger?.warn?.(`dsh-browser-cdp: ${name$1} service not provided (${String(error?.message ?? error)})`);
		}
	};
	const writeActivationReport = () => {
		try {
			if (!fileURLToPath(import.meta.url).split(/[\\/]/).includes("node_modules")) return;
			const dir = resolveEgoStateDir(process.env);
			mkdirSync(dir, { recursive: true });
			const file = join(dir, "activation.json");
			let version = null;
			try {
				version = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")).version ?? null;
			} catch {}
			const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
			try {
				writeFileSync(tmp, JSON.stringify({
					schema: 1,
					at: Date.now(),
					pid: process.pid,
					version,
					...provideOutcome
				}, null, 2) + "\n", "utf8");
				renameSync(tmp, file);
			} catch (error) {
				try {
					rmSync(tmp, { force: true });
				} catch {}
				throw error;
			}
		} catch (error) {
			ctx.logger?.warn?.(`dsh-browser-cdp: activation report not written (${String(error?.message ?? error)})`);
		}
	};
	recordProvide(BROWSER_FETCH_SERVICE_NAME, createBrowserFetchService);
	recordProvide(QUICK_SEARCH_SERVICE_NAME, createQuickSearchService);
	writeActivationReport();
	ctx.logger?.info?.(`dsh-browser-cdp: mounted (egoBin=${cfg.egoBin}, defaultSpace=${cfg.activeSpace})`);
}
/** `bcdp_status` probes the SAME channel work uses: a `nodejs` heredoc. */
/**
* Tabbit 激活时被封在注入面之外的工具清单 + 兜底路径。由 `bcdp_status` 的
* `guidance` 字段带出——工具「不在列表」时模型需要知道它不是坏了。
*/
/**
* 覆盖层的行为提示（随 `bcdp_status` 返回体下发一次）。
*
* 为什么需要它：页面角标说明"机器在做什么"，但模型并不知道角标存在，
* 于是会出现「静默连发 5 个调用、用户看着屏幕自己动」这种最坏形态。
* 一条英文（模型侧语言）说明就够，别做成每次调用都推的常驻噪声。
*/
const OVERLAY_GUIDANCE = "Each bcdp_* call shows a \"DSH · reading/clicking/typing\" pill on the page and beside the panel title for ~4s. The pill says WHAT the machine is doing; you owe the WHY — say one line before a batch of actions and one line after (result + next step), including read-only calls. Never fire three or more calls in a row silently. Ask before actions that need the human (login, CAPTCHA, payment, delete, submit).";
const TABBIT_SEALED_GUIDANCE = "On the tabbit backend these tools are sealed (not broken): bcdp_cdp, bcdp_key, bcdp_scroll, hover/select/check/drag, bcdp_wait, upload/download/dialog, captcha/auth/login_import, bcdp_jev_*. Use bcdp_js for a single expression (e.g. window.scrollBy(0,600)) or bcdp_script for multi-step work.";
function registerEgoStatus(ctx, cfg, reg, tiers, prewarmLine) {
	reg(defineTool({
		name: "bcdp_status",
		description: "Drive the shared CDP browser (ego runtime): unlock the rest of the bcdp_* tools — under lazy injection only this tool is resident, so call it first for any browsing task (open a page, fill a form, screenshot, read, or attach your own Chrome/Edge over CDP). A bcdp_* tool missing from your list is sealed by tiering, not broken.",
		parameters: { refresh: { type: "boolean" } },
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					available: {
						type: "boolean",
						required: true
					},
					path: { type: "string" },
					exitCode: { type: "integer" },
					backend: { type: "string" },
					raw: { type: "string" },
					backendKind: { type: "string" },
					windowForm: { type: "string" },
					prewarm: { type: "string" },
					toolFace: {
						type: "object",
						additionalProperties: false,
						properties: {
							live: { type: "integer" },
							sealed: { type: "integer" }
						}
					},
					guidance: { type: "string" },
					overlay: { type: "string" },
					cached: { type: "boolean" },
					fonts: { type: "string" },
					facades: {
						type: "object",
						additionalProperties: false,
						properties: {
							taskSpaces: { type: "string" },
							browser: { type: "string" },
							page: { type: "string" }
						}
					}
				}
			},
			render: renderText
		},
		timeoutMs: 15e3,
		execute: async (args, exec) => {
			tiers.pulse(callingSessionId(exec), exec.agent);
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			const wantsRefresh = args.refresh === true;
			const fontsLine = obscuraFontLine(cfg);
			const formId = windowFormOf(cfg) ?? "";
			const cachedAttach = effectiveChannel(cfg).attach;
			const cachedTerminal = cachedAttach.status === "ready" || cachedAttach.status === "unreachable" || cachedAttach.status === "no-active" || cachedAttach.status === "local";
			if (!wantsRefresh && cachedTerminal) {
				const face = tiers.surface();
				const kind = backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind);
				const notStarted = cfg.cdpMode === "local" && cachedAttach.status === "local";
				return {
					ok: true,
					available: cachedAttach.status === "ready",
					path: cachedAttach.cliPath ?? cfg.egoBin,
					cached: true,
					raw: notStarted ? `not-started: ${notStartedMessage(cfg.localLaunchPolicy, localBrowserPower)}` : cachedAttach.code === "" ? `${cachedAttach.status}${cachedAttach.message === "" ? "" : `: ${cachedAttach.message}`}` : `${cachedAttach.status}: ${cachedAttach.code}: ${cachedAttach.message}`,
					backendKind: kind,
					windowForm: formId,
					prewarm: prewarmLine(),
					toolFace: {
						live: face.live.length,
						sealed: face.sealed.length
					},
					fonts: fontsLine,
					overlay: OVERLAY_GUIDANCE,
					...kind === "tabbit-cli" ? { guidance: TABBIT_SEALED_GUIDANCE } : {}
				};
			}
			if (wantsRefresh) if (cfg.cdpMode === "local") await refreshLocalProbe({
				cache: defaultAttachCache,
				timeoutMs: cfg.cdpProbeTimeoutMs
			});
			else await cfg.refreshAttach?.();
			return withEgoLock(async () => {
				const face = tiers.surface();
				const kind = backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind);
				const faceFields = {
					backendKind: kind,
					windowForm: formId,
					prewarm: prewarmLine(),
					toolFace: {
						live: face.live.length,
						sealed: face.sealed.length
					},
					fonts: fontsLine,
					overlay: OVERLAY_GUIDANCE,
					...kind === "tabbit-cli" ? { guidance: TABBIT_SEALED_GUIDANCE } : {}
				};
				const statusRuntime = runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link);
				if (statusRuntime?.exec) {
					const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? "")}`;
					return {
						...await statusRuntime.exec({
							tool: "bcdp_status",
							args: {},
							task: tabName
						}),
						...faceFields
					};
				}
				try {
					const { effective, attach } = effectiveChannel(cfg);
					const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH);
					const handle = ctx.subprocess.spawn({
						argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ""),
						cwd: process.cwd(),
						env: resolveEgoEnv(cfg),
						stdio: {
							stdin: { data: STATUS_FACADE_SCRIPT },
							stdout: { maxBytes: 4096 },
							stderr: { maxBytes: 4096 }
						},
						graceMs: 15e3
					});
					const outcome = await handle.done;
					const facades = parseStatusFacades(mergeCliOutput({
						stdout: readAll(handle.collected.stdout),
						stderr: readAll(handle.collected.stderr)
					}));
					return {
						ok: true,
						available: outcome.exitCode === 0 && facades?.taskSpaces === "object" && facades?.browser === "object",
						path: attach.cliPath ?? cfg.egoBin,
						exitCode: outcome.exitCode,
						...faceFields,
						...facades ? { facades } : {}
					};
				} catch (err$1) {
					return {
						ok: true,
						available: false,
						path: "",
						exitCode: null,
						...faceFields,
						error: describeSpawnFailure(err$1)
					};
				}
			});
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_status",
			kind: "other",
			rawInput: null
		})
	}));
}
/** `bcdp_auth_flush` — force persistent login cookies down to the disk profile. */
function registerAuthFlush(ctx, cfg, reg) {
	reg(defineTool({
		name: "bcdp_auth_flush",
		description: "Force all persistent login cookies in the agent browser to be written to the on-disk profile. Call this after login (or before ending a browsing task) so the login survives a later DSH/browser restart — Chrome only flushes cookies to disk on graceful close, this nudges it to persist them now.",
		parameters: {},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					total: { type: "integer" },
					flushed: { type: "integer" },
					degraded: { type: "boolean" },
					error: { type: "string" }
				}
			},
			render: renderText
		},
		timeoutMs: 1e4,
		execute: async () => withEgoLock(async () => {
			try {
				const { readFile: readFile$1 } = await import("node:fs/promises");
				const e = process.env;
				const isWin = process.platform === "win32";
				const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || "" : homedir());
				const stateDir = e.EGO_LINUX_STATE_DIR || (isWin ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + "\\ego-lite-linux" : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`);
				let port = null;
				try {
					const state$1 = JSON.parse(await readFile$1(`${stateDir}/dsh-browser-cdp.cast.json`, "utf8"));
					port = typeof state$1.port === "number" ? state$1.port : null;
				} catch {
					port = null;
				}
				if (port === null) return {
					ok: false,
					error: "no live ego-cast worker (browser not running)"
				};
				const jbody = await (await fetch(`http://127.0.0.1:${port}/api/flush`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}",
					signal: AbortSignal.timeout(8e3)
				})).json();
				const degraded = defaultAttachCache.get().engine === "lightpanda";
				return {
					ok: !!jbody.ok && !degraded,
					total: jbody.total ?? 0,
					flushed: jbody.flushed ?? 0,
					...degraded ? {
						degraded: true,
						error: "engine-unsupported: Lightpanda has no Storage.flushCookies — cookies persist only while the engine process is alive"
					} : {},
					...!degraded && jbody.error !== void 0 ? { error: jbody.error } : {}
				};
			} catch (err$1) {
				return {
					ok: false,
					error: String(err$1?.message || err$1)
				};
			}
		}),
		presentCall: () => ({
			card: "generic",
			title: "bcdp_auth_flush",
			kind: "other",
			rawInput: null
		})
	}));
}
/** `bcdp_login_import` — copy login cookies from the system browser (issue #46). */
function registerLoginImport(ctx, cfg, reg) {
	reg(defineTool({
		name: "bcdp_login_import",
		description: "Import login cookies from the system browser (Chrome/Edge/Brave) into the agent browser via CDP passthrough, so sites open logged in. Run dryRun first, then import explicit domains; logins persist in the profile. Cookie values are never shown.",
		parameters: {
			source: {
				type: "string",
				description: "chrome | edge | brave | auto (default auto)."
			},
			domains: {
				type: "json",
				description: "Domains to import, e.g. [\"bilibili.com\"] (subdomains included). Omit = all cookies; prefer an explicit list."
			},
			profile: {
				type: "string",
				description: "Source profile dir, e.g. \"Default\" (default: first profile)."
			},
			closeSource: {
				type: "boolean",
				description: "true = gracefully close a running source browser first (tabs restore); false = return an actionable error (default)."
			},
			dryRun: {
				type: "boolean",
				description: "true = report what would be imported; write nothing."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					source: { type: "string" },
					profile: { type: "string" },
					dryRun: { type: "boolean" },
					totalRead: { type: "integer" },
					matched: { type: "integer" },
					written: { type: "integer" },
					domains: { type: "json" },
					closedSource: { type: "boolean" },
					restoredFromBackup: { type: "boolean" },
					error: { type: "string" }
				}
			},
			render: renderText
		},
		timeoutMs: 6e4,
		execute: async (args) => withEgoLock(async () => {
			try {
				const domains = Array.isArray(args.domains) ? args.domains.map(String) : void 0;
				const source = typeof args.source === "string" && args.source !== "" ? args.source : "auto";
				if (![
					"chrome",
					"edge",
					"brave",
					"auto"
				].includes(source)) return {
					ok: false,
					error: `invalid source "${source}" — expected chrome|edge|brave|auto`
				};
				return await importLoginCookies({
					source,
					domains,
					profile: typeof args.profile === "string" && args.profile !== "" ? args.profile : void 0,
					closeSource: args.closeSource === true,
					dryRun: args.dryRun === true
				}, { subprocess: ctx.subprocess });
			} catch (err$1) {
				return {
					ok: false,
					error: String(err$1?.message || err$1)
				};
			}
		}),
		presentCall: () => ({
			card: "generic",
			title: "bcdp_login_import",
			kind: "other",
			rawInput: null
		})
	}));
}
/**
* R2 — refuse a `@N` that claims to come from a generation we no longer hold.
*
* Nothing used to enforce the "prefer loc= over @N" advice: each bcdp_* call is
* a fresh subprocess with a fresh ref map, so an `@N` from an older snapshot
* did not miss — it resolved to whatever element holds that number NOW, and the
* click landed on the wrong control. A silent wrong-target action is more
* expensive than a failure, because everything after it is reasoning built on a
* false premise.
*
* Returns a failure payload to return INSTEAD of running the script, or null to
* proceed. Only the ref form is checked: a `loc=` / CSS / xpath selector is
* resolved against the live page and cannot be stale.
*/
function staleRefFailure(args) {
	const snapId = str(args.snapId, "").trim();
	if (snapId === "") return null;
	const selector = str(args.selector, "").trim();
	if (!(/^@\d+$/.test(selector) || /^ref=\d+$/.test(selector))) return null;
	if (isKnown(snapId)) return null;
	return {
		ok: false,
		code: "STALE_REF",
		retry: "reobserve",
		actionSent: false,
		text: `${selector} comes from snapId "${snapId}", which is no longer one of the last two snapshots. Refs renumber on every snapshot, so that number now belongs to a different element — acting on it would click the wrong thing. Take a fresh bcdp_snapshot and use its refs, or use the loc= from the snapshot you already have (locs are stable across calls).`,
		hint: "bcdp_snapshot returns snapId; pass the CURRENT one, or omit snapId and re-observe."
	};
}
/** The structured action tools that drive `ego-browser nodejs`. */
function registerActionTools(ctx, cfg, reg) {
	const t = (opts) => defineEgoTool(ctx, cfg, {
		...opts,
		afterExecute: (args, result) => {
			if (!result || result.ok === false) return;
			const a = args;
			const op = typeof a?.op === "string" ? a.op.trim() : "";
			if (opts.name === "bcdp_space" && op === "open") cfg.spaceTracker.opened(args, result);
			else if (opts.name === "bcdp_space" && op === "close") cfg.spaceTracker.closed(a.name, result.done);
			else if (a && a.space !== void 0 && a.space !== "") cfg.spaceTracker.selected(a.space);
			opts.afterExecute?.(args, result);
		}
	});
	const spaceParam = {
		type: "string",
		description: "Task-space name or numeric id; defaults to the most recently opened or explicitly selected space."
	};
	reg(t({
		name: "bcdp_space",
		description: "Task space: op=open (or reuse) | close | list | handoff | takeover | window. Omitting `space` targets THIS session's own space (dsh-agent-<sessionId8>), so concurrent sessions never share a browsing context. Pass `space:'default'` only for the ONE shared slot; never create numbered spaces. Profile persists across restarts unless isolateSpaces is on; ask the user if login is needed. handoff yields control to the human; takeover resumes agent control. op=window form:headed|headless|headless-shell restarts the browser in that shape and reopens the space's URL; unsaved input is lost.",
		parameters: {
			op: {
				type: "string",
				required: true,
				description: "\"open\" | \"close\" | \"list\" | \"handoff\" | \"takeover\" | \"window\" | \"dialog\"."
			},
			headed: {
				type: "boolean",
				description: "op=window: legacy boolean, true = window. Prefer form."
			},
			form: {
				type: "string",
				description: "op=window: \"headed\" | \"headless\" | \"headless-shell\". Wins over headed; reply carries overrode:\"headed\"."
			},
			name: {
				type: "string",
				description: "op=open/close: task-space name. Omit for this session's own space; pass 'default' only for the ONE shared slot. op=handoff/takeover: default = this session's space."
			},
			keep: {
				type: "boolean",
				description: "op=close: keep the live page open (default false: close it)."
			},
			scenario: {
				type: "string",
				description: "op=dialog: file-picker | client-certificate | permission-bubble."
			},
			value: {
				type: "string",
				description: "op=dialog: the file path to paste into the picker."
			},
			space: spaceParam
		},
		hostExecute: async (args, exec) => {
			const op = str(args.op, "").trim();
			if (op === "dialog") {
				const scenario = str(args.scenario, "").trim();
				const support = new DesktopSupport({
					caller: "bcdp_dialog",
					origin: "bcdp_space",
					reason: scenario
				});
				const page = { evaluate: async (expr) => {
					const body = "const __bcdpDialogValue = await page.evaluate(" + JSON.stringify(expr) + ");\nconsole.log(JSON.stringify(__bcdpDialogValue));";
					const r = await runEgoScript(ctx.subprocess, body, exec, cfg, 2e4);
					if (!r.ok) throw new Error(r.error ?? "the page evaluation failed");
					return r.value;
				} };
				try {
					return {
						op: "dialog",
						...await runDialogScenario(scenario, page, support, { value: str(args.value, "") || void 0 })
					};
				} finally {
					support.close();
				}
			}
			if (op !== "window") return void 0;
			const headed = args.headed;
			const form = str(args.form, "").trim();
			if (form === "" && typeof headed !== "boolean") return {
				ok: false,
				op: "window",
				error: "bcdp_space op=window requires form:\"headed\"|\"headless\"|\"headless-shell\" (or headed:true|false); nothing was changed"
			};
			return {
				op: "window",
				...await switchBrowserMode(ctx, cfg, {
					...typeof headed === "boolean" ? { headed } : {},
					...form === "" ? {} : { form },
					space: str(args.space, "")
				}, { signal: exec?.signal })
			};
		},
		beforeExecute: async (args) => {
			if (str(args.op, "").trim() !== "handoff") return;
			await maybeUpgradeToHeaded(ctx, cfg, "handoff");
		},
		buildScript: (args) => {
			const send = (expr) => `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`;
			const op = str(args.op, "").trim();
			const name$1 = str(args.name, str(args.space, cfg.activeSpace));
			if (op === "open") return `${useSpace(str(args.name, cfg.activeSpace))}` + send(`{ ok: true, op: 'open', id: task.id ?? null, name: task.name ?? ${j(str(args.name, cfg.activeSpace))} }`);
			if (op === "close") return `const res = await taskSpaces.complete(${j(name$1)}, { keep: ${bool(args.keep, false)} })\n` + send(`{ ok: true, op: 'close', done: !!res.done, skipped: !!res.skipped, reason: res.skipped ? ${j("target space was not agent-owned")} : null }`);
			if (op === "list") return `const __sp = await taskSpaces.list()\n` + send(`{ ok: true, op: 'list', spaces: __sp.map(s => ({ id: s.id ?? null, name: s.name ?? null, ownership: s.ownership ?? null })) }`);
			if (op === "handoff") return `${useSpace(name$1)}const __h = await taskSpaces.handOff(${j(name$1)})\n` + send(`{ ok: true, op: 'handoff', name: ${j(name$1)}, done: !!__h.done, skipped: __h.skipped ?? null, hint: 'user now has control; ask them to confirm before calling op=takeover' }`);
			if (op === "takeover") return `await taskSpaces.takeOver(${j(name$1)})\nconst __info = await page.info()\n` + send(`{ ok: true, op: 'takeover', name: ${j(name$1)}, page: __info }`);
			return send(`{ ok: false, reason: ${j("bcdp_space: op must be one of open|close|list|handoff|takeover")} }`);
		},
		afterExecute: (args, result) => {
			if (!result || result.ok !== true) return;
			const op = str(args.op, "").trim();
			if (op === "handoff") panelLease.acquire("human");
			else if (op === "takeover") panelLease.release();
		}
	}));
	reg(t({
		name: "bcdp_snapshot",
		description: "Read the page as text: the semantic tree annotated with [ref=N, loc=...] selectors usable by bcdp_click / bcdp_fill. Prefer `loc=` over `@N` across calls: locs are stable, refs renumber each snapshot. Unnamed controls carry hint=\"icon:…|img:…|data-testid:…|in:<row>\" (a lead, not a name). Trim with depth/maxElements/interactive; cuts report truncated + total.",
		parameters: {
			space: spaceParam,
			scope: {
				type: "string",
				description: "scope: 'full_page' (default) | 'only_within_viewport'; 'subtree' captures only `root`'s subtree."
			},
			root: {
				type: "string",
				description: "scope='subtree': the node to capture - a `loc=` token (stable across calls) or a ref like '@12' from a fresh snapshot."
			},
			maxChars: {
				type: "integer",
				description: "tabbit only: char budget 256..20000."
			},
			depth: {
				type: "integer",
				description: "1..20: stop below this indent (truncated: depth)."
			},
			maxElements: {
				type: "integer",
				description: "1..1000 (default 200); total counts all."
			},
			interactive: {
				type: "boolean",
				description: "false also keeps visible/status text."
			},
			snapId: {
				type: "string",
				description: "Generation of the @N; omit = current."
			},
			sinceSnapId: {
				type: "string",
				description: "Return only the delta against this snapshot."
			}
		},
		afterExecute: (args, result) => {
			const value = result;
			if (!value || value.ok === false) return;
			const snapId = typeof value.snapId === "string" ? value.snapId : "";
			if (snapId === "") return;
			const ids = Array.isArray(value.refs) ? value.refs.filter((id) => typeof id === "number") : [];
			const linePairs = Array.isArray(value.lines) ? value.lines : [];
			const lines = /* @__PURE__ */ new Map();
			for (const pair of linePairs) if (Array.isArray(pair) && typeof pair[0] === "number" && typeof pair[1] === "string") lines.set(pair[0], pair[1]);
			const generation = remember(snapId, ids, lines);
			value.refCount = ids.length;
			delete value.refs;
			delete value.lines;
			const sinceSnapId = str(args.sinceSnapId, "").trim();
			if (sinceSnapId !== "") {
				const delta = deltaBetween(sinceSnapId, generation);
				if (delta === null) {
					value.deltaMissing = sinceSnapId;
					return;
				}
				value.delta = delta;
				value.text = renderDelta(delta);
			}
		},
		buildScript: (args) => {
			const scope = str(args.scope, "");
			const send = (expr) => `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`;
			const depth = Math.trunc(num(args.depth, 0));
			const interactive = args.interactive === void 0 ? void 0 : bool(args.interactive, true);
			const maxElements = Math.trunc(num(args.maxElements, 0));
			const SNAP_OPTS = `includeStableLocator: true${(depth > 0 ? `, depth: ${depth}` : "") + (maxElements > 0 ? `, maxElements: ${maxElements}` : "") + (interactive === false ? ", interactive: false" : "")}`;
			if (scope === "subtree") {
				const rootArg = str(args.root, "").trim();
				if (rootArg === "") return send(`{ ok: false, reason: 'bcdp_snapshot: root (a ref such as @N, or a loc=css:…) is required for scope=subtree' }`);
				const resolver = `((raw, refs) => {
  const want = raw.replace(/^loc=/, '').trim()
  if (want !== '' && want !== 'unstable') {
    const byLoc = refs.find(r => r.loc != null && String(r.loc).replace(/^loc=/, '') === want)
    if (byLoc && byLoc.backendNodeId != null) return byLoc.backendNodeId
  }
  const id = raw.replace(/^@/, '').trim()
  const byRef = refs.find(r => String(r.refId) === id)
  return byRef ? byRef.backendNodeId ?? null : null
})(${j(rootArg)}, s.refs ?? [])`;
				return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}let s = await page.snapshotRaw({ ${SNAP_OPTS} })\nlet tries = 0\nwhile (!(s.content ?? '') && tries < 3) { await page.waitForTimeout(400); s = await page.snapshotRaw({ ${SNAP_OPTS} }); tries++ }\nconst __bn = ${resolver}\nif (__bn === null) { ${send(`{ ok: false, root: ${j(rootArg)}, reason: 'subtree root not present in the current snapshot; take a fresh full snapshot and use a loc= (survives across calls) or a ref @N from it' }`)} }\nelse { const sub = await page.snapshotRaw({ scope: 'subtree', root: __bn, ${SNAP_OPTS} }); const stext = sub.content ?? '';\nconsole.log('${SENTINEL}' + JSON.stringify(stext === ''\n  ? { ok: false, root: ${j(rootArg)}, backendNodeId: __bn, text: stext, reason: 'subtree capture came back empty' }\n  : { ok: true, snapId: ${j(mintSnapId())}, root: ${j(rootArg)}, backendNodeId: __bn, text: stext, tries,      truncated: sub.truncated === true,      ...(sub.truncatedReason ? { truncatedReason: sub.truncatedReason } : {}),      ...(Array.isArray(sub.refs) ? { refs: sub.refs.map(r => r.backendNodeId) } : {}),      ...(typeof sub.total === 'number' ? { total: sub.total } : {}) })) }\n`;
			}
			const call = scope === "" ? `await page.snapshotRaw({ ${SNAP_OPTS} })` : `await page.snapshotRaw({ scope: ${j(scope)}, ${SNAP_OPTS} })`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}let s = ${call}\nlet tries = 0\nwhile (!(s.content ?? '') && tries < 3) { await page.waitForTimeout(400); s = ${call}; tries++ }\nconst text = s.content ?? ''\nconsole.log('${SENTINEL}' + JSON.stringify(text === ''\n  ? { ok: false, text, tries, reason: 'snapshot returned no content after retries (page may be blank, still loading, or the browser dropped)' }\n  : { ok: true, snapId: ${j(mintSnapId())}, text, tries, truncated: s.truncated === true,      ...(s.truncatedReason ? { truncatedReason: s.truncatedReason } : {}),      ...(Array.isArray(s.refs) ? { refs: s.refs.map(r => r.backendNodeId) } : {}),      ...(typeof s.total === 'number' ? { total: s.total } : {}) }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_console",
		description: "Read the page's console output and uncaught exceptions (ring buffer, 200 entries). op=drain (default) reads and clears; op=peek does not clear. Obscura only: it holds a live CDP session. Elsewhere the call refuses rather than returning an empty log.",
		parameters: {
			op: {
				type: "string",
				description: "drain (default) | peek."
			},
			space: spaceParam
		},
		hostExecute: async (_args, _exec) => {
			if (runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link)?.exec) return void 0;
			return {
				ok: false,
				code: "BACKEND_UNSUPPORTED",
				retry: "never",
				actionSent: false,
				text: "bcdp_console needs a persistent CDP session to subscribe to Runtime.consoleAPICalled / Runtime.exceptionThrown, and this channel starts a fresh one-shot runtime per call - the subscription would end before any event arrived. It is supported on the obscura channel.",
				hint: "Capture it yourself: bcdp_js with window.__err = []; window.addEventListener(\"error\", e => window.__err.push(String(e.message))); window.addEventListener(\"unhandledrejection\", e => window.__err.push(String(e.reason))); BEFORE the action, then read window.__err after it."
			};
		},
		buildScript: () => `console.log('${SENTINEL}' + JSON.stringify({ ok: false, code: 'BACKEND_UNSUPPORTED', reason: 'bcdp_console is answered on the host; this script should never run' }))\n`
	}));
	reg(t({
		name: "bcdp_navigate",
		description: "Open a URL in the task space, or switch to the existing tab for it (prefer reuse over duplicates). Waits for document load, returns page info.",
		tabRevive: true,
		parameters: {
			url: {
				type: "string",
				required: true,
				description: "Absolute URL to open (omit if reload)."
			},
			reload: {
				type: "boolean",
				description: "Reload the current tab (no url needed)."
			},
			ignoreCache: {
				type: "boolean",
				description: "With reload: bypass cache."
			},
			wait: {
				type: "boolean",
				description: "Wait for document load (default true)."
			},
			timeout: {
				type: "number",
				description: "Load wait timeout in ms (default 20000)."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const u = str(args.url, "");
			if (bool(args.reload, false)) return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}const __ok = await page.reload({ ignoreCache: ${bool(args.ignoreCache, false)}, waitUntil: ${j(bool(args.wait, true) ? "load" : "commit")}, timeout: ${num(args.timeout, 2e4)} })\nconst pginfo = await page.info()\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, reloaded: true, loaded: __ok !== false, page: pginfo }))\n`;
			if (u === "") return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reused: false, page: null, reason: 'bcdp_navigate: url is required' }))\n`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}const __existing = __tabs.find(t => t.url.split('#')[0] === ${j(u.split("#")[0])})\nconst tab = __existing\n  ? (__existing.active === true ? __existing : await browser.switchTab(__existing.targetId))\n  : await page.goto(${j(u)}, { wait: ${bool(args.wait, true)}, timeout: ${num(args.timeout, 2e4)} })\nconst pginfo = await page.info()\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, reused: !!__existing, page: pginfo }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_click",
		description: "Click an element: CSS/xpath/loc/ref selector, or viewport x+y coordinates. A dialog the click opens (alert/confirm/prompt) is settled by this SAME call and reported in page.lastDialog.",
		parameters: {
			selector: {
				type: "string",
				description: "CSS/xpath/loc/ref=N from bcdp_snapshot; required unless x,y."
			},
			x: {
				type: "number",
				description: "Viewport x for a coordinate click."
			},
			y: {
				type: "number",
				description: "Viewport y for a coordinate click."
			},
			label: {
				type: "string",
				description: "Short action label, e.g. \"click submit\"."
			},
			double: {
				type: "boolean",
				description: "Double-click instead of single."
			},
			dialog: {
				type: "string",
				description: "Settle a dialog this click opens: 'dismiss' (default) | 'accept'."
			},
			dialogText: {
				type: "string",
				description: "Prompt text, with dialog:'accept'."
			},
			snapId: {
				type: "string",
				description: "Generation of the @N; stale = fail."
			},
			space: spaceParam
		},
		hostExecute: async (args) => staleRefFailure(args) ?? void 0,
		buildScript: (args) => {
			const sel = str(args.selector, "");
			const x = args.x;
			const y = args.y;
			if (sel === "" && !(typeof x === "number" && typeof y === "number")) throw new Error("bcdp_click: provide either `selector` (CSS/xpath/loc/ref from bcdp_snapshot) or both `x` and `y` viewport coordinates");
			const dbl = bool(args.double, false);
			let action;
			if (sel !== "") {
				const labelOpt = str(args.label, "") !== "" ? `{ label: ${j(str(args.label, ""))} }` : "";
				action = dbl ? `await page.locator(${j(sel)}).dblclick(${labelOpt})` : `await page.locator(${j(sel)}).click(${labelOpt})`;
			} else action = dbl ? `await page.mouse.dblclick(${x}, ${y})` : `await page.mouse.click(${x}, ${y})`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${dialogAcceptAction(args, action)}const pginfo = await page.info()\n${dialogAcceptMark(args)}console.log('${SENTINEL}' + JSON.stringify({ ok: true, double: ${dbl}, page: pginfo }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_fill",
		description: "Type text into an input field. Target with a CSS selector, xpath=..., loc=..., or ref=N from bcdp_snapshot.",
		parameters: {
			selector: {
				type: "string",
				required: true,
				description: "CSS selector, xpath=..., loc=..., or ref=N for the input."
			},
			text: {
				type: "string",
				required: true,
				description: "Text to type into the field."
			},
			snapId: {
				type: "string",
				description: "Generation of the @N; stale = fail."
			},
			space: spaceParam
		},
		hostExecute: async (args) => staleRefFailure(args) ?? void 0,
		buildScript: (args) => `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}await page.locator(${j(str(args.selector, ""))}).fill(${j(str(args.text, ""))})\nconst pginfo = await page.info()\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, page: pginfo }))\n`
	}));
	reg(t({
		name: "bcdp_js",
		description: "Evaluate a JavaScript expression in the current page and return its JSON-serializable value (e.g. \"document.title\", \"document.querySelectorAll('a').length\"). One expression only; multi-step: use bcdp_script; raw protocol: use bcdp_cdp.",
		parameters: {
			expression: {
				type: "string",
				required: true,
				description: "JavaScript expression string to evaluate in the page."
			},
			space: spaceParam
		},
		buildScript: (args) => `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${SAFE_FN}const result = await page.evaluate(${j(safeEvalWrap(str(args.expression, "")))})\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, result: safe(result) }))\n`
	}));
	reg(t({
		name: "bcdp_cdp",
		description: "Issue a raw CDP command on the page target, e.g. cdp(\"Page.handleJavaScriptDialog\", { accept: true }). Prefer a structured tool when one exists; page JS belongs to bcdp_js.",
		parameters: {
			method: {
				type: "string",
				required: true,
				description: "CDP method name, e.g. Page.handleJavaScriptDialog."
			},
			params: {
				type: "object",
				additionalProperties: true,
				description: "CDP method parameters object."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const params = args.params;
			const call = params !== void 0 && params !== null ? `await cdp(${j(str(args.method, ""))}, ${j(params)})` : `await cdp(${j(str(args.method, ""))})`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${SAFE_FN}const result = ${call}\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, result: safe(result) }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_screenshot",
		description: "Capture a screenshot of the current page (or of a single element if selector is given). Returns the file path of the saved PNG, which you can then read with a vision/image tool.",
		parameters: {
			selector: {
				type: "string",
				description: "Optional CSS selector of an element to screenshot instead of the whole page."
			},
			path: {
				type: "string",
				description: "Optional absolute output path for the PNG."
			},
			hideCursor: {
				type: "boolean",
				description: "Hide the agent cursor overlay during capture (default true) so the PNG is clean."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const sel = str(args.selector, "");
			const pth = str(args.path, "");
			const hideCursor = args.hideCursor !== false;
			const shot = sel !== "" ? `await page.locator(${j(sel)}).screenshot(${pth ? `{ path: ${j(pth)} }` : ""})` : `await page.screenshot(${pth ? `{ path: ${j(pth)} }` : ""})`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${hideCursor ? `try { if (ego && ego.hideCursor) await ego.hideCursor() } catch {}\nawait new Promise(r => setTimeout(r, 60))\n` : ""}let path\ntry { path = ${shot} } finally { ${hideCursor ? `try { if (ego && ego.showCursor) await ego.showCursor() } catch {}` : ""} }\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, path }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_page_info",
		description: "Return the current page info: url, title, viewport size (w, h), scroll offsets (sx, sy) and device metrics (pw, ph). `page.dialog` = a dialog still open in the SAME call (never a standalone one); `page.lastDialog` = the one this call settled. Also reports `humanCheck` (detected / kind / signals) and `needsHuman` — true when a person must clear a CAPTCHA or verification wall before the page will go further. `needsHuman` is a REPORT, not a pause: the call still succeeds and nothing is blocked, so ask the user to complete it (or use bcdp_wait_for_human). `canPromote` names the argument that would (`headed`); a hint, never an automatic promotion.",
		parameters: { space: spaceParam },
		buildScript: (args) => pageInfoScript(`${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`, SENTINEL, j(HUMAN_CHECK_PROBE))
	}));
	reg(t({
		name: "bcdp_tab",
		description: "Manage tabs: op=list|current|new|switch|close. new opens/reuses a tab at url; switch/close take a `target` (targetId or URL substring). Will not close the last tab.",
		parameters: {
			op: {
				type: "string",
				required: true,
				description: "\"list\" | \"current\" | \"new\" | \"switch\" | \"close\"."
			},
			url: {
				type: "string",
				description: "Absolute URL for op=new (reuses a matching tab)."
			},
			target: {
				type: "string",
				description: "targetId or URL substring for switch / close."
			},
			wait: {
				type: "boolean",
				description: "op=new: wait for load (default true)."
			},
			timeout: {
				type: "number",
				description: "op=new: load timeout ms (default 20000)."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const send = (expr) => `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`;
			const op = str(args.op, "").trim();
			const head = useSpace(str(args.space, cfg.activeSpace));
			if (op === "list") return head + `const __tabs = await browser.listTabs()\n` + send(`{ ok: true, tabs: __tabs.map(t => ({ targetId: t.targetId, title: t.title, url: t.url, active: !!t.active, index: t.index })) }`);
			if (op === "current") return head + `const __cur = await browser.currentTab()\n` + send(`{ ok: true, tab: __cur }`);
			if (op === "new") {
				const u = str(args.url, "");
				if (u === "") return send(`{ ok: false, reason: 'bcdp_tab: url is required for op=new' }`);
				return head + `const __t = await browser.openOrReuseTab(${j(u)}, { wait: ${bool(args.wait, true)}, timeout: ${num(args.timeout, 2e4)} })\n` + send(`{ ok: true, tab: __t }`);
			}
			if (op === "switch" || op === "close") {
				const t$1 = str(args.target, "");
				if (t$1 === "") return send(`{ ok: false, reason: ${j("bcdp_tab: target (targetId or URL substring) is required for op=" + op)} }`);
				const find = `const __tabs = await browser.listTabs()\nconst __t = __tabs.find(x => x.targetId === ${j(t$1)}) ?? __tabs.find(x => (x.url || '').includes(${j(t$1)}))\n`;
				if (op === "switch") return head + find + `if (!__t) { ${send(`{ ok: false, reason: 'bcdp_tab: no tab matches switch target ' + ${j(t$1)} }`)} }\nelse { await browser.switchTab(__t.targetId); const pginfo = await page.info(); ${send(`{ ok: true, tab: { ...__t, active: true }, page: pginfo }`)} }\n`;
				return head + find + `if (!__t) { ${send(`{ ok: false, reason: 'bcdp_tab: no tab matches close target ' + ${j(t$1)} }`)} }\nelse if (__tabs.length <= 1) { ${send(`{ ok: false, reason: 'refusing to close the last tab: open another tab first' }`)} }\nelse { const __closed = await browser.closeTab(__t.targetId); const __after = await browser.listTabs(); ${send(`{ ok: true, closed: __closed, count: __after.length, tabs: __after.map(t => ({ targetId: t.targetId, url: t.url, active: !!t.active })) }`)} }\n`;
			}
			return send(`{ ok: false, reason: ${j("bcdp_tab: op must be one of list|current|new|switch|close")} }`);
		}
	}));
	reg(t({
		name: "bcdp_wait",
		description: "Wait. op=duration (fixed ms) | selector (element appears/disappears) | url (navigation) | response (network reply) | load (page load state) | function (in-page expression becomes truthy) | request (network request) | event (a download). selector takes `selector` + optional `state` (visible|attached|hidden|detached); url takes `pattern`; response takes `url` + optional `body` (none|text|json); load takes `state` (load|domcontentloaded|networkidle); function takes `expression`; request takes `url`. `timeout` in ms (default 10000; page-level ops load/function/request/event default 30000). Every op except duration accepts `space`.",
		parameters: {
			op: {
				type: "string",
				required: true,
				description: "\"duration\" | \"selector\" | \"url\" | \"response\" | \"load\" | \"function\" | \"request\" | \"event\"."
			},
			ms: {
				type: "number",
				description: "op=duration: milliseconds to wait (default 1000)."
			},
			selector: {
				type: "string",
				description: "op=selector: CSS selector to wait for, e.g. '.results' or '[data-id=done]'."
			},
			state: {
				type: "string",
				description: "op=selector: \"visible\" (default) | \"attached\" | \"hidden\" | \"detached\". op=load: \"load\" (default) | \"domcontentloaded\" | \"networkidle\"."
			},
			pattern: {
				type: "string",
				description: "op=url: URL/glob to match (e.g. '/login?done', 'https://*/post/*', or a /regex/)."
			},
			url: {
				type: "string",
				description: "op=response: URL/glob/regex, e.g. '/api/search'. op=request: URL substring / glob / regex."
			},
			body: {
				type: "string",
				description: "op=response: 'none' (default) | 'text' | 'json'."
			},
			expression: {
				type: "string",
				description: "op=function: in-page JS expression evaluated until truthy."
			},
			timeout: {
				type: "number",
				description: "Wait in ms (default 10000; page-level ops default 30000)."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const send = (expr) => `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`;
			const op = str(args.op, "").trim();
			const asked = num(args.timeout, 0);
			const to = asked > 0 ? asked : 1e4;
			const pageTo = asked > 0 ? asked : 3e4;
			const head = `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`;
			if (op === "duration") {
				const ms = Math.max(0, num(args.ms, 1e3));
				return `await page.waitForTimeout(${ms})\n` + send(`{ ok: true, op: 'duration', waitedMs: ${ms} }`);
			}
			if (op === "selector") {
				const sel = str(args.selector, "").trim();
				if (sel === "") return send(`{ ok: false, op: 'selector', waited: false, reason: 'bcdp_wait: selector is required for op=selector' }`);
				return head + `await page.waitForSelector(${j(sel)}, { state: ${j(str(args.state, "visible"))}, timeout: ${to} })\n` + send(`{ ok: true, op: 'selector', waited: true, selector: ${j(sel)}, state: ${j(str(args.state, "visible"))} }`);
			}
			if (op === "url") {
				const p = str(args.pattern, "").trim();
				if (p === "") return send(`{ ok: false, op: 'url', reached: false, reason: 'bcdp_wait: pattern is required for op=url' }`);
				return head + `const __ok = await page.waitForURL(${j(p)}, { timeout: ${to} }).catch(() => false)\nconst __u = await page.url()\n` + send(`{ ok: !!__ok, op: 'url', reached: !!__ok, url: __u }`);
			}
			if (op === "response") {
				const u = str(args.url, "").trim();
				if (u === "") return send(`{ ok: false, op: 'response', reason: 'bcdp_wait: url is required for op=response' }`);
				const mode = str(args.body, "none");
				const wantBody = mode === "text" || mode === "json";
				return head + `const __res = await page.waitForResponse(${j(u)}, { timeout: ${to}, includeBuffered: true })\n${wantBody ? `const __body = ${mode === "json" ? "await __res.json().catch(()=>null)" : "await __res.text().catch(()=>null)"}\n` : ""}` + send(`{ ok: true, op: 'response', url: __res.url(), status: __res.status()${wantBody ? ", body: __body" : ""} }`);
			}
			if (op === "load") return head + `const __ok = await page.waitForLoadState(${j(str(args.state, "load"))}, { timeout: ${pageTo} })\n` + send(`{ ok: !!__ok, op: 'load', state: ${j(str(args.state, "load"))}, reason: __ok ? null : 'timed out: load state not reached within ${pageTo}ms' }`);
			if (op === "function") {
				const expr = str(args.expression, "").trim();
				if (expr === "") return send(`{ ok: false, op: 'function', reason: 'bcdp_wait: expression is required for op=function' }`);
				return head + `const __v = await page.waitForFunction(${j(safeEvalWrap(expr, true))}, undefined, { timeout: ${pageTo} })\n` + send(`{ ok: !!__v, op: 'function', value: __v === false ? null : __v, reason: __v === false ? 'timed out: expression never became truthy within ${pageTo}ms' : null }`);
			}
			if (op === "request") {
				const u = str(args.url, "").trim();
				if (u === "") return send(`{ ok: false, op: 'request', reason: 'bcdp_wait: url is required for op=request' }`);
				return head + `try { const __req = await page.waitForRequest(${j(u)}, { timeout: ${pageTo} })\n` + send(`{ ok: true, op: 'request', url: __req.url(), method: __req.method() }`) + `} catch (e) { ${send(`{ ok: false, op: 'request', reason: String(e && e.message || e) }`)} }\n`;
			}
			if (op === "event") return head + `try { const __ev = await page.waitForEvent('download', { timeout: ${pageTo} })\nconst __p = await __ev.path().catch(() => null)\n` + send(`{ ok: true, op: 'event', event: 'download', suggestedFilename: __ev.suggestedFilename(), url: __ev.url(), path: __p }`) + `} catch (e) { ${send(`{ ok: false, op: 'event', reason: String(e && e.message || e) }`)} }\n`;
			return send(`{ ok: false, reason: ${j("bcdp_wait: op must be one of duration|selector|url|response|load|function|request|event")} }`);
		}
	}));
	reg(t({
		name: "bcdp_key",
		description: "Press a key/combo ('Enter', 'Tab', 'Control+a', 'Escape') or type text character-by-character. A dialog the press opens is settled by this SAME call and reported in page.lastDialog.",
		parameters: {
			key: {
				type: "string",
				description: "Key/combo: 'Enter', 'Control+c', 'ArrowDown', 'F5' (ignored when text is given)."
			},
			text: {
				type: "string",
				description: "Type this text instead (keyboard.type)."
			},
			via: {
				type: "string",
				description: "text mode: 'type' (default, per-character) | 'insert' (keyboard.insertText, faster for long strings)."
			},
			dialog: {
				type: "string",
				description: "Settle a dialog this press opens: 'dismiss' (default) | 'accept'."
			},
			dialogText: {
				type: "string",
				description: "Prompt text, with dialog:'accept'."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const txt = str(args.text, "");
			const k = str(args.key, "").trim();
			if (txt !== "") {
				const action = `await page.keyboard.${str(args.via, "type") === "insert" ? "insertText" : "type"}(${j(txt)})`;
				if (dialogAcceptRequested(args)) return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${dialogAcceptAction(args, action)}const pginfo = await page.info()\n${dialogAcceptMark(args)}console.log('${SENTINEL}' + JSON.stringify(pginfo.lastDialog ? { ok: true, typed: ${j(txt)}, page: pginfo } : { ok: true, typed: ${j(txt)} }))\n`;
				return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${action}\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, typed: ${j(txt)} }))\n`;
			}
			if (k === "") return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_key: provide key or text to type' }))\n`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${dialogAcceptAction(args, `await page.keyboard.press(${j(k)})`)}const pginfo = await page.info()\n${dialogAcceptMark(args)}console.log('${SENTINEL}' + JSON.stringify({ ok: true, key: ${j(k)}, page: pginfo }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_hover",
		description: "Move the pointer over an element (CSS selector / ref) or to viewport coordinates. Triggers CSS :hover, dropdowns and mouseenter handlers.",
		parameters: {
			selector: {
				type: "string",
				description: "CSS selector, xpath=..., loc=..., or ref=N for the element."
			},
			x: {
				type: "number",
				description: "Viewport x (only with y)."
			},
			y: {
				type: "number",
				description: "Viewport y (only with x)."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const sel = str(args.selector, "");
			const hasXY = typeof args.x === "number" && typeof args.y === "number";
			if (sel === "" && !hasXY) return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_hover: provide selector or both x and y' }))\n`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` + (sel !== "" ? `await page.locator(${j(sel)}).hover()\n` : `await page.mouse.move(${args.x}, ${args.y})\n`) + `console.log('${SENTINEL}' + JSON.stringify({ ok: true }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_read_element",
		description: "Read one element: text, HTML, value, an attribute, or visible/enabled/count.",
		parameters: {
			selector: {
				type: "string",
				required: true,
				description: "CSS selector of the target."
			},
			what: {
				type: "string",
				description: "'text' (default) | 'html' | 'value' | 'attribute' | 'visible' | 'enabled' | 'count'."
			},
			attribute: {
				type: "string",
				description: "Attribute name when what=attribute."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const sel = str(args.selector, "").trim();
			const what = str(args.what, "text");
			if (sel === "") return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_read_element: selector is required' }))\n`;
			const selExpr = `page.locator(${j(sel)})`;
			let expr;
			switch (what) {
				case "html":
					expr = `await ${selExpr}.innerHTML()`;
					break;
				case "value":
					expr = `await ${selExpr}.inputValue()`;
					break;
				case "attribute":
					expr = `await ${selExpr}.getAttribute(${j(str(args.attribute, ""))})`;
					break;
				case "visible":
					expr = `await ${selExpr}.isVisible()`;
					break;
				case "enabled":
					expr = `await ${selExpr}.isEnabled()`;
					break;
				case "count":
					expr = `await ${selExpr}.count()`;
					break;
				default: expr = `await ${selExpr}.textContent()`;
			}
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${SAFE_FN}const __v = ${expr}\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, what: ${j(what)}, selector: ${j(sel)}, value: safe(__v) }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_select",
		description: "Choose an option in a <select> dropdown by value, label, or index (a single value or an array for multi-select).",
		parameters: {
			selector: {
				type: "string",
				required: true,
				description: "CSS selector of the <select> element."
			},
			value: {
				type: "json",
				description: "The option: a string value/label, or {value:'..'}, {label:'..'}, {index:n}, or an array of these for multi-select."
			},
			snapId: {
				type: "string",
				description: "Generation of the @N; stale = fail."
			},
			space: spaceParam
		},
		hostExecute: async (args) => staleRefFailure(args) ?? void 0,
		buildScript: (args) => `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}await page.locator(${j(str(args.selector, ""))}).selectOption(${j(args.value ?? "")})\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, select: ${j(str(args.selector, ""))} }))\n`
	}));
	reg(t({
		name: "bcdp_drag",
		description: "Drag an element to a target (Playwright dragTo) or drag the pointer through coordinates. Use for sliders, sortable rows, and drag-drop zones.",
		parameters: {
			from: {
				type: "string",
				description: "CSS selector of the element to drag from."
			},
			to: {
				type: "string",
				description: "CSS selector of the drop target (used with from)."
			},
			points: {
				type: "array",
				items: { type: "number" },
				description: "Alternative: a flat list of [x1,y1,x2,y2,...] viewport coordinates to drag the mouse through."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const pts = Array.isArray(args.points) ? args.points.map(Number).filter((n) => Number.isFinite(n)) : [];
			const hasEl = str(args.from, "") !== "" && str(args.to, "") !== "";
			if (!hasEl && pts.length < 4) return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_drag: provide from+to selectors, or at least 4 points (x1,y1,x2,y2)' }))\n`;
			const action = hasEl ? `await page.locator(${j(str(args.from, ""))}).dragTo(page.locator(${j(str(args.to, ""))}))\n` : humanizeEnabled() ? buildHumanizedDrag(pts) : `const __pts = ${j(pts)}\nconst __coords=[];for(let __i=0;__i<__pts.length;__i+=2){__coords.push([__pts[__i],__pts[__i+1]])}\nawait page.mouse.drag(__coords)\n`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` + action + `console.log('${SENTINEL}' + JSON.stringify({ ok: true }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_scroll",
		description: "Scroll the page: by pixel deltas (wheel), or bring an element into view (scrollIntoView).",
		parameters: {
			deltaX: {
				type: "number",
				description: "Horizontal scroll delta (wheel) in px."
			},
			deltaY: {
				type: "number",
				description: "Vertical scroll delta (wheel) in px."
			},
			selector: {
				type: "string",
				description: "CSS selector to scroll into view (primary if given)."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const hasSelector = str(args.selector, "") !== "";
			const hasDelta = Number.isFinite(args.deltaX) || Number.isFinite(args.deltaY);
			if (!hasSelector && !hasDelta) return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_scroll: provide deltaX/deltaY or a selector' }))\n`;
			const action = hasSelector ? `await page.locator(${j(str(args.selector, ""))}).scrollIntoViewIfNeeded()\n` : `await page.mouse.wheel(${num(args.deltaX, 0)}, ${num(args.deltaY, 300)})\n`;
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}const __s0 = await page.info()\n` + action + `let __prev = __s0
let __p = __prev
let __settled = false
for (let __i = 0; __i < 8 && __i * 50 < 400; __i++) {
  await new Promise((r) => setTimeout(r, 50))
  __p = await page.info()
  if (__p.sx === __prev.sx && __p.sy === __prev.sy) { __settled = true; break }
  __prev = __p
}
const __before = { x: __s0.sx ?? null, y: __s0.sy ?? null }
const __after = { x: __p.sx ?? null, y: __p.sy ?? null }
const __moved = __before.x !== __after.x || __before.y !== __after.y
console.log('${SENTINEL}' + JSON.stringify({ ok: true, before: __before, after: __after, moved: __moved, settled: __settled, atEnd: !__moved && __settled, deltaX: (__after.x ?? 0) - (__before.x ?? 0), deltaY: (__after.y ?? 0) - (__before.y ?? 0), scrollX: __after.x, scrollY: __after.y }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_upload",
		description: "Set files on a file <input> element (path-driven). Use to upload a dataset/attachment from a local path.",
		parameters: {
			selector: {
				type: "string",
				required: true,
				description: "CSS selector of the <input type=file> element."
			},
			path: {
				type: "string",
				required: true,
				description: "Absolute path of the file(s) to upload on this machine."
			},
			space: spaceParam
		},
		buildScript: (args) => `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}await page.locator(${j(str(args.selector, ""))}).setInputFiles(${j(str(args.path, ""))})\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, upload: ${j(str(args.selector, ""))} }))\n`
	}));
	const failFetch = (error) => ({
		ok: false,
		error: error.message,
		code: error.code,
		retry: error.retry
	});
	reg(t({
		name: "bcdp_download",
		description: "Get a file to disk. EVENT: triggerSelector/triggerScript, then wait for the download event. FETCH: linkSelector (one anchor — its CURRENT href) or url — the only lane for inline resources (e.g. an inline PDF), which never fire a download event. Fetch needs savePath; creates parent directories; never overwrites.",
		parameters: {
			triggerSelector: {
				type: "string",
				description: "EVENT lane: CSS selector of the button/link whose click starts the download."
			},
			triggerScript: {
				type: "string",
				description: "EVENT lane: JS snippet that triggers the download (runs before waiting)."
			},
			linkSelector: {
				type: "string",
				description: "FETCH: one anchor on the page; fetch its current href (no click, no navigation). Exclusive with url/trigger*; savePath required."
			},
			url: {
				type: "string",
				description: "FETCH: absolute http(s) URL fetched with the browser login state. Exclusive with linkSelector/trigger*; savePath required."
			},
			savePath: {
				type: "string",
				description: "Absolute path to write. Required for the fetch lane; extra copy for the event lane."
			},
			timeout: {
				type: "number",
				description: "Timeout in ms (default 30000)."
			},
			space: spaceParam
		},
		gate: (args) => {
			if (str(args.url, "") !== "" || str(args.linkSelector, "") !== "") return null;
			const eng = defaultAttachCache.get().engine;
			if (eng === "lightpanda") return "engine-unsupported: Lightpanda has no Page download events, bcdp_download cannot capture files. Use fetch() in-page instead.";
			if (eng === "tabbit") return "engine-unsupported: Tabbit CLI mode does not expose Playwright download events. Use page.fetch() in bcdp_script to download via browser network.";
			return null;
		},
		hostExecute: async (args, exec) => {
			const parsed = parseFetchSource(args);
			if (parsed.ok === false) return failFetch(parsed);
			if (parsed.enabled === false) return void 0;
			const endpoint = await resolveDownloadEndpoint(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link ?? null);
			if (endpoint.ok === false) return failFetch(endpoint);
			let targetUrl = parsed.mode === "url" ? parsed.url : "";
			if (parsed.mode === "link") {
				const probe$6 = await runWithStaleSpaceRetry(ctx, cfg, { signal: exec?.signal }, () => buildHrefProbeScript({
					pre: useSpace(str(args.space, cfg.activeSpace)) + ensureRealTab(),
					selector: parsed.linkSelector,
					sentinel: SENTINEL
				}));
				if (!probe$6.ok) return failFetch(downloadError("probe-failed", "the href probe did not run (" + String(probe$6.error ?? "no output") + "). Confirm a page is open with bcdp_page_info, then retry, or pass an absolute url."));
				const href = parseHrefProbe(parseSentinel(mergeCliOutput(probe$6)));
				if (href.ok === false) return failFetch(href);
				targetUrl = href.href;
			}
			const fetched = await fetchUrlBytes({
				wsUrl: endpoint.wsUrl,
				url: targetUrl,
				timeoutMs: num(args.timeout, 3e4)
			});
			if (fetched.ok === false) return failFetch(fetched);
			const saved = await saveBytes({
				savePath: parsed.savePath,
				bytes: fetched.bytes,
				contentType: fetched.contentType
			});
			if (saved.ok === false) return failFetch(saved);
			return {
				ok: true,
				mode: "fetch",
				path: saved.path,
				url: fetched.finalUrl,
				status: fetched.status,
				contentType: fetched.contentType,
				bytes: saved.bytes,
				via: fetched.via
			};
		},
		buildScript: (args) => buildEventDownloadScript({
			pre: useSpace(str(args.space, cfg.activeSpace)) + ensureRealTab(),
			sentinel: SENTINEL,
			triggerSelector: str(args.triggerSelector, ""),
			triggerScript: str(args.triggerScript, ""),
			savePath: str(args.savePath, ""),
			timeoutMs: num(args.timeout, 3e4)
		})
	}));
	reg(t({
		name: "bcdp_check",
		description: "Check (tick) or uncheck a checkbox/radio element. Does nothing if already in the desired state.",
		parameters: {
			selector: {
				type: "string",
				required: true,
				description: "CSS selector of the checkbox/radio."
			},
			checked: {
				type: "boolean",
				description: "true=check (default), false=uncheck."
			},
			snapId: {
				type: "string",
				description: "Generation of the @N; stale = fail."
			},
			space: spaceParam
		},
		hostExecute: async (args) => staleRefFailure(args) ?? void 0,
		buildScript: (args) => {
			const chk = bool(args.checked, true);
			return `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}await page.locator(${j(str(args.selector, ""))}).${chk ? "check" : "uncheck"}()\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, checked: ${chk} }))\n`;
		}
	}));
	reg(t({
		name: "bcdp_dialog",
		description: "Accept or dismiss a native browser dialog (alert/confirm/prompt), optionally supplying text for a prompt. Use right after the action that triggers the dialog.",
		parameters: {
			accept: {
				type: "boolean",
				description: "true=Accept/OK (default), false=Dismiss/Cancel."
			},
			text: {
				type: "string",
				description: "Text to type into a prompt dialog."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const accept = bool(args.accept, true);
			const text = str(args.text, "");
			const params = `{ accept: ${accept}${text !== "" ? `, promptText: ${j(text)}` : ""} }`;
			return `const __out = { ok: true, handled: false, accept: ${accept}, error: null, wedged: false, target: null, hint: null }\ntry {\n${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}const __r = await cdp("Page.handleJavaScriptDialog", ${params}, undefined, 4000).catch((e) => ({ error: String((e && e.message) || e) }))\n__out.handled = !!(__r && !__r.error)\n__out.error = (__r && __r.error) || null\n} catch (e) { __out.error = String((e && e.message) || e) }\nif (!__out.handled) {\n  const __tabs = await browser.listTabs().catch(() => [])\n  const __active = __tabs.find((t) => t.active === true) || __tabs[0] || null\n  __out.target = __active ? { targetId: __active.targetId, url: __active.url } : null\n  const __enable = await cdp("Page.enable", {}, undefined, 2000).then(() => true).catch(() => false)\n  const __live = await cdp("Runtime.evaluate", { expression: "1+1", returnByValue: true }, undefined, 2000).then(() => true).catch(() => false)\n  __out.wedged = !__enable && !__live\n  __out.hint = __out.wedged ? ${j(DIALOG_WEDGED_HINT)} : ${j(DIALOG_OWNERSHIP_HINT)}\n}\nconsole.log('${SENTINEL}' + JSON.stringify(__out))\n`;
		}
	}));
	reg(t({
		name: "bcdp_http",
		description: "Make an HTTP request and return status + body. Default runs in the page's browser context; mode=server uses Node-side fetch.server (may crash on the vendored ego-linux Windows runtime, so prefer browser mode). To render a page use bcdp_navigate; server mode is not bound by page CORS.",
		parameters: {
			url: {
				type: "string",
				required: true,
				description: "Absolute URL to request."
			},
			method: {
				type: "string",
				description: "HTTP method (default GET)."
			},
			headers: {
				type: "object",
				additionalProperties: true,
				description: "Request headers, e.g. { 'Content-Type': 'application/json' }."
			},
			body: {
				type: "string",
				description: "Request body (POST/PUT)."
			},
			timeout: {
				type: "number",
				description: "Timeout in ms (default 20000)."
			},
			mode: {
				type: "string",
				description: "'browser' (default) or 'server' (Node-side fetch)."
			},
			credentials: {
				type: "string",
				description: "Browser mode: 'include' sends the profile's cookies cross-origin; 'omit'/'same-origin' also accepted. Default: engine default."
			},
			space: spaceParam
		},
		buildScript: (args) => {
			const opts = {
				method: str(args.method, "GET"),
				headers: args.headers && typeof args.headers === "object" ? args.headers : {},
				timeout: num(args.timeout, 2e4)
			};
			if (str(args.body, "") !== "") opts.body = str(args.body, "");
			const mode = str(args.mode, "browser");
			const cred = str(args.credentials, "");
			if (mode !== "server" && (cred === "include" || cred === "omit" || cred === "same-origin")) opts.credentials = cred;
			return `${mode === "server" ? "" : `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`}${SAFE_FN}const __r = await fetch.${mode === "server" ? "server" : "browser"}(${j(str(args.url, ""))}, ${j(opts)})\nconst __status = typeof __r.status !== "undefined" ? __r.status : 200\nlet __body = null\ntry { __body = typeof __r.text === "function" ? await __r.text() : (typeof __r === "string" ? __r : JSON.stringify(safe(__r))) } catch { __body = null }\nconsole.log('${SENTINEL}' + JSON.stringify({ ok: true, mode: ${j(mode)}, status: __status, body: __body, url: ${j(str(args.url, ""))} }))\n`;
		}
	}));
}
/** Register bcdp_help / bcdp_doctor / bcdp_script. */
function registerHelpAndDoctor(ctx, cfg, reg, tiers) {
	reg(defineTool({
		name: "bcdp_captcha",
		description: "Check the current page for a human-verification (CAPTCHA) challenge — reCAPTCHA / hCaptcha / Cloudflare / Turnstile — and return { detected, kind }. If detected=true, ALERT THE USER that they must complete the verification in the 'ego lite - agent' browser window (it is the same live session shown in the watch panel), then continue after they have.",
		parameters: { space: {
			type: "string",
			description: "Task-space name or numeric id; defaults to the configured defaultSpace."
		} },
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					detected: {
						type: "boolean",
						required: true
					},
					kind: { oneOf: [{ type: "string" }, { type: "null" }] },
					promoted: { type: "boolean" },
					promotedWhy: { type: "string" },
					engine: { type: "string" },
					rendering: { type: "string" }
				}
			},
			render: renderText
		},
		timeoutMs: 15e3,
		execute: async (args, exec) => {
			const base = await withEgoLock(async () => {
				cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
				markEgoToolCall(callingSessionId(exec), "bcdp_captcha");
				pendingViewport = cfg;
				const result = await runWithStaleSpaceRetry(ctx, cfg, { signal: exec?.signal }, () => humanCheckScript(str(args.space, cfg.activeSpace)));
				if (!result.ok) return {
					ok: false,
					detected: false,
					kind: null,
					error: result.error
				};
				const hc = (parseSentinel(mergeCliOutput(result)) || {}).humanCheck;
				return {
					ok: true,
					detected: !!hc?.detected,
					kind: hc?.kind ?? null,
					...defaultAttachCache.get().engine === "lightpanda" ? {
						engine: "lightpanda",
						rendering: "text"
					} : {}
				};
			});
			if (base.ok !== true || base.detected !== true) return base;
			const promotion = await maybeUpgradeToHeaded(ctx, cfg, "captcha");
			return {
				...base,
				promoted: promotion.promoted,
				...promotion.promoted ? {} : { promotedWhy: promotion.skipped ?? promotion.error ?? "could not promote" }
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_captcha",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_wait_for_human",
		description: "Block until a human clears a CAPTCHA / completes a login or 2FA on the page, and (optionally) until `selector` appears as the \"done\" signal. Say what you need in the conversation FIRST (\"solve it in the ego-LITE window — plain Chrome, NO space button, not your ego app — I will wait\"), then call this. Returns { needed, resolved, waitedMs, polls, detected, kind, url }. A timeout is NOT an error: resolved=false means \"still not done\" — report back and call again, or escalate with bcdp_space({op:\"handoff\"}) for a full takeover. This is a deliberate blocking poll, NOT an approval flow.",
		parameters: {
			space: {
				type: "string",
				description: "Task-space name or numeric id; defaults to the active space."
			},
			selector: {
				type: "string",
				description: "Optional CSS selector that signals completion (e.g. \".dashboard\"); the poll succeeds once the challenge is gone AND this element exists."
			},
			timeoutMs: {
				type: "number",
				description: "Max wait in ms (default 120000, capped at 300000)."
			},
			reason: {
				type: "string",
				description: "Short human-readable reason (shown in the tool card; not enforced)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					needed: {
						type: "boolean",
						required: true
					},
					resolved: {
						type: "boolean",
						required: true
					},
					waitedMs: {
						type: "number",
						required: true
					},
					polls: { type: "number" },
					detected: { type: "boolean" },
					kind: { oneOf: [{ type: "string" }, { type: "null" }] },
					url: { oneOf: [{ type: "string" }, { type: "null" }] },
					hint: { type: "string" }
				}
			},
			render: renderText
		},
		timeoutMs: 32e4,
		beforeExecute: async () => {
			await maybeUpgradeToHeaded(ctx, cfg, "wait_for_human");
		},
		execute: async (args, exec) => withEgoLock(async () => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_wait_for_human");
			pendingViewport = cfg;
			const timeoutMs = Math.max(1e3, Math.min(3e5, num(args.timeoutMs, 12e4)));
			const selector = str(args.selector, "");
			const result = await runWithStaleSpaceRetry(ctx, cfg, { signal: exec?.signal }, () => waitForHumanScript(str(args.space, cfg.activeSpace), {
				timeoutMs,
				selector
			}));
			if (!result.ok) return {
				ok: false,
				needed: false,
				resolved: false,
				waitedMs: 0,
				polls: 0,
				error: result.error,
				hint: "the wait call failed before polling; retry once"
			};
			const p = parseSentinel(mergeCliOutput(result)) || {};
			const resolved = !!p.resolved;
			return {
				ok: true,
				needed: !!p.needed,
				resolved,
				waitedMs: typeof p.waitedMs === "number" ? p.waitedMs : 0,
				polls: typeof p.polls === "number" ? p.polls : 0,
				detected: !!p.detected,
				kind: p.kind ?? null,
				url: p.url ?? null,
				hint: resolved ? "human cleared the challenge; continue with the task" : "still waiting — ask the user again, call bcdp_wait_for_human again, or use bcdp_space op=handoff for a full takeover"
			};
		}),
		presentCall: (args) => {
			const r = str(args?.reason, "");
			return {
				card: "generic",
				title: r ? `bcdp_wait_for_human — ${r}` : "bcdp_wait_for_human",
				kind: "other",
				rawInput: null
			};
		}
	}));
	reg(defineTool({
		name: "bcdp_help",
		description: "Start here before any browser work. Returns the live backend, task space and which bcdp_* tiers are unlocked, plus a per-topic guide via `topic` (a category like overview/navigate/form/wait/login/script, or a tool name such as bcdp_click). Load the `bcdp-browser` skill for workflows and recovery recipes.",
		parameters: { topic: {
			type: "string",
			description: "Category or tool name to look up; omitted/all returns the overview index."
		} },
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					topic: {
						type: "string",
						required: true
					},
					text: {
						type: "string",
						required: true
					},
					backend: { type: "string" },
					space: { type: "string" },
					injection: { type: "string" },
					windowForm: { type: "string" }
				}
			},
			render: renderText
		},
		timeoutMs: 1e4,
		execute: async (args, exec) => {
			tiers.pulse(callingSessionId(exec), exec.agent);
			const surface = tiers.surface();
			const backend$1 = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? "none";
			const space = cfg.activeSpace;
			const formNow = windowFormOf(cfg);
			const injection = `mode=${cfg.toolInjection} live=${surface.live.length} sealed=${surface.sealed.length}`;
			const runtime = `backend=${backend$1} · space=${space} · form=${describeWindowForm(formNow)} · ${injection}`;
			const q = str(args.topic, "").trim().toLowerCase();
			const key = Object.prototype.hasOwnProperty.call(EGO_HELP_INDEX, q) ? q : "";
			const text = key ? EGO_HELP_INDEX[key] : q ? `未找到 topic "${q}"。可选 ` + Object.keys(EGO_HELP_INDEX).filter((k) => k !== "overview").join(", ") + "\n\noverview: " + EGO_HELP_INDEX.overview : EGO_HELP_INDEX.overview;
			return {
				ok: true,
				topic: q || "overview",
				text: `${runtime}\n\n${text}`,
				backend: backend$1,
				space,
				injection,
				windowForm: formNow ?? ""
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_help",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_doctor",
		description: "Preflight the ego-browser environment: vendored runtime present, Chrome/Edge/Brave candidates, state dir, CDP/browser.json, ego-cast worker, task spaces. Run first when the browser fails to start (update, reboot, port conflict) or before a long session.",
		parameters: {},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					report: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: 25e3,
		execute: async (_args, exec) => {
			tiers.pulse(callingSessionId(exec), exec.agent);
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			const lines = [];
			{
				const s = tiers.surface();
				const key = judgeConfigured({
					jevKey: cfg.jevKey,
					layaKey: cfg.layaKey
				});
				lines.push(`tool injection: mode=${cfg.toolInjection} browse=${cfg.toolBrowse ? "open" : "sealed"} extended=${cfg.toolExtended ? "open" : "sealed"} escape=${cfg.toolEscape ? "open" : "sealed"} judge=${cfg.toolJudge ? "open" : "sealed"} judgeKey=${key ? "set" : "none"} active=${tiers.active() ? "yes" : "no"} — live ${s.live.length} / sealed ${s.sealed.length}`);
				lines.push(tiers.gateLine());
			}
			lines.push(`activation: ${cfg.activationSource} (headed=${cfg.activeTargetIdHeaded || "none"} headless=${cfg.activeTargetIdHeadless || "none"})`);
			{
				const stats = snapshotStats();
				const skip = Object.entries(stats.tick?.byReason ?? {}).filter(([reason]) => reason !== "ran" && reason !== "scheduled").sort((a, b) => b[1] - a[1])[0];
				lines.push(`auto sources: probe=${stats.probe?.passes ?? 0} run(s), last ${stats.probe?.lastLatencyMs ?? 0}ms | ticks ${stats.tick?.ran ?? 0}/${stats.tick?.scheduled ?? 0} ran, dropped=${stats.tick?.dropped ?? 0}` + (skip ? ` (top skip: ${skip[0]}×${skip[1]})` : "") + ` | frames=${stats.frame?.total ?? 0}` + (stats.tick?.consistent === false ? " ⚠ tick counters inconsistent" : "") + (stats.lastError ? ` | last error: ${stats.lastError}` : ""));
			}
			lines.push(scopeProbeLine());
			lines.push(`tabbit receipts: ${describeReceipts(tabbitReceipts, _tabbitLastTaskName)}`);
			{
				const reasons = snapshotStats().frame.byReason;
				lines.push(`frame: ok=${reasons.ok ?? 0} skipped=${reasons.skipped ?? 0} dropped-busy=${reasons["dropped-busy"] ?? 0} backoff=${reasons.backoff ?? 0} no-owner=${reasons["no-owner"] ?? 0}`);
			}
			lines.push(`egoBin: ${cfg.egoBin}`);
			try {
				lines.push(`egoBin exists: ${existsSync(cfg.egoBin)}`);
			} catch {
				lines.push("egoBin exists: n/a");
			}
			{
				const active$1 = effectiveChannel(cfg).effective?.link;
				const userOwnedKind = active$1 !== void 0 && runtimeOfLink(active$1)?.ownsUserBrowser === true ? active$1.kind : null;
				let bjPort = null;
				let bjPid = null;
				let bjProfile = "";
				try {
					const raw = readFileSync(join(resolveEgoStateDir(process.env), "browser.json"), "utf8");
					const j$2 = JSON.parse(raw);
					if (typeof j$2.port === "number") bjPort = j$2.port;
					if (typeof j$2.pid === "number") bjPid = j$2.pid;
					if (typeof j$2.profileDir === "string") bjProfile = j$2.profileDir;
				} catch {}
				const alive = bjPort !== null && bjPid !== null && (() => {
					try {
						process.kill(bjPid, 0);
						return true;
					} catch {
						return false;
					}
				})();
				lines.push(runtimeIdentityLine({
					userOwnedKind,
					liteAlive: alive,
					litePid: bjPid,
					litePort: bjPort,
					liteProfile: bjProfile || join(resolveEgoStateDir(process.env), "profile")
				}));
			}
			const chrome = findChromeBinary();
			const configured = cfg.chromePath;
			if (configured) lines.push(`browser binary: ${configured} (from settings)`);
			else lines.push(`browser binary: ${chrome || "(none found — set chromePath in settings, or set EGO_LINUX_CHROME, or install Chrome/Edge/Brave)"}`);
			const cliArgs = filterArgs(cfg.runtimeArgs ?? "", EGO_CLI_BLOCKED);
			const chrArgs = filterArgs(cfg.chromeArgs ?? "", CHROME_BLOCKED);
			lines.push(`runtimeArgs (effective): ${cliArgs.length ? cliArgs.join(" ") : "(none)"}`);
			const attachNow = defaultAttachCache.get();
			const channel = effectiveChannel(cfg);
			lines.push(`channel: ${channel.effective ? `${channel.effective.link.label} [${channel.effective.link.id}] (${channel.effective.reason}${channel.effective.demotedId ? `, over ${channel.effective.demotedId}` : ""})` : "(none — activate a link or enable one)"}`);
			{
				const formNow = windowFormOf(cfg);
				const caps = capabilitiesFor(attachNow.engine ?? "unknown", cfg.moliLayout ?? "mock", formNow ?? void 0);
				lines.push(`window form: ${describeWindowForm(formNow)} (hasWindow=${caps.hasWindow})` + (channel.effective ? ` — link=${channel.effective.link.id}` : ""));
			}
			lines.push(`remote CDP: ${cfg.remoteEnabled === false ? "DISABLED by switch (sequence preserved)" : "enabled"}`);
			lines.push(`attach: ${attachNow.status}${attachNow.endpointSource ? ` (source: ${attachNow.endpointSource})` : ""}${attachNow.endpoint ? ` @ ${attachNow.endpoint}` : ""}`);
			const cliPoll = getCliPollStatus();
			const frameSource = getAttachEndpoint() ? "screencast (CDP)" : cliPoll.running ? `cli-poll (3s interval, seq ${cliPoll.frameSeq}${cliPoll.lastFrameAgeMs !== null ? `, last frame ${cliPoll.lastFrameAgeMs}ms ago` : ", no frame yet"})` : cfg.cliFramePollEnabled === false ? "none (cliFramePollEnabled off)" : "none";
			lines.push(`frame source: ${frameSource}`);
			{
				const h = cliPoll.health;
				if (h !== null) lines.push(`poller health: ${h.stale ? "STALE" : "fresh"}  attempts=${h.attempts} ok=${h.ok}  skip{in-flight=${h.skippedInFlight} busy=${h.skippedBusy} no-space=${h.skippedNoSpace}}  timeout=${h.timeouts} no-sentinel=${h.noSentinel} watchdog=${h.watchdogResets}  last=${h.lastOutcome}`);
			}
			{
				const d = getCliFrameDiag();
				if (d !== null) lines.push(`last frame try: exit=${d.exitCode ?? "n/a"} stdout=${d.stdoutLen}B sentinel=${d.hasSentinel}${d.stderrTail !== "" ? ` stderr=${JSON.stringify(d.stderrTail)}` : ""}`);
			}
			{
				const sid = callingSessionId(exec);
				const pollSpace = cfg.spaceTracker.lastActiveSpace();
				lines.push(`session scope: id=${sid ?? "(none → global slot)"} thisCallSpace=${cfg.activeSpace} pollerObserves=${pollSpace ?? "(null: poller will skip / no default registered)"} defaultSpace=${cfg.defaultSpace} isolateSpaces=${cfg.isolateSpaces}`);
			}
			if (attachNow.engine !== void 0) lines.push(`engine: ${attachNow.engine}`);
			if (attachNow.engine === "lightpanda") lines.push("degraded on this engine: live view (no screencast) · panel pick (no Overlay/bindingCalled) · bcdp_download (no Page download events) · screenshots are PNG text-renders · auth_flush is a no-op");
			if (attachNow.engine === "lightpanda" || process.platform === "win32") lines.push(process.platform === "win32" ? "lightpanda on win32: no native build — use WSL2: `wsl --install` (admin), then inside WSL: `curl -fsSL https://pkg.lightpanda.io/install.sh | bash` + `lightpanda serve --host 127.0.0.1 --port 9222`; WSL2 maps the port to Windows localhost, then add http://127.0.0.1:9222 as a CDP endpoint. Docker alternative: `docker run -d -p 127.0.0.1:9222:9222 lightpanda/browser:nightly`." : "lightpanda (linux/macOS): `curl -fsSL https://pkg.lightpanda.io/install.sh | bash` (installs to ~/.local/bin) then `lightpanda serve --host 127.0.0.1 --port 9222`.");
			const kindCount = (kind) => cfg.links.filter((link) => link.kind === kind).length;
			const dropped$1 = cfg.droppedEgoCli;
			lines.push(`links: ${cfg.links.length} (cdp ${kindCount("cdp")}, ego-cli ${kindCount(EGO_CLI_KIND)}, lightpanda ${kindCount(LP_KIND)}, obscura ${kindCount("obscura")}, moli ${kindCount(MOLI_KIND)})${dropped$1 > 0 ? ` — ${dropped$1} extra ego-cli row(s) dropped (local-only singleton)` : ""}`);
			if (kindCount(LP_KIND) > 0) {
				const lpRow = cfg.links.find((link) => link.kind === LP_KIND);
				lines.push(`lightpanda row: servePath=${lpRow?.servePath === void 0 || lpRow.servePath === "" ? "(auto: PATH —~/.local/bin; win32 via WSL2)" : lpRow.servePath} — headless quick-trial engine; headed kinds (CDP / local Chrome / ego CLI) are the manual-fallback backstop`);
			}
			if (kindCount(MOLI_KIND) > 0) {
				const moliRow = cfg.links.find((link) => link.kind === MOLI_KIND);
				const { discoverMoliBinary, moliBinaryVersion, localBrowserRecord: localBrowserRecord$1 } = await import("./launcher-BimPnhQm.js");
				const bin = discoverMoliBinary(moliRow?.servePath ?? "", process.platform, existsSync);
				const version = bin === "" ? "" : moliBinaryVersion(bin);
				lines.push(`moli row: servePath=${moliRow?.servePath === void 0 || moliRow.servePath === "" ? `(auto: ${bin === "" ? "not found — install moli yourself, the plugin never downloads it" : bin})` : moliRow.servePath} · layout=${moliRow?.layout ?? "mock"}${moliRow?.layout === "mock" || moliRow?.layout === void 0 ? " (no screenshot / screencast / coordinate input)" : ""}`);
				if (bin !== "") lines.push(`moli binary: ${bin} — version ${version === "" ? "(did not answer --version)" : version}`);
				const record = localBrowserRecord$1();
				if (record !== null && record.engine === "moli") {
					const alive = record.pid > 0 && await (async () => {
						try {
							process.kill(record.pid, 0);
							return true;
						} catch (x) {
							return x?.code === "EPERM";
						}
					})();
					lines.push(`moli serve: pid=${record.pid} alive=${alive} port=${record.port} profile=${record.storageDir ?? "(unrecorded)"} layout=${record.layout ?? "mock"} endpoint=${record.endpoint}`);
				} else lines.push("moli serve: (no managed record — nothing launched by this plugin yet)");
			}
			const cliLink = cfg.links.find((link) => link.kind === EGO_CLI_KIND);
			if (cliLink && cliLink.kind === EGO_CLI_KIND) {
				const resolved = resolveCliBinary({
					cliPath: storedCliPath(cliLink),
					bundled: VENDORED_EGO_BIN
				}, createSubprocessCliIo(ctx.subprocess));
				lines.push(resolved.ok ? `cli: ${resolved.path} (${resolved.origin}${attachNow.cliShape ? `, shape ${attachNow.cliShape}` : ""})` : `cli: (missing) — ${resolved.message}`);
			}
			const toolCount = ((EGO_HELP_INDEX["tools"] ?? "").match(/bcdp_/g) ?? []).length;
			const legacy = cfg.legacyEgoToolNames === true;
			lines.push(`naming: ${toolCount} bcdp_* tools; legacy ego_* aliases ${legacy ? "ON (mutually exclusive with the old dsh-ego-browser plugin)" : "OFF (coexists with the old dsh-ego-browser plugin)"}`);
			const upstream = findUpstreamPluginInstall();
			if (upstream !== "") lines.push(`conflict: old dsh-ego-browser installed at ${upstream} — only one plugin should drive the local ego browser (they would share its task spaces)`);
			const autoNoSandbox = process.platform !== "win32" && typeof process.geteuid === "function" && process.geteuid() === 0 && !chrArgs.some((a) => a === "--no-sandbox" || a === "--no-sandbox=true");
			const effArgs = autoNoSandbox ? ["--no-sandbox", ...chrArgs] : chrArgs;
			lines.push(`chromeArgs (effective, next cold start): ${effArgs.length ? effArgs.join(" ") : "(none)"}${autoNoSandbox ? " (--no-sandbox auto-added: running as root)" : ""}`);
			lines.push(describeBrowserProxy(cfg));
			lines.push(...await egressDoctorLines(cfg, ctx));
			lines.push(...obscuraFontDoctorLines(cfg));
			lines.push(describeChannelLadderLegend());
			const isWin = process.platform === "win32";
			const e = process.env;
			const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || "" : homedir());
			const stateDir = e.EGO_LINUX_STATE_DIR || (isWin ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + "\\ego-lite-linux" : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`);
			lines.push(`state dir: ${stateDir} (exists: ${existsSync(stateDir)})`);
			const bjson = `${stateDir}/browser.json`;
			let browserReport = "browser.json: (none — agent browser not running)";
			if (existsSync(bjson)) try {
				const { readFile: readFile$1 } = await import("node:fs/promises");
				const b = JSON.parse(await readFile$1(bjson, "utf8"));
				const alive = b.pid ? await (async () => {
					try {
						process.kill(b.pid, 0);
						return true;
					} catch (x) {
						return x?.code === "EPERM";
					}
				})() : false;
				browserReport = `browser.json: port=${b.port} pid=${b.pid} alive=${alive} headless=${b.headless}`;
			} catch (err$1) {
				browserReport = `browser.json: unreadable (${err$1?.message})`;
			}
			lines.push(browserReport);
			const tjson = `${stateDir}/task-spaces.json`;
			if (existsSync(tjson)) try {
				const { readFile: readFile$1 } = await import("node:fs/promises");
				const t = JSON.parse(await readFile$1(tjson, "utf8"));
				lines.push(`task spaces: ${(t.spaces || []).length}`);
			} catch {}
			lines.push("headless override: " + (e.EGO_LINUX_HEADLESS ? "yes (" + e.EGO_LINUX_HEADLESS + ")" : "no"));
			lines.push("npm/node: " + process.version);
			{
				const judge = judgeCfg();
				const runtime = buildJudgeRuntime(judge, { now: () => Date.now() });
				const ready = describeJudge(runtime).filter((line) => line.includes("ready")).length;
				lines.push(`judge: ${runtime.order.join(" -> ")} (${ready} http hop(s) ready)`);
				lines.push(`judge jev: ${judge.jevUrl === "" ? "not configured" : `${judge.jevUrl} key=${judge.jevKey === "" ? "MISSING" : "set"}`}`);
				lines.push(`judge laya: ${judge.layaUrl} key=${judge.layaKey === "" ? "MISSING (hop will be SKIPPED)" : "set"}`);
				lines.push(`judge budgets: chunk=${judge.chunkSize} steps=${judge.stepBudget} wall=${judge.wallMs}ms imageBytes=${judge.maxImageBytes === 0 ? "unbounded" : judge.maxImageBytes}`);
				lines.push(`judge worker: ${existsSync(RENDER_WORKER_BIN) ? RENDER_WORKER_BIN : `MISSING at ${RENDER_WORKER_BIN}`}`);
			}
			{
				let vault;
				try {
					const stateDir$1 = resolveEgoStateDir(process.env);
					const rows = await listDomains(stateDir$1);
					vault = {
						domains: rows.length,
						cookies: rows.reduce((sum, row$1) => sum + row$1.count, 0),
						path: join(stateDir$1, "cookie-vault.json")
					};
				} catch (error) {
					vault = { error: error instanceof Error ? error.message : String(error) };
				}
				const group = cfg.proxyGroup ?? [];
				const cached = group.length === 0 ? null : peekProxyProbeCache(group, cfg.proxyProbeTimeoutMs ?? 3e3);
				lines.push(...proxyGroupDoctorLines(cfg, cached, vault));
			}
			return {
				ok: true,
				report: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_doctor",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_vault",
		description: "Cookie vault + cookie bridge. op=list|purge|remove manage the stored domains (counts only, never values); op=capture|inject|bridge move cookies between CDP browsers through the vault. Needs CDP: without it the capture reports the degraded limit instead of silently keeping only the non-HttpOnly half.",
		parameters: {
			op: {
				type: "string",
				required: true,
				description: "list|purge|remove|capture|inject|bridge"
			},
			domain: {
				type: "string",
				description: "remove: bucket to forget."
			},
			domains: {
				type: "string",
				description: "Comma-separated carry list; empty = all."
			},
			sourceWsUrl: {
				type: "string",
				description: "capture/bridge: read-from CDP ws."
			},
			targetWsUrl: {
				type: "string",
				description: "inject/bridge: write-to CDP ws."
			},
			label: {
				type: "string",
				description: "capture: provenance tag."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					total: { type: "number" },
					removed: { type: "number" },
					captured: { type: "number" },
					injected: { type: "number" },
					skippedExpired: { type: "number" }
				}
			},
			render: renderText
		},
		timeoutMs: 3e4,
		execute: async (args) => runVaultOp(String(args.op ?? ""), args),
		presentCall: () => ({
			card: "generic",
			title: "bcdp_vault",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_proxy",
		description: "Inspect the proxy group: op=probe clears the cache and probes every candidate against the overseas (Google) and domestic (Baidu) endpoints, returning the matrix plus the pick for this mode; op=status reads the cached matrix without touching the network.",
		parameters: { op: {
			type: "string",
			required: true,
			description: "probe|status"
		} },
		output: {
			schema: {
				type: "object",
				additionalProperties: true,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					active: { type: "string" },
					degraded: { type: "boolean" }
				}
			},
			render: renderText
		},
		timeoutMs: 3e4,
		execute: async (args) => runProxyOp(String(args.op ?? ""), {
			group: cfg.proxyGroup ?? [],
			mode: cfg.proxyMode ?? "auto",
			timeoutMs: cfg.proxyProbeTimeoutMs ?? 3e3
		}),
		presentCall: () => ({
			card: "generic",
			title: "bcdp_proxy",
			kind: "other",
			rawInput: null
		})
	}));
	reg((() => {
		return defineTool({
			name: "bcdp_script",
			description: "Run an arbitrary `ego-browser nodejs` heredoc script in ONE invocation (page/…locator/browser/taskSpaces/site/fetch/cdp preloaded), and return structured {ok, stdout, stderr, result, durationMs, timedOut}. The task space is selected and a real (non-blank) tab activated for you before your script runs, so page.* works directly. Set verbatim:true runs the body with no preamble. For a single page expression use bcdp_js. On tabbit the body runs in the browser Playwright runtime: no taskSpaces/cdp()/fetch.*, verbatim refused. These scripts expose the vendored SDK (`taskSpaces`, `page.locator()`, global `cdp()`, `fetch.browser|server`) — NOT the official docs' `taskSpace()` / `page.click()`.",
			parameters: {
				script: {
					type: "string",
					required: true,
					description: "Full JS script body. You may end with console.log(JSON.stringify(payload)) — bare or prefixed with the sentinel — and it is returned as `result`. Without one, `output` still carries everything the script printed."
				},
				timeoutMs: {
					type: "integer",
					description: "Per-run timeout in ms (default plugin grace)."
				},
				verbatim: {
					type: "boolean",
					description: "Run the body verbatim with NO preamble (no task-space selection, no real-tab activation) — the retired bcdp_cli behaviour. Default false prepends the preamble so page.* works directly. In verbatim mode select the space yourself (`await taskSpaces.useOrCreate(name)`) before touching page.*."
				}
			},
			output: {
				schema: {
					type: "object",
					additionalProperties: false,
					properties: {
						ok: {
							type: "boolean",
							required: true
						},
						stdout: {
							type: "string",
							required: true
						},
						stderr: { type: "string" },
						output: {
							type: "string",
							description: "Merged stdout+stderr text of the CLI run. The ego CLI writes script output to stderr on Windows, so read this when `stdout` looks empty."
						},
						result: { type: "json" },
						durationMs: { type: "integer" },
						timedOut: { type: "boolean" },
						error: { type: "string" },
						backend: { type: "string" },
						resultTruncated: { type: "boolean" },
						hint: { type: "string" }
					}
				},
				render: renderText
			},
			timeoutMs: TOOL_TIMEOUT_MS,
			execute: async (args, exec) => {
				cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
				markEgoToolCall(callingSessionId(exec), "bcdp_script");
				pendingViewport = cfg;
				{
					const scriptRuntime = runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link);
					if (scriptRuntime?.exec) {
						const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? "")}`;
						return await scriptRuntime.exec({
							tool: "bcdp_script",
							args,
							task: tabName
						}) ?? {
							ok: false,
							text: "tabbit-cli is the active backend but bcdp_script dispatch failed unexpectedly. Not falling back to ego."
						};
					}
				}
				const timeoutMs = typeof args.timeoutMs === "number" && Number.isFinite(args.timeoutMs) && args.timeoutMs > 0 ? args.timeoutMs : void 0;
				const start = Date.now();
				const verbatimMode = bool(args.verbatim, false);
				const preamble = (body) => {
					if (verbatimMode) return body;
					if (/taskSpaces\s*\.\s*useOrCreate\s*\(/.test(body)) return body;
					return `${useSpace(cfg.activeSpace)}${ensureRealTab()}${body}`;
				};
				const result = await runWithStaleSpaceRetry(ctx, cfg, exec, () => preamble(str(args.script, "")), timeoutMs);
				const durationMs = Date.now() - start;
				if (!result.ok) return {
					ok: false,
					stdout: result.stdout,
					stderr: result.stderr,
					output: attachSessionHint(mergeCliOutput(result)),
					durationMs,
					timedOut: false,
					error: attachSessionHint(result.error)
				};
				const parsed = parseSentinel(mergeCliOutput(result));
				return {
					ok: true,
					stdout: result.stdout,
					stderr: result.stderr,
					output: mergeCliOutput(result),
					result: parsed ?? null,
					durationMs,
					timedOut: false
				};
			},
			presentCall: () => ({
				card: "generic",
				title: "bcdp_script",
				kind: "other",
				rawInput: null
			})
		});
	})());
	/**
	* The judge settings, read live off the runtime config.
	*
	* Assembled field-by-field here rather than carried as one object on `cfg`,
	* because `EgoRuntimeConfig` must stay structurally assignable to
	* `ResolvedConfig` (see the interface note) and a nested object would break
	* that. Each field is a live getter, so a settings edit lands on the next call.
	*/
	const judgeCfg = () => ({
		jevUrl: cfg.jevUrl,
		jevKey: cfg.jevKey,
		jevModel: cfg.jevModel,
		layaUrl: cfg.layaUrl,
		layaKey: cfg.layaKey,
		layaModel: cfg.layaModel,
		prefer: cfg.judgePrefer,
		chunkSize: cfg.jevChunkSize,
		maxImageBytes: cfg.jevMaxImageBytes,
		historyLimit: cfg.jevHistoryLimit,
		archiveImage: cfg.jevArchiveImage,
		evaluate: cfg.jevEvaluate,
		stepBudget: cfg.jevStepBudget,
		wallMs: cfg.jevWallMs
	});
	/** Build the intent from tool args. Hints stay hints — never selectors. */
	const intentFrom = (args) => {
		const hints = str(args.hints, "");
		const criteria = str(args.successCriteria, "");
		const stops = str(args.stopConditions, "");
		return {
			goal: str(args.goal, ""),
			kind: str(args.kind, "other") || "other",
			targetHints: hints === "" ? [] : hints.split("\n").map((line) => line.trim()).filter((line) => line !== ""),
			successCriteria: criteria === "" ? [] : criteria.split("\n").map((line) => line.trim()).filter((line) => line !== ""),
			stopConditions: stops === "" ? [] : stops.split("\n").map((line) => line.trim()).filter((line) => line !== ""),
			source: "user"
		};
	};
	/** The judge runtime, rebuilt per call so a settings edit takes effect now. */
	const judgeRuntimeOf = () => buildJudgeRuntime(judgeCfg(), { now: () => Date.now() });
	/**
	* The effects, bound to this plugin's worker + the live attach cache.
	*
	* `wsUrl` comes from the attach cache, which is the same source the panel's
	* badge reads. When it is empty there is no live browser and EVERY jev tool
	* must say so rather than failing later with a confusing worker error.
	*/
	const effectsOf = (judge, onFrame) => {
		const { attach } = effectiveChannel(cfg);
		return makeJudgeEffects({
			subprocess: ctx.subprocess,
			workerPath: RENDER_WORKER_BIN,
			wsUrl: attach.wsUrl,
			targetId: attach.targetId,
			...attach.engine === void 0 ? {} : { engine: attach.engine },
			judge,
			maxImageBytes: cfg.jevMaxImageBytes,
			candidateLimit: cfg.jevChunkSize,
			now: () => Date.now(),
			sleep: (ms) => new Promise((resolve$1) => {
				setTimeout(resolve$1, ms);
			}),
			...onFrame === void 0 ? {} : { onFrame }
		});
	};
	/** The browser must be attached before any frame exists. Shared by 3 tools. */
	const attachGate = () => {
		const { attach } = effectiveChannel(cfg);
		if (attach.wsUrl === "") return `no live browser: the activated link has no CDP endpoint yet. The plugin probes it automatically on mount and on settings changes; retry in a moment, or call bcdp_status with refresh:true to force a probe. (attach status=${attach.status}${attach.code === "" ? "" : `, code=${attach.code}`})`;
		return "";
	};
	reg(defineTool({
		name: "bcdp_jev_status",
		description: "Report the JEV/Laya judgement chain WITHOUT calling anything: which hops are configured, which will be skipped and why, thresholds, budgets, and the browser attach state. Run this first when judging fails.",
		parameters: {},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					text: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: 1e4,
		execute: async (_args, exec) => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_jev_status");
			pendingViewport = cfg;
			const judge = judgeCfg();
			const runtime = judgeRuntimeOf();
			const { attach } = effectiveChannel(cfg);
			const lines = [
				"judgement chain (priority order):",
				...describeJudge(runtime),
				"",
				`prefer (raw)      : ${judge.prefer}`,
				`prefer (parsed)   : ${runtime.order.join(" -> ")}`,
				`jev               : ${judge.jevUrl === "" ? "(not configured)" : judge.jevUrl} model=${judge.jevModel} key=${judge.jevKey === "" ? "MISSING" : "set"}`,
				`laya              : ${judge.layaUrl} model=${judge.layaModel} key=${judge.layaKey === "" ? "MISSING" : "set"}`,
				"",
				`chunk ceiling     : ${judge.chunkSize} candidates`,
				`image budget      : ${judge.maxImageBytes === 0 ? "unbounded (measured default)" : `${judge.maxImageBytes} B`}`,
				`history depth     : ${judge.historyLimit}`,
				`archive image     : ${judge.archiveImage ? "embedded" : "metadata only"}`,
				`loop budgets      : steps=${judge.stepBudget} wall=${judge.wallMs}ms captures=${DEFAULT_BUDGETS.captures}`,
				"",
				`browser attach    : ${attach.wsUrl === "" ? `NOT ATTACHED (status=${attach.status}${attach.code === "" ? "" : `, code=${attach.code}`})` : `${attach.endpoint} (${attach.endpointSource ?? "unknown"})`}`
			];
			if (judge.layaKey === "") lines.push("", "laya has no key, so that hop is SKIPPED — the chain is running on the offline rule hop alone.", "laya-api has no anonymous branch, so a keyless call is a guaranteed 401; skipping it is deliberate.", "", "To bring laya up locally:", "  1. start the sidecar (it serves 8000, and JevLoop's 7789 is a different tool):", "       ENGINE=laya LAYA_PRELOAD=true LAYA_DEVICE=cpu uvicorn laya_api.main:app", "     with ALLOW_DEV_LOGIN=true you can sign in without Google.", "  2. open http://localhost:8000, create an API key (it is shown once, format laya_...).", "  3. paste it into this panel's Laya key field and save.");
			return {
				ok: true,
				text: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_jev_status",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_jev_ask",
		description: "Assemble the JEV/Laya judgement request for the current page + intent; return it (dryRun) or send it.",
		parameters: {
			goal: {
				type: "string",
				required: true,
				description: "What we are trying to accomplish."
			},
			kind: {
				type: "string",
				description: "navigate | extract | fill | click | verify | other."
			},
			hints: {
				type: "string",
				description: "Target hint per line; never a selector."
			},
			successCriteria: {
				type: "string",
				description: "Success condition per line."
			},
			stopConditions: {
				type: "string",
				description: "Stop condition per line."
			},
			dryRun: {
				type: "boolean",
				description: "Assemble only, do not send (default true)."
			},
			includeImage: {
				type: "boolean",
				description: "Also return the base64 frame (default false)."
			},
			maxCandidates: {
				type: "integer",
				description: "Candidate ceiling for this call."
			},
			round: {
				type: "string",
				description: "'control' | 'chapter' | 'pick' (default control)."
			},
			chapter: {
				type: "string",
				description: "Chapter key for a 'pick' round, e.g. form#1."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					text: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: 6e4,
		execute: async (args, exec) => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_jev_ask");
			pendingViewport = cfg;
			const blocked = attachGate();
			if (blocked !== "") return {
				ok: false,
				text: blocked
			};
			if (str(args.goal, "") === "") return {
				ok: false,
				text: "bcdp_jev_ask: goal is required"
			};
			const judge = judgeCfg();
			const runtime = judgeRuntimeOf();
			const effects = effectsOf(runtime);
			let frame;
			try {
				frame = (await effects.capture()).frame;
			} catch (error) {
				return {
					ok: false,
					text: `capture failed: ${error instanceof Error ? error.message : String(error)}`
				};
			}
			const maxCandidates = num(args.maxCandidates, judge.chunkSize);
			const asked = str(args.round, "control");
			const roundKind = asked === "chapter" || asked === "pick" ? asked : "control";
			const chapterKey = str(args.chapter, "");
			let round;
			try {
				round = buildRound({
					frame,
					intent: intentFrom(args),
					round: roundKind,
					...chapterKey === "" ? {} : { chapterKey },
					config: {
						chunkSize: maxCandidates,
						maxImageBytes: judge.maxImageBytes,
						historyLimit: judge.historyLimit,
						archiveImageBudget: judge.archiveImage ? 1 : 0,
						model: judge.layaModel
					}
				});
			} catch (error) {
				return {
					ok: false,
					text: `could not assemble the ${roundKind} round: ${error instanceof Error ? error.message : String(error)}`
				};
			}
			const firstHttp = runtime.order.find((name$1) => name$1 === "jev" || name$1 === "laya");
			const assembland = firstHttp === void 0 ? null : assembleSystemOneBody({
				state: round.state,
				questions: round.questions,
				model: firstHttp === "jev" ? judge.jevModel : judge.layaModel
			}, {
				name: firstHttp,
				baseUrl: firstHttp === "jev" ? judge.jevUrl : judge.layaUrl
			});
			const chaptersInFrame = chaptersOf(frame.dom.nodes);
			const lines = [
				`round      : ${round.round}`,
				`frame      : ${frame.frameId}  ${frame.viewport.width}x${frame.viewport.height} @${frame.viewport.devicePixelRatio}x`,
				`page       : ${frame.target.url}`,
				`candidates : ${frame.dom.nodes.length}${frame.dom.truncated ? " (TRUNCATED)" : ""}`,
				`chapters   : ${chaptersInFrame.length}  ${chaptersInFrame.map((c) => `${c.key}(${c.nodes.length})`).join(" ")}`,
				`image      : ${frame.image === null ? "none" : `${frame.image.format} ${frame.image.bytes} B q=${frame.image.quality ?? "-"}${frame.image.overBudget ? " OVER BUDGET" : ""}`}`,
				`chunk plan : total=${round.plan.chunkTotal} size=${round.plan.chunkSize} reason=${round.plan.reason}`,
				`questions  : ${Object.keys(round.questions).join(", ")}`
			];
			if (round.round === "pick" && chapterKey === "") lines.push("", "note: this pick round was assembled WITHOUT a chapter filter, so it offers every candidate in the chunk.", "During a real run the loop asks the chapter question first and then restricts the pick to that section — ", "which is what keeps both questions inside a stricter threshold bucket.");
			if (round.issues.length > 0) lines.push(`ISSUES     : ${round.issues.map((issue) => `${issue.code}(${issue.questionId})`).join(", ")}  <- must be fixed before sending`);
			if (assembland !== null) {
				lines.push(`POST       : ${assembland.url}`);
				lines.push("", "── assembled request body (exactly the three allowed keys) ──", JSON.stringify(assembland.body, null, 2));
			} else lines.push("", "(no HTTP hop configured — only the rule hop is available)");
			if (bool(args.dryRun, true)) {
				lines.push("", "dryRun: nothing was sent.");
				return {
					ok: true,
					text: lines.join("\n")
				};
			}
			const answer = await sendJudge(runtime, {
				questions: round.questions,
				state: round.state
			});
			lines.push("", "── answer ──", `provider   : ${answer.provider}${answer.degraded ? " (DEGRADED)" : ""} model=${answer.model} ${answer.latencyMs}ms`, `chain      : ${answer.chain.join(" -> ") || "(none)"}`, `trace      : ${answer.trace.join(" | ") || "(none)"}`, `answers    : ${JSON.stringify(answer.answers)}`);
			if (answer.missing.length > 0) lines.push(`MISSING    : ${answer.missing.join(", ")}`);
			if (answer.dropped.length > 0) lines.push(`DROPPED    : ${answer.dropped.join(", ")}`);
			if (judge.archiveImage) lines.push("", `(archive image omitted from this report: ${frame.image?.dataBase64.length ?? 0} base64 chars)`);
			if (bool(args.includeImage, false) && frame.image !== null) lines.push("", "── frame image (base64) ──", frame.image.dataBase64);
			lines.push("", `── Laya archive bundle (${serializeLaya(round).length} chars) ──`, "write it with bcdp_script if you need it on disk");
			return {
				ok: true,
				text: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_jev_ask",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_jev_frame",
		description: "Capture one judgement FRAME from the current page: numbered interactive candidates plus a budgeted screenshot. Inspect this to see exactly what a judge would be shown.",
		parameters: {
			limit: {
				type: "integer",
				description: "Candidate ceiling (default: the configured chunk size)."
			},
			maxBytes: {
				type: "integer",
				description: "Screenshot byte budget; 0 = unbounded (default)."
			},
			showCandidates: {
				type: "boolean",
				description: "List every numbered candidate (default true)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					text: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: 6e4,
		execute: async (args, exec) => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_jev_frame");
			pendingViewport = cfg;
			const blocked = attachGate();
			if (blocked !== "") return {
				ok: false,
				text: blocked
			};
			const judge = judgeCfg();
			const effects = makeJudgeEffects({
				subprocess: ctx.subprocess,
				workerPath: RENDER_WORKER_BIN,
				wsUrl: defaultAttachCache.get().wsUrl,
				targetId: defaultAttachCache.get().targetId,
				engine: defaultAttachCache.get().engine,
				judge: judgeRuntimeOf(),
				maxImageBytes: num(args.maxBytes, judge.maxImageBytes),
				candidateLimit: num(args.limit, judge.chunkSize),
				now: () => Date.now(),
				sleep: async () => {}
			});
			let frame;
			try {
				frame = (await effects.capture()).frame;
			} catch (error) {
				return {
					ok: false,
					text: `capture failed: ${error instanceof Error ? error.message : String(error)}`
				};
			}
			const lines = [
				`frameId    : ${frame.frameId}`,
				`page       : ${frame.target.url}`,
				`target     : ${frame.target.targetId}`,
				`viewport   : ${frame.viewport.width}x${frame.viewport.height} @${frame.viewport.devicePixelRatio}x scroll(${frame.viewport.scrollX},${frame.viewport.scrollY})`,
				`image      : ${frame.image === null ? "none" : `${frame.image.format} ${frame.image.bytes} B (${(frame.image.bytes / 1024).toFixed(1)} KiB) q=${frame.image.quality ?? "-"}`}`,
				`budget     : ${frame.image === null || frame.image.maxBytes === 0 ? "unbounded" : frame.image.maxBytes + " B"}${frame.image?.overBudget === true ? "  *** OVER BUDGET ***" : ""}`,
				`candidates : ${frame.dom.nodes.length} of ${frame.dom.total}${frame.dom.truncated ? " (TRUNCATED)" : ""}`
			];
			if (defaultAttachCache.get().engine === "lightpanda") lines.push(`engine     : lightpanda (rendering: text — screenshot fidelity differs from Chrome)`);
			if (frame.image?.overBudget === true) lines.push("", "The image exceeded the byte budget even at floor quality. Raise jevMaxImageBytes, or accept it and let the count drive chunking.");
			if (bool(args.showCandidates, true)) {
				lines.push("", "── candidates (the judge answers with these numbers) ──");
				for (const node of frame.dom.nodes) lines.push(`${node.n}. ${node.role} "${node.name}" [${node.container}]`);
			}
			lines.push("", "note: rects are NOT carried on this path (the AX tree has none) — the executor re-measures before any action.");
			return {
				ok: true,
				text: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_jev_frame",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_jev_run",
		description: "Run the JEV loop for one goal; returns a step trace.",
		parameters: {
			goal: {
				type: "string",
				required: true,
				description: "The goal, in your own words."
			},
			kind: {
				type: "string",
				description: "navigate | extract | fill | click | verify | other."
			},
			hints: {
				type: "string",
				description: "Target hint per line (never a selector)."
			},
			successCriteria: {
				type: "string",
				description: "Success condition per line; required for done."
			},
			stopConditions: {
				type: "string",
				description: "Stop condition per line."
			},
			stepBudget: {
				type: "integer",
				description: "Max judgement rounds (default settings)."
			},
			wallMs: {
				type: "integer",
				description: "Wall-clock ceiling in ms (default settings)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					text: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: TOOL_TIMEOUT_MS,
		execute: async (args, exec) => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_jev_run");
			pendingViewport = cfg;
			const blocked = attachGate();
			if (blocked !== "") return {
				ok: false,
				text: blocked
			};
			if (str(args.goal, "") === "") return {
				ok: false,
				text: "bcdp_jev_run: goal is required"
			};
			const judge = judgeCfg();
			const runtime = judgeRuntimeOf();
			const intent = intentFrom(args);
			const effects = effectsOf(runtime);
			const started = Date.now();
			const result = await runLoop({
				intent,
				effects,
				budgets: {
					...DEFAULT_BUDGETS,
					steps: num(args.stepBudget, judge.stepBudget),
					wallMs: num(args.wallMs, judge.wallMs)
				},
				pipe: {
					chunkSize: judge.chunkSize,
					maxImageBytes: judge.maxImageBytes,
					historyLimit: judge.historyLimit,
					archiveImageBudget: judge.archiveImage ? 1 : 0,
					model: judge.jevModel
				}
			});
			const lines = [
				`status     : ${result.status.toUpperCase()}${result.exhaustedKind === void 0 ? "" : ` (${result.exhaustedKind})`}`,
				`reason     : ${result.reason}`,
				`steps      : ${result.steps.length}  elapsed=${Date.now() - started}ms  degraded=${result.degraded}`,
				`remaining  : steps=${result.remaining.steps} judge=${result.remaining.judge} captures=${result.remaining.captures} wall=${result.remaining.wallMs}ms`
			];
			if (effects.lastError() !== "") lines.push(`lastError  : ${effects.lastError()}`);
			if (intent.successCriteria.length === 0 && result.status === "done") lines.push("", "WARNING: this run reported `done` with NO successCriteria, so the claim could only be checked against the goal text. Add criteria for a trustworthy verdict.");
			lines.push("", "── steps ──");
			if (result.steps.length === 0) lines.push("(none)");
			for (const step$1 of result.steps) lines.push(`${String(step$1.index).padStart(3)}. ${step$1.control.padEnd(20)} n=${String(step$1.n).padStart(3)} ${step$1.action.padEnd(7)} ${step$1.ok ? "ok  " : "FAIL"} ${step$1.provider}${step$1.degraded ? "*" : " "} ${step$1.note}`);
			if (result.excluded.length > 0) lines.push("", `ruled out: ${result.excluded.join(", ")}  (these are no longer OFFERED to the judge)`);
			return {
				ok: true,
				text: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_jev_run",
			kind: "other",
			rawInput: null
		})
	}));
	reg(defineTool({
		name: "bcdp_jev_attempt",
		description: "Open a URL and let the decision model attempt one goal: each round it picks from the page's DOM candidates plus `end`, up to N actions. Returns a receipt; verify yourself via bcdp_cdp/bcdp_screenshot (a receipt is a report, not proof).",
		parameters: {
			url: {
				type: "string",
				required: true,
				description: "Absolute URL to open."
			},
			goal: {
				type: "string",
				required: true,
				description: "The goal, in your own words."
			},
			successCriteria: {
				type: "string",
				description: "Success condition per line; helps the model decide when to stop."
			},
			maxActions: {
				type: "integer",
				description: "Action budget (default 5, max 20)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					...FAILURE_PROPS,
					ok: {
						type: "boolean",
						required: true
					},
					text: {
						type: "string",
						required: true
					}
				}
			},
			render: renderText
		},
		timeoutMs: TOOL_TIMEOUT_MS,
		execute: async (args, exec) => {
			cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? "");
			markEgoToolCall(callingSessionId(exec), "bcdp_jev_attempt");
			pendingViewport = cfg;
			const blocked = attachGate();
			if (blocked !== "") return {
				ok: false,
				text: blocked
			};
			const url = str(args.url, "");
			const goal = str(args.goal, "");
			if (url === "") return {
				ok: false,
				text: "bcdp_jev_attempt: url is required"
			};
			if (goal === "") return {
				ok: false,
				text: "bcdp_jev_attempt: goal is required"
			};
			const maxActions = Math.min(20, Math.max(1, num(args.maxActions, 5)));
			const effects = effectsOf(judgeRuntimeOf());
			const criteria = str(args.successCriteria, "");
			const intent = {
				goal,
				kind: "click",
				targetHints: [],
				successCriteria: criteria === "" ? [] : criteria.split("\n").map((line) => line.trim()).filter((line) => line !== ""),
				stopConditions: [],
				source: "user"
			};
			const started = Date.now();
			const nav = await effects.navigate(url);
			if (!nav.ok) return {
				ok: false,
				text: `bcdp_jev_attempt: navigation failed — ${nav.error ?? "unknown error"}`
			};
			const result = await runAttempt({
				intent,
				effects,
				maxActions
			});
			const lines = [
				`status     : ${result.status.toUpperCase()}  actions=${result.actions.length}/${maxActions}`,
				`reason     : ${result.reason}`,
				`page       : ${result.lastUrl || nav.url}`,
				`elapsed    : ${Date.now() - started}ms  candidates(last round)=${result.candidates}`,
				`verify via : bcdp_cdp / bcdp_screenshot on targetId=${effects.frames().at(-1)?.target.targetId ?? "unknown"} — the receipt is a report, not a proof`
			];
			if (effects.lastError() !== "") lines.push(`lastError  : ${effects.lastError()}`);
			lines.push("", result.actions.length === 0 ? "── actions ──  (none)" : "── actions ──");
			for (const step$1 of result.actions) lines.push(`${String(step$1.index).padStart(3)}. n=${String(step$1.n).padStart(3)} ${step$1.ok ? "ok  " : "FAIL"} top=${step$1.top.toFixed(2)} ${step$1.provider}${step$1.degraded ? "*" : " "} ${step$1.label}${step$1.anchor === void 0 ? "" : `  [${step$1.anchor}]`}`);
			if (result.status === "ended") lines.push("", "The model ENDED BY ITSELF. Check the page state through CDP before treating the goal as achieved.");
			if (result.status === "exhausted") lines.push("", "The action budget ran out WITHOUT the model ending. Raise maxActions, or take over via CDP tools.");
			return {
				ok: true,
				text: lines.join("\n")
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "bcdp_jev_attempt",
			kind: "other",
			rawInput: null
		})
	}));
}

//#endregion
export { ATTACH_SESSION_HINT, CDP_CONNECT_FAIL_RE, Config, DIALOG_OWNERSHIP_HINT, DIALOG_WEDGED_HINT, GLOBAL_SESSION_KEY, HEADED_GATED_TOOLS, STATUS_FACADE_SCRIPT, STATUS_FACADE_SENTINEL, TAB_STUCK_RE, apply, applyDialogPolicy, attachSessionHint, attachWithSdk, buildEgoToolArgv, cdpAttachError, createActiveSpaceTracker, createSessionSpaceTracker, decideCdpAttach, deriveSlotDefaultName, describeBrowserProxy, describeQuickSearchPool, dialogPolicyFor, effectiveChannel, effectiveLocalHeadless, egoLockBusy, egressDoctorLines, findChromeBinary, findHeadlessShellBinary, findUpstreamPluginInstall, gateToolForHeaded, getCliFrameDiag, getHeadlessRuntimeOverride, getWindowFormRuntimeOverride, headedParam, inject, isTabStuckFailure, localBrowserPowerState, maybeUpgradeToHeaded, name, obscuraFontDoctorLines, obscuraFontLine, pageOverlayExpr, parseSentinel, parseStatusFacades, promoteExplicitly, proxyGroupDoctorLines, quickSearchServiceFrom, resetHeadlessRuntimeOverride, resolveCliPanelSpace, resolveEgoEnv, resolveSwitchRequest, rowsWithPrimaryActive, runWithStaleSpaceRetry, runWithTabRevive, selectEgoArgvPrefix, sessionSpaceToken, setEgoLockBudgetMs, setHeadlessRuntimeOverride, setLocalBrowserPower, setWindowFormRuntimeOverride, shouldPromoteExplicitly, shouldPromoteOnHumanStep, shouldReapBrowser, staleRefFailure, switchBrowserMode, tabbitSpaceRows, waitForHumanScript, windowFormOf, withEgoLock, withHeadedGate };