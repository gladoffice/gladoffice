// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/image-editor.md, Brush options UI › The preset picker, Save as my brush…, Without a pen
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  choosePreset,
  deleteMyBrush,
  isModified,
  myBrushes,
  presetOrder,
  resetPreset,
  restoreMyBrush,
  saveMyBrush,
  stepPreset,
} from '../src/brush/choice'
import { MAX_OWN } from '../src/own-presets'
import { brushDefaults, type BrushTool } from '../src/brush/fields'
import { presetById } from '../src/brush/presets'
import { strokeCoverage } from '../src/brush/preview'
import type { EditorState } from '../src/editor/state.svelte'
import { Stroke } from '../src/stroke'
import { blank } from '../src/pixels'

/** the editor state the choosing reads: the tool, its brush values and each tool's preset */
function editor(tool: BrushTool = 'brush') {
  return {
    tool,
    code: 'en',
    paper: 'smooth',
    brush: { ...brushDefaults(), smoothing: 10 },
    brushPresets: { brush: 'round', eraser: 'round', smudge: 'soft-round' },
  } as unknown as EditorState
}

/** the width of a horizontal stroke's middle at x = 100 */
function strokeWidth(points: [number, number, number, number][], speedPressure: boolean): number {
  const pixels = blank(200, 60)
  const edit = { touch() {}, original() {} }
  const stroke = new Stroke(pixels, edit as never, {
    mode: 'brush',
    size: 30,
    opacity: 1,
    hardness: 1,
    color: [0, 0, 0],
    speedPressure,
  })
  for (const [x, y, p, t] of points) stroke.to(x, y, p, t)
  stroke.finish()
  let rows = 0
  for (let y = 0; y < 60; y++) if (pixels.data[(y * 200 + 100) * 4 + 3]! > 20) rows++
  return rows
}

describe('brush presets', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('the default preset paints as the brush did before presets', () => {
    expect(presetById('round')!.values).toEqual({})
    const values = brushDefaults()
    expect([values.size, values.opacity, values.flow, values.hardness]).toEqual([16, 100, 100, 70])
    expect(values.dynamics.sizeMin).toBe(20)
    expect(values.dynamics.sizeCurve).toBe('linear')
  })

  it('choosing a preset sets every field and keeps the Size and Opacity last used with it', () => {
    const ed = editor()
    ed.brush.size = 50
    ed.brush.dynamics.scatter = 30
    choosePreset(ed, 'flying-white')
    const fw = brushDefaults(presetById('flying-white')!.values)
    expect(ed.brush.tip.shape).toBe(fw.tip.shape)
    expect(ed.brush.size).toBe(fw.size)
    // a field the preset does not name takes its default
    expect(ed.brush.dynamics.scatter).toBe(0)
    ed.brush.size = 77
    choosePreset(ed, 'round')
    expect(ed.brush.size).toBe(50)
    choosePreset(ed, 'flying-white')
    expect(ed.brush.size).toBe(77)
    expect(ed.brushPresets.brush).toBe('flying-white')
  })

  it('a changed field marks the preset modified and Reset brings back its values but not Size and Opacity', () => {
    const ed = editor()
    choosePreset(ed, 'charcoal')
    expect(isModified(ed)).toBe(false)
    ed.brush.texture.grain = 3
    ed.brush.size = 120
    expect(isModified(ed)).toBe(true)
    resetPreset(ed)
    expect(isModified(ed)).toBe(false)
    expect(ed.brush.texture.grain).toBe(brushDefaults(presetById('charcoal')!.values).texture.grain)
    expect(ed.brush.size).toBe(120)
  })

  it('Size and Opacity never mark a preset modified', () => {
    const ed = editor()
    ed.brush.size = 200
    ed.brush.opacity = 10
    expect(isModified(ed)).toBe(false)
  })

  it('the comma and period keys step through the presets', () => {
    const ed = editor()
    const order = presetOrder()
    stepPreset(ed, 1)
    expect(ed.brushPresets.brush).toBe(order[1])
    stepPreset(ed, -1)
    stepPreset(ed, -1)
    expect(ed.brushPresets.brush).toBe(order.at(-1))
  })

  it('Save as my brush adds a My brushes row that paints the same and can be deleted', () => {
    const ed = editor()
    choosePreset(ed, 'chalk')
    ed.brush.dynamics.scatter = 25
    const saved = saveMyBrush(ed, '  My chalk ')!
    expect(saved.name).toBe('My chalk')
    expect(ed.brushPresets.brush).toBe(saved.id)
    expect(presetOrder()[0]).toBe(saved.id)
    expect(isModified(ed)).toBe(false)
    const points: [number, number, number][] = [
      [10, 20, 1],
      [90, 30, 0.5],
    ]
    const values = { ...ed.brush }
    choosePreset(ed, 'round')
    choosePreset(ed, saved.id)
    expect(strokeCoverage(100, 50, ed.brush, points)).toEqual(
      strokeCoverage(100, 50, values, points),
    )
    const at = deleteMyBrush(ed, saved.id)
    expect(myBrushes()).toEqual([])
    expect(ed.brushPresets.brush).toBe('round')
    restoreMyBrush(saved, at)
    expect(myBrushes().map((b) => b.id)).toEqual([saved.id])
  })

  it('saving a brush keeps the Size the preset it came from was last used with', () => {
    const ed = editor()
    ed.brush.size = 55
    saveMyBrush(ed, 'Big')
    ed.brush.size = 9
    choosePreset(ed, 'round')
    expect(ed.brush.size).toBe(55)
  })

  it('My brushes holds at most 50, and a damaged store reads as none', () => {
    const ed = editor()
    for (let i = 0; i < MAX_OWN; i++) expect(saveMyBrush(ed, `b${i}`)).not.toBeNull()
    expect(saveMyBrush(ed, 'one more')).toBeNull()
    localStorage.setItem('gladoffice.image.brushes', '{"version":1,"brushes":[{"id":1}]')
    expect(myBrushes()).toEqual([])
    // a stored value out of range is dropped, never painted
    localStorage.setItem(
      'gladoffice.image.brushes',
      JSON.stringify({
        version: 1,
        brushes: [{ id: 'x', name: 'x', values: { size: 9999, flow: 40 } }],
      }),
    )
    expect(myBrushes()[0]!.values).toEqual({ flow: 40 })
  })

  it('with Pressure from speed off a mouse paints at full pressure', () => {
    const slow: [number, number, number, number][] = [
      [10, 30, 1, 0],
      [190, 30, 1, 1000],
    ]
    const fast: [number, number, number, number][] = [
      [10, 30, 1, 0],
      [190, 30, 1, 60],
    ]
    expect(strokeWidth(fast, false)).toBe(strokeWidth(slow, false))
    expect(strokeWidth(fast, false)).toBeGreaterThanOrEqual(29)
  })

  it('a fast mouse stroke is thinner with Pressure from speed on', () => {
    const points = (ms: number): [number, number, number, number][] =>
      Array.from({ length: 19 }, (_, k) => [10 + k * 10, 30, 1, k * ms])
    expect(strokeWidth(points(3), true)).toBeLessThan(strokeWidth(points(200), true))
  })
})
