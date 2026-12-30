// native-dialog-page.ts -- the page half of the native-dialog bridge: arm a picker WITHOUT awaiting
// its final promise, then read back the settlement later (possibly from another CLI invocation).
//
// The registry lives on window.__bcdpNativeDialog. The File System Access entry points are wrapped
// once (keeping the originals) so that whichever API the page calls -- directly or from a click
// handler -- records its promise under the operation id active at call time. input[type=file]
// pickers have no JS promise; their proof is read from input.files (name + size per file).
import type { NativeDialogKind, NativeDialogTrigger } from './native-dialog-contract.ts'

export interface NativeDialogArmInput {
  id: string
  kind: NativeDialogKind
  trigger: NativeDialogTrigger
  alreadyOpen: boolean
  /** Internal: install the registry but leave the selector click to the trusted CDP input port. */
  deferSelectorClick?: boolean
}

export interface NativeDialogArmResult {
  ok: boolean
  error?: string
  state?: string
}

export interface NativeDialogSettlement {
  state: 'pending' | 'fulfilled' | 'rejected' | 'missing'
  detail?: unknown
  error?: { name?: string; message?: string }
  entryState?: string
}

export interface NativeDialogPagePort {
  arm(input: NativeDialogArmInput): Promise<NativeDialogArmResult>
  settle(input: { id: string; kind: NativeDialogKind }): Promise<NativeDialogSettlement>
  finish?(id: string): Promise<void>
}

export type NativeDialogTrustedClick = (selector: string) => Promise<{ ok: boolean; error?: string }>

const REGISTRY_SETUP = [
  "  var root = window;",
  "  var nd = root.__bcdpNativeDialog;",
  "  if (!nd) { nd = root.__bcdpNativeDialog = { activeId: '', entries: Object.create(null), orig: null }; }",
  "  if (!nd.entries) nd.entries = Object.create(null);",
  "  function describeHandle(h) { return h && typeof h === 'object' ? { kind: String(h.kind || ''), name: String(h.name || '') } : null; }",
  "  function describeResult(result) {",
  "    if (Array.isArray(result)) return { handles: result.map(describeHandle).filter(Boolean) };",
  "    if (result && typeof result === 'object' && ('kind' in result || typeof result.name === 'string')) return { handle: describeHandle(result) };",
  "    return { value: null };",
  "  }",
  "  function describeError(err) { return { name: String((err && err.name) || 'Error'), message: String((err && err.message) || err) }; }",
  "  if (!nd.orig) {",
  "    nd.orig = {};",
  "    ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker'].forEach(function (name) {",
  "      var orig = root[name];",
  "      if (typeof orig !== 'function') return;",
  "      nd.orig[name] = orig.bind(root);",
  "      root[name] = function () {",
  "        var p = nd.orig[name].apply(root, arguments);",
  "        var aid = nd.activeId;",
  "        if (aid) {",
  "          var entry = nd.entries[aid] || (nd.entries[aid] = { id: aid, state: 'pending' });",
  "          entry.api = name; entry.state = 'pending'; entry.result = null; entry.error = null;",
  "          p.then(function (res) { entry.state = 'fulfilled'; entry.result = describeResult(res); entry.settledAt = Date.now(); },",
  "                 function (err) { entry.state = 'rejected'; entry.error = describeError(err); entry.settledAt = Date.now(); });",
  "        }",
  "        return p;",
  "      };",
  "    });",
  "  }",
]

/** Script that installs/updates the page registry and triggers the picker WITHOUT awaiting it. */
export function buildNativeDialogArmScript(input: NativeDialogArmInput): string {
  const out: string[] = ['(() => {']
  out.push(...REGISTRY_SETUP)
  out.push(`  nd.activeId = ${JSON.stringify(input.id)};`)
  out.push(`  var entry = nd.entries[${JSON.stringify(input.id)}] = { id: ${JSON.stringify(input.id)}, kind: ${JSON.stringify(input.kind)}, state: 'armed', createdAt: Date.now() };`)
  if (input.alreadyOpen || input.trigger.via === 'none') {
    out.push("  entry.state = 'pending';")
    out.push("  return { ok: true, state: entry.state, id: entry.id };")
    out.push('})()')
    return out.join('\n')
  }
  if (input.trigger.via === 'selector') {
    out.push(`  try {`)
    out.push(`    var el = document.querySelector(${JSON.stringify(input.trigger.selector)});`)
    out.push("    if (!el) { entry.state = 'arm-error'; entry.error = { name: 'Error', message: 'no element matches triggerSelector' }; return { ok: false, error: 'no element matches triggerSelector', state: entry.state, id: entry.id }; }")
    out.push("    if (el.matches && el.matches('input[type=file]')) entry.proofSelector = " + JSON.stringify(input.trigger.selector) + ';')
    out.push('    if (' + (input.deferSelectorClick === true ? 'false' : 'true') + ') el.click();')
    out.push("    if (entry.state === 'armed') entry.state = 'pending';")
    out.push('    return { ok: true, state: entry.state, id: entry.id };')
    out.push("  } catch (err) { entry.state = 'arm-error'; entry.error = describeError(err); return { ok: false, error: String((err && err.message) || err), state: entry.state, id: entry.id }; }")
    out.push('})()')
    return out.join('\n')
  }
  // triggerScript: run inside an async function WITHOUT awaiting it; FSA wrappers capture the promise.
  out.push('  try {')
  out.push('    var __bcdpRet = (async function () {')
  out.push(input.trigger.script)
  out.push('    })();')
  out.push("    if (__bcdpRet && typeof __bcdpRet.then === 'function') __bcdpRet.catch(function () {});")
  out.push("    if (entry.state === 'armed') entry.state = 'pending';")
  out.push('    return { ok: true, state: entry.state, id: entry.id };')
  out.push("  } catch (err) { entry.state = 'arm-error'; entry.error = describeError(err); return { ok: false, error: String((err && err.message) || err), state: entry.state, id: entry.id }; }")
  out.push('})()')
  return out.join('\n')
}

/** Read-only script: current page settlement for one operation id (never triggers anything). */
export function buildNativeDialogSettleScript(input: { id: string; kind: NativeDialogKind }): string {
  const code = [
    '(() => {',
    '  var id = ' + JSON.stringify(input.id) + '; var kind = ' + JSON.stringify(input.kind) + ';',
    '  var nd = window.__bcdpNativeDialog;',
    '  var entry = nd && nd.entries ? nd.entries[id] : null;',
    '  if (!entry) {',
    '    if (kind === "open-picker") {',
    '      var lists = Array.prototype.slice.call(document.querySelectorAll("input[type=file]")).map(function (el) { return Array.prototype.slice.call(el.files || []).map(function (f) { return { name: String(f.name), size: Number(f.size) }; }); }).filter(function (l) { return l.length > 0; });',
    '      if (lists.length > 0) return { state: "fulfilled", detail: { inputFiles: lists[0] } };',
    '    }',
    '    return { state: "missing" };',
    '  }',
    '  if (entry.state === "rejected" || entry.state === "arm-error") return { state: "rejected", error: entry.error || { name: "Error", message: "picker was rejected" }, entryState: entry.state };',
    '  if (entry.state === "fulfilled") return { state: "fulfilled", detail: entry.result || null, entryState: entry.state };',
    '  if (kind === "open-picker") {',
    '    var inputs = [];',
    '    if (entry.proofSelector) { var one = document.querySelector(entry.proofSelector); if (one && one.files && one.files.length > 0) inputs = Array.prototype.slice.call(one.files).map(function (f) { return { name: String(f.name), size: Number(f.size) }; }); }',
    '    if (inputs.length === 0) { Array.prototype.forEach.call(document.querySelectorAll("input[type=file]"), function (el) { if (inputs.length === 0 && el.files && el.files.length > 0) inputs = Array.prototype.slice.call(el.files).map(function (f) { return { name: String(f.name), size: Number(f.size) }; }); }); }',
    '    if (inputs.length > 0) return { state: "fulfilled", detail: { inputFiles: inputs }, entryState: entry.state };',
    '  }',
    '  return { state: "pending", entryState: entry.state };',
    '})()',
  ].join('\n')
  return code
}

/** Cleanup marker: keep a pending entry so a late result can still be read; never reused for a new id. */
export function buildNativeDialogFinishScript(id: string): string {
  return [
    '(() => {',
    '  var nd = window.__bcdpNativeDialog; var e = nd && nd.entries ? nd.entries[' + JSON.stringify(id) + '] : null;',
    '  if (e) { e.finished = true; e.finishedAt = Date.now(); }',
    '  if (nd && nd.activeId === ' + JSON.stringify(id) + ') nd.activeId = "";',
    '  return { ok: true };',
    '})()',
  ].join('\n')
}

/** Build the page port from the host's page.evaluate (the same runner every other tool uses). */
export function createNativeDialogPagePort(evaluate: (script: string) => Promise<unknown>, trustedClick?: NativeDialogTrustedClick): NativeDialogPagePort {
  return {
    async arm(input) {
      try {
        const defer = input.trigger.via === 'selector' && typeof trustedClick === 'function' && input.alreadyOpen !== true
        const scriptInput: NativeDialogArmInput = defer ? { ...input, deferSelectorClick: true } : input
        const out = await evaluate(buildNativeDialogArmScript(scriptInput)) as NativeDialogArmResult | null
        if (!out || out.ok !== true) return { ok: false, error: String(out?.error ?? 'the page did not arm the picker'), state: out?.state }
        if (defer) {
          const clicked = await trustedClick(input.trigger.via === 'selector' ? input.trigger.selector : '')
          if (!clicked.ok) {
            // Hidden/zero-size inputs cannot receive a CDP pointer click; fall back to the original
            // synchronous DOM click (still a dialog-free quick lane unless the page itself opens FSA).
            const fallback = await evaluate(buildNativeDialogArmScript(input)) as NativeDialogArmResult | null
            if (!fallback || fallback.ok !== true) return { ok: false, error: String(fallback?.error ?? clicked.error ?? 'the page did not arm the picker'), state: fallback?.state }
            return { ok: true, state: fallback.state }
          }
        }
        return { ok: true, state: out.state }
      } catch (err) {
        return { ok: false, error: String((err as Error)?.message ?? err) }
      }
    },
    async settle(input) {
      try {
        const out = await evaluate(buildNativeDialogSettleScript(input)) as NativeDialogSettlement | null
        if (!out || typeof out !== 'object' || typeof out.state !== 'string') return { state: 'missing' }
        return out
      } catch {
        return { state: 'missing' }
      }
    },
    async finish(id) {
      try { await evaluate(buildNativeDialogFinishScript(id)) } catch { /* best-effort marker */ }
    },
  }
}
