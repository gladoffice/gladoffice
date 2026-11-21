// SPDX-License-Identifier: Apache-2.0
// Chart focus (docs/spec/motion/build-batches.md, Chart focus): the hover state and the data
// keyframes of a chart, on its parts.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import { createPage } from '../utils/factory'
import type { CanvasElement, ChartType, ElementAnimation, Page } from '../types'
import { parseStops } from './effects/chart-focus'
import { artboardPlayer } from './player'
import { samplePage } from './sample'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'focus' }
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const focus = (type: ChartType, params: ElementAnimation['params'], duration = 2000) => ({
  ...createChart({ type }),
  id: 'c',
  animation: {
    effect: 'chart-focus' as const,
    duration,
    delay: 0,
    trigger: 'auto' as const,
    order: 0,
    params,
  },
})
const at = (el: CanvasElement, ms: number) => samplePage(page([el]), ms, CTX)
const opacity = (s: Map<string, { opacity?: number }>, key: string) => s.get(key)?.opacity ?? 1

describe('chart-focus', () => {
  it('chart-focus dims the other categories to 30 % and lights the pointed one', () => {
    const c = focus('column', { stops: '0:1' })
    const t = buildTimeline(page([c]), CTX)
    // the rest and the four categories, all the run long, listed once
    expect(t.auto.map((s) => [s.paragraph, s.delay, s.duration])).toEqual([
      [4, 0, 2000],
      [0, 0, 2000],
      [1, 0, 2000],
      [2, 0, 2000],
      [3, 0, 2000],
    ])
    const s = at(c, 600)
    expect(opacity(s, 'c#1')).toBe(1)
    for (const i of [0, 2, 3]) expect(opacity(s, `c#${i}`)).toBeCloseTo(0.3, 2)
    // it fades in from rest: halfway through its 150 ms
    expect(opacity(at(c, 75), 'c#0')).toBeCloseTo(0.65, 1)
    // never hides the chart's frame
    expect(s.get('c')).toBeUndefined()
  })

  it('chart-focus glides the focus between stops and the band slides with it', () => {
    const c = focus('column', { stops: '0:0 1000:3', glide: 450 })
    const t = buildTimeline(page([c]), CTX)
    // one band, on the rest
    const bands = t.auto.flatMap((s) => (s.parts ?? []).filter((p) => p.part === 'band'))
    expect(bands).toHaveLength(1)
    expect(t.auto.find((s) => s.parts?.some((p) => p.part === 'band'))!.paragraph).toBe(4)
    const band = (ms: number) => at(c, ms).get('c#4@band')!
    expect(band(500).opacity).toBe(1)
    // thinned keyframes: within 0.2 % of a slot
    expect(band(500).xp!).toBeCloseTo(0, 0)
    // mid-glide (550 to 1000 ms): halfway, between categories 1 and 2, both half lit
    const mid = band(775)
    expect(mid.xp!).toBeCloseTo(150, -1)
    const s = at(c, 775)
    expect(opacity(s, 'c#1')).toBeCloseTo(opacity(s, 'c#2'), 1)
    expect(opacity(s, 'c#1')).toBeGreaterThan(0.5)
    expect(opacity(s, 'c#0')).toBeCloseTo(0.3, 2)
    expect(band(1200).xp!).toBeCloseTo(300, 0)
    expect(opacity(at(c, 1200), 'c#3')).toBe(1)
    // bars: the band moves up from the bottom
    const b = focus('bar', { stops: '0:2' })
    expect(at(b, 500).get('c#4@band')!.yp).toBe(-200)
    // no band when asked for none
    expect(at(focus('column', { stops: '0:1', band: false }), 500).get('c#4@band')).toBeUndefined()
  })

  it('chart-focus engages a series: the others drop to 17 %, 50 % inside the pointed category', () => {
    const c = focus('column', { stops: '0:2/1' })
    const s = at(c, 600)
    expect(opacity(s, 'c#0@series-0')).toBeCloseTo(0.17, 2)
    expect(opacity(s, 'c#0@series-2')).toBeCloseTo(0.17, 2)
    expect(opacity(s, 'c#2@series-0')).toBeCloseTo(0.5, 2)
    expect(opacity(s, 'c#0@series-1')).toBe(1)
    expect(opacity(s, 'c#2@series-1')).toBe(1)
    // the series lights its whole series: no category dims
    for (const i of [0, 1, 2, 3]) expect(opacity(s, `c#${i}`)).toBe(1)
    // switching to another series cross-fades over 150 ms
    const sw = focus('column', { stops: '0:2/1 1000:2/0' })
    expect(opacity(at(sw, 1300), 'c#0@series-0')).toBe(1)
    expect(opacity(at(sw, 1300), 'c#0@series-1')).toBeCloseTo(0.17, 2)
    // without a series stop the series parts do not play
    const t = buildTimeline(page([focus('column', { stops: '0:1' })]), CTX)
    expect(t.auto.some((x) => x.parts?.some((p) => p.part.startsWith('series-')))).toBe(false)
  })

  it("chart-focus blends the line to another series' values", () => {
    const c = focus('line', { stops: '0:1~2', blend: 300 })
    const own = c.chart.series[0]!.values as number[]
    const other = c.chart.series[2]!.values as number[]
    const ys = (ms: number) => {
      const pts = at(c, ms).get('c#4@series-0')!.pts!
      // there and back in data space: the first four points are the categories
      return [0, 1, 2, 3].map((i) => {
        expect(pts[2 * i]).toBe(i)
        return pts[2 * i + 1]!
      })
    }
    expect(at(c, 0).get('c#4@series-0')!.pts!).toHaveLength(14)
    // halfway through the blend (eased in and out: half the way)
    ys(150).forEach((y, i) => expect(y).toBeCloseTo((own[i]! + other[i]!) / 2, 1))
    ys(600).forEach((y, i) => expect(y).toBeCloseTo(other[i]!, 2))
    // the moving line is not dimmed; its points fade while it shows other values
    expect(opacity(at(c, 600), 'c#4@series-0')).toBe(1)
    expect(opacity(at(c, 600), 'c#1@series-0')).toBeCloseTo(0, 2)
    // by the end it is back on its own values
    ys(1999).forEach((y, i) => expect(y).toBeCloseTo(own[i]!, 1))
    // a series with a gap cannot be shown: no line moves
    const gap = focus('line', { stops: '0:1~2' })
    gap.chart.series[2]!.values[1] = null
    expect(at(gap, 600).get('c#4@series-0')?.pts).toBeUndefined()
  })

  it('chart-focus lets go by the end of its run', () => {
    const c = focus('column', { stops: '0:1/2' }, 1000)
    const end = at(c, 999)
    for (const i of [0, 1, 2, 3]) expect(opacity(end, `c#${i}`)).toBeCloseTo(1, 2)
    expect(opacity(end, 'c#0@series-0')).toBeCloseTo(1, 2)
    expect(end.get('c#4@band')!.opacity).toBeCloseTo(0, 2)
    const t = buildTimeline(page([c]), CTX)
    for (const s of t.auto) {
      if (s.kf) expect(s.kf.at(-1)!.opacity).toBe(1)
      for (const p of s.parts ?? []) expect(p.kf.at(-1)!.opacity).toBe(p.part === 'band' ? 0 : 1)
    }
    // after the run: as drawn
    expect(opacity(at(c, 1100), 'c#0')).toBe(1)
  })

  it('chart-focus without stops points at each category in turn', () => {
    // four categories over 5 s: a fifth each, then it lets go
    const c = focus('column', {}, 5000)
    const lit = (ms: number) => [0, 1, 2, 3].filter((i) => opacity(at(c, ms), `c#${i}`) > 0.99)
    expect(lit(500)).toEqual([0])
    expect(lit(1500)).toEqual([1])
    expect(lit(3500)).toEqual([3])
    expect(lit(4600)).toEqual([0, 1, 2, 3])
    expect(parseStops('')).toEqual({ stops: [] })
  })

  it('chart-focus is the same for the same chart and stops', () => {
    const stops = '0:0 400:3/1~2 900:2 1500:-'
    const a = buildTimeline(page([focus('line', { stops })]), CTX)
    const b = buildTimeline(page([focus('line', { stops })]), CTX)
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
    expect(
      JSON.stringify(buildTimeline(page([focus('line', { stops })]), { ...CTX, seed: 'x' })),
    ).toBe(JSON.stringify(a))
    // and the stops read as written
    expect(parseStops('0:0, 400:3/1~2 900:-~1').stops).toEqual([
      { at: 0, cat: 0, series: null, line: null },
      { at: 400, cat: 3, series: 1, line: 2 },
      { at: 900, cat: null, series: null, line: 1 },
    ])
    expect(parseStops('0:1 500:x').bad).toBe('500:x')
    expect(parseStops('900:1 500:2').bad).toBe('500:2')
    expect(parseStops('0:-/1').bad).toBe('0:-/1')
  })

  it("the player plays chart-focus on the chart's parts as the sampler says", () => {
    const c = focus('column', { stops: '0:1 800:2/0' })
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="c"><svg><g data-para-index="4"><rect data-motion-part="band"/></g>' +
      [0, 1, 2, 3]
        .map(
          (i) =>
            `<g data-para-index="${i}"><rect data-motion-part="series-0"/><rect data-motion-part="series-1"/></g>`,
        )
        .join('') +
      '</svg></div>'
    const calls = new Map<Element, Keyframe[][]>()
    for (const n of root.querySelectorAll('*'))
      (n as HTMLElement).animate = ((k: Keyframe[]) => {
        calls.set(n, [...(calls.get(n) ?? []), k])
        return { pause() {}, cancel() {} } as Animation
      }) as never
    const p = artboardPlayer(root, buildTimeline(page([c]), CTX))
    p.reset()
    void p.playAuto()
    const last = (sel: string) => calls.get(root.querySelector(sel)!)!.at(-1)!
    const check = (
      sel: string,
      key: string,
      read: (k: Keyframe) => number,
      field: 'opacity' | 'xp',
    ) => {
      // within the run (after it, both are as drawn)
      for (const k of last(sel).filter((f) => (f.offset as number) < 1)) {
        const st = at(c, (k.offset as number) * 2000).get(key)
        expect(read(k), `${key} at ${k.offset}`).toBeCloseTo(
          st?.[field] ?? (field === 'xp' ? 0 : 1),
          2,
        )
      }
    }
    check('[data-para-index="0"]', 'c#0', (k) => Number(k.opacity), 'opacity')
    check(
      '[data-para-index="2"] [data-motion-part="series-1"]',
      'c#2@series-1',
      (k) => Number(k.opacity),
      'opacity',
    )
    check('[data-motion-part="band"]', 'c#4@band', (k) => parseFloat(String(k.translate)), 'xp')
    expect(String(last('[data-motion-part="band"]')[0]!.translate)).toMatch(/%/)
  })
})
