/**
 * src/client/proxy-locale.ts — 「Cookie 与代理」区块的词条（zh/en 双份）+ 纯函数。
 *
 * 为什么单独一个文件：本仓的 locale 守卫（`tests/locale-guard.test.ts`）对
 * 客户端源码做硬编码中文棘轮，index.ts 里每一条中文字面量都计进基线。文件名含
 * `locale` 即被守卫视为译文所在处，因此词条放这里既不抬高基线，也不丢词条。
 *
 * 纯函数也放这里，index.ts 只引用：面板从不自己做数组归一化，否则「用户填的」
 * 「存进去的」「探测用的」会各自进化成三套规则。校验的**权威**仍是宿主
 * `src/proxy-group.ts` 的 `parseProxy`（它还管判定端点与降级语义）；本文件的
 * `normalizeProxyEntry` 只是它的客户端镜像 —— 客户端 bundle 不能 import host 半
 * （会把 node:net / node:tls 拖进浏览器），但「面板随便存、探测时才报错」体验太差。
 */

export const PROXY_COPY: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: {
    groupTitle: 'Cookie 与代理',
    groupHint: '库在本机明文存放；代理组按用途选出口，选不到会显式降级。',
    plaintext: '⚠ Cookie 库为明文文件（POSIX 下 0600），只存本机、不进日志与工具输出。',
    modeLabel: '代理模式',
    modeAuto: 'auto（能选就选，选不到降级直连并警告）',
    modeProxy: 'proxy（必须有可用代理，否则失败）',
    modeDirect: 'direct（永不挂代理）',
    groupLabel: '代理组（逐条添加，第一行是首选，失败往下一行回落）',
    groupHintInput: '例：127.0.0.1:30987、http://host:port、socks5://host:port —— 支持 HTTP CONNECT 与 SOCKS5；写 https:// 或 socks4:// 会明确报错。',
    firstRowHint: '第一行 = 浏览器档（union-search 的 *_browser 引擎）实际使用的出口；改顺序会改变它走哪条。',
    credHint: '带账号密码的 socks5 只能过探针：Chromium 的 --proxy-server 不支持认证，浏览器实际会连不上。',
    emptyList: '还没有代理项；空列表 = 按「代理模式」直接降级。',
    addPlaceholder: '输入一条，回车加入',
    addButton: '添加',
    removeLabel: '删除这一条',
    dragLabel: '拖动调整顺序',
    moveUpLabel: '上移一位',
    moveDownLabel: '下移一位',
    itemCount: '{n} 项',
    errScheme: 'https:// 不是代理协议：用 http://host:port 或 socks5://host:port',
    errSocks4: '只支持 SOCKS5：socks4:// 用不了，改成 socks5://host:port',
    errHostPort: '缺端口：写成 host:port，例如 127.0.0.1:30987',
    errFormat: '不是合法地址：用 host:port 或 http://host:port',
    errDuplicate: '已经加过这一条了',
    errMax: '最多 {n} 条，先删一条再加',
    errWrite: '写入失败，宿主拒绝了这次修改',
    timeoutLabel: '探测超时（毫秒）',
    probeHint: '想看每个候选的出海/回国实测矩阵，调 bcdp_proxy op=probe（op=status 只读缓存、不联网）。',
    vaultHint: '库里的域与条数：bcdp_vault op=list；抓取/注入：op=capture / op=inject / op=bridge。',
  },
  en: {
    groupTitle: 'Cookies & proxy',
    groupHint: 'The vault is stored in clear text on this machine; the proxy group picks an egress per purpose and degrades explicitly when nothing works.',
    plaintext: '⚠ The cookie vault is a plain-text file (0600 on POSIX), local only — never logged, never returned by a tool.',
    modeLabel: 'Proxy mode',
    modeAuto: 'auto (use one when it works, else degrade to direct with a warning)',
    modeProxy: 'proxy (a working proxy is mandatory, otherwise fail)',
    modeDirect: 'direct (never use a proxy)',
    groupLabel: 'Proxy group (add one by one; the first row is preferred, later rows are the fallback chain)',
    groupHintInput: 'e.g. 127.0.0.1:30987, http://host:port, socks5://host:port — HTTP CONNECT and SOCKS5 are supported; https:// and socks4:// are explicit errors.',
    firstRowHint: 'The first row is the egress the browser tier (union-search *_browser engines) actually uses; reordering changes it.',
    credHint: 'A socks5 proxy with credentials only passes the probe: Chromium ignores userinfo in --proxy-server, so the browser itself will not connect.',
    emptyList: 'No proxy yet; an empty list degrades straight away, per the proxy mode.',
    addPlaceholder: 'Type one entry, press Enter',
    addButton: 'Add',
    removeLabel: 'Remove this entry',
    dragLabel: 'Drag to reorder',
    moveUpLabel: 'Move up one place',
    moveDownLabel: 'Move down one place',
    itemCount: '{n} items',
    errScheme: 'https:// is not a proxy protocol — use http://host:port or socks5://host:port',
    errSocks4: 'SOCKS5 only: socks4:// is not implemented — use socks5://host:port',
    errHostPort: 'Missing port: write host:port, e.g. 127.0.0.1:30987',
    errFormat: 'Not a valid address: use host:port or http://host:port',
    errDuplicate: 'That entry is already in the list',
    errMax: 'At most {n} entries — remove one first',
    errWrite: 'Write failed: the host rejected this change',
    timeoutLabel: 'Probe timeout (ms)',
    probeHint: 'For the per-candidate overseas/domestic matrix call bcdp_proxy op=probe (op=status only reads the cache, no network).',
    vaultHint: 'Domains and counts: bcdp_vault op=list; capture/inject: op=capture / op=inject / op=bridge.',
  },
}

/** Upper bound on one proxy group — same order of magnitude as `links` (32). */
export const PROXY_GROUP_MAX = 16

/** Why an entry was rejected. Codes, not sentences: the copy lives in PROXY_COPY. */
export type ProxyEntryError = 'empty' | 'scheme' | 'socks4' | 'host-port' | 'format'

/**
 * Scheme table — a deliberate mirror of the host's `PROXY_SCHEMES`
 * (src/proxy-group.ts). Two hand-written parsers is the pre-existing design
 * (the client bundle cannot import node:net/node:tls); the mitigation is
 * `tests/proxy-scheme.test.ts`, which drives BOTH implementations with the same
 * inputs and fails if they disagree. Change one side, change the other.
 */
const PROXY_SCHEMES: Record<string, string> = {
  'http:': 'http',
  'socks:': 'socks5',
  'sock:': 'socks5',
  'socks5:': 'socks5',
  'sock5:': 'socks5',
  'socks5h:': 'socks5h',
  'socksh:': 'socks5h',
}

/**
 * Client-side mirror of the host's `parseProxy` (src/proxy-group.ts).
 *
 * Same shape on purpose: `host:port` and `http://host:port` normalise to
 * `http://host:port`; 1.22.0 widened the accepted set to the SOCKS family, with
 * every alias collapsing onto `socks5://` (only `socks5h` keeps its own
 * spelling). `https://` is still an explicit `scheme` error (these proxies are
 * CONNECT tunnels or SOCKS5, so `https://` is a real mistake); SOCKS4 is its own
 * `socks4` code because "only SOCKS5 is implemented" is actionable while
 * "unsupported scheme" is not. A missing port is `host-port`. Anything the URL
 * parser cannot read is `format`. The authority on "is this usable" stays with
 * the host.
 */
export function normalizeProxyEntry(raw: unknown): { ok: true; proxy: string } | { ok: false; error: ProxyEntryError } {
  const text = String(raw ?? '').trim()
  if (text === '') return { ok: false, error: 'empty' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, error: 'format' }
  }
  if (url.protocol === 'socks4:' || url.protocol === 'socks4a:') return { ok: false, error: 'socks4' }
  const scheme = PROXY_SCHEMES[url.protocol]
  if (scheme === undefined) return { ok: false, error: 'scheme' }
  if (url.hostname === '' || url.port === '') return { ok: false, error: 'host-port' }
  const canonical = scheme === 'socks5h' ? 'socks5h' : scheme
  return { ok: true, proxy: `${canonical}://${url.hostname}:${url.port}` }
}

/**
 * Whether two entries name the same proxy. Compared after normalisation, so a
 * manual `127.0.0.1:30987` and a stored `http://127.0.0.1:30987` are one entry.
 */
export function sameProxyEntry(a: unknown, b: unknown): boolean {
  const left = normalizeProxyEntry(a)
  const right = normalizeProxyEntry(b)
  if (left.ok && right.ok) return left.proxy === right.proxy
  return String(a ?? '').trim() === String(b ?? '').trim()
}

/** Copy key for a rejected entry — the panel never builds a sentence itself. */
export function proxyEntryErrorKey(code: string): string {
  if (code === 'scheme') return 'errScheme'
  if (code === 'socks4') return 'errSocks4'
  if (code === 'host-port') return 'errHostPort'
  return 'errFormat'
}

/** Stored value → display rows: trim, drop blanks, de-duplicate, keep order. */
/**
 * Unwrap a 0.1.7+ volatile ref.
 *
 * The panel's `value` comes from the HOST (`configForms.get(ns)`), not from this
 * plugin's `resolveConfig`, so a `.volatile()` field arrives as `{ get() }`
 * rather than as its contents. `Array.isArray({get(){}})` is false, which is why
 * the group editor rendered an empty list next to a profile that clearly HAD a
 * `proxyGroup` on disk — and why the write appeared to be "rejected": it was
 * committing against `[]` built from a failed read.
 *
 * The client half cannot import `config.ts` (tsconfig.client.json only includes
 * `src/client`), so the same tiny capability test is duplicated here — the same
 * trade-off `config.ts` makes for schemastery's `.volatile()`.
 */
export function derefVolatile<T = unknown>(raw: unknown): T | unknown {
  if (raw !== null && typeof raw === 'object' && typeof (raw as { get?: unknown }).get === 'function') {
    try {
      return (raw as { get: () => unknown }).get()
    } catch {
      // A ref that throws on read is treated as absent; the row list then shows
      // its empty state instead of crashing the whole settings card.
      return undefined
    }
  }
  return raw
}

/**
 * Unwrap EVERY volatile ref in a config record, once, at the settings-card entry.
 *
 * 0.1.7+ delivers a `.volatile()` field as a live `{ get() }` ref so that a
 * volatile-only edit does not remount the plugin. The card renders those fields
 * directly, so a ref reaching a row is rendered as "empty": `Array.isArray(ref)`
 * is false (the proxy list looked empty while the profile on disk held a row),
 * and any object is truthy (switches read as on regardless of the value).
 *
 * Deliberately shallow-and-per-field rather than a deep walk: the card only ever
 * reads top-level keys, and a deep deref would silently rebuild nested objects
 * that the host may be mutating through the same refs.
 */
export function derefConfigRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(record)) {
    out[key] = derefVolatile(record[key])
  }
  return out
}

export function proxyRowsOf(raw: unknown): string[] {
  // A volatile ref must be unwrapped FIRST: `Array.isArray(ref)` is false, so a
  // stored group would render as an empty list.
  const list = derefVolatile<unknown>(raw)
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const item of list) {
    const text = String(item ?? '').trim()
    if (text === '') continue
    if (out.some((row) => sameProxyEntry(row, text))) continue
    out.push(text)
  }
  return out
}

/**
 * Move one row to a new position. `before` says whether the dragged row lands
 * above or below the row currently at `to`.
 *
 * Pure index arithmetic on purpose: it never re-creates or re-formats an entry,
 * so it can neither invent a duplicate nor lose one. That matters because
 * `proxyRowsOf` de-duplicates on read — a reorder that fabricated a duplicate
 * would silently swallow a row on the next render.
 *
 * Out-of-range indexes and `from === to` return a COPY of the input: the caller
 * can always write the result, and an accidental no-op drag never mutates state
 * in place.
 */
export function reorderProxyRows(rows: readonly string[], from: number, to: number, before: boolean): string[] {
  const list = rows.slice()
  if (!Number.isInteger(from) || !Number.isInteger(to)) return list
  if (from < 0 || from >= list.length) return list
  if (to < 0 || to >= list.length) return list
  if (from === to) return list
  const [moved] = list.splice(from, 1)
  if (moved === undefined) return rows.slice()
  // After the removal, an insertion point BELOW the old index shifts up by one.
  let target = to
  if (from < to) target -= 1
  target += before ? 0 : 1
  if (target < 0) target = 0
  if (target > list.length) target = list.length
  list.splice(target, 0, moved)
  return list
}

/**
 * `['a','b','c']` → `'a, b, c'` — the comma text the *old* panel showed.
 *
 * Kept because the host half and older call sites still speak comma strings;
 * the settings panel no longer uses either converter (it edits rows).
 */
export function proxyGroupToText(group: readonly unknown[] | undefined): string {
  if (!Array.isArray(group)) return ''
  return group.map((item) => String(item ?? '').trim()).filter((item) => item !== '').join(', ')
}

/**
 * `'a, b ,, c'` → `['a','b','c']`.
 *
 * Validation is deliberately *not* here: `parseProxy` owns the "is this a usable
 * proxy" question, and duplicating it in the panel would let the two disagree.
 */
export function proxyGroupFromText(text: unknown): string[] {
  if (typeof text !== 'string') return []
  return text.split(',').map((item) => item.trim()).filter((item) => item !== '')
}
/**
 * Pick the dictionary for a locale.
 *
 * Deliberately lives HERE and not in index.ts: the locale guard counts inline
 * `zh ? … : …` pairs in the client entry as A-pair debt, while a `*locale` file
 * is treated as a translation site. One helper keeps the caller free of the pair.
 */
export function proxyDict(locale: string | undefined): Record<string, string> {
  return locale === 'zh' ? PROXY_COPY.zh : PROXY_COPY.en
}
