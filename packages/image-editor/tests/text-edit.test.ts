// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Text stays editable (docs/spec/image-editor.md, Tools › Text stays editable; owner decision
// 2026-11-14, #32): a text layer keeps its source, the Text tool opens it again, and editing
// redraws the layer in one undo step.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { commitTransform, layerAt, startTransform } from '../src/editor/transform'
import type { EditorState } from '../src/editor/state.svelte'
import { textFromPsd } from '../src/formats/psd-text'
import { en as late } from '../src/late/locales/en'
import {
  commitText,
  editText,
  restyleText,
  rewarpText,
  textAt,
  textBoxOf,
  type TextSpec,
} from '../src/text/commit'
import { flipH, rotate, scale, transformPixels, type Quad } from '../src/transform'
import type { ToolContext } from '../src/tools/context'
import { railWells, wellColor } from './color-field'
import { boxes, found, mountEditor, press, solid, stubBrowser } from './harness'
import { pick } from './pick'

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
const alpha = (doc: PictureDoc, i: number, x: number, y: number) =>
  doc.layers[i]!.pixels.data[(y * doc.width + x) * 4 + 3]

describe('text layers', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  it('a committed text keeps its source on its layer', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    expect(layer.name).toBe('Hi')
    expect(layer.text!.spec).toMatchObject({
      value: 'Hi',
      x: 2,
      y: 2,
      size: 4,
      bold: true,
      color: '#ff0000',
    })
    // the box its lettering covers: two 4 px cells
    expect(layer.text!.box).toEqual([2, 2, 10, 6])
    expect(alpha(doc, 1, 3, 3)).toBe(255)
  })

  it('a text moved past the canvas edge is edited in place, its outside redrawn', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    // 'Hi' at [2, 2, 10, 6] moved 6 px left: half of its first cell past the edge
    const result = await applyImageOps(doc, [{ op: 'move', dx: -6 }])
    expect('failure' in result).toBe(false)
    expect(textBoxOf(layer)).toEqual([-4, 2, 4, 6])
    await editText(context(doc), layer, { ...textAt(layer), value: 'H' })
    // Pixels outside the canvas: drawn where it was, the old second cell gone
    expect(textAt(layer).x).toBe(-4)
    expect(layer.text!.box).toEqual([-4, 2, 0, 6])
    expect(layer.outside).toMatchObject({ x: -4, y: 2 })
    expect(alpha(doc, 1, 2, 3)).toBe(0)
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

  it('a warped text is drawn through its warp and keeps it when edited', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), { ...spec('Hello', 4, 10), size: 6 })
    const flat = textBoxOf(doc.layers[1]!)
    const warp = { style: 'arc' as const, bend: 100, h: 0, v: 0 }
    await commitText(context(doc), { ...spec('Hello', 4, 10), size: 6, warp })
    const layer = doc.layers[2]!
    const arched = textBoxOf(layer)
    // Arc: the middle lifted by half the lettering's height, its ends where they were
    expect(arched[1]).toBeLessThan(flat[1])
    expect([arched[0], arched[2]]).toEqual([flat[0], flat[2]])
    expect(layer.text!.spec.warp).toEqual(warp)
    // editing keeps the warp (the box shows the text unwarped; the commit warps it again)
    expect(textAt(layer).warp).toEqual(warp)
    await editText(context(doc), layer, { ...textAt(layer), value: 'Hellos' })
    expect(layer.text!.spec.warp).toEqual(warp)
    expect(textBoxOf(layer)[1]).toBeLessThan(flat[1])
  })

  it('a turned text is warped along its own axes, as Photoshop does', async () => {
    const drawn = async (turned: boolean) => {
      const doc = new PictureDoc(60, 60, solid(60, 60, [255, 255, 255, 255]))
      await commitText(context(doc), { ...spec('Hello', 12, 24), size: 6 })
      const layer = doc.layers[1]!
      // a quarter clockwise about the picture's middle
      if (turned) layer.text!.transform = [0, 1, -1, 0, 60, 0]
      await rewarpText(doc, layer, { style: 'arc', bend: 100, h: 0, v: 0 })
      return (x: number, y: number) => alpha(doc, 1, x, y) > 127
    }
    const [level, turned] = [await drawn(false), await drawn(true)]
    let inked = 0
    let differ = 0
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        if (level(x, y)) inked++
        if (level(x, y) !== turned(59 - y, x)) differ++
      }
    expect(inked).toBeGreaterThan(150)
    expect(differ).toBeLessThan(5)
  })

  it('a warped text partly off the canvas keeps its envelope', async () => {
    const warp = { style: 'arc' as const, bend: 100, h: 0, v: 0 }
    const at = async (x: number) => {
      const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
      await commitText(context(doc), { ...spec('Hello', x, 12), size: 6, warp })
      return (px: number, py: number) => alpha(doc, 1, px, py)
    }
    const [whole, cut] = [await at(4), await at(-10)]
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 26; x++) expect(cut(x, y), `${x}, ${y}`).toBe(whole(x + 14, y))
  })

  it('a moved text reopens where it is now', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    const layer = doc.layers[1]!
    // moved 5 px right and 3 px down (as Move does: the pixels only, the text kept)
    const edit = doc.begin('move', layer, true)!
    edit.touchAll()
    const p = layer.pixels
    const copy = new Uint8ClampedArray(p.data)
    p.data.fill(0)
    for (let y = 0; y + 3 < 30; y++)
      for (let x = 0; x + 5 < 40; x++)
        p.data.set(
          copy.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4),
          ((y + 3) * 40 + x + 5) * 4,
        )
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

describe('a text keeps a transform', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  /** 'Hi' at (2, 2) in 4 px cells: its lettering covers [2, 2, 10, 6] of the 40 × 30 picture */
  async function withText() {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await commitText(context(doc), spec('Hi'))
    return { doc, layer: doc.layers[1]! }
  }
  /** the Move tool's free transform of the active layer's content box onto `change(box)`, applied */
  async function transform(doc: PictureDoc, change: (q: Quad) => Quad) {
    const ed = { doc, pixel: { snap: false } } as unknown as EditorState
    const frame = startTransform(ed)!
    frame.quad = change(frame.quad)
    transformPixels(frame.layer.pixels, frame.mask, frame.box, frame.quad)
    commitTransform(ed)
    // the text drawn again from its source, crisp
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const near = (t: number[] | undefined) => t?.map((v) => Math.round(v * 1000) / 1000 + 0)

  it('a scaled, turned or flipped text stays a text layer with its transform', async () => {
    const { doc, layer } = await withText()
    const steps = doc.history.steps.length
    // scaled twice about its top-left corner
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('freeTransform')
    expect(layer.text!.spec.value).toBe('Hi')
    expect(near(layer.text!.transform)).toEqual([2, 0, 0, 2, -2, -2])
    // drawn again from its source through the transform: two 8 px cells
    expect(layer.text!.box).toEqual([2, 2, 18, 10])
    expect(alpha(doc, 1, 17, 9)).toBe(255)
    // flipped about its own centre, then turned a quarter: still a text, the transforms composed
    await transform(doc, flipH)
    expect(near(layer.text!.transform)).toEqual([-2, 0, 0, 2, 22, -2])
    await transform(doc, (q) => rotate(q, 90))
    expect(layer.text!.transform).toBeDefined()
    expect(near(layer.text!.transform!.slice(0, 4))).toEqual([0, -2, -2, 0])
    expect(doc.history.steps.length).toBe(steps + 3)
  })

  it("undo of a text's transform brings back its old source", async () => {
    const { doc, layer } = await withText()
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    doc.undo()
    expect(layer.text!.transform).toBeUndefined()
    expect(layer.text!.box).toEqual([2, 2, 10, 6])
    expect(alpha(doc, 1, 17, 9)).toBe(0)
    expect(alpha(doc, 1, 3, 3)).toBe(255)
    doc.redo()
    expect(near(layer.text!.transform)).toEqual([2, 0, 0, 2, -2, -2])
    expect(alpha(doc, 1, 17, 9)).toBe(255)
  })

  it('a distorted text is rasterized in its step', async () => {
    const { doc, layer } = await withText()
    // one corner dragged alone (Ctrl/⌘): a warp, not an affine map
    await transform(doc, (q) => [q[0], q[1], [q[2][0] + 6, q[2][1] + 4], q[3]])
    expect(doc.history.steps.at(-1)!.label).toBe('freeTransform')
    expect(layer.text).toBeUndefined()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hi')
  })

  it('every drawing of a text applies its transform', async () => {
    const { doc, layer } = await withText()
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    // Edit text and a restyle draw through the transform
    await editText(context(doc), layer, { ...textAt(layer), value: 'Hey' })
    expect(layer.text!.box).toEqual([2, 2, 26, 10])
    expect(near(layer.text!.transform)).toEqual([2, 0, 0, 2, -2, -2])
    await restyleText(context(doc), layer, { ...textAt(layer), size: 2 })
    expect(layer.text!.box).toEqual([2, 2, 14, 6])
  })

  it('editing a transformed text keeps its transform and place', async () => {
    const { doc, layer } = await withText()
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    // then moved 5 px right and 3 down by the Move tool
    await transform(doc, (q) => q.map(([x, y]) => [x + 5, y + 3]) as Quad)
    expect(textBoxOf(layer)).toEqual([7, 5, 23, 13])
    const at = textAt(layer)
    // the place stays the text's own; the move is in its transform
    expect(at).toMatchObject({ x: 2, y: 2 })
    await editText(context(doc), layer, { ...at, value: 'Ho' })
    expect(layer.text!.box).toEqual([7, 5, 23, 13])
    expect(near(layer.text!.transform)).toEqual([2, 0, 0, 2, 3, 1])
    expect(alpha(doc, 1, 3, 3)).toBe(0)
  })

  it('a transformed text is picked by its lettering', async () => {
    const { doc, layer } = await withText()
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    // outside the box it had before, inside its drawn lettering
    expect(textBoxOf(layer)).toEqual([2, 2, 18, 10])
    expect(layerAt(doc, 16, 8)).toBe(1)
    expect(layerAt(doc, 20, 8)).toBe(0)
  })

  const raw = { text: 'Hi', style: { tracking: 200 } }
  /** 'Hi' as a type layer opened from a PSD, its letters blue: drawn here they are red */
  async function withPhotoshopText() {
    const { doc, layer } = await withText()
    layer.psdKept = { fillOpacity: 0.5, text: raw }
    const { data } = layer.pixels
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) data.set([0, 0, 255], i)
    const color = () => [...data.subarray((3 * 40 + 3) * 4, (3 * 40 + 3) * 4 + 3)]
    return { doc, layer, color }
  }

  it('a scaled Photoshop text keeps its letters as they were drawn', async () => {
    const { doc, layer, color } = await withPhotoshopText()
    await transform(doc, (q) => scale(q, 2, 2, [2, 2]))
    expect(near(layer.text!.transform)).toEqual([2, 0, 0, 2, -2, -2])
    expect(layer.text!.box).toEqual([2, 2, 18, 10])
    expect(color()).toEqual([0, 0, 255])
    // one whose settings show nothing is drawn again, crisp
    layer.psdKept = { text: { text: 'Hi', style: { tracking: 0, leading: 5, autoLeading: true } } }
    await transform(doc, (q) => scale(q, 0.5, 0.5, [2, 2]))
    expect(color()).toEqual([255, 0, 0])
  })

  it('a Photoshop text opened and closed as it was changes nothing', async () => {
    const { doc, layer, color } = await withPhotoshopText()
    const steps = doc.history.steps.length
    expect(await editText(context(doc), layer, textAt(layer))).toBe(false)
    expect(doc.history.steps.length).toBe(steps)
    expect(color()).toEqual([0, 0, 255])
  })

  it('a Photoshop text drawn again loses its settings, which is told once, and undo brings them back', async () => {
    const { doc, layer, color } = await withPhotoshopText()
    const ctx = context(doc)
    expect(await editText(ctx, layer, { ...textAt(layer), value: 'Ho' })).toBe(true)
    expect(layer.psdKept).toEqual({ fillOpacity: 0.5 })
    expect(color()).toEqual([255, 0, 0])
    expect(await editText(ctx, layer, { ...textAt(layer), value: 'Ha' })).toBe(false)
    doc.undo()
    doc.undo()
    expect(layer.psdKept).toEqual({ fillOpacity: 0.5, text: raw })
    expect(color()).toEqual([0, 0, 255])
    doc.redo()
    expect(layer.psdKept).toEqual({ fillOpacity: 0.5 })
    doc.undo()
    expect(await restyleText(ctx, layer, { ...textAt(layer), size: 5 })).toBe(true)
    doc.undo()
    expect(await rewarpText(doc, layer, { style: 'arc', bend: 50, h: 0, v: 0 })).toBe(true)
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
  function withText(transformed = false) {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const layer = doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Hello', 'text')
    layer.text = {
      spec: { ...spec('Hello', 10, 10), size: 16, font: 'Georgia', color: '#00ff00' },
      box: [10, 10, 30, 20],
    }
    if (transformed) layer.text.transform = [-1, 0, 0, 1, 40, 0]
    return { doc, $: mountEditor({ doc }).$, layer }
  }
  /** a click on the 40 × 30 picture at 100 % (its top-left corner at (180, 135)) */
  const click = async (canvas: Element, x: number, y: number) => {
    const at = { clientX: 180 + x, clientY: 135 + y, button: 0, pointerId: 1 }
    await fireEvent.pointerDown(canvas, { ...at, buttons: 1 })
    // the box opens on release: a drag would draw a paragraph frame
    await fireEvent.pointerUp(canvas, at)
  }

  it("the Text options' Warp text dialog warps the active text layer, and None takes it off", async () => {
    const { $, layer, doc } = withText()
    await press('t')
    await fireEvent.click(await found($, '[data-pe-warp-text]', 10_000))
    await found($, '[data-pe-warp-text-dialog]', 10_000)
    pick($('[data-pe-warp-style]'), 'arc')
    await waitFor(() => expect($('[data-pe-warp-bend]')).not.toBeNull())
    await fireEvent.click($('[data-pe-warp-ok]')!)
    await waitFor(() =>
      expect(layer.text!.spec.warp).toEqual({ style: 'arc', bend: 50, h: 0, v: 0 }),
    )
    expect(doc.history.steps.at(-1)!.label).toBe('textStyle')
    // opened again: it shows the warp; None removes it
    await fireEvent.click($('[data-pe-warp-text]')!)
    await found($, '[data-pe-warp-text-dialog]', 10_000)
    expect(($('[data-pe-warp-style]') as HTMLButtonElement).value).toBe('arc')
    pick($('[data-pe-warp-style]'), 'none')
    await fireEvent.click($('[data-pe-warp-ok]')!)
    await waitFor(() => expect(layer.text!.spec.warp).toBeUndefined())
  })

  it('Warp text is not offered on a text on a path', async () => {
    const { $, layer } = withText()
    layer.text!.spec.path = {
      path: {
        closed: false,
        anchors: [
          { x: 5, y: 20, in: null, out: null, smooth: false },
          { x: 35, y: 20, in: null, out: null, smooth: false },
        ],
      },
      offset: 0,
    }
    await press('t')
    await found($, '[data-pe-font]', 10_000)
    expect($('[data-pe-warp-text]')).toBeNull()
  })

  it('a click with the Text tool on a text layer reopens its text and settings', async () => {
    const { $, layer } = withText()
    await press('t')
    await click($('[data-pe-canvas]')!, 15, 15)
    const box = await found($, '[data-pe-text]', 10_000)
    expect(textOf(box)).toBe('Hello')
    expect(box.innerHTML).toContain('Georgia')
    expect(wellColor((await railWells($)).fg)).toBe('#00ff00')
    // the old lettering hides while the box is open
    expect(layer.visible).toBe(false)
  })

  it('the notice line says what an edited Photoshop text loses', async () => {
    const { doc, $, layer } = withText()
    const text = {
      text: 'Hello',
      transform: [1, 0, 0, 1, 10, 25],
      style: { font: { name: 'Georgia' }, fontSize: 16 },
      paragraphStyle: { justification: 'center' as const },
    }
    layer.psdKept = { text }
    layer.text = { ...textFromPsd(text, layer)!, box: [10, 10, 30, 20] }
    const steps = doc.history.steps.length
    await press('t')
    await click($('[data-pe-canvas]')!, 15, 15)
    let box = await found($, '[data-pe-text]', 10_000)
    // closed as it was opened: no step, nothing to say
    await fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(layer.visible).toBe(true))
    await click($('[data-pe-canvas]')!, 15, 15)
    box = await found($, '[data-pe-text]', 10_000)
    expect(doc.history.steps.length).toBe(steps)
    expect($('.pe-notice')!.textContent).toBe('')
    box.textContent = 'Hello!'
    await fireEvent.input(box)
    await fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe(late.lossTextSettings))
    expect(layer.text!.spec.value).toContain('!')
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

  it('the box of a transformed text opens transformed', async () => {
    // flipped about x = 20: its lettering still covers [10, 10, 30, 20]
    const { $ } = withText(true)
    await press('t')
    await click($('[data-pe-canvas]')!, 15, 15)
    const box = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-text]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(textOf(box)).toBe('Hello')
    // its place (10, 10) through the transform is (30, 10); the box flips about it
    expect(box.style.left).toBe('210px')
    expect(box.style.top).toBe('145px')
    expect(box.style.transformOrigin).toBe('0 0')
    expect(box.style.transform).toBe('matrix(-1,0,0,1,0,0)')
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
    for (let y = 10; y < 20; y++)
      for (let x = 10; x < 20; x++) pixels.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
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
    const { edit, $ } = mountEditor({ doc })
    await press('b')
    const steps = doc.history.steps.length
    await drag($('[data-pe-canvas]')!, [12, 12], [14, 12])
    const question = await found($, '[data-pe-rasterize-question]', 3000)
    expect(question.textContent).toContain(
      'This text layer must be rasterized before proceeding. Its text will no longer be editable.',
    )
    expect(doc.history.steps.length).toBe(steps)
    await fireEvent.click(question.querySelector('[data-pe-question-primary]')!)
    await waitFor(() => expect($('[data-pe-rasterize-question]')).toBeNull())
    expect(doc.history.steps.at(-1)!.label).toBe('rasterizeLayer')
    expect(layer.text).toBeUndefined()
    await edit(() => doc.undo())
    expect(layer.text!.spec.value).toBe('Hello')
  })

  it('a filter on a text layer rasterizes it in the same step', () => {
    const { doc, layer } = withText()
    const steps = doc.history.steps.length
    doc.edit('blur', (p) => p.data.set([0, 0, 255, 255], 0), undefined, [0, 0, 1, 1])
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(layer.text).toBeUndefined()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hello')
    doc.redo()
    expect(layer.text).toBeUndefined()
  })

  it('a move keeps a text layer', async () => {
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
    // a flip keeps it too, in its transform (a text keeps a transform)
    await fireEvent.click(await found($, '[data-pe-flip-h]', 3000))
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(doc.history.steps.at(-1)!.label).toBe('freeTransform'))
    expect(layer.text!.spec.value).toBe('Hello')
    expect(layer.text!.transform!.slice(0, 4)).toEqual([-1, 0, 0, 1])
  })
})
