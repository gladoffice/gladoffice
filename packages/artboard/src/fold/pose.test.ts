// SPDX-License-Identifier: Apache-2.0
// docs/spec/leaflets.md, Folded preview
import { describe, expect, it } from 'vitest'
import { FOLD_TYPES, type PageFold } from '../types-fold'
import { layoutFold, onSide } from './fold'
import { foldPose, type FoldStep, type PanelBox } from './pose'

type Point = [number, number, number]
const size = { width: 1200, height: 800 }

/** a point of the flat sheet after the steps, the last one first, as CSS applies them */
const moved = (steps: FoldStep[], point: Point): Point =>
  steps.reduceRight<Point>(([x, y, z], step) => {
    if ('move' in step) return [x + step.move[0], y + step.move[1], z + step.move[2]]
    const a = (step.deg * Math.PI) / 180
    if (step.turns === 'y') {
      const d = x - step.at
      return [step.at + d * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - d * Math.sin(a)]
    }
    const d = y - step.at
    return [x, step.at + d * Math.cos(a) - z * Math.sin(a), d * Math.sin(a) + z * Math.cos(a)]
  }, point)

function sheet(fold: PageFold, rtl: boolean, closed: number) {
  const inside = layoutFold(onSide(fold, true), size.width, size.height, 4, rtl).panels
  const outside = layoutFold(fold, size.width, size.height, 4, rtl).panels
  const poses = foldPose(fold, inside, size, closed, 1)
  return inside.map((panel, i) => {
    const at = (x: number, y: number, z = 0) =>
      moved(poses[i]!, [panel.x + x * panel.width, panel.y + y * panel.height, z])
    const mid = at(0.5, 0.5)
    // the outside is the sheet turned over about the direction of its folds
    const behind = outside.find((box: PanelBox) =>
      fold.direction === 'horizontal'
        ? Math.abs(box.x - panel.x) < 1 && Math.abs(size.height - box.y - box.height - panel.y) < 1
        : Math.abs(box.y - panel.y) < 1 && Math.abs(size.width - box.x - box.width - panel.x) < 1,
    )!
    return {
      corners: [at(0, 0), at(1, 0), at(1, 1), at(0, 1)],
      mid,
      behind: behind.name,
      /** whether its inside faces the reader */
      open: at(0.5, 0.5, 1)[2] > mid[2],
    }
  })
}

const folds: PageFold[] = FOLD_TYPES.flatMap((type): PageFold[] =>
  type === 'accordion' ? [3, 4, 5].map((n) => ({ type, panels: Array(n).fill(1) })) : [{ type }],
)
const cases = [...folds, { type: 'cross' as const, panels: [1, 1, 1, 1] }].flatMap((fold) =>
  [false, true].flatMap((rtl) => [
    { fold, rtl },
    { fold: { ...fold, direction: 'horizontal' as const }, rtl },
  ]),
)

describe('foldPose', () => {
  it.each(cases)('an open sheet is flat and shows its inside: $fold rtl $rtl', ({ fold, rtl }) => {
    const panels = sheet(fold, rtl, 0)
    expect(panels.every((p) => p.open)).toBe(true)
    for (const p of panels) for (const corner of p.corners) expect(corner[2]).toBeCloseTo(0)
  })

  it.each(cases)(
    'a closed one is one stack with its cover to the reader: $fold rtl $rtl',
    ({ fold, rtl }) => {
      const panels = sheet(fold, rtl, 1)
      const front = Math.max(...panels.map((p) => p.mid[2]))
      const back = Math.min(...panels.map((p) => p.mid[2]))
      const top = panels.filter((p) => p.mid[2] > front - 0.01)
      expect(top.every((p) => !p.open && p.behind.startsWith('cover'))).toBe(true)
      expect(top).toHaveLength(fold.type === 'gate' ? 2 : 1)
      // the back cover, on either side of the sheet, faces away from the reader
      const last = panels.filter((p) => p.mid[2] < back + 0.01)
      expect(last).toHaveLength(1)
      if (last[0]!.open) expect(last[0]!.behind).toBe('back')
      // no two sheets in one place, and each one flat
      const depths = panels.map((p) => p.mid[2].toFixed(2))
      expect(new Set(depths).size).toBe(panels.length - (fold.type === 'gate' ? 1 : 0))
      for (const p of panels)
        for (const corner of p.corners) expect(corner[2]).toBeCloseTo(p.mid[2])
      // all inside the largest panel, which stands in the middle
      const xs = panels.flatMap((p) => p.corners.map((c) => c[0]))
      const ys = panels.flatMap((p) => p.corners.map((c) => c[1]))
      const wide = Math.max(...panels.map((p) => Math.abs(p.corners[1]![0] - p.corners[0]![0])))
      const high = Math.max(...panels.map((p) => Math.abs(p.corners[3]![1] - p.corners[0]![1])))
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(wide)
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(high)
      expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(size.width / 2)
      expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(size.height / 2)
    },
  )
})
