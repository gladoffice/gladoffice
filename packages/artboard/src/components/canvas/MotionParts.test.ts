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
