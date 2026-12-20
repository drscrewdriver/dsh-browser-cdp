/**
 * src/prewarm.ts — 暖实例 1（P1-E）：首次解锁时后台预热当前形态的第一顺位实例。
 *
 * 为什么是「发射后不管」：预热的意义是把冷启动的 2-4s 从**首次业务调用**挪走。
 * 只要 trigger() 等过任何一次 spawn，它就变成「给首调用加时延」，与目标相反。
 * 所以这里只有同步的规则判定 + 一个不 await 的后台任务；首调用照常走
 * ensureManagedBrowser（那条路径自己会命中「已在跑」并立刻返回）。
 *
 * 三条互斥规则（spec P1-E；纯函数，测试直接喂输入）：
 *   ① `localLaunchPolicy === 'manual'` → skipped（人说了「只准 /bcdp browser start」起）
 *   ② 当前形态没有「enabled 且可本地启动」的 link → skipped
 *   ③ 同一实例已在跑 → ready（不重复 spawn）
 *
 * 状态字段受 spec 约束：`prewarm: <idle|warming|ready|failed|skipped>`。
 * 失败原因**只进日志**（不回显给模型/面板）：预热失败不该变成一次需要排查的事故。
 */

import type { LocalLaunchPolicy } from './local-launch.ts'

/** spec 里那一行的取值（`status`/`/bcdp status` 原样照抄）。 */
export type PrewarmStatus = 'idle' | 'warming' | 'ready' | 'failed' | 'skipped'

export type PrewarmSkipReason = 'disabled' | 'manual' | 'no-local-link'

export type PrewarmDecision =
  | { readonly action: 'spawn' }
  | { readonly action: 'ready'; readonly reason: 'already-running' }
  | { readonly action: 'skip'; readonly reason: PrewarmSkipReason }

export interface PrewarmInput {
  /** `cfg.prewarmFirst && localBrowserPower !== 'off'` —— 关掉就一次都不许起。 */
  readonly enabled: boolean
  readonly policy: LocalLaunchPolicy
  /** 当前形态下是否存在一个可本地启动的 link（不是用户自己的 ego-cli/tabbit）。 */
  readonly localLinkAvailable: boolean
}

/**
 * 三互斥规则的唯一判定点。顺序有意义：关掉 → 人说过不许 → 没通道 → 已在跑。
 * `alreadyRunning` 由调用方的探针给（预热时先查一次，避免和首调用抢同一实例）。
 */
export function decidePrewarm(input: PrewarmInput & { readonly alreadyRunning: boolean }): PrewarmDecision {
  if (!input.enabled) return { action: 'skip', reason: 'disabled' }
  if (input.policy === 'manual') return { action: 'skip', reason: 'manual' }
  if (!input.localLinkAvailable) return { action: 'skip', reason: 'no-local-link' }
  if (input.alreadyRunning) return { action: 'ready', reason: 'already-running' }
  return { action: 'spawn' }
}

export interface PrewarmDeps {
  /** 同一实例是否已在跑（纯读，绝不 spawn）。 */
  isUp: () => boolean | Promise<boolean>
  /** 既有本地启动路径；只关心 ok（失败原因只进日志）。 */
  start: () => Promise<{ ok: boolean; message?: string }>
  /** 日志出口（失败原因的唯一目的地）。 */
  log?: (line: string) => void
}

export interface PrewarmView {
  readonly status: PrewarmStatus
  readonly reason: string
}

export interface Prewarmer {
  /** 同步返回判定后的状态；spawn 在后台跑，永不 await。 */
  trigger: (input: PrewarmInput) => PrewarmStatus
  view: () => PrewarmView
  /** 回收（idle reaper 停掉实例）后回到 idle，下一次解锁重新预热。 */
  reset: () => void
  /** 测试用：等手上的那次预热跑完（生产路径从不调用）。 */
  settle: () => Promise<void>
}

export function createPrewarmer(deps: PrewarmDeps): Prewarmer {
  let status: PrewarmStatus = 'idle'
  let reason = ''
  let inFlight: Promise<void> | null = null

  const finish = (next: PrewarmStatus, why: string): void => {
    status = next
    reason = why
  }

  const runOnce = async (input: PrewarmInput): Promise<void> => {
    try {
      let up = false
      try {
        up = await deps.isUp()
      } catch {
        up = false // 探针坏了按「没在跑」处理：spawn 路径自己会再判一次
      }
      const decision = decidePrewarm({ ...input, alreadyRunning: up })
      if (decision.action === 'ready') {
        finish('ready', decision.reason)
        return
      }
      if (decision.action === 'skip') {
        finish('skipped', decision.reason)
        return
      }
      const started = await deps.start()
      if (started.ok) {
        finish('ready', '')
        return
      }
      finish('failed', started.message ?? 'start-failed')
      deps.log?.(`dsh-browser-cdp: prewarm failed (${reason})`)
    } catch (err) {
      finish('failed', err instanceof Error ? err.message : String(err))
      deps.log?.(`dsh-browser-cdp: prewarm failed (${reason})`)
    }
  }

  const trigger = (input: PrewarmInput): PrewarmStatus => {
    // 已在预热、或已热好：都不重复起。回收会把状态重置回 idle。
    if (inFlight !== null || status === 'ready') return status
    const pre = decidePrewarm({ ...input, alreadyRunning: false })
    if (pre.action !== 'spawn') {
      finish(pre.action === 'ready' ? 'ready' : 'skipped', pre.reason)
      return status
    }
    finish('warming', '')
    const done = runOnce(input).then(
      () => undefined,
      () => undefined,
    )
    inFlight = done
    void done.then(() => { inFlight = null })
    return status
  }

  return {
    trigger,
    view: () => ({ status, reason }),
    reset: () => {
      // 不取消已在飞的那次（它写的是上一个实例的事实）；只是把下一次解锁
      // 重新打开。终局由那次的 finish 覆盖，故 reset 只对 idle 之后有意义。
      if (inFlight === null) finish('idle', '')
    },
    settle: () => inFlight ?? Promise.resolve(),
  }
}