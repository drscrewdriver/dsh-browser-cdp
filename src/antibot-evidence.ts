/**
 * antibot-evidence.ts — generic anti-bot / human-verification evidence at the transport layer.
 *
 * WHY HERE (and not in a search plugin): every browser fetch can land on a verification page
 * (captcha/sorry/slider/consent wall), not only search-result pages. The transport is the one
 * place that sees the page HTML, final URL, status code and the in-page humanCheck probe for
 * every caller, so detection, evidence retention and the interrupt note belong here.
 *
 * WHAT IT DOES
 *   1. detectVerificationPage(finalUrl, html): URL/title/body signal scan; PURE, no guessing on
 *      a normal page (zero signals on ordinary result pages).
 *   2. saveAntibotEvidence(...): writes <rootDir>/<host>-<UTC timestamp>/{page.html, meta.json}.
 *      Never throws; file-system failures come back as { ok:false, error }.
 *   3. antibotEvidenceNote(...): human-readable note appended to bot-wall / ok results so the
 *      caller can surface "evidence is here, the page was NOT solved automatically".
 *
 * WHAT IT DOES NOT DO: solve anything, click anything, retry, or decide for the caller whether
 * to stop. It only records what the page was. Consumers (e.g. dsh-union-search) decide policy.
 */
import fs from 'node:fs'
import path from 'node:path'

export interface VerificationSignals {
  suspected: boolean
  signals: string[]
}

export interface AntibotEvidenceInput {
  /** Requested URL. */
  url: string
  /** Final landed URL after redirects. */
  finalUrl: string
  statusCode?: number | null
  html: string
  humanCheck?: { detected: boolean; kind: string | null } | null
  htmlTruncated?: boolean
  /** Signal names collected by the caller (URL/title/body + humanCheck:<kind>). */
  signals?: string[]
  /** Evidence root directory; caller derives it from the transport state dir. */
  rootDir: string
  now?: Date
}

export type AntibotEvidenceResult =
  | { ok: true; dir: string; files: string[]; signals: string[] }
  | { ok: false; error: string }

/** What the transport attaches to a fetch result when verification signals were seen. */
export interface VerificationRecord {
  suspected: true
  signals: string[]
  evidence: AntibotEvidenceResult
  note: string
}

const SUSPECT_URL: Array<[RegExp, string]> = [
  [/\/captcha(?:\/|\?|$)/i, 'url:/captcha'],
  [/\/sorry(?:\/|\?|$)/i, 'url:/sorry'],
  [/[?&\/]antip=/i, 'url:/antip'],
  [/wappass\.baidu\.com|verify\.baidu\.com/i, 'url:baidu-verify'],
  [/ds_svcp\.html|bioc-static\.cdn\.bcebos\.com|seccaptcha/i, 'url:baidu-secure'],
  [/risk\/verify/i, 'url:risk-verify'],
  [/consent\.google\.com/i, 'url:google-consent'],
]

const SUSPECT_TITLE: Array<[RegExp, string]> = [
  [/captcha|验证码|安全验证|人机验证|访问验证|滑动验证|行为验证/i, 'title:captcha'],
  [/just a moment|attention required|checking your browser/i, 'title:cloudflare'],
  [/unusual traffic|异常流量|访问过于频繁/i, 'title:traffic'],
  [/verify|verification|robot/i, 'title:verify'],
]

const SUSPECT_BODY: Array<[RegExp, string]> = [
  [/SourceVerifyCode/i, 'body:SourceVerifyCode'],
  [/拖动滑块|滑动验证|滑动拼图|拖动下方滑块|按住滑块/i, 'body:slider'],
  [/请输入验证码|点选验证|图形验证码|依次点击|完成安全验证/i, 'body:captcha-input'],
  [/unusual traffic|异常流量|访问过于频繁|访问异常/i, 'body:traffic'],
  [/g-recaptcha|h-captcha|cf-turnstile|geetest|recaptcha\/api/i, 'body:widget'],
  [/verify (?:you are|that you are) (?:a )?human|are you a robot|i'm not a robot|confirm you are not a robot/i, 'body:human-check'],
  [/wappass\.baidu\.com|ds_svcp\.html|verify\.baidu\.com/i, 'body:baidu-verify'],
  [/<title[^>]*>[^<]*(?:验证|验证码|限制访问|captcha|Access Denied)[^<]*<\/title>/i, 'body:title-tag'],
]

function titleOfHtml(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 300) : ''
}

/** Pure signal scan over (finalUrl, html). Reports human-readable signal names. */
export function detectVerificationPage(finalUrl: string, html: string): VerificationSignals {
  const url = String(finalUrl ?? '')
  const body = String(html ?? '')
  const signals: string[] = []
  for (const [re, tag] of SUSPECT_URL) if (re.test(url)) signals.push(tag)
  const title = titleOfHtml(body)
  if (title !== '') for (const [re, tag] of SUSPECT_TITLE) if (re.test(title)) signals.push(tag)
  // First 200 KB only: a challenge page's markers sit in the head/first screen.
  const head = body.slice(0, 200_000)
  for (const [re, tag] of SUSPECT_BODY) if (re.test(head)) signals.push(tag)
  return { suspected: signals.length > 0, signals: [...new Set(signals)] }
}

function safeName(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  return cleaned === '' ? 'unknown' : cleaned
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || 'unknown-host'
  } catch {
    return 'invalid-url'
  }
}

/** Write page.html + meta.json under rootDir/<host>-<timestamp>[-n]. Never throws. */
export function saveAntibotEvidence(input: AntibotEvidenceInput): AntibotEvidenceResult {
  try {
    const html = String(input.html ?? '')
    const rootDir = input.rootDir
    const now = input.now ?? new Date()
    const base = `${safeName(hostOf(input.finalUrl || input.url))}-${now.toISOString().replace(/[:.]/g, '-')}`
    fs.mkdirSync(rootDir, { recursive: true })
    let dir = ''
    for (let i = 1; i <= 100; i++) {
      const candidate = path.join(rootDir, i === 1 ? base : `${base}-${i}`)
      try {
        fs.mkdirSync(candidate)
        dir = candidate
        break
      } catch (e) {
        if ((e as { code?: string }).code !== 'EEXIST') throw e
      }
    }
    if (dir === '') return { ok: false, error: 'could not allocate evidence directory (100 name collisions)' }
    const meta = {
      schema: 'browser-cdp-antibot-evidence/v1',
      capturedAt: now.toISOString(),
      url: input.url,
      finalUrl: input.finalUrl,
      statusCode: input.statusCode ?? null,
      humanCheck: input.humanCheck ?? null,
      signals: input.signals ?? [],
      title: titleOfHtml(html),
      htmlBytes: Buffer.byteLength(html, 'utf8'),
      htmlTruncated: Boolean(input.htmlTruncated),
      files: ['page.html', 'meta.json'],
      interrupt: { stop: true, retry: false, solveInPage: false, humanAction: 'complete-verification-in-browser-then-retry' },
    }
    fs.writeFileSync(path.join(dir, 'page.html'), html, 'utf8')
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8')
    return { ok: true, dir, files: ['page.html', 'meta.json'], signals: input.signals ?? [] }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Note appended to bot-wall/ok payloads: where evidence lives or why it could not be saved. */
export function antibotEvidenceNote(ev: AntibotEvidenceResult, signals: string[]): string {
  const sig = signals.length ? signals.join(', ') : 'none'
  if (ev.ok) {
    return ` | verification page evidence retained at ${ev.dir} (${ev.files.join(', ')}; signals: ${sig}); not solved automatically`
  }
  return ` | verification page evidence could not be saved (${ev.error}; signals: ${sig}); not solved automatically`
}

/** Structured record for callers: detection + where it was saved. */
export function verificationRecord(signals: string[], evidence: AntibotEvidenceResult): VerificationRecord {
  return { suspected: true, signals, evidence, note: antibotEvidenceNote(evidence, signals) }
}
