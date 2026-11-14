// SPDX-License-Identifier: Apache-2.0
// The player sought to a moment, as the Video preview stage, the HTML export and
// `render --time` use it, hides an element before its first entrance starts, its character
// strips included (docs/spec/motion.md, 9.35).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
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
