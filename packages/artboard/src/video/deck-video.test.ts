// SPDX-License-Identifier: Apache-2.0
// A deck as a video (docs/spec/video.md, Presentations as videos).
import { describe, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import type { CanvasElement, Page } from '../types'
import { createDocument, createPage, createText } from '../utils/factory'
import { deckVideo, readingTime } from './deck-video'

const say = (text: string, y = 100) => createText({ text, x: 100, y, width: 900, height: 80 })
const slide = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage('#ffffff'),
  elements,
  ...extra,
})
const deck = (...pages: Page[]) => ({
  ...createDocument({ name: 'Talk', width: 1920, height: 1080 }),
  kind: 'deck' as const,
  pages,
})

describe('a deck as a video', () => {
  it('each shown slide is a scene as long as it takes to read', () => {
    const long = say(Array.from({ length: 30 }, (_, i) => `word${i}`).join(' '))
    const source = deck(slide([say('Hi')]), slide([say('no')], { hidden: true }), slide([long]))
    const before = structuredClone(source)
    const video = deckVideo(source)
    expect(source).toEqual(before)
    expect([video.kind, video.width]).toEqual(['video', 1920])
    expect(video.pages.map((p) => p.advanceAfter)).toEqual([3500, 9000])
  })

  it('no scene is longer than twelve seconds, and signs count without spaces', () => {
    expect(readingTime(slide([say('word '.repeat(400))]))).toBe(12_000)
    expect(readingTime(slide([say('字'.repeat(35))]))).toBe(6500)
    const mixed = say(`${'字'.repeat(8)} ${'word '.repeat(13)}`)
    expect(readingTime(slide([say('字'.repeat(6)), mixed]))).toBe(6800)
  })

  it('a still deck gets entrances and transitions; one that moves keeps its own motion', () => {
    const page = (text: string) =>
      slide([{ ...say(text), role: 'title' }, say(`${text} more`, 400)])
    const still = deckVideo(deck(page('One'), page('Two')))
    expect(effectsOf(still.pages[1]!.elements[0]!).length).toBeGreaterThan(0)
    expect(still.pages.map((p) => p.transition?.effect)).toEqual(['fade', 'push'])
    const own = {
      ...say('One'),
      animation: { effect: 'fade', trigger: 'click', order: 0, delay: 0, duration: 400 },
    }
    const moving = deckVideo(deck(slide([own as CanvasElement]), slide([say('Two')])))
    expect(effectsOf(moving.pages[0]!.elements[0]!)).toMatchObject([
      { effect: 'fade', trigger: 'auto' },
    ])
    expect(effectsOf(moving.pages[1]!.elements[0]!)).toEqual([])
    expect(moving.pages[1]!.transition).toBeUndefined()
  })

  it('a deck of hidden slides is still a video, and a very short slide a scene', () => {
    expect(deckVideo(deck(slide([say('One')], { hidden: true }))).pages).toHaveLength(1)
    const short = slide([say('One')], { advanceAfter: 300 })
    expect(deckVideo(deck(short, slide([say('Two')]))).pages).toHaveLength(2)
  })

  it('a text that comes late stays long enough to read', () => {
    const late = {
      ...say('word '.repeat(30).trim()),
      animation: { effect: 'fade', trigger: 'auto', order: 0, delay: 6000, duration: 800 },
    } as CanvasElement
    expect(deckVideo(deck(slide([late]))).pages[0]!.advanceAfter).toBeGreaterThan(14_000)
  })

  it('the notes along a timeline are kept when asked', () => {
    const timeline = {
      length: 4000,
      segments: [
        { start: 0, notes: 'First' },
        { start: 2000, notes: 'Then' },
      ],
    }
    const source = deck(slide([say('One')], { timeline }))
    expect(deckVideo(source, true).pages[0]!.notes).toBe('First\n\nThen')
    expect(JSON.stringify(deckVideo(source))).not.toContain('First')
  })

  it("keeps a slide's own time, and its notes only when asked", () => {
    const source = deck(slide([say('One')], { advanceAfter: 9000, notes: 'Breathe' }))
    expect(deckVideo(source).pages[0]).toMatchObject({ advanceAfter: 9000 })
    expect(deckVideo(source).pages[0]!.notes).toBeUndefined()
    expect(deckVideo(source, true).pages[0]!.notes).toBe('Breathe')
  })
})
