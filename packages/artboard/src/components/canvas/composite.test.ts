// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An element's own mask and blend on the page (docs/spec/motion/masks-blend.md, 10.2): the
// page renderer the canvas, Present and the exports share writes them on the element's box.
import { flushSync, mount, unmount } from 'svelte'
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../../types'
import { createShape } from '../../utils/factory'
import ElementNode from './ElementNode.svelte'

describe('masks and blends on the page (masks-blend.md 10.2)', () => {
  it('an element draws its clipShape and blend in the page renderer', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const els: CanvasElement[] = [
      { ...createShape(), id: 'a', clipShape: { ellipse: [40, 30, 50, 50] }, blend: 'screen' },
      { ...createShape(), id: 'b', clipShape: { inset: [0, 10, 0, 10], round: 16 } },
      { ...createShape(), id: 'c' },
    ]
    const apps = els.map((el) => mount(ElementNode, { target: host, props: { el } }))
    flushSync()
    const box = (id: string) => host.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!
    expect(box('a').style.clipPath).toBe('ellipse(40% 30% at 50% 50%)')
    expect(box('a').style.mixBlendMode).toBe('screen')
    expect(box('b').style.clipPath).toBe('inset(0% 10% 0% 10% round 16px)')
    expect(box('b').style.mixBlendMode).toBe('')
    expect(box('c').style.clipPath).toBe('')
    for (const app of apps) void unmount(app)
    host.remove()
  })
})
