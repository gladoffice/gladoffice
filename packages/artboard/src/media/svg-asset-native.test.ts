// SPDX-License-Identifier: Apache-2.0
// An SVG library asset as native elements (docs/spec/svg-asset-library.md, 11).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GradientFill, GroupElement, ShapeElement } from '../types'
import { pageToSvg } from '../export/svg'
import { createDocument } from '../utils/factory'
import { assetElements } from './svg-asset-native'

// vitest runs in packages/artboard
const WALKER = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg'),
  'utf8',
)

/** a small shaded-game `parts` asset: a gradient lid on a hinge, a box, a ball and a rule */
const CRATE = readFileSync(
  resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
  'utf8',
)

/** a pixel asset (svg-asset-library.md, 15): a 16 × 16 coin spinning through four frames */
const COIN = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/objects-pf-coin-pixel.svg'),
  'utf8',
)

const shapesOf = (el: CanvasElement): ShapeElement[] =>
  el.type === 'group' ? el.children.flatMap(shapesOf) : el.type === 'shape' ? [el] : []

describe('native insert', () => {
  it('an asset inserts as one group with a group per bone group in draw order', () => {
    const { group, frame } = assetElements(WALKER, { width: 500 })
    expect(group).toMatchObject({ type: 'group', name: 'Walker in a jacket' })
    expect(frame).toEqual({ width: 500, height: 500 })
    const bones = [...WALKER.matchAll(/data-gladoffice-bone="([^"]+)"/g)].map((m) => m[1])
    expect(group.children.map((c) => [c.type, c.name])).toEqual(bones.map((b) => ['group', b]))
    // one freeform shape per SVG shape
    const drawn = WALKER.match(/<(?:path|circle|ellipse|rect|line|polygon|polyline)\s/g)!.length
    expect(shapesOf(group)).toHaveLength(drawn)
    for (const part of group.children as GroupElement[]) {
      // each group's box is tight round what it holds, children relative to it
      const right = Math.max(...part.children.map((c) => c.x + c.width))
      const bottom = Math.max(...part.children.map((c) => c.y + c.height))
      expect(Math.min(...part.children.map((c) => c.x))).toBeCloseTo(0, 1)
      expect(Math.min(...part.children.map((c) => c.y))).toBeCloseTo(0, 1)
      expect(right).toBeCloseTo(part.width, 0)
      expect(bottom).toBeCloseTo(part.height, 0)
    }
    expect(group.assetSwatches?.map((s) => s.id)).toEqual([
      'skin',
      'hair',
      'primary',
      'secondary',
      'light',
      'accent',
    ])
  })

  it('the asset group records the library id from the metadata', () => {
    const { group } = assetElements(WALKER, { width: 500 })
    expect(group.assetId).toBe('people-walker-jacket-flat-cut')
    // the pack is the host's to know (svgAssets.ts), never the file's
    expect(group.assetPack).toBeUndefined()
    // the parts carry no provenance of their own
    expect((group.children as GroupElement[]).some((c) => c.assetId)).toBe(false)
  })

  it('a name given replaces the asset’s own', () => {
    expect(assetElements(WALKER, { width: 100 }, 'Spaziergänger').group.name).toBe('Spaziergänger')
  })

  it('every SVG shape becomes a freeform shape with its fill, stroke and opacity', () => {
    const { group } = assetElements(CRATE, { width: 500 })
    // the box outside any bone group sits in the asset group, in draw order
    const [box, lid, rule] = group.children as [ShapeElement, GroupElement, ShapeElement]
    expect([box.type, lid.name, rule.type]).toEqual(['shape', 'lid', 'shape'])
    expect(box).toMatchObject({
      shapeId: 'rect',
      fill: '#6B3410',
      stroke: '#222222',
      strokeWidth: 5,
      strokeJoin: 'round',
      strokeCap: 'round',
      opacity: 1,
      swatch: { fill: 'wood.shade', stroke: 'outline' },
    })
    expect(box.path).toMatch(/^M0 0L100 0L100 100L0 100Z$/)
    // 800 × 150 viewBox units at half size
    expect([box.width, box.height]).toEqual([400, 75])
    const [lidBox, ball] = lid.children as [ShapeElement, ShapeElement]
    expect(lidBox.fillRule).toBe('evenodd')
    // a rounded rect and a circle become paths, curves inside their 0–100 box
    expect(lidBox.path).toMatch(/C/)
    expect(ball).toMatchObject({
      fill: '#E4786980',
      opacity: 0.8,
      strokeWidth: 0,
      swatch: { fill: 'accent' },
      width: 40,
      height: 40,
    })
    expect(
      ball
        .path!.match(/-?\d+(?:\.\d+)?/g)!
        .map(Number)
        .every((n) => n >= 0 && n <= 100),
    ).toBe(true)
    // a line: no fill, a dashed stroke, its box a stroke wide
    expect(rule).toMatchObject({
      fill: 'transparent',
      stroke: '#F3F5E9',
      strokeWidth: 2,
      strokeStyle: 'dashed',
      swatch: { stroke: 'light' },
      height: 2,
    })
    expect(rule.y + rule.height / 2 + group.y).toBeCloseTo(230, 1)
  })

  it('a linear gradient is approximated in the shape’s box', () => {
    const { group } = assetElements(CRATE, { width: 1000 })
    const lid = group.children[1] as GroupElement
    const fill = (lid.children[0] as ShapeElement).fill as GradientFill
    // top to bottom over the whole box: CSS 180°, both stops kept with their opacity
    expect(fill).toEqual({
      type: 'linear',
      angle: 180,
      stops: [
        { offset: 0, color: '#A0522D' },
        { offset: 1, color: '#6B341080' },
      ],
    })
    expect((lid.children[0] as ShapeElement).swatch).toEqual({ stops: ['wood', 'wood.shade'] })
  })

  it('two assets with the same gradient id keep their own colours', () => {
    // ids are file-local (svg-asset-library.md, 1): the library reuses g-1, neck… across assets
    const green = CRATE.replaceAll('#A0522D', '#00AA00').replaceAll('#6B3410', '#0000AA')
    const doc = createDocument({ width: 2000, height: 1000 })
    const [wood, leaf] = [CRATE, green].map((svg) => assetElements(svg, { width: 800 }).group)
    leaf!.x += 1000
    doc.pages[0]!.elements.push(wood!, leaf!)
    const lidFill = (asset: GroupElement) =>
      ((asset.children[1] as GroupElement).children[0] as ShapeElement).fill as GradientFill
    expect(lidFill(wood!).stops.map((s) => s.color)).toEqual(['#A0522D', '#6B341080'])
    expect(lidFill(leaf!).stops.map((s) => s.color)).toEqual(['#00AA00', '#0000AA80'])
    // the exported page gives each asset's gradient its own id, with its own stops
    const svg = pageToSvg(doc, 0)
    const gradients = [...svg.matchAll(/<linearGradient id="([^"]+)"[\s\S]*?<\/linearGradient>/g)]
    const ids = gradients.map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(svg).not.toContain('wood-fall')
    for (const colour of ['#A0522D', '#00AA00'])
      expect(gradients.filter((m) => m[0].includes(colour))).toHaveLength(1)
  })

  it('a gradient running past the box is cut at its ends', () => {
    const svg = CRATE.replace('y2="300" gradientUnits', 'y2="500" gradientUnits')
    const lid = assetElements(svg, { width: 1000 }).group.children[1] as GroupElement
    const fill = (lid.children[0] as ShapeElement).fill as GradientFill
    // the box covers the first half of the gradient: its end colour is half way
    expect(fill.stops[0]).toEqual({ offset: 0, color: '#A0522D' })
    expect(fill.stops[fill.stops.length - 1]!.offset).toBe(1)
    expect(fill.stops[fill.stops.length - 1]!.color.toLowerCase()).toBe('#86431fc0')
  })

  it('a part keeps its bone pivot in % of its box', () => {
    const { group } = assetElements(CRATE, { width: 1000 })
    const lid = group.children[1] as GroupElement
    // the lid spans x 100–900, y 100–300: the hinge is its bottom-left corner
    expect(lid.pivot).toEqual([0, 100])
  })

  it('the asset group keeps the rig with each bone’s parent, pivot and end', () => {
    const crate = assetElements(CRATE, { width: 1000 }).group
    // the asset group spans x 100–900, y 100–462 (the rule's stroke)
    expect(crate.assetRig?.id).toBe('parts')
    expect(crate.assetRig?.bones.lid?.parent).toBeNull()
    expect(crate.assetRig?.bones.lid?.pivot[0]).toBe(0)
    expect(crate.assetRig?.bones.lid?.end?.[0]).toBe(100)
    const walker = assetElements(WALKER, { width: 1000 }).group
    const rig = walker.assetRig!
    expect(rig.id).toBe('humanoid-v1')
    expect(Object.keys(rig.bones)).toHaveLength(18)
    expect(rig.bones.root).toMatchObject({ parent: null })
    expect(rig.bones['thigh-l']?.parent).toBe('hips')
    expect(rig.bones['forearm-r']?.parent).toBe('upper-arm-r')
    // a bone ends at its next bone's pivot, else at its own tip
    expect(rig.bones['thigh-l']?.end).toEqual(rig.bones['shin-l']?.pivot)
    expect(rig.bones.head?.end).toBeDefined()
    expect(rig.bones.root?.end).toBeUndefined()
    // back in viewBox units: the head's pivot is where the file says (503, 252)
    const at = (p: [number, number]) => [
      walker.x + (p[0] / 100) * walker.width,
      walker.y + (p[1] / 100) * walker.height,
    ]
    const [hx, hy] = at(rig.bones.head!.pivot)
    expect(hx).toBeCloseTo(503, 0)
    expect(hy).toBeCloseTo(252, 0)
  })

  it('the asset fits a box at its aspect', () => {
    const { frame } = assetElements(CRATE, { box: { width: 300, height: 300 } })
    expect(frame).toEqual({ width: 300, height: 150 })
  })

  it('a file without asset metadata is refused', () => {
    expect(() =>
      assetElements('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>', {
        width: 10,
      }),
    ).toThrow(/library asset/)
  })
})

describe('pixel assets', () => {
  it('a pixel asset inserts at 4× its grid with one part group per frame', () => {
    // 4× its 16 × 16 grid whatever width is asked for, not the viewBox's 1000 rule
    const { group, frame } = assetElements(COIN, { width: 500 })
    expect(frame).toEqual({ width: 64, height: 64 })
    // a 16 × 24 character is 64 × 96
    const tall = COIN.replace('viewBox="0 0 16 16"', 'viewBox="0 0 16 24"').replace(
      '"grid":[16,16]',
      '"grid":[16,24]',
    )
    expect(assetElements(tall, { width: 500 }).frame).toEqual({ width: 64, height: 96 })
    // one part per frame, named after it and recording it; the first shown, the others at 0
    const frames = ['spin-1', 'spin-2', 'spin-3', 'spin-4']
    const parts = group.children as GroupElement[]
    expect(parts.map((p) => [p.type, p.name, p.assetFrame, p.opacity])).toEqual(
      frames.map((f, i) => ['group', f, f, i ? 0 : 1]),
    )
    // the frame's opacity is the part's, never its shapes'
    expect(shapesOf(group).every((s) => s.opacity === 1)).toBe(true)
    expect(group.assetFrames).toEqual({ fps: 8, clips: { spin: frames } })
    // every art pixel lands on whole page px
    for (const part of parts)
      for (const s of part.children)
        for (const v of [s.x, s.y, s.width, s.height]) expect(v % 4).toBe(0)
    // into a box: the largest whole multiple of the grid that fits, at least 1×
    expect(assetElements(COIN, { box: { width: 100, height: 70 } }).frame).toEqual({
      width: 64,
      height: 64,
    })
    expect(assetElements(COIN, { box: { width: 10, height: 10 } }).frame).toEqual({
      width: 16,
      height: 16,
    })
  })
})
