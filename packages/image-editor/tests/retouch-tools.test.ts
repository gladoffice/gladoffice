// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Retouch tools (docs/spec/image-editor.md, Retouch tools): clone stamp, healing brush
// and spot healing brush, driven through their handlers without a browser.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { inpaint } from '../src/patchmatch'
import { blank, type Pixels } from '../src/pixels'
import { combine } from '../src/selection'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import type { CloneHandler } from '../src/tools/retouch/clone-brush.svelte'
import { heal } from '../src/tools/heal'
import { spotHeal } from '../src/tools/spot-heal'
import { stamp } from '../src/tools/stamp'
import { retouch } from '../src/packs/retouch'
import { at, mountEditor, press, stubBrowser } from './harness'

function context(doc: PictureDoc, size = 6) {
  const notice = vi.fn()
  const ctx = {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#000000', background: '#ffffff' },
    brush: { size, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    hold(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    cancellable: () => new AbortController().signal,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    select: (m: Uint8Array, mode: 'replace' | 'add' | 'subtract') =>
      (doc.selection = combine(doc.selection, m, mode)),
    setSelection: (m: Uint8Array | null) => (doc.selection = m),
    recomposite() {},
    draw() {},
    notice,
    t: (k: string) => k,
    snapshot: () => doc.flatten(),
    rgb: () => [0, 0, 0],
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
  } as unknown as ToolContext
  return { ctx, notice }
}

const p = (x: number, y: number, extra: Partial<ToolPointer> = {}): ToolPointer => ({
  x,
  y,
  sx: x,
  sy: y,
  pressure: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  shift: false,
  alt: false,
  mod: false,
  clicks: 1,
  points: [{ x, y, pressure: 1 }],
  ...extra,
})

/** a picture whose every pixel has its own colour: (6x, 8y, 100) */
function pattern(w: number, h: number): Pixels {
  const px = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px.data.set([6 * x, 8 * y, 100, 255], (y * w + x) * 4)
  return px
}
const colour = (x: number, y: number) => [6 * x, 8 * y, 100, 255]

/** a stroke from a to b, the moves one pixel apart */
async function drag(
  tool: { down(p: ToolPointer): void; move(p: ToolPointer): void; up(p: ToolPointer): unknown },
  a: [number, number],
  b: [number, number],
  keep = false,
) {
  tool.down(p(...a))
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
  for (let i = 1; i <= n; i++)
    tool.move(p(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n))
  if (!keep) await tool.up(p(...b, { buttons: 0 }))
}

describe('retouch tools', () => {
  it("clone stamp copies from the Alt-clicked source at the stroke's offset", async () => {
    const doc = new PictureDoc(40, 30, pattern(40, 30))
    const { ctx, notice } = context(doc)
    const tool = stamp(ctx) as CloneHandler
    expect(tool.brushOutline).toBe(true)
    // without a source: a notice, no paint, no step
    await drag(tool, [28, 15], [28, 15])
    expect(notice).toHaveBeenLastCalledWith('sourceHint')
    expect(doc.history.size).toBe(0)
    // Alt-click sets the source; a stroke copies at the offset from it
    tool.down(p(8, 15, { alt: true }))
    await tool.up(p(8, 15, { alt: true, buttons: 0 }))
    expect(doc.history.size).toBe(0)
    await drag(tool, [28, 15], [30, 15])
    expect(at(doc.layer.pixels, 28, 15)).toEqual(colour(8, 15))
    expect(at(doc.layer.pixels, 30, 16)).toEqual(colour(10, 16))
    expect(at(doc.layer.pixels, 28, 25)).toEqual(colour(28, 25))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['stamp'])
    // Aligned: the next stroke keeps the offset
    await drag(tool, [30, 5], [30, 5])
    expect(at(doc.layer.pixels, 30, 5)).toEqual(colour(10, 5))
    // not Aligned: every stroke starts again at the source point
    tool.state.aligned = false
    await drag(tool, [25, 25], [25, 25])
    expect(at(doc.layer.pixels, 25, 25)).toEqual(colour(8, 15))
    expect(doc.history.size).toBe(3)
    // the digit keys set its opacity
    expect(tool.amount!(40)).toBe(true)
    expect(ctx.brush.opacity).toBe(40)
    // Sample all layers: an empty layer on top takes the visible picture
    doc.addLayer(blank(40, 30), 'Top')
    ctx.brush.opacity = 100
    tool.state.sampleAll = true
    await drag(tool, [20, 25], [20, 25])
    expect(at(doc.layer.pixels, 20, 25)).toEqual(colour(8, 15))
    tool.state.sampleAll = false
    await drag(tool, [30, 25], [30, 25])
    expect(at(doc.layer.pixels, 30, 25)).toEqual([0, 0, 0, 0])
  })

  it('clone stamp reads the picture as it was when the stroke began', async () => {
    const doc = new PictureDoc(40, 30, pattern(40, 30))
    const { ctx } = context(doc)
    const tool = stamp(ctx)
    tool.down(p(5, 15, { alt: true }))
    await tool.up(p(5, 15, { alt: true, buttons: 0 }))
    // the stroke runs over the pixels it copies from, 5 px behind it
    await drag(tool, [10, 15], [32, 15])
    for (const x of [12, 20, 30]) expect(at(doc.layer.pixels, x, 15)).toEqual(colour(x - 5, 15))
  })

  it('healing brush keeps the source texture and matches the surrounding colour', async () => {
    // light grows downwards, with vertical stripes, and a blemish; the source 20 px
    // below is 40 levels lighter, so a plain copy would show its edge
    const w = 64
    const h = 64
    const clean = (x: number, y: number) => 60 + 2 * y + (x % 4 < 2 ? 20 : 0)
    const px = blank(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = clean(x, y)
        px.data.set([v, v, v, 255], (y * w + x) * 4)
      }
    for (let y = 28; y < 36; y++)
      for (let x = 28; x < 36; x++) px.data.set([255, 0, 0, 255], (y * w + x) * 4)
    const doc = new PictureDoc(w, h, px)
    const { ctx } = context(doc, 16)
    const tool = heal(ctx)
    tool.down(p(26, 52, { alt: true }))
    await tool.up(p(26, 52, { alt: true, buttons: 0 }))
    await drag(tool, [26, 32], [38, 32], true)
    // while painting: the plain copy
    expect(at(doc.layer.pixels, 32, 32)[0]).toBe(clean(32, 52))
    await tool.up(p(38, 32, { buttons: 0 }))
    let err = 0
    let n = 0
    for (let y = 26; y < 38; y++)
      for (let x = 24; x < 40; x++) {
        const [r, g, b, a] = at(doc.layer.pixels, x, y)
        err += Math.abs(r! - clean(x, y)) + Math.abs(g! - clean(x, y)) + Math.abs(b! - clean(x, y))
        n += 3
        expect(a).toBe(255)
      }
    expect(err / n).toBeLessThan(4)
    // the stripes came along with the texture
    expect(at(doc.layer.pixels, 32, 32)[0]! - at(doc.layer.pixels, 34, 32)[0]!).toBeGreaterThan(15)
    // outside the stroke nothing changed
    expect(at(doc.layer.pixels, 32, 50)[0]).toBe(clean(32, 50))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['heal'])
  })

  it('spot healing fills the painted area from the pixels round it', async () => {
    const w = 96
    const h = 96
    const stripe = (x: number) => (x % 8 < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255])
    const px = blank(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.data.set(stripe(x), (y * w + x) * 4)
    for (let y = 44; y < 52; y++)
      for (let x = 42; x < 54; x++) px.data.set([128, 0, 128, 255], (y * w + x) * 4)
    const doc = new PictureDoc(w, h, px)
    const { ctx } = context(doc, 14)
    const seen: number[] = []
    const tool = spotHeal(ctx, async (picture, hole) => {
      seen.push(picture.width, picture.height)
      inpaint(picture, hole)
      return picture.data
    })
    expect(tool.brushOutline).toBe(true)
    await drag(tool, [44, 48], [52, 48], true)
    // marked, not yet filled
    expect(at(doc.layer.pixels, 48, 48)).toEqual([128, 0, 128, 255])
    expect(doc.history.size).toBe(0)
    await tool.up(p(52, 48, { buttons: 0 }))
    let err = 0
    for (let y = 44; y < 52; y++)
      for (let x = 42; x < 54; x++) err += Math.abs(at(doc.layer.pixels, x, y)[1]! - stripe(x)[1]!)
    expect(err / 96).toBeLessThan(40)
    // only the area near the stroke was searched
    expect(seen[0]).toBeLessThan(w)
    expect(seen[1]).toBeLessThan(h)
    expect(at(doc.layer.pixels, 5, 5)).toEqual(stripe(5))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['spotHeal'])
    expect(ctx.busy).toBe(false)
  })

  it('a cancelled spot heal records no step and leaves the layer', async () => {
    const px = blank(48, 48)
    px.data.fill(90)
    const doc = new PictureDoc(48, 48, px)
    const { ctx, notice } = context(doc, 8)
    const abort = new AbortController()
    ctx.cancellable = () => abort.signal
    const tool = spotHeal(ctx, (picture, _hole, onProgress, signal) => {
      onProgress?.(0.4)
      return new Promise((_, reject) =>
        signal?.addEventListener('abort', () => reject(signal.reason)),
      )
    })
    await drag(tool, [20, 20], [26, 20], true)
    const done = tool.up(p(26, 20, { buttons: 0 }))
    await vi.waitFor(() => expect(notice).toHaveBeenLastCalledWith('patchingShare'))
    abort.abort()
    await done
    expect(notice).toHaveBeenLastCalledWith('')
    expect(doc.history.size).toBe(0)
    expect(at(doc.layer.pixels, 22, 20)).toEqual([90, 90, 90, 90])
    expect(ctx.busy).toBe(false)
  })
})

describe('retouch pack', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('the retouch tools reach the rail with their options in one row', async () => {
    stubBrowser()
    // the options bar loads the built-in tools' options on use, from the first tool on; the
    // retouch tools bring their own, so nothing here waits for that load: loaded first, so no
    // load is still under way when this file's environment is torn down
    await import('../src/editor/ToolOptions.svelte')
    const { root, $ } = mountEditor({ packs: [retouch] })
    const shown = () =>
      root.querySelector<HTMLElement>('[data-pe-group][aria-pressed="true"]')?.dataset.peTool
    const bar = $('[data-pe-options]')!
    const fields = () =>
      [...bar.querySelectorAll('input, [role="combobox"]')].map(
        (e) => e.getAttribute('role') ?? (e as HTMLInputElement).type,
      )
    await press('j')
    expect(shown()).toBe('spotHeal')
    // each tool loads when first chosen
    // the size: its slider field (owner decisions 2026-11-14, #24, and 2026-11-23), a text
    // field that takes a value with its unit; the AI option
    await waitFor(() => expect(fields()).toEqual(['text', 'checkbox']))
    await press('J', { shiftKey: true })
    expect(shown()).toBe('heal')
    await waitFor(() => expect(fields()).toEqual(['text', 'text', 'checkbox', 'combobox']))
    await press('s')
    expect(shown()).toBe('stamp')
    await waitFor(() => expect(fields()).toEqual(['text', 'text', 'text', 'checkbox', 'combobox']))
    )
    // one row (the shared Select's own box aside)
    expect(
      bar.querySelector(':is(div, p, ul, ol, section, table, br):not(.gladoffice-select)'),
    ).toBeNull()
    // painting without a source says how to set one
    const canvas = root.querySelector('canvas')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 145,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, {
      clientX: 190,
      clientY: 145,
      button: 0,
      buttons: 0,
      pointerId: 1,
    })
    expect($('.pe-notice')?.textContent).toBe('Alt+click to set the source')
  })
})
