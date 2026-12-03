// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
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

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))

const blue = [0, 0, 255, 255]
const red = [255, 0, 0, 255]
const black = [0, 0, 0, 255]
const white = [255, 255, 255, 255]
const slow = { timeout: 10_000 }

// A single red pixel to remove with a fill or a Patch.
function speck() {
  const picture = solid(40, 30, blue)
  picture.data.set(red, (15 * 40 + 20) * 4)
  return picture
}

async function openTab(picture = solid(40, 30, white)) {
  const container = document.body.appendChild(document.createElement('div'))
  const handle = await mountTab(container, {
    file: {
      id: 'picture',
      name: 'picture.tga',
      mimeType: 'image/x-tga',
      bytes: encodeTga(picture),
      lastModified: 1,
    },
    lang: 'en',
    agentSessionId: 'session',
    platform: {},
    onDirty() {},
    onTitle() {},
  } as never)
  onTestFinished(() => handle.dispose())
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
  const canvas = await found($, '[data-pe-canvas]', slow.timeout)
  $('[data-image-editor]')!.focus()
  return { handle, $, canvas }
}

type Tab = Awaited<ReturnType<typeof openTab>>

// The tab fits the 40 × 30 image at 800% in the harness's 400 × 300 viewport.
function pointer(canvas: HTMLElement, type: string, x: number, y: number, zoom = 8) {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: 200 + zoom * (x - 20),
      clientY: 150 + zoom * (y - 15),
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
    }),
  )
}

function clickPixel(canvas: HTMLElement, x: number, y: number) {
  pointer(canvas, 'pointerdown', x, y)
  pointer(canvas, 'pointerup', x, y)
}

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
    const { $ } = mountEditor({ doc })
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
      await fireEvent.click(
        await found($, '[data-pe-rasterize-question] [data-pe-question-primary]'),
      )
    }
    expect(layer.text?.spec.size).toBe(4)
    expect(at(layer.pixels, 12, 8)[3]).toBe(0)
    loaded()
    await vi.waitFor(() => expect(layer.text).toBeUndefined())
    expect(at(layer.pixels, 12, 8)).toEqual(red)
    doc.undo()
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
  return { $, canvas, doc, settled: () => component.enqueue(() => {}) }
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
  const decode = await pendingPaste(canvas, paste)
  // At 100% in the 400 × 300 viewport, this is (200, 30) on the original canvas.
  const dab = { clientX: 272, clientY: 116, pointerId: 1, button: 0 }
  await fireEvent.pointerDown(canvas, { ...dab, buttons: 1 })
  await fireEvent.pointerUp(canvas, { ...dab, buttons: 0 })
  turnImage(doc, 'right')
  const rotated = doc.layer.pixels.data.slice()
  decode()
  await settled()
  expect(worker.posted).not.toHaveBeenCalled()
  expect(doc.layers[0]!.pixels.data).toEqual(rotated)
  expect(at(doc.layer.pixels, 72, 61)).toEqual(red)
  expect(doc.history.steps.map((s) => s.label)).toEqual(['rotateRight', 'paste'])
})

it('a half turn cancels a waiting Rasterize', async () => {
  const { $, doc, canvas, settled } = pictureEditor()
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
  const finish = pendingCopy(canvas)
  await clickMenu($, 'layer')
  await fireEvent.click($('[data-pe-rasterize-layer]')!)
  turnImage(doc, 'half')
  finish()
  await settled()
  expect(layer.text).toBe(text)
  expect(doc.history.last?.label).toBe('rotate180')
})

it('removing the requested layer cancels a waiting fill', async () => {
  const { doc, canvas, settled } = pictureEditor()
  const target = doc.addLayer(solid(40, 30, white), 'Top')
  const finish = pendingCopy(canvas)
  await press('Backspace', { altKey: true })
  doc.removeLayer()
  finish()
  await settled()
  expect(at(doc.layer.pixels, 20, 15)).toEqual(red)
  expect(at(target.pixels, 20, 15)).toEqual(white)
  expect(doc.history.last?.label).toBe('deleteLayer')
})

it('Content-aware fill finishes a Brush stroke started while Copy is pending', async () => {
  const { doc, canvas, settled, $ } = pictureEditor()
  const worker = patchWorker()
  await press('b')
  doc.selection = boxMask(40, 30, [14, 10, 26, 20])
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
  const { doc, $, canvas, settled } = tab
  await choose(tab, 'fill', 'bucket')
  await found($, '[data-pe-tolerance]')
  const target = doc.layer
  const finish = pendingCopy(canvas)
  pointer(canvas, 'pointerdown', 20, 15, 1)
  pointer(canvas, 'pointerup', 20, 15, 1)
  target.shape = { geometry: { kind: 'rect', box: [1, 1, 4, 4] }, fill: '#ff0000', stroke: null }
  doc.addLayer(solid(40, 30, white), 'Other')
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
  const { $, doc, canvas, settled } = tab
  await choose(tab, 'healing', 'spotHeal')
  await found($, '[data-pe-size]')
  doc.selection = boxMask(40, 30, [1, 1, 25, 20])
  doc.layer.pixels.data.set(red, (2 * 40 + 2) * 4)
  const firstLayer = doc.layer
  const secondLayer = doc.addLayer(speck(), 'Second')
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
    const { $, canvas, doc, settled } = pictureEditor()
    const original = doc.layer
    doc.selection = boxMask(40, 30, [14, 10, 26, 20])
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
  const { doc, canvas, settled } = pictureEditor()
  doc.selection = boxMask(40, 30, [14, 9, 26, 21])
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
  const { doc, canvas, $ } = pictureEditor(solid(40, 30, red))
  doc.addLayer(solid(40, 30, blue), 'Blue')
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

it('Delete closes the polygon and clears only its inside', async () => {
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
  await press('Delete')
  await tab.settled()
  expect(at(tab.doc.layer.pixels, 6, 6)[3]).toBe(0)
  expect(at(tab.doc.layer.pixels, 34, 24)).toEqual(blue)
})

it('a Move arrow stays on the layer selected at the keypress', async () => {
  const { doc, canvas, $, settled } = pictureEditor()
  const first = doc.layer
  doc.addLayer(solid(40, 30, white), 'Other')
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
  const { doc, canvas, $, settled } = pictureEditor()
  for (let i = 0; i < doc.history.maxSteps; i++) doc.edit('brush', (p) => (p.data[0] = i))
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
  const read = agent.execute({ ...run, call: { id: 'b', name: 'image_read', input: {} } })
  await nextPaint()
  decode()
  expect(await apply).toMatchObject({ ok: true })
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

it('the text size slider renders only its latest value before capture', async () => {
  const renders: string[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const ctx = boxes(this)
    return new Proxy(ctx, {
      get(target, key) {
        if (key === 'fillText')
          return (...args: Parameters<typeof ctx.fillText>) => {
            renders.push(args[0])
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
  const size = await found<HTMLInputElement>($, '[data-pe-font-size]')
  for (const n of [6, 8, 12]) {
    size.value = String(n)
    await fireEvent.input(size)
    if (n === 6) await vi.waitFor(() => expect(loaded).toBeDefined())
  }
  const saving = handle.save()
  loaded()
  const saved = decodeTga((await saving).bytes)
  expect(at(saved, 12, 8)).toEqual(red)
  expect(at(saved, 20, 8)).toEqual(white)
  expect(renders).toEqual(['A'])
})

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
  const { doc, canvas, settled } = pictureEditor()
  doc.selection = boxMask(40, 30, [2, 4, 6, 8])
  const decode = await pendingPaste(canvas, solid(2, 2, white))
  doc.selection = boxMask(40, 30, [22, 14, 26, 18])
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
