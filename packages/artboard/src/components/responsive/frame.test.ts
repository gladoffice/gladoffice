// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import type { AutoLayout, CanvasElement, GroupElement, ShapeElement } from '../../types'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { editor, findElement } from '../../store/editorStore.svelte'
import { cornerRadiusOf, groundOf, setBorder, setCornerRadius } from './frame'
import { editGround } from './actions'

const al: AutoLayout = {
  direction: 'column',
  gap: 10,
  padding: { t: 20, r: 20, b: 20, l: 20 },
  align: 'start',
  justify: 'start',
}
const ground = (more: Partial<ShapeElement> = {}) =>
  createShape({
    id: 'bg',
    shapeId: 'rect',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    layout: { absolute: true },
    ...more,
  })
const text = () => createText({ id: 't', x: 20, y: 20, width: 360, height: 40, text: 'Hello' })
const frame = (children: CanvasElement[], more: Partial<GroupElement> = {}): GroupElement =>
  ({
    id: 'f',
    type: 'group',
    x: 100,
    y: 100,
    width: 400,
    height: 300,
    rotation: 0,
    opacity: 1,
    children,
    autoLayout: al,
    ...more,
  }) as GroupElement

describe('ground', () => {
  it('the ground is the one absolute shape or picture covering the frame behind the flow', () => {
    expect(groundOf(frame([ground(), text()]))?.id).toBe('bg')
    const pic = createImage({
      id: 'pic',
      x: 0.5,
      y: 0,
      width: 400,
      height: 299.5,
      layout: { absolute: true },
    })
    expect(groundOf(frame([pic, text()]))?.id).toBe('pic')
    // not a layout frame: no ground
    expect(groundOf(frame([ground(), text()], { autoLayout: undefined }))).toBeNull()
    // in the flow, smaller than the frame, hidden or painted over the content: no ground
    expect(groundOf(frame([ground({ layout: undefined }), text()]))).toBeNull()
    expect(groundOf(frame([ground({ width: 200 }), text()]))).toBeNull()
    expect(groundOf(frame([ground({ hidden: true }), text()]))).toBeNull()
    expect(groundOf(frame([text(), ground()]))).toBeNull()
  })

  it('no ground when none or two cover the frame', () => {
    expect(groundOf(frame([text()]))).toBeNull()
    const tint = ground({ id: 'tint' })
    expect(groundOf(frame([ground(), tint, text()]))).toBeNull()
  })

  it("a plain rounded ground's corner radius is the one it draws", () => {
    // no adjust: 12 % of the shorter side, the corners the canvas draws
    expect(cornerRadiusOf(ground({ shapeId: 'rounded-rect', width: 600, height: 100 }))).toBe(12)
    expect(
      cornerRadiusOf(
        ground({ shapeId: 'rounded-rect', width: 600, height: 100, adjust: { adj: 25000 } }),
      ),
    ).toBe(25)
  })

  it('corner radius is written as rect or rounded-rect', () => {
    const g = ground()
    expect(cornerRadiusOf(g)).toBe(0)
    setCornerRadius(g, 30)
    expect(g.shapeId).toBe('rounded-rect')
    expect(g.adjust?.adj).toBe(10000)
    expect(cornerRadiusOf(g)).toBe(30)
    setCornerRadius(g, 0)
    expect(g.shapeId).toBe('rect')
    expect(g.adjust).toBeUndefined()
    expect(cornerRadiusOf(ground({ shapeId: 'ellipse' }))).toBeNull()
    const pic = createImage({ radius: 8 })
    expect(cornerRadiusOf(pic)).toBe(8)
    setCornerRadius(pic, 12)
    expect(pic.radius).toBe(12)
    setBorder(pic, { color: '#ff0000', width: 2 })
    expect([pic.borderColor, pic.borderWidth]).toEqual(['#ff0000', 2])
  })
})

describe('editing through the frame', () => {
  beforeEach(() => {
    editor.loadDoc(createDocument({ width: 1440, height: 900 }))
  })

  it('editing the ground through the frame writes the ground in one step', () => {
    editor.addElements([frame([ground({ fill: '#ffffff' }), text()])])
    const steps = editor.past.length
    expect(
      editGround('f', (g) => {
        if (g.type === 'shape') g.fill = '#123456'
        setCornerRadius(g, 24)
        setBorder(g, { color: '#000000', width: 3 })
      }),
    ).toBe(true)
    expect(editor.past.length).toBe(steps + 1)
    const g = findElement(editor.page, 'bg') as ShapeElement
    expect([g.fill, g.shapeId, g.strokeWidth]).toEqual(['#123456', 'rounded-rect', 3])
    // the frame itself is unchanged
    expect((findElement(editor.page, 'f') as GroupElement).autoLayout).toEqual(al)
    editor.undo()
    expect((findElement(editor.page, 'bg') as ShapeElement).fill).toBe('#ffffff')
    // a frame without a clear ground: nothing written
    expect(editGround('t', () => {})).toBe(false)
  })
})
