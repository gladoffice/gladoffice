// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Filter › Smart Denoise… (docs/spec/image-editor.md, Smart Denoise), with the dialog and the
// model mocked; the background job itself is Smart Upscale & Enhance's (tests/upscale.test.ts).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { blank, type Pixels } from '../src/pixels'
import type { Pack } from '../src/tools/context'
import { at, boxMask, clickMenu, found, mountEditor, stubBrowser } from './harness'

const dialog = vi.hoisted(() => ({ keepGrain: 0, opened: 0, upscaleOpened: 0 }))
vi.mock('@gladoffice/cutout/upscale-dialog', () => ({
  openDenoise: async () => {
    dialog.opened++
    return { keepGrain: dialog.keepGrain, estimateMs: 60_000 }
  },
  openUpscale: async () => {
    dialog.upscaleOpened++
    return null
  },
}))

/** the mocked model: every colour 0, the picture's alpha; with `hold`, it waits for `release()` */
const model = vi.hoisted(() => ({ hold: false, release: () => {}, runs: 0 }))
vi.mock('@gladoffice/cutout/upscale', () => ({
  jobTexts: async (_code: string, kind: string) => ({
    progress: (done: number, total: number) => `${kind} ${done} of ${total}`,
    closeStops: 'Smart Denoise is still running.',
    failed: () => 'Smart Denoise does not work on this device.',
  }),
  denoise: async (p: Pixels, opts: { onTiles?(done: number, total: number): void }) => {
    model.runs++
    opts.onTiles?.(0, 1)
    if (model.hold) await new Promise<void>((resolve) => (model.release = resolve))
    opts.onTiles?.(1, 1)
    const data = new Uint8ClampedArray(p.data)
    for (let i = 0; i < data.length; i += 4) data.fill(0, i, i + 3)
    return { width: p.width, height: p.height, data, ms: 10 }
  },
}))

beforeEach(() => {
  stubBrowser()
  dialog.keepGrain = 0
  dialog.opened = 0
  dialog.upscaleOpened = 0
  model.hold = false
  model.runs = 0
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** 4 × 2, every pixel (200, 100, 40), opaque */
function picture(): PictureDoc {
  const base = blank(4, 2)
  for (let i = 0; i < base.data.length; i += 4) base.data.set([200, 100, 40, 255], i)
  return new PictureDoc(4, 2, base)
}

/** a Filter menu command, as the filters pack brings them */
const filters: Pack = {
  tools: [],
  panels: [],
  commands: [{ id: 'blurry', name: 'gaussianBlur', menu: 'filter', dialog: true, run: () => {} }],
}

async function denoiseFromMenu($: (s: string) => Element | null) {
  await clickMenu($, 'filter')
  await fireEvent.click(await found($, '[data-pe-command-smartDenoise]'))
}

const slow = { timeout: 10_000 }

describe('Smart Denoise', () => {
  it('keep grain mixes the layer back and the selection keeps the rest', async () => {
    dialog.keepGrain = 50
    const doc = picture()
    doc.selection = boxMask(4, 2, [0, 0, 2, 2])
    const { edit, $ } = mountEditor({ doc, packs: [filters] })
    await denoiseFromMenu($)
    await waitFor(() => expect(doc.history.steps.length).toBe(1), slow)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['Smart Denoise'])
    // inside the selection: half the model's 0, half the layer
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([100, 50, 20, 255])
    // outside it: the layer as it was
    expect(at(doc.layers[0]!.pixels, 3, 1)).toEqual([200, 100, 40, 255])
    await edit(() => doc.undo())
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([200, 100, 40, 255])
  })

  it('the Filter menu ends with the Smart group', async () => {
    const { $ } = mountEditor({ packs: [filters] })
    await clickMenu($, 'filter')
    const panel = $('[data-pe-menu="filter"]')!
    const rows = [...panel.children]
    // Smart Denoise…, then Colorize… (docs/spec/image-editor.md, Colorize)
    expect(rows.at(-2)!.hasAttribute('data-pe-command-smartDenoise')).toBe(true)
    expect(rows.at(-2)!.textContent).toContain('Smart Denoise…')
    expect(rows.at(-1)!.hasAttribute('data-pe-command-colorize')).toBe(true)
    expect(rows.at(-1)!.textContent).toContain('Colorize…')
    expect(rows.at(-3)!.getAttribute('role')).toBe('separator')
    // Looks… first, on its own (Looks › The dialog), then the packs' filters
    expect(rows[0]!.hasAttribute('data-pe-command-looks')).toBe(true)
    expect(rows[2]!.hasAttribute('data-pe-command-blurry')).toBe(true)
  })

  it('a build without the denoise pack has no Smart Denoise row', async () => {
    vi.stubEnv('GLADOFFICE_DENOISE', 'off')
    const { $ } = mountEditor({ packs: [filters] })
    await clickMenu($, 'filter')
    expect($('[data-pe-command-smartDenoise]')).toBeNull()
  })

  it('one tiled job at a time: the other row shows the running job and its Cancel', async () => {
    model.hold = true
    const busy: (string | null)[] = []
    const { $ } = mountEditor({
      doc: picture(),
      packs: [filters],
      onBusy: (message) => busy.push(message),
    })
    await denoiseFromMenu($)
    await waitFor(() => expect(model.runs).toBe(1), slow)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('denoise 0 of 1'))
    // the notice is cleared, then Smart Upscale & Enhance… is chosen: no second job
    await clickMenu($, 'image')
    await fireEvent.click(await found($, '[data-pe-command-upscale]'))
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('denoise 0 of 1'))
    expect(dialog.upscaleOpened).toBe(0)
    expect($('[data-pe-long-cancel]')).not.toBeNull()
    expect(busy).toEqual(['Smart Denoise is still running.'])
  })

  it('smart jobs: the close question ends with the last running job, not with an open dialog', async () => {
    model.hold = true
    const busy: (string | null)[] = []
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [filters], onBusy: (message) => busy.push(message) })
    await denoiseFromMenu($)
    await waitFor(() => expect(model.runs).toBe(1), slow)
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
    // the job ended: Smart Upscale & Enhance's dialog opens and is cancelled
    await clickMenu($, 'image')
    await fireEvent.click(await found($, '[data-pe-command-upscale]'))
    await waitFor(() => expect(dialog.upscaleOpened).toBe(1))
    expect(busy).toEqual(['Smart Denoise is still running.', null])
  })

  it('smart denoise is one undo step, or a new layer when the layer changed', async () => {
    model.hold = true
    const doc = picture()
    const { edit, $ } = mountEditor({ doc, packs: [filters] })
    await denoiseFromMenu($)
    await waitFor(() => expect(model.runs).toBe(1), slow)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('denoise 0 of 1'))
    // the layer changes while the job runs
    await edit(() => doc.edit('fill' as never, (p) => p.data.fill(255), doc.layers[0]))
    model.release()
    await waitFor(() => expect(doc.layers).toHaveLength(2), slow)
    expect(doc.layers[1]!.name).toBe('Smart Denoise')
    expect(at(doc.layers[1]!.pixels, 0, 0)).toEqual([0, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 255, 255, 255])
    expect($('.pe-notice')!.textContent).toContain('while Smart Denoise ran')
  })
})
