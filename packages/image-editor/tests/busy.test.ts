// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { ensureFont } from '@gladoffice/fonts'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { patchFrom } from '../src/clone'
import { PictureDoc } from '../src/doc'
import { decodeTga, encodeTga } from '../src/formats/tga'
import type { PatchRequest } from '../src/patch.worker'
import { inpaint } from '../src/patchmatch'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { commitText } from '../src/text/commit'
import { at, boxes, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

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
function pointer(canvas: HTMLElement, type: string, x: number, y: number) {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: 40 + 8 * x,
      clientY: 30 + 8 * y,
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

async function choose({ $ }: Tab, group: string, tool: string) {
  await fireEvent.contextMenu(await found($, `[data-pe-group="${group}"]`))
  await fireEvent.click(await found($, `[data-pe-flyout-tool="${tool}"]`))
}

async function selectSpeck({ $, canvas }: Tab) {
  await fireEvent.click(await found($, '[data-pe-tool="selectRect"]'))
  pointer(canvas, 'pointerdown', 16, 11)
  pointer(canvas, 'pointermove', 24, 19)
  pointer(canvas, 'pointerup', 24, 19)
  await Promise.resolve()
}

// Let the real worker algorithm answer on demand, after its caller has yielded.
function patchWorker() {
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
      }
    },
  )
  return { posted, reply: () => reply() }
}

async function pendingPaste(canvas: HTMLElement) {
  const file = new File([encodeTga(speck()).slice()], 'paste.tga', { type: 'image/x-tga' })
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
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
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
      const fill = await found($, '[data-pe-pen-fill]')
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

it.each(fills)('$name fills the pasted layer before Save', async (fill) => {
  const tab = await openTab()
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
  expect(at(pixels, 0, 0)).toEqual(fill.corner ?? blue)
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
