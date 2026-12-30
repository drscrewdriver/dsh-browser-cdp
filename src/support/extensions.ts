// extensions.ts -- B-layer extension management over Chrome's browser-level CDP Extensions domain.
// Pure request/response shaping only; the browser connection and filesystem reads stay in index.ts.
export type ExtensionAction = 'list' | 'load' | 'uninstall' | 'enable' | 'disable' | 'install'

export type ExtensionParse =
  | { ok: true; action: 'list' }
  | { ok: true; action: 'load'; path: string }
  | { ok: true; action: 'uninstall'; id: string }
  | { ok: false; code: 'invalid_request' | 'unsupported_operation'; retry: 'never'; message: string; action: string }

export interface ExtensionSummary {
  id: string
  name: string
  version: string
  enabled: boolean
  permissions: string[]
  hostPermissions: string[]
  pathLength: number
}

export interface ExtensionRawInfo {
  id?: unknown
  name?: unknown
  version?: unknown
  enabled?: unknown
  path?: unknown
}

const UNSUPPORTED: Record<string, string> = {
  enable: 'Chrome 159 CDP Extensions has no enable command; enable/disable needs a profile policy change plus browser restart (not implemented)',
  disable: 'Chrome 159 CDP Extensions has no disable command; enable/disable needs a profile policy change plus browser restart (not implemented)',
  install: 'Chrome 159 CDP Extensions cannot install store extensions; only load an unpacked extension directory with action=load',
}

export function parseExtensionRequest(args: Record<string, unknown>): ExtensionParse {
  const rawAction = typeof args.scenario === 'string' ? args.scenario.trim().toLowerCase() : ''
  const action = rawAction || 'list'
  if (action === 'list') return { ok: true, action: 'list' }
  if (Object.prototype.hasOwnProperty.call(UNSUPPORTED, action)) {
    return { ok: false, code: 'unsupported_operation', retry: 'never', message: UNSUPPORTED[action], action }
  }
  const value = typeof args.value === 'string' ? args.value.trim() : ''
  if (action === 'load') {
    if (value === '') return { ok: false, code: 'invalid_request', retry: 'never', message: 'action=load needs value: the absolute path to an unpacked extension directory', action }
    if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value)) {
      return { ok: false, code: 'invalid_request', retry: 'never', message: 'action=load needs an absolute unpacked-extension directory path', action }
    }
    return { ok: true, action: 'load', path: value }
  }
  if (action === 'uninstall') {
    if (value === '') return { ok: false, code: 'invalid_request', retry: 'never', message: 'action=uninstall needs value: the extension id', action }
    if (!/^[a-p]{32}$/.test(value)) {
      return { ok: false, code: 'invalid_request', retry: 'never', message: 'action=uninstall needs a 32-character Chrome extension id (a-p)', action }
    }
    return { ok: true, action: 'uninstall', id: value }
  }
  return { ok: false, code: 'invalid_request', retry: 'never', message: 'unknown extensions action; use list | load | uninstall (enable/disable/install are explicitly unsupported)', action }
}

export function permissionsFromManifestText(text: string | null | undefined): { permissions: string[]; hostPermissions: string[] } {
  if (!text) return { permissions: [], hostPermissions: [] }
  try {
    const m = JSON.parse(text) as { permissions?: unknown; host_permissions?: unknown; optional_permissions?: unknown }
    const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    // Optional permissions are capabilities the extension may request later; list them only with their own key
    // avoided here because ExtensionSummary has no optional field. Keep only declared permissions.
    return { permissions: strings(m.permissions), hostPermissions: strings(m.host_permissions) }
  } catch {
    return { permissions: [], hostPermissions: [] }
  }
}

export function summarizeExtension(info: ExtensionRawInfo, manifestText?: string | null): ExtensionSummary {
  const perm = permissionsFromManifestText(manifestText)
  const p = typeof info.path === 'string' ? info.path : ''
  return {
    id: typeof info.id === 'string' ? info.id : '',
    name: typeof info.name === 'string' ? info.name : '',
    version: typeof info.version === 'string' ? info.version : '',
    enabled: info.enabled === true,
    permissions: perm.permissions,
    hostPermissions: perm.hostPermissions,
    pathLength: p.length,
  }
}

export function buildExtensionsScript(method: string, params: Record<string, unknown>, sentinel: string): string {
  return [
    'try {',
    '  var __extRaw = await cdp(' + JSON.stringify(method) + ', ' + JSON.stringify(params) + ');',
    '  var __extPayload = __extRaw && __extRaw.result && typeof __extRaw.result === "object" ? __extRaw.result : (__extRaw || {});',
    '  console.log(' + JSON.stringify(sentinel) + ' + JSON.stringify({ ok: true, payload: __extPayload }));',
    '} catch (err) {',
    '  console.log(' + JSON.stringify(sentinel) + ' + JSON.stringify({ ok: false, error: String((err && err.message) || err) }));',
    '}',
  ].join('\n')
}

export function classifyExtensionsError(message: string): { code: 'engine_unsupported' | 'operation_failed'; retry: 'never' | 'reobserve'; text: string } {
  const low = message.toLowerCase()
  if (low.includes('method not available') || low.includes('not supported') || low.includes('unsupported')) {
    return {
      code: 'engine_unsupported',
      retry: 'never',
      text: 'Extensions CDP domain is unavailable on this channel/browser version; a Chromium browser whose browser-level CDP exposes Extensions is required (older/non-Chromium or restricted channels cannot manage extensions here). (' + message.slice(0, 160) + ')',
    }
  }
  return { code: 'operation_failed', retry: 'reobserve', text: message.slice(0, 300) }
}
