// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What an element's effects add to it (docs/spec/motion.md, 9.7, Parts).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import type { ElementAnimation, ImageElement } from '../../types'
import { createImage } from '../../utils/factory'
import MotionParts from './MotionParts.svelte'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
})
const fx = (effect: string, trigger: ElementAnimation['trigger'] = 'auto') =>
  ({ effect, duration: 900, delay: 0, trigger, order: 0 }) as ElementAnimation

function partOf(el: ImageElement, part: string): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'))
  apps.push(mount(MotionParts, { target, props: { el } }))
  flushSync()
  return target.querySelector<HTMLElement>(`[data-motion-part="${part}"]`)!
}

describe('light on a cut-out picture', () => {
  const cutout = {
    ...createImage({ x: 0, y: 0, width: 400, height: 300, src: 'assets/vase.png' }),
    naturalAspect: 400 / 300,
  }

  it("the sheen and the turntable's glint are masked by the picture's alpha", () => {
    for (const [part, a] of [
      ['sheen', fx('sheen')],
      ['glint', fx('turntable-3d', 'loop')],
    ] as const) {
      const band = partOf({ ...cutout, animation: a }, part)
      const holder = band.parentElement!
      expect(holder.style.getPropertyValue('mask-image'), part).toContain('assets/vase.png')
      expect(holder.style.getPropertyValue('mask-size'), part).toBe('400px 300px')
    }
  })
})

describe('a route of several pieces', () => {
  it('ShapeBody draws each piece of a drawn outline as its own stroke part', async () => {
    const { default: ShapeBody } = await import('./ShapeBody.svelte')
    const { createShape } = await import('../../utils/factory')
    const el = {
      ...createShape({ x: 0, y: 0, width: 1000, height: 100 }),
      stroke: '#000',
      strokeWidth: 4,
      path: 'M0 50L50 50M60 50L100 50',
      animation: fx('route-draw'),
    }
    const target = document.body.appendChild(document.createElement('div'))
    apps.push(mount(ShapeBody, { target, props: { el } }))
    flushSync()
    const pieces = [...target.querySelectorAll('[data-motion-part^="piece-"]')]
    expect(pieces.map((p) => p.getAttribute('d'))).toEqual(['M0 50L50 50', 'M60 50L100 50'])
    // the whole outline keeps its fill and no stroke of its own
    expect(target.querySelector('[data-shape-d]')!.getAttribute('stroke')).toBe('none')
  })
})

describe('sheen on text (docs/spec/motion.md, 9.18)', () => {
  const mounted = async (el: object) => {
    const target = document.body.appendChild(document.createElement('div'))
    apps.push(mount(MotionParts, { target, props: { el: el as ImageElement } }))
    flushSync()
    return target
  }

  it('sheen on text sweeps the glyphs line by line and is empty at rest', async () => {
    const { createText } = await import('../../utils/factory')
    const { styleRange } = await import('../../text/runs')
    const base = createText({ x: 0, y: 0, width: 1600, height: 200, text: 'Gold leaf' })
    // two runs: the copy keeps them
    styleRange(base, 0, 4, { fontWeight: 700 })
    const text = { ...base, animation: fx('sheen') }
    const target = await mounted(text)
    const copy = target.querySelector<HTMLElement>('[data-sheen-copy]')!
    expect(copy.getAttribute('aria-hidden')).toBe('true')
    expect(copy.hasAttribute('inert')).toBe(true)
    // no box band crossing the empty box
    expect(target.querySelector('[data-motion-part="sheen"]')).toBeNull()
    const runs = [...copy.querySelectorAll<HTMLElement>('[data-motion-part="sheen-text"]')]
    expect(runs.map((r) => r.textContent)).toEqual(['Gold', ' leaf'])
    for (const r of runs) {
      expect(r.style.getPropertyValue('background-clip')).toBe('text')
      expect(r.style.getPropertyValue('background-size')).toBe('0% 100%')
      expect(r.style.getPropertyValue('box-decoration-break')).toBe('clone')
      expect(r.style.getPropertyValue('-webkit-text-fill-color')).toBe('transparent')
      expect(r.hasAttribute('data-run')).toBe(false)
    }
    expect(copy.querySelector('[data-para-index],[data-link-page],[data-link-url]')).toBeNull()
    // the box's own colour, shadow and stroke are not drawn twice
    const box = runs[0]!.parentElement!
    expect(box.style.getPropertyValue('color')).toBe('transparent')
    expect(box.style.getPropertyValue('text-shadow')).toBe('none')
  })

  it('warped text, shapes and pictures keep the box band', async () => {
    const { createText, createShape } = await import('../../utils/factory')
    const warped = {
      ...createText({ x: 0, y: 0, width: 600, height: 200, text: 'Arc' }),
      warp: { preset: 'textArchUp' },
      animation: fx('sheen'),
    }
    for (const el of [
      warped,
      { ...createShape({ x: 0, y: 0, width: 100, height: 100 }), animation: fx('sheen') },
    ]) {
      const target = await mounted(el)
      expect(target.querySelector('[data-sheen-copy]')).toBeNull()
      expect(target.querySelector('[data-motion-part="sheen"]')).not.toBeNull()
    }
  })
})
