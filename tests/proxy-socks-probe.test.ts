/**
 * 1.22.0 — SOCKS5 probing against a real local SOCKS5 server.
 *
 * Why a real `net.Server` and not a mocked handshake: the thing most likely to
 * be wrong here is the wire protocol itself (frame sizes, the auth sub-negotiation,
 * the CONNECT reply's variable-length address). A mock would assert our own
 * assumptions back at us. This server implements just enough RFC 1928/1929 to be
 * a peer, so the frames actually have to be correct.
 *
 * The last case is the load-bearing one: a proxy that accepts the TCP connection
 * and then says nothing. The HTTP probe path had exactly this failure on
 * 2026-12-01 (the promise never settled, so `probeProxyGroup` hung forever);
 * every SOCKS path must settle within the watchdog.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { createServer, type Server, type Socket } from 'node:net'

import { classifyAttempt, getThroughSocks5, probeProxy, proxySchemeOf } from '../src/proxy-group.ts'

const servers: Server[] = []
const sockets: Socket[] = []

/**
 * A scriptable SOCKS5 server.
 *
 * `behaviour` picks the scenario:
 *  - 'ok'        → full handshake, then answer the tunnelled GET.
 *  - 'needAuth'  → insists on user/pass (0x02).
 *  - 'rejectAll' → answers 0xff, i.e. "no acceptable methods".
 *  - 'refuse'    → CONNECT reply 0x05 (connection refused).
 *  - 'silent'    → accepts the socket and never writes a byte.
 */
async function startSocks(behaviour: 'ok' | 'needAuth' | 'rejectAll' | 'refuse' | 'silent'): Promise<string> {
  const server = createServer((socket) => {
    sockets.push(socket)
    if (behaviour === 'silent') return
    socket.on('error', () => { /* the probe aborts sockets on purpose */ })
    let stage: 'greeting' | 'auth' | 'connect' = 'greeting'
    socket.on('data', (chunk) => {
      if (stage === 'greeting') {
        // [0x05, nmethods, ...methods]
        if (behaviour === 'rejectAll') {
          socket.write(Buffer.from([0x05, 0xff]))
          return
        }
        if (behaviour === 'needAuth') {
          socket.write(Buffer.from([0x05, 0x02]))
          stage = 'auth'
          return
        }
        socket.write(Buffer.from([0x05, 0x00]))
        stage = 'connect'
        return
      }
      if (stage === 'auth') {
        // [0x01, ulen, user..., plen, pass...]
        socket.write(Buffer.from([0x01, 0x00]))
        stage = 'connect'
        return
      }
      // CONNECT request → reply with the scenario's verdict.
      if (behaviour === 'refuse') {
        // [ver, rep=0x05, rsv, atyp=IPv4, 0.0.0.0, 0]
        socket.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
        return
      }
      socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
      // The tunnel is up: answer whatever HTTP request arrives.
      socket.removeAllListeners('data')
      socket.on('data', () => {
        socket.write('HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
      })
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  return `socks5://127.0.0.1:${port}`
}

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    try { socket.destroy() } catch { /* already gone */ }
  }
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

describe('getThroughSocks5: handshake shapes', () => {
  it('completes a no-auth handshake and reads the HTTP status off the tunnel', async () => {
    const proxy = await startSocks('ok')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000)
    expect(attempt.code).toBe(204)
    expect(attempt.error).toBeUndefined()
    expect(classifyAttempt(attempt, 2000)).toBe('ok')
  })

  it('runs the user/pass sub-negotiation when the proxy demands it', async () => {
    const proxy = await startSocks('needAuth')
    const attempt = await getThroughSocks5(`${proxy.replace('socks5://', 'socks5://u:p@')}`, 'http://example.com/', 2000)
    expect(attempt.code).toBe(204)
  })

  it('reports a proxy that rejects every auth method as a tunnel failure', async () => {
    const proxy = await startSocks('rejectAll')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000)
    expect(attempt.code).toBe(0)
    expect(classifyAttempt(attempt, 2000)).toBe('proxy-tunnel-failed')
  })

  it('reports a CONNECT refusal as a tunnel failure', async () => {
    // Verdict is what matters here; the exact wording differs per transport
    // (undici surfaces its own SOCKS5 error codes, the hand-written path names
    // the RFC 1928 reply). Both must classify as a tunnel failure.
    const proxy = await startSocks('refuse')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000)
    expect(attempt.code).toBe(0)
    expect(classifyAttempt(attempt, 2000)).toBe('proxy-tunnel-failed')
  })

  it('SETTLES against a proxy that accepts the socket and never writes (watchdog)', async () => {
    // The 2026-12-01 regression: a tunnel that says nothing must not hang the
    // probe. 400 ms budget ⇒ the watchdog fires at 650 ms; anything near the
    // test timeout would mean the guard is gone.
    const proxy = await startSocks('silent')
    const started = Date.now()
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 400)
    const elapsed = Date.now() - started
    expect(attempt.code).toBe(0)
    expect(elapsed).toBeLessThan(5000)
    expect(classifyAttempt(attempt, 400)).toBe('target-timeout')
  })
})

describe('probeProxy: dispatch by protocol', () => {
  it('routes a socks5 candidate to the SOCKS5 handshake (not HTTP CONNECT)', async () => {
    const proxy = await startSocks('ok')
    // A bogus HTTP endpoint on purpose: if the probe wrongly used the CONNECT
    // path it would fail, so a green verdict proves the dispatch happened.
    const candidate = await probeProxy(proxy, {
      timeoutMs: 2000,
      deps: { overseas: 'http://example.com/', domestic: 'http://example.com/' },
    })
    expect(candidate.verdict).toBe('ok')
    expect(candidate.reachable).toBe(true)
    expect(candidate.raw).toBe(proxy)
  })

  it('still routes an http candidate through the CONNECT path', async () => {
    // Port 1 on loopback: refused immediately, which is the http path's
    // signature rather than a socks handshake error.
    const candidate = await probeProxy('http://127.0.0.1:1', { timeoutMs: 500 })
    expect(candidate.verdict).toBe('proxy-unreachable')
  })
})

describe('proxySchemeOf gates the dispatch', () => {
  it('reads socks5/socks5h as non-http and http as http', () => {
    expect(proxySchemeOf('socks5://1.2.3.4:1')).toBe('socks5')
    expect(proxySchemeOf('socks5h://1.2.3.4:1')).toBe('socks5h')
    expect(proxySchemeOf('http://1.2.3.4:1')).toBe('http')
  })
})

/**
 * The hand-written handshake is the fallback for hosts without undici, i.e. a
 * path CI would otherwise never execute. `forceHandshake` makes it testable, and
 * the contract is identical verdicts — only the message text differs, because
 * this path can name the actual RFC 1928 reply code.
 */
describe('hand-written handshake (the undici-less fallback)', () => {
  it('completes a no-auth handshake', async () => {
    const proxy = await startSocks('ok')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000, { forceHandshake: true })
    expect(attempt.code).toBe(204)
    expect(classifyAttempt(attempt, 2000)).toBe('ok')
  })

  it('runs user/pass auth', async () => {
    const proxy = await startSocks('needAuth')
    const withCreds = proxy.replace('socks5://', 'socks5://u:p@')
    const attempt = await getThroughSocks5(withCreds, 'http://example.com/', 2000, { forceHandshake: true })
    expect(attempt.code).toBe(204)
  })

  it('says which CONNECT reply code came back — actionable, unlike a bare fetch failure', async () => {
    const proxy = await startSocks('refuse')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000, { forceHandshake: true })
    expect(attempt.code).toBe(0)
    expect(attempt.error).toContain('connection refused')
    expect(classifyAttempt(attempt, 2000)).toBe('proxy-tunnel-failed')
  })

  it('rejects every-methods as a tunnel failure too', async () => {
    const proxy = await startSocks('rejectAll')
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 2000, { forceHandshake: true })
    expect(classifyAttempt(attempt, 2000)).toBe('proxy-tunnel-failed')
  })

  it('also settles against a silent proxy', async () => {
    const proxy = await startSocks('silent')
    const started = Date.now()
    const attempt = await getThroughSocks5(proxy, 'http://example.com/', 400, { forceHandshake: true })
    expect(Date.now() - started).toBeLessThan(5000)
    expect(attempt.code).toBe(0)
  })
})
