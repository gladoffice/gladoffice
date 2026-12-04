// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Filter menu (docs/spec/image-editor.md, More adjustments and filters; Acceptance).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import addNoise from '../src/filters/add-noise'
import { defineFilter } from '../src/filters/def'
import { applyFilter, openFilter, type FilterDef, type FilterValues } from '../src/filters/filter'
import gaussianBlur from '../src/filters/gaussian-blur'
import pixelate from '../src/filters/pixelate'
import reduceNoise from '../src/filters/reduce-noise'
import unsharpMask from '../src/filters/unsharp-mask'
import { filters } from '../src/packs/filters'
import { blank, type Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import { at, boxMask, clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const run = (def: FilterDef, values: Partial<FilterValues>, src: Pixels): Pixels => {
  const out = blank(src.width, src.height)
  def.render({ ...def.defaults(), ...values } as FilterValues)(src, out)
  return out
}

/** a picture whose left half is black and right half white, opaque */
function halves(width: number, height: number): Pixels {
  const p = solid(width, height, [0, 0, 0, 255])
  for (let y = 0; y < height; y++)
    for (let x = width / 2; x < width; x++) p.data.set([255, 255, 255, 255], (y * width + x) * 4)
  return p
}

/** the spread of the red channel over a box */
function spread(p: Pixels, x0: number, y0: number, x1: number, y1: number): number {
  let lo = 255
  let hi = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const v = at(p, x, y)[0]!
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  return hi - lo
}

const contextOf = (doc: PictureDoc) =>
  ({
    doc,
    version: 0,
    recomposite() {},
    setLastFilter() {},
    notice() {},
    t: (k: string) => k,
    hold() {},
    release() {},
    enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
    cancellable: () => new AbortController().signal,
    percent: (share: number) => `${Math.round(share * 100)}%`,
  }) as unknown as ToolContext

describe('filters', () => {
  it('gaussian blur, unsharp mask, noise, reduce noise and pixelate filter the layer inside the selection', async () => {
    // Gaussian blur: the edge softens, flat areas stay, a 0.1 px radius changes nothing
    const edge = halves(40, 4)
    const blurred = run(gaussianBlur, { radius: 3 }, edge)
    expect(at(blurred, 19, 1)[0]).toBeGreaterThan(40)
    expect(at(blurred, 20, 1)[0]).toBeLessThan(215)
    expect(at(blurred, 0, 1)).toEqual([0, 0, 0, 255])
    expect(at(blurred, 39, 1)).toEqual([255, 255, 255, 255])
    expect(at(blurred, 19, 1)[3]).toBe(255)
    expect([...run(gaussianBlur, { radius: 0.1 }, edge).data]).toEqual([...edge.data])
    // a large radius (three box passes) still keeps the order of the edge
    const wide = run(gaussianBlur, { radius: 40 }, halves(200, 2))
    expect(at(wide, 80, 0)[0]).toBeLessThan(at(wide, 120, 0)[0]!)
    // premultiplied alpha: red next to transparent stays red, only its alpha fades
    const red = blank(20, 1)
    for (let x = 0; x < 10; x++) red.data.set([255, 0, 0, 255], x * 4)
    const faded = run(gaussianBlur, { radius: 2 }, red)
    const rim = at(faded, 10, 0)
    expect(rim[3]).toBeGreaterThan(0)
    expect(rim[3]).toBeLessThan(255)
    expect(rim.slice(0, 3)).toEqual([255, 0, 0])

    // Unsharp mask: the edge overshoots on both sides; a high threshold leaves it alone
    const grey = solid(40, 2, [60, 60, 60, 255])
    for (let y = 0; y < 2; y++)
      for (let x = 20; x < 40; x++) grey.data.set([180, 180, 180, 255], (y * 40 + x) * 4)
    const sharp = run(unsharpMask, { amount: 100, radius: 2, threshold: 0 }, grey)
    expect(at(sharp, 19, 0)[0]).toBeLessThan(60)
    expect(at(sharp, 20, 0)[0]).toBeGreaterThan(180)
    expect(at(sharp, 0, 0)).toEqual([60, 60, 60, 255])
    expect([...run(unsharpMask, { amount: 100, radius: 2, threshold: 255 }, grey).data]).toEqual([
      ...grey.data,
    ])

    // Add noise: seeded (the same twice), alpha kept, monochromatic moves r, g and b together
    const flat = solid(16, 16, [128, 128, 128, 200])
    const noisy = run(addNoise, { amount: 30, distribution: 'uniform', monochromatic: false }, flat)
    expect([
      ...run(addNoise, { amount: 30, distribution: 'uniform', monochromatic: false }, flat).data,
    ]).toEqual([...noisy.data])
    expect(spread(noisy, 0, 0, 16, 16)).toBeGreaterThan(20)
    expect(at(noisy, 3, 3)[3]).toBe(200)
    expect(
      at(noisy, 3, 3)[0] === at(noisy, 3, 3)[1] && at(noisy, 3, 4)[0] === at(noisy, 3, 4)[1],
    ).toBe(false)
    const mono = run(addNoise, { amount: 30, distribution: 'gaussian', monochromatic: true }, flat)
    for (let i = 0; i < mono.data.length; i += 4) {
      expect(mono.data[i]).toBe(mono.data[i + 1])
      expect(mono.data[i]).toBe(mono.data[i + 2])
    }
    expect(spread(mono, 0, 0, 16, 16)).toBeGreaterThan(20)
    expect([...run(addNoise, { amount: 0 }, flat).data]).toEqual([...flat.data])

    // Reduce noise: a noisy flat area evens out, a hard edge stays hard
    const speckled = run(
      addNoise,
      { amount: 12, distribution: 'gaussian', monochromatic: true },
      halves(32, 16),
    )
    const calm = run(reduceNoise, { strength: 8, preserveDetails: 60 }, speckled)
    expect(spread(calm, 2, 2, 12, 14)).toBeLessThan(spread(speckled, 2, 2, 12, 14) / 2)
    expect(at(calm, 14, 8)[0]).toBeLessThan(40)
    expect(at(calm, 17, 8)[0]).toBeGreaterThan(215)

    // Pixelate: each cell is the average of its pixels
    const ramp = blank(4, 2)
    for (let x = 0; x < 4; x++)
      for (let y = 0; y < 2; y++) ramp.data.set([x * 60, 0, 0, 255], (y * 4 + x) * 4)
    const cells = run(pixelate, { cellSize: 2 }, ramp)
    expect(at(cells, 0, 0)).toEqual([30, 0, 0, 255])
    expect(at(cells, 1, 1)).toEqual([30, 0, 0, 255])
    expect(at(cells, 3, 0)).toEqual([150, 0, 0, 255])

    // on the layer: inside the selection only (weighted by its mask), one named undo step each
    const grain = solid(40, 4, [60, 60, 60, 255])
    for (let y = 0; y < 4; y++)
      for (let x = 20; x < 40; x++) grain.data.set([180, 180, 180, 255], (y * 40 + x) * 4)
    const picture = run(
      addNoise,
      { amount: 6, distribution: 'uniform', monochromatic: true },
      grain,
    )
    for (const def of [gaussianBlur, unsharpMask, addNoise, reduceNoise, pixelate]) {
      const doc = new PictureDoc(40, 4, structuredClone(picture))
      doc.selection = boxMask(40, 4, [10, 0, 30, 2])
      doc.selection[40 * 1 + 19] = 128
      const before = structuredClone(doc.layer.pixels)
      const values = { ...def.defaults(), ...(def === pixelate ? { cellSize: 8 } : {}) }
      await applyFilter(contextOf(doc), def, values as FilterValues)
      expect(doc.history.steps.map((s) => s.label)).toEqual([def.name])
      const changed = (x: number, y: number) =>
        at(doc.layer.pixels, x, y).join() !== at(before, x, y).join()
      let inside = 0
      for (let y = 0; y < 2; y++) for (let x = 10; x < 30; x++) if (changed(x, y)) inside++
      expect(inside).toBeGreaterThan(4)
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 40; x++)
          if (y >= 2 || x < 10 || x >= 30) expect(changed(x, y)).toBe(false)
      doc.undo()
      expect([...doc.layer.pixels.data]).toEqual([...before.data])
    }
  })

  it('the last filter repeats', async () => {
    const { edit, doc, $ } = mountEditor({
      doc: new PictureDoc(40, 30, halves(40, 30)),
      packs: [filters],
    })
    // nothing to repeat yet
    await press('f', { ctrlKey: true, altKey: true })
    expect(doc.history.steps.length).toBe(0)

    await clickMenu($, 'filter')
    expect($('[data-pe-command-gaussianBlur]')!.textContent!.trim()).toBe('Gaussian blur…')
    for (const id of ['unsharpMask', 'addNoise', 'reduceNoise', 'pixelate'])
      expect($(`[data-pe-command-${id}]`)).not.toBeNull()
    await fireEvent.click($('[data-pe-command-gaussianBlur]')!)
    await waitFor(() =>
      expect($('[data-pe-dialog] [data-pe-filter-field="radius"]')).not.toBeNull(),
    )
    // Escape leaves the layer
    await press('Escape')
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.history.steps.length).toBe(0)

    await clickMenu($, 'filter')
    await fireEvent.click($('[data-pe-command-gaussianBlur]')!)
    await waitFor(() =>
      expect($('[data-pe-dialog] [data-pe-filter-field="radius"]')).not.toBeNull(),
    )
    await fireEvent.input($('[data-pe-dialog] [data-pe-filter-field="radius"]')!, {
      target: { value: '2' },
    })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    // the full run starts after the busy state has painted
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['gaussianBlur']))
    const once = at(doc.layer.pixels, 18, 10)[0]!
    expect(once).toBeGreaterThan(0)

    // Ctrl/⌘+Alt+F: the same filter with the same values, no dialog, one more step
    await press('f', { ctrlKey: true, altKey: true })
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual(['gaussianBlur', 'gaussianBlur']),
    )
    expect($('[data-pe-dialog]')).toBeNull()
    expect(at(doc.layer.pixels, 18, 10)[0]).toBeGreaterThan(once)
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 18, 10)[0]).toBe(once)
  })

  it('a filter previews a large image on a screen-sized copy and runs on the full image only on OK', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
    // 2000 × 1500 at 25 %: the preview runs on a 500 × 375 copy, its radius scaled with it
    const doc = new PictureDoc(2000, 1500, solid(2000, 1500, [10, 20, 30, 255]))
    const events: string[] = []
    const def = defineFilter({
      name: 'gaussianBlur',
      defaults: () => ({ radius: 8 }),
      fields: [{ key: 'radius', kind: 'range', min: 0.1, max: 250, px: true }],
      render: (values) => (src, dst) => {
        events.push(`render ${src.width} × ${src.height} r${values.radius}`)
        dst.data.set(src.data)
      },
    })
    let props:
      { session: { show(v: FilterValues): void; ok(v: FilterValues): unknown } } | undefined
    let busy = false
    const ctx = {
      ...contextOf(doc),
      view: { zoom: 0.25, x: 0, y: 0 },
      get busy() {
        return busy
      },
      hold() {
        busy = true
        events.push('busy')
      },
      release() {
        busy = false
        events.push('idle')
      },
      dialog: (_: unknown, p: typeof props) => (props = p),
    } as unknown as ToolContext
    openFilter(ctx, def)
    props!.session.show({ radius: 8 })
    expect(events).toEqual(['render 500 × 375 r2'])
    events.length = 0
    await props!.session.ok({ radius: 8 })
    expect(events).toEqual(['busy', 'render 2000 × 1500 r8', 'idle'])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['gaussianBlur'])
  })

  it('a small image previews at full size', () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
    const doc = new PictureDoc(400, 300, solid(400, 300, [10, 20, 30, 255]))
    const sizes: number[] = []
    const def = defineFilter({
      name: 'gaussianBlur',
      defaults: () => ({ radius: 8 }),
      fields: [{ key: 'radius', kind: 'range', min: 0.1, max: 250, px: true }],
      render: () => (src, dst) => {
        sizes.push(src.width)
        dst.data.set(src.data)
      },
    })
    let props: { session: { show(v: FilterValues): void } } | undefined
    const ctx = {
      ...contextOf(doc),
      view: { zoom: 0.25, x: 0, y: 0 },
      dialog: (_: unknown, p: typeof props) => (props = p),
    } as unknown as ToolContext
    openFilter(ctx, def)
    props!.session.show({ radius: 8 })
    expect(sizes).toEqual([400])
  })
})

describe('Repeat Filter', () => {
  it('Repeat Filter reads the pixels left by the preceding command', async () => {
    const doc = new PictureDoc(40, 4)
    const { edit, component } = mountEditor({ doc })
    const ctx = (component as unknown as { context(): ToolContext }).context()
    let paint!: () => void
    void ctx.enqueue(async () => {
      await new Promise<void>((resolve) => {
        paint = resolve
      })
      doc.edit('brush', (pixels) => pixels.data.set(halves(40, 4).data))
    })
    const filter = applyFilter(ctx, gaussianBlur, { radius: 3 } as FilterValues)
    expect(doc.history.size).toBe(0)
    paint()
    await filter
    expect(doc.layer.pixels.data).toEqual(run(gaussianBlur, { radius: 3 }, halves(40, 4)).data)
    await edit(() => doc.undo())
    expect(doc.layer.pixels.data).toEqual(halves(40, 4).data)
  })

  it('pressed twice, the second waits for the first: each blurs what the one before left', async () => {
    const doc = new PictureDoc(40, 4, halves(40, 4))
    const { edit, component } = mountEditor({ doc })
    const ctx = (component as unknown as { context(): ToolContext }).context()
    const values = { radius: 3 } as FilterValues
    const once = run(gaussianBlur, values, doc.layer.pixels)
    const twice = run(gaussianBlur, values, once)
    await Promise.all([
      applyFilter(ctx, gaussianBlur, values),
      applyFilter(ctx, gaussianBlur, values),
    ])
    expect(doc.layer.pixels.data).toEqual(twice.data)
    await edit(() => doc.undo())
    expect(doc.layer.pixels.data).toEqual(once.data)
  })
})

it('Repeat Filter keeps the layer and selection from the request', async () => {
  const doc = new PictureDoc(40, 4, halves(40, 4))
  const original = doc.layer
  const other = doc.addLayer(halves(40, 4), 'Other')
  doc.active = 0
  const { edit, component } = mountEditor({ doc })
  const ctx = component.context()
  const mask = new Uint8Array(160).fill(255, 0, 40)
  await edit(() => (doc.selection = mask))
  const values = { radius: 3 } as FilterValues
  const expected = run(gaussianBlur, values, original.pixels)
  let release!: () => void
  const changed = ctx.enqueue(
    () => {
      doc.active = 1
      doc.selection = null
    },
    {
      ready: new Promise<void>((r) => {
        release = r
      }),
    },
  )
  const applied = applyFilter(ctx, gaussianBlur, values)
  release()
  await changed
  await applied
  expect(original.pixels.data.slice(0, 160)).toEqual(expected.data.slice(0, 160))
  expect(original.pixels.data.slice(160)).toEqual(halves(40, 4).data.slice(160))
  expect(other.pixels.data).toEqual(halves(40, 4).data)
})
