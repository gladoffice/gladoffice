// SPDX-License-Identifier: Apache-2.0
// The timeline's edits as undoable changes (docs/spec/video.md, 3).
import { beforeEach, describe, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../utils/factory'
import type { AudioClip, ElementAnimation } from '../types'
import {
  addAudioClip,
  addCaption,
  removeAllCaptions,
  removeCaption,
  replaceCaptions,
  setCaption,
  setCaptionsStyle,
  moveScene,
  removeAudioClip,
  retimeStep,
  setAudioClip,
  setElementTimes,
  setSceneLength,
} from './ops'
import { autoSteps } from './retime'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const clip: AudioClip = {
  id: 'c1',
  track: 'music',
  src: 'applause',
  name: 'Applause',
  start: 0,
  duration: 2000,
}

beforeEach(() => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  const scene = doc.pages[0]!
  scene.elements = [
    createShape({ id: 'a', animation: fx({ delay: 100 }) }),
    createShape({ id: 'b', animation: fx({ order: 1, delay: 500 }) }),
  ]
  doc.pages.push(createPage())
  editor.loadDoc(doc)
})

const el = (id: string) => findElement(editor.page, id)!

describe('timeline edits', () => {
  it('a scene length is clamped and undoable; scenes reorder', () => {
    setSceneLength(0, 100)
    expect(editor.doc.pages[0]!.advanceAfter).toBe(500)
    editor.undo()
    expect(editor.doc.pages[0]!.advanceAfter).toBeUndefined()
    const second = editor.doc.pages[1]!.id
    moveScene(1, 0)
    expect(editor.doc.pages[0]!.id).toBe(second)
  })

  it('one drag is one undo step', () => {
    const steps = editor.past.length
    editor.beginGesture()
    // a multi-selection moves together, frame after frame
    for (const start of [100, 200, 300])
      setElementTimes([
        { id: 'a', time: { start, end: start + 1000 } },
        { id: 'b', time: { start: start + 500 } },
      ])
    editor.endGesture()
    expect(editor.past.length - steps).toBe(1)
    expect([el('a').time, el('b').time]).toEqual([{ start: 300, end: 1300 }, { start: 800 }])
    editor.undo()
    expect([el('a').time, el('b').time]).toEqual([undefined, undefined])
  })

  it('a time covering the scene is removed and a step retimes', () => {
    setElementTimes([{ id: 'a', time: { start: 0, end: 5000 } }])
    expect(el('a').time).toBeUndefined()
    retimeStep({ id: 'b', index: 0 }, { start: 50, duration: 900 })
    expect(autoSteps(editor.page).map((s) => [s.id, s.start, s.a.duration])).toEqual([
      ['b', 50, 900],
      ['a', 100, 400],
    ])
  })

  it('audio clips are added, moved, trimmed, set and removed', () => {
    expect(addAudioClip(clip)).toBe(true)
    setAudioClip('c1', { start: 1234.4, duration: 900, fadeIn: 2000, volume: 0.5, loop: true })
    expect(editor.doc.audio).toEqual([
      { ...clip, start: 1234, duration: 900, fadeIn: 900, volume: 0.5, loop: true },
    ])
    setAudioClip('c1', { volume: 1, loop: false, fadeIn: undefined })
    expect(editor.doc.audio![0]).toEqual({ ...clip, start: 1234, duration: 900 })
    removeAudioClip('c1')
    expect(editor.doc.audio).toBeUndefined()
    editor.undo()
    expect(editor.doc.audio).toHaveLength(1)
  })

  it('the caption edits are undoable, one step each', () => {
    const steps = editor.past.length
    const a = addCaption(1000, 'Hello')
    if (!('id' in a)) throw new Error('refused')
    expect(editor.doc.captions!.cues).toEqual([{ id: a.id, start: 1000, end: 3000, text: 'Hello' }])
    setCaption(a.id, { text: 'Hi', end: 2500 })
    setCaptionsStyle({ position: 'top' })
    const b = addCaption(1500)
    // inside a cue, the new one follows it
    expect('id' in b && editor.doc.captions!.cues[1]).toMatchObject({ start: 2500, end: 4500 })
    expect(editor.past.length - steps).toBe(4)
    if ('id' in b) removeCaption(b.id)
    expect(editor.doc.captions).toEqual({
      cues: [{ id: a.id, start: 1000, end: 2500, text: 'Hi' }],
      style: { position: 'top' },
    })
    replaceCaptions([{ start: 0, end: 500, text: 'One' }])
    expect(editor.doc.captions!.cues.map((c) => c.text)).toEqual(['One'])
    removeAllCaptions()
    expect(editor.doc.captions).toBeUndefined()
    editor.undo()
    expect(editor.doc.captions!.cues).toHaveLength(1)
  })
})
