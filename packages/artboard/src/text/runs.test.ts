// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import type { TextElement } from '../types'
import {
  clearRunStyles,
  mapRunColors,
  normalizeText,
  rangeStyle,
  replaceText,
  sanitizeParagraphs,
  scaleRunSizes,
  setParagraphs,
  styleRange,
  styleWhole,
  tabChangesLevel,
  textParagraphs,
} from './runs'

const text = (t: string, extra: Partial<TextElement> = {}) =>
  createText({ text: t, fontSize: 20, color: '#111111', ...extra })

describe('text runs', () => {
  it('plain text reads as one unstyled run per line', () => {
    expect(textParagraphs(text('a\n\nb'))).toEqual([
      { runs: [{ text: 'a' }] },
      { runs: [{ text: '' }] },
      { runs: [{ text: 'b' }] },
    ])
  })

  it('runs normalise: equal neighbours merge, base-equal overrides drop, plain text has no paragraphs', () => {
    const el = text('')
    setParagraphs(el, [
      {
        runs: [
          { text: 'He', fontWeight: 700 },
          { text: 'llo', fontWeight: 700, color: '#111111' },
          { text: '', italic: true },
          { text: ' world' },
        ],
      },
    ])
    expect(el.text).toBe('Hello world')
    expect(el.paragraphs).toEqual([
      { runs: [{ text: 'Hello', fontWeight: 700 }, { text: ' world' }] },
    ])

    setParagraphs(el, [{ runs: [{ text: 'plain', color: '#111111' }] }, { runs: [] }])
    expect(el.text).toBe('plain\n')
    expect(el.paragraphs).toBeUndefined()
  })

  it('an override every run shares moves into the base', () => {
    const el = text('')
    setParagraphs(el, [
      { runs: [{ text: 'a', color: '#ff0000' }] },
      { runs: [{ text: 'b', color: '#ff0000', italic: true }] },
    ])
    expect(el.color).toBe('#ff0000')
    expect(el.paragraphs).toEqual([
      { runs: [{ text: 'a' }] },
      { runs: [{ text: 'b', italic: true }] },
    ])
  })

  it('a link or highlight every run shares stays on the runs', () => {
    const el = text('')
    setParagraphs(el, [
      { runs: [{ text: 'ab', href: 'https://example.com/', highlight: '#ffff00' }] },
    ])
    expect(el).not.toHaveProperty('href')
    expect(el).not.toHaveProperty('highlight')
    expect(el.paragraphs![0]!.runs[0]).toMatchObject({
      href: 'https://example.com/',
      highlight: '#ffff00',
    })
  })

  it('styling a selection changes only its runs', () => {
    const el = text('Hello world')
    styleRange(el, 6, 11, { fontWeight: 700, color: '#ff0000' })
    expect(el.text).toBe('Hello world')
    expect(el.paragraphs).toEqual([
      { runs: [{ text: 'Hello ' }, { text: 'world', fontWeight: 700, color: '#ff0000' }] },
    ])
    expect(el.fontWeight).toBe(400)
    // across a line break, relative to each run's own size
    const two = text('ab\ncd')
    styleRange(two, 1, 4, (s) => ({ fontSize: s.fontSize + 2 }))
    expect(two.paragraphs).toEqual([
      { runs: [{ text: 'a' }, { text: 'b', fontSize: 22 }] },
      { runs: [{ text: 'c', fontSize: 22 }, { text: 'd' }] },
    ])
  })

  it('uppercase on a selection changes only its runs', () => {
    const el = text('Hello world')
    styleRange(el, 6, 11, { textTransform: 'uppercase' })
    expect(el.paragraphs).toEqual([
      { runs: [{ text: 'Hello ' }, { text: 'world', textTransform: 'uppercase' }] },
    ])
    expect(el.textTransform).toBeUndefined()
    expect(rangeStyle(el, 6, 11).textTransform).toBe('uppercase')
    // the whole box clears the runs' own caps
    styleWhole(el, { textTransform: 'none' })
    expect(el.paragraphs).toBeUndefined()
  })

  it('styling everything through a range leaves plain text in a new base', () => {
    const el = text('Hello')
    styleRange(el, 0, 5, { italic: true })
    expect(el.italic).toBe(true)
    expect(el.paragraphs).toBeUndefined()
  })

  it("styling the whole box clears the property's run overrides", () => {
    const el = text('Hello world')
    styleRange(el, 0, 5, { color: '#ff0000', fontSize: 30 })
    styleWhole(el, { color: '#00ff00' })
    expect(el.color).toBe('#00ff00')
    expect(el.paragraphs).toEqual([{ runs: [{ text: 'Hello', fontSize: 30 }, { text: ' world' }] }])
    // a relative change keeps mixed sizes mixed
    styleWhole(el, (s) => ({ fontSize: s.fontSize + 2 }))
    expect(el.fontSize).toBe(22)
    expect(el.paragraphs?.[0].runs[0].fontSize).toBe(32)
  })

  it('reads the common style of a range', () => {
    const el = text('Hello world')
    styleRange(el, 0, 5, { fontWeight: 700 })
    expect(rangeStyle(el, 0, 5).fontWeight).toBe(700)
    expect(rangeStyle(el, 0, 8).fontWeight).toBeUndefined()
    expect(rangeStyle(el, 0, 8).color).toBe('#111111')
    // a caret reads the character before it
    expect(rangeStyle(el, 3, 3).fontWeight).toBe(700)
    expect(rangeStyle(el, 7, 7).fontWeight).toBe(400)
  })

  it('clears formatting', () => {
    const el = text('Hello world')
    styleRange(el, 0, 5, { fontWeight: 700, color: '#ff0000' })
    clearRunStyles(el, ['color'])
    expect(el.paragraphs).toEqual([
      { runs: [{ text: 'Hello', fontWeight: 700 }, { text: ' world' }] },
    ])
    clearRunStyles(el)
    expect(el.paragraphs).toBeUndefined()
    expect(el.text).toBe('Hello world')
  })

  it('scaling a text box scales run font sizes', () => {
    const el = text('Hello world')
    styleRange(el, 0, 5, { fontSize: 40 })
    scaleRunSizes(el, 0.5, 4)
    expect(el.paragraphs?.[0].runs[0].fontSize).toBe(20)
  })

  it('recolour maps run colours', () => {
    const el = text('Hello world')
    styleRange(el, 0, 5, { color: '#ff0000' })
    mapRunColors(el, (c) => (c === '#ff0000' ? '#0000ff' : c))
    expect(el.paragraphs?.[0].runs[0].color).toBe('#0000ff')
  })

  it('fills fields run by run, or falls back to plain text', () => {
    const el = text('Hi {{Name}}!')
    styleRange(el, 3, 11, { fontWeight: 700 })
    replaceText(el, (s) => s.replace('{{Name}}', 'Ada'))
    expect(el.text).toBe('Hi Ada!')
    expect(el.paragraphs?.[0].runs[1]).toEqual({ text: 'Ada', fontWeight: 700 })

    const split = text('Hi {{Name}}!')
    styleRange(split, 0, 6, { fontWeight: 700 })
    replaceText(split, (s) => s.replace('{{Name}}', 'Ada'))
    expect(split.text).toBe('Hi Ada!')
    expect(split.paragraphs).toBeUndefined()
  })

  it('runs that do not match the text are discarded', () => {
    const el = text('changed')
    el.paragraphs = [{ runs: [{ text: 'original', fontWeight: 700 }] }]
    sanitizeParagraphs(el)
    expect(el.paragraphs).toBeUndefined()
    expect(el.text).toBe('changed')
  })

  it('drops malformed overrides and unsafe values from files', () => {
    const el = text('ab')
    ;(el as { paragraphs: unknown }).paragraphs = [
      {
        runs: [
          { text: 'a', color: 'red;background:url(x)', fontSize: -3, italic: 'yes' },
          { text: 'b', fontFamily: "Inter'", fontWeight: 700 },
        ],
      },
    ]
    sanitizeParagraphs(el)
    expect(el.paragraphs).toEqual([{ runs: [{ text: 'a' }, { text: 'b', fontWeight: 700 }] }])
    const broken = text('ab')
    ;(broken as { paragraphs: unknown }).paragraphs = [{ runs: 'ab' }]
    sanitizeParagraphs(broken)
    expect(broken.paragraphs).toBeUndefined()
  })

  it('keeps the style of an empty paragraph', () => {
    const el = text('')
    setParagraphs(el, [
      { runs: [{ text: 'a', fontSize: 40 }] },
      { runs: [{ text: '', fontSize: 40 }] },
      { runs: [{ text: 'b' }] },
    ])
    expect(el.paragraphs?.[1]).toEqual({ runs: [{ text: '', fontSize: 40 }] })
    normalizeText(el)
    expect(el.text).toBe('a\n\nb')
  })
})

describe('Tab in a list (docs/spec/editors/design-editing.md, List levels with Tab)', () => {
  it("Tab changes the list level at a list paragraph's start or over whole paragraphs only", () => {
    const list = text('one\ntwo', { listStyle: 'bullet' })
    // the caret at a paragraph's start, not inside it
    expect(tabChangesLevel(list, 0, 0)).toBe(true)
    expect(tabChangesLevel(list, 4, 4)).toBe(true)
    expect(tabChangesLevel(list, 2, 2)).toBe(false)
    // whole paragraphs, not part of one
    expect(tabChangesLevel(list, 0, 7)).toBe(true)
    expect(tabChangesLevel(list, 0, 3)).toBe(true)
    expect(tabChangesLevel(list, 1, 3)).toBe(false)
    // no list: Tab keeps its own job
    expect(tabChangesLevel(text('one\ntwo'), 0, 0)).toBe(false)
    // a paragraph's own marker (an import) makes it a list paragraph
    const own = text('', {
      paragraphs: [
        { runs: [{ text: 'a' }], marker: { text: '•', x: 0, indent: 24, width: 10, height: 20 } },
        { runs: [{ text: 'b' }] },
      ],
    })
    expect(tabChangesLevel(own, 0, 0)).toBe(true)
    expect(tabChangesLevel(own, 2, 2)).toBe(false)
  })
})
