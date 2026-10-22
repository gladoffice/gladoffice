// SPDX-License-Identifier: MIT
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { writePlanV2 } from '../tools/auto-animate-core.mjs'

describe('the auto-animate v2 writer', () => {
  it('takes away neighbouring members, the first ones included, and writes valid JSON', () => {
    const text =
      '{"pages":[{"elements":[{"animation":{"effect":"fade"}, "animations":[],"id":"a"},' +
      '{"id":"b",\n  "animation": {"effect":"fade"},\n  "animations": []}]}]}'
    const plan = {
      level: 'none',
      pages: [{ index: 0, elements: new Map(), cleared: ['a', 'b'], depth: new Map() }],
    }
    const out: string = writePlanV2(text, plan)
    expect(JSON.parse(out)).toEqual({ pages: [{ elements: [{ id: 'a' }, { id: 'b' }] }] })
  })
})
