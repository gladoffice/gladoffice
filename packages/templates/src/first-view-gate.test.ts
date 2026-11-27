// SPDX-License-Identifier: MIT
// The template validator's first-view gate and the fit (docs/spec/motion/camera-and-web.md,
// 6.1, First view): a website's first-view entrances end within 1.5 s and last at least 300 ms.
import { describe, expect, it } from 'vitest'
import {
  FIRST_VIEW_MS,
  MIN_ENTRANCE_MS,
  firstViewEntrances,
  firstViewGate,
} from '../scripts/first-view-gate.mjs'
import { fitPage } from '../tools/first-view-fit.mjs'
import { setScalarsAt } from '../tools/lib/json-text-edit.mjs'

const animation = (duration: number, over: Record<string, unknown> = {}) => ({
  effect: 'fade',
  duration,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const shape = (id: string, y: number, animations: Record<string, unknown>[]) => {
  const [first, ...rest] = animations
  return {
    id,
    type: 'shape',
    shapeId: 'rect',
    x: 100,
    y,
    width: 400,
    height: 100,
    rotation: 0,
    opacity: 1,
    fill: '#336699',
    strokeWidth: 0,
    animation: first,
    ...(rest.length ? { animations: rest } : {}),
  }
}

/** a one-page website of 1440 x 3000 whose first view is the top 900 px */
const website = (elements: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'website-first-view-test',
  category: 'website',
  width: 1440,
  height: 900,
  pages: [{ id: 'home', name: 'Home', background: '#ffffff', height: 3000, elements }],
  ...over,
})

const fails = (t: unknown) => firstViewGate([t]).errors

describe('first-view gate', () => {
  it('a website template whose first-view entrances end after 1.5 s fails the validator', () => {
    const slow = website([shape('title', 100, [animation(2000)])])
    expect(firstViewEntrances(slow)).toMatchObject([{ page: 1, count: 1, end: 2000 }])
    expect(fails(slow)).toEqual([expect.stringMatching(/end at 2000 ms, after 1500 ms/)])
    expect(fails(website([shape('title', 100, [animation(FIRST_VIEW_MS)])]))).toEqual([])
  })

  it('a first-view entrance shorter than 300 ms fails the validator', () => {
    expect(fails(website([shape('title', 100, [animation(MIN_ENTRANCE_MS - 1)])]))).toEqual([
      expect.stringMatching(/lasts 299 ms, under 300 ms/),
    ])
    expect(fails(website([shape('title', 100, [animation(MIN_ENTRANCE_MS)])]))).toEqual([])
  })

  it('entrances below the first view are not limited', () => {
    const below = website([
      shape('title', 100, [animation(600)]),
      shape('story', 1500, [animation(5000)]),
      shape('foot', 2500, [animation(100)]),
    ])
    expect(fails(below)).toEqual([])
    expect(firstViewEntrances(below)).toMatchObject([{ count: 1, end: 600 }])
  })

  it('loops and hovers do not count as entrances', () => {
    const loops = website([
      shape('title', 100, [
        animation(600),
        animation(4000, { effect: 'breeze', trigger: 'loop', order: 1 }),
        animation(100, { effect: 'hover-lift', trigger: 'hover', order: 2 }),
      ]),
    ])
    expect(fails(loops)).toEqual([])
    expect(firstViewEntrances(loops)).toMatchObject([{ end: 600, shortest: 600 }])
  })

  it('only website templates are checked', () => {
    expect(fails(website([shape('t', 100, [animation(5000)])], { category: 'poster' }))).toEqual([])
    expect(firstViewGate([website([], { category: 'poster' })]).checked).toBe(0)
  })
})

describe('first-view fit', () => {
  const fitted = (t: ReturnType<typeof website>) => {
    const text = JSON.stringify(t, null, 2)
    const doc = JSON.parse(text)
    const edits = fitPage(doc, 0).edits
    return { edits, doc: JSON.parse(setScalarsAt(text, edits)), before: t }
  }

  it('the fit brings a slow first view within 1.5 s and leaves the rest as it was', () => {
    const slow = website([
      shape('title', 100, [animation(2400, { effect: 'scale-in' })]),
      shape('lead', 300, [animation(600, { order: 1, delay: 200 })]),
      shape('story', 1500, [animation(5000, { order: 2 })]),
    ])
    const { edits, doc } = fitted(slow)
    expect(fails(doc)).toEqual([])
    // only the entrance that was too long by itself changed, its effect stays
    expect(edits.map((e) => e.path.join('.'))).toEqual(['pages.0.elements.0.animation.duration'])
    expect(doc.pages[0].elements[0].animation).toMatchObject({
      effect: 'scale-in',
      duration: FIRST_VIEW_MS,
    })
    expect(doc.pages[0].elements[1]).toEqual(slow.pages[0].elements[1])
    expect(doc.pages[0].elements[2]).toEqual(slow.pages[0].elements[2])
  })

  it('the fit shortens the stagger before any duration', () => {
    // one element plays two entrances, the second 1.4 s after the first starts: 600 + 1400
    const late = website([
      shape('title', 100, [
        animation(600),
        animation(600, { effect: 'rise', order: 1, delay: 1400 }),
      ]),
    ])
    expect(firstViewEntrances(late)).toMatchObject([{ end: 2000 }])
    const { edits, doc } = fitted(late)
    expect(fails(doc)).toEqual([])
    expect(edits.every((e) => e.path.at(-1) === 'delay')).toBe(true)
    expect(doc.pages[0].elements[0].animation.duration).toBe(600)
    expect(doc.pages[0].elements[0].animations[0].duration).toBe(600)
  })

  it('the fit raises an entrance under 300 ms to 300 ms and a page that fits stays as it is', () => {
    const quick = website([shape('title', 100, [animation(120)])])
    const { edits, doc } = fitted(quick)
    expect(fails(doc)).toEqual([])
    expect(edits).toEqual([
      { path: ['pages', 0, 'elements', 0, 'animation', 'duration'], value: 300 },
    ])
    const fine = website([shape('title', 100, [animation(900)])])
    expect(fitted(fine).edits).toEqual([])
  })

  it('setScalarsAt replaces many values at once and keeps every other byte', () => {
    const text = '{"a": [1,  2, {"b": 3}],\n "c": {"d": 4}}'
    expect(
      setScalarsAt(text, [
        { path: ['c', 'd'], value: 40 },
        { path: ['a', 2, 'b'], value: 30 },
        { path: ['a', 0], value: 10 },
      ]),
    ).toBe('{"a": [10,  2, {"b": 30}],\n "c": {"d": 40}}')
  })
})
