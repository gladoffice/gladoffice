// SPDX-License-Identifier: MIT
// Hair over the face (docs/spec/svg-asset-library.md, 13): a figure joined out of the asset's
// paint order shows its face over its hair.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { hairOrderProblems } from '../tools/hair-order'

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
  children?: El[]
  swatch?: { fill?: string }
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

describe('hair over the face', () => {
  it('the validator rejects a figure whose hair paints under the face, naming both shapes', () => {
    const fig = flatFigure()
    const face = fig.children.findIndex((c) => c.swatch?.fill === 'skin')
    const hair = fig.children.findIndex((c, i) => i > face && c.swatch?.fill === 'hair')
    // the hair taken to the bottom of the figure, as a join with a hair-coloured shoe does
    const [moved] = fig.children.splice(hair, 1)
    fig.children.unshift(moved!)
    const problems = hairOrderProblems(page(fig), library)
    expect(problems.length).toBeGreaterThan(0)
    expect(problems[0]).toContain(`shape ${moved!.id} paints hair under the face`)
    expect(problems[0]).toContain(`(${ID})`)
  })

  it("a figure in the asset's order passes", () => {
    expect(hairOrderProblems(page(flatFigure()), library)).toEqual([])
    // and the asset as the converter inserts it, bone groups and all
    const nested = { ...assetElements(SVG, { width: 300 }).group, id: 'n' }
    expect(hairOrderProblems(page(nested), library)).toEqual([])
  })

  it('a figure that does not match the asset is not checked', () => {
    const fig = flatFigure()
    const face = fig.children.findIndex((c) => c.swatch?.fill === 'skin')
    const [hair] = fig.children.splice(face + 1, 1)
    fig.children.unshift({ ...hair!, x: hair!.x + 200 })
    expect(hairOrderProblems(page(fig), library)).toEqual([])
    // and nothing is checked without the library
    const bad = flatFigure()
    bad.children.reverse()
    expect(hairOrderProblems(page(bad), new Map())).toEqual([])
  })
})
