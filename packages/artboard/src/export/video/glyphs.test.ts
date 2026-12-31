// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A count up drawn from pictures of its glyphs (docs/spec/motion/effects.md, 2.1): the
// export's cost budget, counted, not timed.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPage, createText } from '../../utils/factory'
import { buildTimeline } from '../../animation/timeline'
import { countFrame } from '../../animation/countup'
import { glyphLayout } from './glyphs'
import type { Picture } from './draw'

/** each character 20 px wide on one line, from the root's left edge */
const CHAR = 20
let drawn = 0

beforeEach(() => {
  drawn = 0
  const rect = (x: number, w: number) =>
    ({ left: x, top: 0, right: x + w, bottom: 40, x, y: 0, width: w, height: 40 }) as DOMRect
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const before = document.createRange()
    before.setStart(document.body, 0)
    before.setEnd(this.startContainer, this.startOffset)
    return rect(before.toString().length * CHAR, this.toString().length * CHAR)
  }
  // a canvas that counts what is drawn on it
  ;(globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return new Proxy(
        {},
        {
          get: (_, key) => (key === 'drawImage' ? () => drawn++ : () => {}),
          set: () => true,
        },
      )
    }
    transferToImageBitmap() {
      return { width: this.width, height: this.height }
    }
  }
})
afterEach(() => {
  delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
  delete (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas
  document.body.innerHTML = ''
})

describe('count up glyphs', () => {
  it('a count up is captured at most once per grapheme and never per frame', async () => {
    // the repro: "41 230 km" counting for 3.2 s, 188 numbers (188 pictures before)
    const text = {
      ...createText({ id: 'km', text: '41 230 km' }),
      animation: {
        effect: 'count-up' as const,
        duration: 3182,
        delay: 0,
        trigger: 'auto' as const,
        order: 0,
      },
    }
    const step = buildTimeline({ ...createPage(), elements: [text] }).auto.find((s) => s.count)!
    expect(new Set(step.count!.frames).size).toBeGreaterThan(150)
    document.body.innerHTML = '<div data-el-id="km"><p>41 230 km</p></div>'
    const root = document.body
    root.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1920, height: 1080, right: 1920, bottom: 1080 }) as DOMRect
    const el = root.querySelector<HTMLElement>('[data-el-id]')!
    let captures = 0
    const picture = (): Picture => ({
      image: { width: 1920, height: 1080 } as unknown as CanvasImageSource,
      rect: { x: 0, y: 0, w: 1920, h: 1080 },
    })
    const layout = await glyphLayout(
      {
        root,
        width: 1920,
        scale: 1,
        show: () => {},
        capture: async () => (captures++, picture()),
      },
      el,
      step,
    )
    expect(layout).not.toBeNull()
    // the text without its glyphs, its graphemes in groups that never meet, and once for
    // each of the five digits it lacks (5 to 9)
    expect(captures).toBeLessThanOrEqual(10)
    const before = captures
    for (let local = 0; local < step.duration; local += 1000 / 30) {
      drawn = 0
      const p = await layout!(local)
      expect(p).not.toBeNull()
      // the text without its glyphs, then one piece per grapheme the frame shows
      const shown = countFrame(step.count!, local, step.duration).replace(/\s/g, '') + 'km'
      expect(drawn).toBe(1 + shown.length)
    }
    expect(captures).toBe(before)
    // the page is left as it was
    expect(el.innerHTML).toBe('<p>41 230 km</p>')
  })

  it("a sign or letter only another text of a count up's list has is captured from that text", async () => {
    const text = {
      ...createText({ id: 'v', text: '5 €' }),
      animation: {
        effect: 'count-up' as const,
        duration: 1000,
        delay: 0,
        trigger: 'auto' as const,
        order: 0,
        params: { kf: '["−12 €","−3 €","1K €"]' },
      },
    }
    const step = buildTimeline({ ...createPage(), elements: [text] }).auto.find((s) => s.count)!
    document.body.innerHTML = '<div data-el-id="v"><p>5 €</p></div>'
    const root = document.body
    root.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1920, height: 1080, right: 1920, bottom: 1080 }) as DOMRect
    const layout = await glyphLayout(
      {
        root,
        width: 1920,
        scale: 1,
        show: () => {},
        capture: async (): Promise<Picture> => ({
          image: { width: 1920, height: 1080 } as unknown as CanvasImageSource,
          rect: { x: 0, y: 0, w: 1920, h: 1080 },
        }),
      },
      root.querySelector<HTMLElement>('[data-el-id]')!,
      step,
    )
    for (const [local, glyphs] of [
      [0, 4],
      [600, 3],
      [1000, 2],
    ] as const) {
      drawn = 0
      expect(await layout!(local)).not.toBeNull()
      expect(drawn).toBe(1 + glyphs)
    }
  })

  it("a digit only another text of a count up's list has is captured from that text", async () => {
    const step = buildTimeline({
      ...createPage(),
      elements: [
        {
          ...createText({ id: 'v', text: 'Total' }),
          animation: {
            effect: 'count-up' as const,
            duration: 1000,
            delay: 0,
            trigger: 'auto' as const,
            order: 0,
            params: { kf: '["Q1","Q2"]' },
          },
        },
      ],
    }).auto.find((s) => s.count)!
    document.body.innerHTML = '<div data-el-id="v"><p>Total</p></div>'
    const root = document.body
    root.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1920, height: 1080, right: 1920, bottom: 1080 }) as DOMRect
    const layout = await glyphLayout(
      {
        root,
        width: 1920,
        scale: 1,
        show: () => {},
        capture: async (): Promise<Picture> => ({
          image: { width: 1920, height: 1080 } as unknown as CanvasImageSource,
          rect: { x: 0, y: 0, w: 1920, h: 1080 },
        }),
      },
      root.querySelector<HTMLElement>('[data-el-id]')!,
      step,
    )
    drawn = 0
    await layout!(600)
    expect(drawn).toBe(1 + 2)
  })
})
