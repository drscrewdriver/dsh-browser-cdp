import { describe, expect, it } from 'vitest'
import {
  TRACE_REQUEST_CAP,
  TRACE_VERSION,
  capRequests,
  correlateRequests,
  parseTrace,
  redactUrl,
  serializeTrace,
  type RequestEntry,
  type Step,
  type TraceV3,
} from '../src/record/record-trace.ts'

const CANARY = 'CANARY-trace-must-not-leak-7c1e'

function step(over: Partial<Step> = {}): Step {
  return { step_id: 1, tool: 'bcdp_click', args: { selector: '#go' }, at: 1000, ok: true, ...over }
}

function request(over: Partial<RequestEntry> = {}): RequestEntry {
  return { step_id: null, method: 'GET', url: 'https://example.com/api/items', status: 200, frame: 'https://example.com/', at: 1001, ...over }
}

function trace(over: Partial<TraceV3> = {}): TraceV3 {
  return {
    version: TRACE_VERSION,
    id: 'rec-1000-abc123',
    started_at: '2026-12-30T00:00:00.000Z',
    stopped_at: '2026-12-30T00:00:05.000Z',
    channel: 'cdp-local',
    capture_network: true,
    steps: [step()],
    requests: [request({ step_id: 1 })],
    requests_dropped: 0,
    ...over,
  }
}

describe('redactUrl', () => {
  it('replaces every credential-bearing query parameter with a constant', () => {
    const raw = 'https://user:pass@example.com/p?q=hello&token=' + CANARY + '&api_key=k1&signature=s1&secret=s2&password=p1&sid=s3&page=2#frag'
    const out = redactUrl(raw)
    expect(out).not.toContain(CANARY)
    expect(out).not.toContain('k1')
    expect(out).not.toContain('s1')
    expect(out).not.toContain('p1')
    expect(out).not.toContain('#frag')
    const url = new URL(out)
    expect(url.searchParams.get('token')).toBe('REDACTED')
    expect(url.searchParams.get('api_key')).toBe('REDACTED')
    expect(url.searchParams.get('signature')).toBe('REDACTED')
    expect(url.searchParams.get('secret')).toBe('REDACTED')
    expect(url.searchParams.get('password')).toBe('REDACTED')
    expect(url.searchParams.get('sid')).toBe('REDACTED')
    // Benign parameters survive untouched.
    expect(url.searchParams.get('q')).toBe('hello')
    expect(url.searchParams.get('page')).toBe('2')
  })

  it('leaves a clean URL byte-identical', () => {
    const clean = 'https://example.com/a/b?q=1&page=2'
    expect(redactUrl(clean)).toBe(clean)
  })

  it('handles relative URLs through the textual fallback', () => {
    const out = redactUrl('/api/x?token=' + CANARY + '&tab=2')
    expect(out).not.toContain(CANARY)
    expect(out).toContain('tab=2')
    expect(out).toContain('token=REDACTED')
  })

  it('returns an empty string for empty input', () => {
    expect(redactUrl('')).toBe('')
  })
})

describe('capRequests', () => {
  it('keeps the first 1000 entries and counts the overflow as dropped', () => {
    const many = Array.from({ length: TRACE_REQUEST_CAP + 7 }, (_, i) => request({ at: i, url: `https://example.com/${i}` }))
    const capped = capRequests(many)
    expect(capped.requests).toHaveLength(TRACE_REQUEST_CAP)
    expect(capped.requests[0]!.url).toBe('https://example.com/0')
    expect(capped.requests[capped.requests.length - 1]!.url).toBe(`https://example.com/${TRACE_REQUEST_CAP - 1}`)
    expect(capped.requests_dropped).toBe(7)
  })

  it('adds earlier drops to the overflow and honours a smaller cap', () => {
    const capped = capRequests([request(), request(), request()], 2, 1)
    expect(capped.requests).toHaveLength(1)
    expect(capped.requests_dropped).toBe(4)
  })

  it('sanitises URLs on the way through the cap', () => {
    const capped = capRequests([request({ url: 'https://example.com/x?token=' + CANARY })])
    expect(JSON.stringify(capped)).not.toContain(CANARY)
  })
})

describe('serialize/parse round trip', () => {
  it('round-trips a full trace without losing steps or requests', () => {
    const original = trace()
    const parsed = parseTrace(serializeTrace(original))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.trace).toEqual(original)
  })

  it('rejects malformed JSON and wrong versions with a structured error', () => {
    expect(parseTrace('{not json').ok).toBe(false)
    expect(parseTrace(JSON.stringify({ version: 2, id: 'x', steps: [], requests: [] })).ok).toBe(false)
    expect(parseTrace(JSON.stringify({ version: 3, id: 'x', steps: 'nope', requests: [] })).ok).toBe(false)
    expect(parseTrace(12).ok).toBe(false)
  })

  it('drops headers, bodies and cookies an edited trace file might carry', () => {
    const edited = {
      ...trace(),
      requests: [{ ...request({ step_id: 1 }), headers: { cookie: CANARY }, body: CANARY, cookies: [{ value: CANARY }] }],
      headers: { cookie: CANARY },
    }
    const parsed = parseTrace(JSON.stringify(edited))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(JSON.stringify(parsed.trace)).not.toContain(CANARY)
    expect('headers' in parsed.trace.requests[0]!).toBe(false)
  })

  it('re-redacts URLs on parse, so a hand-edited token cannot survive', () => {
    const edited = trace({ requests: [request({ url: 'https://example.com/x?token=' + CANARY, step_id: 1 })] })
    const parsed = parseTrace(JSON.stringify(edited))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(JSON.stringify(parsed.trace)).not.toContain(CANARY)
  })
})

describe('correlateRequests', () => {
  it('pairs a request with the most recent step at or before it, else null', () => {
    const steps = [step({ step_id: 1, at: 1000 }), step({ step_id: 2, at: 2000 })]
    const out = correlateRequests(steps, [
      request({ at: 900 }),
      request({ at: 1000 }),
      request({ at: 1500 }),
      request({ at: 2500 }),
    ])
    expect(out.map((r) => r.step_id)).toEqual([null, 1, 1, 2])
  })

  it('prefers a same-frame candidate over a newer step on another frame', () => {
    const steps = [
      step({ step_id: 1, at: 1000, frame: 'https://a.example/' }),
      step({ step_id: 2, at: 1100, frame: 'https://b.example/' }),
    ]
    const out = correlateRequests(steps, [
      request({ at: 1200, frame: 'https://a.example/' }),
      request({ at: 1200, frame: 'https://b.example/' }),
      request({ at: 1200, frame: 'https://c.example/' }),
    ])
    expect(out.map((r) => r.step_id)).toEqual([1, 2, 2])
  })

  it('leaves everything unmatched when there are no steps', () => {
    const out = correlateRequests([], [request()])
    expect(out[0]!.step_id).toBeNull()
  })
})
