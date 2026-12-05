// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Long actions in the Image editor (docs/spec/shell.md, Long actions; docs/spec/image-editor.md):
// the message shows and paints before the heavy work, and stays until it is done.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { boxMask, clickMenu, mountEditor, press, stubBrowser } from './harness'

const seen: Record<string, string> = {}
let notice = () => ''

const dialogs = { opened: 0, signal: undefined as AbortSignal | undefined, hold: false }
vi.mock('@gladoffice/cutout', () => ({
  openRemoveBackground: async (options: { signal?: AbortSignal }) => {
    dialogs.opened++
    dialogs.signal = options.signal
    // a held dialog stays open until its signal closes it
    if (dialogs.hold)
      return new Promise((resolve) =>
        options.signal?.addEventListener('abort', () => resolve(null)),
      )
    return { pixels: { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4) } }
  },
}))
// content-aware fill and the Patch tool: 40 % done, then held until the test lets it go or it
// is cancelled; only a fill that finishes writes the layer
let release = () => {}
let fills = 0
async function held(
  p: { data: Uint8ClampedArray },
  onProgress?: (share: number) => void,
  signal?: AbortSignal,
) {
  fills++
  onProgress?.(0.4)
  await new Promise<void>((resolve, reject) => {
    release = resolve
    signal?.addEventListener('abort', () => reject(signal.reason))
  })
  onProgress?.(1)
  p.data[0] = 77
  return true
}
vi.mock('../src/patch', async (actual) => ({
  // the drag's preview is the real one; the blends are held
  selectionRuns: (await actual<typeof import('../src/patch')>()).selectionRuns,
  patchPreviewPixels: (await actual<typeof import('../src/patch')>()).patchPreviewPixels,
  fillSelection: async (
    p: { data: Uint8ClampedArray },
    _mask: unknown,
    _fill: unknown,
    _margin: unknown,
    onProgress?: (share: number) => void,
    signal?: AbortSignal,
  ) => held(p, onProgress, signal),
  patchSelection: async (
    p: { data: Uint8ClampedArray },
    _mask: unknown,
    _dx: number,
    _dy: number,
    _blend: unknown,
    onProgress?: (share: number) => void,
    signal?: AbortSignal,
  ) => held(p, onProgress, signal),
}))

/** the 40 × 30 picture sits at (180, 135) at 100 %: a drag in picture pixels on the canvas */
async function dragOn(canvas: HTMLElement, from: [number, number], to: [number, number]) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
  })
  await fireEvent.pointerMove(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    buttons: 1,
    pointerId: 1,
  })
  await fireEvent.pointerUp(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    button: 0,
    pointerId: 1,
  })
}

/** the Patch tool with a selection, dragged to a source 10 px below it */
async function startPatch(
  $: (selector: string) => HTMLElement | null,
  doc: ReturnType<typeof mountEditor>['doc'],
  edit: ReturnType<typeof mountEditor>['edit'],
) {
  await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
  await press('j')
  expect($('[data-pe-group][aria-pressed="true"]')!.dataset.peTool).toBe('patch')
  await dragOn($('[data-pe-canvas]')!, [10, 10], [10, 20])
}
vi.mock('../src/cutout', () => ({
  applyAlpha: () => {
    seen.apply = notice()
  },
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('long actions', () => {
  it('remove background says so before its dialog and after Apply', async () => {
    const { doc, $ } = mountEditor()
    notice = () => $('.pe-notice')?.textContent ?? ''
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      done: BlobCallback,
    ) {
      seen.encode = notice()
      done(new Blob([new Uint8Array([1])], { type: 'image/png' }))
    })
    await clickMenu($, 'image')
    // it opens a dialog, so its row ends in an ellipsis
    expect($('[data-pe-remove-background]')!.textContent).toContain('Remove background…')
    await fireEvent.click($('[data-pe-remove-background]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeBackground']))
    // before the layer is encoded for the dialog, and while the cut-out is applied
    expect(seen.encode).toBe('Removing the background…')
    expect(seen.apply).toBe('Removing the background…')
    await waitFor(() => expect(notice()).toBe(''))
  })

  it('closing the editor closes an open Remove background dialog', async () => {
    const { $, unmount } = mountEditor()
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) =>
      done(new Blob([new Uint8Array([1])], { type: 'image/png' })),
    )
    dialogs.hold = true
    try {
      const before = dialogs.opened
      await clickMenu($, 'image')
      await fireEvent.click($('[data-pe-remove-background]')!)
      await waitFor(() => expect(dialogs.opened).toBe(before + 1))
      expect(dialogs.signal?.aborted).toBe(false)
      unmount()
      expect(dialogs.signal?.aborted).toBe(true)
    } finally {
      dialogs.hold = false
    }
  })

  it('the Select by colour options open the same Remove background as the Image menu', async () => {
    const { doc, $ } = mountEditor()
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) =>
      done(new Blob([new Uint8Array([1])], { type: 'image/png' })),
    )
    expect($('[data-command="image.options.remove-background"]')).toBeNull()
    // without the packs, Select by colour is its group's only tool
    await fireEvent.click($('[data-pe-tool="selectColor"]')!)
    const button = await waitFor(() => {
      const found = $('[data-command="image.options.remove-background"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(button.textContent).toBe('Remove background…')
    expect(button.classList.contains('pe-text-button')).toBe(true)
    const before = dialogs.opened
    await fireEvent.click(button)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeBackground']))
    expect(dialogs.opened).toBe(before + 1)
  })

  it('the notice is a live region that is there before its first message', () => {
    const { $ } = mountEditor()
    const status = $('.pe-notice')!
    expect(status.getAttribute('role')).toBe('status')
    expect(status.hidden).toBe(true)
  })

  it('content-aware fill shows its share done', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
    await clickMenu($, 'select')
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    expect($('.pe-notice')!.hidden).toBe(false)
    release()
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['contentAwareFill']))
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
  })

  it('Cancel stops a content-aware fill and leaves the layer and history unchanged', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => doc.edit('brush', (p) => p.data.fill(9, 0, 4)))
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
    await clickMenu($, 'select')
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    const cancel = $('[data-pe-long-cancel]')!
    expect(cancel.textContent?.trim()).toBe('Cancel')
    await fireEvent.click(cancel)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.history.position).toBe(1)
    expect(doc.layer.pixels.data).toEqual(before)
    // the next Undo undoes the step before, as if no fill had run
    await fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, bubbles: true })
    expect(doc.history.position).toBe(0)
  })

  it('Escape stops a content-aware fill and records no step', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
    await clickMenu($, 'select')
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true })
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect(doc.history.steps).toEqual([])
    // the selection stays: Escape stopped the fill only
    expect(doc.selection).not.toBeNull()
  })

  it('the Patch tool shows its share done', async () => {
    const { edit, doc, $ } = mountEditor()
    await startPatch($, doc, edit)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    expect($('[data-pe-long-cancel]')).not.toBeNull()
    release()
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['patch']))
    expect(doc.layer.pixels.data[0]).toBe(77)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
  })

  it('the Patch preview is built once per offset, not at every redraw', async () => {
    // a whole-picture selection's preview is a loop over every pixel: the marching ants
    // redraw every 120 ms, and rebuilding it each time starved the pointer under load
    const { $ } = mountEditor()
    await press('j')
    // Select all: the ants march over the whole picture
    await press('a', { ctrlKey: true })
    const canvas = $('[data-pe-canvas]')!
    const built: number[] = []
    vi.stubGlobal(
      'ImageData',
      class {
        data: Uint8ClampedArray
        constructor(
          public width: number,
          public height: number,
        ) {
          this.data = new Uint8ClampedArray(width * height * 4)
          built.push(width * height)
        }
      },
    )
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 145,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerMove(canvas, { clientX: 195, clientY: 145, buttons: 1, pointerId: 1 })
    // several marching-ants redraws at the same offset
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(built).toHaveLength(1)
    await fireEvent.pointerMove(canvas, { clientX: 200, clientY: 145, buttons: 1, pointerId: 1 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(built).toHaveLength(2)
    await fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true })
  })

  it('Cancel stops a patch and leaves the layer and history unchanged', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => doc.edit('brush', (p) => p.data.fill(9, 0, 4)))
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    await startPatch($, doc, edit)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await fireEvent.click($('[data-pe-long-cancel]')!)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.history.position).toBe(1)
    expect(doc.layer.pixels.data).toEqual(before)
  })

  it('Escape stops a patch and records no step', async () => {
    const { edit, doc, $ } = mountEditor()
    await startPatch($, doc, edit)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true })
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect(doc.history.steps).toEqual([])
    expect(doc.selection).not.toBeNull()
  })

  it('Cancel stops remove background before its dialog and records no step', async () => {
    const { doc, $ } = mountEditor()
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    // the layer's encoding for the dialog is held until the test lets it go
    let encoded = () => {}
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      done: BlobCallback,
    ) {
      encoded = () => done(new Blob([new Uint8Array([1])], { type: 'image/png' }))
    })
    dialogs.opened = 0
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-remove-background]')!)
    await waitFor(() => expect($('[data-pe-long-cancel]')).not.toBeNull())
    expect($('.pe-notice')!.textContent).toBe('Removing the background…')
    await fireEvent.click($('[data-pe-long-cancel]')!)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    encoded()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(dialogs.opened).toBe(0)
    expect(doc.history.steps).toEqual([])
    expect(doc.layer.pixels.data).toEqual(before)
    // the editor takes input again
    await clickMenu($, 'image')
    expect($<HTMLButtonElement>('[data-pe-remove-background]')!.hasAttribute('disabled')).toBe(
      false,
    )
  })

  it('Undo does nothing while a content-aware fill runs', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => doc.edit('brush', (p) => p.data.fill(9, 0, 4)))
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
    await clickMenu($, 'select')
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    // neither the keys nor the Edit menu undo the step before the fill
    await fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, bubbles: true })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.layer.pixels.data[0]).toBe(9)
    await clickMenu($, 'edit')
    expect(
      document.querySelector<HTMLButtonElement>('[data-pe-menu="edit"] [data-pe-undo]')!.disabled,
    ).toBe(true)
    release()
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual(['brush', 'contentAwareFill']),
    )
    expect(doc.history.position).toBe(2)
  })

  it('Enter while a content-aware fill runs starts no second fill', async () => {
    const { edit, doc, $ } = mountEditor({ packs: [] })
    await edit(() => doc.edit('brush', (p) => p.data.fill(9, 0, 4)))
    await press('J', { shiftKey: true })
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 15, 15])))
    fills = 0
    await press('Enter')
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await press('Enter')
    await new Promise((r) => setTimeout(r, 20))
    expect(fills).toBe(1)
    expect($('[data-pe-long-cancel]')).not.toBeNull()
    await press('Escape')
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.layer.pixels.data[0]).toBe(9)
  })
})
