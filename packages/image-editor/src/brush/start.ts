// SPDX-License-Identifier: Apache-2.0
// What the brush tools start with in the editor (docs/spec/image-editor.md, Brush options UI ›
// The preset picker; Brush engine › Loading): the options bar's fields and each tool's
// starting preset. The editor's first open carries only this; the field table (./fields.ts),
// which takes the bar's defaults from here, loads with the long actions.
import type { BrushState } from './fields'

export type BrushTool = 'brush' | 'eraser' | 'smudge'

/** the defaults of the fields the options bar shows, in the op's units */
export const BAR_START = { size: 16, opacity: 100, flow: 100, hardness: 70, strength: 60 }

/**
 * What each tool starts with in the editor, and an op without a preset paints with: Round, the
 * eraser's at hardness 100 (so an eraser after Flying white does not erase in streaks), and
 * Soft round for the smudge (Brush options UI › The preset picker). Here, not in ./presets.ts,
 * so the editor's first open does not carry the preset table.
 */
export const TOOL_START: Record<BrushTool, { preset: string; values: Record<string, unknown> }> = {
  brush: { preset: 'round', values: {} },
  eraser: { preset: 'round', values: { hardness: 100 } },
  smudge: { preset: 'soft-round', values: { size: 40, hardness: 0 } },
}

/** the groups of a brush's values: the op's objects */
export const GROUPS = ['tip', 'dynamics', 'texture', 'ink', 'wet'] as const

/** a tool's starting brush: the bar's fields, each group empty (its fields at their defaults until the table fills them) */
export function startBrush(tool: BrushTool): BrushState {
  return copyBrush({
    ...BAR_START,
    ...(TOOL_START[tool].values as Partial<typeof BAR_START>),
    tip: {},
    dynamics: {},
    texture: {},
    ink: {},
    wet: {},
  })
}

/** a copy of a brush's values, its groups copied too: what a stroke paints with from its press on */
export function copyBrush<B extends BrushState>(brush: B): B {
  const out = { ...brush }
  for (const group of GROUPS) (out as BrushState)[group] = { ...brush[group] }
  return out
}
