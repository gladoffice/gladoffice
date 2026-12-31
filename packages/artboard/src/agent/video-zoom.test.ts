// SPDX-License-Identifier: Apache-2.0
// The zoomPath op (docs/spec/video.md, 15).
import { beforeAll, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import type { ArtboardDocument } from '../types'
import { createDocument, createShape } from '../utils/factory'
import { applyDesignOps } from './design-ops'
import { registerVideoOps } from './video-ops'

beforeAll(() => registerVideoOps())

function video(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'video'
  const page = doc.pages[0]!
  page.advanceAfter = 10_000
  page.elements = [
    createShape({
      id: 'clip',
      width: 1920,
      height: 1080,
      animation: { effect: 'fade', trigger: 'auto', duration: 300, delay: 0, order: 0 },
    }),
  ]
  return doc
}
const apply = (doc: ArtboardDocument, stops: object[]) =>
  applyDesignOps(doc, [{ op: 'zoomPath', id: 'clip', stops }])

it('zoomPath zooms in on each place and replaces what it wrote before', () => {
  const first = apply(video(), [{ at: 1000, until: 3000, x: 20, y: 20 }])
  if ('failure' in first) throw new Error(JSON.stringify(first.failure))
  const again = apply(first.doc, [
    { at: 1000, until: 2000, x: 20, y: 20 },
    { at: 6000, until: 8000, x: 80, y: 80, scale: 3 },
  ])
  if ('failure' in again) throw new Error(JSON.stringify(again.failure))
  const steps = effectsOf(again.doc.pages[0]!.elements[0]!)
  expect(steps.map(({ effect, at }) => [effect, at])).toEqual([
    ['fade', undefined],
    ['keyframes', 200],
    ['keyframes', 5200],
  ])
})

it('zoomPath refuses places that overlap or leave the scene', () => {
  const place = { x: 50, y: 50 }
  for (const stops of [
    [{ at: 1000, until: 11_000, ...place }],
    [{ at: 2000, until: 2000, ...place }],
    [
      { at: 1000, until: 3000, ...place },
      { at: 3100, until: 5000, ...place },
    ],
  ])
    expect(apply(video(), stops)).toMatchObject({ failure: { reason: 'out_of_range' } })
})
