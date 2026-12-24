// SPDX-License-Identifier: Apache-2.0
// Saving a .pptx off the main thread (docs/spec/pptx-mapping.md, Saving onto the original).
import { describe, expect, it, vi } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { registerArtboardCapabilities } from '../host/capabilities'
import { createDocument, createImage, createPage, createShape } from '../utils/factory'
import { saveHost } from '@gladoffice/pptx-artboard/save-host'
import { pptxSaver, type Picture, type ToSaver } from './pptxSaver'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const SVG = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E'

/** a worker in this realm: messages are cloned and delivered later, as in a browser */
class LocalWorker extends EventTarget {
  posted: ToSaver[] = []
  handle = saveHost((m) => queueMicrotask(() => this.emit(m)))
  emit(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: structuredClone(data) }))
  }
  postMessage(m: ToSaver) {
    this.posted.push(m)
    const copy = structuredClone(m)
    queueMicrotask(() => this.handle(copy))
  }
  terminate() {}
}

async function deck() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Saver' })
  doc.pages = [createPage(), createPage()]
  const { bytes } = await exportPptx(doc)
  const { doc: opened, source } = await importPptx(bytes)
  return { opened, base: { bytes, source, snapshot: structuredClone(opened) } }
}

describe('pptx saver', () => {
  it('saves in the worker and falls back to the page when it fails', async () => {
    // in the worker: pictures are asked of the page
    const { opened, base } = await deck()
    const worker = new LocalWorker()
    const loadImage = vi.fn(async (): Promise<Picture> => ({ bytes: PNG, ext: 'png' }))
    const saver = pptxSaver(base, loadImage, () => worker as unknown as Worker)
    const edited = structuredClone(opened)
    edited.pages[0]!.elements.push(createShape({ x: 10, y: 10, width: 200, height: 100 }))
    edited.pages[1]!.elements.push(createImage({ src: SVG, width: 100, height: 100 }))
    const { bytes, skipped } = await saver.save(edited)
    expect(skipped).toBe(0)
    expect(worker.posted.some((m) => m.kind === 'save')).toBe(true)
    expect(loadImage).toHaveBeenCalledWith(SVG)
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.elements.some((e) => e.type === 'shape')).toBe(true)
    expect(back.pages[1]!.elements.some((e) => e.type === 'image')).toBe(true)

    // a second save writes onto the first
    const { bytes: again } = await saver.save(structuredClone(edited))
    expect((await importPptx(again)).doc.pages[1]!.elements.length).toBe(
      back.pages[1]!.elements.length,
    )

    // a worker that fails: the save is done on the page
    const broken = new LocalWorker()
    broken.postMessage = (m: ToSaver) => {
      if (m.kind === 'save') queueMicrotask(() => broken.dispatchEvent(new Event('error')))
    }
    const fallback = pptxSaver(base, loadImage, () => broken as unknown as Worker)
    const { bytes: saved } = await fallback.save(edited)
    expect((await importPptx(saved)).doc.pages[0]!.elements.some((e) => e.type === 'shape')).toBe(
      true,
    )
    // and without workers at all
    const page = pptxSaver(base, loadImage, () => null)
    expect((await page.save(edited)).bytes.length).toBeGreaterThan(0)

    // a picture the page cannot give: the worker's save counts it for the notice
    const missing = pptxSaver(
      base,
      async () => null,
      () => new LocalWorker() as unknown as Worker,
    )
    expect((await missing.save(edited)).skipped).toBe(1)
  })

  it.each(['in the worker', 'on the page'])(
    'a save whose picture could not be loaded is refused, and the next one writes the picture (%s)',
    async (where) => {
      const { opened, base } = await deck()
      const loadImage = vi.fn(async (): Promise<Picture> => ({ bytes: PNG, ext: 'png' }))
      loadImage.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const saver = pptxSaver(base, loadImage, () =>
        where === 'in the worker' ? (new LocalWorker() as unknown as Worker) : null,
      )
      const edited = structuredClone(opened)
      edited.pages[0]!.elements.push(createImage({ src: SVG, width: 100, height: 100 }))
      await expect(saver.save(edited)).rejects.toThrow('Failed to fetch')
      const { bytes, skipped } = await saver.save(edited)
      expect(skipped).toBe(0)
      expect((await importPptx(bytes)).doc.pages[0]!.elements.map((e) => e.type)).toEqual(['image'])
    },
  )

  it('a worker that could not load a part of its code is replaced for the next save', async () => {
    const { opened, base } = await deck()
    const offline = new LocalWorker()
    const message = 'Failed to fetch dynamically imported module: /assets/model3d-a.js'
    offline.postMessage = (m: ToSaver) => {
      const data = { kind: 'failed', id: m.kind === 'save' ? m.id : 0, message }
      if (m.kind === 'save')
        queueMicrotask(() => offline.dispatchEvent(new MessageEvent('message', { data })))
    }
    const workers = [offline, new LocalWorker()]
    const saver = pptxSaver(
      base,
      async () => null,
      () => workers.shift() as unknown as Worker,
    )
    const edited = structuredClone(opened)
    edited.pages[0]!.elements.push(createShape({ x: 10, y: 10, width: 200, height: 100 }))
    await expect(saver.save(edited)).rejects.toThrow(message)
    const { bytes } = await saver.save(edited)
    expect((await importPptx(bytes)).doc.pages[0]!.elements).toHaveLength(1)
  })

  it("a save whose worker failed while the page's own copy cannot load is refused, and the next save works", async () => {
    const { opened, base } = await deck()
    const broken = new LocalWorker()
    broken.postMessage = (m: ToSaver) => {
      if (m.kind === 'save') queueMicrotask(() => broken.dispatchEvent(new Event('error')))
    }
    // a browser keeps an import that failed as failed for as long as the page is open
    registerArtboardCapabilities({ pptx: () => Promise.reject(new TypeError('Failed to fetch')) })
    const workers = [broken, new LocalWorker()]
    const saver = pptxSaver(
      base,
      async () => null,
      () => workers.shift() as unknown as Worker,
    )
    const edited = structuredClone(opened)
    edited.pages[0]!.elements.push(createShape({ x: 10, y: 10, width: 200, height: 100 }))
    await expect(saver.save(edited)).rejects.toThrow('Failed to fetch')
    const { bytes } = await saver.save(edited)
    expect((await importPptx(bytes)).doc.pages[0]!.elements).toHaveLength(1)
  })
})
