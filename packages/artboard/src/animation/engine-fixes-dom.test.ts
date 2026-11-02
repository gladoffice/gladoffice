// SPDX-License-Identifier: Apache-2.0
// Engine fixes the round-2 (C) flagships found (docs/spec/motion.md, 9.28) that need a DOM.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createImage, createPage, createText } from '../utils/factory'
import type { ElementAnimation } from '../types'
import { artboardPieces, type PieceStep } from './pieces'
import { artboardPlayer } from './player'
import { segmentText } from './segment'
import { buildTimeline, compileEffect } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'fixes' }
const host = {
  css: (f: { o: number }, e: string) => ({ offset: f.o, easing: e }) as Keyframe,
  paused: () => false,
}

describe('character strips', () => {
  beforeEach(() => {
    Object.assign(HTMLElement.prototype, {
      animate: () => ({ cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }),
    })
  })
  afterEach(() => delete (HTMLElement.prototype as { animate?: unknown }).animate)

  for (const effect of ['flip-board', 'odometer', 'decode'])
    it(`${effect}: the strips draw their characters in the text's colour while they play`, () => {
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="n" style="color: rgb(20, 40, 60)">1,250 AB</div>'
      const n = root.firstElementChild as HTMLElement
      const step = compileEffect({ effect, duration: 1400 }, { ...createText(), id: 'n' }, CTX, {
        text: '1,250 AB',
      })
      artboardPieces(host, null, segmentText).mount(n, { ...step, duration: 1400 } as PieceStep, 0)
      const strips = [...n.querySelectorAll<HTMLElement>('[aria-hidden]')]
      expect(strips.length).toBeGreaterThan(0)
      for (const strip of strips) {
        // the grapheme under it is see-through, so the strip must not inherit that
        expect(strip.parentElement!.style.getPropertyValue('-webkit-text-fill-color')).toBe(
          'transparent',
        )
        expect(strip.style.getPropertyValue('-webkit-text-fill-color')).toBe('rgb(20, 40, 60)')
        expect(strip.style.color).toBe('rgb(20, 40, 60)')
      }
    })
})

describe('a clip entrance and a loop or the camera on the same picture', () => {
  let made: { target: Element; keyframes: Keyframe[]; live: boolean }[] = []
  beforeEach(() => {
    made = []
    Object.assign(Element.prototype, {
      animate(this: Element, keyframes: Keyframe[]) {
        const m = { target: this, keyframes, live: true }
        made.push(m)
        return { cancel: () => (m.live = false), pause() {}, play() {}, finish() {} }
      },
    })
  })
  afterEach(() => delete (Element.prototype as { animate?: unknown }).animate)

  const a = (over: Partial<ElementAnimation>): ElementAnimation => ({
    effect: 'iris',
    duration: 1000,
    delay: 0,
    trigger: 'auto',
    order: 0,
    ...over,
  })
  /** the picture's running animations in the order the browser stacks them (made last: on top) */
  const stack = (camera?: boolean) => {
    const el = {
      ...createImage({ id: 'p', x: 0, y: 0, width: 1920, height: 1080 }),
      animations: [a({}), a({ effect: 'ken-burns', trigger: 'loop', order: 1, duration: 8000 })],
    }
    const page = {
      ...createPage(),
      elements: [el],
      ...(camera ? { camera: { move: 'drift' as const } } : {}),
    }
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="p"></div>'
    const player = artboardPlayer(root, buildTimeline(page, CTX))
    player.reset()
    void player.playAuto()
    const out = made.filter((m) => m.live && m.target === root.firstElementChild)
    player.cancel()
    return out.map((m) => m.keyframes[0]!)
  }

  it("the entrance's clip is stacked over the loop's and the camera's; the camera's move over all", () => {
    for (const camera of [false, true]) {
      const kf = stack(camera)
      const clips = kf.filter((k) => k.clipPath)
      expect(String(clips.at(-1)!.clipPath)).toMatch(/^circle/)
      // the loop (Ken Burns) moves the picture inside its frame: no clip of its own on the box
      expect(clips.length).toBe(camera ? 2 : 1)
      if (camera) expect(kf.at(-1)!.translate).toBeDefined()
    }
  })
})
