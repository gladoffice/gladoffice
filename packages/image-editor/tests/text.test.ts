// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The text pack (docs/spec/image-editor.md, Full image editor → Text): vertical text,
// stroke and shadow, drawn when the text is committed, and the Text options that set them.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { text2 } from '../src/packs/text2'
import { commitText, editText, textAt, type TextSpec } from '../src/text/commit'
import type { ToolContext } from '../src/tools/context'
import { mountEditor, press, solid, stubBrowser } from './harness'
import { pick } from './pick'

/** one drawing call, with the canvas state it was made in */
interface Call {
  op: string
  text?: string
  /** where the call's origin lands on the picture */
  at: [number, number]
  /** where the picture's corner lies on the canvas drawn on (`setTransform`) */
  corner: [number, number]
  /** the transform's x axis: [1, 0] unturned, [0, 1] turned a quarter clockwise */
  axis: [number, number]
  state: Record<string, unknown>
}

/** a 2D context that records what is drawn (jsdom has no canvas) */
function recorder(log: Call[], canvas: HTMLCanvasElement) {
  let m = [1, 0, 0, 1, 0, 0]
  let corner: [number, number] = [0, 0]
  const stack: number[][] = []
  const state: Record<string, unknown> = {
    font: '10px sans-serif',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineJoin: 'miter',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  }
  const states: Record<string, unknown>[] = []
  const point = (x: number, y: number): [number, number] => [
    m[0]! * x + m[2]! * y + m[4]! - corner[0],
    m[1]! * x + m[3]! * y + m[5]! - corner[1],
  ]
  const record = (op: string, x: number, y: number, text?: string) =>
    log.push({
      op,
      text,
      at: point(x, y),
      corner,
      axis: [m[0]!, m[1]!],
      state: { ...state, canvas },
    })
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  const api = {
    canvas,
    setTransform: (...matrix: number[]) => {
      m = matrix
      corner = [matrix[4]!, matrix[5]!]
    },
    getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }),
    save: () => (stack.push([...m]), states.push({ ...state })),
    restore: () => ((m = stack.pop() ?? m), Object.assign(state, states.pop() ?? {})),
    translate: (x: number, y: number) =>
      (m = [
        m[0]!,
        m[1]!,
        m[2]!,
        m[3]!,
        m[0]! * x + m[2]! * y + m[4]!,
        m[1]! * x + m[3]! * y + m[5]!,
      ]),
    rotate: (a: number) => {
      const [c, s] = [Math.cos(a), Math.sin(a)]
      m = [
        m[0]! * c + m[2]! * s,
        m[1]! * c + m[3]! * s,
        m[2]! * c - m[0]! * s,
        m[3]! * c - m[1]! * s,
        m[4]!,
        m[5]!,
      ]
    },
    fillText: (text: string, x: number, y: number) => record('fill', x, y, text),
    strokeText: (text: string, x: number, y: number) => record('stroke', x, y, text),
    drawImage: (_: unknown, x: number, y: number) => record('image', x, y),
    measureText: (text: string) => ({ width: [...text].length * size() * 0.5 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
  }
  return new Proxy(api, {
    get: (target, key: string) => (key in target ? target[key as keyof typeof target] : state[key]),
    set: (_, key: string, value) => ((state[key] = value), true),
  })
}

function context(doc: PictureDoc): ToolContext {
  return { doc, t: (k: string) => k } as unknown as ToolContext
}

const spec = (value: string, extra: Record<string, unknown>): TextSpec => ({
  x: 30,
  y: 2,
  value,
  font: 'Noto Sans',
  size: 10,
  bold: false,
  color: '#ff0000',
  box: { extra, css: '' },
})

describe('text pack', () => {
  let log: Call[]
  beforeEach(() => {
    log = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return recorder(log, this) as unknown as CanvasRenderingContext2D
    } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  it('a text on a path is drawn a character at a time along it, and moves with Move', async () => {
    const doc = new PictureDoc(40, 60, solid(40, 60, [255, 255, 255, 255]))
    const anchor = (x: number, y: number) => ({ x, y, in: null, out: null, smooth: false })
    const onPath = {
      ...spec('ABC', {}),
      path: {
        path: { closed: false, anchors: [anchor(0, 10), anchor(5, 10), anchor(5, 50)] },
        offset: 0,
      },
    }
    await commitText(context(doc), onPath)
    const fills = log.filter((c) => c.op === 'fill')
    // 5 px advances (10 px × 0.5 a character): A along the top, B and C turned down the side
    expect(fills.map((c) => c.text)).toEqual(['A', 'B', 'C'])
    expect(fills[0]!.at).toEqual([0, 10])
    expect(fills[0]!.axis).toEqual([1, 0])
    expect(fills[1]!.at[0]).toBeCloseTo(5)
    expect(fills[1]!.at[1]).toBeCloseTo(10)
    expect(fills[1]!.axis[0]).toBeCloseTo(0)
    expect(fills[1]!.axis[1]).toBeCloseTo(1)
    expect(fills[2]!.at[1]).toBeCloseTo(15)
    // its source keeps the path; a move carries the path with the text
    const layer = doc.layers[1]!
    expect(layer.text!.spec.path!.path.anchors[1]).toMatchObject({ x: 5, y: 10 })
    // lettering moved by (2, 3): its box was drawn at (-2, -3), its pixels now cover from (0, 0)
    const movedLayer = { ...layer, pixels: solid(4, 4, [0, 0, 0, 255]) }
    movedLayer.text = { ...layer.text!, box: [-2, -3, 2, 1] }
    const now = textAt(movedLayer)
    expect([now.x, now.y]).toEqual([32, 5])
    expect(now.path!.path.anchors.map((a) => [a.x, a.y])).toEqual([
      [2, 13],
      [7, 13],
      [7, 53],
    ])
    expect(now.path!.offset).toBe(0)
  })

  it('vertical paragraph text wraps at the frame height into columns from the right', async () => {
    const doc = new PictureDoc(40, 60, solid(40, 60, [255, 255, 255, 255]))
    // two 10 px characters a column (25 px high); two 12.5 px columns fit in 25 px, the third not
    await commitText(context(doc), {
      ...spec('漢字漢字漢', { vertical: true }),
      frame: { width: 25, height: 25 },
    })
    const fills = log.filter((c) => c.op === 'fill')
    expect(fills.map((c) => c.text)).toEqual(['漢', '字', '漢', '字'])
    expect(fills.map((c) => c.at[0])).toEqual([23.75, 23.75, 11.25, 11.25])
    expect(fills.map((c) => c.at[1])).toEqual([7, 17, 7, 17])
  })

  it('a sideways word longer than a vertical frame is high breaks inside, as in the box', async () => {
    const doc = new PictureDoc(60, 60, solid(60, 60, [255, 255, 255, 255]))
    // 5 px a character: "ab " and three parts of at most 4 characters in 20 px columns
    await commitText(context(doc), {
      ...spec('ab abcdefghij', { vertical: true }),
      x: 60,
      frame: { width: 60, height: 20 },
    })
    expect(log.filter((c) => c.op === 'fill').map((c) => c.text)).toEqual([
      'ab ',
      'abcd',
      'efgh',
      'ij',
    ])
  })

  it('a space after a broken word takes no column of its own', async () => {
    const doc = new PictureDoc(60, 60, solid(60, 60, [255, 255, 255, 255]))
    await commitText(context(doc), {
      ...spec('abcdefgh abcd', { vertical: true }),
      x: 60,
      frame: { width: 37.5, height: 20 },
    })
    expect(log.filter((c) => c.op === 'fill').map((c) => c.text)).toEqual(['abcd', 'efgh ', 'abcd'])
  })

  it('a warped text with effects draws its lettering inside the sheet it is drawn on', async () => {
    const doc = new PictureDoc(600, 400, solid(600, 400, [255, 255, 255, 255]))
    const warp = { style: 'arc' as const, bend: 50, h: 0, v: 0 }
    await commitText(context(doc), { ...spec('Hi', { strokeWidth: 2 }), x: 500, y: 300, warp })
    const fill = log.find((c) => c.op === 'fill')!
    const { width, height } = fill.state.canvas as HTMLCanvasElement
    expect(width).toBeLessThan(100)
    const [x, y] = [fill.at[0] + fill.corner[0], fill.at[1] + fill.corner[1]]
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(width)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(height)
  })

  it('a vertical paragraph frame narrower than a column still draws its first column', async () => {
    const doc = new PictureDoc(40, 60, solid(40, 60, [255, 255, 255, 255]))
    await commitText(context(doc), {
      ...spec('漢字', { vertical: true }),
      frame: { width: 5, height: 25 },
    })
    expect(log.filter((c) => c.op === 'fill').map((c) => c.text)).toEqual(['漢', '字'])
  })

  it('lines below a paragraph frame are not drawn', async () => {
    const doc = new PictureDoc(40, 60, solid(40, 60, [255, 255, 255, 255]))
    // 5 px a character: "aa ", "bb ", "cc" in a 15 px frame; 12.5 px lines, two fit in 26 px
    await commitText(context(doc), { ...spec('aa bb cc', {}), frame: { width: 15, height: 26 } })
    const fills = log.filter((c) => c.op === 'fill')
    expect(fills.map((c) => c.text)).toEqual(['aa ', 'bb '])
    expect(fills.map((c) => c.at[0])).toEqual([30, 30])
    expect(fills[1]!.at[1]).toBeCloseTo(fills[0]!.at[1] + 12.5)
    expect(doc.layers[1]!.text!.spec.frame).toEqual({ width: 15, height: 26 })
    // with effects too (the effects drawing lays out its own lines)
    log.length = 0
    await commitText(context(doc), {
      ...spec('aa bb cc', { strokeWidth: 2 }),
      frame: { width: 15, height: 26 },
    })
    expect(log.filter((c) => c.op === 'fill').map((c) => c.text)).toEqual(['aa ', 'bb '])
  })

  it('vertical text runs top to bottom in columns from the right', async () => {
    const doc = new PictureDoc(40, 60, solid(40, 60, [255, 255, 255, 255]))
    await commitText(context(doc), spec('AB\n漢字', { vertical: true }))
    expect(doc.layers).toHaveLength(2)
    expect(doc.layers[1]!.name).toBe('AB')
    expect(doc.history.steps.at(-1)!.label).toBe('text')
    const fills = log.filter((c) => c.op === 'fill')
    // the first line is the right column (line height 1.25 × 10 px, its right edge at x = 30)
    const latin = fills.find((c) => c.text === 'AB')!
    expect(latin.at[0]).toBeCloseTo(30 - 6.25)
    expect(latin.at[1]).toBeCloseTo(2)
    // Latin letters are set sideways, turned a quarter clockwise
    expect(latin.axis[0]).toBeCloseTo(0)
    expect(latin.axis[1]).toBeCloseTo(1)
    // the second line is the next column to the left, its characters upright, one under the other
    const han = fills.filter((c) => c.text === '漢' || c.text === '字')
    expect(han.map((c) => c.text)).toEqual(['漢', '字'])
    for (const c of han) {
      expect(c.at[0]).toBeCloseTo(30 - 18.75)
      expect(c.axis).toEqual([1, 0])
    }
    expect(han[1]!.at[1]).toBeGreaterThan(han[0]!.at[1])
    expect(han[0]!.at[1]).toBeGreaterThanOrEqual(2)
    expect(han[1]!.at[1] - han[0]!.at[1]).toBeCloseTo(10)
    expect(han[0]!.at[0]).toBeLessThan(latin.at[0])
    expect(fills.every((c) => c.state.fillStyle === '#ff0000')).toBe(true)
  })

  it('text stroke and shadow are drawn with the text', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const extra = {
      strokeWidth: 4,
      strokeColor: '#ffffff',
      shadow: true,
      shadowX: 3,
      shadowY: 5,
      shadowBlur: 2,
      shadowColor: '#000000',
      shadowOpacity: 50,
    }
    await commitText(context(doc), spec('Hi', extra))
    expect(doc.layers).toHaveLength(2)
    expect(doc.history.steps.at(-1)!.label).toBe('text')
    const stroke = log.findIndex((c) => c.op === 'stroke' && c.text === 'Hi')
    const fill = log.findIndex((c) => c.op === 'fill' && c.text === 'Hi')
    // the stroke lies outside the letters: twice the width, centred on the outline, under the fill
    expect(stroke).toBeGreaterThanOrEqual(0)
    expect(fill).toBeGreaterThan(stroke)
    expect(log[stroke]!.state).toMatchObject({
      lineWidth: 8,
      strokeStyle: '#ffffff',
      lineJoin: 'round',
    })
    // on the CSS baseline: the box's top (2) + half the leading + the ascent (9.25 for 10 px)
    expect(log[stroke]!.at[0]).toBe(30)
    expect(log[stroke]!.at[1]).toBeCloseTo(11.25)
    expect(log[fill]!.state.fillStyle).toBe('#ff0000')
    // the lettering, stroke and all, is put on the layer with its shadow
    const image = log.find((c) => c.op === 'image')!
    expect(image.state).toMatchObject({
      shadowOffsetX: 3,
      shadowOffsetY: 5,
      shadowBlur: 2,
      shadowColor: 'rgba(0, 0, 0, 0.5)',
    })
    expect(image.state.canvas).not.toBe(log[fill]!.state.canvas)

    // without effects the plain text is drawn as before: no stroke, no shadow
    log.length = 0
    await commitText(context(doc), spec('Hi', { strokeWidth: 0, shadow: false }))
    expect(log.map((c) => c.op)).toEqual(['fill'])
  })

  it("a transformed text's shadow offset and blur follow its transform", async () => {
    const doc = new PictureDoc(60, 60, solid(60, 60, [255, 255, 255, 255]))
    const ctx = context(doc)
    const text = (letters: string) =>
      spec(letters, { shadow: true, shadowX: 3, shadowY: 5, shadowBlur: 2 })
    await commitText(ctx, text('Hi'))

    const layer = doc.layer
    layer.text!.transform = [0, 1, -1, 0, 30, 0]
    await editText(ctx, layer, text('Ho'))
    layer.text!.transform = [-4, 0, 0, 1, 160, 0]
    await editText(ctx, layer, text('Hu'))

    const shadows = log
      .filter((call) => call.op === 'image')
      .map(({ state }) => [state.shadowOffsetX, state.shadowOffsetY, state.shadowBlur])
    expect(shadows).toEqual([
      [3, 5, 2], // original text
      [-5, 3, 2], // quarter turn
      [-12, 5, 4], // horizontal flip and fourfold horizontal stretch
    ])
  })
})

describe('text options', () => {
  beforeEach(() => {
    stubBrowser()
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('the Text options set the orientation of the text box and the effects of the text', async () => {
    const { $ } = mountEditor({ packs: [text2] })
    await press('t')
    await waitFor(() => expect($('[data-pe-text-orientation]')).not.toBeNull())
    pick($('[data-pe-text-orientation]'), 'vertical')
    const stroke = $<HTMLInputElement>('[data-pe-text-stroke]')!
    stroke.value = '6'
    await fireEvent.input(stroke)
    expect($('[data-pe-text-shadow-x]')).toBeNull()
    await fireEvent.click($('[data-pe-text-shadow]')!)
    expect($('[data-pe-text-shadow-x]')).not.toBeNull()
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 140,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, { clientX: 190, clientY: 140, button: 0, pointerId: 1 })
    await waitFor(() => expect($('[data-pe-text]')).not.toBeNull())
    const style = $('[data-pe-text]')!.getAttribute('style')!
    expect(style).toContain('writing-mode: vertical-rl')
    expect(style).toContain('text-orientation: mixed')
    // back to horizontal: the box loses the vertical style
    pick($('[data-pe-text-orientation]'), 'horizontal')
    await waitFor(() =>
      expect($('[data-pe-text]')?.getAttribute('style') ?? '').not.toContain('vertical-rl'),
    )
  })
})
