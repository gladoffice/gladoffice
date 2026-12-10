// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The auto adjustments (docs/spec/image-editor.md, Auto adjustments): Auto Tone, Auto Color,
// the Levels and Temperature/Tint dialogs' Auto and eyedroppers, Auto Enhance's analysis and
// dialog, and their image_apply ops, on synthetic pictures.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  analyse,
  autoColor,
  autoTone,
  neutralTemperatureTint,
  pickLevels,
  type Plan,
} from '../src/adjust/auto'
import {
  levelTables,
  luma,
  mapTables,
  neutralLevel,
  temperatureTintTables,
} from '../src/adjust/maths'
import { adjustmentDef, type Values } from '../src/adjust/registry'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { loadFilter } from '../src/filters/filter'
import { addAdjustmentLayer, groupLayer, install } from '../src/layers/model'
import { adjust } from '../src/packs/adjust'
import { blank, type Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import { at, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** a picture whose pixel (x, y) is `color(x, y)` */
function picture(w: number, h: number, color: (x: number, y: number) => number[]): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) p.data.set([...color(x, y), 255], (y * w + x) * 4)
  return p
}

/** a seeded random number in [0, 1) (mulberry32) */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const levelsOn = (p: Pixels, channels: Parameters<typeof levelTables>[0]) => {
  const out = blank(p.width, p.height)
  const [r, g, b] = levelTables(channels)
  mapTables(p, out, r, g, b)
  return out
}

const range = (p: Pixels) => {
  let lo = 255
  let hi = 0
  for (let i = 0; i < p.data.length; i += 4)
    for (let c = 0; c < 3; c++) {
      lo = Math.min(lo, p.data[i + c]!)
      hi = Math.max(hi, p.data[i + c]!)
    }
  return [lo, hi]
}

describe('auto adjustments', () => {
  it('auto tone stretches a dark low-contrast picture with the same points for every channel', () => {
    const p = picture(64, 64, (x, y) => {
      const v = 20 + ((x + y * 64) % 81)
      return [v, v - 5, v + 5]
    })
    const channels = autoTone(p)
    expect(channels.slice(1)).toEqual([neutralLevel(), neutralLevel(), neutralLevel()])
    expect(channels[0]!.black).toBeGreaterThanOrEqual(15)
    expect(channels[0]!.white).toBeLessThanOrEqual(105)
    const [lo, hi] = range(levelsOn(p, channels))
    expect(lo).toBeLessThanOrEqual(3)
    expect(hi).toBeGreaterThanOrEqual(252)
  })

  it('auto tone leaves a flat picture as it is', () => {
    expect(autoTone(solid(8, 8, [120, 120, 120, 255]))[0]).toEqual(neutralLevel())
  })

  it('auto tone reads a one-pixel-wide selection of a large picture', () => {
    const p = picture(2048, 2048, (x, y) =>
      x === 101 ? [20 + (y >> 5), 20 + (y >> 5), 20 + (y >> 5)] : [128, 128, 128],
    )
    const mask = new Uint8Array(2048 * 2048)
    for (let y = 0; y < 2048; y++) mask[y * 2048 + 101] = 255
    const tone = autoTone(p, mask)[0]!
    expect(tone.black).toBeLessThanOrEqual(21)
    expect(tone.white).toBeGreaterThanOrEqual(80)
    expect(tone.white).toBeLessThan(90)
  })

  it('auto color neutralises a warm cast within two levels', () => {
    const p = picture(160, 8, (x) => {
      const v = 40 + x
      return [Math.round(v * 1.12), v, Math.round(v * 0.85)]
    })
    const out = levelsOn(p, autoColor(p))
    for (let x = 20; x < 140; x++) {
      const [r, g, b] = at(out, x, 4)
      expect(Math.abs(r! - g!), `x ${x}`).toBeLessThanOrEqual(2)
      expect(Math.abs(b! - g!), `x ${x}`).toBeLessThanOrEqual(2)
    }
    // so mild a cast is not one of Auto Enhance's findings (a warm scene measures as much);
    // a strong one is
    expect(analyse(p).steps.find((s) => s.id === 'color')).toMatchObject({ needed: false })
    const strong = picture(160, 8, (x) => {
      const v = 40 + x
      return [Math.round(v * 1.2), v, Math.round(v * 0.7)]
    })
    expect(analyse(strong).steps.find((s) => s.id === 'color')).toMatchObject({
      needed: true,
      finding: 'autoWarmCast',
    })
  })

  it('the noise estimate finds noise on a noisy flat picture and none on a clean one', () => {
    const next = random(7)
    const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
    const noisy = picture(256, 256, () => {
      const v = Math.round(128 + 8 * gauss())
      return [v, v, v]
    })
    const plan = analyse(noisy)
    expect(plan.measures.noiseSigma).toBeGreaterThan(6.5)
    expect(plan.measures.noiseSigma).toBeLessThan(9.5)
    expect(plan.steps[0]).toEqual({ id: 'noise', needed: true, finding: 'autoNoise' })
    const clean = analyse(solid(256, 256, [128, 128, 128, 255]))
    expect(clean.measures.noiseSigma).toBe(0)
    expect(clean.steps[0]).toEqual({ id: 'noise', needed: false, finding: 'autoFine' })
  })

  it('softness is found on a blurred picture and not on a sharp one', async () => {
    const next = random(3)
    const blocks = Array.from({ length: 32 * 32 }, () => 40 + Math.floor(next() * 176))
    const sharp = picture(256, 256, (x, y) => {
      const v = blocks[(y >> 3) * 32 + (x >> 3)]!
      return [v, v, v]
    })
    expect(analyse(sharp).steps.at(-1)).toEqual({
      id: 'sharpen',
      needed: false,
      finding: 'autoFine',
    })
    const blur = await loadFilter('gaussian-blur')
    const soft = blank(256, 256)
    blur.render({ radius: 4 })(sharp, soft)
    expect(analyse(soft).steps.at(-1)).toEqual({ id: 'sharpen', needed: true, finding: 'autoSoft' })
  })

  it('a black and white picture skips the colour step', () => {
    const grey = picture(64, 64, (x) => [x * 3, x * 3, x * 3])
    expect(analyse(grey).steps.map((s) => s.id)).toEqual(['noise', 'tone', 'sharpen'])
    const colour = picture(64, 64, (x) => [x * 3, 100, 200 - x * 2])
    expect(analyse(colour).steps.map((s) => s.id)).toEqual(['noise', 'tone', 'color', 'sharpen'])
  })

  it('the gray point pick turns the picked pixel neutral; black and white picks set the channel points', () => {
    const start = [neutralLevel(), neutralLevel(), neutralLevel(), neutralLevel()]
    const one = (rgb: number[]) => picture(1, 1, () => rgb)
    const grey = at(levelsOn(one([180, 120, 90]), pickLevels(start, [180, 120, 90], 'grey')), 0, 0)
    expect(Math.abs(grey[0]! - grey[1]!)).toBeLessThanOrEqual(2)
    expect(Math.abs(grey[2]! - grey[1]!)).toBeLessThanOrEqual(2)
    expect(Math.abs(grey[1]! - luma(180, 120, 90))).toBeLessThanOrEqual(2)
    const black = pickLevels(start, [40, 50, 60], 'black')
    expect(black.map((l) => l.black)).toEqual([0, 40, 50, 60])
    expect(at(levelsOn(one([40, 50, 60]), black), 0, 0)).toEqual([0, 0, 0, 255])
    const white = pickLevels(start, [200, 210, 220], 'white')
    expect(white.map((l) => l.white)).toEqual([255, 200, 210, 220])
    expect(at(levelsOn(one([200, 210, 220]), white), 0, 0)).toEqual([255, 255, 255, 255])
  })

  it('the neutral pick sets temperature and tint that neutralise the pixel', () => {
    const { temperature, tint } = neutralTemperatureTint([180, 160, 140])
    expect(temperature).toBeLessThan(0)
    const [r, g, b] = temperatureTintTables(temperature, tint)
    const out = [r[180]!, g[160]!, b[140]!]
    expect(Math.max(...out) - Math.min(...out)).toBeLessThanOrEqual(2)
    // black holds no colour: nothing changes
    expect(neutralTemperatureTint([0, 0, 0])).toEqual({ temperature: 0, tint: 0 })
  })

  it('auto tone and auto color are Image menu rows with their keys, one undo step each, disabled on a layer without pixels', async () => {
    const dark = picture(40, 30, (x) => [30 + x, 30 + x, 40 + x])
    const { doc, $, edit } = mountEditor({ doc: new PictureDoc(40, 30, dark), packs: [adjust] })
    await clickMenu($, 'image')
    expect($('[data-pe-command-autoTone]')!.textContent!.trim()).toBe('Auto Tone Ctrl+Shift+L')
    expect($('[data-pe-command-autoColor]')!.textContent!.trim()).toBe('Auto Color Ctrl+Shift+B')
    expect($('[data-pe-command-autoEnhance]')!.textContent!.trim()).toBe('Auto Enhance…')
    await fireEvent.click($('[data-pe-command-autoTone]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['autoTone']))
    expect(range(doc.layer.pixels)[1]).toBeGreaterThanOrEqual(250)
    await press('b', { ctrlKey: true, shiftKey: true })
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual(['autoTone', 'autoColor']),
    )
    await press('l', { ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(doc.history.steps).toHaveLength(3))
    // a locked layer: the rows are greyed out and say why; the keys do nothing
    await edit(() => (doc.layers[0]!.locked = true))
    await clickMenu($, 'image')
    const row = $('[data-pe-command-autoTone]')!
    expect(row.getAttribute('aria-disabled') ?? (row as HTMLButtonElement).disabled).toBeTruthy()
    expect(row.getAttribute('title')).toBe('The layer is locked.')
    await press('Escape')
    // a layer mask as the target: no picture to analyse
    await edit(() => {
      doc.layers[0]!.locked = false
      doc.layers[0]!.mask = { visible: true, pixels: solid(40, 30, [255, 255, 255, 255]) } as never
      doc.target = 'mask'
    })
    await clickMenu($, 'image')
    expect($('[data-pe-command-autoTone]')!.getAttribute('title')).toBe(
      'The active layer has no pixels.',
    )
  })

  it("the Levels dialog's Auto fills the fields and its eyedroppers take a canvas pick", async () => {
    const p = picture(4, 4, (x, y) => (x === 0 && y === 0 ? [180, 120, 90] : [40 + x * 20, 60, 80]))
    let picked: ((x: number, y: number) => void) | null = null
    const ctx = {
      doc: new PictureDoc(4, 4, p),
      version: 0,
      t: (k: string) => k,
      pickPoint: (done: typeof picked) => (picked = done),
    } as unknown as ToolContext
    const def = adjustmentDef('levels')!
    const { default: Dialog } = await def.dialog!()
    const shown: Values[] = []
    const session = {
      preview: true,
      show: (v: Values) => shown.push(v),
      ok: vi.fn(),
      cancel: vi.fn(),
    }
    const { container } = render(Dialog, {
      props: { ctx, close: () => {}, def, values: def.defaults(), session },
    })
    await fireEvent.click(container.querySelector('[data-pe-auto]')!)
    await waitFor(() => expect(shown.at(-1)).toEqual({ channels: autoTone(p) }))
    const black = container.querySelector<HTMLInputElement>('[data-pe-levels-input="black"]')!
    expect(Number(black.value)).toBe(autoTone(p)[0]!.black)
    const grey = container.querySelector('[data-pe-pick="grey"]')!
    await fireEvent.click(grey)
    expect(grey.getAttribute('aria-pressed')).toBe('true')
    expect(picked).toBeTypeOf('function')
    picked!(0.5, 0.5)
    await waitFor(() => {
      const channels = (shown.at(-1) as { channels: ReturnType<typeof autoTone> }).channels
      expect(channels.slice(1).map((l) => l.gamma)).not.toEqual([1, 1, 1])
    })
    expect(grey.getAttribute('aria-pressed')).toBe('false')
  })

  it("Auto on an adjustment layer inside a group reads the group's layers below it; an eyedropper on a transparent pixel changes nothing", async () => {
    const p = picture(8, 8, (x, y) => [30 + x * 10, 40 + y * 10, 50 + x * 5])
    const doc = new PictureDoc(8, 8, p)
    // the full layer model, which composites groups, as the editor installs it
    install(doc)
    groupLayer(doc, 'Group', 0)
    addAdjustmentLayer(doc, 'levels', adjustmentDef('levels')!.defaults(), 'Levels', 0)
    expect(doc.layer.kind).toBe('adjustment')
    expect(doc.layer.parent).toBe(doc.layers.at(-1)!.id)
    let picked: ((x: number, y: number) => void) | null = null
    const ctx = {
      doc,
      version: 0,
      t: (k: string) => k,
      snapshot: () => doc.flatten(),
      pickPoint: (done: typeof picked) => (picked = done),
    } as unknown as ToolContext
    const def = adjustmentDef('levels')!
    const { default: Dialog } = await def.dialog!()
    const shown: Values[] = []
    const session = {
      preview: true,
      show: (v: Values) => shown.push(v),
      ok: vi.fn(),
      cancel: vi.fn(),
    }
    const { container } = render(Dialog, {
      props: { ctx, close: () => {}, def, values: def.defaults(), session },
    })
    await fireEvent.click(container.querySelector('[data-pe-auto]')!)
    await waitFor(() => expect(shown.at(-1)).toEqual({ channels: autoTone(p) }))
    // a transparent pixel holds no colour to pick
    doc.layers[0]!.pixels.data[3] = 0
    const count = shown.length
    await fireEvent.click(container.querySelector('[data-pe-pick="white"]')!)
    picked!(0.5, 0.5)
    await new Promise((r) => setTimeout(r, 20))
    expect(shown.length).toBe(count)
  })

  it("the temperature and tint dialog's Auto fills the sliders", async () => {
    const warm = picture(32, 8, (x) => [
      Math.round((60 + x * 4) * 1.15),
      60 + x * 4,
      Math.round((60 + x * 4) * 0.85),
    ])
    const ctx = {
      doc: new PictureDoc(32, 8, warm),
      version: 0,
      t: (k: string) => k,
    } as unknown as ToolContext
    const def = adjustmentDef('temperatureTint')!
    const { default: Dialog } = await def.dialog!()
    const shown: Values[] = []
    const session = {
      preview: true,
      show: (v: Values) => shown.push(v),
      ok: vi.fn(),
      cancel: vi.fn(),
    }
    const { container } = render(Dialog, {
      props: { ctx, close: () => {}, def, values: def.defaults(), session },
    })
    expect(container.querySelector('[data-pe-pick="neutral"]')).not.toBeNull()
    await fireEvent.click(container.querySelector('[data-pe-auto]')!)
    await waitFor(() =>
      expect((shown.at(-1) as { temperature: number }).temperature).toBeLessThan(-10),
    )
  })

  it('the Auto Enhance dialog lists the steps in order with findings and applies the checked ones as one step', async () => {
    const plan: Plan = {
      steps: [
        { id: 'noise', needed: true, finding: 'autoNoise' },
        { id: 'tone', needed: true, finding: 'autoTooDark' },
        { id: 'color', needed: false, finding: 'autoFine' },
        { id: 'sharpen', needed: true, finding: 'autoSoft' },
      ],
      noise: 4,
      tone: { ...neutralLevel(), black: 10, white: 200, gamma: 1.4 },
      temperature: -20,
      tint: 5,
      amount: 80,
      radius: 1,
      measures: { meanLuma: 60, black: 10, white: 200, a: 0, b: 1, noiseSigma: 5, sharpness: 40 },
    }
    const ctx = {
      doc: new PictureDoc(4, 4, solid(4, 4, [60, 60, 60, 255])),
      version: 0,
      t: (k: string) => k,
    } as unknown as ToolContext
    const { default: Dialog } = await import('../src/adjust/AutoEnhance.svelte')
    const def = await loadFilter('auto-enhance')
    const shown: Values[] = []
    const session = {
      preview: true,
      show: (v: Values) => shown.push(v),
      ok: vi.fn(),
      cancel: vi.fn(),
    }
    const { container } = render(Dialog, { props: { ctx, close: () => {}, def, plan, session } })
    const steps = [...container.querySelectorAll<HTMLElement>('[data-pe-auto-step]')]
    expect(steps.map((s) => s.dataset.peAutoStep)).toEqual(['noise', 'tone', 'color', 'sharpen'])
    expect(steps.map((s) => s.querySelector('[data-pe-auto-finding]')!.textContent)).toEqual([
      'Visible noise',
      'Too dark',
      'Looks fine',
      'Slightly soft',
    ])
    expect(
      steps.map((s) => s.querySelector<HTMLInputElement>('[data-pe-auto-step-on]')!.checked),
    ).toEqual([true, true, false, true])
    await waitFor(() =>
      expect(shown.at(-1)).toMatchObject({ noise: 4, black: 10, temperature: 0, amount: 80 }),
    )
    // the sharpening left out
    await fireEvent.click(steps[3]!.querySelector('[data-pe-auto-step-on]')!)
    await fireEvent.click(container.querySelector('[data-pe-adjust-ok]')!)
    expect(session.ok).toHaveBeenCalledWith(
      expect.objectContaining({ noise: 4, gamma: 1.4, amount: 0 }),
    )

    // from the Image menu: the dialog on the layer, OK is one step "Auto Enhance"
    const dark = picture(40, 30, (x) => [20 + x, 20 + x, 30 + x])
    const editor = mountEditor({ doc: new PictureDoc(40, 30, dark), packs: [adjust] })
    await clickMenu(editor.$, 'image')
    await fireEvent.click(editor.$('[data-pe-command-autoEnhance]')!)
    await fireEvent.click(await found(editor.$, '[data-pe-dialog] [data-pe-adjust-ok]'))
    await waitFor(() =>
      expect(editor.doc.history.steps.map((s) => s.label)).toEqual(['autoEnhance']),
    )
    expect(range(editor.doc.layer.pixels)[1]).toBeGreaterThan(200)
  })

  it('autoTone, autoColor and autoEnhance are image_apply ops; analyse changes nothing', async () => {
    const body = imageOpCatalogBody()
    for (const op of ['autoTone', 'autoColor', 'autoEnhance'])
      expect(body.ops.find((e) => e.op === op)?.group, op).toBe('adjust')
    // Auto Enhance's map is no Filter op of its own
    expect(body.ops.filter((e) => e.op === 'autoEnhance')).toHaveLength(1)
    const dark = picture(32, 32, (x, y) => [20 + x + y, 20 + x + y, 30 + x + y])
    const doc = new PictureDoc(32, 32, dark)
    const read = await applyImageOps(doc, [{ op: 'autoEnhance', analyse: true }])
    expect(read).toMatchObject({
      changed: false,
      summary: [expect.stringContaining('tone: Too dark')],
    })
    expect(doc.layer.pixels.data).toEqual(dark.data)
    expect(await applyImageOps(doc, [{ op: 'autoTone' }])).toMatchObject({ changed: true })
    expect(range(doc.layer.pixels)[1]).toBeGreaterThanOrEqual(250)
    expect(await applyImageOps(doc, [{ op: 'autoColor' }])).toMatchObject({ changed: true })
    const enhanced = await applyImageOps(doc, [
      { op: 'autoEnhance', steps: { noise: 0, sharpen: 0 } },
    ])
    expect(enhanced).toMatchObject({ changed: true })
    const bad = await applyImageOps(doc, [{ op: 'autoEnhance', steps: { tone: 200 } }])
    expect(bad).toMatchObject({ failure: { error: expect.stringMatching(/tone/) } })
    // analyse of another layer leaves the active layer as it was
    doc.addLayer(dark, 'copy')
    doc.active = 0
    expect(
      await applyImageOps(doc, [{ op: 'autoEnhance', analyse: true, layer: 1 }]),
    ).toMatchObject({
      changed: false,
    })
    expect(doc.active).toBe(0)
  })

  it('a night scene with its highlights and a product on white with its shadows look fine; a sepia cast is limited', () => {
    const tone = (p: Pixels) => analyse(p).steps.find((s) => s.id === 'tone')!.finding
    // dark sky with a row of lit windows
    const night = picture(200, 100, (x, y) =>
      y < 5 ? [255, 255, 255] : [20 + (x % 40), 20 + (x % 40), 30 + (x % 40)],
    )
    expect(tone(night)).not.toBe('autoTooDark')
    // a dark object on a white backdrop
    const product = picture(200, 100, (x) => (x < 30 ? [10 + x, 10 + x, 10 + x] : [250, 250, 250]))
    expect(tone(product)).not.toBe('autoTooBright')
    const sepia = picture(200, 100, (x) => {
      const v = 0.6 + x / 500
      return [200 * v, 150 * v, 100 * v].map(Math.round)
    })
    const plan = analyse(sepia)
    expect(plan.steps.find((s) => s.id === 'color')!.finding).toBe('autoWarmCast')
    expect(Math.abs(plan.temperature)).toBeLessThan(100)
  })

  it("the app's autoEnhance runs through the filter worker's hook", async () => {
    const dark = picture(32, 32, (x, y) => [20 + x + y, 20 + x + y, 30 + x + y])
    const doc = new PictureDoc(32, 32, dark)
    const calls: string[] = []
    const filter = async (name: string, _: unknown, src: { data: Uint8ClampedArray }) => {
      calls.push(name)
      return { ...src, data: new Uint8ClampedArray(src.data.length).fill(200) } as never
    }
    const env = { filter } as unknown as Parameters<typeof applyImageOps>[2]
    expect(await applyImageOps(doc, [{ op: 'autoEnhance' }], env)).toMatchObject({ changed: true })
    expect(calls).toEqual(['auto-enhance'])
    expect(doc.layer.pixels.data[0]).toBe(200)
  })
})
