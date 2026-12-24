// SPDX-License-Identifier: Apache-2.0
// The layer model (docs/spec/image-editor.md, Full image editor → Layer model and
// Acceptance): blend modes, masks, groups, adjustment layers and PSD.
import { describe, expect, it } from 'vitest'
import { adjustmentDef } from '../src/adjust/registry'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { PictureDoc } from '../src/doc'
import { composite } from '../src/layers/composite'
import {
  addAdjustmentLayer,
  addMask,
  applyMask,
  deleteMask,
  groupLayer,
  install,
  setAdjustment,
  setBlend,
  toggleMask,
  ungroup,
} from '../src/layers/model'
import { BLEND_MODES, type BlendMode, type Layer } from '../src/pixels'
import { at, solid } from './harness'

const layer = (id: number, rgba: number[], extra: Partial<Layer> = {}): Layer => ({
  id,
  name: `L${id}`,
  visible: true,
  opacity: 1,
  pixels: solid(1, 1, rgba),
  ...extra,
})
const one = (layers: Layer[]) => at(composite(layers, 1, 1), 0, 0)

// the W3C formulas, written out again for single values (0–1)
const lum = ([r, g, b]: number[]) => 0.3 * r! + 0.59 * g! + 0.11 * b!
function setLum(c: number[], l: number): number[] {
  const d = l - lum(c)
  const out = c.map((v) => v + d)
  const ll = lum(out)
  const n = Math.min(...out)
  const x = Math.max(...out)
  if (n < 0) return out.map((v) => ll + ((v - ll) * ll) / (ll - n))
  if (x > 1) return out.map((v) => ll + ((v - ll) * (1 - ll)) / (x - ll))
  return out
}
const W3C: Record<BlendMode, (b: number[], s: number[]) => number[]> = {
  normal: (_, s) => s,
  multiply: (b, s) => b.map((v, i) => v * s[i]!),
  screen: (b, s) => b.map((v, i) => v + s[i]! - v * s[i]!),
  overlay: (b, s) => b.map((v, i) => (v <= 0.5 ? 2 * v * s[i]! : 1 - 2 * (1 - v) * (1 - s[i]!))),
  darken: (b, s) => b.map((v, i) => Math.min(v, s[i]!)),
  lighten: (b, s) => b.map((v, i) => Math.max(v, s[i]!)),
  colorDodge: (b, s) =>
    b.map((v, i) => (v === 0 ? 0 : s[i] === 1 ? 1 : Math.min(1, v / (1 - s[i]!)))),
  colorBurn: (b, s) =>
    b.map((v, i) => (v === 1 ? 1 : s[i] === 0 ? 0 : 1 - Math.min(1, (1 - v) / s[i]!))),
  hardLight: (b, s) =>
    b.map((v, i) => (s[i]! <= 0.5 ? 2 * v * s[i]! : 1 - 2 * (1 - v) * (1 - s[i]!))),
  softLight: (b, s) =>
    b.map((v, i) => {
      const c = s[i]!
      if (c <= 0.5) return v - (1 - 2 * c) * v * (1 - v)
      const d = v <= 0.25 ? ((16 * v - 12) * v + 4) * v : Math.sqrt(v)
      return v + (2 * c - 1) * (d - v)
    }),
  difference: (b, s) => b.map((v, i) => Math.abs(v - s[i]!)),
  exclusion: (b, s) => b.map((v, i) => v + s[i]! - 2 * v * s[i]!),
  hue: (b, s) => {
    const sat = Math.max(...b) - Math.min(...b)
    const [n, x] = [Math.min(...s), Math.max(...s)]
    return setLum(
      s.map((v) => (x > n ? ((v - n) * sat) / (x - n) : 0)),
      lum(b),
    )
  },
  saturation: (b, s) => {
    const sat = Math.max(...s) - Math.min(...s)
    const [n, x] = [Math.min(...b), Math.max(...b)]
    return setLum(
      b.map((v) => (x > n ? ((v - n) * sat) / (x - n) : 0)),
      lum(b),
    )
  },
  color: (b, s) => setLum(s, lum(b)),
  luminosity: (b, s) => setLum(b, lum(s)),
}

describe('layer model', () => {
  it('blend modes composite by the standard formulas', () => {
    const backdrop = [200, 120, 40]
    const source = [60, 180, 220]
    for (const mode of BLEND_MODES) {
      const got = one([layer(1, [...backdrop, 255]), layer(2, [...source, 255], { blend: mode })])
      const want = W3C[mode](
        backdrop.map((v) => v / 255),
        source.map((v) => v / 255),
      ).map((v) => Math.round(v * 255))
      for (let c = 0; c < 3; c++)
        expect(Math.abs(got[c]! - want[c]!), `${mode} channel ${c}`).toBeLessThanOrEqual(1)
      expect(got[3]).toBe(255)
    }
    // on a half-transparent backdrop: Cs' = (1 − αb)·Cs + αb·B, then source-over
    const half = one([
      layer(1, [255, 255, 255, 128]),
      layer(2, [0, 0, 0, 128], { blend: 'screen' }),
    ])
    const ab = 128 / 255
    const as = 128 / 255
    const ao = as + ab * (1 - as)
    // B = screen(white, black) = white, so Cs' = (1 − αb)·0 + αb·1
    expect(half[0]).toBe(Math.round(((as * ab + ab * (1 - as)) / ao) * 255))
    expect(half[3]).toBe(Math.round(ao * 255))
    // the opacity scales the source
    const faint = one([
      layer(1, [0, 0, 0, 255]),
      layer(2, [255, 255, 255, 255], { blend: 'multiply', opacity: 0.5 }),
    ])
    expect(faint.slice(0, 3)).toEqual([0, 0, 0])
    const doc = new PictureDoc(1, 1, solid(1, 1, [0, 0, 0, 255]))
    install(doc)
    doc.addLayer(solid(1, 1, [255, 0, 0, 255]), 'Red')
    setBlend(doc, 1, 'screen')
    expect(doc.history.steps.at(-1)!.label).toBe('blendMode')
    doc.undo()
    expect(doc.layers[1]!.blend).toBeUndefined()
    doc.redo()
    expect(doc.layers[1]!.blend).toBe('screen')
  })

  it('a layer mask hides the layer and painting on the mask changes it', () => {
    const doc = new PictureDoc(4, 1, solid(4, 1, [0, 0, 255, 255]))
    install(doc)
    doc.addLayer(solid(4, 1, [255, 0, 0, 255]), 'Red')
    // a mask from the selection: the first two pixels show the layer
    doc.selection = new Uint8Array([255, 255, 0, 0])
    addMask(doc)
    doc.selection = null
    expect(doc.target).toBe('mask')
    expect(doc.history.steps.at(-1)!.label).toBe('addMask')
    let flat = doc.flatten()
    expect(at(flat, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(flat, 3, 0)).toEqual([0, 0, 255, 255])
    // with the mask as the target, doc.layer is the mask: a tool paints it unchanged
    expect(doc.layer).toBe(doc.layers[1]!.mask)
    doc.edit('brush', (p) => p.data.set([255, 255, 255, 255], 3 * 4))
    expect(at(doc.layers[1]!.pixels, 3, 0)).toEqual([255, 0, 0, 255])
    flat = doc.flatten()
    expect(at(flat, 3, 0)).toEqual([255, 0, 0, 255])
    // grey shows half
    doc.edit('brush', (p) => p.data.set([128, 128, 128, 255], 2 * 4))
    expect(at(doc.flatten(), 2, 0)[0]).toBe(128)
    doc.undo()
    doc.undo()
    expect(at(doc.flatten(), 3, 0)).toEqual([0, 0, 255, 255])
    doc.redo()
    // Shift-click disables it, and again enables it
    toggleMask(doc)
    expect(at(doc.flatten(), 3, 0)).toEqual([255, 0, 0, 255])
    expect(at(doc.flatten(), 2, 0)).toEqual([255, 0, 0, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('disableMask')
    toggleMask(doc)
    // Apply mask: into the alpha
    applyMask(doc)
    expect(doc.layers[1]!.mask).toBeUndefined()
    expect(doc.target).toBe('pixels')
    expect(at(doc.layers[1]!.pixels, 2, 0)[3]).toBe(0)
    expect(at(doc.layers[1]!.pixels, 3, 0)[3]).toBe(255)
    doc.undo()
    expect(doc.layers[1]!.mask).toBeDefined()
    expect(at(doc.layers[1]!.pixels, 2, 0)[3]).toBe(255)
    deleteMask(doc)
    expect(at(doc.flatten(), 2, 0)).toEqual([255, 0, 0, 255])
  })

  it('a group composites its layers alone unless it passes through', () => {
    const base = layer(1, [255, 255, 255, 255])
    const inGroup = layer(2, [128, 128, 128, 255], { parent: 9, blend: 'multiply' })
    const group = layer(9, [], { kind: 'group', pixels: solid(0, 0, []) })
    // pass through: the multiply reaches the white below
    expect(one([base, inGroup, group]).slice(0, 3)).toEqual([128, 128, 128])
    const red = layer(3, [255, 0, 0, 255], { parent: 9 })
    // passes through: the grey multiplies the red base below; isolated it multiplies nothing
    const redBase = layer(1, [255, 0, 0, 255])
    expect(one([redBase, inGroup, group])).toEqual([128, 0, 0, 255])
    expect(one([redBase, inGroup, { ...group, blend: 'normal' }])).toEqual([128, 128, 128, 255])
    // the group's opacity, mode and visibility
    expect(one([base, red, { ...group, blend: 'normal', opacity: 0.5 }])).toEqual([
      255, 128, 128, 255,
    ])
    expect(one([base, red, { ...group, visible: false }])).toEqual([255, 255, 255, 255])
    // nested groups
    const inner = layer(8, [], {
      kind: 'group',
      pixels: solid(0, 0, []),
      parent: 9,
      blend: 'normal',
    })
    expect(one([base, { ...red, parent: 8 }, inner, { ...group, opacity: 0.5 }])).toEqual([
      255, 128, 128, 255,
    ])

    // Ctrl/⌘+G and Ctrl/⌘+Shift+G, Move up and down through the group's edges, one step each
    const doc = new PictureDoc(1, 1, solid(1, 1, [255, 255, 255, 255]))
    install(doc)
    doc.addLayer(solid(1, 1, [0, 0, 255, 255]), 'A')
    doc.addLayer(solid(1, 1, [0, 255, 0, 255]), 'B')
    doc.active = 1
    groupLayer(doc, 'Group 1')
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'Group 1', 'B'])
    const g = doc.layers[2]!
    expect(doc.layers[1]!.parent).toBe(g.id)
    expect(doc.active).toBe(2)
    expect(doc.history.steps.at(-1)!.label).toBe('groupLayers')
    // B moves down into the group (at its top), then down out of its bottom edge
    doc.active = 3
    doc.moveLayer(3, 2)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'B', 'Group 1'])
    expect(doc.layers[2]!.parent).toBe(g.id)
    doc.moveLayer(2, 1)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'B', 'A', 'Group 1'])
    expect(doc.layers[1]!.parent).toBe(g.id)
    doc.moveLayer(1, 0)
    expect(doc.layers[1]!.parent).toBeUndefined()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'B', 'A', 'Group 1'])
    // and up again into it, then out of its top edge
    doc.moveLayer(1, 2)
    expect(doc.layers[1]!.parent).toBe(g.id)
    doc.moveLayer(1, 2)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'B', 'Group 1'])
    doc.moveLayer(2, 3)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'Group 1', 'B'])
    expect(doc.layers[3]!.parent).toBeUndefined()
    doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'B', 'Group 1'])
    // deleting the group deletes its layers, one step
    doc.removeLayer(3)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background'])
    doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A', 'B', 'Group 1'])
    doc.active = 3
    ungroup(doc)
    expect(doc.layers.map((l) => [l.name, l.parent])).toEqual([
      ['Background', undefined],
      ['A', undefined],
      ['B', undefined],
    ])
    expect(doc.history.steps.at(-1)!.label).toBe('ungroupLayers')
  })

  it('the history counts the layers and masks a step takes away or adds', () => {
    const size = 4 * 4 * 4
    const doc = new PictureDoc(4, 4)
    install(doc)
    const weight = () => doc.history.last!.bytes
    doc.addLayer(solid(4, 4, [255, 0, 0, 255]), 'a')
    addMask(doc)
    expect(weight()).toBe(size)
    doc.duplicateLayer()
    expect(weight()).toBe(2 * size)
    groupLayer(doc, 'G')
    expect(weight()).toBe(0)
    // the group's one layer and its mask
    doc.removeLayer()
    expect(weight()).toBe(2 * size)
    // the merged layer and its mask, and the tiles below them before and after
    doc.mergeDown(1)
    expect(weight()).toBe(4 * size)
    addMask(doc, 0)
    deleteMask(doc, 0)
    expect(weight()).toBe(size)
  })

  it('the last pixel layer is never deleted, nor the group it is in', () => {
    const doc = new PictureDoc(1, 1, solid(1, 1, [255, 255, 255, 255]))
    install(doc)
    groupLayer(doc, 'Group 1')
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Group 1'])
    doc.removeLayer(0)
    doc.removeLayer(1)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Group 1'])
  })

  it('a pass-through group at half opacity over transparency fades its layers, not their colour', () => {
    const clear = layer(1, [0, 0, 0, 0])
    const red = layer(2, [255, 0, 0, 255], { parent: 9 })
    const group = layer(9, [], { kind: 'group', pixels: solid(0, 0, []), opacity: 0.5 })
    expect(one([clear, red, group])).toEqual([255, 0, 0, 128])
    // over half-transparent blue: the colours mix by how much of each shows
    expect(one([layer(1, [0, 0, 255, 128]), red, group])).toEqual([170, 0, 85, 192])
  })

  it('an adjustment layer changes what is under it and its values can be edited again', () => {
    const doc = new PictureDoc(2, 1, solid(2, 1, [100, 100, 100, 255]))
    install(doc)
    const invert = adjustmentDef('invertColors')!
    addAdjustmentLayer(doc, invert.id, invert.defaults(), 'Invert colors')
    expect(at(doc.flatten(), 0, 0)).toEqual([155, 155, 155, 255])
    // the layers above it are not changed
    doc.addLayer(solid(2, 1, [10, 20, 30, 255]), 'Top')
    expect(at(doc.flatten(), 0, 0)).toEqual([10, 20, 30, 255])
    doc.removeLayer(2)
    // its opacity, and a mask from the selection
    doc.setLayer(1, { opacity: 0.5 })
    expect(at(doc.flatten(), 0, 0)[0]).toBe(128)
    doc.undo()
    // a brightness/contrast adjustment layer, edited again: one step with the adjustment's name
    const bc = adjustmentDef('brightnessContrast')!
    doc.active = 0
    doc.selection = new Uint8Array([255, 0])
    const adj = addAdjustmentLayer(doc, bc.id, bc.defaults(), 'Brightness/Contrast')
    doc.selection = null
    expect(adj.mask).toBeDefined()
    expect(doc.layers.map((l) => l.kind)).toEqual([undefined, 'adjustment', 'adjustment'])
    const before = at(doc.flatten(), 0, 0)
    setAdjustment(doc, adj, { brightness: 60, contrast: 0 }, bc.name)
    expect(doc.history.steps.at(-1)!.label).toBe('brightnessContrast')
    const brighter = at(doc.flatten(), 0, 0)
    // under the invert: the brighter grey inverts darker; outside the mask nothing changes
    expect(brighter[0]).toBeLessThan(before[0]!)
    expect(at(doc.flatten(), 1, 0)).toEqual([155, 155, 155, 255])
    doc.undo()
    expect(at(doc.flatten(), 0, 0)).toEqual(before)
    expect(adj.adjustment!.values).toEqual({ brightness: 0, contrast: 0 })
  })

  it('PSD keeps blend modes, masks, groups and adjustment layers', () => {
    const base = {
      name: 'Base',
      visible: true,
      opacity: 1,
      pixels: solid(2, 1, [200, 100, 50, 255]),
    }
    const masked = {
      name: 'Masked',
      visible: true,
      opacity: 0.8,
      blend: 'multiply' as const,
      parent: 7,
      pixels: solid(2, 1, [0, 128, 255, 255]),
      mask: {
        visible: true,
        pixels: {
          width: 2,
          height: 1,
          data: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]),
        },
      },
    }
    const curves = adjustmentDef('curves')!
    const values = {
      curves: [
        [
          [0, 0],
          [128, 160],
          [255, 255],
        ],
        [
          [0, 0],
          [255, 255],
        ],
        [
          [0, 0],
          [255, 255],
        ],
        [
          [0, 0],
          [255, 255],
        ],
      ],
    }
    const adjustment = {
      name: 'Curves',
      visible: true,
      opacity: 1,
      kind: 'adjustment' as const,
      pixels: solid(0, 0, []),
      psd: curves.psd!.write(values),
    }
    const group = {
      id: 7,
      name: 'Group',
      visible: true,
      opacity: 0.5,
      kind: 'group' as const,
      blend: 'screen' as const,
      folded: true,
      pixels: solid(0, 0, []),
    }
    const back = decodePsd(
      encodePsd([base, masked, group, adjustment], 2, 1, solid(2, 1, [1, 2, 3, 255])),
    )
    expect(back.layers.map((l) => [l.name, l.kind, l.blend])).toEqual([
      ['Base', undefined, undefined],
      ['Masked', undefined, 'multiply'],
      ['Group', 'group', 'screen'],
      ['Curves', 'adjustment', undefined],
    ])
    const [b, m, g, a] = back.layers
    expect(m!.parent).toBe(g!.id)
    expect(g!.folded).toBe(true)
    expect(Math.round(g!.opacity * 100)).toBe(50)
    expect(Math.round(m!.opacity * 100)).toBe(80)
    expect(at(m!.mask!.pixels, 0, 0)).toEqual([255, 255, 255, 255])
    expect(at(m!.mask!.pixels, 1, 0)).toEqual([0, 0, 0, 255])
    expect(at(b!.pixels, 0, 0)).toEqual([200, 100, 50, 255])
    expect(curves.psd!.read(a!.psd as Record<string, unknown>)).toEqual(values)
  })

  it('PSD writes a mask as the grey the editor reads from it, erased parts hidden', () => {
    const base = {
      name: 'Base',
      visible: true,
      opacity: 1,
      pixels: solid(3, 1, [200, 100, 50, 255]),
    }
    // white erased to transparent, grey at half alpha, white
    const data = new Uint8ClampedArray([255, 255, 255, 0, 200, 200, 200, 128, 255, 255, 255, 255])
    const masked = {
      ...base,
      name: 'Masked',
      mask: { visible: true, pixels: { width: 3, height: 1, data } },
    }
    const m = decodePsd(encodePsd([base, masked], 3, 1, solid(3, 1, [1, 2, 3, 255]))).layers[1]!
    expect(at(m.mask!.pixels, 0, 0)).toEqual([0, 0, 0, 255])
    expect(at(m.mask!.pixels, 1, 0)).toEqual([100, 100, 100, 255])
    expect(at(m.mask!.pixels, 2, 0)).toEqual([255, 255, 255, 255])
  })

  it('merge down in the full layer model keeps the look of a blended, faded and masked layer, and undoes and redoes', () => {
    // an opaque base with a gradient, a multiply layer at 60 % with a mask hiding its right half
    const base = solid(4, 2, [0, 0, 0, 255])
    for (let x = 0; x < 4; x++)
      for (let y = 0; y < 2; y++) base.data.set([60 * x + 20, 200, 120, 255], (y * 4 + x) * 4)
    const doc = new PictureDoc(4, 2, base)
    install(doc)
    const top = doc.addLayer(solid(4, 2, [250, 100, 30, 200]), 'Top')
    setBlend(doc, 1, 'multiply')
    doc.setLayer(1, { opacity: 0.6 })
    doc.selection = new Uint8Array(8).fill(0)
    for (const i of [0, 1, 4, 5]) doc.selection[i] = 255
    addMask(doc, 1)
    doc.selection = null
    expect(top.mask).toBeDefined()
    const look = [...doc.flatten().data]
    const steps = doc.history.steps.length
    doc.mergeDown(1)
    expect(doc.layers).toHaveLength(1)
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('mergeDown')
    const merged = [...doc.flatten().data]
    merged.forEach((v, i) => expect(Math.abs(v - look[i]!), `channel ${i}`).toBeLessThanOrEqual(1))
    // the hidden half is the base, untouched
    expect(at(doc.layers[0]!.pixels, 3, 0)).toEqual([200, 200, 120, 255])
    doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Top'])
    expect(doc.layers[1]!.blend).toBe('multiply')
    expect(doc.layers[1]!.mask).toBeDefined()
    expect([...doc.flatten().data]).toEqual(look)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([20, 200, 120, 255])
    doc.redo()
    expect(doc.layers).toHaveLength(1)
    expect([...doc.flatten().data]).toEqual(merged)
  })
})
