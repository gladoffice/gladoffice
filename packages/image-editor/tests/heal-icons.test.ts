// SPDX-License-Identifier: Apache-2.0
// The healing group's icons (docs/spec/image-editor.md, Retouch tools › Icons).
import { describe, expect, it } from 'vitest'
import { defineTool, type ToolId } from '../src/tools/registry'
import { Sparkles, WandSparkles } from '../src/vendor/lucide/icons'

const iconOf = (id: ToolId) => defineTool(id, { create: () => ({}) as never }).icon

describe('healing icons', () => {
  const healing = ['spotHeal', 'heal', 'patch', 'contentAwareFill'] as const

  it('no tool of the healing group uses the AI sparkle icons', () => {
    for (const id of healing) expect([Sparkles, WandSparkles]).not.toContain(iconOf(id))
  })

  it('the four healing tools have four different icons', () => {
    expect(new Set(healing.map(iconOf)).size).toBe(4)
  })
})
