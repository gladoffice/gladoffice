// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The exported deck's stage runtime (docs/spec/slides-stage.md, 5), with the placeholder kind.
import { describe, expect, it, vi } from 'vitest'
import { placeholderKind } from '../placeholder'
import { runDeck, type SlideEventDetail, type StageData } from './runtime'

describe('the stage runtime of an exported deck', () => {
  it('a slide change plays the move, lays the slides out by the planes and holds the builds until it arrives', async () => {
    document.body.innerHTML =
      '<div class="artboard-stage"><div class="artboard-slide is-current"></div><div class="artboard-slide"></div></div>'
    const data: StageData = {
      host: 'deck',
      stage: {
        kind: 'strip',
        theme: 'meadow',
        stops: { a: { duration: 300 }, b: { duration: 300 } },
      },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
    }
    const draw = vi.fn()
    const kind = {
      ...placeholderKind,
      mount: () => ({ ready: Promise.resolve(), draw, resize() {}, update() {}, destroy() {} }),
    }
    runDeck(kind, data)
    const stage = document.querySelector('.artboard-stage')!
    expect(stage.classList.contains('gladoffice-stage-live')).toBe(true)
    expect(stage.firstElementChild!.className).toBe('gladoffice-stage-layer')
    expect(draw).toHaveBeenCalledWith(0)

    const slides = [...document.querySelectorAll<HTMLElement>('.artboard-slide')]
    slides[0]!.classList.remove('is-current')
    slides[1]!.classList.add('is-current')
    const held: Promise<unknown>[] = []
    const detail: SlideEventDetail = { from: 0, to: 1, how: 'forward', hold: (p) => held.push(p) }
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail }))
    expect(held).toHaveLength(1)
    // mid-move both slides show, cross-faded by the placeholder's planes
    await vi.waitFor(() => expect(Number(slides[0]!.style.opacity)).toBeLessThan(1))
    expect(slides[0]!.style.display).toBe('block')
    await held[0]
    expect(draw).toHaveBeenLastCalledWith(1, false)
    expect(slides[0]!.style.display).toBe('')
    expect(slides[1]!.style.opacity).toBe('')
  })

  it("an exported deck paints each slide's fill under the live stage", async () => {
    document.body.innerHTML =
      '<div class="artboard-stage"><div class="artboard-slide is-current"></div><div class="artboard-slide"></div></div>'
    const data: StageData = {
      host: 'deck',
      stage: { kind: 'strip', theme: 'meadow', stops: { b: { duration: 300 } } },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
      fills: ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'],
    }
    const kind = {
      ...placeholderKind,
      mount: () => ({
        ready: Promise.resolve(),
        draw() {},
        resize() {},
        update() {},
        destroy() {},
      }),
    }
    runDeck(kind, data)
    const stage = document.querySelector('.artboard-stage')!
    // the fills first, then the stage's layer, then the slides
    const [fills, layer] = [...stage.children] as HTMLElement[]
    expect(fills!.className).toBe('gladoffice-stage-fills')
    expect(layer!.className).toBe('gladoffice-stage-layer')
    const [under, over] = [...fills!.children] as HTMLElement[]
    expect(under!.style.background).toBe('rgb(255, 0, 0)')
    expect(over!.style.opacity).toBe('0')
    const held: Promise<unknown>[] = []
    const detail: SlideEventDetail = { from: 0, to: 1, how: 'forward', hold: (p) => held.push(p) }
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail }))
    // in the move the arriving slide's fill comes in over the leaving one's
    await vi.waitFor(() => expect(Number(over!.style.opacity)).toBeGreaterThan(0))
    expect(over!.style.background).toBe('rgb(0, 0, 255)')
    await held[0]
    expect(under!.style.background).toBe('rgb(0, 0, 255)')
  })
})
