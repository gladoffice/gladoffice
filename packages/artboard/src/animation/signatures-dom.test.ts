// SPDX-License-Identifier: Apache-2.0
// The signature effects in the live player and the renderer (docs/spec/motion.md, 9.17):
// the folded half as a clipped copy, the hard shadow, the pixelation filters.
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MotionParts from '../components/canvas/MotionParts.svelte'
import { createImage } from '../utils/factory'
import { artboardPlayer, PLAYER_SOURCE } from './player'
import { compileEffect, type Step } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'test' }

function step(id: string, effect: string, duration: number): Step {
  return {
    id,
    effect: effect as Step['effect'],
    duration,
    delay: 0,
    ...compileEffect(
      { effect, duration },
      { id, type: 'image', x: 100, y: 50, width: 300, height: 120, rotation: 0 },
      CTX,
    ),
  } as Step
}

type Stub = { target: Element; keyframes: Keyframe[] }
let made: Stub[] = []
beforeEach(() => {
  made = []
  Object.assign(HTMLElement.prototype, {
    animate(this: Element, keyframes: Keyframe[]) {
      const a = { target: this, keyframes, cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }
      made.push(a)
      return a
    },
  })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

function page() {
  const root = document.createElement('div')
  root.innerHTML =
    '<div data-el-id="b" style="position:absolute;left:100px;top:50px;width:300px;height:120px">hi</div>'
  document.body.appendChild(root)
  return { root, el: root.querySelector('[data-el-id="b"]') as HTMLElement }
}

const exported = new Function(`return (${PLAYER_SOURCE})`)() as typeof artboardPlayer

describe.each([
  ['the player', artboardPlayer],
  ['the exported player', exported],
])('the signature effects in %s', (_, make) => {
  it('cut-unfold mounts the folded half as a clipped copy', () => {
    const { root, el } = page()
    const p = make(root, { auto: [step('b', 'cut-unfold', 1000)], clicks: [] })
    p.reset()
    void p.playAuto()
    const copy = el.nextSibling as HTMLElement
    expect(copy.getAttribute('data-el-id')).toBeNull()
    expect(copy.textContent).toBe('hi')
    const kf = made.find((a) => a.target === copy)!.keyframes
    expect(kf[0]!.clipPath).toBe('polygon(50% 0%,100% 0%,100% 100%,50% 100%)')
    expect(String(kf[0]!.transform)).toContain('rotateY(180deg)')
    // the element itself shows its first half
    expect(made.find((a) => a.target === el)!.keyframes[0]!.clipPath).toBe(
      'polygon(0% 0%,50% 0%,50% 100%,0% 100%)',
    )
    root.remove()
  })

  it('stomp draws a hard shadow that shrinks', () => {
    const { root, el } = page()
    const p = make(root, { auto: [step('b', 'stomp', 450)], clicks: [] })
    p.reset()
    void p.playAuto()
    const kf = made.find((a) => a.target === el)!.keyframes
    expect(kf[0]!.filter).toBe('drop-shadow(12px 12px 0 #000)')
    expect(kf[1]!.filter).toBe('drop-shadow(8px 8px 0 #000)')
    root.remove()
  })

  it('pixel-resolve steps through the renderer’s filters', () => {
    const { root, el } = page()
    const p = make(root, { auto: [step('b', 'pixel-resolve', 900)], clicks: [] })
    p.reset()
    void p.playAuto()
    const kf = made.find((a) => a.target === el)!.keyframes
    expect(kf[0]!.filter).toBe('url(#gc-b-0)')
    expect(kf.at(-1)!.filter).toBe('none')
    root.remove()
  })
})

describe('the renderer', () => {
  it('draws one pixelation filter a pixelated step', () => {
    const el = {
      ...createImage({ x: 0, y: 0, width: 300, height: 200 }),
      id: 'px',
      animation: {
        effect: 'pixel-resolve' as const,
        duration: 900,
        delay: 0,
        trigger: 'auto' as const,
        order: 0,
      },
    }
    const { container } = render(MotionParts, { el })
    const filters = container.querySelectorAll('filter')
    expect([...filters].map((f) => f.id)).toEqual(['gc-px-0', 'gc-px-1', 'gc-px-2', 'gc-px-3', 'gc-px-4'])
    expect(filters[0]!.querySelector('feMorphology')!.getAttribute('radius')).toBe('16')
    expect(filters[4]!.querySelector('feMorphology')!.getAttribute('radius')).toBe('1')
  })
})
