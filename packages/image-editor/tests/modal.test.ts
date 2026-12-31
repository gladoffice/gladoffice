// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyAlpha } from '../src/cutout'
import { blank } from '../src/pixels'

const encoded: { data: Uint8ClampedArray; type: string }[] = []
/** the modal is open; the first open waits for the editor's modules, slow in a cold run */
const opened = () =>
  waitFor(() => expect(document.querySelector('[data-pe-apply]:not([disabled])')).not.toBeNull(), {
    timeout: 20_000,
  })
vi.mock('../src/codec', async (original) => ({
  hasTransparency: (await original<typeof import('../src/codec')>()).hasTransparency,
  decode: async () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(255)
    return { pixels: { width: 4, height: 4, data }, type: 'image/jpeg' }
  },
  encode: async (p: { data: Uint8ClampedArray }, type: string) => {
    encoded.push({ data: new Uint8ClampedArray(p.data), type })
    return new Blob([new Uint8Array(p.data)], { type })
  },
}))

beforeEach(() => {
  encoded.length = 0
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // the outline of a selection
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
    },
  )
  const noop = new Proxy({}, { get: () => () => ({ data: new Uint8ClampedArray(4) }) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    noop as unknown as CanvasRenderingContext2D,
  )
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('a host that asks for it gets the selection, and whether the picture changed', async () => {
  const { openImageEditor } = await import('../src/index')
  const options = { src: new Blob(), lang: () => 'en', selection: true }
  const plain = openImageEditor(options)
  await opened()
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  expect(await plain).toMatchObject({ selection: null, same: true })
  const all = openImageEditor(options)
  await opened()
  await fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true })
  await waitFor(() =>
    expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull(),
  )
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  const selected = await all
  expect([...selected!.selection!]).toEqual(Array(16).fill(255))
  expect(selected!.same).toBe(true)
  const cleared = openImageEditor(options)
  await opened()
  await fireEvent.keyDown(document.body, { key: 'Delete' })
  await waitFor(() =>
    expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull(),
  )
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  expect((await cleared)!.same).toBe(false)
})

it('the modal hands back the edited picture on Apply and nothing on Cancel', async () => {
  const { openImageEditor } = await import('../src/index')
  // Cancel gives nothing
  const cancelled = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  await fireEvent.click(screen.getByText('Cancel'))
  expect(await cancelled).toBeNull()
  // an opaque JPEG stays JPEG
  const kept = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  const first = await kept
  expect(first?.width).toBe(4)
  expect(encoded.at(-1)?.type).toBe('image/jpeg')
  // Delete clears the layer: the result has transparency, so it comes back as PNG, and undo works
  const edited = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  await fireEvent.keyDown(document.body, { key: 'Delete' })
  await waitFor(() =>
    expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull(),
  )
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  expect((await edited)?.blob.type).toBe('image/png')
  expect(encoded.at(-1)!.data[3]).toBe(0)
  // Escape cancels
  const escaped = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(await escaped).toBeNull()
  // the host's abort closes it
  const controller = new AbortController()
  const aborted = openImageEditor({ src: new Blob(), lang: () => 'en', signal: controller.signal })
  await screen.findByText('Cancel')
  controller.abort()
  expect(await aborted).toBeNull()
  expect(document.querySelector('[data-image-editor-modal]')).toBeNull()
})

/** the modal with one edit (Delete clears the layer) */
async function openEdited() {
  const { openImageEditor } = await import('../src/index')
  const result = openImageEditor({ src: new Blob(), lang: () => 'en' })
  let settled = false
  void result.then(() => (settled = true))
  await opened()
  await fireEvent.keyDown(document.body, { key: 'Delete' })
  await waitFor(() =>
    expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull(),
  )
  return { result, settled: () => settled }
}
const question = () => document.querySelector('[data-pe-discard-question]')
const modal = () => document.querySelector<HTMLElement>('[data-image-editor-modal]')

it('Escape with edits in the Edit image modal asks before discarding', async () => {
  const { result, settled } = await openEdited()
  await fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(question()).not.toBeNull())
  expect(screen.getByText('Discard your changes?')).toBeTruthy()
  // Keep editing: the modal and its edit stay, the focus is back in the modal
  await fireEvent.click(screen.getByText('Keep editing'))
  await waitFor(() => expect(question()).toBeNull())
  expect(modal()).not.toBeNull()
  expect(modal()!.contains(document.activeElement)).toBe(true)
  expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(settled()).toBe(false)
  // Escape again and Discard changes: closed, nothing handed back
  await fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(question()).not.toBeNull())
  await fireEvent.click(screen.getByText('Discard changes'))
  expect(await result).toBeNull()
  expect(modal()).toBeNull()
})

it('Escape in the discard question keeps editing', async () => {
  const { result, settled } = await openEdited()
  await fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(question()).not.toBeNull())
  await fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })
  await waitFor(() => expect(question()).toBeNull())
  expect(modal()).not.toBeNull()
  expect(modal()!.contains(document.activeElement)).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(settled()).toBe(false)
  await fireEvent.click(screen.getByText('Cancel'))
  expect(await result).toBeNull()
})

it('Escape with no edits closes the Edit image modal at once', async () => {
  const { openImageEditor } = await import('../src/index')
  const opener = document.body.appendChild(document.createElement('button'))
  opener.textContent = 'Edit image'
  opener.focus()
  const plain = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  expect(modal()!.contains(document.activeElement)).toBe(true)
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(await plain).toBeNull()
  expect(modal()).toBeNull()
  expect(question()).toBeNull()
  expect(document.activeElement).toBe(opener)
  // an edit undone again leaves nothing to lose
  const { result } = await openEdited()
  await fireEvent.click(document.querySelector('[data-pe-undo]')!)
  await waitFor(() => expect(document.querySelector('[data-pe-undo]:not([disabled])')).toBeNull())
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(await result).toBeNull()
  expect(modal()).toBeNull()
  expect(question()).toBeNull()
  expect(document.activeElement).toBe(opener)
  expect(encoded).toEqual([])
})

it("Open in a new tab hands back the modal's picture with its unsaved changes", async () => {
  const { openImageEditor } = await import('../src/index')
  // without the host's label there is no button
  const plain = openImageEditor({ src: new Blob(), lang: () => 'en' })
  await opened()
  expect(document.querySelector('[data-pe-new-tab]')).toBeNull()
  await fireEvent.click(screen.getByText('Cancel'))
  await plain
  // untouched: the picture as it came, nothing unsaved
  const untouched = openImageEditor({
    src: new Blob(),
    lang: () => 'en',
    openInTab: 'Open in a new tab',
  })
  await opened()
  await fireEvent.click(screen.getByText('Open in a new tab'))
  expect(await untouched).toMatchObject({ width: 4, newTab: true, unsaved: false })
  expect(document.querySelector('[data-image-editor-modal]')).toBeNull()
  // an edit travels with it and the tab opens unsaved
  const edited = openImageEditor({
    src: new Blob(),
    lang: () => 'en',
    openInTab: 'Open in a new tab',
  })
  await opened()
  await fireEvent.keyDown(document.body, { key: 'Delete' })
  await waitFor(() =>
    expect(document.querySelector('[data-pe-undo]:not([disabled])')).not.toBeNull(),
  )
  await fireEvent.click(document.querySelector('[data-pe-new-tab]')!)
  const result = await edited
  expect(result).toMatchObject({ newTab: true, unsaved: true })
  expect(result?.blob.type).toBe('image/png')
  expect(encoded.at(-1)!.data[3]).toBe(0)
})

it('the cut-out limits the layer alpha at full size', () => {
  const layer = blank(4, 4)
  layer.data.fill(255)
  const result = blank(2, 2)
  result.data.set([0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0])
  applyAlpha(layer, result)
  expect(layer.data[3]).toBe(255)
  expect(layer.data[(0 * 4 + 3) * 4 + 3]).toBe(0)
  expect(layer.data[0]).toBe(255)
})

it('every dictionary has every key', async () => {
  const { firstOpen } = await import('../src/locales/en')
  const { onUse } = await import('../src/late/on-use')
  const en = { ...firstOpen, ...onUse }
  const files = import.meta.glob<{ default: Record<string, string> }>('../src/locales/*.ts', {
    eager: true,
  })
  const langs = Object.keys(files).filter((f) => !f.endsWith('/en.ts'))
  expect(langs.length).toBe(20)
  for (const file of langs)
    expect(Object.keys(files[file]!.default).sort()).toEqual(Object.keys(en).sort())
})

it("the modal's Undo and Redo buttons step through its edits, and Apply hands back what is left", async () => {
  const { result } = await openEdited()
  const undo = () =>
    document.querySelector<HTMLButtonElement>('[data-image-editor-modal] [data-pe-undo]')!
  const redo = () =>
    document.querySelector<HTMLButtonElement>('[data-image-editor-modal] [data-pe-redo]')!
  expect(redo().disabled).toBe(true)
  await fireEvent.click(undo())
  await waitFor(() => expect(undo().disabled).toBe(true))
  expect(redo().disabled).toBe(false)
  await fireEvent.click(redo())
  await waitFor(() => expect(redo().disabled).toBe(true))
  expect(undo().disabled).toBe(false)
  // the edit is back: the cleared layer comes out transparent
  await fireEvent.click(document.querySelector('[data-pe-apply]')!)
  expect((await result)?.blob.type).toBe('image/png')
  expect(encoded.at(-1)!.data[3]).toBe(0)
})
