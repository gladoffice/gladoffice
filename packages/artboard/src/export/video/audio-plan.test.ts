// SPDX-License-Identifier: Apache-2.0
// The sounds of a video export (docs/spec/video.md, 4. Sound in the preview and in the export).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { createMedia } from '../../media/media'
import { mediaSpans, planAudio } from './audio-plan'
import { planVideo } from './plan'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const WAV = 'data:audio/wav;base64,UklGRg=='

describe('planAudio', () => {
  it('the audio plan lists effect, transition, music, media and track sounds at their times', () => {
    const one: Page = { ...createPage(), transitionSound: 'chime' }
    one.elements = [
      createShape({ id: 'a', animation: fx({ sound: 'whoosh' }) }),
      createShape({
        id: 'b',
        animation: fx({ delay: 500, order: 1, sound: { name: 'Mine', src: WAV } }),
      }),
      createShape({ id: 'c', animation: fx({ trigger: 'click', order: 2, sound: 'pop' }) }),
    ]
    const music = {
      ...createMedia({ kind: 'audio', src: 'data:audio/mpeg;base64,AAAA', mimeType: 'audio/mpeg' }),
      id: 'music',
      music: { name: 'Calm' },
      loop: true,
      volume: 0.5,
      animation: fx({ effect: 'play', duration: 0 }),
    }
    const clip = {
      ...createMedia({ kind: 'video', src: 'blob:clip', mimeType: 'video/mp4', name: 'Clip' }),
      id: 'clip',
      animation: fx({ effect: 'play', duration: 0, delay: 1000, order: 3 }),
      animations: [fx({ effect: 'pause', duration: 0, delay: 1500, order: 4 })],
    }
    const two: Page = {
      ...createPage(),
      transition: { effect: 'fade', duration: 500 },
      transitionSound: 'push',
      advanceAfter: 4000,
      elements: [music, clip],
    }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'deck',
      pages: [one, two],
    }
    ;(doc as { audio?: unknown }).audio = [
      {
        id: 't',
        track: 'voice',
        src: WAV,
        name: 'Voice',
        start: 1200,
        duration: 2000,
        offset: 300,
        volume: 0.8,
        fadeIn: 100,
        fadeOut: 200,
        loop: false,
      },
    ]
    const plan = planVideo(doc, { pages: [0, 1], perPage: 5000 })
    const [p1, p2] = plan.pages
    const sounds = planAudio(doc, plan)
    const at = (role: string) => sounds.filter((s) => s.role === role)
    expect(at('transition').map((s) => [s.src, s.start])).toEqual([
      ['chime', 0],
      ['push', p2!.start],
    ])
    expect(at('effect').map((s) => [s.name, s.start])).toEqual([
      ['whoosh', 0],
      ['Mine', 500],
      ['pop', p1!.clicks[0]],
    ])
    expect(at('effect')[1]!.src).toBe(WAV)
    // the page's background music from the page's start to its end, at its volume, looping
    expect(at('music')).toEqual([
      expect.objectContaining({
        name: 'Calm',
        start: p2!.start,
        duration: p2!.duration,
        volume: 0.5,
        loop: true,
        offset: 0,
      }),
    ])
    // a video clip from its Play until its Pause, after the music's step
    expect(at('media')).toEqual([
      expect.objectContaining({
        name: 'Clip',
        start: p2!.start + 1000,
        duration: 1500,
        quiet: true,
      }),
    ])
    expect(at('track')).toEqual([
      expect.objectContaining({
        name: 'Voice',
        start: 1200,
        duration: 2000,
        offset: 300,
        volume: 0.8,
        fadeIn: 100,
        fadeOut: 200,
      }),
    ])
    // in time order
    expect(sounds.map((s) => s.start)).toEqual(
      [...sounds.map((s) => s.start)].sort((a, b) => a - b),
    )
  })

  it('a step after a scene ends makes no sound and tracks need the whole document', () => {
    const page: Page = {
      ...createPage(),
      advanceAfter: 1000,
      elements: [createShape({ animation: fx({ delay: 1000, sound: 'pop' }) })],
    }
    const other: Page = { ...createPage(), advanceAfter: 1000 }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 100, height: 100 }),
      kind: 'deck',
      pages: [page, other],
    }
    ;(doc as { audio?: unknown }).audio = [
      { id: 't', track: 'sfx', src: 'pop', name: 'Pop', start: 0, duration: 500 },
    ]
    // a video scene lasts its length exactly, whatever the engine does with the step
    const plan = planVideo(doc, { pages: [0, 1], perPage: 5000 })
    plan.pages[0]!.duration = 1000
    plan.pages[1]!.start = 1000
    expect(planAudio(doc, plan).map((s) => s.role)).toEqual(['track'])
    // one scene alone: the tracks are on the whole video's clock, so they stay out
    expect(planAudio(doc, planVideo(doc, { pages: [1], perPage: 5000 }))).toEqual([])
  })
})

describe('mediaSpans', () => {
  it('a clip plays from Play to Pause, resumes where it was, and a Stop goes back to its start', () => {
    expect(
      mediaSpans(
        [
          { at: 0, effect: 'play' },
          { at: 1000, effect: 'pause' },
          { at: 2000, effect: 'play' },
          { at: 2500, effect: 'stop' },
          { at: 3000, effect: 'play' },
        ],
        4000,
      ),
    ).toEqual([
      { from: 0, to: 1000, offset: 0 },
      { from: 2000, to: 2500, offset: 1000 },
      { from: 3000, to: 4000, offset: 0 },
    ])
    expect(mediaSpans([{ at: 5000, effect: 'play' }], 4000)).toEqual([])
  })
})
