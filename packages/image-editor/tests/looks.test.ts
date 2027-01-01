// SPDX-License-Identifier: Apache-2.0
// Filter › Looks… (docs/spec/image-editor.md, Looks): the looks are chains of the editor's own
// adjustments and filters, mixed with the picture by Amount; `applyLook` is their AI op.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { adjustmentDef, renderOf, type AdjustmentDef } from '../src/adjust/registry'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { LOOK_NOTES, myLooksNote } from '../src/agent/look'
import { validateOp } from '../src/agent/validate-op'
import { PictureDoc } from '../src/doc'
import { loadFilter } from '../src/filters/filter'
import { runFilter } from '../src/filters/filter.worker'
import { en as late } from '../src/late/locales/en'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { groupLayer } from '../src/layers/model'
import { forPsd, fromPsd } from '../src/layers/psd'
import { addLookLayers } from '../src/looks/layers'
import { layered, LOOK_GROUPS, LOOKS, lookById, type Look } from '../src/looks/looks'
import { myLooks } from '../src/looks/mine'
import { LOOK_ADJUSTMENTS, LOOK_FILTERS, renderLook } from '../src/looks/render'
import { blank, type Pixels } from '../src/pixels'
import { boxMask } from './harness'

/** a photo-like test picture: smooth colour gradients, a bright and a dark patch, some texture */
function photo(w: number, h: number, alpha = 255): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const u = x / w
      const v = y / h
      const t = ((x * 7 + y * 13) % 17) - 8
      p.data[i] = 40 + 180 * u + t
      p.data[i + 1] = 60 + 140 * v + t
      p.data[i + 2] = 200 - 150 * u * v + t
      p.data[i + 3] = alpha === 255 ? 255 : (x * 5 + y) % 256
    }
  return p
}

/** the chained steps without the mix, each at full strength, from the registries */
function chained(src: Pixels, look: Look): Pixels {
  let from = src
  for (const step of look.steps) {
    const to = blank(src.width, src.height)
    if (step.kind === 'adjustment') {
      const def = adjustmentDef(step.id) as AdjustmentDef
      const values = structuredClone(def.defaults()) as Record<string, unknown>
      for (const [k, v] of Object.entries(step.values))
        values[k] =
          v && typeof v === 'object' && !Array.isArray(v)
            ? { ...(values[k] as object), ...(v as object) }
            : v
      renderOf(def, values)(from, to)
    } else {
      const def = LOOK_FILTERS.get(step.id)!
      def.render({ ...def.defaults(), ...step.values })(from, to)
      const k = (step.mix ?? 100) / 100
      for (let i = 0; i < to.data.length; i += 4)
        for (let c = i; c < i + 3; c++)
          to.data[c] = from.data[c]! + (to.data[c]! - from.data[c]!) * k
    }
    from = to
  }
  return from
}

const mean = (p: Pixels) => {
  const sum = [0, 0, 0]
  for (let i = 0; i < p.data.length; i += 4) for (let c = 0; c < 3; c++) sum[c]! += p.data[i + c]!
  return sum.map((s) => s / (p.data.length / 4))
}

/** `p` reduced by an integer factor, each pixel the mean of its block */
function reduced(p: Pixels, f: number): Pixels {
  const w = Math.floor(p.width / f)
  const h = Math.floor(p.height / f)
  const out = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let s = 0
        for (let j = 0; j < f; j++)
          for (let i = 0; i < f; i++) s += p.data[((y * f + j) * p.width + x * f + i) * 4 + c]!
        out.data[(y * w + x) * 4 + c] = s / (f * f)
      }
  return out
}

describe('looks', () => {
  it('every look names only known adjustments and filters with values in range', () => {
    for (const look of LOOKS)
      for (const step of look.steps) {
        const where = `${look.id}: ${step.id}`
        if (step.kind === 'adjustment') {
          // the worker's map is the registry definition's own
          const def = adjustmentDef(step.id)!
          const map = LOOK_ADJUSTMENTS.get(step.id)!
          expect(def, where).toBeDefined()
          expect([map.tones, map.apply], where).toEqual([def.tones, def.apply])
        } else {
          expect(LOOK_FILTERS.get(step.id), where).toBeDefined()
          if (step.mix !== undefined) expect(step.mix).toBeGreaterThanOrEqual(0)
          if (step.mix !== undefined) expect(step.mix).toBeLessThanOrEqual(100)
        }
        // each step is a valid image_apply op of that adjustment or filter: its fields and ranges
        expect(() => validateOp({ op: step.id, ...step.values }), where).not.toThrow()
      }
  })

  it('the looks have unique ids, every group, a name and a description each', () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length)
    expect(LOOKS.length).toBeGreaterThanOrEqual(34)
    expect(new Set(LOOKS.map((l) => l.group))).toEqual(new Set(LOOK_GROUPS))
    const keys = late as Record<string, string>
    for (const group of LOOK_GROUPS) {
      const key = `lookGroup${group[0]!.toUpperCase()}${group.slice(1)}`
      expect(keys[key], key).toBeTruthy()
    }
    for (const look of LOOKS) {
      const key = `look${look.id[0]!.toUpperCase()}${look.id.slice(1)}`
      expect(keys[key], key).toBeTruthy()
      expect(LOOK_NOTES[look.id], look.id).toBeTruthy()
      expect(look.steps.length).toBeGreaterThan(0)
    }
    // the dialog lists them by group
    const order = LOOKS.map((l) => LOOK_GROUPS.indexOf(l.group))
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('amount 0 leaves the picture as it is', () => {
    const src = photo(24, 16)
    for (const look of LOOKS) expect(renderLook(src, look, 0).data, look.id).toEqual(src.data)
  })

  it('amount 100 is the chained steps', () => {
    const src = photo(24, 16)
    for (const look of LOOKS) {
      const want = chained(src, look)
      for (let i = 3; i < want.data.length; i += 4) want.data[i] = src.data[i]!
      expect(renderLook(src, look, 100).data, look.id).toEqual(want.data)
    }
  })

  it('a look of many steps holds two pictures besides the one given, the worker’s result among them', async () => {
    const src = photo(24, 16, 0)
    const wants = LOOKS.map((look) => chained(src, look))
    let made = 0
    class Counted extends Uint8ClampedArray {
      constructor(size: number) {
        super(size)
        if (size === src.data.length) made++
      }
    }
    vi.stubGlobal('Uint8ClampedArray', Counted)
    try {
      for (const [n, look] of LOOKS.entries()) {
        made = 0
        const values = { look: look.id, amount: 100, scale: 1 }
        const got = (await runFilter({ name: 'look', values, src })).data
        // Unsharp mask makes a blurred copy of its own
        const own = look.steps.some((s) => s.id === 'unsharpMask') ? 1 : 0
        expect(made - own, look.id).toBeLessThanOrEqual(2)
        const want = wants[n]!.data
        for (let i = 0; i < want.length; i++)
          expect(got[i], look.id).toBe(i % 4 === 3 ? src.data[i] : want[i])
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('amount mixes the result with the original per channel', () => {
    const src = photo(24, 16)
    for (const look of LOOKS) {
      const full = renderLook(src, look, 100)
      const half = renderLook(src, look, 50)
      for (let i = 0; i < src.data.length; i += 4)
        for (let c = i; c < i + 3; c++)
          expect(
            Math.abs(half.data[c]! - (src.data[c]! + full.data[c]!) / 2),
            look.id,
          ).toBeLessThanOrEqual(1)
      // every look changes the picture
      expect(full.data).not.toEqual(src.data)
    }
  })

  it('no look is another one at a different Amount', () => {
    const src = photo(48, 32)
    const change = (look: Look) => {
      const out = renderLook(src, look, 100).data
      return [...out].map((v, i) => v - src.data[i]!)
    }
    const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
    const changes = LOOKS.map((look) => ({ id: look.id, by: change(look) }))
    for (const a of changes)
      for (const b of changes) {
        if (a === b) continue
        // the share of a's change that no strength of b gives
        const k = Math.max(0, dot(a.by, b.by) / dot(b.by, b.by))
        const rest = a.by.map((v, i) => v - k * b.by[i]!)
        expect(Math.sqrt(dot(rest, rest) / dot(a.by, a.by)), `${a.id}, ${b.id}`).toBeGreaterThan(
          0.15,
        )
      }
  })

  it('a look is deterministic and leaves alpha untouched', () => {
    const src = photo(24, 16, 0)
    for (const look of LOOKS) {
      const a = renderLook(src, look, 80)
      expect(renderLook(src, look, 80).data, look.id).toEqual(a.data)
      for (let i = 3; i < a.data.length; i += 4) expect(a.data[i]).toBe(src.data[i])
    }
    // the picture given is not changed
    expect(src.data).toEqual(photo(24, 16, 0).data)
  })

  it('a look on a thumbnail keeps the mean colour of the full-size result', () => {
    const big = photo(320, 240)
    const small = reduced(big, 4)
    for (const look of LOOKS) {
      const full = mean(renderLook(big, look, 100))
      const thumb = mean(renderLook(small, look, 100, 0.25))
      for (let c = 0; c < 3; c++)
        expect(Math.abs(full[c]! - thumb[c]!), `${look.id} channel ${c}`).toBeLessThan(2.5)
    }
  })

  it('a look on a reduced copy gives Film grain the copy scale, as the filter dialog does', () => {
    const src = photo(80, 60)
    const values = { amount: 60, size: 2.5, roughness: 70, monochromatic: true }
    const look = { steps: [{ kind: 'filter', id: 'filmGrain', values }] } as unknown as Look
    const grain = LOOK_FILTERS.get('filmGrain')!
    const want = blank(80, 60)
    grain.render({ ...grain.defaults(), ...values, size: 2.5 * 0.25, scale: 0.25 })(src, want)
    expect(renderLook(src, look, 100, 0.25).data).toEqual(want.data)
  })

  it('the look filter imports no Svelte component and not the adjustment registry', () => {
    const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
    // every relative module a file reaches by value (static and dynamic imports, re-exports)
    const graph = (entry: string) => {
      const seen = new Set<string>()
      const visit = (file: string) => {
        if (seen.has(file)) return
        seen.add(file)
        if (!file.endsWith('.ts')) return
        const text = readFileSync(file, 'utf8')
        for (const [, a, b] of text.matchAll(
          /^(?:import|export) (?!type )[^'"]*?from '(\.[^']+)'|import\('(\.[^']+)'\)/gm,
        )) {
          const target = resolve(dirname(file), (a ?? b)!)
          visit(/\.(ts|svelte)$/.test(target) ? target : `${target}.ts`)
        }
      }
      visit(entry)
      return [...seen]
    }
    const bad = (files: string[]) => files.filter((f) => /\.svelte$|adjust\/registry\.ts$/.test(f))
    expect(bad(graph(`${src}/filters/look.ts`))).toEqual([])
    // the scan sees a definition's dialog
    expect(bad(graph(`${src}/adjust/curves.adjustment.ts`)).length).toBeGreaterThan(0)
  })

  it('the look filter runs in the filter worker by its file', async () => {
    const def = await loadFilter('look')
    expect(def.file).toBe('look')
    const src = photo(24, 16)
    const look = lookById('vintageFilm')!
    const values = { look: 'vintageFilm', amount: 60, scale: 0.5 }
    const out = await runFilter({ name: 'look', values, src })
    expect(out.data).toEqual(renderLook(src, look, 60, 0.5).data)
    // the dialog's preview on a scaled copy scales the look's distances
    expect(def.fields).toEqual([expect.objectContaining({ key: 'scale', px: true })])
  })
})

describe('looks as adjustment layers', () => {
  const layeredLooks = LOOKS.filter(layered)
  const names = { group: 'Look', of: (key: string) => key }
  /** the largest difference of a channel */
  const apart = (a: Pixels, b: Pixels) =>
    a.data.reduce((worst, v, i) => Math.max(worst, Math.abs(v - b.data[i]!)), 0)

  it('a look as layers shows what the look on the pixels gives, at any Amount', () => {
    expect(layeredLooks.length).toBeGreaterThanOrEqual(25)
    for (const look of layeredLooks)
      for (const amount of [100, 60]) {
        const doc = new PictureDoc(40, 20, photo(40, 20))
        addLookLayers(doc, look, amount, names)
        expect(doc.layers.map((l) => l.kind)).toEqual([
          undefined,
          ...look.steps.map(() => 'adjustment'),
          'group',
        ])
        const want = renderLook(photo(40, 20), look, amount)
        expect(apart(composite(doc.layers, 40, 20), want), look.id).toBeLessThanOrEqual(1)
        // one step, and the pixels under it are untouched
        expect(doc.history.steps.map((s) => s.label)).toEqual(['looks'])
        expect(doc.layers[0]!.pixels.data).toEqual(photo(40, 20).data)
        doc.undo()
        expect(doc.layers).toHaveLength(1)
      }
  })

  it('look layers keep to the selection and stay in the group of the layer below', () => {
    const doc = new PictureDoc(40, 20, photo(40, 20))
    groupLayer(doc, 'Photo')
    doc.active = 0
    doc.selection = boxMask(40, 20, [0, 0, 20, 20])
    addLookLayers(doc, lookById('sepia')!, 100, names)
    const own = doc.layers[doc.active]!
    expect(own).toMatchObject({ kind: 'group', name: 'Look', parent: doc.layers.at(-1)!.id })
    const got = composite(doc.layers, 40, 20)
    const want = renderLook(photo(40, 20), lookById('sepia')!, 100)
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 40; x++) {
        const from = x < 20 ? want : photo(40, 20)
        for (let c = 0; c < 4; c++) {
          const i = (y * 40 + x) * 4 + c
          expect(Math.abs(got.data[i]! - from.data[i]!)).toBeLessThanOrEqual(1)
        }
      }
  })

  it('look layers come back from a PSD as layers that show the same', () => {
    for (const look of layeredLooks) {
      const doc = new PictureDoc(40, 20, photo(40, 20))
      addLookLayers(doc, look, 60, names)
      const flat = composite(doc.layers, 40, 20)
      const file = encodePsd(forPsd(doc.layers as never), 40, 20, flat)
      const back = fromPsd(decodePsd(file).layers)
      expect(back.map((l) => l.kind)).toEqual(doc.layers.map((l) => l.kind))
      expect(back.at(-1)!.opacity).toBeCloseTo(0.6, 2)
      const opened = back.map((l, i) => ({ ...doc.layers[i]!, adjustment: l.adjustment }))
      // Temperature and tint has no layer there: it is written as Levels, in whole numbers
      expect(apart(composite(opened as never, 40, 20), flat), look.id).toBeLessThanOrEqual(3)
    }
  })

  it('applyLook asLayer adds the layers, and refuses a look with a filter step', async () => {
    const doc = new PictureDoc(16, 16, photo(16, 16))
    const done = await applyImageOps(doc, [
      { op: 'applyLook', look: 'food', amount: 50, asLayer: true },
    ])
    expect(done).toMatchObject({ changed: true })
    expect(doc.layers.at(-1)).toMatchObject({ kind: 'group', name: 'Food', opacity: 0.5 })
    expect(doc.layers).toHaveLength(5)
    const refused = await applyImageOps(doc, [{ op: 'applyLook', look: 'lofi', asLayer: true }])
    expect(refused).toMatchObject({
      failure: { error: expect.stringMatching(/lofi has a filter step.*faded/) },
    })
    expect(doc.layers).toHaveLength(5)
  })
})

describe('applyLook', () => {
  it('applyLook applies a look inside the selection as one undo step', async () => {
    const src = photo(40, 20)
    const want = renderLook(src, lookById('sepia')!, 70)
    const doc = new PictureDoc(40, 20, photo(40, 20))
    doc.selection = boxMask(40, 20, [0, 0, 20, 20])
    const result = await applyImageOps(doc, [{ op: 'applyLook', look: 'sepia', amount: 70 }])
    expect(result).toMatchObject({ changed: true })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['looks'])
    const got = doc.layer.pixels.data
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 40; x++) {
        const i = (y * 40 + x) * 4
        const from = x < 20 ? want.data : src.data
        expect([...got.subarray(i, i + 4)]).toEqual([...from.subarray(i, i + 4)])
      }
    // the guide lists every look with its line
    const entry = imageOpCatalogBody().ops.find((e) => e.op === 'applyLook')!
    expect(entry.group).toBe('filter')
    for (const look of LOOKS) expect(entry.note).toContain(`${look.id} (${LOOK_NOTES[look.id]})`)
    // the look's map is no generic filter op of its own
    expect(imageOpCatalogBody().ops.some((e) => e.op === 'looks')).toBe(false)
  })

  it('the app runs applyLook in its filter worker', async () => {
    const want = renderLook(photo(16, 16), lookById('cool')!, 100)
    const doc = new PictureDoc(16, 16, photo(16, 16))
    const calls: unknown[] = []
    await applyImageOps(doc, [{ op: 'applyLook', look: 'cool' }], {
      filter: async (name, values, pixels) => {
        calls.push({ name, values })
        return runFilter({ name, values, src: pixels })
      },
    })
    expect(calls).toEqual([{ name: 'look', values: { look: 'cool', amount: 100, scale: 1 } }])
    expect(doc.layer.pixels.data).toEqual(want.data)
  })

  it('applyLook takes one of My looks by its name, with the Amount it was saved with', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    })
    try {
      expect(myLooksNote()).toBe('')
      myLooks.add('Old postcard', { look: 'sepia', amount: 60 })
      // a built-in id stays the built-in look
      myLooks.add('cool', { look: 'warm', amount: 10 })
      expect(myLooksNote()).toContain('"Old postcard" (sepia at 60 %)')
      const applied = async (op: object) => {
        const doc = new PictureDoc(16, 16, photo(16, 16))
        expect(await applyImageOps(doc, [{ op: 'applyLook', ...op }])).toMatchObject({
          changed: true,
        })
        return doc.layer.pixels.data
      }
      const want = (id: string, amount: number) =>
        renderLook(photo(16, 16), lookById(id)!, amount).data
      expect(await applied({ look: 'Old postcard' })).toEqual(want('sepia', 60))
      expect(await applied({ look: 'Old postcard', amount: 20 })).toEqual(want('sepia', 20))
      expect(await applied({ look: 'cool' })).toEqual(want('cool', 100))
      expect(myLooksNote()).not.toContain('"cool"')

      // deleted in another tab while an earlier op of the batch ran
      const run = applyImageOps(
        new PictureDoc(16, 16, photo(16, 16)),
        [
          { op: 'applyLook', look: 'warm' },
          { op: 'applyLook', look: 'Old postcard' },
        ],
        {
          filter: async (_name, _values, src) => {
            myLooks.remove(myLooks.all().find((l) => l.name === 'Old postcard')!.id)
            return src
          },
        },
      )
      expect(await run).toMatchObject({ failure: { index: 1, reason: 'op_rejected' } })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('applyLook refuses an unknown look and an amount out of range', async () => {
    const doc = new PictureDoc(8, 8, photo(8, 8))
    const unknown = await applyImageOps(doc, [{ op: 'applyLook', look: 'vintage' }])
    expect(unknown).toMatchObject({
      failure: { error: expect.stringMatching(/look: expected one of .*vintageFilm/) },
    })
    const high = await applyImageOps(doc, [{ op: 'applyLook', look: 'warm', amount: 120 }])
    expect(high).toMatchObject({
      failure: { error: expect.stringMatching(/amount: 120 is out of range/) },
    })
    const none = await applyImageOps(doc, [{ op: 'applyLook' }])
    expect(none).toMatchObject({ failure: { error: expect.stringMatching(/look: required/) } })
    expect(doc.history.steps).toHaveLength(0)
  })
})
