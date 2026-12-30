// native-dialog-owner.test.ts -- owner PID comes only from host facts, never from page content.
import { describe, expect, it } from 'vitest'
import { descendantsFromTree, portOfEndpoint, resolveNativeDialogOwnerPid } from '../src/support/native-dialog-owner.ts'

describe('portOfEndpoint', () => {
  it('parses loopback http(s) / ws(s) endpoints and host:port', () => {
    expect(portOfEndpoint('http://127.0.0.1:9333')).toBe(9333)
    expect(portOfEndpoint('ws://127.0.0.1:9222/devtools/browser/abc')).toBe(9222)
    expect(portOfEndpoint('http://localhost:8080/json')).toBe(8081 & 0 || 8080)
    expect(portOfEndpoint('127.0.0.1:9555')).toBe(9555)
    expect(portOfEndpoint('http://[::1]:9333')).toBe(9333)
  })
  it('refuses remote endpoints, invalid strings and empty values', () => {
    for (const bad of ['http://192.168.1.20:9333', 'http://example.com:9222', 'ws://10.0.0.5:9222/x', '', '   ', 'nonsense::', undefined, null]) {
      expect(portOfEndpoint(bad), String(bad)).toBeNull()
    }
  })
})

describe('resolveNativeDialogOwnerPid', () => {
  it('derives descendant pids from a process tree (Chrome dialog utility belongs to owner browser)', () => {
    const rows = [
      { pid: 100, ppid: 1 },
      { pid: 200, ppid: 100 },
      { pid: 300, ppid: 200 },
      { pid: 400, ppid: 1 },
      { pid: 500, ppid: 300 },
    ]
    expect(descendantsFromTree(100, rows)).toEqual([200, 300, 500])
    expect(descendantsFromTree(400, rows)).toEqual([])
    expect(descendantsFromTree(0, rows)).toEqual([])
  })
  it('uses the OS listener pid on the active local cdp endpoint port (wins over the launcher record)', () => {
    const seen: number[] = []
    const pid = resolveNativeDialogOwnerPid({
      link: { kind: 'cdp', endpoint: 'http://127.0.0.1:9333' },
      listenerPid: (port) => { seen.push(port); return 4242 },
      record: { pid: 111, port: 9333 },
    })
    expect(seen).toEqual([9333])
    expect(pid).toBe(4242)
  })
  it('falls back to the launcher record only when its port equals the endpoint port', () => {
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'cdp', endpoint: 'http://127.0.0.1:9333' }, listenerPid: () => null, record: { pid: 111, port: 9333 } })).toBe(111)
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'cdp', endpoint: 'http://127.0.0.1:9333' }, listenerPid: () => null, record: { pid: 111, port: 9444 } })).toBeNull()
  })
  it('answers null when pid is unknown, the endpoint is remote, or the active link is not cdp/ego-cli', () => {
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'cdp', endpoint: 'http://127.0.0.1:9333' }, listenerPid: () => null, record: null })).toBeNull()
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'cdp', endpoint: 'http://192.168.1.8:9222' }, listenerPid: () => 1, record: { pid: 1, port: 9222 } })).toBeNull()
    for (const kind of ['tabbit-cli', 'obscura', 'moli', 'lightpanda']) {
      expect(resolveNativeDialogOwnerPid({ link: { kind, endpoint: 'http://127.0.0.1:9333' }, listenerPid: () => 4242, record: { pid: 111, port: 9333 } }), kind).toBeNull()
    }
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'ego-cli' }, listenerPid: () => 4242, runtimeRecord: null })).toBeNull()
  })
  it('resolves ego-cli through its runtime browser.json record, matching the attach endpoint port', () => {
    expect(resolveNativeDialogOwnerPid({
      link: { kind: 'ego-cli' },
      attach: { wsUrl: 'ws://127.0.0.1:14077/devtools/browser/x' },
      listenerPid: (port) => (port === 14077 ? 777 : null),
      runtimeRecord: { pid: 666, port: 14077 },
    })).toBe(777)
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'ego-cli' }, runtimeRecord: { pid: 666, port: 14077 } })).toBe(666)
    // a stale runtime record for another port is not ownership of this attach
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'ego-cli' }, attach: { wsUrl: 'ws://127.0.0.1:9555/devtools/browser/x' }, runtimeRecord: { pid: 666, port: 14077 } })).toBeNull()
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'ego-cli' }, runtimeRecord: { pid: 0, port: 14077 } })).toBeNull()
  })
  it('uses attach wsUrl when the link carries no endpoint', () => {
    expect(resolveNativeDialogOwnerPid({ link: { kind: 'cdp', endpoint: '' }, attach: { wsUrl: 'ws://127.0.0.1:9555/devtools/browser/x' }, listenerPid: (port) => (port === 9555 ? 777 : null) })).toBe(777)
  })
})
