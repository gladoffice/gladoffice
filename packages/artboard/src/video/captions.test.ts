// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CaptionCue } from '../types'
import { createDocument, createText } from '../utils/factory'
import { textCss } from '../components/canvas/bridge'
import type { LineMeasurer } from '../keep/fit'
import {
  CUE_MIN,
  MAX_CUES,
  addCue,
  captionAt,
  captionBox,
  captionElement,
  captionStyle,
  clearCaptions,
  cueSlot,
  fitCues,
  removeCue,
  replaceCues,
  sanitizeCaptions,
  setCaptionStyle,
  setCue,
} from './captions'

const video = (cues: CaptionCue[] = []): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'video',
  ...(cues.length ? { captions: { cues } } : {}),
})
const cue = (id: string, start: number, end: number, text = id): CaptionCue => ({
  id,
  start,
  end,
  text,
})
/** 10 px a character whatever the font */
const fixed: LineMeasurer = {
  lines: () => 1,
  width: (runs) => runs.reduce((n, r) => n + [...r.text].length * 10, 0),
}

describe('captions', () => {
  it('cues stay sorted and never overlap', () => {
    const fitted = fitCues([
      cue('b', 3000, 5000),
      cue('a', 1000, 3500),
      cue('c', 4900, 4950),
      { start: 9000, end: 9100, text: 'short' },
    ])
    // a is cut at b's start; c is too short; the last grows to 200 ms and gets an id
    expect(fitted.map((c) => [c.id.length ? c.id : '?', c.start, c.end])).toEqual([
      ['a', 1000, 3000],
      ['b', 3000, 4900],
      ['c', 4900, 5100],
      [fitted[3]!.id, 9000, 9200],
    ])
    expect(fitted[3]!.id).toBeTruthy()
    // c lasted 50 ms: fitted to 200, it now runs to 5100 and b is cut at its start
    for (let i = 1; i < fitted.length; i++)
      expect(fitted[i]!.start).toBeGreaterThanOrEqual(fitted[i - 1]!.end)

    // adding at the playhead: a two-second cue, cut at the next one; inside a cue it follows it
    let doc = video([cue('a', 1000, 2000), cue('b', 3500, 5000)])
    const added = addCue(doc, 2000, 'Hello')
    if (!('doc' in added)) throw new Error('refused')
    doc = added.doc
    expect(doc.captions!.cues.map((c) => [c.start, c.end])).toEqual([
      [1000, 2000],
      [2000, 3500],
      [3500, 5000],
    ])
    expect(cueSlot(doc, 1500)).toBe('no-room')
    expect(cueSlot(doc, 4000)).toEqual({ start: 5000, end: 7000 })
    // a move stops at the neighbours and keeps the length; a trim keeps 200 ms
    const moved = setCue(doc, added.id, { start: 3000, end: 4500 })
    expect(moved.captions!.cues[1]).toMatchObject({ start: 2000, end: 3500 })
    const left = setCue(doc, 'b', { start: 0, end: 1500 })
    expect(left.captions!.cues[2]).toMatchObject({ start: 3500, end: 5000 })
    const trimmed = setCue(doc, 'b', { end: 3000 })
    expect(trimmed.captions!.cues[2]).toMatchObject({ start: 3500, end: 3500 + CUE_MIN })
    const edited = setCue(doc, 'a', { text: 'Line one\r\nLine two' })
    expect(edited.captions!.cues[0]!.text).toBe('Line one\nLine two')
    // remove, replace, clear
    expect(removeCue(doc, 'a').captions!.cues).toHaveLength(2)
    expect(removeCue(doc, 'nope')).toBe(doc)
    const replaced = replaceCues(doc, [{ start: 0, end: 1000, text: 'Only' }])
    expect(replaced.captions!.cues).toHaveLength(1)
    expect(clearCaptions(doc).captions).toBeUndefined()
    // at most 2000 cues
    const many = video(
      Array.from({ length: MAX_CUES }, (_, i) => cue(`c${i}`, i * 300, i * 300 + 250)),
    )
    expect(addCue(many, 900_000)).toEqual({ refusal: 'too-many' })
    expect(fitCues([...many.captions!.cues, cue('x', 700_000, 701_000)])).toHaveLength(MAX_CUES)
  })

  it('the caption at a time is the cue that holds it', () => {
    const doc = video([cue('a', 1000, 2000), cue('b', 2000, 3000), cue('blank', 4000, 5000, ' ')])
    expect(captionAt(doc, 999)).toBeNull()
    expect(captionAt(doc, 1000)!.id).toBe('a')
    expect(captionAt(doc, 1999)!.id).toBe('a')
    expect(captionAt(doc, 2000)!.id).toBe('b')
    expect(captionAt(doc, 3000)).toBeNull()
    expect(captionAt(doc, 4500)).toBeNull()
  })

  it('a cue is laid out centred within the safe margin and wraps', () => {
    const doc = video()
    const style = captionStyle(doc)
    expect(style).toMatchObject({
      size: 0.05,
      color: '#FFFFFF',
      background: 'plate',
      position: 'bottom',
    })
    const frame = { width: 1920, height: 1080 }
    const short = captionBox('Hello', frame, style, fixed)
    // 5 % of the short side; centred; 5 % from the bottom
    expect(short.fontSize).toBe(54)
    expect(short.lines).toEqual(['Hello'])
    expect(short.x + short.width / 2).toBeCloseTo(960, 0)
    expect(short.y + short.height).toBe(1080 - 54)
    const long = captionBox('word '.repeat(60).trim(), frame, style, fixed)
    expect(long.lines.length).toBeGreaterThan(1)
    // never wider than 90 % of the frame
    expect(long.x).toBeGreaterThanOrEqual(96)
    expect(long.x + long.width).toBeLessThanOrEqual(1920 - 96)
    for (const line of long.lines)
      expect(line.length * 10).toBeLessThanOrEqual(long.width - 2 * long.padX)
    // a word wider than the line breaks between characters; line breaks are kept
    const unbroken = captionBox('x'.repeat(300), frame, style, fixed)
    expect(unbroken.lines.join('')).toBe('x'.repeat(300))
    expect(captionBox('one\ntwo', frame, style, fixed).lines).toEqual(['one', 'two'])
    // at the top, held 5 % from the top edge; a portrait frame sizes by its width
    const top = captionBox('Hi', frame, { ...style, position: 'top' }, fixed)
    expect(top.y).toBe(54)
    expect(captionBox('Hi', { width: 1080, height: 1920 }, style, fixed).fontSize).toBe(54)
    // the element: the plate as its box colour, white text, centred
    const el = captionElement(short, frame, style)
    expect(el).toMatchObject({ align: 'center', color: '#FFFFFF', verticalAlign: 'bottom' })
    expect(el.backgroundColor).toBeTruthy()
    const outlined = captionElement(short, frame, { ...style, background: 'outline' })
    expect(outlined.backgroundColor).toBeUndefined()
    expect(outlined.strokeColor).toBe('#000000')
  })

  it('an outlined caption keeps its letters whole: the outline is drawn behind them', () => {
    const frame = { width: 1920, height: 1080 }
    const style = { ...captionStyle(video()), background: 'outline' as const }
    const el = captionElement(captionBox('你好，世界', frame, style, fixed), frame, style)
    expect(textCss(el)).toContain('paint-order:stroke')
    // a document's own outlined text keeps its look
    const own = createText({ strokeColor: '#000000', strokeWidth: 4 })
    expect(textCss(own)).not.toContain('paint-order')
  })

  it("a caption keeps the measurer's lines in the browser", () => {
    const doc = video()
    const style = captionStyle(doc)
    const frame = { width: 640, height: 360 }
    const box = captionBox('A second, longer caption line', frame, style, fixed)
    const el = captionElement(box, frame, style)
    // broken where the measurer broke them, and never again (HyperFrames' wider text)
    expect(el.text).toBe(box.lines.join('\n'))
    expect(el.wrap).toBe(false)
  })

  it('a caption style is kept in range and its defaults are left out', () => {
    let doc = setCaptionStyle(video(), { size: 0.08, color: '#FFEE00', position: 'top' })
    expect(doc.captions).toEqual({
      cues: [],
      style: { size: 0.08, color: '#FFEE00', position: 'top' },
    })
    doc = setCaptionStyle(doc, { size: 0.5, position: undefined })
    expect(doc.captions!.style).toEqual({ color: '#FFEE00' })
    expect(captionStyle({ ...doc, theme: undefined }).font).toBe('Inter')
  })

  it('a file keeps its well-formed captions only', () => {
    expect(sanitizeCaptions('x')).toBeUndefined()
    expect(sanitizeCaptions({ cues: [] })).toBeUndefined()
    const kept = sanitizeCaptions({
      cues: [
        cue('b', 2000, 3000),
        { id: 'bad', start: 'x', end: 2, text: 'no' },
        cue('a', 0, 2500),
        { id: 'c', start: 5000, end: 4000, text: 'backwards' },
      ],
      style: { size: 0.06, font: 'Inter</style>', background: 'outline', extra: 1 },
    })
    expect(kept).toEqual({
      cues: [cue('a', 0, 2000), cue('b', 2000, 3000)],
      style: { size: 0.06, background: 'outline' },
    })
  })
})

it('a cue keeps its word times, moves them with it and drops them when its text changes', () => {
  const words = [
    { t0: 100, t1: 400, text: 'Hi' },
    { t0: 500, t1: 900, text: 'there.' },
  ]
  const kept = sanitizeCaptions({ cues: [{ ...cue('a', 100, 900, 'Hi there.'), words }] })
  expect(kept!.cues[0]!.words).toEqual(words)
  // a table with a word that breaks a rule is dropped whole, the cue kept (video.md, 10)
  const broken = sanitizeCaptions({
    cues: [{ ...cue('a', 100, 900, 'Hi there.'), words: [...words, { t0: 'x', t1: 1, text: 2 }] }],
  })
  expect(broken!.cues[0]).not.toHaveProperty('words')
  // a file's cue without word times stays without them
  expect(sanitizeCaptions({ cues: [cue('b', 0, 500)] })!.cues[0]).not.toHaveProperty('words')
  const doc = video(kept!.cues)
  const moved = setCue(doc, 'a', { start: 1100, end: 1900 }).captions!.cues[0]!
  expect(moved.words!.map((w) => [w.t0, w.t1])).toEqual([
    [1100, 1400],
    [1500, 1900],
  ])
  expect(setCue(doc, 'a', { text: 'Hello' }).captions!.cues[0]).not.toHaveProperty('words')
})

it('a cue added at a taken playhead goes to the next gap of at least 200 ms', () => {
  // three + at 0: 0–2 s, 2–4 s, then 4–6 s (none is refused)
  let doc = video()
  for (let i = 0; i < 3; i++) {
    const slot = cueSlot(doc, 0, undefined, true)
    if (typeof slot === 'string') throw new Error(slot)
    const added = addCue(doc, slot.start, `#${i}`)
    if (!('doc' in added)) throw new Error('refused')
    doc = added.doc
  }
  expect(doc.captions!.cues.map((c) => [c.start, c.end])).toEqual([
    [0, 2000],
    [2000, 4000],
    [4000, 6000],
  ])
  // a gap under 200 ms is passed over
  const tight = video([cue('a', 0, 1000), cue('b', 1100, 2000), cue('c', 2500, 3000)])
  expect(cueSlot(tight, 500, undefined, true)).toEqual({ start: 2000, end: 2500 })
  // without walking on (the AI's addCaption), a taken place is still refused
  expect(cueSlot(tight, 500)).toBe('no-room')
})
