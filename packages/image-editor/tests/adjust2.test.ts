// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// More adjustments (docs/spec/image-editor.md, Full image editor → More adjustments and
// filters, and Layer model → Adjustment layers): Levels, Colour balance, Black and white,
// Threshold and Gradient map, in the Image menu and as adjustment layers.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adjustmentDef,
  renderOf,
  type AdjustDialogProps,
  type Values,
} from '../src/adjust/registry'
import { PictureDoc } from '../src/doc'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { editAdjustment } from '../src/layers/adjustment.svelte'
import { addAdjustmentLayer, install } from '../src/layers/model'
import { adjust } from '../src/packs/adjust'
import { blank } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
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

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** one pixel through the adjustment `id` with `values` (the defaults changed by `change`) */
function run(id: string, rgba: number[], change: Values = {}): number[] {
  const def = adjustmentDef(id)!
  const values = { ...def.defaults(), ...change }
  const out = blank(1, 1)
  renderOf(def, values)(solid(1, 1, rgba), out)
  return [...out.data]
}

const identity = { black: 0, gamma: 1, white: 255, low: 0, high: 255 }
const levels = (rgb: Partial<typeof identity>, red: Partial<typeof identity> = {}) => ({
  channels: [{ ...identity, ...rgb }, { ...identity, ...red }, { ...identity }, { ...identity }],
})

describe('more adjustments', () => {
  it('levels, colour balance, black and white, threshold and gradient map change the colours as set', () => {
    // Levels: the defaults change nothing; input points stretch, gamma lifts the middle,
    // the output range compresses, a channel alone changes only its colour
    expect(run('levels', [12, 130, 250, 77])).toEqual([12, 130, 250, 77])
    expect(run('levels', [200, 100, 50, 255], levels({ black: 50, white: 200 }))).toEqual([
      255, 85, 0, 255,
    ])
    expect(run('levels', [64, 64, 64, 255], levels({ gamma: 2 }))[0]).toBe(128)
    expect(run('levels', [255, 0, 255, 255], levels({ low: 20, high: 128 }))).toEqual([
      128, 20, 128, 255,
    ])
    expect(run('levels', [255, 255, 255, 255], levels({}, { high: 128 }))).toEqual([
      128, 255, 255, 255,
    ])

    // Colour balance: the midtones' Cyan–Red towards red reddens a mid grey, not the shadows;
    // Preserve luminosity keeps its lightness
    expect(run('colorBalance', [128, 128, 128, 255], { preserveLuminosity: false })).toEqual([
      128, 128, 128, 255,
    ])
    const red = run('colorBalance', [128, 128, 128, 255], {
      midtones: [100, 0, 0],
      preserveLuminosity: false,
    })
    expect(red[0]).toBeGreaterThan(200)
    expect(red.slice(1)).toEqual([128, 128, 255])
    expect(
      run('colorBalance', [128, 128, 128, 255], {
        shadows: [100, 0, 0],
        preserveLuminosity: false,
      }),
    ).toEqual([128, 128, 128, 255])
    expect(
      run('colorBalance', [20, 20, 20, 255], {
        shadows: [0, 0, -100],
        preserveLuminosity: false,
      })[2],
    ).toBeLessThan(20)
    const kept = run('colorBalance', [128, 128, 128, 255], {
      midtones: [100, 0, 0],
      preserveLuminosity: true,
    })
    expect(kept[0]).toBeGreaterThan(kept[1]!)
    expect(
      Math.abs((Math.max(...kept.slice(0, 3)) + Math.min(...kept.slice(0, 3))) / 2 - 128),
    ).toBeLessThanOrEqual(1)

    // Black and white: each colour's share of its slider; Tint colours the greys
    expect(run('blackAndWhite', [255, 0, 0, 90])).toEqual([102, 102, 102, 90])
    expect(run('blackAndWhite', [255, 255, 0, 255])).toEqual([153, 153, 153, 255])
    expect(run('blackAndWhite', [0, 0, 255, 255], { blues: 100 })).toEqual([255, 255, 255, 255])
    expect(run('blackAndWhite', [255, 255, 255, 255])).toEqual([255, 255, 255, 255])
    const tinted = { tint: true, tintColor: '#c08040' }
    expect(run('blackAndWhite', [255, 255, 255, 255], tinted)).toEqual([255, 255, 255, 255])
    expect(run('blackAndWhite', [0, 0, 0, 255], tinted)).toEqual([0, 0, 0, 255])
    const mid = run('blackAndWhite', [128, 128, 128, 255], tinted)
    expect(mid[0]).toBeGreaterThan(mid[1]!)
    expect(mid[1]).toBeGreaterThan(mid[2]!)

    // Threshold: black below the level, white from it on, alpha kept
    expect(run('threshold', [127, 127, 127, 40])).toEqual([0, 0, 0, 40])
    expect(run('threshold', [128, 128, 128, 40])).toEqual([255, 255, 255, 40])
    expect(run('threshold', [200, 200, 200, 255], { level: 220 })).toEqual([0, 0, 0, 255])

    // Gradient map: the dark end takes the first colour, the light end the second; Reverse swaps
    const two = { colors: 'twoColors', from: '#ff0000', to: '#0000ff' }
    expect(run('gradientMap', [0, 0, 0, 255], two)).toEqual([255, 0, 0, 255])
    expect(run('gradientMap', [255, 255, 255, 9], two)).toEqual([0, 0, 255, 9])
    expect(run('gradientMap', [0, 0, 0, 255], { ...two, reverse: true })).toEqual([0, 0, 255, 255])
    const half = run('gradientMap', [128, 128, 128, 255], two)
    expect(Math.abs(half[0]! - half[2]!)).toBeLessThanOrEqual(2)
    // foreground to background by default
    const ctx = {
      rgb: (w: string) => (w === 'foreground' ? [10, 20, 30] : [200, 210, 220]),
    } as unknown as ToolContext
    expect(adjustmentDef('gradientMap')!.defaults(ctx)).toMatchObject({
      from: '#0a141e',
      to: '#c8d2dc',
      reverse: false,
    })
  })

  it('each new adjustment works as an adjustment layer and can be edited again', async () => {
    const changes: Record<string, Values> = {
      levels: levels({ high: 128 }),
      colorBalance: { midtones: [100, 0, 0], preserveLuminosity: false },
      blackAndWhite: { reds: 100 },
      threshold: { level: 50 },
      gradientMap: { colors: 'twoColors', from: '#00ff00', to: '#000000', reverse: false },
    }
    for (const [id, change] of Object.entries(changes)) {
      const def = adjustmentDef(id)!
      expect(def.order).toBeGreaterThanOrEqual(60)
      const doc = new PictureDoc(2, 1, solid(2, 1, [180, 60, 40, 255]))
      install(doc)
      const layer = addAdjustmentLayer(doc, def.id, def.defaults(), id)
      const before = at(doc.flatten(), 0, 0)
      // its dialog opens again with its values; OK is one step named after it
      let opened: { component: unknown; props: AdjustDialogProps } | null = null
      const ctx = {
        doc,
        enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
        version: 0,
        recomposite() {},
        t: (k: string) => k,
        snapshot: () => doc.flatten(),
        rgb: () => [0, 0, 0],
        dialog: (component: unknown, props: AdjustDialogProps) => (opened = { component, props }),
        undo: () => doc.undo(),
      } as unknown as ToolContext
      await editAdjustment(ctx, layer)
      expect(opened, id).not.toBeNull()
      const { props } = opened! as { props: AdjustDialogProps }
      expect(props.values).toEqual(layer.adjustment!.values)
      const values = { ...props.values, ...change }
      props.session.ok(values)
      expect(doc.history.steps.at(-1)!.label).toBe(def.name)
      expect(layer.adjustment!.values).toEqual(values)
      const after = at(doc.flatten(), 0, 0)
      expect(after, id).not.toEqual(before)
      // the picture under it keeps its pixels
      expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([180, 60, 40, 255])
      doc.undo()
      expect(at(doc.flatten(), 0, 0)).toEqual(before)

      // PSD keeps it both ways
      expect(def.psd, id).toBeDefined()
      const adjustment = {
        name: id,
        visible: true,
        opacity: 1,
        kind: 'adjustment' as const,
        pixels: blank(0, 0),
        psd: def.psd!.write(values),
      }
      const base = {
        name: 'Base',
        visible: true,
        opacity: 1,
        pixels: solid(2, 1, [180, 60, 40, 255]),
      }
      const back = decodePsd(encodePsd([base, adjustment], 2, 1, solid(2, 1, [1, 2, 3, 255])))
      expect(back.layers[1]!.kind, id).toBe('adjustment')
      expect(def.psd!.read(back.layers[1]!.psd as Record<string, unknown>), id).toEqual(values)
    }
  })

  it('Image › Brightness/Contrast and Colour balance apply what their dialog shows as one step that undoes and redoes', async () => {
    const grey = [128, 128, 128, 255]
    const { edit, $, doc } = mountEditor({
      doc: new PictureDoc(40, 30, solid(40, 30, grey)),
      packs: [adjust],
    })
    await edit(() => (doc.selection = boxMask(40, 30, [0, 0, 10, 10])))
    const bc = adjustmentDef('brightnessContrast')!
    const before = [...doc.layer.pixels.data]
    await clickMenu($, 'image')
    await openSubmenu($, 'adjustments')
    await fireEvent.click($('[data-pe-command-brightnessContrast]')!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-slider="brightness"]')).not.toBeNull())
    await fireEvent.input($('[data-pe-dialog] [data-pe-slider="brightness"]')!, {
      target: { value: '40' },
    })
    await fireEvent.input($('[data-pe-dialog] [data-pe-slider="contrast"]')!, {
      target: { value: '20' },
    })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    const want = blank(40, 30)
    renderOf(bc, { brightness: 40, contrast: 20 } as Values)(solid(40, 30, grey), want)
    expect(at(doc.layer.pixels, 5, 5)).toEqual(at(want, 5, 5))
    expect(at(doc.layer.pixels, 5, 5)[0]).toBeGreaterThan(128)
    expect(at(doc.layer.pixels, 20, 20)).toEqual(grey)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brightnessContrast'])

    // Ctrl+B on another part, the midtones towards red: a reddened grey inside the selection only
    await edit(() => (doc.selection = boxMask(40, 30, [20, 0, 30, 10])))
    await press('b', { ctrlKey: true })
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-slider="cyanRed"]')).not.toBeNull())
    await fireEvent.input($('[data-pe-dialog] [data-pe-slider="cyanRed"]')!, {
      target: { value: '80' },
    })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brightnessContrast', 'colorBalance'])
    const [r, g, b] = at(doc.layer.pixels, 25, 5)
    expect(r).toBeGreaterThan(g!)
    expect(g).toBe(b)
    expect(at(doc.layer.pixels, 5, 5)).toEqual(at(want, 5, 5))
    expect(at(doc.layer.pixels, 20, 20)).toEqual(grey)
    const balanced = [...doc.layer.pixels.data]
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 5, 5)).toEqual(at(want, 5, 5))
    await edit(() => doc.undo())
    expect([...doc.layer.pixels.data]).toEqual(before)
    await edit(() => doc.redo())
    await edit(() => doc.redo())
    expect([...doc.layer.pixels.data]).toEqual(balanced)
  })

  it('the Image menu lists them, Ctrl+L opens Levels and Ctrl+B Colour balance', async () => {
    const { edit, $, doc } = mountEditor({
      doc: new PictureDoc(40, 30, solid(40, 30, [200, 200, 200, 255])),
      packs: [adjust],
    })
    await clickMenu($, 'image')
    await openSubmenu($, 'adjustments')
    expect($('[data-pe-command-levels]')!.textContent!.trim()).toBe('Levels… Ctrl+L')
    expect($('[data-pe-command-colorBalance]')!.textContent!.trim()).toBe('Color balance… Ctrl+B')
    for (const id of ['blackAndWhite', 'threshold', 'gradientMap'])
      expect($(`[data-pe-command-${id}]`), id).not.toBeNull()
    expect($('[data-pe-command-curves]')!.textContent!.trim()).toBe('Curves… Ctrl+M')
    await press('Escape')

    // Levels: the output's light end down to 100, inside the selection; OK is one step
    await edit(() => (doc.selection = boxMask(40, 30, [0, 0, 10, 10])))
    await press('l', { ctrlKey: true })
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-levels-output="high"]')).not.toBeNull())
    await fireEvent.input($('[data-pe-dialog] [data-pe-levels-output="high"]')!, {
      target: { value: '100' },
    })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['levels'])
    expect(at(doc.layer.pixels, 5, 5)).toEqual([78, 78, 78, 255])
    expect(at(doc.layer.pixels, 20, 20)).toEqual([200, 200, 200, 255])

    await press('b', { ctrlKey: true })
    await waitFor(() =>
      expect($('[data-pe-dialog] [data-pe-adjust="colorBalance"]')).not.toBeNull(),
    )
    await press('Escape')
    expect(doc.history.steps.length).toBe(1)
  })

  it('every new dialog opens and its Reset gives the defaults back', async () => {
    for (const id of ['levels', 'colorBalance', 'blackAndWhite', 'threshold', 'gradientMap']) {
      const def = adjustmentDef(id)!
      const { default: Dialog } = await def.dialog!()
      const shown: Values[] = []
      const session = {
        preview: true,
        show: (v: Values) => shown.push(v),
        ok: vi.fn(),
        cancel: vi.fn(),
      }
      const ctx = {
        doc: new PictureDoc(4, 4, solid(4, 4, [90, 90, 90, 255])),
        version: 0,
        t: (k: string) => k,
        snapshot: () => blank(4, 4),
        rgb: () => [0, 0, 0],
        colors: { foreground: '#000000', background: '#ffffff' },
      } as unknown as ToolContext
      const result = render(Dialog, {
        props: { ctx, close: () => {}, def, values: def.defaults(ctx), session },
      })
      await waitFor(() => expect(shown.length, id).toBeGreaterThan(0))
      expect(shown.at(-1), id).toEqual(def.defaults(ctx))
      result.unmount()
    }
  })
})
