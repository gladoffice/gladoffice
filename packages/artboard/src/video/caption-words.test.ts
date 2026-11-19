// SPDX-License-Identifier: Apache-2.0
// Word-timed captions (docs/spec/video.md, 10): the word table's rules, its fate when the cue
// moves or is trimmed, and the karaoke colours of the caption's runs.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CaptionCue, TextElement } from '../types'
import type { CaptionWord } from '../types-video'
import { createDocument } from '../utils/factory'
import type { LineMeasurer } from '../keep/fit'
import { captionLayout, replaceCues, sanitizeCaptions, setCaptionStyle, setCue } from './captions'
import { readChars, wordsProblem, wordsRead } from './caption-words'
import { writeSrt, writeVtt } from '@gladoffice/platform/subtitles'

const w = (text: string, t0: number, t1: number): CaptionWord => ({ text, t0, t1 })
const hello: CaptionCue = {
  id: 'h',
  start: 1000,
  end: 3000,
  text: 'Hello, big world!',
  words: [w('Hello', 1000, 1400), w('big', 1500, 1800), w('world', 2000, 2600)],
}
const video = (cues: CaptionCue[]): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'video',
  captions: { cues },
})
/** 10 px a character whatever the font */
const fixed: LineMeasurer = {
  lines: () => 1,
  width: (runs) => runs.reduce((n, r) => n + [...r.text].length * 10, 0),
}
const runsAt = (doc: ArtboardDocument, t: number) =>
  (captionLayout(doc, t, { width: 1920, height: 1080 }, fixed)!.element as TextElement).paragraphs?.map(
    (p) => p.runs.map((r) => [r.text, r.color]),
  )

describe('word-timed captions', () => {
  it('words must sit inside the cue, sorted and spell its text', () => {
    expect(wordsProblem(hello, hello.words!)).toBeNull()
    // Chinese: no spaces, punctuation left out of the words
    expect(
      wordsProblem({ start: 0, end: 900, text: '阳光在水滴里，' }, [
        w('阳光', 0, 300),
        w('在', 300, 400),
        w('水滴', 400, 700),
        w('里', 700, 800),
      ]),
    ).toBeNull()
    const words = hello.words!
    expect(wordsProblem(hello, [w('Hello', 900, 1400), ...words.slice(1)])).toMatch(
      /word 0 starts before the cue/,
    )
    expect(wordsProblem(hello, [...words.slice(0, 2), w('world', 2000, 3100)])).toMatch(
      /word 2 ends after the cue \(end 3000 ms\)/,
    )
    expect(wordsProblem(hello, [words[0]!, w('big', 1300, 1800), words[2]!])).toMatch(
      /word 1 starts before word 0 ends/,
    )
    expect(wordsProblem(hello, [words[0]!, w('big', 1800, 1800), words[2]!])).toMatch(
      /word 1 ends before it starts/,
    )
    expect(wordsProblem(hello, words.slice(0, 2))).toMatch(/do not spell/)
    expect(wordsProblem(hello, [])).toMatch(/at least one word/)
  })

  it('a file keeps a well-formed word table and drops a broken one with the cue kept', () => {
    const broken = { ...hello, id: 'b', start: 4000, end: 5000 }
    const read = sanitizeCaptions({ cues: [hello, broken] })!
    expect(read.cues[0]!.words).toEqual(hello.words)
    expect(read.cues[1]).toEqual({ id: 'b', start: 4000, end: 5000, text: hello.text })
  })

  it('a moved cue moves its words and a trim that leaves one outside drops them', () => {
    const doc = video([hello])
    const moved = setCue(doc, 'h', { start: 2000, end: 4000 }).captions!.cues[0]!
    expect(moved.words!.map((x) => [x.t0, x.t1])).toEqual([
      [2000, 2400],
      [2500, 2800],
      [3000, 3600],
    ])
    // a trim that keeps every word keeps them; one that cuts a word drops them
    expect(setCue(doc, 'h', { end: 2700 }).captions!.cues[0]!.words).toEqual(hello.words)
    expect(setCue(doc, 'h', { end: 2400 }).captions!.cues[0]!.words).toBeUndefined()
    // a new text without words drops them; null removes them; new words are taken
    expect(setCue(doc, 'h', { text: 'Hi' }).captions!.cues[0]!.words).toBeUndefined()
    expect(setCue(doc, 'h', { words: null }).captions!.cues[0]!.words).toBeUndefined()
    const hi = setCue(doc, 'h', { text: 'Hi', words: [w('Hi', 1000, 1200)] }).captions!.cues[0]!
    expect(hi.words).toEqual([w('Hi', 1000, 1200)])
    // a cue cut at the next one's start drops words past the cut
    const cut = replaceCues(doc, [hello, { start: 2500, end: 3500, text: 'next' }])
    expect(cut.captions!.cues[0]!.words).toBeUndefined()
  })

  it('a karaoke cue draws spoken words in the read colour and the rest in the unread colour', () => {
    expect(wordsRead(hello, 999)).toBe(0)
    expect(wordsRead(hello, 1500)).toBe(2)
    // punctuation after a spoken word takes its colour
    expect(readChars(hello, 1)).toBe('Hello,'.length)
    expect(readChars(hello, 3)).toBe('Hello,bigworld!'.length)
    const plain = video([hello])
    // without karaoke colours: one colour, no runs
    expect(runsAt(plain, 1600)).toBeUndefined()
    const doc = setCaptionStyle(plain, { readColor: '#FFD400', unreadColor: '#FFFFFF' })
    expect(runsAt(doc, 1600)).toEqual([
      [
        ['Hello, big', '#FFD400'],
        [' world!', '#FFFFFF'],
      ],
    ])
    expect(runsAt(doc, 2000)).toEqual([[['Hello, big world!', '#FFD400']]])
    // one colour given: the other is the text colour
    const half = setCaptionStyle(plain, { readColor: '#FFD400', color: '#EEEEEE' })
    expect(runsAt(half, 1000)).toEqual([
      [
        ['Hello,', '#FFD400'],
        [' big world!', '#EEEEEE'],
      ],
    ])
    // the layout does not move: the same lines and box whatever is spoken
    const a = captionLayout(doc, 1000, { width: 1920, height: 1080 }, fixed)!
    const b = captionLayout(doc, 2900, { width: 1920, height: 1080 }, fixed)!
    expect(a.box).toEqual(b.box)
    // a wrapped caption carries the count across its lines
    const narrow = captionLayout(doc, 1500, { width: 150, height: 1080 }, fixed)!
    const lines = (narrow.element.paragraphs ?? []).map((p) => p.runs.map((r) => r.color))
    expect(narrow.box.lines.length).toBeGreaterThan(1)
    expect(lines[0]).toEqual(['#FFD400'])
    expect(lines.at(-1)).toEqual(['#FFFFFF'])
    // words off (the HyperFrames export): the whole cue in its colour
    const whole = captionLayout(doc, 1500, { width: 1920, height: 1080 }, fixed, false)!
    expect(whole.element.paragraphs).toBeUndefined()
  })

  it('SRT keeps the cue text of a word-timed cue', () => {
    const { words: _w, ...bare } = hello
    expect(writeSrt([hello])).toBe(writeSrt([bare]))
    expect(writeSrt([hello])).toContain('Hello, big world!')
    expect(writeVtt([hello])).toBe(writeVtt([bare]))
  })
})
