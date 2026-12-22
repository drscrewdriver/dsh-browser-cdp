/**
 * tests/port-owner.test.ts — netstat listener parsing (issue #56).
 *
 * The stop path finds the REAL browser behind a dead wrapper pid by asking
 * which process LISTENs on the recorded port. These cases pin the parser on
 * the row shapes `netstat -ano -p tcp` actually emits (IPv4, IPv6,
 * ESTABLISHED noise, malformed rows, port-0 binds).
 */
import { describe, expect, it } from 'vitest'
import { parseNetstatListeners } from '../src/cdp/port-owner.ts'

describe('parseNetstatListeners', () => {
  it('parses an IPv4 LISTENING row', () => {
    const out = parseNetstatListeners(
      'TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       4242',
    )
    expect(out).toEqual([{ port: 9222, pid: 4242 }])
  })

  it('parses an IPv6 LISTENING row (bracketed address)', () => {
    const out = parseNetstatListeners(
      'TCP    [::1]:9222            [::]:0                 LISTENING       111',
    )
    expect(out).toEqual([{ port: 9222, pid: 111 }])
  })

  it('ignores non-LISTENING rows (ESTABLISHED is a connection, not a bind)', () => {
    const out = parseNetstatListeners(
      'TCP    127.0.0.1:9222         127.0.0.1:50000        ESTABLISHED     4242',
    )
    expect(out).toEqual([])
  })

  it('ignores empty lines, header lines and short rows', () => {
    expect(parseNetstatListeners('')).toEqual([])
    expect(parseNetstatListeners('\n   \n')).toEqual([])
    expect(parseNetstatListeners('Active Connections')).toEqual([])
    expect(parseNetstatListeners('TCP 127.0.0.1')).toEqual([])
  })

  it('skips port-0 binds and non-numeric pids', () => {
    expect(parseNetstatListeners('TCP    0.0.0.0:0              0.0.0.0:0              LISTENING       0')).toEqual([])
    expect(parseNetstatListeners('TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       n/a')).toEqual([])
  })

  it('extracts every listener from a full mixed dump', () => {
    const dump = [
      'Active Connections',
      '',
      '  Proto  Local Address          Foreign Address        State           PID',
      '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1096',
      '  TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       4242',
      '  TCP    [::1]:9222             [::]:0                 LISTENING       4242',
      '  TCP    127.0.0.1:9222         127.0.0.1:50000        ESTABLISHED     4242',
      '  UDP    0.0.0.0:5353           *:*                                    5556',
    ].join('\r\n')
    expect(parseNetstatListeners(dump)).toEqual([
      { port: 135, pid: 1096 },
      { port: 9222, pid: 4242 },
      { port: 9222, pid: 4242 },
    ])
  })
})
