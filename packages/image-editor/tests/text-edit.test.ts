// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Text stays editable (docs/spec/image-editor.md, Tools › Text stays editable; owner decision
// 2026-11-14, #32): a text layer keeps its source, the Text tool opens it again, and editing
// redraws the layer in one undo step.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { commitText, editText, textAt, type TextSpec } from '../src/text/commit'
import type { ToolContext } from '../src/tools/context'
import { found, mountEditor, press, solid, stubBrowser } from './harness'

/**
 * a 2D context that draws each text as a filled box, one size-wide cell a character, so pixels
 * show where it is; its font's ascent fills the line (1.25 em: ascent 1 em, descent 0.25 em),
 * so a line's box starts at the line's top
 */
function boxes(canvas: HTMLCanvasElement) {
  const data = new Uint8ClampedArray(canvas.width * canvas.height * 4)
  const state: Record<string, unknown> = { font: '10px sans-serif' }
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  const api = {
    canvas,
    measureText: (text: string) => ({ width: [...text].length * size(), fontBoundingBoxAscent: size(), fontBoundingBoxDescent: size() * 0.25 }),
    fillText(text: string, x: number, baseline: number) {
      const y = state.textBaseline === 'alphabetic' ? baseline - size() : baseline
      for (let yy = Math.round(y); yy < Math.round(y + size()); yy++)
        for (let xx = Math.round(x); xx < Math.round(x + [...text].length * size()); xx++)
          if (xx >= 0 && yy >= 0 && xx < canvas.width && yy < canvas.height) data.set([255, 0, 0, 255], (yy * canvas.width + xx) * 4)
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(data) }),
  }
  return new Proxy(api, {
    get: (target, key: string) => (key in target ? target[key as keyof typeof target] : (state[key] ?? (() => {}))),
    set: (_, key: string, value) => ((state[key] = value), true),
  })
}

const spec = (value: string, x = 2, y = 2): TextSpec => ({
  x,
  y,
  value,
  font: 'Noto Sans',
  size: 4,
  bold: true,
  color: '#ff0000',
  box: { extra: { strokeWidth: 0 }, css: '' },
})
/** the open box's text, without its zero-width end */
const textOf = (box: Element) => (box.textContent ?? '').replaceAll('\u200b', '')
const context = (doc: PictureDoc) => ({ doc, t: (k: string) => k }) as unknown as ToolContext
const alpha = (doc: PictureDoc, i: number, x: number, y: number) => doc.layers[i]!.pixels.data[(y * doc.width + x) * 4 + 3]

describe('text layers', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  it('a committed text keeps its source on its layer', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    expect(layer.name).toBe('Hi')
    expect(layer.text!.spec).toMatchObject({ value: 'Hi', x: 2, y: 2, size: 4, bold: true, color: '#ff0000' })
    // the box its lettering covers: two 4 px cells
    expect(layer.text!.box).toEqual([2, 2, 10, 6])
    expect(alpha(doc, 1, 3, 3)).toBe(255)
  })

  it('editing a text redraws its layer in one undo step that brings back the old text', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    const steps = doc.history.steps.length
    await editText(context(doc), layer, { ...textAt(layer), value: 'Hello' })
    expect(doc.layers).toHaveLength(2)
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('editText')
    expect(layer.name).toBe('Hello')
    expect(layer.text!.spec.value).toBe('Hello')
    expect(alpha(doc, 1, 20, 3)).toBe(255)
    doc.undo()
    expect(layer.name).toBe('Hi')
    expect(layer.text!.spec.value).toBe('Hi')
    expect(alpha(doc, 1, 20, 3)).toBe(0)
    doc.redo()
    expect(layer.text!.spec.value).toBe('Hello')
    // a name the user gave stays
    doc.setLayer(1, { name: 'Title' })
    await editText(context(doc), layer, { ...textAt(layer), value: 'Hey' })
    expect(layer.name).toBe('Title')
    // an empty text changes nothing
    const count = doc.history.steps.length
    await editText(context(doc), layer, { ...textAt(layer), value: '  ' })
    expect(doc.history.steps.length).toBe(count)
  })

  it('a moved text reopens where it is now', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    // moved 5 px right and 3 px down (as Move does: the pixels only, the text kept)
    const edit = doc.begin('move', layer, true)
    edit.touchAll()
    const p = layer.pixels
    const copy = new Uint8ClampedArray(p.data)
    p.data.fill(0)
    for (let y = 0; y + 3 < 30; y++) for (let x = 0; x + 5 < 40; x++) p.data.set(copy.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4), ((y + 3) * 40 + x + 5) * 4)
    doc.commit(edit)
    expect(textAt(layer)).toMatchObject({ x: 7, y: 5, value: 'Hi' })
    await editText(context(doc), layer, { ...textAt(layer), value: 'Ho' })
    expect(alpha(doc, 1, 8, 6)).toBe(255)
    expect(alpha(doc, 1, 3, 3)).toBe(0)
  })

  it('a duplicate of a text layer is a text layer', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    doc.duplicateLayer(1)
    expect(doc.layers[2]!.text!.spec.value).toBe('Hi')
  })
})

describe('the Text tool on a text layer', () => {
  beforeEach(() => {
    stubBrowser()
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  /** a text layer whose lettering covers [10, 10, 30, 20) of the 40 × 30 picture */
  function withText() {
    const { doc, $ } = mountEditor()
    const layer = doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Hello', 'text')
    layer.text = { spec: { ...spec('Hello', 10, 10), size: 16, font: 'Georgia', color: '#00ff00' }, box: [10, 10, 30, 20] }
    return { doc, $, layer }
  }
  /** a click on the 40 × 30 picture at 100 % (its top-left corner at (180, 135)) */
  const click = (canvas: Element, x: number, y: number) =>
    fireEvent.pointerDown(canvas, { clientX: 180 + x, clientY: 135 + y, button: 0, buttons: 1, pointerId: 1 })

  it('a click with the Text tool on a text layer reopens its text and settings', async () => {
    const { $, layer } = withText()
    await press('t')
    await click($('[data-pe-canvas]')!, 15, 15)
    const box = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-text]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(textOf(box)).toBe('Hello')
    expect(box.innerHTML).toContain('Georgia')
    expect($<HTMLInputElement>('[data-pe-foreground]')!.value).toBe('#00ff00')
    // the old lettering hides while the box is open
    expect(layer.visible).toBe(false)
  })

  it('Escape or an empty text leaves the text layer as it was', async () => {
    const { doc, $, layer } = withText()
    const steps = doc.history.steps.length
    await press('t')
    await click($('[data-pe-canvas]')!, 15, 15)
    const box = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-text]')
      expect(found).not.toBeNull()
      return found!
    })
    await fireEvent.keyDown(box, { key: 'Escape' })
    expect($('[data-pe-text]')).toBeNull()
    expect(layer.visible).toBe(true)
    expect(layer.text!.spec.value).toBe('Hello')
    expect(doc.history.steps.length).toBe(steps)
    // a click away from the lettering opens a new, empty box
    await click($('[data-pe-canvas]')!, 2, 25)
    const fresh = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-text]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(textOf(fresh)).toBe('')
    expect(layer.visible).toBe(true)
  })
})

describe('a text layer holds only its text', () => {
  beforeEach(() => {
    stubBrowser()
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  /** a text layer (active) whose lettering is a red block at 10–20 × 10–20 of the 40 × 30 picture */
  function withText() {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const pixels = solid(40, 30, [0, 0, 0, 0])
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) pixels.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
    const layer = doc.addLayer(pixels, 'Hello', 'text')
    layer.text = { spec: spec('Hello', 10, 10), box: [10, 10, 20, 20] }
    return { doc, layer }
  }
  const pt = (x: number, y: number) => ({ clientX: 180 + x, clientY: 135 + y })
  async function drag(canvas: HTMLElement, from: [number, number], to: [number, number]) {
    await fireEvent.pointerDown(canvas, { ...pt(...from), button: 0, buttons: 1, pointerId: 1 })
    await fireEvent.pointerMove(canvas, { ...pt(...to), buttons: 1, pointerId: 1 })
    await fireEvent.pointerUp(canvas, { ...pt(...to), button: 0, pointerId: 1 })
  }

  it('a pixel tool on a text layer asks to rasterize it', async () => {
    const { doc, layer } = withText()
    const { $ } = mountEditor({ doc })
    await press('b')
    const steps = doc.history.steps.length
    await drag($('[data-pe-canvas]')!, [12, 12], [14, 12])
    const question = await found($, '[data-pe-rasterize-question]', 3000)
    expect(question.textContent).toContain('This text layer must be rasterized before proceeding. Its text will no longer be editable.')
    expect(doc.history.steps.length).toBe(steps)
    await fireEvent.click(question.querySelector('[data-pe-question-primary]')!)
    await waitFor(() => expect($('[data-pe-rasterize-question]')).toBeNull())
    expect(doc.history.steps.at(-1)!.label).toBe('rasterizeLayer')
    expect(layer.text).toBeUndefined()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hello')
  })

  it("a filter or the Pen's Fill path on a text layer rasterizes it in the same step", () => {
    const { doc, layer } = withText()
    const steps = doc.history.steps.length
    doc.edit('fillPath', (p) => p.data.set([0, 0, 255, 255], 0), undefined, [0, 0, 1, 1])
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(layer.text).toBeUndefined()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hello')
    doc.redo()
    expect(layer.text).toBeUndefined()
  })

  it('a move keeps a text layer and a scale rasterizes it', async () => {
    const { doc, layer } = withText()
    const { $ } = mountEditor({ doc })
    await press('v')
    await drag($('[data-pe-canvas]')!, [15, 15], [20, 15])
    expect(doc.history.steps.at(-1)!.label).toBe('move')
    expect(layer.text!.spec.value).toBe('Hello')
    expect(textAt(layer)).toMatchObject({ x: 15, y: 10 })
    // a nudge keeps it too
    await press('ArrowDown')
    expect(layer.text!.spec.value).toBe('Hello')
    // a flip rasterizes it in the free transform's step; undo brings the text back
    await fireEvent.click(await found($, '[data-pe-flip-h]', 3000))
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(doc.history.steps.at(-1)!.label).toBe('freeTransform'))
    expect(layer.text).toBeUndefined()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hello')
  })
})
