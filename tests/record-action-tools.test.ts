import { describe, expect, it } from 'vitest'
import { ACTION_TOOL_LIST, ACTION_TOOLS, NON_ACTION_TOOL_LIST, isActionTool } from '../src/record/action-tools.ts'
import { EGO_HELP_INDEX } from '../src/help.ts'
import { TIER_OF_TOOL } from '../src/toolTiers.ts'

describe('ACTION_TOOLS list', () => {
  it('has no duplicates and its Set matches the list', () => {
    expect(new Set(ACTION_TOOL_LIST).size).toBe(ACTION_TOOL_LIST.length)
    expect(ACTION_TOOLS.size).toBe(ACTION_TOOL_LIST.length)
    for (const name of ACTION_TOOL_LIST) expect(isActionTool(name)).toBe(true)
  })

  it('every action tool is named in the bcdp_help tool index', () => {
    const index = EGO_HELP_INDEX.tools ?? ''
    for (const name of ACTION_TOOL_LIST) expect(index).toContain(name)
  })

  it('every action tool is a registered tier member', () => {
    for (const name of ACTION_TOOL_LIST) expect(TIER_OF_TOOL.has(name), `${name} missing from toolTiers`).toBe(true)
  })

  it('keeps observation / control-plane / recorder tools out of the action set', () => {
    for (const name of NON_ACTION_TOOL_LIST) {
      expect(ACTION_TOOLS.has(name), `${name} must not be recorded as an action`).toBe(false)
    }
    expect(ACTION_TOOL_LIST.filter((name) => NON_ACTION_TOOL_LIST.includes(name))).toEqual([])
  })

  it('bcdp_help names bcdp_record in the tool index and has a record topic', () => {
    expect(EGO_HELP_INDEX.tools ?? '').toContain('bcdp_record')
    expect(EGO_HELP_INDEX.record ?? '').toContain('op=start')
    expect(EGO_HELP_INDEX.record ?? '').toContain('op=replay')
    expect(TIER_OF_TOOL.has('bcdp_record')).toBe(true)
    // bcdp_record is bookkeeping, never an action step itself
    expect(isActionTool('bcdp_record')).toBe(false)
  })

  it('covers the structured page actions named by the plan', () => {
    for (const name of ['bcdp_navigate', 'bcdp_click', 'bcdp_fill', 'bcdp_key', 'bcdp_scroll', 'bcdp_select', 'bcdp_check', 'bcdp_hover', 'bcdp_drag', 'bcdp_upload', 'bcdp_dialog', 'bcdp_tab', 'bcdp_wait']) {
      expect(isActionTool(name), `${name} should be an action`).toBe(true)
    }
  })
})
