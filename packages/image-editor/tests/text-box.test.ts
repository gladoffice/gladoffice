// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Text tool's box (docs/spec/image-editor.md, Tools › Text): it stays open while its
// options change, and the drawn text sits where the box showed it.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { cssBaseline } from '../src/text/commit'
import { text2 } from '../src/packs/text2'
import { mountEditor, press, solid, stubBrowser } from './harness'
import { pick } from './pick'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** the open box's text, without its zero-width end */
const textOf = (box: Element) => (box.textContent ?? '').replaceAll('\u200b', '')

/** the plain-text offsets [from, to) selected in the box's spans */
function select(box: HTMLElement, from: number, to: number) {
  const point = (offset: number): [Node, number] => {
    let pos = 0
    for (const span of box.querySelectorAll('span:not([data-pe-text-end])')) {
      const text = span.firstChild as Text
      if (offset <= pos + text.data.length) return [text, offset - pos]
      pos += text.data.length
    }
    return [box.querySelector('[data-pe-text-end]')!.firstChild!, 0]
  }
  box.focus()
  getSelection()!.setBaseAndExtent(...point(from), ...point(to))
  document.dispatchEvent(new Event('selectionchange'))
}
/** the box's selection as plain-text offsets */
function selected(box: HTMLElement): [number, number] {
  const sel = getSelection()!
  const offset = (node: Node, at: number) => {
    const range = document.createRange()
    range.setStart(box, 0)
    range.setEnd(node, at)
    return range.toString().replaceAll('\u200b', '').length
  }
  return [offset(sel.anchorNode!, sel.anchorOffset), offset(sel.focusNode!, sel.focusOffset)].sort(
    (a, b) => a - b,
  ) as [number, number]
}

/** a Text tool press at (190, 140), released at `to` (a click when not given) */
async function textPress(canvas: Element, to: [number, number] = [190, 140]) {
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 })
  await fireEvent.pointerDown(canvas, { ...at(190, 140), buttons: 1 })
  await fireEvent.pointerMove(canvas, { ...at(...to), buttons: 1 })
  await fireEvent.pointerUp(canvas, { ...at(...to), buttons: 0 })
}

/** the editor with the Text tool and an open box holding `value`, its "ll" selected */
async function openBox(value = 'Hello') {
  const view = mountEditor()
  const { $ } = view
  await press('t')
  await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
  await textPress($('[data-pe-canvas]')!)
  const area = await waitFor(() => {
    const found = $<HTMLElement>('[data-pe-text]')
    expect(found).not.toBeNull()
    return found!
  })
  // typed: the box's text changes, then its input event
  area.textContent = value
  area.focus()
  getSelection()!.setBaseAndExtent(area.firstChild!, value.length, area.firstChild!, value.length)
  await fireEvent.input(area)
  select(area, 2, 4)
  return { ...view, area }
}

describe('the text box', () => {
  it('a press on an options-bar control keeps the text box open with its selection', async () => {
    const { $, doc, area } = await openBox()
    const bold = $<HTMLButtonElement>('[data-pe-text-style="bold"]')!
    await fireEvent.blur(area, { relatedTarget: bold })
    expect($('[data-pe-text]')).not.toBeNull()
    await fireEvent.click(bold)
    await waitFor(() => expect(document.activeElement).toBe(area))
    await waitFor(() => expect(selected(area)).toEqual([2, 4]))
    // only the selected characters are bold
    expect(
      [...area.querySelectorAll('span:not([data-pe-text-end])')].map((s) => [
        s.textContent,
        (s as HTMLElement).style.font.includes('bold'),
      ]),
    ).toEqual([
      ['He', false],
      ['ll', true],
      ['o', false],
    ])
    expect(bold.getAttribute('aria-pressed')).toBe('true')
    expect(doc.layers).toHaveLength(1)
  })

  it('the text is committed when the focus leaves the box and the options bar', async () => {
    const { $, doc, area } = await openBox()
    const size = $<HTMLInputElement>('[data-pe-font-size]')!
    await fireEvent.blur(area, { relatedTarget: size })
    expect($('[data-pe-text]')).not.toBeNull()
    await fireEvent.focusOut(size, { relatedTarget: $('[data-pe-canvas]') })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect($('[data-pe-text]')).toBeNull()
  })

  it('a tap on the picture commits the word a phone keyboard still composes', async () => {
    const { $, doc, area } = await openBox('Summer ')
    await fireEvent.compositionStart(area)
    // the word at the end of the text, as the keyboard writes it: no compositionend yet
    ;(area.querySelector('span')!.firstChild as Text).data = 'Summer party'
    await fireEvent.input(area, { isComposing: true, data: 'party' })
    const at = { clientX: 60, clientY: 60, button: 0, pointerId: 1, pointerType: 'touch' }
    await fireEvent.pointerDown($('[data-pe-canvas]')!, { ...at, buttons: 1 })
    await waitFor(() => expect(doc.layers).toHaveLength(2), { timeout: 5000 })
    expect(doc.layers[1]!.text?.spec.value).toBe('Summer party')
  })

  it('the box drawn again takes the word a phone keyboard still composes: a turned phone, a style, an undo', async () => {
    const { $, area } = await openBox('Summer ')
    const compose = async (text: string) => {
      await fireEvent.compositionStart(area)
      ;(area.querySelector('span')!.firstChild as Text).data = text
      await fireEvent.input(area, { isComposing: true })
    }
    await compose('Summer party')
    // a turned phone shows the picture at another zoom, as the zoom key does
    const drawn = area.querySelector('span')
    await fireEvent.keyDown($('[data-pe-canvas]')!, { key: '=', code: 'Equal', ctrlKey: true })
    await waitFor(() => expect(area.querySelector('span')).not.toBe(drawn))
    expect(textOf(area)).toBe('Summer party')
    await fireEvent.compositionEnd(area)
    expect(textOf(area)).toBe('Summer party')
    // a style for what is typed next
    await compose('Summer party on')
    await fireEvent.click($('[data-pe-text-style="italic"]')!)
    expect(textOf(area)).toBe('Summer party on')
    // an undo takes the word back with the typing it belongs to, and a redo brings it again
    await compose('Summer party on 5 May')
    await fireEvent.keyDown(area, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(textOf(area)).not.toContain('May')
    await fireEvent.keyDown(area, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(textOf(area)).toBe('Summer party on 5 May')
  })

  it('a font or size change applies to the open box', async () => {
    const { $, area } = await openBox()
    const size = $<HTMLInputElement>('[data-pe-font-size]')!
    await fireEvent.blur(area, { relatedTarget: size })
    size.value = '64'
    await fireEvent.input(size)
    // the selected "ll" takes it
    await waitFor(() => expect(area.innerHTML).toContain('64px'))
    expect(area.querySelectorAll('span:not([data-pe-text-end])')).toHaveLength(3)
  })

  it('the drawn baseline is the CSS baseline: half the leading plus the ascent', () => {
    const c = {
      measureText: () => ({ fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    } as unknown as CanvasRenderingContext2D
    // a 10 px font in a 12.5 px line: 1.25 px of half-leading above the 8 px ascent
    expect(cssBaseline(c, 10)).toBeCloseTo(9.25)
  })

  it('Undo after two quick text pastes leaves the first insertion', async () => {
    const { area } = await openBox()
    for (const text of ['A', 'B'])
      await fireEvent.paste(area, { clipboardData: { getData: () => text } })
    expect(textOf(area)).toBe('HeABo')
    await fireEvent.keyDown(area, { key: 'z', ctrlKey: true })
    expect(textOf(area)).toBe('HeAo')
  })

  it('undo inside the box steps back a style change, then the typing', async () => {
    const { $, doc, area } = await openBox()
    await fireEvent.click($('[data-pe-text-style="italic"]')!)
    await waitFor(() => expect(area.innerHTML).toContain('italic'))
    // a Russian Z, by its place
    await fireEvent.keyDown(area, { key: 'я', code: 'KeyZ', ctrlKey: true })
    expect(area.innerHTML).not.toContain('italic')
    expect(textOf(area)).toBe('Hello')
    await fireEvent.keyDown(area, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(area.innerHTML).toContain('italic')
    await fireEvent.keyDown(area, { key: 'z', ctrlKey: true })
    await fireEvent.keyDown(area, { key: 'z', ctrlKey: true })
    expect(textOf(area)).toBe('')
    // nothing left: Undo closes the box, no step was made
    await fireEvent.keyDown(area, { key: 'z', ctrlKey: true })
    expect($('[data-pe-text]')).toBeNull()
    expect(doc.history.steps).toHaveLength(0)
  })

  it('a dragged Text frame opens a box at its width, and the text keeps the frame', async () => {
    const { $, doc } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    // a 2 px move is still a click: point text, no frame
    await textPress($('[data-pe-canvas]')!, [192, 140])
    const point = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    expect(point.style.width).toBe('')
    // an input method's Escape cancels its conversion, not the box
    await fireEvent.keyDown(point, { key: 'Escape', keyCode: 229 })
    expect($('[data-pe-text]')).toBe(point)
    await fireEvent.keyDown(point, { key: 'Escape' })
    await waitFor(() => expect($('[data-pe-text]')).toBeNull())
    // a drag of 100 × 60 screen px: a frame that size, the box as wide and as high
    await textPress($('[data-pe-canvas]')!, [290, 200])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    expect(area.style.width).toBe('100px')
    expect(area.style.height).toBe('60px')
    expect(area.hasAttribute('data-pe-text-frame')).toBe(true)
    area.textContent = 'Hello there'
    area.focus()
    await fireEvent.input(area)
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    const frame = doc.layers[1]!.text!.spec.frame!
    expect(frame.width / frame.height).toBeCloseTo(100 / 60)
  })

  it("a paragraph box's handles resize its frame, and a reopened text shows them", async () => {
    const { $, doc } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    await textPress($('[data-pe-canvas]')!, [290, 200])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    // a point text has none; the frame has its right edge, bottom edge and corner
    const handle = (which: string) => $<HTMLElement>(`[data-pe-text-handle="${which}"]`)!
    expect(['e', 's', 'se'].map((w) => !!handle(w))).toEqual([true, true, true])
    // the corner dragged 20 px left and 40 px down: 80 × 100
    const at = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 2, button: 0 })
    const down = await fireEvent.pointerDown(handle('se'), { ...at(290, 200), buttons: 1 })
    expect(down).toBe(false)
    await fireEvent.pointerMove(handle('se'), { ...at(270, 240), buttons: 1 })
    await fireEvent.pointerUp(handle('se'), at(270, 240))
    expect(area.style.width).toBe('80px')
    expect(area.style.height).toBe('100px')
    // the right edge changes the width only
    await fireEvent.pointerDown(handle('e'), { ...at(270, 170), buttons: 1 })
    await fireEvent.pointerMove(handle('e'), { ...at(300, 120), buttons: 1 })
    await fireEvent.pointerUp(handle('e'), at(300, 120))
    expect([area.style.width, area.style.height]).toEqual(['110px', '100px'])
    area.textContent = 'Hello there'
    area.focus()
    await fireEvent.input(area)
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    const frame = doc.layers[1]!.text!.spec.frame!
    expect(frame.width / frame.height).toBeCloseTo(110 / 100)
  })

  it('a vertical paragraph frame runs left from its right edge, its width handles on the left', async () => {
    const { $, doc } = mountEditor({ packs: [text2] })
    await press('t')
    await waitFor(() => expect($('[data-pe-text-orientation]')).not.toBeNull(), { timeout: 5000 })
    pick($('[data-pe-text-orientation]'), 'vertical')
    await textPress($('[data-pe-canvas]')!, [290, 200])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    // the box's place is the frame's right edge (vertical-rl, drawn from the right)
    const right = parseFloat(area.style.left)
    expect(area.style.width).toBe('100px')
    const handle = (which: string) => $<HTMLElement>(`[data-pe-text-handle="${which}"]`)!
    expect(parseFloat(handle('e').style.left)).toBeCloseTo(right - 100)
    expect(parseFloat(handle('se').style.left)).toBeCloseTo(right - 100)
    // Left widens it (to the left), Right narrows it
    await fireEvent.keyDown(handle('e'), { key: 'ArrowLeft', shiftKey: true })
    expect(parseFloat(area.style.width)).toBeGreaterThan(100)
    area.textContent = '漢字'
    area.focus()
    await fireEvent.input(area)
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    const spec = doc.layers[1]!.text!.spec
    expect(spec.box.extra.vertical).toBe(true)
    expect(spec.frame!.width).toBeGreaterThan(0)
  })

  it('a narrow vertical drag makes a frame at least a column wide', async () => {
    const { $ } = mountEditor({ packs: [text2] })
    await press('t')
    await waitFor(() => expect($('[data-pe-text-orientation]')).not.toBeNull(), { timeout: 5000 })
    pick($('[data-pe-text-orientation]'), 'vertical')
    await textPress($('[data-pe-canvas]')!, [191, 290])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    // a column of the 48 px size is 60 px wide
    expect(area.style.width).toBe('60px')
    const handle = $<HTMLElement>('[data-pe-text-handle="e"]')!
    await fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true })
    expect(area.style.width).toBe('60px')
  })

  it("a paragraph box's handles resize its frame with the arrow keys and keep the box open", async () => {
    const { $, doc } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    await textPress($('[data-pe-canvas]')!, [290, 200])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    const handle = (which: string) => $<HTMLElement>(`[data-pe-text-handle="${which}"]`)!
    const size = () => [parseFloat(area.style.width), parseFloat(area.style.height)]
    const [w, h] = size()
    // focusable, named, and the box stays open when the focus moves to one
    expect(handle('se').tabIndex).toBe(0)
    expect(handle('se').getAttribute('aria-label')).toBeTruthy()
    await fireEvent.blur(area, { relatedTarget: handle('se') })
    expect($('[data-pe-text]')).not.toBeNull()
    // Shift+arrows: 10 px a press; the right edge takes Left and Right only
    await fireEvent.keyDown(handle('se'), { key: 'ArrowRight', shiftKey: true })
    await fireEvent.keyDown(handle('se'), { key: 'ArrowDown' })
    const [w2, h2] = size()
    expect(w2).toBeGreaterThan(w!)
    expect(h2).toBeGreaterThan(h!)
    expect((w2! - w!) / (h2! - h!)).toBeCloseTo(10)
    await fireEvent.keyDown(handle('e'), { key: 'ArrowDown' })
    expect(size()).toEqual([w2, h2])
    await fireEvent.keyDown(handle('e'), { key: 'ArrowLeft', shiftKey: true })
    expect(size()).toEqual([w, h2])
    expect(doc.layers).toHaveLength(1)
  })

  it("a paragraph box's handles keep their keys from the selection and the tools, and say the frame's size", async () => {
    const { $, doc } = mountEditor()
    await press('a', { ctrlKey: true })
    await waitFor(() => expect(doc.selection).not.toBeNull())
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    await textPress($('[data-pe-canvas]')!, [290, 200])
    const area = await waitFor(() => $<HTMLElement>('[data-pe-text]')!)
    const handle = await waitFor(() => $<HTMLElement>('[data-pe-text-handle="e"]')!)
    await fireEvent.blur(area, { relatedTarget: handle })
    const selection = doc.selection
    const width = () => Number(handle.getAttribute('aria-valuenow'))
    const before = width()
    await fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true })
    await fireEvent.keyDown(handle, { key: 'b' })
    expect(width()).toBe(before + 10)
    expect(handle.getAttribute('aria-valuetext')).toBe(`${before + 10} px`)
    expect(doc.selection).toBe(selection)
    expect($('[data-pe-text]')).not.toBeNull()
    // Escape drops the text, as in the box
    await fireEvent.keyDown(handle, { key: 'Escape' })
    await waitFor(() => expect($('[data-pe-text]')).toBeNull())
    expect(doc.layers).toHaveLength(1)
  })

  it('Enter commits a text on a path', async () => {
    // a path shape over the whole picture, a row every 2 px, so the click falls on it
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const shape = doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Path')
    const anchors = Array.from({ length: 16 }, (_, row) =>
      (row % 2 ? [40, 0] : [0, 40]).map((x) => ({
        x,
        y: row * 2,
        in: null,
        out: null,
        smooth: false,
      })),
    ).flat()
    shape.shape = {
      geometry: { kind: 'path', paths: [{ closed: false, anchors }] },
      fill: null,
      stroke: null,
    }
    const { $ } = mountEditor({ doc })
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    await textPress($('[data-pe-canvas]')!)
    const area = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-text]')
      expect(found).not.toBeNull()
      return found!
    })
    area.textContent = 'Hi'
    area.focus()
    await fireEvent.input(area)
    const enter = await fireEvent.keyDown(area, { key: 'Enter' })
    expect(enter).toBe(false)
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    expect(doc.layers[2]!.text!.spec.path!.path.anchors).toHaveLength(32)
  })

  it("Enter in point text is the box's own new line", async () => {
    const point = await openBox()
    expect(await fireEvent.keyDown(point.area, { key: 'Enter' })).toBe(true)
    expect(point.doc.layers).toHaveLength(1)
  })

  it('the text options show no hint', async () => {
    const { $ } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    expect($('[data-pe-options] .pe-hint')).toBeNull()
  })
})
