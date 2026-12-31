// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The further adjustments (docs/spec/image-editor.md, More adjustments and filters → Further
// adjustments): photo filter, channel mixer, selective colour, temperature and tint, HSL by
// colour, with the shared slider dialog, PSD and the agent.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { luma } from '../src/adjust/maths'
import { adjustmentDef, renderOf, type Values } from '../src/adjust/registry'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { asLayers } from '../src/codec'
import { PictureDoc } from '../src/doc'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { forPsd, fromPsd } from '../src/layers/psd'
import { adjust } from '../src/packs/adjust'
import { blank } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import { clickMenu, mountEditor, openSubmenu, press, solid, stubBrowser } from './harness'
import { wellColor } from './color-field'
import { entries, pick } from './pick'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** one pixel through the adjustment `id` with its defaults changed by `change` (objects merged a level deep) */
function run(id: string, rgba: number[], change: Values = {}): number[] {
  const def = adjustmentDef(id)!
  const values: Values = { ...def.defaults() }
  for (const [k, v] of Object.entries(change))
    values[k] =
      v && typeof v === 'object' && !Array.isArray(v) ? { ...(values[k] as object), ...v } : v
  const out = blank(1, 1)
  renderOf(def, values)(solid(1, 1, rgba), out)
  return [...out.data]
}

const NEW = ['photoFilter', 'channelMixer', 'selectiveColor', 'temperatureTint', 'hslRanges']

describe('further adjustments', () => {
  it('photo filter warms the picture and keeps its luma with preserve luminosity', () => {
    const grey = [128, 128, 128, 255]
    expect(run('photoFilter', grey, { density: 0 })).toEqual(grey)
    const warm = run('photoFilter', grey, { preserveLuminosity: false, density: 100 })
    expect(warm[0]).toBeGreaterThan(warm[2]!)
    expect(luma(warm[0]!, warm[1]!, warm[2]!)).toBeLessThan(120)
    const kept = run('photoFilter', grey, { density: 100 })
    expect(kept[0]).toBeGreaterThan(kept[2]!)
    expect(Math.abs(luma(kept[0]!, kept[1]!, kept[2]!) - 128)).toBeLessThan(2)
    expect(kept[3]).toBe(255)
  })

  it('channel mixer swaps and mixes channels and makes a monochrome picture', () => {
    const c = [200, 100, 50, 120]
    expect(run('channelMixer', c)).toEqual(c)
    // red out of the blue channel, blue out of the red
    const swapped = run('channelMixer', c, {
      red: { red: 0, blue: 100 },
      blue: { red: 100, blue: 0 },
    })
    expect(swapped).toEqual([50, 100, 200, 120])
    // a constant adds white; 200 % doubles
    expect(run('channelMixer', c, { green: { green: 200, constant: 10 } })[1]).toBe(226)
    const mono = run('channelMixer', c, { monochrome: true, red: { red: 30, green: 59, blue: 11 } })
    expect(mono[0]).toBe(mono[1])
    expect(mono[1]).toBe(mono[2])
    expect(mono[0]).toBe(125)
  })

  it('selective colour changes only the pixels of the chosen range, relative or absolute', () => {
    const red = [220, 40, 40, 255]
    const blue = [40, 40, 220, 255]
    const grey = [128, 128, 128, 255]
    const lessCyan = { reds: { cyan: -100 } }
    // the red gets less cyan (more red); blue and grey stay
    expect(run('selectiveColor', red, lessCyan)[0]).toBeGreaterThan(220)
    expect(run('selectiveColor', blue, lessCyan)).toEqual(blue)
    expect(run('selectiveColor', grey, lessCyan)).toEqual(grey)
    // more yellow ink in the reds: less blue; absolute more than relative for a red with little yellow ink
    const relative = run('selectiveColor', red, { reds: { yellow: 20 } })
    const absolute = run('selectiveColor', red, { reds: { yellow: 20 }, absolute: true })
    expect(relative[2]).toBeLessThan(40)
    expect(absolute[2]).toBeLessThan(relative[2]!)
    // the neutrals range: black ink darkens a grey, not a pure red
    expect(
      run('selectiveColor', grey, { neutrals: { black: 50 }, absolute: true })[0],
    ).toBeLessThan(100)
    expect(
      run('selectiveColor', [255, 0, 0, 255], { neutrals: { black: 50 }, absolute: true }),
    ).toEqual([255, 0, 0, 255])
  })

  it('temperature warms or cools and tint shifts green and magenta', () => {
    const grey = [100, 100, 100, 255]
    expect(run('temperatureTint', grey)).toEqual(grey)
    const warm = run('temperatureTint', grey, { temperature: 100 })
    expect(warm[0]).toBe(130)
    expect(warm[2]).toBe(70)
    const cool = run('temperatureTint', grey, { temperature: -50 })
    expect(cool[2]).toBeGreaterThan(cool[0]!)
    expect(run('temperatureTint', grey, { tint: 100 })[1]).toBe(70)
    expect(run('temperatureTint', grey, { tint: -100 })[1]).toBe(130)
  })

  it('HSL by colour shifts one hue range and leaves the others and the greys', () => {
    const red = [200, 40, 40, 255]
    const blue = [40, 40, 200, 255]
    const grey = [120, 120, 120, 255]
    const reds = { reds: { hue: 120 } }
    // a red turned towards green; blue and grey stay
    const turned = run('hslRanges', red, reds)
    expect(turned[1]).toBeGreaterThan(turned[0]!)
    expect(run('hslRanges', blue, reds)).toEqual(blue)
    expect(run('hslRanges', grey, reds)).toEqual(grey)
    // desaturating the reds leaves the blues; master moves them all
    const flat = run('hslRanges', red, { reds: { saturation: -100 } })
    expect(flat[0]).toBe(flat[1])
    expect(run('hslRanges', blue, { reds: { saturation: -100 } })).toEqual(blue)
    expect(run('hslRanges', grey, { master: { lightness: 100 } })).toEqual([255, 255, 255, 255])
    // Master and the reds at −100 add up to grey, no further
    const all = { saturation: -100 }
    expect(run('hslRanges', red, { master: all, reds: all })).toEqual([120, 120, 120, 255])
    // an orange (30°) is half way between reds and yellows: half the reds' shift
    const orange = [200, 120, 40, 255]
    const half = run('hslRanges', orange, { reds: { lightness: -100 } })
    expect(half[0]).toBeGreaterThan(60)
    expect(half[0]).toBeLessThan(160)
  })

  it('the slider dialog shows parts, boxes and colours and previews the values', async () => {
    const ctx = {
      doc: new PictureDoc(4, 4, solid(4, 4, [90, 90, 90, 255])),
      version: 0,
      t: (k: string) => k,
      colors: { foreground: '#000000', background: '#ffffff' },
    } as unknown as ToolContext
    for (const id of NEW) {
      const def = adjustmentDef(id)!
      const { default: Dialog } = await def.dialog!()
      const shown: Values[] = []
      const session = {
        preview: true,
        show: (v: Values) => shown.push(v),
        ok: vi.fn(),
        cancel: vi.fn(),
      }
      const result = render(Dialog, {
        props: { ctx, close: () => {}, def, values: def.defaults(), session },
      })
      await waitFor(() => expect(shown.length, id).toBeGreaterThan(0))
      expect(shown.at(-1), id).toEqual(def.defaults())
      result.unmount()
    }
    // channel mixer: the green output, its blue slider; Monochrome
    const def = adjustmentDef('channelMixer')!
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
    const part = container.querySelector<HTMLElement>('[data-pe-part]')!
    expect(entries(part).map((o) => o.value)).toEqual(['red', 'green', 'blue'])
    pick(part, 'green')
    await fireEvent.input(container.querySelector('[data-pe-slider="blue"]')!, {
      target: { value: '40' },
    })
    await fireEvent.click(container.querySelector('[data-pe-toggle="monochrome"]')!)
    await waitFor(() =>
      expect(shown.at(-1)).toMatchObject({
        green: { red: 0, green: 100, blue: 40 },
        monochrome: true,
      }),
    )
    // photo filter: a colour picker
    const photo = adjustmentDef('photoFilter')!
    const P = (await photo.dialog!()).default
    const other = render(P, {
      props: { ctx, close: () => {}, def: photo, values: photo.defaults(), session },
    })
    expect(wellColor(other.container.querySelector('[data-pe-color="color"]')!)).toBe('#ec8a00')
  })

  it('PSD keeps photo filter, channel mixer and selective colour layers', () => {
    const base = {
      name: 'Base',
      visible: true,
      opacity: 1,
      pixels: solid(2, 1, [200, 100, 50, 255]),
    }
    const layer = (id: string, values: Values) => ({
      name: id,
      visible: true,
      opacity: 1,
      kind: 'adjustment' as const,
      pixels: solid(0, 0, []),
      psd: adjustmentDef(id)!.psd!.write(values),
    })
    const photo = { color: '#3366ff', density: 60, preserveLuminosity: false }
    const mixer = {
      ...adjustmentDef('channelMixer')!.defaults(),
      red: { red: 50, green: 25, blue: 25, constant: 5 },
      monochrome: true,
    }
    const selective = {
      ...adjustmentDef('selectiveColor')!.defaults(),
      blues: { cyan: 10, magenta: -20, yellow: 30, black: -40 },
      absolute: true,
    }
    const back = decodePsd(
      encodePsd(
        [
          base,
          layer('photoFilter', photo),
          layer('channelMixer', mixer),
          layer('selectiveColor', selective),
        ],
        2,
        1,
        solid(2, 1, [1, 2, 3, 255]),
      ),
    )
    const ours = fromPsd(back.layers)
    expect(ours.map((l) => l.adjustment?.id)).toEqual([
      undefined,
      'photoFilter',
      'channelMixer',
      'selectiveColor',
    ])
    expect(ours[1]!.adjustment!.values).toEqual(photo)
    expect(ours[2]!.adjustment!.values).toEqual(mixer)
    expect(ours[3]!.adjustment!.values).toEqual(selective)
  })

  it('temperature and tint, desaturate and HSL by colour look the same from a PSD, partly transparent pixels too', () => {
    // every 17th level of each channel, each colour at two alphas
    const levels = Array.from({ length: 16 }, (_, i) => i * 17)
    const colours = levels.flatMap((r) => levels.flatMap((g) => levels.map((b) => [r, g, b])))
    const pixels = blank(64, 128)
    colours.forEach((c, i) => {
      pixels.data.set([...c, 255], i * 8)
      pixels.data.set([...c, 128], i * 8 + 4)
    })
    const base = { name: 'Base', visible: true, opacity: 1, pixels }
    const shift = (hue: number, saturation: number, lightness: number) => ({
      hue,
      saturation,
      lightness,
    })
    const ranges = {
      ...adjustmentDef('hslRanges')!.defaults(),
      master: shift(5, -10, 0),
      reds: shift(40, 20, -10),
      magentas: shift(-30, -50, 15),
    }
    const cases: [string, Values, string, number][] = [
      ['temperatureTint', { temperature: 100, tint: -100 }, 'levels', 1],
      ['temperatureTint', { temperature: -37, tint: 53 }, 'levels', 1],
      ['desaturate', {}, 'channelMixer', 1],
      ['hslRanges', ranges, 'hslRanges', 0],
    ]
    for (const [id, values, opens, off] of cases) {
      const layers = [
        base,
        {
          name: 'Mine',
          visible: true,
          opacity: 0.6,
          kind: 'adjustment' as const,
          pixels: blank(0, 0),
          adjustment: { id, values },
        },
      ]
      const back = fromPsd(decodePsd(encodePsd(forPsd(layers), 64, 128, pixels)).layers)
      expect(back[1]).toMatchObject({ name: 'Mine', kind: 'adjustment', adjustment: { id: opens } })
      const [was, now] = [layers, back].map((l) => composite(asLayers(l), 64, 128).data)
      const most = was!.reduce((max, v, i) => Math.max(max, Math.abs(v - now![i]!)), 0)
      expect(most, id).toBeLessThanOrEqual(off)
    }
  })

  it('a Photoshop Hue/Saturation with ranges in their usual places opens as HSL by colour, others as Hue/Saturation', () => {
    const master = { hue: 10, saturation: 0, lightness: 0 }
    const reds = { a: 315, b: 345, c: 15, d: 45, hue: 40, saturation: 20, lightness: 0 }
    const opened = (parts: object) => {
      const psd = { type: 'hue/saturation', master, ...parts }
      const layer = { name: 'a', visible: true, opacity: 1, pixels: blank(0, 0), psd }
      return fromPsd([layer])[0]!.adjustment!
    }
    expect(opened({ reds })).toMatchObject({
      id: 'hslRanges',
      values: { master, reds: { hue: 40, saturation: 20, lightness: 0 } },
    })
    const plain = { id: 'hueSaturation', values: master }
    expect(opened({})).toEqual(plain)
    expect(opened({ reds: { ...reds, c: 30 } })).toEqual(plain)
    expect(opened({ reds, colorize: true })).toEqual(plain)
  })

  it('the new adjustments are Image menu rows and image_apply ops', async () => {
    const { $ } = mountEditor({ packs: [adjust] })
    await clickMenu($, 'image')
    // the adjustments are rows of Image › Adjustments (image-editor.md, Menus beside File)
    await openSubmenu($, 'adjustments')
    for (const id of NEW) expect($(`[data-pe-command-${id}]`), id).not.toBeNull()
    await press('Escape')
    const body = imageOpCatalogBody()
    for (const id of NEW) expect(body.ops.find((e) => e.op === id)?.group, id).toBe('adjust')
    const hsl = body.ops.find((e) => e.op === 'hslRanges')!
    expect(JSON.stringify(hsl.schema)).toContain('"reds":{"type":"object"')
    const doc = new PictureDoc(2, 1, solid(2, 1, [200, 40, 40, 255]))
    const result = await applyImageOps(doc, [{ op: 'channelMixer', red: { red: 0, green: 100 } }])
    expect(result).toMatchObject({ changed: true })
    expect([...doc.layers[0]!.pixels.data.subarray(0, 4)]).toEqual([40, 40, 40, 255])
    const bad = await applyImageOps(doc, [{ op: 'hslRanges', reds: { hue: 500 } }])
    expect(bad).toMatchObject({ failure: { error: expect.stringMatching(/reds.hue/) } })
    await applyImageOps(doc, [{ op: 'photoFilter', asLayer: true }])
    expect(doc.layers[1]!.adjustment).toMatchObject({ id: 'photoFilter', values: { density: 25 } })
  })
})
