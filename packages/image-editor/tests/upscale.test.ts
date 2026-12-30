// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale & Enhance): the dialog and
// the model are mocked here; Apply starts the job in the background, and its result goes into
// the picture as it then is, in one undo step.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { resize } from '../src/doc-steps'
import { paint } from '../src/packs/paint'
import { pen } from '../src/packs/pen'
import { select } from '../src/packs/select'
import { size } from '../src/packs/size'
import { blank, type Pixels } from '../src/pixels'
import { at, clickMenu, found, mountEditor, stubBrowser } from './harness'

/** what the mocked dialog was given and answers (null: Cancel); `open` keeps it open */
const dialog = vi.hoisted(() => ({
  scale: 2 as 1 | 2 | 4,
  given: null as { width: number; height: number; maxSide: number; maxArea?: number } | null,
  open: null as null | ((target: HTMLElement) => Promise<void>),
}))
// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))
vi.mock('@gladoffice/cutout/upscale-dialog', () => ({
  openUpscale: async (o: {
    pixels: Pixels
    maxSide: number
    maxArea?: number
    target: HTMLElement
  }) => {
    const { pixels, maxSide, maxArea } = o
    dialog.given = { width: pixels.width, height: pixels.height, maxSide, maxArea }
    if (dialog.open) await dialog.open(o.target)
    return { scale: dialog.scale, estimateMs: 120_000 }
  },
}))

/**
 * the mocked model: two tiles; the colours all green, the picture's own alpha (nearest);
 * with `hold`, it waits after its first tile until `release()` or its signal
 */
const model = vi.hoisted(() => ({
  hold: false,
  release: () => {},
  signals: [] as (AbortSignal | undefined)[],
}))
vi.mock('@gladoffice/cutout/upscale', () => ({
  jobTexts: async () => ({
    progress: (done: number, total: number, left?: number) =>
      `Upscaling… ${done} of ${total}${left === undefined ? '' : ', about 2 min left'}`,
    closeStops: 'Smart Upscale & Enhance is still running.',
    failed: () => 'Upscale does not work on this device.',
  }),
  upscale: async (
    p: Pixels,
    scale: number,
    opts: { onTiles?(done: number, total: number): void; signal?: AbortSignal },
  ) => {
    model.signals.push(opts.signal)
    opts.onTiles?.(0, 2)
    opts.onTiles?.(1, 2)
    if (model.hold)
      await new Promise<void>((resolve, reject) => {
        model.release = resolve
        opts.signal?.addEventListener('abort', () => reject(opts.signal!.reason))
      })
    opts.onTiles?.(2, 2)
    const width = p.width * scale
    const height = p.height * scale
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const alpha = p.data[(Math.floor(y / scale) * p.width + Math.floor(x / scale)) * 4 + 3]!
        data.set([0, 255, 0, alpha], (y * width + x) * 4)
      }
    return { width, height, data, ms: 10 }
  },
}))

beforeEach(() => {
  stubBrowser()
  dialog.given = null
  dialog.open = null
  model.hold = false
  model.signals = []
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** 4 × 3: a red layer, transparent on its right half, and a grey layer with a mask */
function picture(): PictureDoc {
  const base = blank(4, 3)
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 4; x++) base.data.set([255, 0, 0, x < 2 ? 255 : 0], (y * 4 + x) * 4)
  const doc = new PictureDoc(4, 3, base)
  const second = makeLayer(blank(4, 3), 'Layer 2')
  second.pixels.data.fill(200)
  second.mask = makeLayer(blank(4, 3), '')
  second.mask.pixels.data.fill(255)
  doc.layers.push(second)
  doc.active = 0
  return doc
}

/** a paste event on `target` with a picture, as the browser sends it for Ctrl/⌘+V */
function paste(target: Element) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const file = new File(['4x3'], 'image.png', { type: 'image/png' })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: [file],
      items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
      types: ['Files'],
      getData: () => '',
    },
  })
  target.dispatchEvent(event)
  return event
}

async function upscaleFromMenu($: (s: string) => Element | null) {
  await clickMenu($, 'image')
  await fireEvent.click(await found($, '[data-pe-command-upscale]'))
}
/**
 * the text box's commit, its lettering drawn (src/text/open.ts): with `text.gate` set, it
 * waits for it, as a commit waits for a font chosen in the box, then sets `text.edited` as
 * the layer's text; a click with the Text tool opens the layer's text again
 */
const text = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  edited: null as unknown,
}))
vi.mock('../src/text/open', () => ({
  textClick: async (ed: { text: unknown; textLayer: unknown; doc: PictureDoc }) => {
    ed.textLayer = ed.doc.layers[0]
    ed.text = { x: 0, y: 0, value: 'Hi there', runs: [{ text: 'Hi there', style: {} }], base: {} }
  },
  commitBox: async (_: unknown, __: unknown, ___: unknown, layer: { text: unknown }) => {
    await text.gate
    layer.text = text.edited
  },
}))

/** the editor's context, as a tool or an agent's host has it */
type Held = { busy: boolean; hold(owner: string): void; release(owner: string): void }
const contextOf = (component: unknown) => (component as { context(): Held }).context()
/** whether `el` is inside an inert part of the page (it takes no input) */
const inert = (el: Element) => !!el.closest('[inert]')

/** the command and the dialog load on use */
const slow = { timeout: 10_000 }

describe('Smart Upscale & Enhance', () => {
  it('upscaling 2x resizes every layer and replaces the active one in one undo step', async () => {
    dialog.scale = 2
    const doc = picture()
    const before = doc.layers.map((l) => [...l.pixels.data])
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.width).toBe(8), slow)
    // the editor's limits (src/doc.ts, editorLimits): jsdom is no Chromium engine
    expect(dialog.given).toEqual({ width: 4, height: 3, maxSide: 4096, maxArea: 4096 * 4096 })
    expect([doc.width, doc.height]).toEqual([8, 6])
    // the step is named by the late string, in the user's language (English here)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['Smart Upscale'])
    // the active layer is the model's colours with its own alpha
    const active = doc.layers[0]!.pixels
    expect([active.width, active.height]).toEqual([8, 6])
    expect(at(active, 0, 0)).toEqual([0, 255, 0, 255])
    expect(at(active, 7, 5)).toEqual([0, 255, 0, 0])
    // every other pixel layer and mask is resized as Image size does
    expect([doc.layers[1]!.pixels.width, doc.layers[1]!.mask!.pixels.height]).toEqual([8, 6])
    expect(at(doc.layers[1]!.pixels, 5, 3)).toEqual([200, 200, 200, 200])
    // one undo brings back the size and every layer
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(doc.layers.map((l) => [...l.pixels.data])).toEqual(before)
  })

  it('keep size changes only the active layer', async () => {
    dialog.scale = 1
    const doc = picture()
    const second = [...doc.layers[1]!.pixels.data]
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.history.steps.length).toBe(1), slow)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['Smart Enhance'])
    expect([doc.width, doc.height]).toEqual([4, 3])
    // the colours are the model's; the alpha stays the layer's
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 255, 0, 255])
    expect(at(doc.layers[0]!.pixels, 3, 2)).toEqual([0, 255, 0, 0])
    expect([...doc.layers[1]!.pixels.data]).toEqual(second)
  })

  it('the row is off on a group and the Crop flyout runs the same command', async () => {
    dialog.scale = 2
    const doc = picture()
    doc.layers.push({
      id: 999,
      name: 'Group',
      visible: true,
      opacity: 1,
      kind: 'group',
      pixels: blank(0, 0),
    })
    doc.active = 2
    const { edit, $ } = mountEditor({ doc, packs: [select] })
    await clickMenu($, 'image')
    expect((await found<HTMLButtonElement>($, '[data-pe-command-upscale]')).disabled).toBe(true)
    await fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await edit(() => (doc.active = 0))
    // the Crop group has a flyout for the command, which never becomes the shown tool
    const crop = $('[data-pe-group="crop"]')!
    expect(crop.getAttribute('aria-haspopup')).toBe('menu')
    await fireEvent.contextMenu(crop)
    const row = await found($, '[data-pe-flyout-command="upscale"]')
    expect(row.getAttribute('role')).toBe('menuitem')
    expect(row.textContent).toContain('Smart Upscale & Enhance…')
    // Crop has no next tool: its flyout names the letter only
    expect($('[data-pe-flyout-keys]')!.textContent).not.toContain('Next')
    await fireEvent.click(row)
    await waitFor(() => expect(doc.width).toBe(8), slow)
    expect($('[data-pe-group="crop"]')!.getAttribute('data-pe-tool')).toBe('crop')
  })

  it('a press on Crop released on its command row runs it', async () => {
    dialog.scale = 2
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [select] })
    const crop = $('[data-pe-group="crop"]')!
    // Crop the current group: a press opens its flyout at once (the long press loads first)
    await fireEvent.click(crop)
    await waitFor(() => expect(crop.getAttribute('aria-pressed')).toBe('true'))
    // the long press is fetched after the first open (popups.ts)
    await import('@gladoffice/ui/press-menu')
    await fireEvent.pointerDown(crop, { button: 0, pointerId: 1 })
    await found($, '[data-pe-flyout="crop"]')
    // the row is off while Crop's own code loads (`busy`)
    const row = await found<HTMLButtonElement>($, '[data-pe-flyout-command="upscale"]')
    await waitFor(() => expect(row.disabled).toBe(false))
    await fireEvent.pointerUp(row, { button: 0, pointerId: 1 })
    await waitFor(() => expect(doc.width).toBe(8), slow)
  })

  it('the mask as the paint target: the layer is upscaled, never its mask', async () => {
    dialog.scale = 1
    const doc = picture()
    doc.active = 1
    doc.target = 'mask'
    const mask = [...doc.layers[1]!.mask!.pixels.data]
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.history.steps.length).toBe(1), slow)
    expect(at(doc.layers[1]!.pixels, 0, 0)).toEqual([0, 255, 0, 200])
    expect([...doc.layers[1]!.mask!.pixels.data]).toEqual(mask)
  })

  it('the editor leaves its keys to the dialog while it is open', async () => {
    const doc = picture()
    const before = [...doc.layers[0]!.pixels.data]
    let close = () => {}
    dialog.open = (target) => {
      const modal = document.createElement('div')
      modal.setAttribute('role', 'dialog')
      modal.setAttribute('aria-modal', 'true')
      modal.toggleAttribute('data-upscale', true)
      modal.innerHTML = '<button type="button" data-upscale-scale="2">Upscale 2×</button>'
      target.append(modal)
      modal.querySelector('button')!.focus()
      return new Promise<void>((resolve) => (close = resolve))
    }
    dialog.scale = 1
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    const button = await found($, '[data-upscale-scale="2"]')
    await fireEvent.keyDown(button, { key: 'Delete' })
    await fireEvent.keyDown(button, { key: 'z', ctrlKey: true })
    expect(doc.history.steps).toHaveLength(0)
    expect([...doc.layers[0]!.pixels.data]).toEqual(before)
    // the job it then starts ends here, so it never reaches the next test's model
    close()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
  })

  it('inside a modal that holds the editor (Edit image) its keys still work', async () => {
    const doc = picture()
    const modal = document.createElement('div')
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    document.body.append(modal)
    const { edit, root } = mountEditor({ doc, target: modal })
    const before = [...doc.layers[0]!.pixels.data]
    await edit(() => doc.edit('brush', (p) => p.data.set([0, 0, 255, 255], 0), doc.layers[0]))
    root.focus()
    await fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    expect([...doc.layers[0]!.pixels.data]).toEqual(before)
  })

  it('the job runs in the background with its progress and Cancel, and Escape does not stop it', async () => {
    dialog.scale = 2
    model.hold = true
    const busy: (string | null)[] = []
    const doc = picture()
    const { $ } = mountEditor({ doc, onBusy: (message) => busy.push(message) })
    await upscaleFromMenu($)
    const notice = $('.pe-notice')!
    await waitFor(
      () => expect(notice.textContent).toBe('Upscaling… 1 of 2, about 2 min left'),
      slow,
    )
    // the editor takes input meanwhile: a new layer is one step of its own
    expect(doc.history.steps).toHaveLength(0)
    // Escape belongs to the person's work: the job goes on
    await fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(model.signals[0]!.aborted).toBe(false)
    // the notice's Cancel stops it: nothing changes, the tab no longer asks
    await fireEvent.click($('[data-pe-long-cancel]')!)
    expect(model.signals[0]!.aborted).toBe(true)
    await waitFor(() => expect(busy.at(-1)).toBeNull())
    expect(busy[0]).toBe('Smart Upscale & Enhance is still running.')
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(doc.history.steps).toHaveLength(0)
    expect(notice.textContent).toBe('')
  })

  it('choosing the row again while it runs joins it', async () => {
    model.hold = true
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    dialog.given = null
    await upscaleFromMenu($)
    // the row runs once its module is there (it is: the job uses it)
    await import('../src/size/upscale-command')
    await new Promise((resolve) => setTimeout(resolve))
    await waitFor(() => expect($('.pe-notice')!.textContent).toContain('Upscaling… 1 of 2'))
    // no second dialog and no second job
    expect(dialog.given).toBeNull()
    expect(model.signals).toHaveLength(1)
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
  })

  it('viewing running Upscale progress leaves a pending crop open', async () => {
    const { select } = await import('../src/packs/select')
    const doc = new PictureDoc(40, 30)
    const { $, component } = mountEditor({ doc, packs: [select] })
    model.hold = true
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    await fireEvent.click($('[data-pe-tool="crop"]')!)
    await found($, '[data-pe-crop-apply]')
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 220,
      clientY: 165,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerMove(canvas, { clientX: 209, clientY: 155, buttons: 1, pointerId: 1 })
    await fireEvent.pointerUp(canvas, { clientX: 209, clientY: 155, button: 0, pointerId: 1 })
    expect(component.editing()).toBe(true)
    await upscaleFromMenu($)
    await vi.dynamicImportSettled()
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(component.editing()).toBe(true)
    await fireEvent.click($('[data-pe-long-cancel]')!)
  })

  it('choosing the row again while its dialog loads opens one dialog', async () => {
    dialog.scale = 1
    const doc = picture()
    let opened = 0
    let close = () => {}
    dialog.open = () => {
      opened++
      return new Promise<void>((resolve) => (close = resolve))
    }
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await upscaleFromMenu($)
    await import('../src/size/upscale-command')
    await waitFor(() => expect(opened).toBe(1), slow)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(opened).toBe(1)
    close()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
    expect(model.signals).toHaveLength(1)
  })

  it('a layer changed meanwhile gets the result as a new layer above it in one undo step', async () => {
    dialog.scale = 2
    model.hold = true
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    // the person paints on the layer meanwhile
    await edit(() => doc.edit('brush', (p) => p.data.set([0, 0, 255, 255], 0), doc.layers[0]))
    const painted = [...doc.layers[0]!.pixels.data]
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(2), slow)
    expect(doc.history.steps.at(-1)!.label).toBe('Smart Upscale')
    expect([doc.width, doc.height]).toEqual([8, 6])
    // the painted layer is kept (resized as Image size does); the result is above it
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Smart Upscale', 'Layer 2'])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[1]!.pixels, 0, 0)).toEqual([0, 255, 0, 255])
    // one undo: the size, the layers and the painted pixels as they were
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(doc.layers).toHaveLength(2)
    expect([...doc.layers[0]!.pixels.data]).toEqual(painted)
  })

  it('a layer locked meanwhile is never written: the result is a new layer, and the notice says why', async () => {
    for (const scale of [1, 2] as const) {
      dialog.scale = scale
      model.hold = true
      model.signals = []
      const doc = picture()
      const { $ } = mountEditor({ doc })
      await upscaleFromMenu($)
      await waitFor(() => expect(model.signals).toHaveLength(1), slow)
      doc.layers[0]!.locked = true
      const kept = [...doc.layers[0]!.pixels.data]
      model.release()
      await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
      expect(doc.layers.map((l) => l.name)).toEqual([
        'Background',
        scale === 1 ? 'Smart Enhance' : 'Smart Upscale',
        'Layer 2',
      ])
      if (scale === 1) expect([...doc.layers[0]!.pixels.data]).toEqual(kept)
      expect($('.pe-notice')!.textContent).toBe(
        'The layer changed, was locked or was deleted while Smart Upscale & Enhance ran, so the result is a new layer.',
      )
      document.body.innerHTML = ''
    }
  })

  it('a canvas that changed size meanwhile gets the result fitted as a new layer', async () => {
    dialog.scale = 2
    model.hold = true
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    // the person crops the picture meanwhile
    await edit(() =>
      resize(doc, 2, 3, (p) => ({ ...blank(2, 3), data: p.data.slice(0, 2 * 3 * 4) }), 'crop'),
    )
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(2), slow)
    expect([doc.width, doc.height]).toEqual([2, 3])
    expect(doc.layers).toHaveLength(3)
    expect(doc.layers[1]!.name).toBe('Smart Upscale')
    expect([doc.layers[1]!.pixels.width, doc.layers[1]!.pixels.height]).toEqual([2, 3])
  })

  it('closing the tab asks while it runs', async () => {
    model.hold = true
    const busy: (string | null)[] = []
    const doc = picture()
    const { $ } = mountEditor({ doc, onBusy: (message) => busy.push(message) })
    await upscaleFromMenu($)
    await waitFor(() => expect(busy).toEqual(['Smart Upscale & Enhance is still running.']), slow)
    model.release()
    await waitFor(() => expect(busy.at(-1)).toBeNull(), slow)
  })

  it('a text layer is rasterized in the same undo step', async () => {
    dialog.scale = 2
    const doc = picture()
    const text = { value: 'Hi' } as unknown as NonNullable<(typeof doc.layers)[0]['text']>
    doc.layers[0]!.text = text
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.width).toBe(8), slow)
    expect(doc.history.steps).toHaveLength(1)
    expect(doc.layers[0]!.text).toBeUndefined()
    await edit(() => doc.undo())
    expect(doc.layers[0]!.text).toBe(text)
  })

  it('a stroke held while the job ends is never cut: the result waits for its release', async () => {
    dialog.scale = 2
    model.hold = true
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    // the 4 × 3 picture at 100 %, its top-left corner at (198, 148.5): the brush is down on it
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
    model.release()
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect([doc.width, doc.history.steps.length]).toEqual([4, 0])
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    await waitFor(() => expect(doc.width).toBe(8), slow)
    // the stroke is its own step, and it changed the layer: the result is a new layer
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush', 'Smart Upscale'])
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Smart Upscale', 'Layer 2'])
    expect(doc.layers[0]!.pixels.width).toBe(8)
    await edit(() => doc.undo())
    expect([doc.width, doc.layers.length]).toEqual([4, 2])
  })

  it("while a long action runs (an agent's upscale), nothing the person does changes the picture", async () => {
    const doc = picture()
    const { $, root, component } = mountEditor({ doc })
    const ctx = contextOf(component)
    root.focus()
    // Move is the tool: its number keys set the layer's opacity
    await fireEvent.keyDown(root, { key: 'v' })
    ctx.hold('agent')
    await fireEvent.keyDown(root, { key: 'Delete' })
    await fireEvent.keyDown(root, { key: 'a', ctrlKey: true })
    await fireEvent.keyDown(root, { key: '5' })
    await fireEvent.keyDown(root, { key: 'Backspace', altKey: true })
    expect(doc.history.steps).toHaveLength(0)
    expect(doc.selection).toBeNull()
    expect(doc.layers[0]!.opacity).toBe(1)
    expect(paste(root).defaultPrevented).toBe(false)
    // the whole editor takes no input (the menus, the options and their Feather, the Layers
    // column, a frame strip, the mode buttons), but the job's notice with its Cancel
    await tick()
    for (const part of [
      '.pe-menubar',
      '[data-pe-options]',
      '[data-pe-new-layer]',
      '[data-pe-canvas]',
    ])
      expect(inert($(part)!), part).toBe(true)
    expect(inert($('.pe-notices')!)).toBe(false)
    // a tool is not chosen either (its loading or its pending edit could change the picture)
    await fireEvent.keyDown(root, { key: 'b' })
    expect($('[data-pe-group="brush"][aria-pressed="true"]')).toBeNull()
    // once it is over, the same keys edit again
    ctx.release('agent')
    await tick()
    expect(root.querySelector('[inert]')).toBeNull()
    await fireEvent.keyDown(root, { key: 'v' })
    await fireEvent.keyDown(root, { key: '5' })
    expect(doc.layers[0]!.opacity).toBe(0.5)
  })

  it("a tool's code loading during an agent's run never ends its hold: the canvas stays shut", async () => {
    const doc = picture()
    const { $, root, component } = mountEditor({ doc, packs: [pen] })
    const ctx = contextOf(component)
    root.focus()
    // Pen loads its code on first use (the loader once cleared the shared flag); the agent's
    // run starts while it loads
    void fireEvent.keyDown(root, { key: 'p' })
    ctx.hold('agent')
    await waitFor(
      () => expect($('[data-pe-group="pen"][aria-pressed="true"]')).not.toBeNull(),
      slow,
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(ctx.busy).toBe(true)
    await fireEvent.keyDown(root, { key: 'b' })
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
    await fireEvent.pointerMove(canvas, { ...point, clientX: 201, buttons: 1 })
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    expect(doc.history.steps).toHaveLength(0)
    // one owner's release leaves another's hold on
    ctx.hold('upscale-dialog')
    ctx.release('agent')
    expect(ctx.busy).toBe(true)
    ctx.release('upscale-dialog')
    expect(ctx.busy).toBe(false)
  })

  it("a press held when an agent's edit starts ends as its release would: a stroke, Blur's, the wand's selection", async () => {
    const doc = picture()
    const { $, root, component } = mountEditor({ doc, packs: [paint, select] })
    const editor = component
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    root.focus()
    for (const [key, label] of [
      ['w', 'selectColor'],
      ['b', 'brush'],
      ['r', 'blur'],
    ] as const) {
      await fireEvent.keyDown(root, { key })
      await waitFor(
        () =>
          expect(
            $(
              `[data-pe-group="${key === 'b' ? 'brush' : key === 'r' ? 'blur' : 'select'}"][aria-pressed="true"]`,
            ),
          ).not.toBeNull(),
        slow,
      )
      // the tool's code is in once a press takes (a press while it loads is refused)
      const steps = doc.history.steps.length
      await waitFor(async () => {
        await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
        expect(editor.held()).toBe(true)
      }, slow)
      await fireEvent.pointerMove(canvas, { ...point, clientX: 200, buttons: 1 })
      // the agent's surface: what is under way ends and lands, then the run holds the editor
      await editor.enqueue(() => editor.context().hold('agent'))
      expect(contextOf(component).busy).toBe(true)
      // a stroke and the wand's selection are one step each (Blur on flat colour changes nothing)
      if (label !== 'blur') expect(doc.history.steps.length, label).toBe(steps + 1)
      expect(editor.held(), label).toBe(false)
      const landed = doc.history.steps.length
      const after = [...doc.layers[0]!.pixels.data]
      // the pointer goes on and is released: nothing more changes
      await fireEvent.pointerMove(canvas, { ...point, clientX: 201, buttons: 1 })
      await fireEvent.pointerMove(canvas, { ...point, clientX: 202, buttons: 0 })
      await fireEvent.pointerUp(canvas, { ...point, clientX: 202, buttons: 0 })
      expect(doc.history.steps.length, label).toBe(landed)
      expect([...doc.layers[0]!.pixels.data], label).toEqual(after)
      contextOf(component).release('agent')
    }
  })

  it("an agent's edit starts after a text commit waiting for its font: the text never joins it", async () => {
    const doc = picture()
    type Text = NonNullable<(typeof doc.layers)[0]['text']>
    doc.layers[0]!.text = {
      spec: {
        value: 'Hi',
        x: 0,
        y: 0,
        size: 12,
        font: 'Arial',
        bold: false,
        color: '#000000',
        box: { extra: {}, css: '' },
      },
      box: [0, 0, 4, 3],
    } as unknown as Text
    const { $, root, component } = mountEditor({ doc })
    let fontLoaded = () => {}
    text.gate = new Promise<void>((resolve) => (fontLoaded = resolve))
    text.edited = {
      ...doc.layers[0]!.text,
      spec: { ...doc.layers[0]!.text!.spec, value: 'Hi there' },
    }
    root.focus()
    await fireEvent.keyDown(root, { key: 't' })
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    // the Text tool's code is in once a press takes
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
      expect((component as unknown as { held(): boolean }).held()).toBe(true)
    }, slow)
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    const editor = component
    void editor.enqueue(() => {})
    let started = false
    const starting = editor
      .enqueue(() => editor.context().hold('agent'))
      .then(() => (started = true))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(started).toBe(false)
    fontLoaded()
    await starting
    expect(doc.layers[0]!.text).toBe(text.edited)
    expect(contextOf(component).busy).toBe(true)
    contextOf(component).release('agent')
    text.gate = null
  })

  it('a press held is a reason for a recovery copy to wait: held() until its release', async () => {
    const { $, root, component } = mountEditor({ doc: picture() })
    const editor = component as unknown as { held(): boolean }
    root.focus()
    await fireEvent.keyDown(root, { key: 'b' })
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    expect(editor.held()).toBe(false)
    await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
    expect(editor.held()).toBe(true)
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    expect(editor.held()).toBe(false)
  })

  it('a text commit still drawing (its font loading) when Enhance ends: the result is a new layer, the text kept', async () => {
    dialog.scale = 1
    model.hold = true
    const doc = picture()
    type Text = NonNullable<(typeof doc.layers)[0]['text']>
    const source = (value: string) => ({
      spec: {
        value,
        x: 0,
        y: 0,
        size: 12,
        font: 'Arial',
        bold: false,
        color: '#000000',
        box: { extra: {}, css: '' },
      },
      box: [0, 0, 4, 3],
    })
    const typed = source('Hi')
    doc.layers[0]!.text = typed as unknown as Text
    const { $, root, component } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    // the text opened again with the Text tool and committed: its box closes, its font loads
    let fontLoaded = () => {}
    text.gate = new Promise<void>((resolve) => (fontLoaded = resolve))
    text.edited = source('Hi there')
    root.focus()
    await fireEvent.keyDown(root, { key: 't' })
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    // the Text tool's code is in once a press takes
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
      expect((component as unknown as { held(): boolean }).held()).toBe(true)
    }, slow)
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    void component.enqueue(() => {})
    model.release()
    await new Promise((resolve) => setTimeout(resolve, 700))
    // Enhance waits for the commit
    expect(doc.layers[0]!.text).toBe(typed)
    expect(doc.layers).toHaveLength(2)
    fontLoaded()
    await waitFor(() => expect(doc.layers).toHaveLength(3), slow)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Smart Enhance', 'Layer 2'])
    expect(doc.layers[0]!.text).toBe(text.edited)
    text.gate = null
  })

  it('while the dialog is open, no key or paste outside it reaches the picture', async () => {
    const doc = picture()
    const before = [...doc.layers[0]!.pixels.data]
    let close = () => {}
    dialog.open = (target) => {
      const modal = document.createElement('div')
      modal.setAttribute('role', 'dialog')
      modal.setAttribute('aria-modal', 'true')
      modal.toggleAttribute('data-upscale', true)
      target.append(modal)
      return new Promise<void>((resolve) => (close = resolve))
    }
    dialog.scale = 1
    const { $, root } = mountEditor({ doc })
    await upscaleFromMenu($)
    await found($, '[data-upscale]')
    // the focus left the dialog (a click on the page around it): the editor's keys stay off
    root.focus()
    await fireEvent.keyDown(root, { key: 'Delete' })
    expect(paste(root).defaultPrevented).toBe(false)
    expect(doc.history.steps).toHaveLength(0)
    expect([...doc.layers[0]!.pixels.data]).toEqual(before)
    close()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
  })

  it("a group's layer changed meanwhile gets the result inside its group", async () => {
    dialog.scale = 1
    model.hold = true
    const doc = picture()
    // Layer 2 is the group's only layer, below its header
    doc.layers[1]!.parent = 999
    doc.layers.push({
      id: 999,
      name: 'Group',
      visible: true,
      opacity: 1,
      kind: 'group',
      pixels: blank(0, 0),
    })
    doc.active = 1
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    await edit(() => doc.edit('brush', (p) => p.data.set([1, 2, 3, 255], 0), doc.layers[1]))
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(2), slow)
    expect(doc.layers.map((l) => [l.name, l.parent])).toEqual([
      ['Background', undefined],
      ['Layer 2', 999],
      ['Smart Enhance', 999],
      ['Group', undefined],
    ])
  })

  it('a text whose source changed meanwhile, with the same pixels, keeps its source: the result is a new layer', async () => {
    dialog.scale = 1
    model.hold = true
    const doc = picture()
    type Text = NonNullable<(typeof doc.layers)[0]['text']>
    doc.layers[0]!.text = { value: 'Hi' } as unknown as Text
    const { $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    // a trailing space typed and committed: a new source, the same pixels
    const edited = { value: 'Hi ' } as unknown as Text
    doc.layers[0]!.text = edited
    model.release()
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Smart Enhance', 'Layer 2'])
    expect(doc.layers[0]!.text).toBe(edited)
  })

  it('the layer active at the click is the one upscaled, whatever is chosen while the code loads', async () => {
    dialog.scale = 1
    const doc = picture()
    const second = [...doc.layers[1]!.pixels.data]
    const { edit, $ } = mountEditor({ doc })
    await clickMenu($, 'image')
    ;(await found($, '[data-pe-command-upscale]')).click()
    // another layer chosen before the command's code has loaded
    await edit(() => (doc.active = 1))
    await waitFor(() => expect(doc.history.steps).toHaveLength(1), slow)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 255, 0, 255])
    expect([...doc.layers[1]!.pixels.data]).toEqual(second)
  })

  it('an editor closed just before the result arrives is never changed', async () => {
    dialog.scale = 2
    model.hold = true
    const doc = picture()
    const { $, unmount } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    unmount()
    model.release()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect([doc.width, doc.history.steps.length, doc.layers.length]).toEqual([4, 0, 2])
  })

  it("upscaling 2x scales the other text layers' sources with the picture", async () => {
    dialog.scale = 2
    const doc = picture()
    type Text = NonNullable<(typeof doc.layers)[0]['text']>
    const caption = {
      spec: { value: 'Hi', x: 1, y: 1, size: 12 },
      box: [1, 1, 3, 2],
    } as unknown as Text
    doc.layers[1]!.text = caption
    const { edit, $ } = mountEditor({ doc })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.width).toBe(8), slow)
    expect(doc.history.steps).toHaveLength(1)
    expect(doc.layers[1]!.text!.spec.size).toBe(24)
    await edit(() => doc.undo())
    expect(doc.layers[1]!.text).toBe(caption)
  })
})

describe('Busy: a long action starts after what is under way, and the editor waits while it runs', () => {
  const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }

  it('Apply and Save read the picture only after a text waiting for its font has landed (landed)', async () => {
    const doc = picture()
    type Text = NonNullable<(typeof doc.layers)[0]['text']>
    doc.layers[0]!.text = {
      spec: {
        value: 'Hi',
        x: 0,
        y: 0,
        size: 12,
        font: 'Arial',
        bold: false,
        color: '#000000',
        box: { extra: {}, css: '' },
      },
      box: [0, 0, 4, 3],
    } as unknown as Text
    const { $, root, component } = mountEditor({ doc })
    const editor = component
    let fontLoaded = () => {}
    text.gate = new Promise<void>((resolve) => (fontLoaded = resolve))
    text.edited = {
      ...doc.layers[0]!.text,
      spec: { ...doc.layers[0]!.text!.spec, value: 'Hi there' },
    }
    root.focus()
    await fireEvent.keyDown(root, { key: 't' })
    const canvas = $('[data-pe-canvas]')!
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
      expect(editor.held()).toBe(true)
    }, slow)
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    let done = false
    const landing = editor.enqueue(() => {}).then(() => (done = true))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(done).toBe(false)
    fontLoaded()
    await landing
    expect(doc.layers[0]!.text).toBe(text.edited)
    text.gate = null
  })

  it('a run stopped while it waits for another long action applies nothing and holds nothing', async () => {
    const { component } = mountEditor({ doc: picture() })
    const editor = component
    const ctx = contextOf(component)
    ctx.hold('upscale-dialog')
    const stop = new AbortController()
    const starting = editor.enqueue(() => ctx.hold('agent'), true, stop.signal)
    stop.abort()
    await expect(starting).rejects.toBeDefined()
    ctx.release('upscale-dialog')
    expect(ctx.busy).toBe(false)
  })

  it('a Move drag held when a run starts is rendered where it was dragged before its frame is applied', async () => {
    // a 40 × 30 picture at 100 % sits at (180, 135); a red square at 4–10 on the layer above
    const doc = new PictureDoc(40, 30, blank(40, 30))
    const square = blank(40, 30)
    for (let y = 4; y < 10; y++)
      for (let x = 4; x < 10; x++) square.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
    doc.addLayer(square, 'red')
    const { $, root, component } = mountEditor({ doc })
    const editor = component
    root.focus()
    await fireEvent.keyDown(root, { key: 'v' })
    const canvas = $('[data-pe-canvas]')!
    const from = { clientX: 185, clientY: 140, pointerId: 1, button: 0, buttons: 1 }
    // the Move tool's code is in once a press takes
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, from)
      expect(editor.held()).toBe(true)
    }, slow)
    // dragged 10 px right, the button still down
    await fireEvent.pointerMove(canvas, { ...from, clientX: 195 })
    await editor.enqueue(() => editor.context().hold('agent'))
    expect(at(doc.layers[1]!.pixels, 15, 5)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[1]!.pixels, 5, 5)[3]).toBe(0)
    contextOf(component).release('agent')
  })

  it('the PDF page chooser, replaced by another or closed, answers Cancel: no import waits for it', async () => {
    const { render } = await import('@testing-library/svelte')
    const { default: PdfPage } = await import('../src/formats/PdfPage.svelte')
    const pages = { count: 2, render: () => blank(2, 2) }
    const ctx = { t: (k: string) => k } as never
    const first = vi.fn()
    const second = vi.fn()
    const view = render(PdfPage, { ctx, close() {}, pages: pages as never, done: first })
    await view.rerender({ ctx, close() {}, pages: pages as never, done: second })
    expect(first).toHaveBeenCalledWith(null)
    view.unmount()
    expect(second).toHaveBeenCalledWith(null)
  })

  it('a dialog request replaced before it shows is answered as cancelled at once (a second PDF page chooser)', async () => {
    const { component } = mountEditor({ doc: picture() })
    const ctx = contextOf(component) as unknown as {
      dialog(component: unknown, props: object, options?: { replaced?: () => void }): void
    }
    const { default: PdfPage } = await import('../src/formats/PdfPage.svelte')
    const pages = { count: 2, render: () => blank(2, 2) }
    const replaced = vi.fn()
    ctx.dialog(PdfPage, { pages, done() {} }, { replaced })
    ctx.dialog(PdfPage, { pages, done() {} })
    expect(replaced).toHaveBeenCalledOnce()
  })

  it('a press while a release is still running is not taken: no half-started press', async () => {
    let downs = 0
    let landed = () => {}
    const gated: import('../src/tools/context').Pack = {
      tools: [
        (await import('../src/tools/registry')).defineTool('pen', {
          create: () => ({
            down: () => void downs++,
            move() {},
            up: () => new Promise<void>((resolve) => (landed = resolve)),
          }),
        }),
      ],
      commands: [],
      panels: [],
    }
    const { $, root, component } = mountEditor({ doc: picture(), packs: [gated] })
    const editor = component as unknown as { held(): boolean }
    root.focus()
    await fireEvent.keyDown(root, { key: 'p' })
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 199, clientY: 149, pointerId: 1, button: 0 }
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
      expect(editor.held()).toBe(true)
    }, slow)
    await fireEvent.pointerUp(canvas, { ...point, buttons: 0 })
    const before = downs
    await fireEvent.pointerDown(canvas, { ...point, buttons: 1 })
    expect(downs).toBe(before)
    landed()
  })

  it('a dialog marked data-busy-exempt that mounts while the editor is busy takes input (Remove Background)', async () => {
    const { root, component } = mountEditor({ doc: picture() })
    contextOf(component).hold('agent')
    await tick()
    const panel = document.createElement('div')
    panel.setAttribute('data-busy-exempt', '')
    const apply = document.createElement('button')
    panel.append(apply)
    root.append(panel)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(apply.closest('[inert]')).toBeNull()
    contextOf(component).release('agent')
  })

  it('Rasterize acts on the layer active at the click, after the edits before it land', async () => {
    const doc = picture()
    const shape = { geometry: { kind: 'rect', box: [0, 0, 2, 2] }, fill: '#ff0000', stroke: null }
    doc.layers[0]!.shape = structuredClone(shape) as never
    doc.layers[1]!.shape = structuredClone(shape) as never
    doc.active = 0
    const { edit, $, component } = mountEditor({ doc })
    const ctx = contextOf(component) as unknown as {
      enqueue<T>(work: () => Promise<T>): Promise<T>
    }
    let landed = () => {}
    ctx.enqueue(() => new Promise<void>((resolve) => (landed = resolve)))
    await clickMenu($, 'layer')
    await fireEvent.click($('[data-pe-rasterize-layer]')!)
    void edit(() => (doc.active = 1))
    landed()
    await waitFor(() => expect(doc.layers[0]!.shape).toBeUndefined(), slow)
    expect(doc.layers[1]!.shape).toBeDefined()
  })

  it('a control mounted while the editor is busy takes no input either', async () => {
    const { $, component } = mountEditor({ doc: picture() })
    contextOf(component).hold('agent')
    await tick()
    const late = document.createElement('button')
    $('.pe-stage')!.append(late)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(late.closest('[inert]')).not.toBeNull()
    contextOf(component).release('agent')
  })

  it("Enter never applies a dialog's OK while the editor is busy", async () => {
    const doc = picture()
    const { $, root, component } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-width]')).not.toBeNull(), slow)
    await fireEvent.input($('[data-pe-size-width]')!, { target: { value: '8' } })
    contextOf(component).hold('agent')
    await fireEvent.keyDown(root, { key: 'Enter' })
    expect([doc.width, doc.height]).toEqual([4, 3])
    contextOf(component).release('agent')
  })
})

describe('Save never runs during a long action (the Image tab)', () => {
  /** the Image tab on a 40 × 30 PNG, with the AI's surface; the canvas's PNG stands in */
  async function openTab() {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 30, close() {} }))
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            putImageData() {},
            fillRect() {},
            drawImage() {},
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              width: w,
              height: h,
              data: new Uint8ClampedArray(w * h * 4).fill(255),
            }),
          }
        }
        async convertToBlob() {
          return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
        }
      },
    )
    const { mountEditor: mountTab } = await import('../src/shell.svelte')
    const container = document.createElement('div')
    document.body.append(container)
    const file = {
      id: 'f',
      name: 'a.png',
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
      lastModified: 1,
    }
    const context = {
      platform: {},
      lang: 'en',
      file,
      agentSessionId: 's',
      onDirty() {},
      onTitle() {},
      exportFile: async () => {},
    } as never
    const handle = await mountTab(container, context)
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    await waitFor(() => expect($('[data-pe-canvas]')).not.toBeNull(), slow)
    return { handle, file, $ }
  }

  it('Save with a stroke still held on an unchanged file saves the stroke, not the file as opened', async () => {
    const { handle, file, $ } = await openTab()
    $('[data-image-editor]')!.focus()
    await fireEvent.keyDown($('[data-image-editor]')!, { key: 'b' })
    // a 40 × 30 picture opens in Pixel art mode: the Brush group's tool is the Pencil, whose
    // code loads first (a press meanwhile is not taken)
    await waitFor(() => expect($('[data-pe-pencil-size]')).not.toBeNull(), slow)
    const canvas = $('[data-pe-canvas]')!
    const point = { clientX: 200, clientY: 150, pointerId: 1, button: 0, buttons: 1 }
    await waitFor(async () => {
      await fireEvent.pointerDown(canvas, point)
      expect(
        canvas
          .closest('[data-image-editor]')!
          .querySelector('[data-pe-group="brush"][aria-pressed="true"]'),
      ).not.toBeNull()
    }, slow)
    await fireEvent.pointerMove(canvas, { ...point, clientX: 210 })
    const saved = await handle.save()
    expect(saved).not.toBe(file)
    handle.dispose()
  })

  it('Save As encodes under its own hold, after its options are confirmed: nothing changes the picture meanwhile', async () => {
    const { handle, $ } = await openTab()
    let inertWhileEncoding: boolean | undefined
    const convert = OffscreenCanvas.prototype as unknown as { convertToBlob(): Promise<Blob> }
    const own = convert.convertToBlob
    convert.convertToBlob = async function (this: unknown) {
      inertWhileEncoding ??= !!$('[data-pe-canvas]')!.closest('[inert]')
      return own.call(this)
    }
    const saving = handle.save({ format: 'png' })
    const ok = await waitFor(() => {
      const found = $('[data-pe-quality-ok]')
      expect(found).not.toBeNull()
      return found!
    }, slow)
    ok.click()
    await saving
    expect(inertWhileEncoding).toBe(true)
    // the hold ends with the bytes
    expect($('[data-pe-canvas]')!.closest('[inert]')).toBeNull()
    handle.dispose()
  })

  it("Save during an agent's batch waits until it has ended, and saves what is left (stopped: rolled back)", async () => {
    model.hold = true
    const { handle } = await openTab()
    const agent = handle.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] } as never)
    const batch = agent.execute({
      runId: 'r',
      call: { id: 'c', name: 'image_apply', input: { ops: [{ op: 'upscale', scale: 2 }] } },
    } as never)
    await waitFor(() => expect(model.signals).toHaveLength(1), slow)
    let saved = false
    const saving = handle.save().then(() => (saved = true))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(saved).toBe(false)
    await agent.endRun({ runId: 'r' } as never)
    await batch
    await saving
    expect(saved).toBe(true)
    handle.dispose()
  })
})
