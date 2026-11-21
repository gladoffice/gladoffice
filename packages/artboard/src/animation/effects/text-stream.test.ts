// SPDX-License-Identifier: Apache-2.0
// Text stream (docs/spec/motion.md, 9.37): bursts, the blur-in, the pacing and the head dot.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { applyDesignOps } from '../../agent/design-ops'
import { artboardPieces, type PieceStep } from '../pieces'
import { seedOf } from '../random'
import { reduceTimeline } from '../reduce'
import { samplePage } from '../sample'
import { segmentText } from '../segment'
import { buildTimeline } from '../timeline'
import { GAP, STREAM_IN, streamTimes } from './text-stream'

const CTX = { width: 1920, height: 1080, seed: 'stream' }
const ANSWER =
  'Next Thursday (11 March) is the freest. Only a stand-up at 9, everything after 10 is free.'

const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'text-stream',
  duration: 4000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

function page(text: string, over: Partial<ElementAnimation> = {}): Page {
  return {
    ...createPage(),
    elements: [Object.assign(createText({ text }), { id: 't', animation: anim(over) })],
  }
}

/** the bursts: each distinct start with how many graphemes show then */
function bursts(times: number[]): [number, number][] {
  const out: [number, number][] = []
  for (const t of times)
    if (out.length && out[out.length - 1]![0] === t) out[out.length - 1]![1]++
    else out.push([t, 1])
  return out
}

describe('text stream', () => {
  it('bursts hold 1-4 graphemes', () => {
    const sizes = bursts(streamTimes(ANSWER, 7, 100)).map(([, n]) => n)
    expect(Math.min(...sizes)).toBe(1)
    expect(Math.max(...sizes)).toBe(4)
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(
      segmentText(ANSWER, 'grapheme').filter((s) => s.w >= 0).length,
    )
  })

  it('bursts come 40-85 ms apart and a line break pauses', () => {
    const starts = bursts(streamTimes('One two three four\nfive six seven', 3, 100)).map(([t]) => t)
    const gaps = starts.slice(1).map((t, i) => t - starts[i]!)
    const paused = gaps.filter((g) => g > GAP[1])
    expect(paused).toHaveLength(1)
    expect(paused[0]).toBeGreaterThanOrEqual(GAP[0] + 100)
    expect(paused[0]).toBeLessThanOrEqual(GAP[1] + 100)
    for (const g of gaps.filter((g) => g <= GAP[1])) expect(g).toBeGreaterThanOrEqual(GAP[0])
    // the burst after the break starts with "five"
    const times = streamTimes('One two three four\nfive six seven', 3, 100)
    const five = 'Onetwothreefour'.length
    expect(times[five]).toBeGreaterThan(times[five - 1]!)
  })

  it('a grapheme is half in focus 70 ms into its burst', () => {
    const p = page(ANSWER)
    const step = buildTimeline(p, CTX).auto[0]!
    expect(step.seg).toMatchObject({ by: 'grapheme' })
    const times = streamTimes(ANSWER, seedOf(CTX.seed, 't', 0), 100)
    const i = 20
    const s = samplePage(p, times[i]! + STREAM_IN / 2, CTX).get('t')!.segments![i]!
    expect(s.blur!).toBeGreaterThan(0.1)
    expect(s.blur!).toBeLessThan(1.5)
    expect(s.opacity!).toBeGreaterThan(0.5)
    expect(s.opacity!).toBeLessThan(0.95)
    const before = samplePage(p, times[i]! - 1, CTX).get('t')!.segments![i]!
    expect([before.opacity, before.blur]).toEqual([0, 3])
    const after = samplePage(p, times[i]! + STREAM_IN + 1, CTX).get('t')!.segments![i]!
    expect([after.opacity, after.blur]).toEqual([1, 0])
  })

  it('a long text is paced to end with the step', () => {
    const p = page(ANSWER.repeat(3), { duration: 1000 })
    const end = samplePage(p, 999, CTX).get('t')!.segments!
    expect(end.every((s) => s.opacity! > 0.98 && s.blur! < 0.05)).toBe(true)
    const mid = samplePage(p, 500, CTX).get('t')!.segments!
    expect(mid.some((s) => s.opacity === 0)).toBe(true)
  })

  it('the same seed streams the same', () => {
    expect(streamTimes(ANSWER, 11, 100)).toEqual(streamTimes(ANSWER, 11, 100))
    expect(streamTimes(ANSWER, 11, 100)).not.toEqual(streamTimes(ANSWER, 12, 100))
    expect(buildTimeline(page(ANSWER), CTX).auto[0]!.seg).toEqual(
      buildTimeline(page(ANSWER), CTX).auto[0]!.seg,
    )
  })

  it('reduced motion fades it in as the typewriter', () => {
    const reduced = (effect: ElementAnimation['effect']) => {
      const s = reduceTimeline(buildTimeline(page('Hello there', { effect }), CTX), 'reduced')
        .auto[0]!
      return { seg: s.seg, kf: s.kf }
    }
    expect(reduced('text-stream')).toEqual(reduced('typewriter'))
  })

  it('addAnimation takes text-stream for a text box only', () => {
    const doc: ArtboardDocument = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [
      Object.assign(createText({ text: 'Hi' }), { id: 'tx' }),
      Object.assign(createShape({}), { id: 'sh' }),
    ]
    const ok = applyDesignOps(doc, [
      { op: 'addAnimation', id: 'tx', effect: 'text-stream', params: { color: '#ffb04a' } },
    ])
    expect(ok).not.toHaveProperty('failure')
    const no = applyDesignOps(doc, [{ op: 'addAnimation', id: 'sh', effect: 'text-stream' }])
    expect(no).toHaveProperty('failure')
  })
})

describe('the text stream dot', () => {
  let animations: { el: Element; keyframes: Keyframe[] }[] = []
  beforeEach(() => {
    animations = []
    Object.assign(HTMLElement.prototype, {
      animate(this: Element, keyframes: Keyframe[]) {
        animations.push({ el: this, keyframes })
        return { cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }
      },
    })
  })
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate
  })
  const host = {
    css: (f: { o: number; opacity?: number }, ease: string) =>
      ({
        offset: f.o,
        easing: ease,
        ...(f.opacity !== undefined ? { opacity: f.opacity } : {}),
      }) as Keyframe,
    paused: () => false,
  }

  it('the dot rides after the last grapheme shown and fades when the text is in', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t">Only a stand-up</div>'
    const el = root.firstElementChild as HTMLElement
    const p = page('Only a stand-up', { params: { color: '#ffb04a', size: 8 } })
    const step = buildTimeline(p, CTX).auto[0]!
    const dot = step.seg!.dot!
    expect(dot).toMatchObject({ c: '#ffb04a', s: 8 })
    const pieces = artboardPieces(host, null, segmentText)
    pieces.mount(el, { ...step, duration: 4000 } as PieceStep, 0)
    const span = [...el.querySelectorAll('span')].find((s) => s.style.borderRadius === '50%')!
    expect(span.style.width).toBe('8px')
    const [moves, fade] = animations.filter((a) => a.el === span).map((a) => a.keyframes)
    // one place for each grapheme, from the moment it shows
    const offsets = moves!.map((k) => k.offset).filter((o) => o !== 0 && o !== 1)
    expect(offsets).toEqual(dot.t.filter((o) => o !== 0 && o !== 1))
    // hidden before the first grapheme, shown until the text is in, then gone
    expect(fade![0]).toMatchObject({ offset: 0, opacity: 0 })
    expect(fade!.find((k) => k.offset === dot.end)).toMatchObject({ opacity: 1 })
    expect(fade!.find((k) => k.offset === dot.out)).toMatchObject({ opacity: 0 })
    pieces.restore(el)
    expect(el.querySelector('span')).toBeNull()
  })
})
