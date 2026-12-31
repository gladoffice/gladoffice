// SPDX-License-Identifier: Apache-2.0
// The player sought to a moment, as the Video preview stage, the HTML export and
// `render --time` use it, hides an element before its first entrance starts, its character
// strips included (docs/spec/motion.md, 9.36).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPage, createText, docFromTemplate } from '../utils/factory'
import routeSync from '../utils/fixtures/route-sync-template.json'
import type { GroupElement, Template } from '../types'
import { livePieces } from './pieces'
import { artboardPlayer } from './player'
import { buildTimeline } from './timeline'

beforeEach(() => {
  Object.assign(Element.prototype, {
    animate: () => ({ cancel() {}, pause() {}, play() {} }),
  })
})
afterEach(() => delete (Element.prototype as { animate?: unknown }).animate)

describe('the player sought before an entrance', () => {
  for (const effect of ['decode', 'flip-board', 'odometer'])
    it(`${effect}: hidden with its strips until its step starts, shown from then on`, () => {
      const el = Object.assign(createText({ id: 'label', text: 'Since 2019' }), {
        animation: { effect, duration: 800, delay: 600, trigger: 'auto' as const, order: 0 },
      })
      const timeline = buildTimeline(
        { ...createPage(), elements: [el] },
        { width: 1920, height: 1080, seed: 's' },
      )
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="label"><p>Since 2019</p></div>'
      const node = root.firstElementChild!
      const player = artboardPlayer(root, timeline, livePieces)
      player.reset()
      void player.playAuto()
      player.seek(300)
      // the strips may wait inside it; the element holding them is not shown
      expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
      player.seek(900)
      expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
      expect(node.querySelector('span[aria-hidden="true"]')).not.toBeNull()
      player.seek(300)
      expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
      player.cancel()
    })
})

describe('the player finished', () => {
  it('what an effect leaves changed is still so on a page gone back to', () => {
    const el = createText({ id: 'a', text: 'Hi' })
    const played: { id: string; delay: number; last: Keyframe }[] = []
    Object.assign(Element.prototype, {
      animate(this: Element, kf: Keyframe[], o: KeyframeAnimationOptions) {
        const id = this.getAttribute('data-el-id')!
        played.push({ id, delay: Number(o.delay), last: kf.at(-1)! })
        return { cancel() {}, pause() {}, play() {} }
      },
    })
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="a"></div>'
    const kf = [
      { o: 0, y: 540 },
      { o: 1, y: -540 },
    ]
    const hold = true as const
    const step = { id: el.id, effect: 'fly-up' as const, duration: 1000, delay: 0, hold, kf }
    artboardPlayer(root, { auto: [], clicks: [[step]] }).finish()
    expect(played).toHaveLength(1)
    expect(played[0]!.delay).toBeLessThan(-1000)
    expect(played[0]!.last.translate).toBe('0px -540px')
  })
})

describe('the player sought before a synced entrance (docs/spec/motion.md, 9.7 Sync)', () => {
  it('every element synced to a route-draw stays hidden until the head reaches it', () => {
    // made from a template, as the editor, render --time and the exports see it: new ids
    const page = docFromTemplate(routeSync as unknown as Template).pages[0]!
    const group = page.elements[0] as GroupElement
    const line = group.children.find((c) => c.animation?.effect === 'route-draw')!
    const points = group.children.filter((c) => c.animation?.sync)
    expect(points).toHaveLength(4)
    const timeline = buildTimeline(page, { width: 1920, height: 1080, seed: 's' })
    const start = new Map<string, number>()
    let at = 0
    for (const s of timeline.auto) start.set(s.id, (at += s.delay))
    const root = document.createElement('div')
    root.innerHTML = `<div data-el-id="${group.id}">${group.children
      .map((c) => `<div data-el-id="${c.id}"></div>`)
      .join('')}</div>`
    const node = (id: string) => root.querySelector(`[data-el-id="${id}"]`)!
    const hidden = (id: string) => node(id).classList.contains('artboard-anim-hidden')
    const player = artboardPlayer(root, timeline, livePieces)
    player.reset()
    void player.playAuto()
    // the line starts at 984 ms; each point after it, in turn along the line
    const lineStart = start.get(line.id)!
    let prev = lineStart
    for (const p of points) {
      expect(start.get(p.id)!, p.id).toBeGreaterThan(prev)
      prev = start.get(p.id)!
    }
    player.seek(lineStart + 50)
    for (const p of points) expect(hidden(p.id), p.id).toBe(true)
    for (const p of points) {
      player.seek(start.get(p.id)! - 1)
      expect(hidden(p.id), `${p.id} before`).toBe(true)
      player.seek(start.get(p.id)! + 1)
      expect(hidden(p.id), `${p.id} after`).toBe(false)
    }
    player.cancel()
  })
})
