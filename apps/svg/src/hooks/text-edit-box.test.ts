// SPDX-License-Identifier: Apache-2.0
// The text editing box's place (docs/spec/svg-editor.md, Text: the editing box draws the text
// where the drawing shows it).
import { describe, expect, it } from 'vitest'
import type { Matrix } from '../model/geometry'
import {
  caretStops,
  measureTextEditBox,
  textEditBoxFor,
  textEditStyle,
  type TextEditBox,
} from './text-edit-box'

const at = (e: number, f: number, a = 1, b = 0, c = 0, d = 1): Matrix => ({ a, b, c, d, e, f })
const text = {
  fontFamily: 'Arial, sans-serif',
  fontSize: 20,
  fontWeight: 400,
  textAnchor: 'start' as const,
}
const view = { zoom: 2, panX: 10, panY: -5, width: 400, height: 300 }

function box(patch: Partial<TextEditBox> = {}): TextEditBox {
  return {
    matrix: at(100, 200),
    anchor: 'start',
    direction: 'ltr',
    keepsSpaces: false,
    fontSize: 20,
    letterSpacing: 4,
    wordSpacing: 1,
    font: {},
    lineTop: -18,
    lineHeight: 23,
    ...patch,
  }
}

describe('the text editing box', () => {
  it("the box's baseline starts at the text's anchor at any zoom", () => {
    const style = textEditStyle(box(), view)
    // the artboard's centre is the canvas's centre, moved by the pan; units are zoomed
    expect(style.left).toBe(10 + (100 - 200) * 2)
    expect(style.top).toBe(-5 + (200 - 150) * 2)
    expect(style.fontSize).toBe(40)
    expect(style.lineHeight).toBe(46)
    expect(style.letterSpacing).toBe(8)
    expect(style.wordSpacing).toBe(2)
    expect(style.transform).toBe('matrix(1, 0, 0, 1, 0, 0) translate(0px, -36px)')
    const half = textEditStyle(box(), { ...view, zoom: 0.5 })
    expect(half).toMatchObject({ left: 10 - 50, top: -5 + 25, fontSize: 10, lineHeight: 11.5 })
    expect(half.transform).toBe('matrix(1, 0, 0, 1, 0, 0) translate(0px, -9px)')
  })

  it('a turned and scaled text keeps its turn in the transform and its scale in the type size', () => {
    // turned a quarter, 1.5 times its size, at 200 %
    const style = textEditStyle(box({ matrix: at(100, 200, 0, 1.5, -1.5, 0) }), view)
    expect(style.fontSize).toBe(60)
    expect(style.transform).toBe('matrix(0, 1, -1, 0, 0, 0) translate(0px, -54px)')
    // a group's uneven scale: the type takes the mean scale, the transform the rest
    const uneven = textEditStyle(box({ matrix: at(0, 0, 2, 0, 0, 0.5) }), { ...view, zoom: 1 })
    expect(uneven.fontSize).toBe(20)
    expect(uneven.transform).toBe('matrix(2, 0, 0, 0.5, 0, 0) translate(0px, -18px)')
  })

  it('a new centred or end-anchored text is shifted by its share of the box, caret room aside', () => {
    expect(textEditStyle(box({ anchor: 'middle' }), view).transform).toBe(
      'matrix(1, 0, 0, 1, 0, 0) translate(calc(-50% + 1px), -36px)',
    )
    expect(textEditStyle(box({ anchor: 'end' }), view).transform).toBe(
      'matrix(1, 0, 0, 1, 0, 0) translate(calc(-100% + 2px), -36px)',
    )
  })

  it('over a drawn text the box spans the drawn run, whatever its anchor, direction or textLength', () => {
    // a right-to-left, end-anchored run drawn from -60 to 0 (its textLength or dx included)
    const style = textEditStyle(
      box({ anchor: 'end', direction: 'rtl', drawn: { left: -60, width: 60, setLength: false } }),
      view,
    )
    expect(style.width).toBe(120)
    expect(style.transform).toBe('matrix(1, 0, 0, 1, 0, 0) translate(-120px, -36px)')
  })

  it("a new text's baseline is where CSS puts it: half the leading plus the ascent", () => {
    // no canvas here: the ascent and descent are 0.8 and 0.2 em
    const made = textEditBoxFor(text, at(5, 6))
    expect(made).toMatchObject({ fontSize: 20, lineHeight: 25, anchor: 'start' })
    expect(made.drawn).toBeUndefined()
    expect(made.lineTop).toBeCloseTo(-(2.5 + 16))
    expect(made.font).toEqual({ 'font-family': 'Arial, sans-serif', 'font-weight': '400' })
  })

  describe('the caret', () => {
    /** a `<text>` drawn at 10, each character's place and the end after it */
    const drawnText = (places: number[], attributes: Record<string, string> = {}) =>
      ({
        getNumberOfChars: () => places.length - 1,
        getStartPositionOfChar: (index: number) => ({ x: places[index] }),
        getEndPositionOfChar: (index: number) => ({ x: places[index + 1] }),
        getAttribute: (name: string) => attributes[name] ?? null,
      }) as unknown as SVGTextElement

    it('repeated spaces typed in the box keep the caret on the drawn letters', () => {
      // drawn "a b": one space, none before or after
      const element = drawnText([10, 20, 25, 35])
      expect(caretStops(element, ' a  b  ', { x: 10, width: 25 })).toEqual([
        0, 0, 10, 15, 15, 25, 25, 25,
      ])
      // no-break spaces are drawn, each with its place
      const joined = drawnText([10, 20, 25, 30, 40, 45, 55])
      expect(caretStops(joined, 'A\u00a0\u00a0B  C', { x: 10, width: 45 })).toEqual([
        0, 10, 15, 20, 30, 35, 35, 45,
      ])
      // kept (`xml:space="preserve"`): each space has its place
      const kept = drawnText([10, 20, 25, 30, 40])
      expect(caretStops(kept, 'a  b', { x: 10, width: 30 })).toEqual([0, 10, 15, 20, 30])
    })

    it("line breaks in the file's text, which the box leaves out, take no caret place", () => {
      // drawn "ABC", and "a b" for a break between two letters
      const element = drawnText([10, 20, 30, 40])
      expect(caretStops(element, '\nABC\n', { x: 10, width: 30 })).toEqual([0, 10, 20, 30])
      const broken = drawnText([10, 20, 25, 35])
      expect(caretStops(broken, 'a\r\nb', { x: 10, width: 25 })).toEqual([0, 15, 25])
    })

    it('a text set to a length by spacing puts the caret between the drawn letters', () => {
      const element = drawnText([10, 73, 137, 210], { textLength: '200' })
      expect(caretStops(element, 'abc', { x: 10, width: 200 })).toEqual([0, 63, 127, 200])
    })

    it("a squeezed text's caret reaches the end of its drawn run", () => {
      // WebKit gives the places unsqueezed
      const element = drawnText([10, 40, 70], { textLength: '30' })
      expect(caretStops(element, 'ab', { x: 10, width: 30 })).toEqual([0, 15, 30])
    })

    it("right-to-left letters, and a browser without the letters' places, keep the input's caret", () => {
      expect(caretStops(drawnText([10, 20]), 'ש', { x: 10, width: 10 })).toBeUndefined()
      expect(caretStops({} as SVGTextElement, 'a', { x: 10, width: 10 })).toBeUndefined()
    })
  })

  it("a drawn text's box is measured from its drawn run and its resolved font", () => {
    const style: Record<string, string> = {
      'text-anchor': 'middle',
      'font-family': 'serif',
      'font-style': 'italic',
      'font-weight': '700',
      direction: 'rtl',
      'white-space': 'normal',
    }
    let run = { x: -25, y: -14, width: 60, height: 28 }
    const element = {
      ownerDocument: {
        defaultView: {
          getComputedStyle: () => ({
            fontSize: '24px',
            letterSpacing: '3px',
            wordSpacing: 'normal',
            getPropertyValue: (name: string) => style[name] ?? '',
          }),
        },
      },
      getAttribute: (name: string) => ({ 'xml:space': 'preserve', textLength: '60' })[name] ?? null,
      // a dominant-baseline of middle: the run sits lower; a dx of 5 moves its start
      getBBox: () => run,
    } as unknown as SVGTextElement
    const measured = measureTextEditBox(element, text, at(1, 2))
    expect(measured).toMatchObject({
      anchor: 'middle',
      direction: 'rtl',
      keepsSpaces: true,
      fontSize: 24,
      letterSpacing: 3,
      wordSpacing: 0,
      lineTop: -14,
      lineHeight: 28,
      drawn: { left: -25, width: 60, setLength: true },
    })
    expect(measured.font).toMatchObject({ 'font-family': 'serif', 'font-style': 'italic' })
    // drawn at its source x and y (Source coordinates): the box is in the text's own
    const placed = { ...text, origin: { x: 5, y: 6 } }
    expect(measureTextEditBox(element, placed, at(1, 2))).toMatchObject({
      lineTop: -20,
      drawn: { left: -30 },
    })
    // emptied: the line stays, the box takes its own width about the anchor
    run = { x: 0, y: 0, width: 0, height: 0 }
    const empty = measureTextEditBox(element, text, at(1, 2), measured)
    expect(empty).toMatchObject({ lineTop: -14, lineHeight: 28, drawn: undefined })
    // a browser that cannot measure SVG text: the box from the text's own fields
    const plain = measureTextEditBox(
      { ownerDocument: document } as unknown as SVGTextElement,
      text,
      at(1, 2),
    )
    expect(plain).toEqual(textEditBoxFor(text, at(1, 2)))
  })

  it('a browser that gives the run more room at both ends has the box on the letters', () => {
    const measure = (
      places: number[],
      run: { x: number; width: number },
      rtl = false,
      length?: number,
    ) =>
      measureTextEditBox(
        {
          ownerDocument: {
            defaultView: {
              getComputedStyle: () => ({
                fontSize: '20px',
                letterSpacing: 'normal',
                wordSpacing: 'normal',
                getPropertyValue: (name: string) => (name === 'direction' && rtl ? 'rtl' : ''),
              }),
            },
          },
          textContent: 'ab'.slice(0, places.length - 1),
          getAttribute: (name: string) =>
            name === 'textLength' && length !== undefined ? String(length) : null,
          textLength: { baseVal: { value: length ?? 0 } },
          getBBox: () => ({ y: -16, height: 21, ...run }),
          getNumberOfChars: () => places.length - 1,
          getStartPositionOfChar: (index: number) => ({ x: places[index] }),
          getEndPositionOfChar: (index: number) => ({ x: places[index + 1] }),
        } as unknown as SVGTextElement,
        text,
        at(0, 0),
      ).drawn
    // Firefox on a Mac: 2 px before the first letter and 2 px after the last
    expect(measure([0, 12, 24], { x: -2, width: 28 })).toMatchObject({
      left: 0,
      width: 24,
      stops: [0, 12, 24],
    })
    expect(measure([24, 12, 0], { x: -2, width: 28 }, true)).toMatchObject({ left: 0, width: 24 })
    // letters whose places say something else (WebKit's squeezed ones) leave the run as it is
    expect(measure([0, 30, 60], { x: 0, width: 24 })).toMatchObject({ left: 0, width: 24 })
    expect(measure([0, 30, 60], { x: 0, width: 24 }, false, 24)).toMatchObject({
      width: 24,
      stops: [0, 12, 24],
    })
    // Chromium at 10 %: a letter stretched to 80 has a run of 176.55
    expect(measure([10, 90], { x: 10, width: 176.55 }, false, 80)).toMatchObject({
      left: 10,
      width: 80,
      stops: [0, 80],
    })
  })
})
