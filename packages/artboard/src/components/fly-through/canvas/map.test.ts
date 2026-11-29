// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../../../types'
import type { CanvasFlyThrough } from '../../../types-fly-through'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument, createPage, createShape, createText } from '../../../utils/factory'
import { flyThroughTrack } from '../../../fly-through/track'
import { editableCanvas } from '../../../fly-through/canvas/edit'
import { canvasOf } from '../../../fly-through/slides'
import { applyGesture, mapCamera, pickedPlace, toPlane, toView } from './map'
import { onPlane } from './place'

const frame = { width: 1920, height: 1080 }
const refs = [{ id: 'a' }, { id: 'b' }]

function deck(flyThrough: CanvasFlyThrough): ArtboardDocument {
  const doc: ArtboardDocument = { ...createDocument(frame), kind: 'deck' }
  doc.pages = [
    { ...createPage(), id: 'a' },
    { ...createPage(), id: 'b' },
  ]
  doc.flyThrough = flyThrough
  return doc
}

describe('the canvas map', () => {
  it('fits the whole plane in the view and maps points both ways', () => {
    const flyThrough: CanvasFlyThrough = { kind: 'canvas' }
    const track = flyThroughTrack(flyThrough, refs, frame)
    const view = { width: 800, height: 600 }
    const cam = mapCamera(flyThrough, track, view, { zoom: 1, x: 0, y: 0 })
    // both boards (0…1920 × 0…2430 units, with a margin) fit the view
    const top = toView(cam, view, 0, 0)
    const bottom = toView(cam, view, 1920, 2430)
    expect(top.y).toBeGreaterThan(0)
    expect(bottom.y).toBeLessThan(600)
    const back = toPlane(cam, view, top.x, top.y)
    expect(back.x).toBeCloseTo(0)
    expect(back.y).toBeCloseTo(0)
  })

  it('the overview map moves, turns and scales a board in one undo step', () => {
    editor.loadDoc(deck({ kind: 'canvas' }))
    const target = {}
    const canvas = canvasOf(editableCanvas(editor.doc, target))!
    const track = flyThroughTrack(canvas, refs, frame)
    const base = pickedPlace(canvas, track, { board: 'b' })!
    expect(base).toEqual({ x: 960, y: 1890, rotation: 0, scale: 1 })
    editor.beginGesture()
    for (const g of [{ dx: 10 }, { dx: 100, dy: -50, turn: 200, scale: 1.5 }])
      editor.mapDocument((d) => applyGesture(editableCanvas(d, target)!, { board: 'b' }, base, g), {
        transient: true,
      })
    editor.endGesture()
    expect(editableCanvas(editor.documentNow, target)!.boards).toEqual({
      b: { x: 1060, y: 1840, rotation: -160, scale: 1.5 },
    })
    editor.undo()
    expect(editableCanvas(editor.documentNow, target)!.boards).toBeUndefined()
  })

  it('a decoration scales about its centre and turns', () => {
    const el = { ...createShape(), id: 'd', x: 0, y: 0, width: 100, height: 50 }
    const flyThrough: CanvasFlyThrough = { kind: 'canvas', decorations: [{ element: el }] }
    const track = flyThroughTrack(flyThrough, refs, frame)
    const base = { ...pickedPlace(flyThrough, track, { decoration: 'd' })!, width: 100, height: 50 }
    applyGesture(flyThrough, { decoration: 'd' }, base, { scale: 2, turn: 30 })
    expect(flyThrough.decorations![0]!.element).toMatchObject({
      x: -50,
      y: -25,
      width: 200,
      height: 100,
      rotation: 30,
    })
  })

  it("a slide's element moves onto the plane where it stands on its board", () => {
    const el = { ...createText(), x: 860, y: 490, width: 200, height: 100, fontSize: 20 }
    const placed = onPlane(el, { x: 5000, y: 3000, rotation: 90, scale: 2 }, frame)
    // the slide's centre is the board's centre; sizes double with the board
    expect(placed).toMatchObject({ width: 400, height: 200, rotation: 90, fontSize: 40 })
    expect(placed.x + placed.width / 2).toBeCloseTo(5000)
    expect(placed.y + placed.height / 2).toBeCloseTo(3000)
  })
})
