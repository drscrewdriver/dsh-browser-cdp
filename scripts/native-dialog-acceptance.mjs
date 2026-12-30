#!/usr/bin/env node
/**
 * Live Windows acceptance for the bcdp native file-dialog bridge.
 *
 * Mounts the BUILT plugin from a staged installed-style node_modules tree next to the machine's
 * installed dsh-windows-parallel-mcp (0.40.x), against a real headed Chromium/Ego runtime and
 * the real WPM sidecar. Fixture files live only in a fresh temp directory.
 *
 * Discovery is tested the installed way: the staged plugin's sibling node_modules contains
 * dsh-windows-parallel-mcp, and DSH_WPM_MCP is NOT set.
 *
 * Usage:
 *   npm run build
 *   node scripts/native-dialog-acceptance.mjs [--out report.json] [--only a,b] [--keep] [--no-wpm]
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { cp, symlink } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..')
const argv = process.argv.slice(2)
const argValue = (name, fallback = '') => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback
}
const flag = (name) => argv.includes(name)
const OUT = argValue('--out', '')
const ONLY = argValue('--only', '').split(',').map((s) => s.trim()).filter(Boolean)
const KEEP = flag('--keep')
const NO_WPM = flag('--no-wpm') || process.env.LIVE_NO_WPM === '1'

const report = {
  startedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  plugin: { version: null, builtAt: null, source: 'staged lib/index.js', registeredTools: 0 },
  wpm: { mode: NO_WPM ? 'deliberately absent' : 'installed profile package', version: null, envOverride: false },
  chrome: { chosen: null },
  checks: [],
  summary: { pass: 0, fail: 0 },
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function record(id, title, ok, detail = {}) {
  report.checks.push({ id, title, ok: !!ok, detail })
  report.summary[ok ? 'pass' : 'fail'] += 1
  process.stdout.write(JSON.stringify({ check: id, ok: !!ok, detail: ok ? { ms: detail.ms } : detail }) + '\n')
}

function findChrome() {
  if (process.env.LIVE_BROWSER_PATH && existsSync(process.env.LIVE_BROWSER_PATH)) return process.env.LIVE_BROWSER_PATH
  const env = process.env
  const local = env.LOCALAPPDATA || join(env.USERPROFILE || homedir(), 'AppData', 'Local')
  const pf = env.ProgramFiles || 'C:/Program Files'
  const pf86 = env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'
  return [
    join(pf, 'Google/Chrome/Application/chrome.exe'),
    join(pf86, 'Google/Chrome/Application/chrome.exe'),
    join(local, 'Google/Chrome/Application/chrome.exe'),
    join(pf86, 'Microsoft/Edge/Application/msedge.exe'),
    join(pf, 'Microsoft/Edge/Application/msedge.exe'),
  ].find((p) => existsSync(p)) || ''
}

function findInstalledWpm() {
  return [
    process.env.DSH_INSTALLED_WPM_DIR,
    join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'profiles', 'desktop', 'node_modules', 'dsh-windows-parallel-mcp'),
    join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-windows-parallel-mcp'),
  ].filter(Boolean).find((p) => existsSync(join(p, 'package.json')) && existsSync(join(p, 'lib', 'mcp-server.mjs'))) || ''
}

function linkDir(target, at) {
  mkdirSync(dirname(at), { recursive: true })
  try { symlink(target, at, 'junction') } catch (err) { if (!existsSync(at)) throw err }
}

async function prepareStage(tempRoot) {
  const pluginPkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'))
  report.plugin.version = String(pluginPkg.version ?? 'unknown')
  report.plugin.builtAt = statSync(join(REPO, 'lib', 'index.js')).mtime.toISOString()
  const stageRoot = join(tempRoot, 'stage')
  const nm = join(stageRoot, 'node_modules')
  const pluginDir = join(nm, 'dsh-browser-cdp')
  mkdirSync(pluginDir, { recursive: true })
  await cp(join(REPO, 'lib'), join(pluginDir, 'lib'), { recursive: true })
  writeFileSync(join(pluginDir, 'package.json'), readFileSync(join(REPO, 'package.json')))
  linkDir(join(REPO, 'runtime'), join(pluginDir, 'runtime'))
  linkDir(join(REPO, 'node_modules', '@deepseek-ai'), join(nm, '@deepseek-ai'))
  let installedWpm = ''
  if (!NO_WPM) {
    installedWpm = findInstalledWpm()
    if (!installedWpm) throw new Error('installed dsh-windows-parallel-mcp not found in desktop profile; cannot run live acceptance')
    report.wpm.version = String(JSON.parse(readFileSync(join(installedWpm, 'package.json'), 'utf8')).version ?? 'unknown')
    linkDir(installedWpm, join(nm, 'dsh-windows-parallel-mcp'))
  }
  return { stageRoot, pluginEntry: join(pluginDir, 'lib', 'index.js'), installedWpm }
}

function makeSubprocessService() {
  let seq = 0
  const stats = { spawns: 0, stdin: [] }
  return {
    stats,
    spawn(spec) {
      stats.spawns += 1
      stats.stdin.push(String(spec.stdio?.stdin?.data ?? ''))
      const id = ++seq
      const [command, ...args] = spec.argv
      const child = spawn(command, args, {
        cwd: spec.cwd || process.cwd(),
        env: { ...process.env, ...(spec.env || {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      let out = ''
      let err = ''
      child.stdout.on('data', (d) => { out += d.toString('utf8') })
      child.stderr.on('data', (d) => { err += d.toString('utf8') })
      if (spec.signal) {
        if (spec.signal.aborted) child.kill()
        else spec.signal.addEventListener('abort', () => child.kill(), { once: true })
      }
      try {
        child.stdin.write(spec.stdio?.stdin?.data ?? '')
        child.stdin.end()
      } catch { /* exited */ }
      const done = new Promise((resolveDone) => {
        child.on('error', (e) => { err += String(e?.message ?? e); resolveDone({ exitCode: 1, signal: null }) })
        child.on('close', (exitCode, signal) => resolveDone({ exitCode, signal }))
      })
      const reader = (get) => ({ readFrom(offset) { const text = get(); return { text: text.slice(offset), nextOffset: text.length, lossy: false } } })
      return { done, collected: { stdout: reader(() => out), stderr: reader(() => err) } }
    },
  }
}

function mountPlugin(pluginMod) {
  const handles = new Map()
  const disposers = []
  const warns = []
  const subprocess = makeSubprocessService()
  const ctx = {
    tools: {
      resolve: () => ({ dispose() {}, view: () => new Map() }),
      register(tool) { handles.set(tool.name, tool); return () => { handles.delete(tool.name) } },
    },
    subprocess,
    on: () => () => {},
    effect(fn) { try { const d = fn(); if (typeof d === 'function') disposers.push(d) } catch { /* non-fatal */ } },
    logger: { info() {}, warn: (m) => warns.push(String(m)), error: (m) => warns.push(String(m)) },
    get: () => undefined,
    inject: () => undefined,
    provide: () => () => {},
  }
  const config = {
    toolInjection: 'always',
    links: [{ id: 'live-ego', kind: 'ego-cli', enabled: true, label: 'live acceptance ego-cli' }],
    activeTargetIdHeaded: 'live-ego',
    isolateSpaces: false,
    defaultSpace: 'live',
    localHeadless: false,
    headlessMode: 'headed',
    cdpMode: 'auto',
    allowLocalFallback: false,
    allowProbeColdStart: true,
    dialogSystemInput: process.env.LIVE_DIALOG_SYSTEM_INPUT === '1',
  }
  pluginMod.apply(ctx, config)
  return { handles, disposers, warns, subprocess }
}

function makeToolCaller(handles) {
  let seq = 0
  return async function callTool(name, args = {}) {
    const h = handles.get(name)
    if (!h) throw new Error('tool not registered: ' + name)
    const t0 = Date.now()
    const exec = { callId: 'live-' + (++seq), name, arguments: args, signal: new AbortController().signal, agent: undefined, token: undefined }
    let value
    try { value = await h.execute(args, exec) } catch (err) { value = { ok: false, thrown: String(err?.message ?? err) } }
    return { value, ms: Date.now() - t0 }
  }
}

function startFixtureServer() {
  const html = readFileSync(join(REPO, 'tests', 'fixtures', 'native-file-dialogs.html'))
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/native-file-dialogs.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(html)
      return
    }
    if (url.pathname === '/js-dialog-nav.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end('<!doctype html><meta charset="utf-8"><title>before-alert</title><h1 id="nav-marker">js dialog navigation</h1><script>alert("from-navigate"); document.title = "after-navigate-alert";</script>')
      return
    }
    if (url.pathname === '/fixtures/report.txt') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('report-download-content-v1\n')
      return
    }
    if (url.pathname === '/fixtures/fetch.txt') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('fetch-download-content-v1\n')
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found')
  })
  return new Promise((resolveServer, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveServer({ server, port: server.address().port }))
  })
}

function compactResult(v) {
  if (!v || typeof v !== 'object') return v
  const out = {}
  for (const k of ['ok', 'code', 'refusal', 'reason', 'retry', 'actionSent', 'text', 'error', 'upload', 'trigger', 'by', 'mode', 'directory', 'files', 'path', 'suggestedFilename', 'url', 'hwnd', 'pid', 'operationId', 'kind', 'evidence']) {
    if (v[k] !== undefined) out[k] = v[k]
  }
  if (Array.isArray(v.steps)) out.steps = v.steps.map((s) => ({ tool: s.tool, ok: s.ok, ...(s.refusal ? { refusal: s.refusal } : {}), ...(s.level !== undefined ? { level: s.level } : {}), ...(s.takeover !== undefined ? { takeover: s.takeover } : {}), ...(s.foregroundTaken !== undefined ? { foregroundTaken: s.foregroundTaken } : {}), ...(s.detail ? { detail: String(s.detail).slice(0, 300) } : {}) }))
  return out
}



async function main() {
  const chrome = findChrome()
  if (!chrome) throw new Error('no Chrome/Edge binary found for live acceptance')
  report.chrome.chosen = basename(chrome)
  const tempRoot = mkdtempSync(join(tmpdir(), 'bcdp-native-live-'))
  report.tempRootClass = 'system temp directory (removed unless --keep)'
  console.log('LIVE_TEMP=' + tempRoot)
  const stage = await prepareStage(tempRoot)
  const serverInfo = await startFixtureServer()
  const fixtureUrl = 'http://127.0.0.1:' + serverInfo.port + '/native-file-dialogs.html'

  const dataDir = join(tempRoot, 'data')
  const uploadsDir = join(dataDir, 'uploads')
  const folderDir = join(uploadsDir, 'folder-with-files')
  const savesDir = join(dataDir, 'saves')
  const downloadsDir = join(dataDir, 'downloads')
  const spacedDir = join(dataDir, '中文 空格')
  mkdirSync(folderDir, { recursive: true }); mkdirSync(savesDir, { recursive: true }); mkdirSync(downloadsDir, { recursive: true }); mkdirSync(spacedDir, { recursive: true })
  const fileAlpha = join(uploadsDir, 'alpha.txt')
  const fileBeta = join(uploadsDir, 'beta.txt')
  const fileSpaced = join(spacedDir, '空格 文件.txt')
  const folderFileA = join(folderDir, 'a.txt')
  const folderFileB = join(folderDir, 'sub', 'b.txt')
  mkdirSync(dirname(folderFileB), { recursive: true })
  writeFileSync(fileAlpha, 'alpha-file-content-v1\n')
  writeFileSync(fileBeta, 'beta-file-content-v2-longer\n')
  writeFileSync(fileSpaced, '中文内容 spaced-dir\n')
  writeFileSync(folderFileA, 'folder-a\n'); writeFileSync(folderFileB, 'folder-b\n')
  const existingSave = join(savesDir, 'existing-save.txt')
  writeFileSync(existingSave, 'existing-original-must-stay-unchanged\n')

  process.env.DSH_HOME = join(tempRoot, 'dsh-home')
  process.env.LOCALAPPDATA = join(tempRoot, 'localappdata')
  mkdirSync(process.env.LOCALAPPDATA, { recursive: true })
  process.env.EGO_LINUX_PROFILE = join(tempRoot, 'ego-profile')
  mkdirSync(process.env.EGO_LINUX_PROFILE, { recursive: true })
  process.env.EGO_LINUX_CHROME = chrome
  process.env.EGO_LINUX_HEADLESS = '0'
  delete process.env.DSH_WPM_MCP
  if (NO_WPM) process.env.PATH = join(process.env.SystemRoot || 'C:\\Windows', 'System32')

  const pluginMod = await import(pathToFileURL(stage.pluginEntry).href)
  const mounted = mountPlugin(pluginMod)
  const call = makeToolCaller(mounted.handles)
  report.plugin.registeredTools = mounted.handles.size
  report.warns = mounted.warns.slice(0, 10)

  const fileInfo = (p) => { try { const s = statSync(p); return { exists: true, isFile: s.isFile(), size: s.size, mtimeMs: s.mtimeMs } } catch { return { exists: false } } }
  const readText = (p) => { try { return readFileSync(p, 'utf8') } catch { return null } }
  const alphaInfo = fileInfo(fileAlpha); const betaInfo = fileInfo(fileBeta); const spacedInfo = fileInfo(fileSpaced)
  const has = (files, name, size) => Array.isArray(files) && files.some((f) => f && f.name === name && (size === undefined || f.size === size))

  let navSeq = 0
  async function reset() {
    let r = null
    for (let round = 0; round < 4; round++) {
      navSeq += 1
      r = await call('bcdp_navigate', { url: fixtureUrl + '?run=' + navSeq, space: 'live' })
      if (!r.value || r.value.ok !== true) { await sleep(300); continue }
      for (let i = 0; i < 10; i++) {
        try {
          const probe = await call('bcdp_js', { expression: "Boolean(window.__fixture && document.getElementById('fs-dir-btn'))", space: 'live' })
          if (probe.value && probe.value.ok === true && probe.value.result === true) return r
        } catch { /* settling */ }
        await sleep(180)
      }
      await sleep(300)
    }
    throw new Error('fixture page script did not become ready after navigation: ' + JSON.stringify(r?.value).slice(0, 500))
  }
  const live = {
    call, handles: mounted.handles, fixtureUrl, fileAlpha, fileBeta, fileSpaced, reset, stats: mounted.subprocess.stats,
    readText, fileInfo,
    js: async (expression) => {
      const r = await call('bcdp_js', { expression, space: 'live' })
      if (!r.value || r.value.ok !== true) throw new Error('bcdp_js failed: ' + JSON.stringify(r.value).slice(0, 400))
      return r.value.result
    },
    jsJson: async (expression) => JSON.parse(await live.js('JSON.stringify(' + expression + ')')),
  }
  await reset()

  const scenarios = []
  const add = (id, title, fn) => scenarios.push({ id, title, fn })
  const spawns = () => mounted.subprocess.stats.spawns

  // ---- quick lanes (no OS dialog) ----
  add('extensions-crud', 'bcdp_space op=extensions list/load/uninstall with readback + unsupported enable', async () => {
    await reset()
    const extDir = join(tempRoot, 'probe-ext')
    mkdirSync(extDir, { recursive: true })
    writeFileSync(join(extDir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'BCD Probe Extension', version: '1.0.0', permissions: ['storage', 'tabs'], host_permissions: ['https://example.test/*'] }, null, 2))
    const before = await call('bcdp_space', { op: 'extensions', scenario: 'list', space: 'live' })
    const load = await call('bcdp_space', { op: 'extensions', scenario: 'load', value: extDir, space: 'live' })
    const after = await call('bcdp_space', { op: 'extensions', scenario: 'list', space: 'live' })
    const enable = await call('bcdp_space', { op: 'extensions', scenario: 'enable', value: load.value?.id || 'a'.repeat(32), space: 'live' })
    const uninstall = await call('bcdp_space', { op: 'extensions', scenario: 'uninstall', value: load.value?.id || '', space: 'live' })
    const end = await call('bcdp_space', { op: 'extensions', scenario: 'list', space: 'live' })
    const ext = load.value?.extension || {}
    const ok = before.value?.ok === true && Array.isArray(before.value.extensions) && load.value?.ok === true && load.value.verified === true && ext.name === 'BCD Probe Extension' && ext.version === '1.0.0' && ext.enabled === true && Array.isArray(ext.permissions) && ext.permissions.includes('storage') && ext.permissions.includes('tabs') && Array.isArray(ext.hostPermissions) && ext.hostPermissions.includes('https://example.test/*') && typeof ext.pathLength === 'number' && !('path' in ext) && after.value?.extensions?.some((e) => e.id === load.value.id) && enable.value?.ok === false && enable.value.code === 'unsupported_operation' && enable.value.actionSent === false && uninstall.value?.ok === true && uninstall.value.removed === true && end.value?.extensions?.length === 0
    return { ok, detail: { ms: before.ms + load.ms + after.ms + enable.ms + uninstall.ms + end.ms, before: before.value, load: load.value, after: after.value, enable: enable.value, uninstall: uninstall.value, end: end.value } }
  })
  add('upload-single', 'single file upload + page proof', async () => {
    await reset()
    const r = await call('bcdp_upload', { selector: '#single-file', path: fileAlpha, space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#single-file').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && has(r.value.files, 'alpha.txt', alphaInfo.size) && has(page, 'alpha.txt', alphaInfo.size), detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-multi', 'multiple file upload via paths[]', async () => {
    await reset()
    const r = await call('bcdp_upload', { selector: '#multi-file', paths: [fileAlpha, fileBeta], space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#multi-file').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && r.value.files?.length === 2 && has(r.value.files, 'alpha.txt', alphaInfo.size) && has(r.value.files, 'beta.txt', betaInfo.size) && page.length === 2, detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-folder', 'directory:true upload into webkitdirectory input', async () => {
    await reset()
    const r = await call('bcdp_upload', { selector: '#folder-input', path: folderDir, directory: true, space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#folder-input').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && r.value.files?.length >= 2 && page.length >= 2, detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-trigger-single', 'button trigger uploads hidden single input with no native dialog', async () => {
    await reset()
    const r = await call('bcdp_upload', { triggerSelector: '#trigger-upload', path: fileAlpha, space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#hidden-file').files).map(function(f){return {name:f.name,size:f.size}})")
    const proof = await live.js("document.getElementById('hidden-proof').textContent")
    return { ok: r.value?.ok === true && has(r.value.files, 'alpha.txt', alphaInfo.size) && has(page, 'alpha.txt', alphaInfo.size) && String(proof).includes('alpha.txt'), detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-trigger-multi', 'button trigger uploads hidden multiple input via paths[]', async () => {
    await reset()
    const r = await call('bcdp_upload', { triggerSelector: '#trigger-multi', paths: [fileAlpha, fileBeta], space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#hidden-multi').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && page.length === 2 && has(page, 'alpha.txt', alphaInfo.size) && has(page, 'beta.txt', betaInfo.size), detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-trigger-folder', 'button trigger uploads hidden webkitdirectory input with one folder', async () => {
    await reset()
    const r = await call('bcdp_upload', { triggerSelector: '#trigger-folder', path: folderDir, directory: true, space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#hidden-folder').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && r.value.files?.length >= 2 && page.length >= 2, detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-trigger-label', 'label trigger with Chinese/space path', async () => {
    await reset()
    const r = await call('bcdp_upload', { triggerSelector: '#label-upload', path: fileSpaced, space: 'live' })
    const page = await live.jsJson("Array.from(document.querySelector('#label-file').files).map(function(f){return {name:f.name,size:f.size}})")
    return { ok: r.value?.ok === true && has(page, '空格 文件.txt', spacedInfo.size), detail: { ms: r.ms, result: compactResult(r.value), pageProof: page } }
  })
  add('upload-refusals-zero-side-effects', 'relative/missing/directory-on-file/empty/dual-selector uploads refuse before any spawn', async () => {
    await reset()
    const before = mounted.subprocess.stats.stdin.length
    const cases = [
      ['relative', { selector: '#single-file', path: 'relative.txt', space: 'live' }, 'invalid_path'],
      ['missing', { selector: '#single-file', path: join(uploadsDir, 'does-not-exist.txt'), space: 'live' }, 'invalid_path'],
      ['directory-on-file', { selector: '#single-file', path: folderDir, space: 'live' }, 'invalid_path'],
      ['file-as-directory', { selector: '#folder-input', path: fileAlpha, directory: true, space: 'live' }, 'invalid_path'],
      ['empty-paths', { selector: '#multi-file', paths: [], space: 'live' }, 'invalid_argument'],
      ['both-selectors', { selector: '#single-file', triggerSelector: '#trigger-upload', path: fileAlpha, space: 'live' }, 'invalid_argument'],
    ]
    const results = []
    for (const [name, args, reason] of cases) {
      const r = await call('bcdp_upload', args)
      results.push({ name, ok: r.value?.ok === false, code: r.value?.code, reason: r.value?.reason, actionSent: r.value?.actionSent })
    }
    const page = await live.jsJson("Array.from(document.querySelector('#single-file').files).map(function(f){return {name:f.name,size:f.size}})")
    const uploadSpawns = mounted.subprocess.stats.stdin.slice(before).filter((s) => s.includes('__bcdpUploadRun')).length
    const ok = uploadSpawns === 0 && results.every((x) => x.ok && x.actionSent === false) && results.every((x, i) => x.reason === cases[i][2]) && page.length === 0
    return { ok, detail: { ms: 0, uploadSpawns, results, pageFiles: page } }
  })
  add('download-anchor-event', 'bcdp_download event lane anchor savePath', async () => {
    await reset()
    const target = join(downloadsDir, 'report.txt')
    const r = await call('bcdp_download', { triggerSelector: '#download-link', savePath: target, space: 'live' })
    const text = readText(target)
    return { ok: r.value?.ok === true && text === 'report-download-content-v1\n', detail: { ms: r.ms, result: compactResult(r.value), disk: { exists: fileInfo(target).exists, size: fileInfo(target).size, matches: text === 'report-download-content-v1\n' } } }
  })
  add('download-blob-event', 'bcdp_download event lane blob savePath', async () => {
    await reset()
    const target = join(downloadsDir, 'blob.txt')
    const r = await call('bcdp_download', { triggerSelector: '#blob-download-btn', savePath: target, space: 'live' })
    const text = readText(target)
    return { ok: r.value?.ok === true && text === 'blob-download-content-v1', detail: { ms: r.ms, result: compactResult(r.value), disk: { exists: fileInfo(target).exists, size: fileInfo(target).size, matches: text === 'blob-download-content-v1' } } }
  })
  add('download-existing-target-kept', 'event download savePath target already exists is not overwritten', async () => {
    await reset()
    const target = join(downloadsDir, 'report.txt')
    writeFileSync(target, 'KEEP-ORIGINAL-DOWNLOAD\n')
    const r = await call('bcdp_download', { triggerSelector: '#download-link', savePath: target, space: 'live' })
    const text = readText(target)
    return { ok: text === 'KEEP-ORIGINAL-DOWNLOAD\n' && r.value?.ok === false, detail: { ms: r.ms, result: compactResult(r.value), diskUnchanged: text === 'KEEP-ORIGINAL-DOWNLOAD\n' } }
  })
  add('download-fetch-ego-cli-refusal', 'fetch lane refuses honestly on ego-cli (no CDP endpoint) without writing', async () => {
    await reset()
    const target = join(downloadsDir, 'fetch.txt')
    const url = 'http://127.0.0.1:' + serverInfo.port + '/fixtures/fetch.txt'
    const r = await call('bcdp_download', { url, savePath: target, space: 'live' })
    return { ok: r.value?.ok === false && r.value?.code === 'engine-unsupported' && !fileInfo(target).exists, detail: { ms: r.ms, result: compactResult(r.value), diskExists: fileInfo(target).exists } }
  })

  // ---- unified JS dialog policy (alert / confirm / prompt through non-click tools) ----
  add('js-dialog-alert-dismiss', 'bcdp_js alert is dismissed by default and evaluation completes with page.lastDialog', async () => {
    await reset()
    const r = await call('bcdp_js', { expression: "(() => { alert('js-alert-default'); return 'after-alert'; })()", space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && v.result === 'after-alert' && dlg?.type === 'alert' && dlg?.message === 'js-alert-default' && dlg?.accept === false && dlg?.handled === true, detail: { ms: r.ms, result: v } }
  })
  add('js-dialog-confirm-dismiss', 'bcdp_js confirm default dismiss returns false + page.lastDialog', async () => {
    await reset()
    const r = await call('bcdp_js', { expression: "confirm('sure?')", space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && v.result === false && dlg?.type === 'confirm' && dlg?.message === 'sure?' && dlg?.accept === false, detail: { ms: r.ms, result: v } }
  })
  add('js-dialog-confirm-accept', 'bcdp_js confirm with dialog:accept returns true + page.lastDialog accept', async () => {
    await reset()
    const r = await call('bcdp_js', { expression: "confirm('accept me')", dialog: 'accept', space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && v.result === true && dlg?.type === 'confirm' && dlg?.message === 'accept me' && dlg?.accept === true && dlg?.handled === true, detail: { ms: r.ms, result: v } }
  })
  add('js-dialog-prompt-accept-text', 'bcdp_js prompt with dialog:accept:<text> returns prompt text', async () => {
    await reset()
    const r = await call('bcdp_js', { expression: "prompt('your name?')", dialog: 'accept:blue whale', space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && v.result === 'blue whale' && dlg?.type === 'prompt' && dlg?.message === 'your name?' && dlg?.accept === true && dlg?.promptText === 'blue whale', detail: { ms: r.ms, result: v } }
  })
  add('js-dialog-wait-function-alert', 'bcdp_wait op=function alert is settled in the same call', async () => {
    await reset()
    const r = await call('bcdp_wait', { op: 'function', expression: "(() => { if (!window.__jsdFired) { window.__jsdFired = true; alert('from-wait'); } return true; })()", timeout: 5000, space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && v.op === 'function' && dlg?.type === 'alert' && dlg?.message === 'from-wait' && dlg?.accept === false, detail: { ms: r.ms, result: v } }
  })
  add('js-dialog-navigate-alert', 'bcdp_navigate alert on load settles and page.info reports lastDialog', async () => {
    await reset()
    const r = await call('bcdp_navigate', { url: 'http://127.0.0.1:' + serverInfo.port + '/js-dialog-nav.html', timeout: 10000, space: 'live' })
    const v = r.value || {}
    const dlg = v.page?.lastDialog
    return { ok: v.ok === true && dlg?.type === 'alert' && dlg?.message === 'from-navigate' && dlg?.accept === false && v.page?.title === 'after-navigate-alert', detail: { ms: r.ms, result: v } }
  })

  // ---- native dialog matrix (depends on the installed WPM + OS UIA) ----
  const dialog = async (id, title, args, verify) => add(id, title, async () => {
    await reset()
    if (args.savePayload !== undefined) await live.js('(window.__fixture.savePayload = ' + JSON.stringify(args.savePayload) + ', true)')
    const { savePayload, ...callArgs } = args
    const r = await call('bcdp_space', { op: 'dialog', space: 'live', timeoutMs: Number(process.env.LIVE_DIALOG_TIMEOUT_MS) || 30000, ...callArgs })
    const out = verify ? verify(r.value || {}, r.ms) : { ok: r.value?.ok === true, detail: {} }
    return { ok: out.ok, detail: { ms: r.ms, result: compactResult(r.value), ...out.detail } }
  })
  await dialog('dialog-folder-picker', 'folder-picker showDirectoryPicker selects temp folder', { scenario: 'folder-picker', paths: [folderDir], triggerSelector: '#fs-dir-btn' }, (v) => ({ ok: v.ok === true && v.evidence?.dialogClosed === true && v.evidence?.page?.verified === true && v.evidence?.page?.detail?.handle?.name === 'folder-with-files' }))
  await dialog('dialog-save-new', 'save-picker creates a new file with page + disk proof', { scenario: 'save-picker', paths: [join(savesDir, 'new-save.txt')], overwrite: false, triggerSelector: '#fs-save-btn', savePayload: 'saved-by-live-new-file-v1' }, (v, ms) => ({ ok: v.ok === true && v.evidence?.page?.verified === true && v.evidence?.disk?.verified === true && readText(join(savesDir, 'new-save.txt')) === 'saved-by-live-new-file-v1', detail: { disk: { exists: fileInfo(join(savesDir, 'new-save.txt')).exists, size: fileInfo(join(savesDir, 'new-save.txt')).size } } }))
  await dialog('dialog-fs-open', 'open-picker showOpenFilePicker selects file', { scenario: 'open-picker', paths: [fileAlpha], triggerSelector: '#fs-open-btn' }, (v) => ({ ok: v.ok === true && v.evidence?.page?.detail?.handle?.name === 'alpha.txt' }))
  await dialog('dialog-native-open-input', 'open-picker on button-triggered hidden input', { scenario: 'open-picker', paths: [fileBeta], triggerSelector: '#open-input-btn' }, (v) => ({ ok: v.ok === true && v.evidence?.page?.verified === true && has(v.evidence?.page?.detail?.files, 'beta.txt', betaInfo.size) }))
  await dialog('dialog-overwrite-false', 'save-picker overwrite:false refuses existing target and keeps original', { scenario: 'save-picker', paths: [existingSave], overwrite: false, triggerSelector: '#fs-save-btn', savePayload: 'must-not-replace-original' }, (v) => ({ ok: v.ok === false && v.code === 'would_overwrite' && v.evidence?.dialogClosed === true && readText(existingSave) === 'existing-original-must-stay-unchanged\n', detail: { diskUnchanged: readText(existingSave) === 'existing-original-must-stay-unchanged\n' } }))
  await dialog('dialog-overwrite-true', 'save-picker overwrite:true replaces existing target, verified', { scenario: 'save-picker', paths: [existingSave], overwrite: true, triggerSelector: '#fs-save-btn', savePayload: 'replaced-by-live-overwrite-true-longer-content-v2' }, (v) => ({ ok: v.ok === true && v.evidence?.disk?.verified === true && v.evidence?.disk?.replaced === true && readText(existingSave) === 'replaced-by-live-overwrite-true-longer-content-v2', detail: { disk: { matches: readText(existingSave) === 'replaced-by-live-overwrite-true-longer-content-v2', size: fileInfo(existingSave).size } } }))
  await dialog('dialog-invalid-paths-zero-side-effects', 'dialog scenarios refuse invalid paths before WPM spawn or page action', { scenario: 'save-picker', paths: [join(savesDir, 'no-such-parent', 'x.txt')], overwrite: false, triggerSelector: '#fs-save-btn' }, (v) => {
    // dedicated preflight matrix below
    return { ok: true }
  })

  // Replace the placeholder above with a proper zero-side-effect preflight matrix.
  const idx = scenarios.findIndex((s) => s.id === 'dialog-invalid-paths-zero-side-effects')
  scenarios[idx].fn = async () => {
    await reset()
    const before = mounted.subprocess.stats.stdin.length
    const cases = [
      ['relative', { scenario: 'open-picker', paths: ['rel.txt'], triggerSelector: '#fs-open-btn' }],
      ['missing-file', { scenario: 'open-picker', paths: [join(uploadsDir, 'missing.txt')], triggerSelector: '#fs-open-btn' }],
      ['directory-for-open', { scenario: 'open-picker', paths: [folderDir], triggerSelector: '#fs-open-btn' }],
      ['file-for-folder', { scenario: 'folder-picker', paths: [fileAlpha], triggerSelector: '#fs-dir-btn' }],
      ['missing-save-parent', { scenario: 'save-picker', paths: [join(savesDir, 'missing-parent', 'x.txt')], overwrite: false, triggerSelector: '#fs-save-btn' }],
    ]
    const results = []
    for (const [name, args] of cases) {
      const r = await call('bcdp_space', { op: 'dialog', space: 'live', timeoutMs: 15000, ...args })
      results.push({ name, code: r.value?.code, actionSent: r.value?.actionSent, ok: r.value?.ok === false && r.value.code === 'invalid_path' && r.value.actionSent === false })
    }
    const dialogSpawns = mounted.subprocess.stats.stdin.slice(before).filter((s) => s.includes('__bcdpDialogRaw')).length
    return { ok: dialogSpawns === 0 && results.every((x) => x.ok), detail: { ms: 0, dialogSpawns, results } }
  }
  add('dialog-no-wpm-unavailable', 'no installed WPM answers desktop_unavailable before page arm/UI action', async () => {
    if (!NO_WPM) return { ok: true, detail: { skippedCheck: 'run with --no-wpm in a separate runner process for live desktop_unavailable evidence' } }
    await reset()
    const before = mounted.subprocess.stats.stdin.length
    const r = await call('bcdp_space', { op: 'dialog', scenario: 'open-picker', paths: [fileAlpha], triggerSelector: '#fs-open-btn', space: 'live', timeoutMs: 15000 })
    const page = await live.jsJson("!!window.__fixture.openResult")
    const dialogSpawns = mounted.subprocess.stats.stdin.slice(before).filter((s) => s.includes('__bcdpDialogRaw')).length
    return { ok: dialogSpawns === 0 && r.value?.ok === false && r.value?.code === 'desktop_unavailable' && r.value?.actionSent === false && !page, detail: { ms: r.ms, result: compactResult(r.value), dialogSpawns, pageResultWritten: page } }
  })

  const selected = ONLY.length ? scenarios.filter((s) => ONLY.some((k) => s.id === k || s.id.includes(k))) : scenarios.filter((s) => s.id !== 'dialog-no-wpm-unavailable')
  if (selected.length === 0) record('selection', 'no live scenario matched --only', false, { only: ONLY, known: scenarios.map((s) => s.id) })
  for (const s of selected) {
    try {
      const out = await s.fn()
      record(s.id, s.title, out.ok, out.detail)
    } catch (err) {
      record(s.id, s.title, false, { error: String(err?.stack || err) })
    }
    await sleep(1400)
  }

  try { serverInfo.server.close() } catch {}
  for (const d of mounted.disposers) { try { d() } catch {} }
  report.finishedAt = new Date().toISOString()
  if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n')
  try {
    await new Promise((resolveStop) => {
      const bin = join(stage.stageRoot, 'node_modules', 'dsh-browser-cdp', 'runtime', 'ego-linux', 'bin', 'ego-browser.mjs')
      const child = spawn(process.execPath, [bin, '--stop'], { stdio: 'ignore', windowsHide: true, env: process.env })
      child.on('close', resolveStop); child.on('error', resolveStop); setTimeout(resolveStop, 5000)
    })
  } catch {}
  if (!KEEP) { try { rmSync(tempRoot, { recursive: true, force: true }) } catch {} }
  process.exit(report.summary.fail > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error('LIVE_FATAL', err?.stack || err)
  process.exit(1)
})
