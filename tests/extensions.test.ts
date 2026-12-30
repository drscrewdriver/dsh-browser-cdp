// extensions.test.ts -- pure B-layer extension request/result shaping assertions.
import { describe, expect, it } from 'vitest'
import { buildExtensionsScript, classifyExtensionsError, parseExtensionRequest, permissionsFromManifestText, summarizeExtension } from '../src/support/extensions.ts'

describe('parseExtensionRequest', () => {
  it('defaults to list and accepts absolute unpacked load + valid uninstall id', () => {
    expect(parseExtensionRequest({})).toEqual({ ok: true, action: 'list' })
    expect(parseExtensionRequest({ scenario: 'LIST' })).toEqual({ ok: true, action: 'list' })
    expect(parseExtensionRequest({ scenario: 'load', value: 'C:\\extensions\\mine' })).toEqual({ ok: true, action: 'load', path: 'C:\\extensions\\mine' })
    expect(parseExtensionRequest({ scenario: 'uninstall', value: 'a'.repeat(32) })).toEqual({ ok: true, action: 'uninstall', id: 'a'.repeat(32) })
  })
  it('refuses relative load paths, bad ids, unsupported actions and unknown actions', () => {
    expect(parseExtensionRequest({ scenario: 'load', value: 'relative/ext' })).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(parseExtensionRequest({ scenario: 'uninstall', value: 'short' })).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(parseExtensionRequest({ scenario: 'enable', value: 'a'.repeat(32) })).toMatchObject({ ok: false, code: 'unsupported_operation' })
    expect(parseExtensionRequest({ scenario: 'disable', value: 'a'.repeat(32) })).toMatchObject({ ok: false, code: 'unsupported_operation' })
    expect(parseExtensionRequest({ scenario: 'install', value: 'https://chrome.google.com/webstore' })).toMatchObject({ ok: false, code: 'unsupported_operation' })
    expect(parseExtensionRequest({ scenario: 'wat' })).toMatchObject({ ok: false, code: 'invalid_request' })
  })
})

describe('ExtensionInfo shaping', () => {
  it('exposes permissions from manifest but never returns the full extension path', () => {
    const summary = summarizeExtension({ id: 'x', name: 'X', version: '1.2.3', enabled: true, path: 'C:\\Users\\secret\\ext' }, JSON.stringify({ permissions: ['storage', 7], host_permissions: ['https://a.test/*'] }))
    expect(summary).toEqual({ id: 'x', name: 'X', version: '1.2.3', enabled: true, permissions: ['storage'], hostPermissions: ['https://a.test/*'], pathLength: 'C:\\Users\\secret\\ext'.length })
    expect(JSON.stringify(summary)).not.toContain('secret')
  })
  it('malformed manifest text degrades to empty permissions', () => {
    expect(permissionsFromManifestText('{bad')).toEqual({ permissions: [], hostPermissions: [] })
    expect(permissionsFromManifestText(null)).toEqual({ permissions: [], hostPermissions: [] })
    expect(summarizeExtension({ id: 'x', name: 'X', version: '1', enabled: false, path: 'C:\\e' }, null)).toMatchObject({ enabled: false, permissions: [], hostPermissions: [] })
  })
})

describe('Extensions CDP script/error classification', () => {
  it('builds a browser-level CDP call and parses raw response payload', () => {
    const script = buildExtensionsScript('Extensions.loadUnpacked', { path: 'C:\\a' }, '__S__')
    expect(script).toContain('Extensions.loadUnpacked')
    expect(script).toContain(JSON.stringify({ path: 'C:\\a' }))
    expect(script).toContain('__extRaw.result')
    expect(script).toContain('__S__')
  })
  it('maps domain-unavailable errors to actionable engine_unsupported and others to operation_failed', () => {
    expect(classifyExtensionsError('Method not available.')).toMatchObject({ code: 'engine_unsupported', retry: 'never' })
    expect(classifyExtensionsError('Method not available.').text).toContain('Extensions CDP domain')
    expect(classifyExtensionsError('not an extension id')).toMatchObject({ code: 'operation_failed', retry: 'reobserve' })
  })
})
