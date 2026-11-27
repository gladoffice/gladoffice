// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import {
  addStripItem,
  docStaged,
  pruneStage,
  removeStripItem,
  setStage,
  setStageStop,
  setStripItem,
  stageOf,
  stageStops,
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

describe('stage edits', () => {
  it("a deck's stops are its shown slides and a website page's its sections from the top", () => {
    expect(stageStops(deck()).map((s) => s.id)).toEqual(['a', 'c'])
    const site = {
      kind: 'site',
      width: 1440,
      height: 900,
      pages: [page('home', { elements: [section('s2', 900), section('s1', 0)] })],
    } as unknown as ArtboardDocument
    expect(stageStops(site, { page: 'home' }).map((s) => s.id)).toEqual(['s1', 's2'])
    setStage(site, { kind: 'road', theme: 'neon' }, { page: 'home' })
    expect(stageOf(site, { page: 'home' })?.kind).toBe('road')
    expect(stageOf(site)).toBeUndefined()
  })

  it("a video's stage is its document's and its scenes are the stops", () => {
    const video = { ...deck(), kind: 'video' } as ArtboardDocument
    expect(docStaged(video)).toBe(true)
    expect(docStaged(deck())).toBe(true)
    expect(docStaged({ ...deck(), kind: 'design' } as ArtboardDocument)).toBe(false)
    expect(docStaged({ ...deck(), kind: 'site' } as ArtboardDocument)).toBe(false)
    expect(stageStops(video).map((s) => s.id)).toEqual(['a', 'c'])
    setStage(video, { kind: 'strip', theme: 'meadow' })
    expect(stageOf(video)?.kind).toBe('strip')
    setStageStop(video, 'c', { duration: 900 })
    expect(video.stage?.stops?.c).toEqual({ duration: 900 })
    // a design holds none, whatever its document says
    const design = { ...deck(), kind: 'design', stage: { kind: 'road', theme: 'neon' } }
    expect(stageOf(design as ArtboardDocument)).toBeUndefined()
  })

  it('stops and items are set, cleared and pruned with their stop', () => {
    const doc = deck()
    setStage(doc, { kind: 'strip', theme: 'meadow' })
    setStageStop(doc, 'c', { gap: 800, duration: 2000 })
    setStageStop(doc, 'c', { duration: null })
    expect(doc.stage?.stops?.c).toEqual({ gap: 800 })
    expect(addStripItem(doc, { id: 'i1', stop: 'c', dx: 100, role: 'coin' })).toBe(true)
    expect(addStripItem(doc, { id: 'i2', stop: 'gone', dx: 0, role: 'block' })).toBe(true)
    expect(setStripItem(doc, 'i1', { dx: 300, y: 50 })).toBe(true)
    expect(removeStripItem(doc, 'nope')).toBe(false)
    setStageStop(doc, 'gone', { gap: 1 })
    pruneStage(doc.stage!, stageStops(doc))
    expect(Object.keys(doc.stage!.stops!)).toEqual(['c'])
    expect(doc.stage!.kind === 'strip' && doc.stage!.items).toEqual([
      { id: 'i1', stop: 'c', dx: 300, role: 'coin', y: 50 },
    ])
    setStage(doc, null)
    expect(doc.stage).toBeUndefined()
  })
})
