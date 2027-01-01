// SPDX-License-Identifier: Apache-2.0
// The zoomPath op (docs/spec/video.md, 15).
import { beforeAll, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { createMedia } from '../media/media'
import type { ArtboardDocument } from '../types'
import { createDocument, createShape } from '../utils/factory'
import type { ActionMark } from '../video/action-zooms'
import { applyDesignOps } from './design-ops'
import { registerVideoOps } from './video-ops'
import { watchClips } from './video-zoom'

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

it('zoomPath without stops takes them from what the host saw in the clip', async () => {
  const doc = video()
  const src = 'data:video/mp4;base64,AAAA'
  const clip = createMedia({ kind: 'video', src, mimeType: 'video/mp4' })
  doc.pages[0]!.elements.push({ ...clip, id: 'film', width: 1920, height: 1080 })
  const ops = [{ op: 'zoomPath', id: 'film' }]
  const marks = [2000, 2500, 3000, 3500].map((at) => ({ at, box: [0.2, 0.2, 0.3, 0.3] as const }))
  const run = async (seen: ActionMark[]) => {
    const context = await watchClips(ops, doc, async () => ({ marks: seen, aspect: 16 / 9 }))
    if ('failure' in context) throw new Error(context.failure.error)
    const result = applyDesignOps(doc, ops, context)
    if ('failure' in result) throw new Error(result.failure.error)
    return { steps: effectsOf(result.doc.pages[0]!.elements[1]!), record: result.records[0]! }
  }
  const found = await run(marks)
  expect(found.steps.map(({ effect, at }) => [effect, at])).toEqual([['keyframes', 1200]])
  expect(found.record.warnings).toBeUndefined()
  const none = await run([])
  expect(none.steps).toEqual([])
  expect(none.record.warnings?.[0]).toContain('nothing to zoom in on')
  // a shape has no places to find, and a clip nobody watched says so
  for (const [id, why] of [
    ['clip', 'give stops'],
    ['film', 'not watched'],
  ]) {
    const refused = applyDesignOps(doc, [{ op: 'zoomPath', id }])
    expect('failure' in refused && refused.failure.error).toContain(why)
  }
  const broken = await watchClips(ops, doc, () => Promise.reject(new Error('cannot be decoded')))
  expect('failure' in broken && broken.failure).toMatchObject({ index: 0, op: 'zoomPath' })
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
