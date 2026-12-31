// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A text's runs (docs/spec/image-editor.md, Tools › Text: styles on selected characters):
// the runs model, the line layout the drawing shares with the box, and a layer restyle.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { commitText, restyleText, textAt, type TextSpec } from '../src/text/commit'
import { layoutLines, type Measure } from '../src/text/layout'
import {
  applyStyle,
  diffAt,
  diffText,
  fromRuns,
  normalize,
  rangeStyle,
  replaceRange,
  runsOf,
  splitAt,
  styleAt,
  type Run,
  type RunStyle,
} from '../src/text/runs'
import type { ToolContext } from '../src/tools/context'
import { solid } from './harness'

const A: RunStyle = {
  font: 'Arial',
  size: 10,
  bold: false,
  italic: false,
  underline: false,
  color: '#000000',
}
const B: RunStyle = { ...A, size: 20, color: '#ff0000' }
const run = (text: string, style = A): Run => ({ text, style })
const texts = (runs: Run[]) => runs.map((r) => r.text)

describe('runs', () => {
  it('runs model split and merge', () => {
    expect(texts(splitAt([run('Hello')], 2, 4))).toEqual(['He', 'll', 'o'])
    // empty runs go, neighbours of one style merge
    expect(normalize([run(''), run('He'), run('llo'), run('!', B), run('?', B)])).toEqual([
      run('Hello'),
      run('!?', B),
    ])
    // a text source without runs is one run in its base style
    expect(runsOf({ value: 'Hi', font: 'Arial', size: 10, bold: false, color: '#000000' })).toEqual(
      [run('Hi')],
    )
    // back to a source: one style is no runs; several keep the first as the base
    expect(fromRuns([run('Hi')], B)).toEqual({ ...A, value: 'Hi' })
    expect(fromRuns([run('Hi'), run('!', B)], A).runs).toHaveLength(2)
    expect(diffText('Hello', 'Help!o')).toEqual({ from: 3, to: 4, text: 'p!' })
    // a letter typed after "Hel" (the caret after it at 4), a Backspace there (caret at 2)
    expect(diffAt('Hello', 'Helllo', 4)).toEqual({ from: 3, to: 3, text: 'l' })
    expect(diffAt('Hello', 'Helo', 2)).toEqual({ from: 2, to: 3, text: '' })
  })

  it('a style applied to a range changes only that range', () => {
    const out = applyStyle([run('one two three')], 4, 7, { color: '#ff0000', size: 20 })
    expect(out).toEqual([
      run('one '),
      run('two', { ...A, color: '#ff0000', size: 20 }),
      run(' three'),
    ])
    // applied back, the runs merge into one
    expect(applyStyle(out, 0, 13, { color: '#000000', size: 10 })).toEqual([run('one two three')])
  })

  it('typing inherits the caret style and a pending typing style', () => {
    const runs = [run('ab'), run('cd', B)]
    // the character before the caret; at the start the first character's
    expect(styleAt(runs, 3, A)).toEqual(B)
    expect(styleAt(runs, 2, A)).toEqual(A)
    expect(styleAt(runs, 0, B)).toEqual(A)
    expect(styleAt([], 0, B)).toEqual(B)
    expect(replaceRange(runs, 4, 4, 'e', styleAt(runs, 4, A))).toEqual([run('ab'), run('cde', B)])
    // a pending typing style (bold) on top of the caret's
    const pending = { ...styleAt(runs, 2, A), bold: true }
    expect(replaceRange(runs, 2, 2, 'X', pending)).toEqual([
      run('ab'),
      run('X', { ...A, bold: true }),
      run('cd', B),
    ])
    // replacing a range
    expect(replaceRange(runs, 1, 3, 'Z', A)).toEqual([run('aZ'), run('d', B)])
  })

  it('the range style shows mixed fields as blank', () => {
    const runs = [run('ab'), run('cd', { ...A, size: 20 })]
    expect(rangeStyle(runs, 1, 3, A)).toEqual({ ...A, size: undefined })
    expect(rangeStyle(runs, 2, 4, A)).toEqual({ ...A, size: 20 })
    // an empty range is the caret's style
    expect(rangeStyle(runs, 3, 3, A)).toEqual({ ...A, size: 20 })
  })
})

describe('line layout', () => {
  /** a font whose ascent is 0.8 and descent 0.2 of its size, each character half the size wide */
  const measure: Measure = (text, s) => ({
    width: text.length * s.size * 0.5,
    ascent: s.size * 0.8,
    descent: s.size * 0.2,
  })

  it('two sizes on one line share one baseline', () => {
    const [line, next] = layoutLines([run('ab'), run('cd\n', B), run('e')], 5, 100, measure, A)
    // the 20 px piece: half of 25 − 20 leading (2.5) plus 16 ascent above, 6.5 below
    expect(line!.baseline).toBeCloseTo(118.5)
    expect(line!.pieces.map((p) => [p.text, p.x, p.baseline])).toEqual([
      ['ab', 5, 118.5],
      ['cd', 15, 118.5],
    ])
    expect(line!.bottom).toBeCloseTo(125)
    // the next line, 10 px: 1.25 + 8 above its top
    expect(next!.top).toBeCloseTo(125)
    expect(next!.baseline).toBeCloseTo(134.25)
  })

  it("an empty line takes its newline's style", () => {
    const lines = layoutLines([run('a\n'), run('\n', B), run('b')], 0, 0, measure, A)
    expect(lines).toHaveLength(3)
    expect(lines[1]!.pieces).toEqual([])
    expect(lines[1]!.style).toEqual(B)
    expect(lines[1]!.bottom - lines[1]!.top).toBeCloseTo(25)
  })
})

describe('a text layer restyled', () => {
  afterEach(() => vi.restoreAllMocks())

  function stubText() {
    const fills: { text: string; color: string; font: string }[] = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const data = new Uint8ClampedArray(this.width * this.height * 4)
      const state: Record<string, unknown> = {}
      return new Proxy(
        {
          canvas: this,
          measureText: (text: string) => ({ width: text.length * 4 }),
          fillText: (text: string) => {
            fills.push({ text, color: String(state.fillStyle), font: String(state.font) })
            // all of the canvas, whose corner lies outside the picture, and another value each time:
            // a step keeps the tiles that changed
            data.fill(fills.length)
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(data),
          }),
        },
        {
          get: (t, k: string) => (k in t ? t[k as keyof typeof t] : (state[k] ?? (() => {}))),
          set: (_, k: string, v) => ((state[k] = v), true),
        },
      ) as unknown as CanvasRenderingContext2D
    } as never)
    return fills
  }

  it('two texts restyled in turn within a second are two undo steps and keep both changes', async () => {
    stubText()
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const ctx = { doc, t: (k: string) => k } as unknown as ToolContext
    const spec: TextSpec = {
      x: 2,
      y: 2,
      value: 'one',
      font: 'Arial',
      size: 8,
      bold: false,
      color: '#000000',
      box: { extra: {}, css: '' },
    }
    await commitText(ctx, spec)
    await commitText(ctx, { ...spec, value: 'two' })
    const [, one, two] = doc.layers
    const sizes = () => [one!, two!].map((l) => l.text!.spec.size)
    const steps = doc.history.steps.length
    vi.spyOn(performance, 'now').mockReturnValue(1e9)
    await restyleText(ctx, one!, { ...textAt(one!), size: 12 })
    await restyleText(ctx, two!, { ...textAt(two!), size: 14 })
    await restyleText(ctx, one!, { ...textAt(one!), size: 16 })
    expect(sizes()).toEqual([16, 14])
    expect(doc.history.steps.length).toBe(steps + 3)
    doc.undo()
    expect(sizes()).toEqual([12, 14])
    doc.undo()
    expect(sizes()).toEqual([12, 8])
    doc.undo()
    expect(sizes()).toEqual([8, 8])
  })

  it('a layer-level restyle is one undo step', async () => {
    const fills = stubText()
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const ctx = { doc, t: (k: string) => k } as unknown as ToolContext
    const spec: TextSpec = {
      x: 2,
      y: 2,
      value: 'one two',
      font: 'Arial',
      size: 8,
      bold: false,
      color: '#000000',
      runs: [run('one '), run('two', B)],
      box: { extra: {}, css: '' },
    }
    await commitText(ctx, spec)
    const layer = doc.layers[1]!
    const steps = doc.history.steps.length
    // a slider drag: three changes at once, one step
    const restyle = (size: number) => {
      const at = textAt(layer)
      return restyleText(ctx, layer, {
        ...at,
        size,
        runs: runsOf(at).map((r) => ({ ...r, style: { ...r.style, size } })),
      })
    }
    void restyle(12)
    void restyle(14)
    await restyle(16)
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('textStyle')
    // one copy of the layer before and after, not one a change
    expect(doc.history.steps.at(-1)!.bytes).toBe(2 * layer.pixels.data.byteLength)
    expect(runsOf(layer.text!.spec).map((r) => r.style.size)).toEqual([16, 16])
    // both runs keep their colours
    expect(fills.at(-1)).toMatchObject({ text: 'two', color: '#ff0000' })
    doc.undo()
    expect(runsOf(layer.text!.spec).map((r) => r.style.size)).toEqual([10, 20])
    doc.redo()
    expect(layer.text!.spec.size).toBe(16)
  })
})
