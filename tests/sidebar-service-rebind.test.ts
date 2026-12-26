/**
 * better-sidebar 服务重载后的重新绑定（sidebar-service-rebind）。
 *
 * 现场：better-sidebar 每次 client 激活都会重新 provide('betterSidebar', service)（HMR /
 * 插件更新 / node_modules 变动）。旧实现要么首启 ctx.get 命中后把 tab 一次性挂死在插件
 * 根 ctx 上（之后服务再替换也不重绑），要么在服务撤回后不恢复浮动观察窗。
 *
 * 契约（加载真实 lib/client.js 构建产物 + jsdom）：
 *   1) 首启已有 betterSidebar（ctx.get / inject 都能看到 svc1）→ svc1 收到
 *      `dsh-browser-cdp:watch`，浮动观察窗不出现；
 *   2) 服务撤回（inject scope 清理）→ svc1 的 registerTab disposer 被调用，浮动观察窗恢复；
 *   3) 新服务 svc2 到达 → svc2 收到同名注册，浮动再次移除，旧 svc1 不被再次调用；
 *   4) 旧 scope 的迟到/重复清理不得误清新绑定；svc2 撤回后浮动再次恢复；
 *   5) 首启无服务 → 浮动观察窗在；服务到达后移除并注册 tab。
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- dynamic bundle harness in a node test */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
// @ts-expect-error -- jsdom ships no bundled type declarations; only the JSDOM constructor is used here.
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const bundlePath = fileURLToPath(new URL('../lib/client.js', import.meta.url))
const WATCH_ID = 'dsh-browser-cdp:watch'

interface TabCall { descriptor: any }

function makeBrowserSidebar() {
  const state = {
    tabs: [] as TabCall[],
    disposed: [] as string[],
    openTab: [] as any[],
  }
  const service = {
    registerTab: vi.fn((descriptor: any) => {
      state.tabs.push({ descriptor })
      return () => { state.disposed.push(String(descriptor && descriptor.id)) }
    }),
    openTab: vi.fn((seed: any) => { state.openTab.push(seed) }),
    closeTab: vi.fn(),
    getSnapshot: vi.fn(() => ({ state: { bottomOpen: false } })),
  }
  return { service, state }
}

function requireStub(id: string): any {
  if (id === 'react') {
    return {
      createElement: (...args: any[]) => ({ __el: args }),
      Fragment: 'fragment',
      useState: (value: any) => [value, () => {}],
      useEffect: () => {},
      useMemo: (factory: () => any) => factory(),
      useCallback: (factory: any) => factory,
      useRef: (value: any) => ({ current: value }),
      useSyncExternalStore: (_subscribe: any, getSnapshot: () => any) => getSnapshot(),
      Component: class {},
      memo: (component: any) => component,
      forwardRef: (component: any) => component,
      createContext: () => ({ Provider: 'provider' }),
    }
  }
  if (id === 'react/jsx-runtime') return { jsx: () => ({}), jsxs: () => ({}), Fragment: 'fragment' }
  if (id === 'react-dom') return { render: () => {}, createRoot: () => ({ render: () => {}, unmount: () => {} }) }
  if (id === 'react-dom/client') return { render: () => {}, createRoot: () => ({ render: () => {}, unmount: () => {} }) }
  throw new Error('unexpected require: ' + id)
}

function boot(initialBar: any) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'http://127.0.0.1/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  const win = dom.window as any
  const definitions: any[] = []
  win.__ModuleLoader__ = { load: (definition: any) => definitions.push(definition) }
  // Inert timers/network so the test never leaves handles behind and setup stays synchronous.
  win.setTimeout = () => 0
  win.clearTimeout = () => {}
  win.setInterval = () => 0
  win.clearInterval = () => {}
  win.requestAnimationFrame = () => 0
  win.cancelAnimationFrame = () => {}
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  win.fetch = () => new Promise(() => {})
  win.EventSource = class { addEventListener() {} removeEventListener() {} close() {} }
  win.eval(readFileSync(bundlePath, 'utf8'))
  expect(definitions.length, 'lib/client.js 必须调用 window.__ModuleLoader__.load').toBe(1)
  const exported = definitions[0].factory(requireStub)

  const rootCleanups: (() => void)[] = []
  const scopes: Array<{ dispose: () => void }> = []
  const barCbs: Array<(scope: any) => unknown> = []
  let liveBar: any = initialBar
  const deliver = (cb: (scope: any) => unknown, svc: any) => {
    const cleanups: (() => void)[] = []
    let done = false
    const run = () => {
      if (done) return
      done = true
      for (const cleanup of cleanups.splice(0).reverse()) {
        try { cleanup() } catch { /* keep tearing down */ }
      }
    }
    const scope: any = {
      betterSidebar: svc,
      get: (name: string) => (name === 'betterSidebar' ? svc : undefined),
      effect: (fn: () => any) => {
        const disposer = fn()
        if (typeof disposer === 'function') {
          cleanups.push(disposer as () => void)
          return disposer
        }
        return () => {}
      },
    }
    const returned = cb(scope)
    if (typeof returned === 'function') cleanups.push(returned as () => void)
    scopes.push({ dispose: run })
  }
  const ctx: any = {
    get: (name: string) => (name === 'betterSidebar' ? liveBar : undefined),
    effect: (fn: () => any) => {
      const disposer = fn()
      const cleanup = typeof disposer === 'function' ? (disposer as () => void) : () => {}
      rootCleanups.push(cleanup)
      return cleanup
    },
    inject: (deps: string[], cb: (scope: any) => unknown) => {
      if (!Array.isArray(deps) || !deps.includes('betterSidebar')) return
      barCbs.push(cb)
      // Cordis fires the inject callback immediately when the service already exists.
      if (liveBar) deliver(cb, liveBar)
    },
    slots: {
      inject: () => {},
      register: () => () => {},
      entries: () => [],
    },
    locale: { register: () => () => {}, bind: () => (key: string) => key },
    connection: {},
    sessions: {},
    conversation: {},
  }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    exported.apply(ctx)
  } finally {
    warn.mockRestore()
  }
  return {
    dom,
    doc: win.document,
    exported,
    rootCleanups,
    scopes,
    barCallbacks: () => barCbs,
    arrive(next: any) {
      liveBar = next
      deliver(barCbs[0], next)
    },
    withdrawScope(index: number) {
      scopes[index]?.dispose()
    },
    disposeRoot() {
      for (const cleanup of rootCleanups.splice(0).reverse()) cleanup()
      dom.window.close()
    },
  }
}

const fab = (doc: any) => doc.getElementById('dsh-ego-fab')
const panel = (doc: any) => doc.getElementById('dsh-ego-panel')

describe('sidebar service rebind', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('rebinds the watch tab when betterSidebar is replaced, restoring floating while absent', () => {
    const bar1 = makeBrowserSidebar()
    const env = boot(bar1.service)
    try {
      // 1) Service present at mount: tab registered on svc1, floating watch absent.
      expect(env.barCallbacks().length, '必须通过 ctx.inject 订阅 betterSidebar（首启已有服务也要订阅）').toBe(1)
      expect(bar1.state.tabs.map((t) => t.descriptor.id)).toEqual([WATCH_ID])
      expect(fab(env.doc), '服务在位时不得挂浮动观察窗').toBeNull()
      expect(panel(env.doc), '服务在位时不得挂浮动观察窗').toBeNull()

      // 2) Service withdrawn: old tab disposed and floating watch restored.
      env.withdrawScope(0)
      expect(bar1.state.disposed, '服务撤回必须调用旧 registerTab 的 disposer').toEqual([WATCH_ID])
      expect(fab(env.doc), '服务撤回后必须恢复浮动观察窗 FAB').not.toBeNull()
      expect(panel(env.doc), '服务撤回后必须恢复浮动观察窗面板').not.toBeNull()

      // 3) Replacement service arrives: floating removed, svc2 receives the same descriptor.
      const bar2 = makeBrowserSidebar()
      env.arrive(bar2.service)
      expect(bar2.state.tabs.map((t) => t.descriptor.id)).toEqual([WATCH_ID])
      expect(bar1.state.tabs.length, '旧 service 不得被再次注册').toBe(1)
      expect(fab(env.doc), '新服务到达后浮动观察窗必须让位').toBeNull()
      expect(panel(env.doc)).toBeNull()

      // 4) Late/duplicate cleanup of the old scope must not disturb svc2.
      env.withdrawScope(0)
      expect(bar2.state.disposed, '迟到清理不得释放 svc2 的注册').toEqual([])
      expect(fab(env.doc), '迟到清理不得把浮动观察窗顶回来').toBeNull()

      // 5) Withdrawing svc2 releases its own tab and restores floating again.
      env.withdrawScope(1)
      expect(bar2.state.disposed).toEqual([WATCH_ID])
      expect(fab(env.doc)).not.toBeNull()
    } finally {
      env.disposeRoot()
    }
  })

  it('starts floating when no service is present, then removes it when betterSidebar arrives', () => {
    const env = boot(undefined)
    try {
      expect(env.barCallbacks().length, '必须注册 betterSidebar 到达回调').toBe(1)
      expect(fab(env.doc), '无服务时必须先挂浮动观察窗').not.toBeNull()
      expect(panel(env.doc)).not.toBeNull()

      const bar1 = makeBrowserSidebar()
      env.arrive(bar1.service)
      expect(bar1.state.tabs.map((t) => t.descriptor.id)).toEqual([WATCH_ID])
      expect(fab(env.doc), '服务到达后浮动观察窗必须移除').toBeNull()
      expect(panel(env.doc)).toBeNull()

      // 服务再次消失 → 新绑定的 tab 释放，浮动观察窗恢复。
      env.withdrawScope(0)
      expect(bar1.state.disposed).toEqual([WATCH_ID])
      expect(fab(env.doc), '服务撤回后浮动观察窗必须恢复').not.toBeNull()
    } finally {
      env.disposeRoot()
    }
  })
})
