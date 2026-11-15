// SPDX-License-Identifier: Apache-2.0
// The scroll module on a page (docs/spec/motion.md, 9.11): pins grow the page and place
// what is below lower, sticking elements and pinned sections move, values and the page's
// colour follow the scroll.
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createImage, createPage, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { artboardPlayer } from './player'
import { scrollMath } from './scroll'
import { artboardScroll } from './scroll-dom'
import { buildTimeline } from './timeline'

const fx = (effect: ElementAnimation['effect'], params?: ElementAnimation['params']) =>
  ({ effect, duration: 1000, delay: 0, trigger: 'scroll', order: 0, params }) as ElementAnimation
const section = (id: string, y: number, height: number, extra: Partial<GroupElement> = {}) =>
  ({
    id,
    type: 'group',
    x: 0,
    y,
    width: 1440,
    height,
    rotation: 0,
    opacity: 1,
    role: 'section',
    children: [],
    ...extra,
  }) as GroupElement

/** the page's markup as the export draws it: absolutely placed top-level elements */
function mount(page: Page) {
  const frame = document.createElement('div')
  const inner = document.createElement('div')
  const root = document.createElement('div')
  root.setAttribute('data-artboard-page', '')
  root.style.height = '4000px'
  root.style.background = 'rgb(255, 255, 255)'
  const add = (parent: HTMLElement, els: CanvasElement[]) => {
    for (const el of els) {
      const n = document.createElement('div')
      n.setAttribute('data-el-id', el.id)
      n.style.top = el.y + 'px'
      if (el.type === 'text') n.textContent = el.text
      parent.appendChild(n)
      if (el.type === 'group') add(n, el.children)
    }
  }
  add(root, page.elements)
  inner.appendChild(root)
  frame.appendChild(inner)
  document.body.appendChild(frame)
  const timeline = buildTimeline(page, { width: 1440, height: 4000, seed: 's' })
  const sc = artboardScroll(
    frame,
    artboardPlayer(inner, { auto: [], clicks: [] }),
    timeline,
    scrollMath,
  )
  const node = (id: string) =>
    [...frame.querySelectorAll<HTMLElement>('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === id,
    )!
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  const extra = sc.fit(1)
  /** scroll to `y` (screen px): one frame later the module has followed */
  const to = (y: number) => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
    window.dispatchEvent(new Event('scroll'))
  }
  return { sc, root, node, to, extra }
}

afterEach(() => {
  document.body.innerHTML = ''
})
Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true })
window.requestAnimationFrame = (f: FrameRequestCallback) => (f(0), 0)
// jsdom's style declarations do not know the `translate` property browsers have
Object.defineProperty(CSSStyleDeclaration.prototype, 'translate', {
  get(this: { _translate?: string }) {
    return this._translate ?? ''
  },
  set(this: { _translate?: string }, v: string) {
    this._translate = v
  },
  configurable: true,
})

describe('the scroll module on a page', () => {
  it('a pin grows the page, places what is below lower and carries its section', () => {
    const page: Page = {
      ...createPage(),
      elements: [
        section('stage', 900, 900, { animation: fx('pin-scrub', { length: 2 }) }),
        createText({ id: 'after', y: 2000, text: 'After' }),
      ],
    }
    const { sc, root, node, to, extra } = mount(page)
    expect(extra).toBe(1800)
    expect(root.style.height).toBe('5800px')
    expect(sc.at(2000)).toBe(3800)
    // what follows the section comes with it while it is pinned (docs/spec/motion.md, 9.24)
    expect(node('after').style.top).toBe('2000px')
    to(1800)
    expect(node('stage').style.translate).toBe('0px 900px')
    expect(node('after').style.top).toBe('2900px')
    expect(sc.at(2000, 1800)).toBe(2900)
    to(9000)
    expect(node('stage').style.translate).toBe('0px 1800px')
    expect(node('after').style.top).toBe('3800px')
  })

  it('a pin carries nested elements below it in their groups', () => {
    const page: Page = {
      ...createPage(),
      elements: [
        section('stage', 900, 900, { animation: fx('pin-scrub', { length: 2 }) }),
        {
          ...section('column', 0, 4000),
          role: undefined,
          children: [createText({ id: 'deep', y: 2500, text: 'Deep' })],
        } as GroupElement,
      ],
    }
    const { node, to } = mount(page)
    to(9000)
    expect(node('column').style.top).toBe('0px')
    expect(node('deep').style.top).toBe('4300px')
  })

  it('a fixed backdrop sticks, a value counts and the page takes the section colour', () => {
    const page: Page = {
      ...createPage(),
      elements: [
        {
          ...createImage({ id: 'sky', y: 0, width: 1440, height: 900 }),
          animation: fx('fixed-backdrop'),
        },
        section('night', 1500, 1000, {
          animation: fx('scroll-theme', { color: '#102030' }),
          children: [
            {
              ...createText({ id: 'depth', y: 100, text: '1,000 m' }),
              animation: fx('scroll-value'),
            },
          ],
        }),
      ],
    }
    const { root, node, to } = mount(page)
    to(0)
    expect(node('sky').style.translate).toBe('')
    expect(node('depth').textContent).toBe('0 m')
    expect(root.style.background).toBe('rgb(255, 255, 255)')
    // the centre (1050 + 450) passes the section's top
    to(1050)
    expect(node('sky').style.translate).toBe('0px 1050px')
    expect(root.style.background).toBe('rgb(16, 32, 48)')
    // passage 0 at 600, 1 at 2500
    expect(node('depth').textContent).toBe('233 m')
    to(2500)
    expect(node('depth').textContent).toBe('1,000 m')
  })
})

describe('a scrubbed draw-on (docs/spec/motion.md, 9.21)', () => {
  it('the scroll module draws the stroke of a step that moves only its parts', () => {
    const made: { target: Element; keyframes: Keyframe[]; currentTime: number }[] = []
    Object.assign(Element.prototype, {
      animate(this: Element, keyframes: Keyframe[]) {
        const a = { target: this, keyframes, currentTime: 0, cancel() {}, pause() {}, play() {} }
        made.push(a)
        return a
      },
      getTotalLength: () => 1000,
    })
    try {
      const rule = {
        id: 'rule',
        type: 'line',
        x: 0,
        y: 1100,
        width: 1000,
        height: 10,
        rotation: 0,
        opacity: 1,
        stroke: '#000',
        strokeWidth: 4,
        animation: fx('scroll-scrub', { of: 'draw-on', from: 0, to: 1 }),
      } as unknown as CanvasElement
      const page = { ...createPage(), elements: [rule] }
      const frame = document.createElement('div')
      frame.innerHTML =
        '<div data-artboard-page style="height:4000px"><div data-el-id="rule"><svg><line x1="0" y1="5" x2="1000" y2="5"/></svg></div></div>'
      document.body.appendChild(frame)
      const timeline = buildTimeline(page, { width: 1440, height: 4000, seed: 's' })
      artboardScroll(frame, artboardPlayer(frame, { auto: [], clicks: [] }), timeline, scrollMath)
      const line = frame.querySelector('line')!
      const stroke = made.find((m) => m.target === line)!
      expect(stroke.keyframes[0]!.strokeDashoffset).toBeDefined()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
      delete (Element.prototype as { getTotalLength?: unknown }).getTotalLength
    }
  })

  it('a scrubbed draw-on of a shape dashes by its length on the page, not in its own box', () => {
    const made: { target: Element; keyframes: Keyframe[]; currentTime: number }[] = []
    Object.assign(Element.prototype, {
      animate(this: Element, keyframes: Keyframe[]) {
        const a = { target: this, keyframes, currentTime: 0, cancel() {}, pause() {}, play() {} }
        made.push(a)
        return a
      },
      // the path's length in its own 0-100 box (a non-scaling stroke draws it on the page)
      getTotalLength: () => 100,
    })
    try {
      const route = {
        id: 'route',
        type: 'shape',
        shapeId: 'rect',
        path: 'M0 0 L100 0',
        x: 0,
        y: 1100,
        width: 400,
        height: 10,
        rotation: 0,
        opacity: 1,
        fill: 'transparent',
        stroke: '#000',
        strokeWidth: 2,
        animation: fx('scroll-scrub', { of: 'draw-on', from: 0, to: 1 }),
      } as unknown as CanvasElement
      const page = { ...createPage(), elements: [route] }
      const frame = document.createElement('div')
      frame.innerHTML =
        '<div data-artboard-page style="height:4000px"><div data-el-id="route"><svg><path d="M0 0 L100 0"/></svg></div></div>'
      document.body.appendChild(frame)
      const timeline = buildTimeline(page, { width: 1440, height: 4000, seed: 's' })
      artboardScroll(frame, artboardPlayer(frame, { auto: [], clicks: [] }), timeline, scrollMath)
      const path = frame.querySelector('path')!
      const stroke = made.find((m) => m.target === path)!
      expect(stroke.keyframes[0]!.strokeDasharray).toBe('400 800')
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
      delete (Element.prototype as { getTotalLength?: unknown }).getTotalLength
    }
  })
})
