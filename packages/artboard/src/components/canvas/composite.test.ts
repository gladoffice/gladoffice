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

  it("a clip is measured in the box grown by the element's outset", () => {
    const host = document.body.appendChild(document.createElement('div'))
    const el = createShape({
      id: 'beam',
      x: 100,
      y: 50,
      stroke: '#fff',
      strokeWidth: 4,
      glow: { color: '#ff3b3b', size: 12 },
      clipShape: { inset: [0, 0, 0, 0] },
    })
    const plain = createShape({ id: 'plain', x: 100, y: 50 })
    const apps = [el, plain].map((e) => mount(ElementNode, { target: host, props: { el: e } }))
    flushSync()
    const box = (id: string) => host.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!
    // the border box stays at x, y; the margin box reaches 12 px further on every side
    expect(box('beam').style.margin).toBe('12px')
    expect(box('beam').dataset.outset).toBe('12')
    expect(box('beam').style.left).toBe('88px')
    expect(box('beam').style.top).toBe('38px')
    expect(box('beam').style.clipPath).toBe('inset(0% 0% 0% 0%) margin-box')
    expect(box('plain').style.margin).toBe('')
    expect(box('plain').dataset.outset).toBeUndefined()
    expect(box('plain').style.left).toBe('100px')
    for (const app of apps) void unmount(app)
    host.remove()
  })

  it("a glow sits inside the element's box node, so an animated filter keeps it", () => {
    const host = document.body.appendChild(document.createElement('div'))
    const el = createShape({ id: 'g', glow: { color: '#ff3b3b', size: 12 } })
    const app = mount(ElementNode, { target: host, props: { el } })
    flushSync()
    const node = host.querySelector<HTMLElement>('[data-el-id="g"]')!
    // the player writes the element's own filter; the glow is on the box inside it
    expect(node.style.filter).toBe('')
    const glow = node.querySelector<HTMLElement>('[data-glow]')!
    expect(glow.style.filter).toContain('drop-shadow')
    expect(glow.style.filter).toContain('6px')
    expect(glow.querySelector('svg')).not.toBeNull()
    void unmount(app)
    host.remove()
  })
})
