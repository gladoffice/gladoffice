// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import {
  addStripItem,
  docHoldsFlyThrough,
  pruneFlyThrough,
  removeStripItem,
  setFlyThrough,
  setFlyThroughStop,
  setStripItem,
  flyThroughOf,
  flyThroughStops,
} from './edit'

const page = (id: string, extra: Partial<Page> = {}): Page =>
  ({ id, background: { type: 'solid', color: '#ffffff' }, elements: [], ...extra }) as Page
const deck = (): ArtboardDocument =>
  ({
    kind: 'deck',
    width: 1920,
    height: 1080,
    pages: [page('a'), page('b', { hidden: true }), page('c')],
  }) as unknown as ArtboardDocument
const section = (id: string, y: number) =>
  ({
    id,
    type: 'group',
    role: 'section',
    y,
    x: 0,
    width: 10,
    height: 10,
    children: [],
  }) as unknown as CanvasElement

describe('fly-through edits', () => {
  it("a deck's stops are its shown slides and a website page's its sections from the top", () => {
    expect(flyThroughStops(deck()).map((s) => s.id)).toEqual(['a', 'c'])
    const site = {
      kind: 'site',
      width: 1440,
      height: 900,
      pages: [page('home', { elements: [section('s2', 900), section('s1', 0)] })],
    } as unknown as ArtboardDocument
    expect(flyThroughStops(site, { page: 'home' }).map((s) => s.id)).toEqual(['s1', 's2'])
    setFlyThrough(site, { kind: 'road', theme: 'neon' }, { page: 'home' })
    expect(flyThroughOf(site, { page: 'home' })?.kind).toBe('road')
    expect(flyThroughOf(site)).toBeUndefined()
  })

  it("a video's fly-through is its document's and its scenes are the stops", () => {
    const video = { ...deck(), kind: 'video' } as ArtboardDocument
    expect(docHoldsFlyThrough(video)).toBe(true)
    expect(docHoldsFlyThrough(deck())).toBe(true)
    expect(docHoldsFlyThrough({ ...deck(), kind: 'design' } as ArtboardDocument)).toBe(false)
    expect(docHoldsFlyThrough({ ...deck(), kind: 'site' } as ArtboardDocument)).toBe(false)
    expect(flyThroughStops(video).map((s) => s.id)).toEqual(['a', 'c'])
    setFlyThrough(video, { kind: 'strip', theme: 'meadow' })
    expect(flyThroughOf(video)?.kind).toBe('strip')
    setFlyThroughStop(video, 'c', { duration: 900 })
    expect(video.flyThrough?.stops?.c).toEqual({ duration: 900 })
    // a design holds none, whatever its document says
    const design = { ...deck(), kind: 'design', flyThrough: { kind: 'road', theme: 'neon' } }
    expect(flyThroughOf(design as ArtboardDocument)).toBeUndefined()
  })

  it('stops and items are set, cleared and pruned with their stop', () => {
    const doc = deck()
    setFlyThrough(doc, { kind: 'strip', theme: 'meadow' })
    setFlyThroughStop(doc, 'c', { gap: 800, duration: 2000 })
    setFlyThroughStop(doc, 'c', { duration: null })
    expect(doc.flyThrough?.stops?.c).toEqual({ gap: 800 })
    expect(addStripItem(doc, { id: 'i1', stop: 'c', dx: 100, role: 'coin' })).toBe(true)
    expect(addStripItem(doc, { id: 'i2', stop: 'gone', dx: 0, role: 'block' })).toBe(true)
    expect(setStripItem(doc, 'i1', { dx: 300, y: 50 })).toBe(true)
    expect(removeStripItem(doc, 'nope')).toBe(false)
    setFlyThroughStop(doc, 'gone', { gap: 1 })
    pruneFlyThrough(doc.flyThrough!, flyThroughStops(doc))
    expect(Object.keys(doc.flyThrough!.stops!)).toEqual(['c'])
    expect(doc.flyThrough!.kind === 'strip' && doc.flyThrough!.items).toEqual([
      { id: 'i1', stop: 'c', dx: 300, role: 'coin', y: 50 },
    ])
    setFlyThrough(doc, null)
    expect(doc.flyThrough).toBeUndefined()
  })
})

it('pruneFlyThrough drops stray boards on any kind', () => {
  const doc = deck()
  setFlyThrough(doc, {
    kind: 'road',
    theme: 'night',
    slides: 'flat',
    boards: { a: { x: 10, y: 20 }, gone: { x: 30, y: 40 } },
  })
  pruneFlyThrough(doc.flyThrough!, flyThroughStops(doc))
  expect(doc.flyThrough?.boards).toEqual({ a: { x: 10, y: 20 } })
})
