// upload-file-chooser.ts -- the no-dialog lane of bcdp_upload: host-side argument/path checks plus
// the two page-side runners (direct <input> setInputFiles, and button-triggered FileChooser capture).
//
// WHY SPLIT HOST AND PAGE. The host can stat a path before any page or desktop action (absolute?
// file or directory? exists?), so a bad call is refused with zero clicks. The page side is the only
// place that can see whether the target input is webkitdirectory / multiple, and only the page
// runtime can intercept the FileChooser a button opens. Keep both runners as self-contained JS
// source strings: buildScript embeds them verbatim, and tests execute the SAME string against a
// fake page via vm, so what is tested is what the harness runs.
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

export const UPLOAD_INVALID_ARGUMENT = 'invalid_argument'
export const UPLOAD_INVALID_PATH = 'invalid_path'
export const UPLOAD_DEFAULT_TIMEOUT_MS = 15_000

export interface UploadPlan {
  selector?: string
  triggerSelector?: string
  paths: string[]
  directory: boolean
}

export type UploadCheck =
  | { ok: true; plan: UploadPlan }
  | { ok: false; code: typeof UPLOAD_INVALID_ARGUMENT | typeof UPLOAD_INVALID_PATH; error: string; stage: 'args' | 'path' }

export interface UploadIo {
  stat?: (path: string) => Promise<{ isFile(): boolean; isDirectory(): boolean }>
  isAbsolute?: (path: string) => boolean
}

function fail(code: typeof UPLOAD_INVALID_ARGUMENT | typeof UPLOAD_INVALID_PATH, error: string, stage: 'args' | 'path'): UploadCheck {
  return { ok: false, code, error, stage }
}

/** Pure argument check: exactly one of selector/triggerSelector, exactly one of path/paths,
 * non-empty absolute paths, directory only as a single path. No filesystem, no page. */
export function normalizeUploadArgs(
  args: Record<string, unknown>,
  isAbsolutePath: (p: string) => boolean = isAbsolute,
): UploadCheck {
  const readStr = (value: unknown): { ok: true; value: string } | { ok: false } =>
    typeof value === 'string' ? { ok: true, value: value.trim() } : value === undefined ? { ok: true, value: '' } : { ok: false }
  const selector = readStr(args.selector)
  const trigger = readStr(args.triggerSelector)
  if (!selector.ok) return fail(UPLOAD_INVALID_ARGUMENT, 'selector must be a string', 'args')
  if (!trigger.ok) return fail(UPLOAD_INVALID_ARGUMENT, 'triggerSelector must be a string', 'args')
  if (selector.value !== '' && trigger.value !== '') {
    return fail(UPLOAD_INVALID_ARGUMENT, 'selector and triggerSelector are mutually exclusive: give exactly one (selector = the file input itself; triggerSelector = the button that opens the file chooser)', 'args')
  }
  if (selector.value === '' && trigger.value === '') {
    return fail(UPLOAD_INVALID_ARGUMENT, 'provide exactly one of selector (the <input type=file>) or triggerSelector (the button that opens a file chooser)', 'args')
  }
  const hasPath = args.path !== undefined
  const hasPaths = args.paths !== undefined
  if (hasPath && hasPaths) return fail(UPLOAD_INVALID_ARGUMENT, 'path and paths are mutually exclusive: give a single path, or a paths array', 'args')
  if (!hasPath && !hasPaths) return fail(UPLOAD_INVALID_ARGUMENT, 'provide exactly one of path (a path string) or paths (an array of path strings)', 'args')
  let list: unknown[]
  if (hasPath) {
    const path = readStr(args.path)
    if (!path.ok || path.value === '') return fail(UPLOAD_INVALID_ARGUMENT, 'path must be a non-empty absolute path string', 'args')
    list = [path.value]
  } else {
    if (!Array.isArray(args.paths)) return fail(UPLOAD_INVALID_ARGUMENT, 'paths must be a non-empty array of absolute path strings', 'args')
    list = args.paths as unknown[]
  }
  if (list.length === 0) return fail(UPLOAD_INVALID_ARGUMENT, 'paths must not be empty: give at least one absolute file or directory path', 'args')
  const paths: string[] = []
  for (const item of list) {
    const value = readStr(item)
    if (!value.ok || value.value === '') return fail(UPLOAD_INVALID_ARGUMENT, 'every entry in paths must be a non-empty absolute path string', 'args')
    if (!isAbsolutePath(value.value)) return fail(UPLOAD_INVALID_PATH, 'a relative path is not allowed; pass an absolute path from the caller (not from page text)', 'path')
    paths.push(value.value)
  }
  if (args.directory !== undefined && typeof args.directory !== 'boolean') {
    return fail(UPLOAD_INVALID_ARGUMENT, 'directory must be a boolean', 'args')
  }
  const directory = args.directory === true
  if (directory && paths.length !== 1) {
    return fail(UPLOAD_INVALID_ARGUMENT, 'directory:true takes exactly one directory path, not a list', 'args')
  }
  return {
    ok: true,
    plan: {
      ...(selector.value !== '' ? { selector: selector.value } : {}),
      ...(trigger.value !== '' ? { triggerSelector: trigger.value } : {}),
      paths,
      directory,
    },
  }
}

/** Argument check + Node stat: refuse nonexistent paths, directories sent to an ordinary file upload,
 * and files marked as directory input, all BEFORE any page or desktop action. */
export async function preflightUploadArgs(
  args: Record<string, unknown>,
  io: UploadIo = {},
): Promise<UploadCheck> {
  const normalized = normalizeUploadArgs(args, io.isAbsolute ?? isAbsolute)
  if (!normalized.ok) return normalized
  const statFn = io.stat ?? (async (p: string) => stat(p))
  for (const p of normalized.plan.paths) {
    let info: { isFile(): boolean; isDirectory(): boolean }
    try {
      info = await statFn(p)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      return fail(UPLOAD_INVALID_PATH, code === 'ENOENT' ? 'path does not exist: ' + p : 'cannot stat path (' + String(code ?? (err as Error)?.message ?? err) + '): ' + p, 'path')
    }
    if (normalized.plan.directory) {
      if (!info.isDirectory()) return fail(UPLOAD_INVALID_PATH, 'directory:true requires a directory path; a file was given: ' + p, 'path')
    } else {
      if (info.isDirectory()) return fail(UPLOAD_INVALID_PATH, 'a directory was given but directory:true was not set; ordinary file inputs only accept files: ' + p, 'path')
      if (!info.isFile()) return fail(UPLOAD_INVALID_PATH, 'path is neither a regular file nor a directory: ' + p, 'path')
    }
  }
  return normalized
}

/** Page-side runner for selector: probe the input BEFORE setInputFiles (exists / directory /
 * multiple), then set files and read input.files back as page-side proof. Self-contained JS. */
export const UPLOAD_DIRECT_SOURCE = `async function (page, opts) {
  var selector = opts.selector;
  var probe = '(() => { var el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return { exists: false }; return { exists: true, multiple: !!el.multiple, directory: !!(el.webkitdirectory || el.hasAttribute("webkitdirectory")) }; })()';
  var info;
  try { info = await page.evaluate(probe); } catch (err) { return { ok: false, stage: 'probe', error: 'could not inspect the input: ' + String(err && err.message || err) }; }
  if (!info || !info.exists) return { ok: false, stage: 'probe', error: 'no element matches ' + selector };
  if (opts.directory && !info.directory) return { ok: false, stage: 'probe', error: selector + ' is not a directory input (webkitdirectory); refusing to send a folder to an ordinary file input' };
  if (!opts.directory && info.directory) return { ok: false, stage: 'probe', error: selector + ' is a directory input (webkitdirectory); pass directory:true with one folder' };
  if (!opts.directory && opts.files.length > 1 && !info.multiple) return { ok: false, stage: 'probe', error: selector + ' does not accept multiple files (no multiple attribute)' };
  var arg = opts.directory ? opts.files[0] : opts.files.length === 1 ? opts.files[0] : opts.files;
  try { await page.locator(selector).setInputFiles(arg); } catch (err) { return { ok: false, stage: 'setFiles', error: 'setInputFiles refused: ' + String(err && err.message || err) }; }
  var proofExpr = '(() => { var el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return { files: [] }; return { files: Array.prototype.slice.call(el.files || []).map(function (f) { return { name: f.name, size: f.size }; }) }; })()';
  var proof;
  var files = [];
  for (var attempt = 0; attempt < 20; attempt++) {
    try { proof = await page.evaluate(proofExpr); } catch (err) { return { ok: false, stage: 'proof', error: 'setInputFiles ran but input.files could not be read back: ' + String(err && err.message || err) }; }
    files = (proof && Array.isArray(proof.files)) ? proof.files : [];
    if (files.length > 0) break;
    await new Promise(function (r) { setTimeout(r, 25); });
  }
  if (files.length === 0) return { ok: false, stage: 'proof', error: 'setInputFiles ran but the input holds no files' };
  return { ok: true, upload: selector, files: files, directory: !!opts.directory };
}`

/** Page-side runner for triggerSelector: arm FileChooser interception BEFORE the click,
 * click the trigger, await the chooser with one bounded timer, then setFiles. The timer is
 * cleared on every exit; a late chooser rejection is swallowed so it cannot become an
 * unhandled rejection in the harness script. When the runtime's waitForEvent only knows
 * 'download' (the vendored Ego runtime), fall back to browser-side interception of the
 * programmatic file-input click and fill the recorded input through locator.setInputFiles --
 * still no native chooser. Self-contained JS. */
export const UPLOAD_CHOOSER_SOURCE = `async function (page, opts) {
  var timeout = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 15000;
  var triggerSelector = opts.triggerSelector;
  async function clickTrigger() {
    if (typeof page.click === 'function') { await page.click(triggerSelector); return; }
    if (typeof page.locator === 'function') {
      var loc = page.locator(triggerSelector);
      if (loc && typeof loc.click === 'function') { await loc.click(); return; }
    }
    throw new Error('this browser runtime has no click for triggerSelector');
  }
  var mode = 'none';
  if (typeof page.waitForFileChooser === 'function') mode = 'filechooser';
  else if (typeof page.waitForEvent === 'function') {
    var supported = await new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(true); } }, 25);
      try {
        var probe = page.waitForEvent('filechooser', { timeout: 5 });
        Promise.resolve(probe).then(function () { if (!done) { done = true; clearTimeout(timer); resolve(true); } },
          function (err) {
            if (done) return;
            done = true; clearTimeout(timer);
            var msg = String(err && err.message || err);
            resolve(!/(supports only|not support|unsupported|unknown event|invalid event)/i.test(msg));
          });
      } catch (err) { if (!done) { done = true; clearTimeout(timer); resolve(false); } }
    });
    mode = supported ? 'event' : 'dom';
  } else {
    return { ok: false, stage: 'arm', error: 'this browser runtime has no FileChooser interception (neither waitForFileChooser nor waitForEvent)' };
  }
  if (mode === 'filechooser' || mode === 'event') {
    var armed;
    try {
      armed = mode === 'filechooser' ? page.waitForFileChooser({ timeout: timeout }) : page.waitForEvent('filechooser', { timeout: timeout });
    } catch (err) { return { ok: false, stage: 'arm', error: 'could not arm file chooser interception: ' + String(err && err.message || err) }; }
    var chooserPromise = Promise.resolve(armed);
    chooserPromise.catch(function () {});
    var deadline = Date.now() + timeout;
    var timer = null;
    try {
      await clickTrigger();
      var chooser = await new Promise(function (resolve, reject) {
        var remaining = Math.max(0, deadline - Date.now());
        timer = setTimeout(function () { reject(new Error('file chooser did not appear within ' + timeout + 'ms')); }, remaining);
        chooserPromise.then(resolve, reject);
      });
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (!chooser || typeof chooser.setFiles !== 'function') return { ok: false, stage: 'chooser', error: 'the file chooser has no setFiles()' };
      var arg = opts.directory ? opts.files[0] : opts.files.length === 1 ? opts.files[0] : opts.files;
      var res;
      try { res = await chooser.setFiles(arg); } catch (err) { return { ok: false, stage: 'setFiles', error: 'file chooser refused the files: ' + String(err && err.message || err) }; }
      var out = { ok: true, trigger: triggerSelector, upload: null, files: opts.files.length, directory: !!opts.directory };
      if (res && res.dialog) out.dialog = res.dialog;
      return out;
    } catch (err) {
      if (timer !== null) clearTimeout(timer);
      chooserPromise.catch(function () {});
      return { ok: false, stage: 'chooser', error: String(err && err.message || err) };
    }
  }
  var INSTALL = '(() => {' +
    '  var cap = window.__bcdpChooserCap || (window.__bcdpChooserCap = {});'
    + '  cap.token = "bcdp-chooser-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);'
    + '  cap.triggered = false; cap.input = null; cap.by = "";'
    + '  function remember(el, by) {'
    + '    if (!el || String(el.tagName || "").toUpperCase() !== "INPUT") return;'
    + '    if (String(el.type || "").toLowerCase() !== "file") return;'
    + '    el.setAttribute("data-bcdp-chooser-target", cap.token);'
    + '    cap.input = el; cap.triggered = true; cap.by = by;'
    + '  }'
    + '  var proto = window.HTMLInputElement && HTMLInputElement.prototype;'
    + '  if (proto && !proto.__bcdpChooserPatched) {'
    + '    var origClick = proto.click;'
    + '    proto.click = function () {'
    + '      if (this && String(this.type || "").toLowerCase() === "file") { remember(this, "input.click"); return undefined; }'
    + '      return origClick.apply(this, arguments);'
    + '    };'
    + '    proto.__bcdpChooserPatched = true;'
    + '  }'
    + '  if (!window.__bcdpChooserClickCapture) {'
    + '    window.__bcdpChooserClickCapture = function (e) {'
    + '      var c = window.__bcdpChooserCap; if (!c || !c.token) return;'
    + '      var t = e.target; var input = null; var by = "";'
    + '      if (t && String(t.tagName || "").toUpperCase() === "LABEL" && t.control && String(t.control.type || "").toLowerCase() === "file") { input = t.control; by = "label"; }'
    + '      else if (t && String(t.tagName || "").toUpperCase() === "INPUT" && String(t.type || "").toLowerCase() === "file") { input = t; by = "input-click"; }'
    + '      if (input) {'
    + '        remember(input, by);'
    + '        if (e && typeof e.preventDefault === "function") e.preventDefault();'
    + '        if (typeof e.stopImmediatePropagation === "function" && by === "label") e.stopImmediatePropagation();'
    + '      }'
    + '    };'
    + '    document.addEventListener("click", window.__bcdpChooserClickCapture, true);'
    + '  }'
    + '  return { ok: true, token: cap.token };'
    + '})()';
  var installed;
  try { installed = await page.evaluate(INSTALL); } catch (err) { return { ok: false, stage: 'arm', error: 'could not install file-input interception: ' + String(err && err.message || err) }; }
  if (!installed || installed.ok !== true) return { ok: false, stage: 'arm', error: 'could not install file-input interception' };
  try { await clickTrigger(); } catch (err) { return { ok: false, stage: 'chooser', error: String(err && err.message || err) }; }
  var hit = null;
  for (var i = 0; i < 40; i++) {
    try {
      hit = await page.evaluate("(() => { var c = window.__bcdpChooserCap; if (!c || !c.triggered || !c.input) return null; return { selector: '[data-bcdp-chooser-target=' + c.token + ']', by: c.by }; })()");
    } catch (err) { return { ok: false, stage: 'chooser', error: 'could not inspect the intercepted file input: ' + String(err && err.message || err) }; }
    if (hit && hit.selector) break;
    await new Promise(function (r) { setTimeout(r, 25); });
  }
  if (!hit || !hit.selector) return { ok: false, stage: 'chooser', error: 'the trigger did not invoke a file input (no FileChooser event and no input.click/label interception)' };
  var argFallback = opts.directory ? opts.files[0] : opts.files.length === 1 ? opts.files[0] : opts.files;
  try { await page.locator(hit.selector).setInputFiles(argFallback); } catch (err) { return { ok: false, stage: 'setFiles', error: 'file chooser refused the files: ' + String(err && err.message || err) }; }
  var proof;
  var files = [];
  for (var attempt = 0; attempt < 20; attempt++) {
    try {
      proof = await page.evaluate("(() => { var el = document.querySelector(" + JSON.stringify(hit.selector) + "); if (!el) return { files: [] }; return { files: Array.prototype.slice.call(el.files || []).map(function (f) { return { name: f.name, size: f.size }; }) }; })()");
    } catch (err) { return { ok: false, stage: 'proof', error: 'setInputFiles ran but input.files could not be read back: ' + String(err && err.message || err) }; }
    files = (proof && Array.isArray(proof.files)) ? proof.files : [];
    if (files.length > 0) break;
    await new Promise(function (r) { setTimeout(r, 25); });
  }
  if (files.length === 0) return { ok: false, stage: 'proof', error: 'setInputFiles ran but the input holds no files' };
  return { ok: true, trigger: triggerSelector, upload: hit.selector, files: files, by: hit.by, mode: 'dom-intercept', directory: !!opts.directory };
} `
