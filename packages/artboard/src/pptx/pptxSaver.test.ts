// SPDX-License-Identifier: Apache-2.0
// Saving a .pptx off the main thread (docs/spec/pptx-mapping.md, Saving onto the original).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { registerArtboardCapabilities } from '../host/capabilities'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { plainCopy } from '../utils/plain-copy'
import { saveHost } from '@gladoffice/pptx-artboard/save-host'
import { pptxSaver, savePptxCopy, type Picture, type ToSaver } from './pptxSaver'
import { validatePptx, xmllintAvailable } from '../../../../tools/ooxml-validate/validate-pptx.mjs'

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
  it("a copy is written onto the opened file, and the deck's own saves do not see it", async () => {
    const path = resolve(import.meta.dirname, '../../../../fixtures/slides/05-charts.pptx')
    const bytes = new Uint8Array(readFileSync(path))
    const { doc, source } = await importPptx(bytes)
    doc.pages[0]!.elements.push(createText({ text: 'Ours' }))
    const base = { bytes, source, snapshot: plainCopy({ ...doc }) }
    base.snapshot.pages[0]!.elements.pop()
    const worker = new LocalWorker()
    const ended = vi.spyOn(worker, 'terminate')
    const text = (file: Uint8Array) => strFromU8(unzipSync(file)['ppt/slides/slide1.xml']!)
    const saver = pptxSaver(
      base,
      async () => null,
      () => null,
    )

    const translated = plainCopy(doc)
    const added = translated.pages[0]!.elements.at(-1)!
    if (added.type === 'text') added.text = 'Notre'
    const copy = await savePptxCopy(
      translated,
      base,
      async () => null,
      () => worker as unknown as Worker,
    )
    expect(ended).toHaveBeenCalledOnce()
    expect(text(copy.bytes)).toContain('Notre')
    expect(text(copy.bytes)).not.toContain('Ours')
    const charts = (file: Uint8Array) =>
      Object.keys(unzipSync(file)).filter((name) => /(charts|embeddings).*\w$/.test(name))
    expect(charts(copy.bytes)).toEqual(charts(bytes))
    expect(text((await saver.save(doc)).bytes)).toContain('Ours')
  })

  it('reads what the charts of copied slides take along, in the worker only', async () => {
    const path = resolve(import.meta.dirname, '../../../../fixtures/slides/05-charts.pptx')
    const bytes = new Uint8Array(readFileSync(path))
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: doc }
    const worker = new LocalWorker()
    const saverOn = (w: unknown) =>
      pptxSaver(
        base,
        async () => null,
        () => w as Worker | null,
      )
    const saver = saverOn(worker)
    const pages = [doc.pages[0]!]
    const objects = await saver.objects(pages)
    expect(Object.keys(objects).length).toBeGreaterThan(0)
    expect(await saverOn(null).objects(pages)).toEqual({})
    // a worker that fails leaves the copy without them
    worker.postMessage = () => void worker.dispatchEvent(new Event('error'))
    expect(await saver.objects(pages)).toEqual({})
  })

  it('a slide duplicated in the editor keeps its SmartArt, after Undo and Redo too', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../../fixtures/slides/06-smartart.pptx')),
    )
    const { doc, source } = await importPptx(bytes)
    editor.loadDoc(doc)
    const base = { bytes, source, snapshot: plainCopy(editor.doc) }
    const worker = () => new LocalWorker() as unknown as Worker
    editor.duplicatePages([0])
    // the title goes, and the copy gets three texts of its own and another layout
    editor.mapDocument((d) => {
      const page = d.pages[1]!
      page.elements = page.elements.filter((e) => e.type === 'group')
      for (const y of [100, 200, 300]) page.elements.push(createText({ text: 'New', y }))
      page.layout = d.layouts!.find((l) => l.id !== page.layout)!.id
    })
    const copy = editor.doc.pages[1]!.id
    editor.undo()
    editor.undo()
    expect(editor.doc.pages.some((p) => p.id === copy)).toBe(false)
    editor.redo()
    editor.redo()
    expect(editor.doc.pages[1]!.id).toBe(copy)
    const count = ({ bytes }: { bytes: Uint8Array }) =>
      Object.entries(unzipSync(bytes)).filter(
        ([name, xml]) => /slides\/slide\d+\.xml$/.test(name) && /dgm:relIds/.test(strFromU8(xml)),
      ).length
    const before = count({ bytes })
    for (const createWorker of [worker, () => null]) {
      const saver = pptxSaver(base, async () => null, createWorker)
      const saved = await saver.save(plainCopy(editor.doc))
      expect(count(saved)).toBe(before + 1)
      expect(saved.skipped).toBe(0)
    }
  })

  describe('a slide cut and pasted in the editor is saved as the slide it was', () => {
    const open = async (name: string) => {
      const path = resolve(import.meta.dirname, '../../../../fixtures/slides', name)
      const bytes = new Uint8Array(readFileSync(path))
      const { doc, source } = await importPptx(bytes)
      editor.loadDoc(doc)
      // a link to the slide that is cut, from the one before it
      const second = editor.doc.pages[1]
      editor.mapDocument((d) => {
        d.pages[0]!.elements.push(createText({ text: 'Go', link: { page: second!.id } }))
      })
      const saver = pptxSaver(
        { bytes, source, snapshot: plainCopy({ ...doc }) },
        async () => null,
        () => new LocalWorker() as unknown as Worker,
      )
      const { bytes: before } = await saver.save(plainCopy(editor.doc))
      return { saver, before, cut: second!.id }
    }
    const parts = (file: Uint8Array) => {
      const zip = unzipSync(file)
      const text = (name: string) => strFromU8(zip[name]!)
      const rels = text('ppt/_rels/presentation.xml.rels')
      const order = [...text('ppt/presentation.xml').matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map(
        ([, id]) =>
          [...rels.matchAll(/<Relationship [^>]*>/g)]
            .map(([tag]) => tag)
            .find((tag) => tag.includes(`Id="${id}"`))!
            .match(/Target="\/?(?:ppt\/)?([^"]+)"/)![1]!,
      )
      return { names: Object.keys(zip).sort(), order, text }
    }
    /** nothing but the order, and the slide's ground, is another */
    const shapes = (xml: string) => xml.slice(xml.indexOf('<p:spTree>'), xml.indexOf('</p:spTree>'))
    const valid = async (file: Uint8Array) => {
      if (xmllintAvailable()) expect(await validatePptx(file)).toEqual([])
    }

    it.each([
      ['05-charts.pptx', 'theme'],
      ['05-charts.pptx', 'source'],
      ['06-smartart.pptx', 'theme'],
      ['06-smartart.pptx', 'source'],
      ['10-notes-sections-links.pptx', 'source'],
    ] as const)('%s, pasted with the formatting of its %s', async (name, mode) => {
      const { saver, before, cut } = await open(name)
      const was = parts(before)
      editor.copyPage(1)
      editor.deletePage(1)
      editor.pastePages(editor.doc.pages.length - 1, mode)
      expect(editor.page.id).toBe(cut)
      const saved = await saver.save(plainCopy(editor.doc))
      const now = parts(saved.bytes)
      const [first, second, ...rest] = was.order
      expect(now.order).toEqual([first, ...rest, second])
      expect(now.names).toEqual(was.names)
      expect(shapes(now.text(`ppt/${second}`))).toBe(shapes(was.text(`ppt/${second}`)))
      const rels = (slide: string) => `ppt/${slide.replace('slides/', 'slides/_rels/')}.rels`
      for (const slide of was.order) expect(now.text(rels(slide))).toBe(was.text(rels(slide)))
      expect(saved.skipped).toBe(0)
      await valid(saved.bytes)
      const back = (await importPptx(saved.bytes)).doc.pages
      expect(back[0]!.elements.at(-1)!.link).toEqual({ page: back.at(-1)!.id })
      // and back again by Undo
      editor.undo()
      editor.undo()
      const undone = parts((await saver.save(plainCopy(editor.doc))).bytes)
      expect(undone.order).toEqual(was.order)
      expect(undone.names).toEqual(was.names)
    })

    it('saved without it in between, it comes back with its charts and the link to it', async () => {
      const { saver, before, cut } = await open('05-charts.pptx')
      const count = (file: Uint8Array) =>
        parts(file).names.filter((n) => /(charts\/chart|embeddings\/)[^/]*$/.test(n)).length
      const read = vi.fn(saver.objects)
      editor.slideObjects = read
      editor.copyPage(1)
      await read.mock.results[0]!.value
      editor.slideObjects = null
      editor.deletePage(1)
      const without = await saver.save(plainCopy(editor.doc))
      expect(count(without.bytes)).toBeLessThan(count(before))
      editor.pastePages(0)
      expect(editor.page.id).toBe(cut)
      const saved = await saver.save(plainCopy(editor.doc))
      expect(count(saved.bytes)).toBe(count(before))
      await valid(saved.bytes)
      const back = (await importPptx(saved.bytes)).doc.pages
      expect(back[0]!.elements.at(-1)!.link).toEqual({ page: back[1]!.id })
      // a second paste is a slide of its own, with charts of its own
      editor.pastePages(1)
      const twice = await saver.save(plainCopy(editor.doc))
      expect(count(twice.bytes)).toBeGreaterThan(count(saved.bytes))
      await valid(twice.bytes)
    })
  })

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

    // the same document again is the file just made: no picture is drawn a second time
    const { bytes: again } = await saver.save(structuredClone(edited))
    expect(again).toEqual(bytes)
    expect(loadImage).toHaveBeenCalledOnce()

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
