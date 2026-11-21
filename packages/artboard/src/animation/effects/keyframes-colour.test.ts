// SPDX-License-Identifier: Apache-2.0
// Colour keyframes (docs/spec/motion/custom-motion-extras.md, 12.9).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../../types'
import { createLine, createPage, createShape, createText } from '../../utils/factory'
import { buildTimeline } from '../timeline'
import { samplePage, sampleTimeline } from '../sample'
import { cleanKeyframes, keyframesAt, keyframesParam, type Keyframe } from './keyframes'
import { cssColour, fromLab, toLab } from './keyframes-colour'

const CTX = { width: 1920, height: 1080, seed: 'colour' }
const anim = (list: Keyframe[], over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'keyframes',
  duration: 200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  params: { kf: keyframesParam(list) },
  ...over,
})
const TOGGLE: Keyframe[] = [
  { offset: 0, fillColor: '#3a3f4c' },
  { offset: 1, fillColor: '#ffb04a' },
]
const page = (el: CanvasElement): Page => ({ ...createPage(), elements: [el] })
const knob = (over: Partial<CanvasElement> = {}) =>
  ({
    ...createShape({ shapeId: 'ellipse', x: 0, y: 0, width: 80, height: 80 }),
    id: 'knob',
    fill: '#3a3f4c',
    stroke: '#101010',
    strokeWidth: 2,
    animations: [anim(TOGGLE)],
    ...over,
  }) as CanvasElement
const hex = (c: number[], i = 0) =>
  '#' +
  c
    .slice(i, i + 3)
    .map((v) => Math.round(v).toString(16).padStart(2, '0'))
    .join('')

describe('colour keyframes', () => {
  it('the parser keeps hex colours and drops the rest', () => {
    const list = cleanKeyframes([
      { offset: 0, fillColor: '#abc', strokeColor: '#11223344', stopColors: ['#000', '#fff'] },
      { offset: 0.5, fillColor: 'red', strokeColor: 'url(#x)', stopColors: ['#000'] },
      { offset: 1, fillColor: '#12345', stopColors: ['#111111', '#222222'] },
    ])
    expect(list[0]).toEqual({
      offset: 0,
      fillColor: '#abc',
      strokeColor: '#11223344',
      stopColors: ['#000', '#fff'],
    })
    // a named colour, a url, a stop list of another length, a five-digit hex: dropped
    expect(list[1]).toEqual({ offset: 0.5 })
    expect(list[2]).toEqual({ offset: 1, stopColors: ['#111111', '#222222'] })
  })

  it('colours mix in OKLab (#3a3f4c to #ffb04a at the midpoint)', () => {
    const mid = keyframesAt(cleanKeyframes(TOGGLE), 0.5).fc!
    const a = toLab('#3a3f4c')
    const b = toLab('#ffb04a')
    const want = fromLab(a.map((v, i) => (v + b[i]!) / 2))
    expect(mid).toEqual(want)
    expect(hex(mid)).toBe('#987756')
    // not the sRGB average, which is darker and duller
    expect(hex(mid)).not.toBe('#9c774b')
    expect(keyframesAt(cleanKeyframes(TOGGLE), 0).fc).toEqual([58, 63, 76, 1])
    expect(keyframesAt(cleanKeyframes(TOGGLE), 1).fc).toEqual([255, 176, 74, 1])
    expect(cssColour([255, 176, 74, 0.5])).toBe('rgba(255,176,74,0.5)')
  })

  it('a colour holds its nearest keyframe before the first and after the last', () => {
    const list = cleanKeyframes([
      { offset: 0.25, strokeColor: '#ff0000' },
      { offset: 0.75, strokeColor: '#0000ff80' },
    ])
    expect(keyframesAt(list, 0).sc).toEqual([255, 0, 0, 1])
    expect(keyframesAt(list, 1).sc).toEqual([0, 0, 255, 0.502])
    expect(keyframesAt(list, 0.5).sc![3]).toBeCloseTo(0.751, 3)
  })

  it('stopColors mix per stop', () => {
    const list = cleanKeyframes([
      { offset: 0, stopColors: ['#000000', '#ffffff'] },
      { offset: 1, stopColors: ['#ffffff', '#000000'] },
    ])
    const g = keyframesAt(list, 0.5).gc!
    expect(g).toHaveLength(8)
    expect(hex(g, 0)).toBe(hex(g, 4))
    expect(keyframesAt(list, 0).gc).toEqual([0, 0, 0, 1, 255, 255, 255, 1])
  })

  it('colour keyframes are deterministic', () => {
    const a = samplePage(page(knob()), 120, CTX).get('knob')!
    const b = samplePage(page(knob()), 120, CTX).get('knob')!
    expect(a.fc).toEqual(b.fc)
    expect(JSON.stringify(buildTimeline(page(knob()), CTX))).toBe(
      JSON.stringify(buildTimeline(page(knob()), CTX)),
    )
  })

  it("the compiled step carries the element's own colours", () => {
    const shape = buildTimeline(
      page(
        knob({
          animations: [
            anim([
              { offset: 0, fillColor: '#3a3f4c', strokeColor: '#000' },
              { offset: 1, fillColor: '#ffb04a', strokeColor: '#fff' },
            ]),
          ],
        }),
      ),
      CTX,
    ).auto[0]!
    expect(shape.paint).toEqual({ fill: '#3a3f4c', stroke: '#101010' })
    const text = buildTimeline(
      page({
        ...createText({ id: 't', text: 'Hi', color: '#222222' }),
        animations: [anim(TOGGLE)],
      } as CanvasElement),
      CTX,
    ).auto[0]!
    expect(text.paint).toEqual({ fill: '#222222', text: true })
    const line = buildTimeline(
      page({
        ...createLine({ x: 0, y: 0, width: 100, height: 0 }),
        id: 'l',
        animations: [anim([{ offset: 1, strokeColor: '#ff0000' }])],
      } as CanvasElement),
      CTX,
    ).auto[0]!
    expect(line.paint).toEqual({ stroke: line.paint!.stroke, line: true })
    expect(line.kf!.at(-1)!.sc).toEqual([255, 0, 0, 1])
    const grad = buildTimeline(
      page(
        knob({
          fill: {
            type: 'linear',
            angle: 90,
            stops: [
              { color: '#000000', offset: 0 },
              { color: '#ffffff', offset: 1 },
            ],
          },
          animations: [anim([{ offset: 1, stopColors: ['#ff0000', '#00ff00'] }])],
        }),
      ),
      CTX,
    ).auto[0]!
    expect(grad.paint).toEqual({ stops: 2 })
    expect(grad.kf!.at(-1)!.gc).toEqual([255, 0, 0, 1, 0, 255, 0, 1])
  })

  it('fields the element cannot paint are dropped', () => {
    // a line has no fill, a gradient fill no solid colour, a list of three stops not two
    const line = buildTimeline(
      page({
        ...createLine({ x: 0, y: 0, width: 100, height: 0 }),
        id: 'l',
        animations: [anim(TOGGLE)],
      } as CanvasElement),
      CTX,
    ).auto[0]!
    expect(line.paint).toBeUndefined()
    expect(line.kf?.some((f) => f.fc) ?? false).toBe(false)
    const grad = buildTimeline(
      page(
        knob({
          fill: {
            type: 'linear',
            angle: 0,
            stops: [
              { color: '#000000', offset: 0 },
              { color: '#ffffff', offset: 1 },
            ],
          },
          animations: [anim([...TOGGLE, { offset: 1, stopColors: ['#000', '#111', '#222'] }])],
        }),
      ),
      CTX,
    ).auto[0]!
    expect(grad.paint).toBeUndefined()
    expect(grad.kf?.some((f) => f.fc || f.gc) ?? false).toBe(false)
  })

  it('the sampler gives the colour at a moment', () => {
    const t = buildTimeline(page(knob()), CTX)
    expect(hex(sampleTimeline(t, 0).get('knob')!.fc!)).toBe('#3a3f4c')
    expect(hex(sampleTimeline(t, 100).get('knob')!.fc!)).toBe('#987756')
    expect(hex(sampleTimeline(t, 200).get('knob')!.fc!)).toBe('#ffb04a')
    // the step holds its last frame
    expect(hex(sampleTimeline(t, 5000).get('knob')!.fc!)).toBe('#ffb04a')
  })

  it("the static state draws the element's own colours", () => {
    const st = sampleTimeline(buildTimeline(page(knob()), CTX), 100, { final: true }).get('knob')
    expect(st?.fc).toBeUndefined()
  })
})
