// SPDX-License-Identifier: Apache-2.0
// The timeline's edits as undoable changes (docs/spec/video.md, 3).
import { beforeEach, describe, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../utils/factory'
import type { AudioClip, ElementAnimation } from '../types'
import {
  addAudioClip,
  addCaption,
  addKeyframe,
  deleteKeyframe,
  editKeyframe,
  moveKeyframeTo,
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
  setMediaClip,
  setSceneLength,
  splitMedia,
  trimMedia,
} from './ops'
import { createMedia } from '../media/media'
import { placeMedia } from './media-clip'
import { videoLength } from './model'
import { autoSteps } from './retime'
import { laneKeyframes } from './keyframe-lane'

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

  it("shortening a scene fits each element's time to it in the same undo step", () => {
    setElementTimes([
      { id: 'a', time: { start: 3000, end: 5000 } },
      { id: 'b', time: { start: 1000, end: 2000 } },
    ])
    const steps = editor.past.length
    setSceneLength(0, 500)
    // a ends with the scene: it shows in its last 100 ms, not never
    expect(el('a').time).toEqual({ start: 400 })
    expect(el('b').time).toEqual({ start: 400 })
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    expect(el('a').time).toEqual({ start: 3000 })
    // a drag of the scene's edge fits from the times it started with: back to 5 s, kept
    const from = editor.page
    editor.beginGesture()
    setSceneLength(0, 500, from)
    setSceneLength(0, 5000, from)
    editor.endGesture()
    expect(el('a').time).toEqual({ start: 3000 })
    expect(el('b').time).toEqual({ start: 1000, end: 2000 })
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
    const before = autoSteps(editor.page).map((s) => [s.id, s.start, s.a.duration])
    retimeStep({ id: 'b', index: 0 }, { start: 50, duration: 900 })
    expect(autoSteps(editor.page).map((s) => [s.id, s.start, s.a.duration])).toEqual([
      ['b', 50, 900],
      ['a', 100, 400],
    ])
    // the retime is one undo step
    editor.undo()
    expect(autoSteps(editor.page).map((s) => [s.id, s.start, s.a.duration])).toEqual(before)
    expect(before).not.toContainEqual(['b', 50, 900])
  })

  it('each keyframe edit is one undo step', () => {
    const steps = editor.past.length
    const ref = addKeyframe('a', 1000)!
    expect(ref).toEqual({ id: 'a', index: 1, key: 0 })
    editKeyframe(ref, { x: 40 })
    // a drag from the scene it began with: growing the step and coming back gives it back
    const from = editor.page
    editor.beginGesture()
    const second = addKeyframe('a', 1500)!
    editor.endGesture()
    const dragFrom = editor.page
    editor.beginGesture()
    moveKeyframeTo(second, 4000, dragFrom)
    const back = moveKeyframeTo(second, 1800, dragFrom)
    editor.endGesture()
    expect(back).toEqual({ id: 'a', index: 1, key: 1 })
    expect(laneKeyframes(editor.page, 'a').map((k) => k.t)).toEqual([1000, 1800])
    deleteKeyframe(back)
    expect(editor.past.length - steps).toBe(5)
    editor.undo()
    expect(laneKeyframes(editor.page, 'a')).toHaveLength(2)
    editor.undo()
    expect(laneKeyframes(editor.page, 'a').map((k) => k.t)).toEqual([1000, 1500])
    expect(editor.page).not.toBe(from)
    deleteKeyframe({ id: 'a', index: 1, key: 1 })
    deleteKeyframe({ id: 'a', index: 1, key: 0 })
    expect(laneKeyframes(editor.page, 'a')).toEqual([])
    expect(addKeyframe('nobody', 0)).toBeNull()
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

describe('media clip edits', () => {
  const video = () => ({
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
    id: 'v',
    duration: 8000,
  })

  it('the media clip edits change the document through undoable operations', () => {
    editor.addElements([{ ...video(), time: { start: 1000, end: 4000 } }])
    const steps = editor.past.length
    setMediaClip('v', { rate: 2, muted: true, fadeIn: 300, volume: 0.5, loop: true })
    expect(el('v')).toMatchObject({
      clip: { rate: 2, muted: true, fadeIn: 300 },
      volume: 0.5,
      loop: true,
    })
    setMediaClip('v', { rate: 1, muted: undefined, fadeIn: undefined, volume: 1, loop: false })
    const v = el('v') as ReturnType<typeof video>
    expect([v.clip, v.volume, v.loop]).toEqual([undefined, undefined, undefined])
    // a trim is one step in a gesture, a split one more
    editor.beginGesture()
    trimMedia('v', 1500, false)
    trimMedia('v', 2000, false)
    editor.endGesture()
    expect(el('v')).toMatchObject({ time: { start: 2000, end: 4000 }, clip: { offset: 1000 } })
    const second = splitMedia('v', 3000)!
    expect(el(second)).toMatchObject({ time: { start: 3000, end: 4000 }, clip: { offset: 2000 } })
    expect(editor.selection).toEqual([second])
    expect(editor.past.length - steps).toBe(4)
    editor.undo()
    expect(findElement(editor.page, second)).toBeFalsy()
    expect(splitMedia('v', 2050)).toBeNull()
  })

  it('a media element added in a video takes its time when the timeline places it', () => {
    editor.placeAdded = (page, added, d) =>
      placeMedia(page, added, { playhead: 1500, total: videoLength(d) })
    try {
      editor.addElements([{ ...video(), duration: 2000 }])
      expect(el('v').time).toEqual({ start: 1500, end: 3500 })
      editor.undo()
      expect(findElement(editor.page, 'v')).toBeFalsy()
    } finally {
      editor.placeAdded = null
    }
  })
})
