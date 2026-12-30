// download-regression.test.ts -- the cheap download lanes must keep working while the native
// dialog bridge is added: event-lane saveAs writes real bytes, the fetch/blob savePath writes
// real bytes (creating parent dirs), and an existing target is never clobbered.
import { describe, expect, it } from 'vitest'
import vm from 'node:vm'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildEventDownloadScript, preflightEventDownloadSavePath } from '../src/download-source.ts'
import { saveBytes } from '../src/download-source.ts'

const payload = Buffer.from([0x00, 0x01, 0x02, 0x7f, 0x80, 0xfe, 0xff, 0x41, 0x42])

describe('bcdp_download event lane real-write regression', () => {
  it('refuses an existing savePath before triggering the download', () => {
    expect(preflightEventDownloadSavePath('', () => true)).toBeNull()
    expect(preflightEventDownloadSavePath('C:\\\\new.txt', () => false)).toBeNull()
    const refused = preflightEventDownloadSavePath('C:\\\\exists.txt', () => true)
    expect(refused).toMatchObject({ ok: false, code: 'save-exists', retry: 'never' })
    expect(String(refused?.message)).toContain('already exists')
  })

  it('triggers, awaits the download, saveAs writes the bytes, and reports ok/path/suggestedFilename/url', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-dl-event-'))
    const out = join(dir, 'nested', 'report.bin')
    const sentinel = '__BCDP_DL__'
    const script = buildEventDownloadScript({
      pre: '',
      sentinel,
      triggerSelector: '#dl',
      triggerScript: '',
      savePath: out,
      timeoutMs: 1234,
    })
    expect(script).toContain('page.waitForEvent("download", { timeout: 1234 })')
    expect(script).toContain('page.locator("#dl").click()')
    const logs: string[] = []
    const clicks: string[] = []
    const events: Array<[string, unknown]> = []
    const fakeDownload = {
      suggestedFilename: () => 'report.bin',
      url: () => 'blob:https://example.test/abc',
      async saveAs(target: string) { await import('node:fs/promises').then((fsp) => fsp.mkdir(join(dir, 'nested'), { recursive: true }).then(() => fsp.writeFile(target, payload))); return target },
    }
    const page = {
      waitForEvent(event: string, opts: unknown) { events.push([event, opts]); return Promise.resolve(fakeDownload) },
      locator(selector: string) { return { async click() { clicks.push(selector) } } },
    }
    await vm.runInNewContext('(async () => {\n' + script + '\n})()', { page, console: { log: (line: string) => logs.push(line) } })
    expect(events).toEqual([['download', { timeout: 1234 }]])
    expect(clicks).toEqual(['#dl'])
    expect(logs.length).toBe(1)
    expect(logs[0].startsWith(sentinel)).toBe(true)
    const result = JSON.parse(logs[0].slice(sentinel.length))
    expect(result).toMatchObject({ ok: true, path: out, suggestedFilename: 'report.bin', url: 'blob:https://example.test/abc' })
    expect(readFileSync(out).equals(payload)).toBe(true)
  })
})

describe('bcdp_download fetch/blob savePath real-write regression', () => {
  it('writes the exact bytes to a new nested target, then refuses to overwrite it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-dl-fetch-'))
    const out = join(dir, 'deep', 'dir', 'inline.bin')
    const first = await saveBytes({ savePath: out, bytes: payload, contentType: 'application/octet-stream' })
    expect(first).toEqual({ ok: true, path: out, bytes: payload.length })
    expect(readFileSync(out).equals(payload)).toBe(true)
    // Second save must refuse WITHOUT changing/removing/renaming the original bytes.
    const second = await saveBytes({ savePath: out, bytes: Buffer.from('replacement'), contentType: 'application/octet-stream' })
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.code).toBe('save-exists')
    expect(second.retry).toBe('never')
    expect(String(second.message)).toContain(out)
    expect(readFileSync(out).equals(payload)).toBe(true)
  })
  it('does not leave a partial file or temp sibling behind when the target already exists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcdp-dl-fetch2-'))
    const out = join(dir, 'exists.txt')
    writeFileSync(out, 'original')
    const res = await saveBytes({ savePath: out, bytes: Buffer.from('new bytes'), contentType: 'text/plain' })
    expect(res.ok).toBe(false)
    expect(readFileSync(out, 'utf8')).toBe('original')
    expect(existsSync(out + '.part-' + process.pid)).toBe(false)
  })
})
