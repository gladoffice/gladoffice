// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Image menu's adjustments (docs/spec/image-editor.md, Adjustments and Acceptance).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  brightnessContrast,
  curveTable,
  desaturate,
  hueSaturation,
  mapTables,
  tableOf,
  tables,
} from '../src/adjust/maths'
import { Session } from '../src/adjust/session.svelte'
import { PictureDoc } from '../src/doc'
import { adjust } from '../src/packs/adjust'
import { blank, type Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import type { Box } from '../src/transform'
import {
  at,
  boxMask,
  clickMenu,
  openSubmenu,
  mountEditor,
  press,
  solid,
  stubBrowser,
} from './harness'

const invertColors = tables(tableOf((v) => 255 - v))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const pixel = (rgba: number[]): Pixels => solid(1, 1, rgba)
const run = (f: (src: Pixels, dst: Pixels) => void, rgba: number[]) => {
  const out = blank(1, 1)
  f(pixel(rgba), out)
  return [...out.data]
}

describe('adjustment maths', () => {
  it('brightness and contrast map the channels through one table', () => {
    expect([...tableOf(brightnessContrast(0, 0))]).toEqual([...Array(256).keys()])
    const brighter = tableOf(brightnessContrast(50, 0))
    expect(brighter[100]).toBeGreaterThan(100)
    expect(brighter[255]).toBe(255)
    const darker = tableOf(brightnessContrast(-50, 0))
    expect(darker[100]).toBeLessThan(100)
    const contrast = tableOf(brightnessContrast(0, 60))
    expect(contrast[64]).toBeLessThan(64)
    expect(contrast[192]).toBeGreaterThan(192)
    const flat = tableOf(brightnessContrast(0, -100))
    expect(Math.abs(flat[0]! - flat[255]!)).toBeLessThan(3)
    // one table for every channel
    const table = tableOf(brightnessContrast(30, 20))
    const out = run((s, d) => mapTables(s, d, table, table, table), [10, 100, 200, 77])
    expect(out).toEqual([table[10], table[100], table[200], 77])
  })

  it('hue, saturation and lightness shift the colours', () => {
    const red = [255, 0, 0, 255]
    expect(run((s, d) => hueSaturation(s, d, 0, 0, 0), [12, 200, 99, 255])).toEqual([
      12, 200, 99, 255,
    ])
    expect(run((s, d) => hueSaturation(s, d, 120, 0, 0), red)).toEqual([0, 255, 0, 255])
    expect(run((s, d) => hueSaturation(s, d, -120, 0, 0), red)).toEqual([0, 0, 255, 255])
    const grey = run((s, d) => hueSaturation(s, d, 0, -100, 0), [200, 100, 50, 255])
    expect(grey[0]).toBe(grey[1])
    expect(grey[1]).toBe(grey[2])
    const vivid = run((s, d) => hueSaturation(s, d, 0, 50, 0), [160, 100, 100, 255])
    expect(vivid[0]! - vivid[1]!).toBeGreaterThan(60)
    expect(run((s, d) => hueSaturation(s, d, 0, 0, 100), [10, 20, 30, 40])).toEqual([
      255, 255, 255, 40,
    ])
    expect(run((s, d) => hueSaturation(s, d, 0, 0, -100), [10, 20, 30, 40])).toEqual([0, 0, 0, 40])
  })

  it('curves interpolate the points monotonically, per channel', () => {
    expect([
      ...curveTable([
        [0, 0],
        [255, 255],
      ]),
    ]).toEqual([...Array(256).keys()])
    const points: [number, number][] = [
      [0, 0],
      [64, 128],
      [128, 140],
      [255, 255],
    ]
    const table = curveTable(points)
    for (const [x, y] of points) expect(table[x]).toBe(y)
    for (let i = 1; i < 256; i++) expect(table[i]).toBeGreaterThanOrEqual(table[i - 1]!)
    // a flat run stays flat: no overshoot between equal points
    const flat = curveTable([
      [0, 0],
      [100, 120],
      [150, 120],
      [255, 255],
    ])
    for (let i = 100; i <= 150; i++) expect(flat[i]).toBe(120)
    // outside the end points the curve is level
    const ends = curveTable([
      [30, 20],
      [200, 240],
    ])
    expect(ends[0]).toBe(20)
    expect(ends[255]).toBe(240)
    // per channel: a red curve leaves green and blue alone
    const id = curveTable([
      [0, 0],
      [255, 255],
    ])
    const out = run((s, d) => mapTables(s, d, table, id, id), [64, 64, 64, 255])
    expect(out).toEqual([128, 64, 64, 255])
  })

  it('invert colours and desaturate keep alpha', () => {
    expect(run(invertColors, [10, 200, 255, 77])).toEqual([245, 55, 0, 77])
    const grey = run(desaturate, [255, 0, 0, 33])
    expect(grey[3]).toBe(33)
    expect(grey[0]).toBe(grey[1])
    expect(grey[1]).toBe(grey[2])
    expect(grey[0]).toBeGreaterThan(40)
    expect(grey[0]).toBeLessThan(100)
  })
})

describe('adjustment dialogs', () => {
  it('an adjustment keeps to the selection and is one undo step, Cancel restores the layer', async () => {
    // the preview shows the result on the canvas but leaves the layer as it is
    const doc = new PictureDoc(4, 2, solid(4, 2, [100, 100, 100, 255]))
    doc.selection = boxMask(4, 2, [0, 0, 2, 2])
    doc.selection[1] = 128
    const seen: number[][] = []
    const ctx = {
      doc,
      version: 0,
      enqueue: (command: () => void) => command(),
      recomposite: (_: unknown, source = (box: Box) => doc.flattenBox(box)) => {
        const p = source([0, 0, 4, 1])
        seen.push(at(p, 1, 0).concat(at(p, 3, 0)))
      },
    } as unknown as ToolContext
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => (f(), 1))
    const session = new Session(ctx, 'invertColors')
    session.show(invertColors)
    // half of the way inside the half-selected pixel, nothing outside the selection
    expect(seen.at(-1)).toEqual([128, 128, 128, 255, 100, 100, 100, 255])
    expect(at(doc.layer.pixels, 0, 0)).toEqual([100, 100, 100, 255])
    session.cancel()
    expect(doc.history.steps.length).toBe(0)
    expect(seen.at(-1)).toEqual([100, 100, 100, 255, 100, 100, 100, 255])

    // the editor: the Image menu opens the dialog, Escape cancels, Enter applies as one step
    const mounted = mountEditor({
      doc: new PictureDoc(40, 30, solid(40, 30, [100, 100, 100, 255])),
      packs: [adjust],
    })
    const { $ } = mounted
    const edited = mounted.doc
    await mounted.edit(() => (edited.selection = boxMask(40, 30, [0, 0, 10, 10])))
    await clickMenu($, 'image')
    await openSubmenu($, 'adjustments')
    expect($('[data-pe-command-curves]')!.textContent!.trim()).toBe('Curves… Ctrl+M')
    await fireEvent.click($('[data-pe-command-brightnessContrast]')!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-slider]')).not.toBeNull())
    const slider = $<HTMLInputElement>('[data-pe-dialog] [data-pe-slider]')!
    await fireEvent.input(slider, { target: { value: '60' } })
    await press('Escape')
    expect($('[data-pe-dialog]')).toBeNull()
    expect(edited.history.steps.length).toBe(0)
    expect(at(edited.layer.pixels, 5, 5)).toEqual([100, 100, 100, 255])

    await press('u', { ctrlKey: true })
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-slider]')).not.toBeNull())
    const lightness = $<HTMLInputElement>('[data-pe-dialog] [data-pe-slider="lightness"]')!
    await fireEvent.input(lightness, { target: { value: '50' } })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    expect(edited.history.steps.map((s) => s.label)).toEqual(['hueSaturation'])
    expect(at(edited.layer.pixels, 5, 5)[0]).toBeGreaterThan(150)
    expect(at(edited.layer.pixels, 20, 20)).toEqual([100, 100, 100, 255])
    await mounted.edit(() => edited.undo())
    expect(at(edited.layer.pixels, 5, 5)).toEqual([100, 100, 100, 255])

    // invert colours and desaturate act at once, one named step each
    await mounted.edit(() => (edited.selection = null))
    await press('i', { ctrlKey: true })
    await waitFor(() => expect(edited.history.steps.at(-1)?.label).toBe('invertColors'))
    expect(at(edited.layer.pixels, 20, 20)).toEqual([155, 155, 155, 255])
    await press('u', { ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(edited.history.steps.at(-1)?.label).toBe('desaturate'))
    expect(edited.history.position).toBe(2)
  })
})
