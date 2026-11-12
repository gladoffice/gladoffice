// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paste (docs/spec/picture-editor.md, Paste): Ctrl/⌘+V and Edit › Paste add the
// clipboard's picture as a new layer.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { at, boxMask, mountEditor, solid, stubBrowser } from './harness'

// the decoder stands in for the browser's: a blob 'W×H' is a red picture of that size
vi.mock('../src/codec', () => ({
  decode: async (blob: Blob) => {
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
    value: { files, items, types: items.map((i) => (i.kind === 'file' ? 'Files' : i.type)), getData: () => text },
  })
  target.dispatchEvent(event)
  return event
}

/** the box [x0, y0, x1, y1) of the layer's opaque pixels */
function opaque(p: { width: number; height: number; data: Uint8ClampedArray }) {
  let box: number[] | null = null
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      if (at(p, x, y)[3]) box = box ? [Math.min(box[0]!, x), Math.min(box[1]!, y), Math.max(box[2]!, x + 1), Math.max(box[3]!, y + 1)] : [x, y, x + 1, y + 1]
  return box
}

describe('paste', () => {
  it('a pasted picture becomes a new layer centred on the canvas in one undo step', async () => {
    const { doc, root } = mountEditor()
    const steps = doc.history.steps.length
    expect(paste(root, [png(10, 6)]).defaultPrevented).toBe(true)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.active).toBe(1)
    expect(opaque(doc.layers[1]!.pixels)).toEqual([15, 12, 25, 18])
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('paste')
    doc.undo()
    expect(doc.layers).toHaveLength(1)
  })

  it("a pasted picture is centred in the selection's bounds", async () => {
    const { doc, root } = mountEditor()
    const mask = boxMask(40, 30, [0, 0, 10, 10])
    doc.selection = mask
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
      clipboard: { read: async () => [{ types: ['text/plain', 'image/png'], getType: async () => blob }] },
    })
    const { doc, root, $ } = mountEditor()
    await fireEvent.click($('[data-pe-edit-menu]')!)
    const row = root.querySelector<HTMLButtonElement>('[data-pe-menu="edit"] [data-pe-paste]')!
    expect(row.textContent).toContain('Ctrl+V')
    await fireEvent.click(row)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(opaque(doc.layers[1]!.pixels)).toEqual([17, 12, 23, 18])
  })

  it('Edit › Paste says to press Ctrl+V when the clipboard cannot be read', async () => {
    const read = vi.fn(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    vi.stubGlobal('navigator', { ...navigator, clipboard: { read } })
    const { doc, root, $ } = mountEditor()
    await fireEvent.click($('[data-pe-edit-menu]')!)
    await fireEvent.click(root.querySelector('[data-pe-paste]')!)
    await waitFor(() => expect(root.querySelector('.pe-notice')?.textContent).toContain('Ctrl+V'))
    expect(read).toHaveBeenCalled()
    expect(doc.layers).toHaveLength(1)
    // a clipboard without a picture says so
    read.mockImplementation(async () => [{ types: ['text/plain'], getType: async () => new Blob(['x']) }] as never)
    await fireEvent.click($('[data-pe-edit-menu]')!)
    await fireEvent.click(root.querySelector('[data-pe-paste]')!)
    await waitFor(() => expect(root.querySelector('.pe-notice')?.textContent).toBe('No image on the clipboard.'))
    expect(doc.layers).toHaveLength(1)
  })

  it('the Edit menu lists Undo, Redo and Paste with their keys and disables what cannot run', async () => {
    const { root, $ } = mountEditor()
    await fireEvent.click($('[data-pe-edit-menu]')!)
    const rows = [...root.querySelectorAll<HTMLButtonElement>('[data-pe-menu="edit"] [role="menuitem"]')]
    expect(rows.map((r) => r.textContent)).toEqual(['UndoCtrl+Z', 'RedoCtrl+Y', 'PasteCtrl+V'])
    expect(rows.map((r) => r.disabled)).toEqual([true, true, false])
  })

  it('Edit › Undo and Edit › Redo step through the history', async () => {
    const { doc, root, $ } = mountEditor()
    paste(root, [png(4, 4)])
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    const run = async (row: string) => {
      await fireEvent.click($('[data-pe-edit-menu]')!)
      const button = root.querySelector<HTMLButtonElement>(`[data-pe-menu="edit"] [${row}]`)!
      expect(button.disabled).toBe(false)
      await fireEvent.click(button)
    }
    await run('data-pe-undo')
    expect(doc.layers).toHaveLength(1)
    await fireEvent.click($('[data-pe-edit-menu]')!)
    expect(root.querySelector<HTMLButtonElement>('[data-pe-undo]')!.disabled).toBe(true)
    await fireEvent.click($('[data-pe-edit-menu]')!)
    await run('data-pe-redo')
    expect(doc.layers).toHaveLength(2)
  })
})
