// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Saving in the Image tab (docs/spec/image-editor.md, Full image editor → Formats;
// usability review, 2026-11-13): the Quality card of a Save As sits in the middle of the
// canvas, and a layered image saved to a flat format says once that the layers are not in it.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import type { FormatRequest } from '../src/formats/formats.worker'
import { mountEditor } from '../src/shell.svelte'
import { found, press, stubBrowser } from './harness'
import { pick } from './pick'

// the format worker, without a worker: what it was asked
const requests = vi.hoisted(() => [] as unknown[])
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) => {
    requests.push(request)
    return { bytes: new Uint8Array([1, 2, 3]) }
  },
}))

beforeEach(() => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData() {}, fillRect() {}, drawImage() {} }
      }
      async convertToBlob(options?: { type?: string }) {
        return new Blob([new Uint8Array([1, 2, 3])], { type: options?.type ?? 'image/png' })
      }
    },
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

async function open() {
  const container = document.createElement('div')
  document.body.append(container)
  const context = {
    platform: {} as Platform,
    lang: 'en',
    onDirty() {},
    onTitle() {},
    exportFile: async () => {},
  } as unknown as EditorContext
  const handle = await mountEditor(container, context)
  onTestFinished(() => handle.dispose())
  const notice = () => {
    const el = container.querySelector<HTMLElement>('.pe-notice')
    return el && !el.hidden ? (el.textContent ?? '') : ''
  }
  return { container, handle, notice }
}
const file = (name: string, mimeType: string): OfficeFile => ({
  id: 'f',
  name,
  bytes: new Uint8Array([1]),
  mimeType,
  lastModified: 1,
})

describe('saving', () => {
  it('the Quality card of a Save As sits in the middle of the canvas', async () => {
    const { container, handle } = await open()
    const saving = handle.save({ format: 'jpeg' }).catch((error: Error) => error)
    const card = await found((s) => container.querySelector(s), '[data-pe-dialog]', 10_000)
    expect(card.classList.contains('pe-dialog-centred')).toBe(true)
    await press('Escape')
    expect(((await saving) as Error).name).toBe('AbortError')
  })

  it('an AI Save As JPEG takes the last quality without the dialog', async () => {
    const { container, handle } = await open()
    const convert = vi.spyOn(
      OffscreenCanvas.prototype as unknown as { convertToBlob(o?: object): Promise<Blob> },
      'convertToBlob',
    )
    // the default: no dialog, quality 90
    const first = await handle.save({ format: 'jpeg', agent: true })
    expect(first.name).toMatch(/\.jpg$/)
    expect(container.querySelector('[data-pe-dialog]')).toBeNull()
    expect(convert).toHaveBeenLastCalledWith({ type: 'image/jpeg', quality: 0.9 })
    // the user's own Save As asks; it chooses 40
    const saving = handle.save({ format: 'jpeg' })
    const slider = await vi.waitFor(() => {
      const found = container.querySelector<HTMLInputElement>('[data-pe-quality-slider]')
      expect(found).not.toBeNull()
      return found!
    })
    slider.value = '40'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    container.querySelector<HTMLButtonElement>('[data-pe-quality-ok]')!.click()
    handle.saved!(await saving)
    // the AI's next JPEG takes 40, again without the dialog
    await handle.save({ format: 'jpeg', agent: true })
    expect(container.querySelector('[data-pe-dialog]')).toBeNull()
    expect(convert).toHaveBeenLastCalledWith({ type: 'image/jpeg', quality: 0.4 })
  })

  it('the save options are remembered per type and an AI save takes them', async () => {
    const { container, handle } = await open()
    const asked = () => requests.at(-1) as Record<string, unknown>
    // the AI's PNG: full color by default, the canvas's own PNG, no card
    requests.length = 0
    await handle.save({ format: 'png', agent: true })
    expect(container.querySelector('[data-pe-dialog]')).toBeNull()
    expect(requests).toEqual([])
    // the user's Save As PNG shows the card; 64 colors with dithering
    const saving = handle.save({ format: 'png' })
    const colors = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-pe-save-colors]')
      expect(found).not.toBeNull()
      return found!
    })
    pick(colors, 64)
    await vi.waitFor(() =>
      expect(container.querySelector<HTMLInputElement>('[data-pe-save-dither]')!.disabled).toBe(
        false,
      ),
    )
    container.querySelector<HTMLInputElement>('[data-pe-save-dither]')!.click()
    container.querySelector<HTMLButtonElement>('[data-pe-quality-ok]')!.click()
    handle.saved!(await saving)
    expect(asked()).toMatchObject({ op: 'encode-png', colors: 64, dither: true })
    // a TIFF copy with LZW
    const tiff = handle.save({ format: 'tiff' })
    const compression = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-pe-save-compression]')
      expect(found).not.toBeNull()
      return found!
    })
    pick(compression, 'lzw')
    container.querySelector<HTMLButtonElement>('[data-pe-quality-ok]')!.click()
    await tiff
    expect(asked()).toMatchObject({ op: 'encode-tiff', compression: 'lzw' })
    // the AI's next saves take the choices of each type, without the card
    requests.length = 0
    await handle.save({ format: 'png', agent: true })
    await handle.save({ format: 'tiff', agent: true })
    expect(container.querySelector('[data-pe-dialog]')).toBeNull()
    expect(requests).toMatchObject([
      { op: 'encode-png', colors: 64, dither: true },
      { op: 'encode-tiff', compression: 'lzw' },
    ])
    // the card starts at them again
    const again = handle.save({ format: 'png' })
    await vi.waitFor(() =>
      expect(container.querySelector<HTMLButtonElement>('[data-pe-save-colors]')?.value).toBe('64'),
    )
    await press('Escape')
    await again.catch(() => {})
  })

  it('a layered image saved to a flat format says the layers are not in the file', async () => {
    const { handle, notice } = await open()
    // one layer: nothing to say
    handle.saved!(file('one.png', 'image/png'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(notice()).toBe('')
    // a second layer; a PSD keeps them, a PNG does not
    await press('N', { ctrlKey: true, altKey: true, shiftKey: true })
    handle.saved!(file('two.psd', 'image/vnd.adobe.photoshop'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(notice()).toBe('')
    handle.saved!(file('two.png', 'image/png'))
    await vi.waitFor(() => expect(notice()).toMatch(/flat image.*PSD/))
  })

  it('a still GIF saved with a second layer says so too', async () => {
    const { handle, notice } = await open()
    await press('N', { ctrlKey: true, altKey: true, shiftKey: true })
    // an AI's Save As writes one picture too
    requests.length = 0
    const saved = await handle.save({ format: 'gif', agent: true })
    const [asked] = requests as { op: string; layers: unknown[] }[]
    expect(asked!.op).toBe('encode-gif')
    expect(asked!.layers).toHaveLength(1)
    handle.saved!(saved)
    await vi.waitFor(() => expect(notice()).toMatch(/flat image.*PSD/))
  })
})
