// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save As ICO is an export (docs/spec/image-editor.md, Full image editor → Formats, ICO
// out): the icon is written and the picture and its tab stay as they were.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { mountEditor } from '../src/shell.svelte'
import { encodeLayers } from '../src/codec'
import { toldBy } from '../src/formats/losses'
import { press, solid, stubBrowser } from './harness'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/** the browser's canvas, faked: it writes the type asked, a PNG signature for PNG */
function fakeCanvas() {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          putImageData() {},
          drawImage() {},
          fillRect() {},
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
        }
      }
      async convertToBlob({ type = 'image/png' }: { type?: string } = {}) {
        return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, this.width & 255])], { type })
      }
    },
  )
}

describe('ICO export', () => {
  it('Save As ICO writes the icon and leaves the picture and its tab as they were', async () => {
    stubBrowser()
    fakeCanvas()
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
    const container = document.createElement('div')
    document.body.append(container)
    const onDirty = vi.fn()
    const onTitle = vi.fn()
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty,
      onTitle,
      exportFile: async () => {},
    } as unknown as EditorContext
    const handle = await mountEditor(container, context)
    expect(handle.saveFormats!().find((f) => f.id === 'ico')?.export).toBe(true)
    // an edit, so the picture is unsaved
    await press('i', { ctrlKey: true })
    await vi.waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true))
    onTitle.mockClear()
    onDirty.mockClear()

    const icon = await handle.save({ format: 'ico' })
    expect(icon.name).toBe('Untitled.ico')
    expect(icon.mimeType).toBe('image/x-icon')
    // an icon directory of four PNG pictures
    expect([...icon.bytes.subarray(0, 6)]).toEqual([0, 0, 1, 0, 4, 0])
    // the picture keeps its size, the tab its name and its unsaved state
    expect(container.textContent).toContain('1200 × 800 px')
    expect(onTitle).not.toHaveBeenCalled()
    expect(onDirty).not.toHaveBeenCalledWith(false)
    // the next Save writes the picture in its own format again
    const again = await handle.save()
    expect([again.name, again.mimeType]).toEqual(['Untitled.png', 'image/png'])
    handle.dispose()
  })

  it('an icon saves with the sizes the opened one had', async () => {
    stubBrowser()
    fakeCanvas()
    const pixels = solid(24, 24, [1, 2, 3, 255])
    const layers = [{ name: 'a', visible: true, opacity: 1, pixels }]
    const icon = await encodeLayers(layers, 24, 24, 'image/x-icon', { sizes: [16, 24] })
    const { chosen } = toldBy(new Uint8Array(await icon.arrayBuffer()))
    expect(chosen).toEqual([['image/x-icon', { sizes: [16, 24] }]])
  })

  it('an icon enlarged since it was opened also gets the sizes it now has', async () => {
    stubBrowser()
    fakeCanvas()
    const pixels = solid(100, 80, [1, 2, 3, 255])
    const layers = [{ name: 'a', visible: true, opacity: 1, pixels }]
    const icon = await encodeLayers(layers, 100, 80, 'image/x-icon', { sizes: [16] })
    const { chosen } = toldBy(new Uint8Array(await icon.arrayBuffer()))
    expect(chosen).toEqual([['image/x-icon', { sizes: [16, 32, 48, 100] }]])
  })

  it('Save As in another format writes a copy and the picture keeps its name and format', async () => {
    stubBrowser()
    fakeCanvas()
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
    const container = document.createElement('div')
    document.body.append(container)
    const onTitle = vi.fn()
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty: vi.fn(),
      onTitle,
      exportFile: async () => {},
    } as unknown as EditorContext
    const handle = await mountEditor(container, context)
    await press('i', { ctrlKey: true })

    const copy = await handle.save({ format: 'bmp' })
    expect([copy.name, copy.mimeType]).toEqual(['Untitled.bmp', 'image/bmp'])
    expect(onTitle).not.toHaveBeenCalledWith('Untitled.bmp')
    // the shell wrote a copy and never called saved: the next Save is the picture's own
    const again = await handle.save()
    expect([again.name, again.mimeType]).toEqual(['Untitled.png', 'image/png'])
    // a file the shell adopts (a never-saved picture) names the picture from then on
    const adopted = await handle.save({ format: 'bmp' })
    handle.saved!(adopted)
    const next = await handle.save()
    expect([next.name, next.mimeType]).toEqual(['Untitled.bmp', 'image/bmp'])
    handle.dispose()
  })
})
