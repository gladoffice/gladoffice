// SPDX-License-Identifier: Apache-2.0
// Batch variety (docs/spec/motion/checker.md, Batch variety): fingerprints and pairs.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { createImage, createShape } from '../utils/factory'
import { batchVariety, fingerprint } from './motion-variety'

const W = 1920
const H = 1080

const kf = (frames: Record<string, unknown>[], at: number, duration: number): ElementAnimation => ({
  effect: 'keyframes',
  duration,
  delay: 0,
  trigger: 'auto',
  order: 0,
  at,
  params: { kf: JSON.stringify(frames) },
})

const plate = (
  id: string,
  animations: ElementAnimation[] = [],
  time?: { start?: number; end?: number },
) =>
  ({
    ...createImage({
      id,
      src: `asset:${id}.webp`,
      x: 0,
      y: 0,
      width: W,
      height: H,
      naturalAspect: W / H,
      animations,
    }),
    ...(time ? { time } : {}),
  }) as CanvasElement

const flyer = (id: string, at: number) =>
  createShape({
    id,
    x: 100,
    y: 400,
    width: 200,
    height: 200,
    fill: '#336699',
    animations: [
      kf(
        [
          { offset: 0, x: 0 },
          { offset: 1, x: 900 },
        ],
        at,
        1200,
      ),
    ],
  })

const dive = (at: number) =>
  kf(
    [
      { offset: 0, scale: 1, ease: 'leave' },
      { offset: 1, scale: 4 },
    ],
    at,
    700,
  )

type Scene = { advanceAfter: number; elements: CanvasElement[]; transition?: Page['transition'] }
const doc = (scenes: Scene[]) => ({
  width: W,
  height: H,
  pages: scenes.map((s, i) => ({ id: `p${i}`, background: '#ffffff', ...s })) as Page[],
})

/** a film: a hold with a flyer, a dive, a wipe, a long end */
const filmA = () =>
  doc([
    { advanceAfter: 3000, elements: [plate('a1'), flyer('f', 500)] },
    { advanceAfter: 2000, elements: [plate('a2', [dive(1200)])] },
    { advanceAfter: 5000, transition: { effect: 'wipe', duration: 400 }, elements: [plate('a3')] },
  ])

/** another: short shots, a whip-pan, an iris, no actor */
const filmB = () =>
  doc([
    { advanceAfter: 1000, elements: [plate('b1')] },
    {
      advanceAfter: 1200,
      transition: { effect: 'whip-pan', duration: 300 },
      elements: [plate('b2')],
    },
    { advanceAfter: 1100, elements: [plate('b3')] },
    {
      advanceAfter: 6000,
      transition: { effect: 'circle', duration: 600 },
      elements: [plate('b4')],
    },
  ])

describe('batch variety', () => {
  it('the same shot sequence is flagged and a different one is not', () => {
    const r = batchVariety([
      { id: 'a', doc: filmA() },
      { id: 'a2', doc: filmA() },
      { id: 'b', doc: filmB() },
    ])
    const pair = (x: string, y: string) => r.pairs.find((p) => p.a === x && p.b === y)!
    expect(pair('a', 'a2')).toMatchObject({ distance: 0, sameSequence: true })
    expect(pair('a', 'b').sameSequence).toBe(false)
    expect(pair('a', 'b').distance).toBeGreaterThan(0.35)
    expect(r.findings.some((f) => f.ids.includes('a') && f.ids.includes('a2'))).toBe(true)
    expect(r.findings.some((f) => f.ids.includes('b'))).toBe(false)
  })

  it('the same signature move at the same place is flagged', () => {
    const a = fingerprint(filmA())
    expect(a.signature).toMatchObject({ kind: 'camera:dive', place: 'middle' })
    // a different film whose biggest move is the same dive in its middle third
    const other = doc([
      { advanceAfter: 1000, elements: [plate('c1')] },
      {
        advanceAfter: 1500,
        transition: { effect: 'push', duration: 300 },
        elements: [plate('c2', [dive(600)])],
      },
      { advanceAfter: 1000, elements: [plate('c3')] },
      { advanceAfter: 1000, elements: [plate('c4')] },
    ])
    const r = batchVariety([
      { id: 'a', doc: filmA() },
      { id: 'c', doc: other },
    ])
    expect(r.pairs[0]).toMatchObject({ sameSignature: true })
  })

  it('a cut inside a scene splits its shots', () => {
    const one = doc([
      {
        advanceAfter: 6000,
        elements: [
          plate('x1', [], { end: 2000 }),
          plate('x2', [], { start: 2000, end: 4000 }),
          plate('x3', [], { start: 4000 }),
        ],
      },
    ])
    expect(fingerprint(one).shots.map((s) => s.out)).toEqual(['cut', 'cut', 'end'])
  })

  it('a document like the reference is flagged against it', () => {
    const r = batchVariety([{ id: 'a', doc: filmA() }], { reference: { id: 'demo', doc: filmA() } })
    expect(r.findings).toContainEqual(expect.objectContaining({ ids: ['a', 'demo'] }))
    const s = batchVariety([{ id: 'b', doc: filmB() }], { reference: { id: 'demo', doc: filmA() } })
    expect(s.findings).toEqual([])
  })
})
