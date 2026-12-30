// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Cut, copy and paste (docs/spec/image-editor.md): Ctrl/⌘+V and Edit › Paste add the
// clipboard's picture as a new layer; Ctrl/⌘+C and Ctrl/⌘+X put the selected pixels on it.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteCopy, selectedPixels } from '../src/clipboard'
import { PictureDoc } from '../src/doc'
import { pasteBox, reveal } from '../src/paste'
import { at, boxMask, clickMenu, mountEditor, solid, stubBrowser } from './harness'

// the decoder stands in for the browser's: a blob 'W×H' is a red picture of that size
// with `decoding.gate` set, a decode waits for it (a large picture's)
const decoding = vi.hoisted(() => ({ gate: null as Promise<void> | null }))
vi.mock('../src/codec', () => ({
  decode: async (blob: Blob) => {
    await decoding.gate
    const [w, h] = (await blob.text()).split('x').map(Number)
    return { pixels: solid(w!, h!, [255, 0, 0, 255]), type: blob.type }
  },
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const png = (w: number, h: number) => new File([`${w}x${h}`], 'image.png', { type: 'image/png' })

/** a paste event on `target`, as the browser sends it for Ctrl/⌘+V */
function paste(target: Element, files: File[], text = '') {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const items = [
    ...files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f })),
    ...(text ? [{ kind: 'string', type: 'text/plain', getAsFile: () => null }] : []),
  ]
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files,
      items,
      types: items.map((i) => (i.kind === 'file' ? 'Files' : i.type)),
      getData: () => text,
    },
  })
  target.dispatchEvent(event)
  return event
}

/** the box [x0, y0, x1, y1) of the layer's opaque pixels */
function opaque(p: { width: number; height: number; data: Uint8ClampedArray }) {
  let box: number[] | null = null
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      if (at(p, x, y)[3])
        box = box
          ? [
              Math.min(box[0]!, x),
              Math.min(box[1]!, y),
              Math.max(box[2]!, x + 1),
              Math.max(box[3]!, y + 1),
            ]
          : [x, y, x + 1, y + 1]
  return box
}

describe('paste', () => {
  it('a Move drag held while a paste decodes is rendered first, then the paste lands (Busy)', async () => {
    // a red square at 4–10 on a layer of the 40 × 30 picture, which sits at (180, 135) at 100 %
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const square = solid(40, 30, [0, 0, 0, 0])
    for (let y = 4; y < 10; y++)
      for (let x = 4; x < 10; x++) square.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
    doc.addLayer(square, 'red')
    const { $, root, component } = mountEditor({ doc })
    const editor = component
    let decoded = () => {}
    decoding.gate = new Promise<void>((resolve) => (decoded = resolve))
    root.focus()
    await fireEvent.keyDown(root, { key: 'v' })
    const canvas = $('[data-pe-canvas]')!
    const from = { clientX: 185, clientY: 140, pointerId: 1, button: 0, buttons: 1 }
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, from)
      expect(editor.held()).toBe(true)
    })
    await fireEvent.pointerMove(canvas, { ...from, clientX: 195 })
    expect(paste(root, [png(10, 6)]).defaultPrevented).toBe(true)
    const starting = editor.enqueue(() => editor.context().hold('agent'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    decoded()
    await starting
    decoding.gate = null
    expect(doc.layers).toHaveLength(3)
    expect(at(doc.layers[1]!.pixels, 15, 5)).toEqual([255, 0, 0, 255])
    editor.context().release('agent')
  })

  it('a paste still decoding when a run starts lands before it (Busy)', async () => {
    const { doc, root, component } = mountEditor()
    expect(paste(root, [png(10, 6)]).defaultPrevented).toBe(true)
    const ctx = component.context()
    await component.enqueue(() => ctx.hold('agent'))
    expect(doc.layers).toHaveLength(2)
    ctx.release('agent')
  })

  it('a pasted picture becomes a new layer centred on the canvas in one undo step', async () => {
    const { edit, doc, root } = mountEditor()
    const steps = doc.history.steps.length
    expect(paste(root, [png(10, 6)]).defaultPrevented).toBe(true)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.active).toBe(1)
    expect(opaque(doc.layers[1]!.pixels)).toEqual([15, 12, 25, 18])
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('paste')
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
  })

  it('Undo after two quick pastes leaves the first picture', async () => {
    const { doc, root } = mountEditor()
    paste(root, [png(10, 6)])
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    await fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layer.pixels)).toEqual([15, 12, 25, 18])
  })

  it("a pasted picture is centred in the selection's bounds", async () => {
    const { edit, doc, root } = mountEditor()
    const mask = boxMask(40, 30, [0, 0, 10, 10])
    await edit(() => (doc.selection = mask))
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layers[1]!.pixels)).toEqual([3, 3, 7, 7])
    expect(doc.selection).toBe(mask)
  })

  it('a picture larger than the canvas is scaled down to fit', async () => {
    const { doc, root } = mountEditor()
    paste(root, [png(80, 30)])
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layers[1]!.pixels)).toEqual([0, 7, 40, 22])
  })

  it('a paste without a picture changes nothing', async () => {
    const { doc, root } = mountEditor()
    const event = paste(root, [], 'hello')
    expect(event.defaultPrevented).toBe(false)
    await new Promise((r) => setTimeout(r, 20))
    expect(doc.layers).toHaveLength(1)
    expect(doc.history.steps).toHaveLength(0)
  })

  it('a paste into a text field stays in the field', async () => {
    const { doc, root } = mountEditor()
    const field = document.createElement('input')
    root.append(field)
    const event = paste(field, [png(4, 4)])
    expect(event.defaultPrevented).toBe(false)
    await new Promise((r) => setTimeout(r, 20))
    expect(doc.layers).toHaveLength(1)
  })

  it("Edit › Paste adds the clipboard's picture as a layer", async () => {
    const blob = new Blob(['6x6'], { type: 'image/png' })
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: {
        read: async () => [{ types: ['text/plain', 'image/png'], getType: async () => blob }],
      },
    })
    const { doc, root, $ } = mountEditor()
    await clickMenu($, 'edit')
    const row = root.querySelector<HTMLButtonElement>('[data-pe-menu="edit"] [data-pe-paste]')!
    expect(row.textContent).toContain('Ctrl+V')
    await fireEvent.click(row)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layers[1]!.pixels)).toEqual([17, 12, 23, 18])
  })

  it('Ctrl+Shift+V and Edit › Paste in place put a copy at its coordinates in another picture', async () => {
    // a 4 × 4 copy from a larger picture that does not fit at its place here: Paste centres it
    noteCopy({ width: 100, height: 80 }, [38, 26, 42, 30])
    const { doc, root, $ } = mountEditor()
    await fireEvent.keyDown(root, { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true })
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layers[1]!.pixels)).toEqual([38, 26, 40, 30])
    // the next Ctrl+V is a plain paste again
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    expect(opaque(doc.layers[2]!.pixels)).toEqual([18, 13, 22, 17])
    const blob = new Blob(['4x4'], { type: 'image/png' })
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { read: async () => [{ types: ['image/png'], getType: async () => blob }] },
    })
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-menu="edit"] [data-pe-paste-in-place]')!)
    await waitFor(() => expect(doc.layers).toHaveLength(4))
    expect(opaque(doc.layers[3]!.pixels)).toEqual([38, 26, 40, 30])
  })

  it('Edit › Paste says to press Ctrl+V when the clipboard cannot be read', async () => {
    const read = vi.fn(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    vi.stubGlobal('navigator', { ...navigator, clipboard: { read } })
    const { doc, root, $ } = mountEditor()
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-paste]')!)
    await waitFor(() => expect(root.querySelector('.pe-notice')?.textContent).toContain('Ctrl+V'))
    expect(read).toHaveBeenCalled()
    expect(doc.layers).toHaveLength(1)
    // a clipboard without a picture says so
    read.mockImplementation(
      async () => [{ types: ['text/plain'], getType: async () => new Blob(['x']) }] as never,
    )
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-paste]')!)
    await waitFor(() =>
      expect(root.querySelector('.pe-notice')?.textContent).toBe('No image on the clipboard.'),
    )
    expect(doc.layers).toHaveLength(1)
  })

  it('the Edit menu lists Undo, Redo, Cut, Copy, Paste, Paste in place and Content-aware fill with their keys and disables what cannot run', async () => {
    const { root, $ } = mountEditor()
    await clickMenu($, 'edit')
    const rows = [
      ...root.querySelectorAll<HTMLButtonElement>('[data-pe-menu="edit"] [role="menuitem"]'),
    ]
    expect(rows.map((r) => r.textContent!.trim())).toEqual([
      'Undo Ctrl+Z',
      'Redo Ctrl+Y',
      'Cut Ctrl+X',
      'Copy Ctrl+C',
      'Paste Ctrl+V',
      'Paste in place Ctrl+Shift+V',
      'Content-aware fill Shift+Backspace',
    ])
    expect(rows.map((r) => r.disabled)).toEqual([true, true, false, false, false, false, true])
  })

  it('Edit › Undo and Edit › Redo step through the history', async () => {
    const { doc, root, $ } = mountEditor()
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    const run = async (row: string) => {
      await clickMenu($, 'edit')
      const button = root.querySelector<HTMLButtonElement>(`[data-pe-menu="edit"] [${row}]`)!
      expect(button.disabled).toBe(false)
      await fireEvent.click(button)
    }
    await run('data-pe-undo')
    expect(doc.layers).toHaveLength(1)
    await clickMenu($, 'edit')
    expect(root.querySelector<HTMLButtonElement>('[data-pe-undo]')!.disabled).toBe(true)
    await clickMenu($, 'edit')
    await run('data-pe-redo')
    expect(doc.layers).toHaveLength(2)
  })
})

describe('where a paste lands', () => {
  const doc = { width: 100, height: 80 }
  const other = { width: 50, height: 40 }

  it('a copy pastes back where it was copied from in the same picture, in view or not', () => {
    noteCopy(doc, [60, 50, 73, 61])
    expect(pasteBox(doc, 13, 11)).toEqual([60, 50, 73, 61])
    // a picture of another size is not the copy
    expect(pasteBox(doc, 12, 11)).toBeNull()
  })

  it('a copy pasted into another picture keeps its coordinates when it fits there', () => {
    noteCopy(doc, [10, 5, 23, 16])
    expect(pasteBox(other, 13, 11)).toEqual([10, 5, 23, 16])
  })

  it('a copy that does not fit at its coordinates in another picture is centred on the canvas', () => {
    noteCopy(doc, [60, 50, 73, 61])
    expect(pasteBox(other, 13, 11)).toEqual([0, 0, 50, 40])
  })

  it("Paste in place keeps the copy's coordinates in another picture too", () => {
    noteCopy(doc, [60, 50, 73, 61])
    expect(pasteBox(other, 13, 11, true)).toEqual([60, 50, 73, 61])
  })

  it('a paste out of view pans the view to it at the same zoom', () => {
    // 200 % with the picture's top-left corner at (0, 0): the box at x 300–320 is beyond a 400 px view's right edge
    const view = reveal({ zoom: 2, x: 0, y: 0 }, [210, 10, 220, 20], 400, 300)
    expect(view.zoom).toBe(2)
    expect(view.x + 220 * 2).toBe(400 - 16)
    expect(view.y).toBe(0)
    // a box in view leaves the view as it is
    expect(reveal({ zoom: 2, x: 0, y: 0 }, [10, 10, 20, 20], 400, 300)).toEqual({
      zoom: 2,
      x: 0,
      y: 0,
    })
  })

  it('a piece larger than the view zooms out to fit', () => {
    const view = reveal({ zoom: 4, x: 0, y: 0 }, [0, 0, 200, 100], 400, 300)
    expect(view.zoom).toBeCloseTo((400 - 32) / 200)
    expect(view.x + 100 * view.zoom).toBeCloseTo(200)
  })

  it('the pasted layer is the active one', async () => {
    const { edit, doc, root } = mountEditor()
    await edit(() => doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'top'))
    await edit(() => (doc.active = 0))
    paste(root, [png(7, 3)])
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    expect(doc.active).toBe(1)
    expect(doc.layers[1]!.name).not.toBe('top')
  })
})

/** the clipboard as the page sees it: what `write` got, as PNG blobs (their text is 'W×H') */
function stubClipboard(write: (items: unknown[]) => Promise<void> = async () => {}) {
  const written: Blob[] = []
  const images: ImageData[] = []
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(public data: Record<string, Blob | Promise<Blob>>) {}
      get types() {
        return Object.keys(this.data)
      }
    },
  )
  const spy = vi.fn(async (items: { data: Record<string, Blob | Promise<Blob>> }[]) => {
    await write(items)
    for (const item of items) written.push(await item.data['image/png']!)
  })
  vi.stubGlobal('navigator', { ...navigator, clipboard: { write: spy } })
  // the editor's own drawing does nothing (as in the harness); the PNG's pixels are kept
  const context = new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'putImageData'
          ? (d: ImageData) => images.push(d)
          : () => ({ data: new Uint8ClampedArray(4) }),
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done: BlobCallback,
  ) {
    done(new Blob([`${this.width}x${this.height}`], { type: 'image/png' }))
  })
  return { written, images, write: spy }
}

function clip(target: Element, type: 'copy' | 'cut') {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { setData: () => {}, types: [] } })
  target.dispatchEvent(event)
  return event
}

describe('cut and copy', () => {
  it("the selected pixels are cropped to the selection's bounds with its edge as alpha", () => {
    const p = solid(4, 4, [10, 20, 30, 255])
    const mask = boxMask(4, 4, [1, 1, 3, 3])
    mask[2 * 4 + 2] = 128
    const out = selectedPixels(p, mask)!
    expect([out.width, out.height]).toEqual([2, 2])
    expect(at(out, 0, 0)).toEqual([10, 20, 30, 255])
    expect(at(out, 1, 1)).toEqual([10, 20, 30, 128])
    expect(selectedPixels(p, null)).toEqual(p)
    expect(selectedPixels(p, new Uint8Array(16))).toBeNull()
  })

  it('Ctrl+C puts the selected pixels on the clipboard as a PNG and changes nothing', async () => {
    const clipboard = stubClipboard()
    const { edit, doc, root } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [2, 3, 6, 8])))
    expect(clip(root, 'copy').defaultPrevented).toBe(true)
    await waitFor(() => expect(clipboard.written).toHaveLength(1))
    expect(await clipboard.written[0]!.text()).toBe('4x5')
    expect(at(clipboard.images[0]!, 0, 0)).toEqual([255, 255, 255, 255])
    expect(doc.history.steps).toHaveLength(0)
  })

  it('Ctrl+C without a selection copies the whole layer', async () => {
    const clipboard = stubClipboard()
    const { root } = mountEditor()
    clip(root, 'copy')
    await waitFor(() => expect(clipboard.written).toHaveLength(1))
    expect(await clipboard.written[0]!.text()).toBe('40x30')
  })

  it('Ctrl+X copies and clears the selected pixels in one undo step', async () => {
    const clipboard = stubClipboard()
    const { edit, doc, root } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [2, 3, 6, 8])))
    expect(clip(root, 'cut').defaultPrevented).toBe(true)
    await waitFor(() => expect(doc.history.steps).toHaveLength(1))
    expect(await clipboard.written[0]!.text()).toBe('4x5')
    expect(doc.history.steps[0]!.label).toBe('cut')
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(0)
    expect(at(doc.layers[0]!.pixels, 10, 10)[3]).toBe(255)
    await edit(() => doc.undo())
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(255)
    // nothing is cleared when the copy fails
    stubClipboard(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    clip(root, 'cut')
    await waitFor(() =>
      expect(root.querySelector('.pe-notice')?.textContent).toBe(
        'The image could not be copied to the clipboard.',
      ),
    )
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(255)
  })

  it("a cut or copy on a Select's field or open list row stays theirs and clears nothing", async () => {
    const clipboard = stubClipboard()
    const { doc, root } = mountEditor()
    // the shared Select's trigger and a row of its open list (an options bar field)
    const field = document.createElement('button')
    field.setAttribute('role', 'combobox')
    const list = document.createElement('div')
    list.setAttribute('role', 'listbox')
    const row = document.createElement('button')
    row.setAttribute('role', 'option')
    list.append(row)
    root.append(field, list)
    for (const target of [field, row])
      for (const type of ['cut', 'copy'] as const)
        expect(
          clip(target, type).defaultPrevented,
          `${type} on ${target.getAttribute('role')}`,
        ).toBe(false)
    await new Promise((r) => setTimeout(r, 20))
    expect(clipboard.write).not.toHaveBeenCalled()
    expect(doc.history.steps).toHaveLength(0)
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(255)
  })

  it("a copy in a text field or of selected text stays the browser's", async () => {
    const clipboard = stubClipboard()
    const { root } = mountEditor()
    const field = document.createElement('input')
    root.append(field)
    expect(clip(field, 'copy').defaultPrevented).toBe(false)
    const words = document.createElement('p')
    words.textContent = 'some words'
    root.append(words)
    const range = document.createRange()
    range.selectNodeContents(words)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    expect(window.getSelection()!.isCollapsed).toBe(false)
    expect(clip(root, 'copy').defaultPrevented).toBe(false)
    window.getSelection()!.removeAllRanges()
    await new Promise((r) => setTimeout(r, 20))
    expect(clipboard.write).not.toHaveBeenCalled()
  })

  it('Edit › Copy and Edit › Cut put the selected pixels on the clipboard, Cut clearing them in one undo step', async () => {
    const clipboard = stubClipboard()
    const { edit, doc, root, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [2, 3, 6, 8])))
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-menu="edit"] [data-pe-copy]')!)
    await waitFor(() => expect(clipboard.written).toHaveLength(1))
    expect(await clipboard.written[0]!.text()).toBe('4x5')
    expect(at(clipboard.images[0]!, 0, 0)).toEqual([255, 255, 255, 255])
    expect(doc.history.steps).toHaveLength(0)
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-menu="edit"] [data-pe-cut]')!)
    await waitFor(() => expect(doc.history.steps).toHaveLength(1))
    expect(await clipboard.written[1]!.text()).toBe('4x5')
    expect(doc.history.steps[0]!.label).toBe('cut')
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(0)
    expect(at(doc.layers[0]!.pixels, 10, 10)[3]).toBe(255)
    await edit(() => doc.undo())
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(255)
  })

  it('Edit › Copy says to press Ctrl+C when the clipboard cannot be written', async () => {
    stubClipboard(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    const { doc, root, $ } = mountEditor()
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-menu="edit"] [data-pe-copy]')!)
    await waitFor(() =>
      expect(root.querySelector('.pe-notice')?.textContent).toContain('Press Ctrl+C'),
    )
    // Edit › Cut likewise, and the pixels stay
    await clickMenu($, 'edit')
    await fireEvent.click(root.querySelector('[data-pe-menu="edit"] [data-pe-cut]')!)
    await waitFor(() =>
      expect(root.querySelector('.pe-notice')?.textContent).toContain('Press Ctrl+X'),
    )
    expect(doc.history.steps).toHaveLength(0)
  })
})
