// SPDX-License-Identifier: MIT
// Figures as the library draws them (docs/spec/svg-asset-library.md, 13): a figure painted out
// of its asset's order is refused, named and put back.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { unitedWinding } from '@gladoffice/artboard/utils/winding'
import { figureProblems, figureReports, fixFigureOrder } from '../tools/figure-check'
import { mergeAllByStyle } from '../tools/lib/merge-by-style.mjs'

const ID = 'people-walker-jacket-flat-cut'
const SVG = readFileSync(
  new URL(`../../../tools/svg-assets/tests/fixtures/${ID}.svg`, import.meta.url),
  'utf8',
)
const library = new Map([[ID, SVG]])

type El = {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  path?: string
  children?: El[]
  swatch?: { fill?: string }
  fill?: string
}

/** the asset inserted at another size, its bone groups lifted into one flat figure */
function flatFigure() {
  const g = assetElements(SVG, { width: 640 }).group as unknown as El & Record<string, unknown>
  const kids: El[] = []
  const lift = (n: El, ox: number, oy: number) => {
    for (const c of n.children ?? []) {
      if (c.type === 'group') lift(c, ox + c.x, oy + c.y)
      else kids.push({ ...c, x: c.x + ox, y: c.y + oy })
    }
  }
  lift(g, 0, 0)
  kids.forEach((k, i) => (k.id = `f${i}`))
  return { ...g, id: 'fig', children: kids }
}
const page = (figure: unknown) => ({ id: 't', pages: [{ elements: [figure] }] })

/** the hair taken to the bottom of the figure, as a join with a hair-coloured shoe does */
function hairUnderFace() {
  const fig = flatFigure()
  const face = fig.children.findIndex((c) => c.swatch?.fill === 'skin')
  const hair = fig.children.findIndex((c, i) => i > face && c.swatch?.fill === 'hair')
  const [moved] = fig.children.splice(hair, 1)
  fig.children.unshift(moved!)
  return { fig, moved: moved!, face: fig.children[face + 1]! }
}

describe('figures as the library draws them', () => {
  it('the validator rejects a figure painted out of its asset order, naming the shape under and the shape over it', () => {
    const { fig, moved } = hairUnderFace()
    const problems = figureProblems(page(fig), library)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`shape ${moved.id} paints under shape`)
    expect(problems[0]).toContain(`(${ID})`)
  })

  it("a figure in the asset's order passes, flat or in its bone groups", () => {
    expect(figureProblems(page(flatFigure()), library)).toEqual([])
    const nested = { ...assetElements(SVG, { width: 300 }).group, id: 'n' }
    expect(figureProblems(page(nested), library)).toEqual([])
    // and joined by style the way the generators join a still figure, the joined pieces'
    // winding united as a delivery import does (fix-winding.ts)
    const joined = flatFigure()
    joined.children = mergeAllByStyle(joined.children).map((c) =>
      c.path ? { ...c, path: unitedWinding(c.path) } : c,
    )
    expect(joined.children.length).toBeLessThan(flatFigure().children.length)
    expect(figureProblems(page(joined), library)).toEqual([])
  })

  it("a side view's near and far limbs, which share a box, are matched bone by bone", () => {
    // the university student carries a notebook: both arms hang in one box, so only their
    // bones tell the near arm (painted over the chest) from the far one (under it)
    const id = 'people-university-student-mono-line'
    const svg = readFileSync(
      new URL(`../../../tools/svg-assets/tests/fixtures/${id}.svg`, import.meta.url),
      'utf8',
    )
    const student = new Map([[id, svg]])
    const fig = { ...assetElements(svg, { width: 260 }).group, id: 's' } as unknown as El
    for (const bone of fig.children ?? [])
      if (bone.children) bone.children = mergeAllByStyle(bone.children)
    expect(figureProblems(page(fig), student)).toEqual([])
    expect(fixFigureOrder(page(fig), student)).toEqual([])
  })

  it('a figure that does not match the asset is not checked, and nothing is without the library', () => {
    const { fig } = hairUnderFace()
    fig.children[0] = { ...fig.children[0]!, x: fig.children[0]!.x + 200 }
    expect(figureProblems(page(fig), library)).toEqual([])
    expect(figureReports(page(fig), library)[0]!.unmatched).toBeGreaterThan(0)
    expect(figureProblems(page(hairUnderFace().fig), new Map())).toEqual([])
  })

  it("the fix puts the figure back in its asset's order and keeps every piece where it was", () => {
    const { fig, moved } = hairUnderFace()
    const t = page(fig)
    expect(fixFigureOrder(t, library)).toEqual([['pages', 0, 'elements', 0, 'children']])
    expect(figureProblems(t, library)).toEqual([])
    const ids = fig.children.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const hair = fig.children.find((c) => c.id === moved.id)!
    expect([hair.x, hair.y, hair.width, hair.height]).toEqual([
      moved.x,
      moved.y,
      moved.width,
      moved.height,
    ])
  })

  it('a part left out on purpose is reported as missing, not as a shape difference', () => {
    const fig = flatFigure()
    fig.children = fig.children.filter((c) => c.swatch?.fill !== 'hair')
    const [r] = figureReports(page(fig), library)
    expect(r!.missing).toBeGreaterThan(0.005)
    expect(r!.shape).toBeLessThan(0.002)
  })
})
