// SPDX-License-Identifier: Apache-2.0
// A video as a deck (docs/spec/video.md, Videos as presentations).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ElementAnimation, Page } from '../types'
import { createDocument, createPage, createText } from '../utils/factory'
import { videoDeck } from './video-deck'

const late: ElementAnimation = {
  effect: 'fade',
  trigger: 'auto',
  order: 0,
  delay: 0,
  duration: 400,
  at: 2500,
}
const scene = (extra: Partial<Page> = {}): Page => ({ ...createPage('#ffffff'), ...extra })
const video = (pages: Page[], extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ name: 'Film', width: 1920, height: 1080 }),
  kind: 'video',
  pages,
  ...extra,
})

describe('a video as a deck', () => {
  it('each scene is a slide on a clock of its length, with no pause point', () => {
    const source = video([scene({ advanceAfter: 8000 }), scene()])
    const before = structuredClone(source)
    const { deck, left } = videoDeck(source)
    expect(source).toEqual(before)
    expect([deck.kind, deck.width, left]).toEqual(['deck', 1920, []])
    expect(deck.id).not.toBe(source.id)
    expect(deck.pages.map((p) => p.timeline)).toEqual([
      { length: 8000, segments: [{ start: 0 }] },
      { length: 5000, segments: [{ start: 0 }] },
    ])
    expect(deck.pages.some((p) => 'advanceAfter' in p)).toBe(false)
  })

  it('times, effects, transitions, notes and hidden scenes stay', () => {
    const text = createText({ text: 'Late', time: { start: 1000, end: 4000 }, animation: late })
    const kept: Partial<Page> = {
      elements: [text],
      notes: 'Say hello',
      hidden: true,
      transition: { effect: 'fade', duration: 500 },
    }
    const paused = { length: 6000, segments: [{ start: 0 }, { start: 3000 }] }
    const { deck } = videoDeck(video([scene(kept), scene({ timeline: paused })]))
    expect(deck.pages[0]).toMatchObject(kept)
    expect(deck.pages[1]!.timeline).toEqual(paused)
  })

  it('what a deck has no place for is left out and named', () => {
    const { deck, left } = videoDeck(
      video([scene()], {
        audio: [
          {
            id: 'a',
            track: 'music',
            src: 'data:audio/mpeg;base64,',
            name: 'M',
            start: 0,
            duration: 9,
          },
        ],
        captions: { cues: [{ id: 'c', start: 0, end: 900, text: 'Hello' }] },
        film: { motionBlur: true },
      }),
    )
    expect(left).toEqual(['audio tracks', 'captions', 'film look'])
    for (const part of ['audio', 'captions', 'film']) expect(deck).not.toHaveProperty(part)
  })
})
