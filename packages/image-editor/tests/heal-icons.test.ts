// SPDX-License-Identifier: Apache-2.0
// The healing group's icons (docs/spec/image-editor.md, Retouch tools › Icons).
import { describe, expect, it } from 'vitest'
import { defineTool, type ToolId } from '../src/tools/registry'
import { WandSparkles } from '../src/vendor/lucide/icons'

const iconOf = (id: ToolId) => defineTool(id, { create: () => ({}) as never }).icon

describe('healing icons', () => {
  const healing = ['spotHeal', 'heal', 'patch', 'contentAwareFill'] as const

  it('no tool of the healing group uses the AI sparkle icons', () => {
    // the plain sparkle is no longer vendored, so the wand is the only one left to refuse
    for (const id of healing) expect(iconOf(id)).not.toBe(WandSparkles)
  })

  it('the four healing tools have four different icons', () => {
    expect(new Set(healing.map(iconOf)).size).toBe(4)
  })
})
