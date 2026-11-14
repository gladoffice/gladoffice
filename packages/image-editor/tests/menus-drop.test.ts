// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Menus beside File and a picture dropped on the canvas (docs/spec/image-editor.md, Tool
// rail › Menus beside File and A picture dropped on the canvas; owner decision 2026-11-14, #40).
import { waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { mountEditor, solid, stubBrowser } from './harness'

// the decoder stands in for the browser's: a blob 'W×H' is a red picture of that size
vi.mock('../src/codec', async (original) => ({
  ...(await original<object>()),
  decode: async (blob: Blob) => {
    const [w, h] = (await blob.text()).split('x').map(Number)
    if (!w || !h) throw new Error('not a picture')
    return { pixels: solid(w, h, [255, 0, 0, 255]), type: blob.type }
  },
}))

beforeEach(() => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a drop of `files` on `target`, as the browser sends it */
function drop(target: Element, files: File[]) {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'], items: files.map((f) => ({ kind: 'file', type: f.type })) } })
  target.dispatchEvent(event)
  return event
}

describe('menus beside File', () => {
  it('the Edit, Select, Image and Filter menus sit in the head row after File', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const context = { platform: {} as Platform, lang: 'en', onDirty() {}, onTitle() {} } as unknown as EditorContext
    const handle = await mountTab(container, context)
    const row = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('.pe-file-row')
      expect(found?.querySelector('[data-pe-filter-menu]')).not.toBeNull()
      return found!
    })
    const order = [
      '.gladoffice-file-menu-trigger',
      '[data-pe-edit-menu]',
      '[data-pe-select-menu]',
      '[data-pe-image-menu]',
      '[data-pe-filter-menu]',
    ].map((selector) => row.querySelector(selector)!)
    for (let i = 1; i < order.length; i++)
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // no menu is left in the options bar
    expect(container.querySelector('[data-pe-options] [data-pe-image-menu]')).toBeNull()
    handle.dispose()

    // without a head of its own (the bare editor) the menus still lead a row of their own
    const { $ } = mountEditor()
    expect($('.pe-menubar [data-pe-edit-menu]')).not.toBeNull()
    expect($('[data-pe-options] [data-pe-edit-menu]')).toBeNull()
  })
})

describe('drop', () => {
  it('a picture dropped on the canvas becomes a new layer in one undo step', async () => {
    const { doc, $ } = mountEditor()
    const zone = $('[data-file-drop]')!
    expect(zone.contains($('[data-pe-canvas]'))).toBe(true)
    const steps = doc.history.steps.length
    const event = drop($('[data-pe-canvas]')!, [new File(['10x6'], 'red.png', { type: 'image/png' })])
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.active).toBe(1)
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('addPicture')
    // centred, at its own size (it fits)
    const p = doc.layers[1]!.pixels
    expect(p.data[(15 * 40 + 20) * 4 + 3]).toBe(255)
    expect(p.data[(15 * 40 + 5) * 4 + 3]).toBe(0)
  })

  it('a drop of another file is left to the shell', async () => {
    const { doc, $ } = mountEditor()
    const other = drop($('[data-pe-canvas]')!, [new File(['x'], 'report.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })])
    expect(other.defaultPrevented).toBe(false)
    const two = drop($('[data-pe-canvas]')!, [
      new File(['4x4'], 'a.png', { type: 'image/png' }),
      new File(['4x4'], 'b.png', { type: 'image/png' }),
    ])
    expect(two.defaultPrevented).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(doc.layers).toHaveLength(1)
  })
})
