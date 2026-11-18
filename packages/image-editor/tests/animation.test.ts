// SPDX-License-Identifier: Apache-2.0
// The animation model (docs/spec/image-editor.md, Full picture editor → Animation): the
// Frames group, the canvas view, the frames as saved and each step's undo.
import { describe, expect, it } from 'vitest'
import { PictureDoc } from '../src/doc'
import {
  addFrame,
  deleteFrames,
  delayOf,
  flattenFrames,
  frameOfLayer,
  framePictures,
  framesGroup,
  framesOf,
  frameView,
  makeAnimation,
  moveFrame,
  reorderFrames,
  setFrameDelay,
  setLoop,
} from '../src/animation/frames'
import { composite } from '../src/layers/composite'
import { at, solid } from './harness'

/** a 4 × 4 picture of three opaque frames: red, green, blue */
function threeFrames(): PictureDoc {
  const doc = new PictureDoc(4, 4, solid(4, 4, [255, 0, 0, 255]), '1')
  doc.addLayer(solid(4, 4, [0, 255, 0, 255]), '2')
  doc.addLayer(solid(4, 4, [0, 0, 255, 255]), '3')
  doc.history.clear()
  return doc
}

const names = (doc: PictureDoc) => framesOf(doc.layers).map((l) => l.name)

describe('animation model', () => {
  it('Make animation puts the top-level layers into a Frames group in one undo step', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const group = framesGroup(doc.layers)!
    expect(group.kind).toBe('group')
    expect(group.anim).toEqual({ loop: 0 })
    expect(group.folded).toBe(true)
    expect(names(doc)).toEqual(['1', '2', '3'])
    expect(doc.history.steps.length).toBe(1)
    doc.undo()
    expect(framesGroup(doc.layers)).toBeUndefined()
    expect(doc.layers.map((l) => l.parent)).toEqual([undefined, undefined, undefined])
    doc.redo()
    expect(names(doc)).toEqual(['1', '2', '3'])
  })

  it('the canvas shows the shared layers and the current frame only', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const frames = framesOf(doc.layers)
    const view = frameView(doc.layers, frames[0])
    const pic = composite(view, 4, 4)
    expect(at(pic, 1, 1)).toEqual([255, 0, 0, 255])
    // the document's own flags are untouched
    expect(frames.every((f) => f.visible)).toBe(true)
    expect(frameOfLayer(doc.layers, frames[1])).toBe(frames[1])
  })

  it('a layer outside the Frames group appears in every frame of the GIF', () => {
    const doc = new PictureDoc(4, 4, solid(4, 4, [0, 0, 0, 0]), '1')
    // two frames with a transparent right half, and a shared white background below them
    const left = (rgba: number[]) => {
      const p = solid(4, 4, rgba)
      for (let y = 0; y < 4; y++) for (let x = 2; x < 4; x++) p.data.fill(0, (y * 4 + x) * 4, (y * 4 + x) * 4 + 4)
      return p
    }
    doc.layers[0]!.pixels = left([255, 0, 0, 255])
    doc.addLayer(left([0, 255, 0, 255]), '2')
    makeAnimation(doc)
    const bg = doc.addLayer(solid(4, 4, [255, 255, 255, 255]), 'bg', 'newLayer', 0)
    void bg
    const shots = framePictures(doc.layers, (layers) => composite(layers, 4, 4))
    expect(shots.length).toBe(2)
    for (const shot of shots) expect(at(shot.pixels, 3, 0)).toEqual([255, 255, 255, 255])
    expect(at(shots[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(shots[1]!.pixels, 0, 0)).toEqual([0, 255, 0, 255])
  })

  it('a hidden frame is skipped in the saved file', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const frames = framesOf(doc.layers)
    doc.setLayer(doc.layers.indexOf(frames[1]!), { visible: false })
    const shots = framePictures(doc.layers, (layers) => composite(layers, 4, 4))
    expect(shots.map((s) => at(s.pixels, 0, 0))).toEqual([
      [255, 0, 0, 255],
      [0, 0, 255, 255],
    ])
  })

  it('set delay for the selected frames is one undo step', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const frames = framesOf(doc.layers)
    const steps = doc.history.steps.length
    setFrameDelay(doc, [frames[0]!, frames[2]!], 250)
    expect(frames.map(delayOf)).toEqual([250, 100, 250])
    expect(doc.history.steps.length).toBe(steps + 1)
    doc.undo()
    expect(frames.map(delayOf)).toEqual([100, 100, 100])
    // kept within 10 ms to 60 s
    setFrameDelay(doc, [frames[1]!], 1)
    expect(delayOf(frames[1]!)).toBe(10)
  })

  it('reorder frames and undo restores the order', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const [a, b, c] = framesOf(doc.layers)
    reorderFrames(doc, [c!, a!, b!])
    expect(names(doc)).toEqual(['3', '1', '2'])
    // the group stays right above its frames
    expect(doc.layers.indexOf(framesGroup(doc.layers)!)).toBe(3)
    doc.undo()
    expect(names(doc)).toEqual(['1', '2', '3'])
    moveFrame(doc, 0, 2)
    expect(names(doc)).toEqual(['2', '3', '1'])
    expect(() => reorderFrames(doc, [a!])).toThrow()
  })

  it('add frame duplicates the current frame with its delay', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const frames = framesOf(doc.layers)
    setFrameDelay(doc, [frames[0]!], 300)
    const copy = addFrame(doc, frames[0]!)!
    expect(framesOf(doc.layers).indexOf(copy)).toBe(1)
    expect(copy.delay).toBe(300)
    expect(copy.pixels).not.toBe(frames[0]!.pixels)
    expect(doc.layers[doc.active]).toBe(copy)
    doc.undo()
    expect(framesOf(doc.layers).length).toBe(3)
  })

  it('delete frame keeps the last frame', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    const frames = framesOf(doc.layers)
    deleteFrames(doc, [frames[0]!, frames[1]!])
    expect(names(doc)).toEqual(['3'])
    deleteFrames(doc, framesOf(doc.layers))
    expect(names(doc)).toEqual(['3'])
    doc.undo()
    expect(names(doc)).toEqual(['1', '2', '3'])
  })

  it('loop and times set the plays', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    setLoop(doc, 1)
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 1 })
    setLoop(doc, 500)
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 100 })
    doc.undo()
    doc.undo()
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 0 })
  })

  it('flatten frames to layers dissolves the group in one undo step', () => {
    const doc = threeFrames()
    makeAnimation(doc)
    setFrameDelay(doc, framesOf(doc.layers), 70)
    flattenFrames(doc)
    expect(framesGroup(doc.layers)).toBeUndefined()
    expect(doc.layers.map((l) => [l.name, l.parent, l.delay])).toEqual([
      ['1', undefined, 70],
      ['2', undefined, 70],
      ['3', undefined, 70],
    ])
    doc.undo()
    expect(names(doc)).toEqual(['1', '2', '3'])
  })
})
