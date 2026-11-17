// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A native SVG asset's swatches (docs/spec/svg-asset-library.md, 11).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { recolourSwatch } from '@gladoffice/ui/swatches'
import { beforeEach, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { assetElements } from '../media/svg-asset-native'
import type { CanvasElement, GradientFill, GroupElement, ShapeElement } from '../types'
import { createDocument, createShape } from './factory'
import { assetGroupOf } from './assetGroup'
import { setAssetSwatch } from './assetSwatches'

const CRATE = readFileSync(
  resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
  'utf8',
)
const shapes = (el: CanvasElement): ShapeElement[] =>
  el.type === 'group' ? el.children.flatMap(shapes) : el.type === 'shape' ? [el] : []
const crate = () => editor.doc.pages[0]!.elements[0] as GroupElement

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.addElements([assetElements(CRATE, { width: 1000 }).group, createShape()])
})

it('the asset group is found from itself and from anything inside it', () => {
  const group = crate()
  const ball = (group.children[1] as GroupElement).children[1]!
  expect(assetGroupOf(editor.page.elements, group.id)?.id).toBe(group.id)
  expect(assetGroupOf(editor.page.elements, ball.id)?.id).toBe(group.id)
  expect(assetGroupOf(editor.page.elements, editor.page.elements[1]!.id)).toBeNull()
})

it('recolouring a swatch in the properties panel recolours every shape that names it', () => {
  const steps = editor.past.length
  const id = crate().id
  editor.mapDocument((d) =>
    setAssetSwatch(findElement(d.pages[0]!, id) as GroupElement, 'wood', '#2f6b57'),
  )
  const group = crate()
  const wood = group.assetSwatches!.find((s) => s.id === 'wood')!
  // the base and its tone move together (the same rule as the SVG Vector editor's)
  expect(wood).toEqual(
    recolourSwatch({ id: 'wood', color: '#A0522D', tones: { shade: '#6B3410' } }, '#2f6b57'),
  )
  const [box, lid] = group.children as [ShapeElement, GroupElement]
  // the box names wood's shade for its fill and the outline for its stroke
  expect(box.fill).toBe(wood.tones!.shade)
  expect(box.stroke).toBe('#222222')
  // the lid's gradient stops name the base and the shade; the shade's alpha stays
  const stops = ((lid.children[0] as ShapeElement).fill as GradientFill).stops
  expect(stops.map((s) => s.color)).toEqual([wood.color, `${wood.tones!.shade}80`])
  // another swatch's shapes are left alone, and it is one undo step
  expect((lid.children[1] as ShapeElement).fill).toBe('#E4786980')
  expect(editor.past.length).toBe(steps + 1)
  editor.undo()
  expect((crate().children[0] as ShapeElement).fill).toBe('#6B3410')
})

it('changing a tone recolours only what names the tone', () => {
  const id = crate().id
  editor.mapDocument((d) =>
    setAssetSwatch(findElement(d.pages[0]!, id) as GroupElement, 'wood.shade', '#000000'),
  )
  const [box, lid] = crate().children as [ShapeElement, GroupElement]
  expect(box.fill).toBe('#000000')
  const stops = ((lid.children[0] as ShapeElement).fill as GradientFill).stops
  expect(stops.map((s) => s.color)).toEqual(['#A0522D', '#00000080'])
  expect(crate().assetSwatches![0]).toMatchObject({ color: '#A0522D', tones: { shade: '#000000' } })
})

it("a colour set by hand drops the shape's swatch reference", () => {
  const box = crate().children[0] as ShapeElement
  editor.updateElements([box.id], { fill: '#123456' })
  // the fill is the user's own now; its outline still follows the outline swatch
  expect((findElement(editor.page, box.id) as ShapeElement).swatch).toEqual({ stroke: 'outline' })
  const id = crate().id
  editor.mapDocument((d) =>
    setAssetSwatch(findElement(d.pages[0]!, id) as GroupElement, 'wood.shade', '#000000'),
  )
  expect((findElement(editor.page, box.id) as ShapeElement).fill).toBe('#123456')
  editor.updateElements([box.id], { stroke: '#ff0000' })
  expect((findElement(editor.page, box.id) as ShapeElement).swatch).toBeUndefined()
})

it('every shape of a library asset names a swatch', () => {
  const named = shapes(crate()).filter((s) => s.swatch)
  expect(named).toHaveLength(shapes(crate()).length)
})
