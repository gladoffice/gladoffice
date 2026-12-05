// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { ensureFont } from '@gladoffice/fonts'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { patchFrom } from '../src/clone'
import { PictureDoc } from '../src/doc'
import { decodeTga, encodeTga } from '../src/formats/tga'
import { PACKS } from '../src/packs'
import { turnImage } from '../src/size/turn'
import type { PatchRequest } from '../src/patch.worker'
import { inpaint } from '../src/patchmatch'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { commitText } from '../src/text/commit'
import { enqueueLayer } from '../src/editor/command-queue.svelte'
import { applyFilter, type FilterValues } from '../src/filters/filter'
import gaussianBlur from '../src/filters/gaussian-blur'
import {
  at,
  boxes,
  boxMask,
  clickMenu,
  found,
  mountEditor,
  press,
  solid,
  stubBrowser,
} from './harness'
import { clickPixel, openTab, pointer, slow } from './tab-harness'

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))
// the opened 40 × 30 pictures stay out of Pixel art mode, which a small opened picture starts
// in (Pixel art): these tests use the default tools and their options (tests/pixel-art.test.ts)
vi.mock('../src/pixel/mode', async (actual) => ({
  ...(await actual<typeof import('../src/pixel/mode')>()),
  opened: async () => {},
}))
// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: never) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const blue = [0, 0, 255, 255]
const red = [255, 0, 0, 255]
const black = [0, 0, 0, 255]
const white = [255, 255, 255, 255]

// A single red pixel to remove with a fill or a Patch.
function speck() {
  const picture = solid(40, 30, blue)
  picture.data.set(red, (15 * 40 + 20) * 4)
  return picture
}

type Tab = Awaited<ReturnType<typeof openTab>>

async function choose({ $ }: Pick<Tab, '$'>, group: string, tool: string) {
  await fireEvent.contextMenu(await found($, `[data-pe-group="${group}"]`))
  await fireEvent.click(await found($, `[data-pe-flyout-tool="${tool}"]`, slow.timeout))
}

async function selectSpeck({ $, canvas }: Tab) {
  await fireEvent.click(await found($, '[data-pe-tool="selectRect"]'))
  pointer(canvas, 'pointerdown', 16, 11)
  pointer(canvas, 'pointermove', 24, 19)
  pointer(canvas, 'pointerup', 24, 19)
  await Promise.resolve()
}

// Let the real worker algorithm answer on demand, after its caller has yielded.
function patchWorker(autoReply = false) {
  let reply = () => {}
  const posted = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: { data: Uint8ClampedArray } }) => void
      terminate() {}
      postMessage({ picture, hole, shift }: PatchRequest) {
        posted(shift)
        reply = () => {
          if (shift) patchFrom(picture, hole, ...shift)
          else inpaint(picture, hole, 1)
          this.onmessage?.({ data: { data: picture.data } })
        }
        if (autoReply) reply()
      }
    },
  )
  return { posted, reply: () => reply() }
}

async function pendingPaste(canvas: HTMLElement, picture?: ReturnType<typeof solid>) {
  const paste = picture ?? solid(40, 30, [0, 0, 0, 0])
  if (!picture) paste.data.set(white, 4)
  const file = new File([encodeTga(paste).slice()], 'paste.tga', { type: 'image/x-tga' })
  const bytes = await file.arrayBuffer()
  let decode = () => {}
  const read = vi.spyOn(file, 'arrayBuffer').mockImplementation(
    () =>
      new Promise((resolve) => {
        decode = () => resolve(bytes)
      }),
  )
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { files: [file] } })
  canvas.dispatchEvent(event)
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce(), slow)
  return decode
}

beforeEach(stubBrowser)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface FillCase {
  name: string
  pixel: number[]
  corner?: number[]
  worker?: boolean
  prepare(tab: Tab): Promise<() => void | Promise<unknown>>
}

const fills: FillCase[] = [
  {
    name: 'Paint bucket',
    pixel: black,
    async prepare(tab) {
      await choose(tab, 'fill', 'bucket')
      await found(tab.$, '[data-pe-tolerance]')
      return () => clickPixel(tab.canvas, 20, 15)
    },
  },
  {
    name: 'Fill with foreground',
    pixel: black,
    corner: black,
    async prepare() {
      return () => press('Backspace', { altKey: true })
    },
  },
  {
    name: 'Fill path',
    pixel: black,
    async prepare({ $, canvas }) {
      await press('p')
      const fill = await found($, '[data-pe-pen-fill]', slow.timeout)
      for (const [x, y] of [
        [15, 10],
        [25, 10],
        [20, 22],
      ] as const) {
        clickPixel(canvas, x, y)
        await vi.dynamicImportSettled()
      }
      return () => fireEvent.click(fill)
    },
  },
  {
    name: 'Content-aware fill',
    pixel: blue,
    worker: true,
    async prepare(tab) {
      await selectSpeck(tab)
      await clickMenu(tab.$, 'select')
      return () => fireEvent.click(tab.$('[data-pe-menu-fill]')!)
    },
  },
  {
    name: 'Content-aware fill outline',
    pixel: blue,
    worker: true,
    async prepare(tab) {
      await choose(tab, 'healing', 'contentAwareFill')
      return () => {
        pointer(tab.canvas, 'pointerdown', 16, 11)
        pointer(tab.canvas, 'pointermove', 24, 11)
        pointer(tab.canvas, 'pointermove', 24, 19)
        pointer(tab.canvas, 'pointermove', 16, 19)
        pointer(tab.canvas, 'pointerup', 16, 19)
      }
    },
  },
  {
    name: 'Spot healing brush',
    pixel: blue,
    worker: true,
    async prepare(tab) {
      await choose(tab, 'healing', 'spotHeal')
      await found(tab.$, '[data-pe-size]')
      return () => clickPixel(tab.canvas, 20, 15)
    },
  },
]

it.each(fills)('$name fills its original layer after paste and before Save', async (fill) => {
  const tab = await openTab(speck())
  const worker = patchWorker()
  const start = await fill.prepare(tab)
  const decode = await pendingPaste(tab.canvas)
  await start()
  const saving = tab.handle.save()
  if (fill.worker) {
    await vi.dynamicImportSettled()
    await nextPaint()
    expect(worker.posted).not.toHaveBeenCalled()
  }
  decode()
  if (fill.worker) {
    await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
    worker.reply()
  }
  const pixels = decodeTga((await saving).bytes)
  expect(at(pixels, 20, 15)).toEqual(fill.pixel)
  expect(at(pixels, 1, 0)).toEqual(white)
  await fireEvent.click(await found(tab.$, '[data-pe-layer="1"] .pe-eye'))
  const original = decodeTga((await tab.handle.save()).bytes)
  expect(at(original, 20, 15)).toEqual(fill.pixel)
  expect(at(original, 0, 0)).toEqual(fill.corner ?? blue)
  await press('z', { ctrlKey: true }) // show the paste again
  await press('z', { ctrlKey: true }) // undo just the fill
  const undone = decodeTga((await tab.handle.save()).bytes)
  expect(at(undone, 20, 15)).toEqual(red)
  expect(at(undone, 1, 0)).toEqual(white)
})

it.each(['Layer menu', 'Brush confirmation'])(
  '%s Rasterize waits for the font and keeps the restyled text pixels',
  async (via) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    })
    const doc = new PictureDoc(40, 30)
    await commitText(
      { doc },
      {
        value: 'A',
        x: 2,
        y: 2,
        size: 4,
        font: 'Arial',
        bold: false,
        color: '#ff0000',
        box: { css: '', extra: {} },
      },
    )
    const layer = doc.layer
    const { edit, $ } = mountEditor({ doc })
    let loaded = () => {}
    const load = vi.fn(() => new Promise<void>((resolve) => (loaded = resolve)))
    vi.mocked(ensureFont).mockImplementationOnce(load)
    await press('t')
    const size = await found<HTMLInputElement>($, '[data-pe-font-size]')
    expect(size.value).toBe('4')
    size.value = '12'
    await fireEvent.input(size)
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce())
    if (via === 'Layer menu') {
      await clickMenu($, 'layer')
      await fireEvent.click($('[data-pe-rasterize-layer]')!)
    } else {
      await press('b')
      clickPixel($('[data-pe-canvas]')!, 20, 15)
      expect($('[data-pe-rasterize-question]')).toBeNull()
      loaded()
      await vi.waitFor(() => expect(layer.text?.spec.size).toBe(12))
      clickPixel($('[data-pe-canvas]')!, 20, 15)
      await fireEvent.click(
        await found($, '[data-pe-rasterize-question] [data-pe-question-primary]'),
      )
    }
    if (via === 'Layer menu') {
      expect(layer.text?.spec.size).toBe(4)
      expect(at(layer.pixels, 12, 8)[3]).toBe(0)
      loaded()
    }
    await vi.waitFor(() => expect(layer.text).toBeUndefined())
    expect(at(layer.pixels, 12, 8)).toEqual(red)
    await edit(() => doc.undo())
    expect(layer.text?.spec.size).toBe(12)
  },
)

async function holdPatch() {
  const tab = await openTab(speck())
  await selectSpeck(tab)
  await choose(tab, 'healing', 'patch')
  pointer(tab.canvas, 'pointerdown', 20, 15)
  pointer(tab.canvas, 'pointermove', 29, 15)
  return tab
}

it('a second Patch press is ignored while Save waits for the first release', async () => {
  const { canvas, handle } = await holdPatch()
  const worker = patchWorker()
  pointer(canvas, 'pointerup', 29, 15)
  // The blend's module has yet to load and take its hold.
  pointer(canvas, 'pointerdown', 20, 15)
  pointer(canvas, 'pointermove', 20, 25)
  const saved = vi.fn()
  const saving = handle.save().then((file) => {
    saved()
    return file
  })
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledWith([9, 0]))
  expect(saved).not.toHaveBeenCalled()
  worker.reply()
  expect(at(decodeTga((await saving).bytes), 20, 15)).toEqual(blue)
  expect(worker.posted).toHaveBeenCalledOnce()
  pointer(canvas, 'pointerup', 20, 25)
})

it("stopping an agent run ends its wait for a held tool's release and the next edit works", async () => {
  const { handle } = await holdPatch()
  const worker = patchWorker()
  const agent = handle.agent!
  await agent.beginRun({ runId: 'r', attachmentIds: [] })
  const batch = agent.execute({
    runId: 'r',
    call: { id: 'c', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#00ff00' }] } },
  })
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledWith([9, 0]))
  await agent.endRun({ runId: 'r' })
  expect(await batch).toMatchObject({ ok: false })
  worker.reply()
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(blue)
  await press('Backspace', { altKey: true })
  const pixels = decodeTga((await handle.save()).bytes)
  expect(at(pixels, 20, 15)).toEqual(black)
  expect(at(pixels, 0, 0)).toEqual(blue)
})

function pendingCopy(canvas: HTMLElement) {
  let finish = () => {}
  const write = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
  vi.stubGlobal('navigator', { ...navigator, clipboard: { write } })
  vi.stubGlobal('ClipboardItem', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
  canvas.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }))
  expect(write).toHaveBeenCalledOnce()
  return () => finish()
}

function pictureEditor(picture = speck()) {
  const doc = new PictureDoc(picture.width, picture.height, picture)
  const { $, component } = mountEditor({ doc, packs: PACKS })
  const canvas = $('[data-pe-canvas]')!
  return {
    $,
    canvas,
    doc,
    component,
    edit: component.context().enqueue,
    settled: () => component.enqueue(() => {}),
  }
}

it('Spot healing cancels after a quarter turn while paste decodes', async () => {
  const picture = solid(256, 128, blue)
  picture.data.set(red, (55 * 256 + 61) * 4)
  const tab = pictureEditor(picture)
  const { doc, canvas, settled } = tab
  const worker = patchWorker(true)
  await choose(tab, 'healing', 'spotHeal')
  await found(tab.$, '[data-pe-size]')
  const paste = solid(128, 256, blue)
  paste.data.set(red, (61 * 128 + 72) * 4)
  let rotate!: () => void
  const rotatedTurn = tab.edit(() => turnImage(doc, 'right'), {
    ready: new Promise<void>((r) => {
      rotate = r
    }),
  })
  const decode = await pendingPaste(canvas, paste)
  // At 100% in the 400 × 300 viewport, this is (200, 30) on the original canvas.
  const dab = { clientX: 272, clientY: 116, pointerId: 1, button: 0 }
  await fireEvent.pointerDown(canvas, { ...dab, buttons: 1 })
  await fireEvent.pointerUp(canvas, { ...dab, buttons: 0 })
  rotate()
  await rotatedTurn
  const rotated = doc.layer.pixels.data.slice()
  decode()
  await settled()
  expect(worker.posted).not.toHaveBeenCalled()
  expect(doc.layers[0]!.pixels.data).toEqual(rotated)
  expect(at(doc.layer.pixels, 72, 61)).toEqual(red)
  expect(doc.history.steps.map((s) => s.label)).toEqual(['rotateRight', 'paste'])
})

it('a half turn cancels a waiting Rasterize', async () => {
  const { $, doc, canvas, component, settled } = pictureEditor()
  const layer = doc.layer
  layer.text = {
    spec: {
      value: 'A',
      x: 20,
      y: 15,
      size: 1,
      font: 'Arial',
      bold: false,
      color: '#ff0000',
      box: { css: '', extra: {} },
    },
    box: [20, 15, 21, 16],
  }
  const text = layer.text
  let rotate!: () => void
  const rotated = component.context().enqueue(() => turnImage(doc, 'half'), {
    ready: new Promise<void>((r) => {
      rotate = r
    }),
  })
  const finish = pendingCopy(canvas)
  await clickMenu($, 'layer')
  await fireEvent.click($('[data-pe-rasterize-layer]')!)
  rotate()
  await rotated
  finish()
  await settled()
  expect(layer.text).toBe(text)
  expect(doc.history.last?.label).toBe('rotate180')
})

it('removing the requested layer cancels a waiting fill', async () => {
  const { edit, doc, canvas, settled } = pictureEditor()
  const target = await edit(() => doc.addLayer(solid(40, 30, white), 'Top'))
  let remove!: () => void
  const removed = edit(() => doc.removeLayer(), {
    ready: new Promise<void>((r) => {
      remove = r
    }),
  })
  const finish = pendingCopy(canvas)
  await press('Backspace', { altKey: true })
  remove()
  await removed
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect(at(target.pixels, 20, 15)).toEqual(white)
  expect(doc.history.last?.label).toBe('deleteLayer')
})

it('Content-aware fill finishes a Brush stroke started while Copy is pending', async () => {
  const { edit, doc, canvas, settled, $ } = pictureEditor()
  const worker = patchWorker()
  await press('b')
  await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
  const finish = pendingCopy(canvas)
  await clickMenu($, 'select')
  await fireEvent.click($('[data-pe-menu-fill]')!)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  finish()
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
  const beforeReply = doc.history.last?.label
  worker.reply()
  pointer(canvas, 'pointerup', 20, 15, 1)
  await settled()
  expect(beforeReply).toBe('brush')
  expect(at(doc.layer.pixels, 20, 15)).toEqual(blue)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(black)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it('Undo waits for Spot healing and preserves the earlier Brush edit', async () => {
  const tab = pictureEditor()
  const { doc, canvas, settled } = tab
  const worker = patchWorker()
  await press('b')
  pointer(canvas, 'pointerdown', 1, 1, 1)
  pointer(canvas, 'pointerup', 1, 1, 1)
  await settled()
  await choose(tab, 'healing', 'spotHeal')
  await found(tab.$, '[data-pe-size]')
  const decode = await pendingPaste(canvas)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  await press('z', { ctrlKey: true })
  const beforeDecode = at(doc.layer.pixels, 1, 1)
  decode()
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
  worker.reply()
  await settled()
  expect(beforeDecode).toEqual(black)
  expect(doc.history.top?.label).toBe('paste')
  expect(at(doc.layers[0]!.pixels, 20, 15)).toEqual(red)
  await press('z', { ctrlKey: true, shiftKey: true })
  expect(at(doc.layers[0]!.pixels, 20, 15)).toEqual(blue)
})

it('Redo waits for a pending fill before stepping', async () => {
  const { doc, canvas, settled } = pictureEditor()
  await press('Backspace', { altKey: true })
  await settled()
  await press('z', { ctrlKey: true })
  const finish = pendingCopy(canvas)
  await press('Backspace', { ctrlKey: true })
  await press('z', { ctrlKey: true, shiftKey: true })
  const beforeCopyEnds = at(doc.layer.pixels, 20, 15)
  finish()
  await settled()
  expect(beforeCopyEnds).toEqual(red)
  expect(at(doc.layer.pixels, 20, 15)).toEqual(white)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it('Paint bucket asks about its original layer when it becomes editable before the fill', async () => {
  const tab = pictureEditor()
  const { edit, doc, $, canvas, settled } = tab
  await choose(tab, 'fill', 'bucket')
  await found($, '[data-pe-tolerance]')
  const target = doc.layer
  let change!: () => void
  const changed = edit(
    () => {
      target.shape = {
        geometry: { kind: 'rect', box: [1, 1, 4, 4] },
        fill: '#ff0000',
        stroke: null,
      }
      doc.addLayer(solid(40, 30, white), 'Other')
    },
    {
      ready: new Promise<void>((r) => {
        change = r
      }),
    },
  )
  const finish = pendingCopy(canvas)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  change()
  await changed
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).toEqual(white)
  expect(at(target.pixels, 20, 15)).toEqual(red)
  const yes = await found($, '[data-pe-rasterize-question] [data-pe-question-primary]')
  await fireEvent.click(yes)
  await settled()
  expect(target.shape).toBeUndefined()
  expect(doc.history.last?.label).toBe('rasterizeLayer')
})

it('Content-aware fill uses the polygon closed by the command', async () => {
  const picture = speck()
  picture.data.set(red, (5 * 40 + 8) * 4)
  const tab = await openTab(picture)
  const { $, canvas } = tab
  const worker = patchWorker(true)
  await selectSpeck(tab)
  await choose(tab, 'lasso', 'lassoPolygon')
  await vi.dynamicImportSettled()
  for (const [x, y] of [
    [2, 2],
    [12, 2],
    [8, 10],
  ]) {
    clickPixel(canvas, x!, y!)
    await vi.dynamicImportSettled()
  }
  await clickMenu($, 'select')
  await fireEvent.click($('[data-pe-menu-fill]')!)
  const pixels = decodeTga((await tab.handle.save()).bytes)
  expect(worker.posted).toHaveBeenCalledOnce()
  expect(at(pixels, 8, 5)).toEqual(blue)
  expect(at(pixels, 20, 15)).toEqual(red)
})

it('Fill keeps its requested selection and colour after deselect', async () => {
  const tab = await openTab(speck())
  await selectSpeck(tab)
  const finish = pendingCopy(tab.canvas)
  await press('Backspace', { altKey: true })
  await press('d', { ctrlKey: true })
  await press('x')
  finish()
  const pixels = decodeTga((await tab.handle.save()).bytes)
  expect(at(pixels, 20, 15)).toEqual(black)
  expect(at(pixels, 0, 0)).toEqual(blue)
})

it('Fill path keeps the requested triangle when another path starts', async () => {
  const tab = await openTab(speck())
  const fill = await fills.find((c) => c.name === 'Fill path')!.prepare(tab)
  clickPixel(tab.canvas, 15, 10)
  await vi.dynamicImportSettled()
  const finish = pendingCopy(tab.canvas)
  await fill()
  clickPixel(tab.canvas, 2, 2)
  await press('x')
  finish()
  const pixels = decodeTga((await tab.handle.save()).bytes)
  expect(at(pixels, 20, 15)).toEqual(black)
  expect(at(pixels, 2, 2)).toEqual(blue)
})

it('a waiting colour fill records the pixels of a Brush stroke started during Copy', async () => {
  const { doc, canvas, settled } = pictureEditor()
  await press('b')
  const finish = pendingCopy(canvas)
  await press('Backspace', { ctrlKey: true })
  pointer(canvas, 'pointerdown', 20, 15, 1)
  finish()
  await vi.waitFor(() => expect(at(doc.layer.pixels, 20, 15)).toEqual(white))
  pointer(canvas, 'pointerup', 20, 15, 1)
  await settled()
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(black)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it('a held Spot healing dab queues behind the fill that releases it', async () => {
  const tab = pictureEditor()
  const { edit, $, doc, canvas, settled } = tab
  await choose(tab, 'healing', 'spotHeal')
  await found($, '[data-pe-size]')
  await edit(() => (doc.selection = boxMask(40, 30, [1, 1, 25, 20])))
  doc.layer.pixels.data.set(red, (2 * 40 + 2) * 4)
  const firstLayer = doc.layer
  const secondLayer = await edit(() => doc.addLayer(speck(), 'Second'))
  await fireEvent.click($('[data-pe-layer="0"] .pe-thumb')!)
  const finish = pendingCopy(canvas)
  const worker = patchWorker(true)
  await clickMenu($, 'select')
  await fireEvent.click($('[data-pe-menu-fill]')!)
  await fireEvent.click($('[data-pe-layer="1"] .pe-thumb')!)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  finish()
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledTimes(2))
  await settled()
  expect(at(firstLayer.pixels, 2, 2)).toEqual(blue)
  expect(at(secondLayer.pixels, 20, 15)).toEqual(blue)
  expect(doc.history.steps.slice(-2).map((s) => s.label)).toEqual(['contentAwareFill', 'spotHeal'])
})

it('Paint bucket keeps its clicked region when the underlying colours change', async () => {
  const tab = pictureEditor()
  const { doc, $, canvas, settled } = tab
  await choose(tab, 'fill', 'bucket')
  await found($, '[data-pe-tolerance]')
  const finish = pendingCopy(canvas)
  // The earlier background fill will erase the red speck the bucket is clicking.
  await press('Backspace', { ctrlKey: true })
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).toEqual(black)
  expect(at(doc.layer.pixels, 0, 0)).toEqual(white)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(white)
})

it('Paint bucket checks the original layer lock when its click lands', async () => {
  const tab = pictureEditor()
  const { $, doc, canvas, settled } = tab
  await choose(tab, 'fill', 'bucket')
  await found($, '[data-pe-tolerance]')
  const lock = $('[data-pe-layer="0"] [data-pe-lock]')!
  await fireEvent.click(lock)
  const decode = await pendingPaste(canvas)
  await fireEvent.click(lock)
  // Unlock is queued behind Paste. The layer is still locked when Bucket is requested.
  expect(doc.layers[0]!.locked).toBe(true)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  decode()
  await settled()
  expect(at(doc.layers[0]!.pixels, 20, 15)).toEqual(black)
  expect(at(doc.layer.pixels, 20, 15)[3]).toBe(0)
})

it('Unlock issued after a bucket click stays behind that click', async () => {
  const tab = pictureEditor()
  const { $, doc, canvas, settled } = tab
  await choose(tab, 'fill', 'bucket')
  await found($, '[data-pe-tolerance]')
  const lock = $('[data-pe-layer="0"] [data-pe-lock]')!
  await fireEvent.click(lock)
  const decode = await pendingPaste(canvas)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  await fireEvent.click(lock)
  decode()
  await settled()
  expect(doc.layers[0]!.locked).toBe(false)
  expect(at(doc.layers[0]!.pixels, 20, 15)).toEqual(red)
  expect(doc.history.steps.map((s) => s.label)).toEqual(['stepLayerLock', 'paste', 'stepLayerLock'])
})

it('Undo run after a pending paste preserves the paste and the agent edit', async () => {
  const { handle, canvas } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'paint', attachmentIds: [] }
  await agent.beginRun(run)
  for (const color of ['#ff0000', '#0000ff']) {
    expect(
      await agent.execute({
        ...run,
        call: { id: color, name: 'image_apply', input: { ops: [{ op: 'fill', color }] } },
      }),
    ).toMatchObject({ ok: true, value: { mutated: true } })
  }
  await agent.endRun(run)
  const decode = await pendingPaste(canvas)
  const undoing = agent.undoRun(run)
  await nextPaint()
  decode()
  expect(await undoing).toMatchObject({ ok: true, value: 'not-latest' })
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 20, 15)).toEqual(blue)
  expect(at(saved, 1, 0)).toEqual(white)
  await press('z', { ctrlKey: true })
  expect(await agent.undoRun(run)).toMatchObject({ ok: true, value: 'undone' })
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(white)
})

it.each(['before decode', 'during the worker'])(
  'Cut after content-aware fill clears the filled pixels in its own step (%s)',
  async (when) => {
    const { edit, $, canvas, doc, settled } = pictureEditor()
    const original = doc.layer
    await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
    const worker = patchWorker()
    const decode = when === 'before decode' ? await pendingPaste(canvas) : undefined
    await clickMenu($, 'select')
    await fireEvent.click($('[data-pe-menu-fill]')!)
    let activated = true
    const write = vi.fn(async () => {
      if (!activated) throw new DOMException('Gesture expired', 'NotAllowedError')
    })
    vi.stubGlobal('navigator', { ...navigator, clipboard: { write } })
    vi.stubGlobal('ClipboardItem', class {})
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
    if (!decode) await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
    canvas.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
    activated = false
    decode?.()
    await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
    const writesDuringFill = write.mock.calls.length
    worker.reply()
    await settled()
    expect(writesDuringFill).toBe(1)
    expect(doc.history.steps.map((s) => s.label)).toEqual([
      ...(decode ? ['paste'] : []),
      'contentAwareFill',
      'cut',
    ])
    expect(at(original.pixels, 20, 15)[3]).toBe(0)
    await press('z', { ctrlKey: true })
    expect(at(original.pixels, 20, 15)).toEqual(blue)
    await press('z', { ctrlKey: true })
    expect(at(original.pixels, 20, 15)).toEqual(red)
  },
)

it('Colour fill releases a held Move drag before painting', async () => {
  const { edit, doc, canvas, settled } = pictureEditor()
  await edit(() => (doc.selection = boxMask(40, 30, [14, 9, 26, 21])))
  await press('v')
  await vi.dynamicImportSettled()
  const finish = pendingCopy(canvas)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointermove', 31, 15, 1)
  await press('Backspace', { altKey: true })
  finish()
  await settled()
  expect(at(doc.layer.pixels, 31, 15)).toEqual(black)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 31, 15)).toEqual(red)
  expect(at(doc.layer.pixels, 20, 15)[3]).toBe(0)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it('Undo during Copy removes only the last polygonal lasso corner', async () => {
  const tab = pictureEditor()
  const { doc, canvas, $ } = tab
  pointer(canvas, 'pointerdown', 1, 1, 1)
  pointer(canvas, 'pointerup', 1, 1, 1)
  await choose(tab, 'lasso', 'lassoPolygon')
  await vi.dynamicImportSettled()
  const finish = pendingCopy(canvas)
  for (const x of [3, 32]) {
    pointer(canvas, 'pointerdown', x, 3, 1)
    pointer(canvas, 'pointerup', x, 3, 1)
    await nextPaint()
  }
  await press('z', { ctrlKey: true })
  finish()
  await nextPaint()
  expect(at(doc.layer.pixels, 1, 1)).toEqual(black)
  for (const [x, y] of [
    [15, 3],
    [3, 20],
  ] as const) {
    pointer(canvas, 'pointerdown', x, y, 1)
    pointer(canvas, 'pointerup', x, y, 1)
    await nextPaint()
  }
  await press('Enter')
  expect(doc.selection?.[6 * 40 + 6]).toBe(255)
  expect(doc.selection?.[5 * 40 + 25]).toBe(0)
  expect($('[data-pe-history-step="2"]')?.textContent).toContain('Polygonal lasso')
})

it('a History click during Copy reaches the clicked position in one turn', async () => {
  const { doc, canvas, $, settled } = pictureEditor()
  for (const ctrlKey of [false, true, false])
    await press('Backspace', { ctrlKey, altKey: !ctrlKey })
  const finish = pendingCopy(canvas)
  await fireEvent.click(await found($, '[data-pe-history-step="0"]'))
  expect(doc.history.position).toBe(3)
  finish()
  await settled()
  expect(doc.history.position).toBe(0)
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect($('[data-pe-history-step="0"]')?.getAttribute('aria-current')).toBe('step')
})

it('a Save requested immediately after an agent batch reads that batch', async () => {
  const { handle } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'immediate', attachmentIds: [] }
  await agent.beginRun(run)
  const batch = agent.execute({
    ...run,
    call: { id: 'paint', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#ff0000' }] } },
  })
  const saving = handle.save()
  expect(await batch).toMatchObject({ ok: true, value: { mutated: true } })
  expect(at(decodeTga((await saving).bytes), 20, 15)).toEqual(red)
  await agent.endRun(run)
})

it('the Edit menu can undo a first paste while it decodes', async () => {
  const { $, canvas, doc, settled } = pictureEditor()
  const decode = await pendingPaste(canvas)
  await clickMenu($, 'edit')
  const undo = $('[data-pe-undo]')!
  expect(undo.hasAttribute('disabled')).toBe(false)
  await fireEvent.click(undo)
  decode()
  await settled()
  expect(doc.history.position).toBe(0)
  expect(doc.layers).toHaveLength(1)
  await press('z', { ctrlKey: true, shiftKey: true })
  expect(doc.layers).toHaveLength(2)
  expect(at(doc.layer.pixels, 1, 0)).toEqual(white)
})

it('a drop after Save cannot enter the saved paste', async () => {
  const { handle, canvas } = await openTab(speck())
  const decode = await pendingPaste(canvas)
  const saving = handle.save()
  const file = new File([encodeTga(solid(40, 30, black)).slice()], 'drop.tga', {
    type: 'image/x-tga',
  })
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } })
  canvas.dispatchEvent(drop)
  expect(drop.defaultPrevented).toBe(true)
  decode()
  const beforeDrop = decodeTga((await saving).bytes)
  expect(at(beforeDrop, 20, 15)).toEqual(red)
  expect(at(beforeDrop, 1, 0)).toEqual(white)
  const afterDrop = decodeTga((await handle.save()).bytes)
  expect(at(afterDrop, 20, 15)).toEqual(black)
  expect(at(afterDrop, 1, 0)).toEqual(black)
})

it('cancelling Save As releases the next queued edit', async () => {
  const { handle, $ } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'after-cancel', attachmentIds: [] }
  await agent.beginRun(run)
  const cancelled = expect(handle.save({ format: 'png' })).rejects.toMatchObject({
    name: 'AbortError',
  })
  await found($, '[data-pe-quality-ok]', slow.timeout)
  const batch = agent.execute({
    ...run,
    call: { id: 'paint', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#0000ff' }] } },
  })
  await press('Escape')
  await cancelled
  expect(await batch).toMatchObject({ ok: true, value: { mutated: true } })
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(blue)
  await agent.endRun(run)
})

it('replacing Save As with Layer Style cancels the save and releases the next edit', async () => {
  const { handle, $ } = await openTab()
  const cancel = vi.fn()
  const saving = handle.save({ format: 'png' }).catch(cancel)
  await found($, '[data-pe-quality-ok]', slow.timeout)
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await found($, '[data-pe-adjust="layerStyle"]', slow.timeout)
  await vi.waitFor(() =>
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' })),
  )
  await saving
  await press('Escape')
  await press('Backspace', { altKey: true })
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(black)
})

it('Add picture opens the picker during the click and places the result after Paste', async () => {
  const file = new File([encodeTga(solid(40, 30, blue)).slice()], 'blue.tga')
  const openPicture = vi.fn(async () => file)
  const { $, doc, component } = mountEditor({ openPicture })
  const decode = await pendingPaste($('[data-pe-canvas]')!)
  $('[data-command="image.layers.add-picture"]')!.click()
  const opened = openPicture.mock.calls.length
  await Promise.resolve()
  decode()
  await component.enqueue(() => {})
  expect(opened).toBe(1)
  expect(doc.history.steps.map((s) => s.label)).toEqual(['paste', 'addPicture'])
  expect(at(doc.layer.pixels, 20, 15)).toEqual(blue)
})

it('queued Undo ends Free Transform before removing its layer', async () => {
  const { edit, doc, canvas, $ } = pictureEditor(solid(40, 30, red))
  await edit(() => doc.addLayer(solid(40, 30, blue), 'Blue'))
  const finish = pendingCopy(canvas)
  await press('z', { ctrlKey: true })
  await press('t', { ctrlKey: true })
  await found($, '[data-pe-transform-apply]')
  finish()
  await vi.waitFor(() => expect(doc.layers).toHaveLength(1))
  await press('Escape')
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect(doc.history.position).toBe(0)
})

it.each(['Delete', 'Invert Colors', 'Cut'])(
  '%s closes the polygon and changes only its inside',
  async (action) => {
    const tab = pictureEditor()
    await choose(tab, 'lasso', 'lassoPolygon')
    await vi.dynamicImportSettled()
    for (const [x, y] of [
      [4, 4],
      [30, 4],
      [4, 24],
    ] as const) {
      pointer(tab.canvas, 'pointerdown', x, y, 1)
      pointer(tab.canvas, 'pointerup', x, y, 1)
      await nextPaint()
    }
    if (action === 'Cut') {
      vi.stubGlobal('navigator', { clipboard: { write: async () => {} } })
      vi.stubGlobal('ClipboardItem', class {})
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
      tab.canvas.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
    } else if (action === 'Invert Colors') await press('i', { ctrlKey: true })
    else await press('Delete')
    await tab.settled()
    if (action === 'Invert Colors')
      expect(at(tab.doc.layer.pixels, 6, 6)).toEqual([255, 255, 0, 255])
    else expect(at(tab.doc.layer.pixels, 6, 6)[3]).toBe(0)
    expect(at(tab.doc.layer.pixels, 34, 24)).toEqual(blue)
  },
)

it('a Move arrow stays on the layer selected at the keypress', async () => {
  const { edit, doc, canvas, $, settled } = pictureEditor()
  const first = doc.layer
  await edit(() => doc.addLayer(solid(40, 30, white), 'Other'))
  await press('v')
  const row = (i: number) => found($, `[data-pe-layer="${i}"] [data-pe-layer-thumb]`)
  await fireEvent.click(await row(0))
  const finish = pendingCopy(canvas)
  await press('ArrowRight')
  await fireEvent.click(await row(1))
  finish()
  await settled()
  expect(at(first.pixels, 21, 15)).toEqual(red)
  expect(at(doc.layer.pixels, 0, 0)).toEqual(white)
})

it('a History click follows its step when a paste evicts the oldest edit', async () => {
  const { doc, canvas, $, settled, component } = pictureEditor()
  await component.enqueue(() => {
    for (let i = 0; i < doc.history.maxSteps; i++) doc.edit('brush', (p) => (p.data[0] = i))
  })
  const clicked = doc.history.steps[49]
  const decode = await pendingPaste(canvas)
  await fireEvent.click(await found($, '[data-pe-history-step="50"]'))
  decode()
  await settled()
  expect(doc.history.top).toBe(clicked)
  expect(doc.layer.pixels.data[0]).toBe(49)
})

it('queued recovery declines a Move drag started after the request', async () => {
  const { canvas, handle } = await openTab(speck())
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  await press('v')
  await vi.dynamicImportSettled()
  const finish = pendingCopy(canvas)
  const recovery = handle.save({ background: true }).catch((error: Error) => error)
  pointer(canvas, 'pointerdown', 20, 15)
  pointer(canvas, 'pointermove', 28, 15)
  finish()
  const result = await recovery
  pointer(canvas, 'pointerup', 28, 15)
  expect(result).toMatchObject({ name: 'EditorNotReadyError' })
  expect(at(decodeTga((await handle.save()).bytes), 28, 15)).toEqual(red)
})

it('agent Read sees the preceding Apply while Paste is decoding', async () => {
  const { handle, canvas } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'ordered', attachmentIds: [] }
  await agent.beginRun(run)
  const decode = await pendingPaste(canvas)
  const apply = agent.execute({
    ...run,
    call: { id: 'a', name: 'image_apply', input: { ops: [{ op: 'addLayer', name: 'Ink' }] } },
  })
  const inspected = agent.inspect({})
  const read = agent.execute({ ...run, call: { id: 'b', name: 'image_read', input: {} } })
  await nextPaint()
  decode()
  expect(await apply).toMatchObject({ ok: true })
  const context = await inspected
  expect(context.ok && context.value.document).toContain('"Ink"')
  const reply = await read
  expect(reply.ok && reply.value.output).toContain('"Ink"')
  await agent.endRun(run)
})

it('dropping a picture commits the earlier text underneath it', async () => {
  const { $, canvas, doc, settled } = pictureEditor()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return boxes(this) as unknown as CanvasRenderingContext2D
  })
  await press('t')
  pointer(canvas, 'pointerdown', 3, 3, 1)
  pointer(canvas, 'pointerup', 3, 3, 1)
  const box = await found($, '[data-pe-text]', slow.timeout)
  box.textContent = 'Ink'
  await fireEvent.input(box)
  const file = new File([encodeTga(solid(40, 30, black)).slice()], 'drop.tga', {
    type: 'image/x-tga',
  })
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } })
  canvas.dispatchEvent(drop)
  await settled()
  expect(doc.layers[1]?.text?.spec.value).toBe('Ink')
  expect(at(doc.flatten(), 3, 3)).toEqual(black)
  expect(doc.history.top?.label).toBe('addPicture')
})

it('A fill outline finishes a Brush stroke started while Copy is pending', async () => {
  const { doc, canvas, settled, $ } = pictureEditor()
  const worker = patchWorker()
  await choose({ $ }, 'healing', 'contentAwareFill')
  const finish = pendingCopy(canvas)
  pointer(canvas, 'pointerdown', 16, 11, 1)
  pointer(canvas, 'pointermove', 24, 11, 1)
  pointer(canvas, 'pointermove', 24, 19, 1)
  pointer(canvas, 'pointermove', 16, 19, 1)
  pointer(canvas, 'pointerup', 16, 19, 1)
  await press('b')
  pointer(canvas, 'pointerdown', 20, 15, 1)
  finish()
  await vi.waitFor(() => expect(worker.posted).toHaveBeenCalledOnce())
  const beforeReply = doc.history.last?.label
  worker.reply()
  pointer(canvas, 'pointerup', 20, 15, 1)
  await settled()
  expect(beforeReply).toBe('brush')
  const [r, g, b, a] = at(doc.layer.pixels, 20, 15)
  expect([r, g, a]).toEqual([0, 0, 255])
  expect(b).toBeGreaterThan(200)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(black)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it.each(['size', 'color'])(
  'the text %s slider renders only its latest value before capture',
  async (field) => {
    const renders: { text: string; color: string }[] = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const ctx = boxes(this)
      return new Proxy(ctx, {
        get(target, key) {
          if (key === 'fillText')
            return (...args: Parameters<typeof ctx.fillText>) => {
              renders.push({ text: args[0], color: String(Reflect.get(target, 'fillStyle')) })
              target.fillText(...args)
            }
          return Reflect.get(target, key)
        },
      }) as unknown as CanvasRenderingContext2D
    })
    const { handle, $, canvas } = await openTab()
    await press('t')
    clickPixel(canvas, 2, 2)
    const box = await found($, '[data-pe-text]', slow.timeout)
    box.textContent = 'A'
    await fireEvent.input(box)
    await press('Enter', { ctrlKey: true }, box)
    await handle.save()
    renders.length = 0
    let loaded!: () => void
    vi.mocked(ensureFont).mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          loaded = r
        }),
    )
    await press('t')
    const size = await found<HTMLInputElement>(
      $,
      field === 'size' ? '[data-pe-font-size]' : '[data-pe-text-color]',
    )
    const values = field === 'size' ? ['6', '8', '12'] : ['#990000', '#009900', '#000099']
    for (const n of values) {
      size.value = String(n)
      await fireEvent.input(size)
      if (n === values[0]) await vi.waitFor(() => expect(loaded).toBeDefined())
    }
    const saving = handle.save()
    loaded()
    const saved = decodeTga((await saving).bytes)
    expect(at(saved, 12, 8)).toEqual(red)
    if (field === 'size') expect(at(saved, 20, 8)).toEqual(white)
    else expect(renders[0]?.color).toBe('#000099')
    expect(renders.map((r) => r.text)).toEqual(['A'])
  },
)

it('closing the tab cancels an unanswered Save As request', async () => {
  const { handle, $ } = await openTab()
  const cancelled = expect(handle.save({ format: 'png' })).rejects.toMatchObject({
    name: 'AbortError',
  })
  await found($, '[data-pe-quality-ok]', slow.timeout)
  handle.dispose()
  await cancelled
})

it('replacing Layer Style restores its uncommitted preview', async () => {
  const { $, doc, settled } = pictureEditor()
  const open = await found($, '[data-pe-layer-style]')
  await fireEvent.click(open)
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]'))
  expect(doc.layer.style?.colorOverlay).toBeDefined()
  await fireEvent.click(open)
  await vi.waitFor(() => expect(doc.layer.style).toBeUndefined())
  await press('Escape')
  await settled()
  expect(doc.history.size).toBe(0)
})

it('a paste keeps its requested selection while the file decodes', async () => {
  const { edit, doc, canvas, settled } = pictureEditor()
  await edit(() => (doc.selection = boxMask(40, 30, [2, 4, 6, 8])))
  let change!: () => void
  const changed = edit(
    () => {
      doc.selection = boxMask(40, 30, [22, 14, 26, 18])
    },
    {
      ready: new Promise<void>((r) => {
        change = r
      }),
    },
  )
  const decode = await pendingPaste(canvas, solid(2, 2, white))
  change()
  await changed
  decode()
  await settled()
  expect(at(doc.layer.pixels, 3, 5)).toEqual(white)
  expect(at(doc.layer.pixels, 23, 15)[3]).toBe(0)
})

it('replacing Remove Background closes its modal and releases the next edit', async () => {
  const { $, component, doc } = mountEditor()
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL() {
        return 'blob:picture'
      }
      static override revokeObjectURL() {}
    },
  )
  await clickMenu($, 'image')
  await fireEvent.click($('[data-pe-remove-background]')!)
  await found($, '[data-remove-background]', slow.timeout)
  const { default: Question } = await import('../src/Question.svelte')
  component.openDialog(Question, {
    kind: 'test',
    title: 'Continue?',
    yes: 'OK',
    no: 'Cancel',
    done() {},
  })
  await vi.waitFor(() => expect($('[data-remove-background]')).toBeNull())
  await press('Escape')
  await fireEvent.click($('[data-pe-new-layer]')!)
  await component.enqueue(() => {})
  expect(doc.layers).toHaveLength(2)
  expect(doc.history.steps.map((step) => step.label)).toEqual(['newLayer'])
})

it('a direct model write outside a turn leaves pixels and history intact', () => {
  const { doc } = pictureEditor()
  expect(() => doc.edit('brush', (p) => p.data.fill(0))).toThrow(/turn/i)
  expect(() => doc.addLayer(solid(40, 30, blue), 'Rejected')).toThrow(/turn/i)
  expect(() => (doc.selection = boxMask(40, 30, [0, 0, 4, 4]))).toThrow(/turn/i)
  expect(doc.layers).toHaveLength(1)
  expect(doc.selection).toBeNull()
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect(doc.history.size).toBe(0)
})

it('a brush press during Invert Colors cannot enter its undo snapshot', async () => {
  const { component, doc, canvas, settled } = pictureEditor()
  component.command('invertColors')
  pointer(canvas, 'pointerdown', 20, 15, 1)
  await vi.waitFor(() => expect(doc.history.last?.label).toBe('invertColors'))
  pointer(canvas, 'pointerup', 20, 15, 1)
  await settled()
  expect(doc.history.size).toBe(1)
  await press('z', { ctrlKey: true })
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
})

it.each(['Liquify', 'Mesh Warp'])(
  'selecting another layer ends %s on its original layer',
  async (mode) => {
    const { doc, $, component } = pictureEditor()
    await component.enqueue(() => doc.addLayer(solid(40, 30, red), 'Red'))
    await press(mode === 'Liquify' ? 'x' : 'r', { ctrlKey: true, shiftKey: true })
    const ok = mode === 'Liquify' ? '[data-pe-liquify-ok]' : '[data-pe-warp-apply]'
    await found($, ok)
    await fireEvent.click(await found($, '[data-pe-layer="0"] [data-pe-layer-thumb]'))
    await press('Escape')
    expect(at(doc.layer.pixels, 0, 0)).toEqual(blue)
    expect($(ok)).toBeNull()
  },
)

it('a press in Mesh Warp over another layer keeps warping the selected one', async () => {
  const { doc, $, component, canvas, settled } = pictureEditor()
  await component.enqueue(() => doc.addLayer(solid(40, 30, red), 'Red'))
  await fireEvent.click(await found($, '[data-pe-layer="0"] [data-pe-layer-thumb]'))
  await press('v')
  await settled()
  expect(doc.active).toBe(0)
  await press('r', { ctrlKey: true, shiftKey: true })
  await found($, '[data-pe-warp-apply]')
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  // (no queued command here: one would end the mode by its own rule)
  await nextPaint()
  await nextPaint()
  expect(doc.active).toBe(0)
  expect($('[data-pe-warp-apply]')).not.toBeNull()
})

it.each(['Move', 'Marquee'])('two queued %s arrows move the selection twice', async (tool) => {
  const { doc, component, canvas, settled } = pictureEditor()
  await component.enqueue(() => {
    doc.selection = boxMask(40, 30, [18, 12, 24, 19])
  })
  if (tool === 'Move') await press('v')
  const finish = pendingCopy(canvas)
  await press('ArrowRight')
  await press('ArrowRight')
  finish()
  await settled()
  expect(doc.selection?.[15 * 40 + 19]).toBe(0)
  expect(doc.selection?.[15 * 40 + 25]).toBe(255)
  if (tool === 'Move') expect(at(doc.layer.pixels, 22, 15)).toEqual(red)
})

it('a stale Apply leaves the pending crop open and cancellable', async () => {
  const { handle, canvas, $ } = await openTab(speck())
  const agent = handle.agent!
  const run = { runId: 'old', attachmentIds: [] }
  await agent.beginRun(run)
  await agent.endRun(run)
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30)
  pointer(canvas, 'pointermove', 25, 20)
  pointer(canvas, 'pointerup', 25, 20)
  await nextPaint()
  expect(($('[data-pe-crop-apply]') as HTMLButtonElement).disabled).toBe(false)
  expect(
    await agent.execute({ ...run, call: { id: 'late', name: 'image_apply', input: { ops: [] } } }),
  ).toMatchObject({ ok: false, code: 'stale' })
  expect(await agent.undoRun({ runId: run.runId })).toMatchObject({ ok: true, value: 'gone' })
  await press('Escape')
  expect(decodeTga((await handle.save()).bytes).width).toBe(40)
})

it('a displaced adjustment dialog removes only its own layer', async () => {
  const { doc, $, settled } = pictureEditor()
  for (const id of ['levels', 'curves']) {
    await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
    await fireEvent.click(await found($, `[data-pe-adjustment-${id}]`))
    await found($, `[data-pe-adjust="${id}"]`)
  }
  await press('Enter')
  await settled()
  expect(doc.layers.map((l) => l.adjustment?.id)).toEqual([undefined, 'curves'])
})

it('the second PDF page chooser replaces the first and imports its chosen page', async () => {
  const { colourPdf } = await import('./pdf-fixture')
  const { openPdf } = await import('../src/formats/pdf-page')
  const pdf = (count: number) =>
    colourPdf(
      Array.from({ length: count }, (_, i) => ({
        width: 20,
        height: 15,
        rgb: [i === 2 ? 0 : 1, 0, i === 2 ? 1 : 0] as [number, number, number],
      })),
    )
  const wasm = readFileSync(
    createRequire(resolve('package.json')).resolve('@embedpdf/pdfium/pdfium.wasm'),
  )
  ;(await openPdf(pdf(2), wasm)).close()
  const files = [2, 3].map(
    (n) => new File([pdf(n).slice()], 'pages.pdf', { type: 'application/pdf' }),
  )
  const { $, component, doc } = mountEditor({ openPicture: async () => files.shift()! })
  const add = await found($, '[data-command="image.layers.add-picture"]')
  await fireEvent.click(add)
  await found($, '[data-pe-pdf-page-number][max="2"]')
  await fireEvent.click(add)
  const page = await found($, '[data-pe-pdf-page-number][max="3"]', slow.timeout)
  await fireEvent.input(page, { target: { value: '3' } })
  await fireEvent.click(await found($, '[data-pe-pdf-page-ok]'))
  await component.enqueue(() => {})
  expect(doc.layers).toHaveLength(2)
  expect(at(doc.layer.pixels, 20, 15)).toEqual(blue)
})

it("opening a PSD loads its type layers' fonts before a transform can redraw them", async () => {
  const { encodePsd } = await import('../src/formats/psd')
  const style = { font: 'Noto Sans', size: 20, bold: false, italic: false, underline: false }
  const lettering = solid(40, 30, [0, 0, 0, 0])
  lettering.data.set([17, 34, 51, 255], (10 * 40 + 10) * 4)
  const psd = encodePsd(
    [
      { name: 'Background', visible: true, opacity: 1, pixels: solid(40, 30, white) },
      {
        name: 'Hi',
        visible: true,
        opacity: 1,
        pixels: lettering,
        text: {
          spec: {
            x: 4,
            y: 5,
            value: 'Hi',
            ...style,
            color: '#112233',
            box: { extra: { vertical: false }, css: '' },
          },
          box: [10, 10, 11, 11],
        },
      },
    ],
    40,
    30,
    solid(40, 30, white),
  )
  vi.mocked(ensureFont).mockClear()
  const container = document.body.appendChild(document.createElement('div'))
  const handle = await mountTab(container, {
    file: {
      id: 'p',
      name: 'type.psd',
      mimeType: 'image/vnd.adobe.photoshop',
      bytes: psd,
      lastModified: 1,
    },
    lang: 'en',
    platform: {},
    onDirty() {},
    onTitle() {},
  } as never)
  onTestFinished(() => handle.dispose())
  expect(ensureFont).toHaveBeenCalledWith('Noto Sans', 400, 'Hi', false)
})

it('Image Size replaces an unanswered PDF page chooser', async () => {
  const { colourPdf } = await import('./pdf-fixture')
  const pdf = colourPdf(
    [0, 1].map(() => ({ width: 20, height: 15, rgb: [1, 0, 0] as [number, number, number] })),
  )
  const { openPdf } = await import('../src/formats/pdf-page')
  const wasm = readFileSync(
    createRequire(resolve('package.json')).resolve('@embedpdf/pdfium/pdfium.wasm'),
  )
  ;(await openPdf(pdf, wasm)).close()
  const file = new File([pdf.slice()], 'pages.pdf', { type: 'application/pdf' })
  const { $, doc } = mountEditor({ openPicture: async () => file, packs: PACKS })
  await fireEvent.click(await found($, '[data-command="image.layers.add-picture"]'))
  await found($, '[data-pe-pdf-page-number]', slow.timeout)
  await clickMenu($, 'image')
  await fireEvent.click(await found($, '[data-pe-command-imageSize]'))
  await found($, '[data-pe-size-width]', slow.timeout)
  expect($('[data-pe-pdf-page-number]')).toBeNull()
  expect(doc.layers).toHaveLength(1)
})

it('Save at the oldest retained history row encodes the evicted stroke', async () => {
  const { handle, $, canvas } = await openTab()
  for (let i = 0; i < 101; i++) {
    clickPixel(canvas, i ? 30 : 3, 5)
    await nextPaint()
  }
  await fireEvent.click(await found($, '[data-pe-history-step="0"]'))
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 3, 5)).toEqual(black)
  expect(at(saved, 30, 5)).toEqual(white)
})

it("bytes for elsewhere leave the user's open dialog alone", async () => {
  // an agent's delivery, Duplicate or Hidden data writes nothing to the tab's file
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]', slow.timeout))
  await expect(handle.save({ copy: true, agent: true })).rejects.toMatchObject({
    name: 'EditorNotReadyError',
  })
  expect($('[data-pe-adjust="layerStyle"]')).not.toBeNull()
  // a Save of the file still cancels it first
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(white)
  expect($('[data-pe-adjust="layerStyle"]')).toBeNull()
})

it('Repeat Filter after a pending crop filters the cropped canvas', async () => {
  const { doc, $, canvas, component } = pictureEditor()
  component
    .context()
    .setLastFilter?.((c) => applyFilter(c, gaussianBlur, { radius: 3 } as FilterValues))
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30, 1)
  pointer(canvas, 'pointermove', 25, 20, 1)
  pointer(canvas, 'pointerup', 25, 20, 1)
  await nextPaint()
  await press('f', { ctrlKey: true, altKey: true })
  await component.enqueue(() => {})
  expect(doc.width).toBe(25)
  expect(doc.history.steps.length).toBe(2)
  expect(at(doc.layer.pixels, 20, 15)).not.toEqual(red)
})

/** a crop dragged to 25 × 20 and left pending */
async function pendingCrop({ $, canvas }: Pick<Tab, '$' | 'canvas'>) {
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30, 1)
  pointer(canvas, 'pointermove', 25, 20, 1)
  pointer(canvas, 'pointerup', 25, 20, 1)
  await nextPaint()
}

it('Alt+Backspace after a pending crop fills the cropped canvas', async () => {
  const tab = pictureEditor()
  await pendingCrop(tab)
  await press('Backspace', { altKey: true })
  await tab.settled()
  expect(tab.doc.width).toBe(25)
  expect(tab.doc.history.steps.length).toBe(2)
  expect(at(tab.doc.layer.pixels, 10, 10)).toEqual(black)
})

it('Delete after a pending crop clears the cropped canvas', async () => {
  const tab = pictureEditor()
  await pendingCrop(tab)
  await press('Delete')
  await tab.settled()
  expect(tab.doc.width).toBe(25)
  expect(tab.doc.history.steps.length).toBe(2)
  expect(at(tab.doc.layer.pixels, 10, 10)).not.toEqual(blue)
})

it('Layer via Copy after a pending crop copies the cropped canvas', async () => {
  const tab = pictureEditor()
  await pendingCrop(tab)
  await press('j', { ctrlKey: true })
  await tab.settled()
  expect(tab.doc.width).toBe(25)
  expect(tab.doc.layers).toHaveLength(2)
})

it("a PSD opens while its type layers' fonts are still loading", async () => {
  const { encodePsd } = await import('../src/formats/psd')
  const style = { font: 'Noto Sans', size: 20, bold: false, italic: false, underline: false }
  const psd = encodePsd(
    [
      { name: 'Background', visible: true, opacity: 1, pixels: solid(40, 30, white) },
      {
        name: 'Hi',
        visible: true,
        opacity: 1,
        pixels: solid(40, 30, [0, 0, 0, 0]),
        text: {
          spec: {
            x: 4,
            y: 5,
            value: 'Hi',
            ...style,
            color: '#112233',
            box: { extra: { vertical: false }, css: '' },
          },
          box: [10, 10, 11, 11],
        },
      },
    ],
    40,
    30,
    solid(40, 30, white),
  )
  // a font site that never answers
  vi.mocked(ensureFont).mockImplementation(() => new Promise(() => {}))
  try {
    const container = document.body.appendChild(document.createElement('div'))
    const handle = await mountTab(container, {
      file: {
        id: 'p',
        name: 'type.psd',
        mimeType: 'image/vnd.adobe.photoshop',
        bytes: psd,
        lastModified: 1,
      },
      lang: 'en',
      platform: {},
      onDirty() {},
      onTitle() {},
    } as never)
    onTestFinished(() => handle.dispose())
    await found((s) => container.querySelector<HTMLElement>(s), '[data-pe-canvas]', slow.timeout)
  } finally {
    vi.mocked(ensureFont).mockReset()
  }
})

it('Save never writes the preview of an open Layer Style', async () => {
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]', slow.timeout))
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(white)
})

it('a Save requested while an agent batch holds the editor never writes the Layer Style preview', async () => {
  const { handle, $, canvas } = await openTab()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]', slow.timeout))
  const agent = handle.agent!
  const run = { runId: 'batch', attachmentIds: [] }
  await agent.beginRun(run)
  const { pictureLibrary } = await import('@gladoffice/templates/picture-library')
  let answer!: (hits: never[]) => void
  vi.spyOn(pictureLibrary, 'search').mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )
  const batch = agent.execute({
    ...run,
    call: {
      id: 'b',
      name: 'image_apply',
      input: { ops: [{ op: 'insertPicture', name: 'x.webp' }] },
    },
  })
  await vi.waitFor(() => expect(answer).toBeDefined())
  const saving = handle.save()
  answer([])
  await batch
  const saved = decodeTga((await saving).bytes)
  expect(at(saved, 3, 5)).toEqual(black)
  expect(at(saved, 20, 15)).toEqual(white)
  await agent.endRun(run)
})

it('a command queued behind Save never copies the preview Save cancels', async () => {
  // Codex r8: Duplicate Layer queued behind a Save requested while an agent batch holds the
  // editor; the Layer Style preview is restored inside the Save's turn, before it
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]', slow.timeout))
  const agent = handle.agent!
  const run = { runId: 'batch', attachmentIds: [] }
  await agent.beginRun(run)
  const { pictureLibrary } = await import('@gladoffice/templates/picture-library')
  let answer!: (hits: never[]) => void
  vi.spyOn(pictureLibrary, 'search').mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )
  const apply = (id: string, ops: unknown[]) =>
    agent.execute({ ...run, call: { id, name: 'image_apply', input: { ops } } })
  const batch = apply('b', [{ op: 'insertPicture', name: 'x.webp' }])
  await vi.waitFor(() => expect(answer).toBeDefined())
  const saving = handle.save()
  const duplicate = apply('d', [{ op: 'duplicateLayer' }])
  answer([])
  await batch
  expect(at(decodeTga((await saving).bytes), 20, 15)).toEqual(white)
  expect(await duplicate).toMatchObject({ ok: true })
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(white)
  await agent.endRun(run)
})

it('a Save waiting behind an import cancels the page chooser it opens', async () => {
  // Codex r8: Save requested while the PDF decoder loads; the chooser holds the import's turn
  const { colourPdf } = await import('./pdf-fixture')
  const { openPdf } = await import('../src/formats/pdf-page')
  const pdf = colourPdf(
    [0, 1].map(() => ({ width: 20, height: 15, rgb: [1, 0, 0] as [number, number, number] })),
  )
  const wasm = readFileSync(
    createRequire(resolve('package.json')).resolve('@embedpdf/pdfium/pdfium.wasm'),
  )
  ;(await openPdf(pdf, wasm)).close()
  const file = () => new File([pdf.slice()], 'pages.pdf', { type: 'application/pdf' })
  const { $, component, doc } = mountEditor({ openPicture: async () => file() })
  const add = await found($, '[data-command="image.layers.add-picture"]')
  await fireEvent.click(add)
  expect(await component.saveTurn(() => 'captured')).toBe('captured')
  expect($('[data-pe-pdf-page-number]')).toBeNull()
  expect(doc.layers).toHaveLength(1)
  // bytes for elsewhere answer "not ready" at once and leave the chooser to the user
  await fireEvent.click(add)
  await expect(component.saveTurn(() => 'copied', true)).rejects.toMatchObject({
    name: 'EditorNotReadyError',
  })
  expect(await found($, '[data-pe-pdf-page-number]', slow.timeout)).not.toBeNull()
  await press('Escape')
  await component.enqueue(() => {})
})

it('Delete over a pending transform keeps the selection shown at the key, after a queued Deselect', async () => {
  // Codex r8: Deselect and Delete pressed while Copy runs and Free Transform is open
  const { edit, doc, canvas, settled } = pictureEditor(solid(40, 30, blue))
  await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
  await press('t', { ctrlKey: true })
  const finish = pendingCopy(canvas)
  await press('d', { ctrlKey: true })
  await press('Delete')
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).not.toEqual(blue)
  expect(at(doc.layer.pixels, 2, 2)).toEqual(blue)
})

it('Delete over a pending transform is refused after a queued Rotate Right, never clearing the layer', async () => {
  // Codex r15 P2.2: the turn changes the canvas after the transform's selection was left;
  // a Deselect queued behind it must not make the stale Delete "clear every pixel"
  const { edit, doc, canvas, settled } = pictureEditor(solid(40, 30, blue))
  await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
  await press('t', { ctrlKey: true })
  const finish = pendingCopy(canvas)
  void edit(() => turnImage(doc, 'right'), { finish: true })
  await press('d', { ctrlKey: true })
  await press('Delete')
  finish()
  await settled()
  expect([doc.width, doc.height]).toEqual([30, 40])
  expect(doc.history.steps.map((s) => s.label)).not.toContain('stepDelete')
  expect(at(doc.layer.pixels, 2, 2)).toEqual(blue)
})

it('Delete over a pending transform committed with Enter keeps the selection shown at the key', async () => {
  // Codex r9 P2.7: Enter applies the transform itself, after the Deselect and Delete
  const { edit, doc, canvas, settled } = pictureEditor(solid(40, 30, blue))
  await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
  await press('t', { ctrlKey: true })
  const finish = pendingCopy(canvas)
  await press('d', { ctrlKey: true })
  await press('Delete')
  await press('Enter')
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).not.toEqual(blue)
  expect(at(doc.layer.pixels, 2, 2)).toEqual(blue)
})

it('Delete over a pending transform cancelled with Escape keeps the selection shown at the key', async () => {
  // Codex r10 P2: Escape restores the mask, which is recorded as Enter's is
  const { edit, doc, canvas, settled } = pictureEditor(solid(40, 30, blue))
  await edit(() => (doc.selection = boxMask(40, 30, [14, 10, 26, 20])))
  await press('t', { ctrlKey: true })
  const finish = pendingCopy(canvas)
  await press('d', { ctrlKey: true })
  await press('Delete')
  await press('Escape')
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).not.toEqual(blue)
  expect(at(doc.layer.pixels, 2, 2)).toEqual(blue)
})

it("a Save asked for while a new adjustment layer's dialog loads never writes its preview", async () => {
  // Codex r9 P2.5: the cancel's restoring step lands inside the command's turn, before Save
  const { handle, $ } = await openTab(solid(40, 30, red))
  await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
  await fireEvent.click(await found($, '[data-pe-adjustment-threshold]'))
  const saved = await handle.save()
  expect(at(decodeTga(saved.bytes), 20, 15)).toEqual(red)
  expect($('[data-pe-adjust="threshold"]')).toBeNull()
})

it("a Save asked for over Remove Background's open dialog cancels it and saves", async () => {
  // Codex r9 P2.10: the dialog holds the editor; the Save never waits for the user
  const { handle, $ } = await openTab()
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL() {
        return 'blob:picture'
      }
      static override revokeObjectURL() {}
    },
  )
  await clickMenu($, 'image')
  await fireEvent.click($('[data-pe-remove-background]')!)
  await found($, '[data-remove-background]', slow.timeout)
  const saved = await handle.save()
  expect(at(decodeTga(saved.bytes), 20, 15)).toEqual(white)
  await vi.waitFor(() => expect($('[data-remove-background]')).toBeNull())
})

it('bytes for elsewhere requested behind a command still refuse the dialog it opens', async () => {
  // Duplicate requested while a New Adjustment Layer command is loading its dialog
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
  await fireEvent.click(await found($, '[data-pe-adjustment-levels]'))
  const copying = handle.save({ copy: true, agent: true })
  await expect(copying).rejects.toMatchObject({ name: 'EditorNotReadyError' })
  expect($('[data-pe-adjust="levels"]')).not.toBeNull()
  await press('Escape')
  await handle.save()
  await new Promise(requestAnimationFrame)
})

it("a recovery copy waits while a dialog's preview is on the picture", async () => {
  // quality.md, Deferred captures: the copy neither writes the preview nor closes the dialog
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
  await fireEvent.click(await found($, '[data-pe-adjustment-levels]'))
  await found($, '[data-pe-adjust="levels"]')
  await expect(handle.save({ background: true })).rejects.toMatchObject({
    name: 'EditorNotReadyError',
  })
  expect($('[data-pe-adjust="levels"]')).not.toBeNull()
  await press('Escape')
  await handle.save()
  await new Promise(requestAnimationFrame)
})

it('Save As never writes the preview of the Layer Style its options dismiss', async () => {
  const drawn: Uint8ClampedArray[] = []
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          putImageData: (image: ImageData) => drawn.push(image.data.slice()),
          fillRect() {},
          drawImage() {},
        }
      }
      async convertToBlob(options?: { type?: string }) {
        return new Blob([new Uint8Array([1])], { type: options?.type ?? 'image/png' })
      }
    },
  )
  const { handle, $ } = await openTab()
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]', slow.timeout))
  const saving = handle.save({ format: 'png' })
  await fireEvent.click(await found($, '[data-pe-quality-ok]', slow.timeout))
  const file = await saving
  expect(drawn.length).toBeGreaterThan(0)
  expect([...drawn.at(-1)!.subarray((15 * 40 + 20) * 4, (15 * 40 + 20) * 4 + 4)]).toEqual(white)
  handle.saved!(file)
  expect(at(decodeTga((await handle.save({ format: 'tga' })).bytes), 20, 15)).toEqual(white)
})

it('Recognize Text applies a visible Free Transform as its own step first', async () => {
  const { handle, $, canvas } = await openTab(speck())
  await press('t', { ctrlKey: true })
  await found($, '[data-pe-transform-apply]', slow.timeout)
  pointer(canvas, 'pointerdown', 20, 15)
  pointer(canvas, 'pointermove', 25, 15)
  pointer(canvas, 'pointerup', 25, 15)
  await nextPaint()
  await clickMenu($, 'image')
  await fireEvent.click(await found($, '[data-pe-recognise-text]'))
  await vi.waitFor(() => expect($('[data-pe-transform-apply]')).toBeNull())
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 25, 15)).toEqual(red)
  expect(handle.undo!()).toBe(true)
  await nextPaint()
  expect(at(decodeTga((await handle.save()).bytes), 20, 15)).toEqual(red)
})

it('cancelling a new adjustment layer never leaves the picture without layers', async () => {
  const { doc, $, settled, component } = pictureEditor()
  await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
  await fireEvent.click(await found($, '[data-pe-adjustment-levels]'))
  await found($, '[data-pe-adjust="levels"]')
  await settled()
  const background = doc.layers.find((l) => !l.adjustment)!
  // the Layers panel's Delete for the background, while the dialog is still open
  await enqueueLayer(component.context(), (i) => doc.removeLayer(i), background)
  expect(doc.layers).toHaveLength(1)
  await press('Escape')
  await settled()
  expect(doc.layers.length).toBeGreaterThan(0)
  expect(doc.layers[doc.active]).toBeDefined()
})

it('Repeat Filter closes an open polygon and filters only its inside', async () => {
  const tab = pictureEditor()
  const { doc, canvas, settled, component } = tab
  const ctx = component.context()
  ctx.setLastFilter?.((c) => applyFilter(c, gaussianBlur, { radius: 3 } as FilterValues))
  await choose(tab, 'lasso', 'lassoPolygon')
  await vi.dynamicImportSettled()
  for (const [x, y] of [
    [4, 4],
    [30, 4],
    [4, 24],
  ] as const) {
    pointer(canvas, 'pointerdown', x, y, 1)
    pointer(canvas, 'pointerup', x, y, 1)
    await nextPaint()
  }
  // the speck at (20, 15) lies outside the triangle: the blur leaves it and its neighbours
  await press('f', { ctrlKey: true, altKey: true })
  await settled()
  expect(doc.selection).not.toBeNull()
  expect(doc.history.steps.length).toBeGreaterThan(0)
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect(at(doc.layer.pixels, 21, 15)).toEqual(blue)
})

it('Invert Colors after a pending crop runs on the cropped canvas', async () => {
  const { handle, canvas, $ } = await openTab(speck())
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30)
  pointer(canvas, 'pointermove', 25, 20)
  pointer(canvas, 'pointerup', 25, 20)
  await nextPaint()
  await press('i', { ctrlKey: true })
  const saved = decodeTga((await handle.save()).bytes)
  expect(saved.width).toBe(25)
  expect(at(saved, 20, 15)).toEqual([0, 255, 255, 255])
})

it('a refused Undo run leaves the pending crop open', async () => {
  const { handle, canvas, $ } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'paint', attachmentIds: [] }
  await agent.beginRun(run)
  const fill = { id: 'f', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#ff0000' }] } }
  expect(await agent.execute({ ...run, call: fill })).toMatchObject({ ok: true })
  await agent.endRun(run)
  await fireEvent.click(await found($, '[data-command="image.layers.new"]', slow.timeout))
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30)
  pointer(canvas, 'pointermove', 25, 20)
  pointer(canvas, 'pointerup', 25, 20)
  await nextPaint()
  expect(await agent.undoRun(run)).toMatchObject({ ok: true, value: 'not-latest' })
  expect($('[data-pe-crop-apply]')).not.toBeNull()
  await press('Escape')
  expect(decodeTga((await handle.save()).bytes).width).toBe(40)
})

it('a run stopped while the agent loads is not accepted afterwards', async () => {
  const { handle, canvas, $ } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'early', attachmentIds: [] }
  await Promise.all([agent.beginRun(run), agent.endRun(run)])
  // a crop opened since: a late Apply of the ended run must not settle it
  await press('c')
  await found($, '[data-pe-crop-apply]')
  pointer(canvas, 'pointerdown', 40, 30)
  pointer(canvas, 'pointermove', 25, 20)
  pointer(canvas, 'pointerup', 25, 20)
  await nextPaint()
  const call = { id: 'late', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#f00' }] } }
  expect(await agent.execute({ ...run, call })).toMatchObject({ ok: false, code: 'stale' })
  expect($('[data-pe-crop-apply]')).not.toBeNull()
  await press('Escape')
  const saved = decodeTga((await handle.save()).bytes)
  expect([saved.width, ...at(saved, 20, 15)]).toEqual([40, ...white])
})

it('a picture search takes no document turn', async () => {
  const { handle, canvas } = await openTab()
  const agent = handle.agent!
  const run = { runId: 'search', attachmentIds: [] }
  await agent.beginRun(run)
  const { pictureLibrary } = await import('@gladoffice/templates/picture-library')
  let answer!: (hits: never[]) => void
  vi.spyOn(pictureLibrary, 'search').mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )
  const searching = agent.execute({
    ...run,
    call: { id: 's', name: 'picture_search', input: { query: 'cat' } },
  })
  await vi.waitFor(() => expect(answer).toBeDefined())
  clickPixel(canvas, 3, 5)
  await nextPaint()
  expect(at(decodeTga((await handle.save()).bytes), 3, 5)).toEqual(black)
  answer([])
  expect(await searching).toMatchObject({ ok: true })
  await agent.endRun(run)
})

it('a shape fill changed after Save enters the next save', async () => {
  const { handle, canvas, $ } = await openTab()
  await press('u')
  const color = await found<HTMLInputElement>($, '[data-pe-shape-fill-color]')
  pointer(canvas, 'pointerdown', 5, 5)
  pointer(canvas, 'pointermove', 20, 20)
  pointer(canvas, 'pointerup', 20, 20)
  await nextPaint()
  const finish = pendingCopy(canvas)
  const saving = handle.save()
  color.value = '#ff0000'
  await fireEvent.input(color)
  finish()
  expect(at(decodeTga((await saving).bytes), 10, 10)).toEqual(black)
  expect(at(decodeTga((await handle.save()).bytes), 10, 10)).toEqual(red)
})

it('requesting Save As again cancels the first options and opens the second', async () => {
  const { handle, $ } = await openTab()
  const cancel = () =>
    expect(handle.save({ format: 'png' })).rejects.toMatchObject({ name: 'AbortError' })
  const firstSave = cancel()
  const first = await found($, '[data-pe-quality-ok]')
  const secondSave = cancel()
  await firstSave
  await vi.waitFor(() => expect(first.isConnected).toBe(false))
  await found($, '[data-pe-quality-ok]')
  await press('Escape')
  await secondSave
  expect(decodeTga((await handle.save()).bytes).width).toBe(40)
})
