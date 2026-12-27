// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Layer styles (docs/spec/image-editor.md, Layer styles): drop shadow, stroke, outer
// glow and colour overlay drawn from a pixel layer when it is composited.
import { render, waitFor } from '@testing-library/svelte'
import { describe, expect, it } from 'vitest'
import { applyImageOps, readImage } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { install, setStyle } from '../src/layers/model'
import LayerStyle from '../src/layers/LayerStyle.svelte'
import { styledBox } from '../src/layers/style'
import { openLayerStyle, valuesOf, type StyleValues } from '../src/layers/style-dialog.svelte'
import { blank, type LayerStyle as Style } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import { at, found, solid } from './harness'

const WHITE = [255, 255, 255, 255]
const RED = [255, 0, 0, 255]
const BLACK = [0, 0, 0, 255]

/** a white background and, above it, a transparent layer with a red square [10, 20) × [10, 20) */
function picture(style?: Style): PictureDoc {
  const doc = new PictureDoc(40, 40, solid(40, 40, WHITE))
  const top = blank(40, 40)
  for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) top.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(top, 'Square')
  install(doc)
  if (style) setStyle(doc, 1, style)
  return doc
}
const look = (doc: PictureDoc) => doc.flatten()

describe('layer styles', () => {
  it('a drop shadow falls away from the light, softened, under the layer', () => {
    // light from the top (90°): the shadow falls straight down
    const hard = look(
      picture({ dropShadow: { color: '#000000', opacity: 100, angle: 90, distance: 6, size: 0 } }),
    )
    expect(at(hard, 15, 15)).toEqual(RED)
    expect(at(hard, 15, 24)).toEqual(BLACK)
    expect(at(hard, 15, 27)).toEqual(WHITE)
    expect(at(hard, 22, 15)).toEqual(WHITE)
    // 120° (the default): down and to the right
    const lit = look(
      picture({ dropShadow: { color: '#000000', opacity: 100, angle: 120, distance: 8, size: 0 } }),
    )
    expect(at(lit, 22, 24)).toEqual(BLACK)
    expect(at(lit, 8, 24)).toEqual(WHITE)
    // softened: the edge is grey, and opacity lightens it
    const soft = look(
      picture({ dropShadow: { color: '#000000', opacity: 100, angle: 90, distance: 6, size: 6 } }),
    )
    const edge = at(soft, 15, 26)[0]!
    expect(edge).toBeGreaterThan(20)
    expect(edge).toBeLessThan(235)
    const faint = look(
      picture({ dropShadow: { color: '#000000', opacity: 50, angle: 90, distance: 6, size: 0 } }),
    )
    expect(at(faint, 15, 24)[0]).toBeGreaterThan(110)
    expect(at(faint, 15, 24)[0]).toBeLessThan(145)
  })

  it('an outside, inside and centre stroke follow the edge at their width', () => {
    const stroke = (position: 'outside' | 'inside' | 'center', size: number) =>
      look(picture({ stroke: { color: '#000000', size, position, opacity: 100 } }))
    const outside = stroke('outside', 3)
    expect([7, 8, 9].map((x) => at(outside, x, 15))).toEqual([BLACK, BLACK, BLACK])
    expect(at(outside, 6, 15)).toEqual(WHITE)
    expect(at(outside, 10, 15)).toEqual(RED)
    // round outside the corner: the diagonal at 3 px is past the stroke
    expect(at(outside, 7, 7)).toEqual(WHITE)
    const inside = stroke('inside', 3)
    expect([10, 11, 12].map((x) => at(inside, x, 15))).toEqual([BLACK, BLACK, BLACK])
    expect(at(inside, 13, 15)).toEqual(RED)
    expect(at(inside, 9, 15)).toEqual(WHITE)
    const centre = stroke('center', 4)
    expect([8, 9, 10, 11].map((x) => at(centre, x, 15))).toEqual([BLACK, BLACK, BLACK, BLACK])
    expect(at(centre, 7, 15)).toEqual(WHITE)
    expect(at(centre, 12, 15)).toEqual(RED)
  })

  it('an outer glow lies round the shape and a colour overlay recolours it, keeping its alpha', () => {
    const glow = look(picture({ outerGlow: { color: '#0000ff', opacity: 100, size: 10 } }))
    const near = at(glow, 8, 15)
    expect(near[2]).toBe(255)
    expect(near[0]).toBeLessThan(200)
    expect(at(glow, 0, 0)).toEqual(WHITE)
    expect(at(glow, 15, 15)).toEqual(RED)
    const doc = picture({ colorOverlay: { color: '#00ff00', opacity: 100 } })
    expect(at(look(doc), 15, 15)).toEqual([0, 255, 0, 255])
    expect(at(look(doc), 5, 5)).toEqual(WHITE)
    const own = styledBox(doc.layers[1]!, 40, 40, [0, 0, 40, 40])
    expect(own[(5 * 40 + 5) * 4 + 3]).toBe(0)
    // half the overlay: half way to green
    const half = look(picture({ colorOverlay: { color: '#00ff00', opacity: 50 } }))
    expect(at(half, 15, 15)[0]).toBeGreaterThan(120)
    expect(at(half, 15, 15)[1]).toBeGreaterThan(120)
  })

  it("the style follows a later edit of the layer and composites with the layer's opacity and mask", () => {
    const doc = picture({
      stroke: { color: '#000000', size: 2, position: 'outside', opacity: 100 },
    })
    // a later edit: more red at [28, 32) × [28, 32)
    doc.edit(
      'stepFill',
      (p) => {
        for (let y = 28; y < 32; y++)
          for (let x = 28; x < 32; x++) p.data.set(RED, (y * 40 + x) * 4)
      },
      doc.layers[1],
    )
    expect(at(look(doc), 27, 30)).toEqual(BLACK)
    expect(doc.layers[1]!.pixels.data[(30 * 40 + 27) * 4 + 3]).toBe(0)
    // a box composited alone matches the whole picture there
    const part = doc.flattenBox([24, 24, 36, 36])
    expect(at(part, 3, 6)).toEqual(BLACK)
    // half opacity: the stroke grey
    doc.setLayer(1, { opacity: 0.5 })
    expect(at(look(doc), 9, 15)[0]).toBeGreaterThan(110)
    doc.setLayer(1, { opacity: 1 })
    // a mask hiding the left half takes the stroke there too
    const mask = blank(40, 40)
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) mask.data.set(x < 20 ? BLACK : WHITE, (y * 40 + x) * 4)
    doc.layers[1]!.mask = { ...doc.layers[1]!, id: 99, pixels: mask, visible: true }
    delete doc.layers[1]!.mask.mask
    expect(at(look(doc), 9, 15)).toEqual(WHITE)
    expect(at(look(doc), 15, 15)).toEqual(WHITE)
    expect(at(look(doc), 27, 30)).toEqual(BLACK)
    // a hidden layer draws no effects
    doc.setLayer(1, { visible: false })
    expect(at(look(doc), 27, 30)).toEqual(WHITE)
  })

  it('the layer style dialog previews, applies as one step and cancels', async () => {
    const doc = picture()
    let opened: {
      props: {
        values: StyleValues
        session: { preview: boolean; show(v: unknown): void; ok(v: unknown): void; cancel(): void }
      }
    } | null = null
    let redraws = 0
    const ctx = {
      doc,
      enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
      version: 0,
      recomposite: () => redraws++,
      dialog: (_component: unknown, props: () => never) => (opened = { props: props() }),
      t: (k: string) => k,
    } as unknown as ToolContext
    doc.active = 1
    await openLayerStyle(ctx, doc.layer)
    const { values, session } = opened!.props
    expect(values.stroke).toMatchObject({ on: false, size: 3, position: 'outside' })
    const on = { ...values, stroke: { ...values.stroke, on: true, size: 2 } }
    session.show(on)
    expect(doc.layers[1]!.style?.stroke?.size).toBe(2)
    session.cancel()
    expect(doc.layers[1]!.style).toBeUndefined()
    const steps = doc.history.steps.length
    session.ok(on)
    expect(doc.layers[1]!.style).toEqual({
      stroke: { color: '#000000', size: 2, position: 'outside', opacity: 100 },
    })
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)?.label).toBe('layerStyle')
    // OK with the same values: no step
    session.ok(on)
    expect(doc.history.steps.length).toBe(steps + 1)
    doc.undo()
    expect(doc.layers[1]!.style).toBeUndefined()
    expect(redraws).toBeGreaterThan(0)
    // the dialog: a checkbox an effect; an effect's fields once it is on
    const shown = render(LayerStyle, {
      props: {
        ctx,
        close: () => {},
        values: valuesOf({
          dropShadow: { color: '#000000', opacity: 75, angle: 120, distance: 5, size: 5 },
        }),
        session: session as never,
      },
    })
    expect(shown.container.querySelectorAll('[data-pe-style-on]')).toHaveLength(4)
    expect(
      shown.container.querySelector('[data-pe-style-slider="dropShadow.distance"]'),
    ).not.toBeNull()
    expect(shown.container.querySelector('[data-pe-style-slider="stroke.size"]')).toBeNull()
  })

  it('duplicate keeps the style and merge down bakes it', () => {
    const doc = picture({
      stroke: { color: '#000000', size: 2, position: 'outside', opacity: 100 },
    })
    doc.duplicateLayer(1)
    expect(doc.layers[2]!.style).toEqual(doc.layers[1]!.style)
    doc.removeLayer(2)
    const before = look(doc)
    doc.mergeDown(1)
    expect(doc.layers).toHaveLength(1)
    expect(at(doc.layers[0]!.pixels, 9, 15)).toEqual(BLACK)
    expect(Buffer.from(look(doc).data).equals(Buffer.from(before.data))).toBe(true)
  })

  it('PSD keeps drop shadow, stroke, outer glow and colour overlay', () => {
    const style: Style = {
      dropShadow: { color: '#102030', opacity: 60, angle: 135, distance: 7, size: 4 },
      stroke: { color: '#ffffff', size: 3, position: 'inside', opacity: 90 },
      outerGlow: { color: '#ffee00', opacity: 50, size: 12 },
      colorOverlay: { color: '#00ff00', opacity: 40 },
    }
    const doc = picture(style)
    const layers = doc.layers.map((l) => ({
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      pixels: l.pixels,
      ...(l.style ? { style: l.style } : {}),
    }))
    const back = decodePsd(encodePsd(layers, 40, 40, look(doc)))
    expect(back.layers[1]!.style).toEqual(style)
    expect(back.layers[0]!.style).toBeUndefined()
    // the layer's own pixels are written unbaked
    expect(at(back.layers[1]!.pixels, 9, 15)[3]).toBe(0)
  })

  it('layerStyle sets and removes effects through the agent, and image_read lists them', async () => {
    const doc = picture()
    const result = await applyImageOps(doc, [
      { op: 'layerStyle', layer: 1, stroke: { size: 2 }, dropShadow: {} },
    ])
    expect(result).toMatchObject({ changed: true })
    expect(doc.layers[1]!.style).toEqual({
      stroke: { color: '#000000', size: 2, position: 'outside', opacity: 100 },
      dropShadow: { color: '#000000', opacity: 75, angle: 120, distance: 5, size: 5 },
    })
    expect(readImage(doc)).toContain('style drop shadow, stroke')
    await applyImageOps(doc, [
      { op: 'layerStyle', layer: 1, remove: ['dropShadow'], stroke: { color: '#ff00ff' } },
    ])
    expect(doc.layers[1]!.style).toEqual({
      stroke: { color: '#ff00ff', size: 2, position: 'outside', opacity: 100 },
    })
    const rejected = await applyImageOps(doc, [{ op: 'layerStyle', layer: 1 }])
    expect(rejected).toMatchObject({ failure: { error: expect.stringMatching(/give an effect/) } })
    const tooWide = await applyImageOps(doc, [{ op: 'layerStyle', stroke: { size: 80 } }])
    expect(tooWide).toMatchObject({ failure: { error: expect.stringMatching(/stroke.size/) } })
    doc.undo()
    doc.undo()
    expect(doc.layers[1]!.style).toBeUndefined()
  })
})

describe('layer style on a phone', () => {
  it('the Layer style button opens the dialog and closes the Layers sheet over it', async () => {
    const { mountEditor, stubBrowser } = await import('./harness')
    stubBrowser()
    const { root, $ } = mountEditor({ doc: picture() })
    const toggle = $<HTMLButtonElement>('[data-pe-layers-toggle]')!
    toggle.click()
    await waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('true'))
    ;(await found($, '[data-pe-layer-style]')).click()
    await waitFor(() => expect(root.querySelector('[data-pe-adjust="layerStyle"]')).not.toBeNull())
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('layer style button', () => {
  it('Layer style applies to the layer chosen before the dialog loads', async () => {
    const { mountEditor, stubBrowser } = await import('./harness')
    stubBrowser()
    const { $, doc } = mountEditor({ doc: picture() })
    $('[data-pe-layer-style]')!.click()
    $('[data-pe-layer="0"] [data-pe-layer-thumb]')!.click()
    await waitFor(() => expect($('[data-pe-style-on="colorOverlay"]')).not.toBeNull())
    expect(doc.active).toBe(0)
    $('[data-pe-style-on="colorOverlay"]')!.click()
    $('[data-pe-adjust-ok]')!.click()
    await waitFor(() => expect(doc.layers[1]!.style?.colorOverlay).toBeDefined())
    expect(doc.layers[0]!.style).toBeUndefined()
  })

  it("the Layer style button shows the row badge's fx mark, not a sparkle", async () => {
    const { mountEditor, stubBrowser } = await import('./harness')
    stubBrowser()
    const { $ } = mountEditor({ doc: picture() })
    const button = $<HTMLButtonElement>('[data-pe-layer-style]')!
    expect(button.querySelector('svg')).toBeNull()
    const mark = button.querySelector('.pe-fx')!
    expect(mark.textContent).toBe('fx')
    expect(mark.getAttribute('aria-hidden')).toBe('true')
  })
})
