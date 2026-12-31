// SPDX-License-Identifier: Apache-2.0
/**
 * The zoomPath op of the video op group (docs/spec/video.md, 15): places of an element the camera
 * looks at, written as ordinary Custom motion steps, as a screen recording's own zooms are
 * (video/zoom-path.ts). DOM-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { effectsOf, nextOrder, setEffects } from '../animation/effects'
import type { ArtboardDocument } from '../types'
import { sceneLength } from '../video/model'
import { ZOOM_PAN, isZoomStep, zoomSteps } from '../video/zoom-path'
import { element, elementId, type OpRecord } from './op-common'

const ms = (what: string) => z.number().min(0).describe(`${what}, ms ≥ 0 on the scene's clock`)
const percent = (what: string) =>
  z.number().min(0).max(100).describe(`the place, 0-100 % of the element's ${what}`)

export const ZOOM_SCHEMAS = {
  zoomPath: z
    .object({
      op: z.literal('zoomPath'),
      id: elementId.describe('a screen recording, a picture or a group'),
      stops: z
        .array(
          z
            .object({
              at: ms('when the camera is there'),
              until: ms('when it leaves'),
              x: percent('width'),
              y: percent('height'),
              scale: z.number().min(1.1).max(6).optional().describe('1.1-6 times (default 2)'),
            })
            .strict(),
        )
        .min(1)
        .max(31)
        .describe('1-31 places in order'),
    })
    .strict()
    .describe(
      'Zoom in on places of an element, one after another, as a camera does; it always covers its own box. Writes Custom motion steps (replacing the ones it wrote before)',
    ),
}

export type ZoomOp = z.infer<typeof ZOOM_SCHEMAS.zoomPath>

export const isZoomOp = (op: { op: string }): op is ZoomOp => op.op in ZOOM_SCHEMAS

export const ZOOM_NOTES = [
  'zoomPath: a screen recording or a screenshot shown closer where things happen: stops with at and until (ms), x and y (% of the element) and scale. It moves 800 ms in and out, straight on when two places are close in time; it cannot see where things happen: render the clip at a few times first.',
]

export function applyZoomOp(doc: ArtboardDocument, op: ZoomOp): OpRecord {
  const { el, page } = element(doc, op.id)
  const length = sceneLength(page)
  let free = 0
  for (const [i, { at, until }] of op.stops.entries()) {
    if (at < free || until <= at || until > length)
      throw new OpError(
        `stop ${i} is ${at} to ${until} ms: at must be ${free} or more, until after it and at most ${length} (the scene's end)`,
        'out_of_range',
      )
    free = until + ZOOM_PAN
  }
  const kept = effectsOf(el).filter((step) => !isZoomStep(step))
  setEffects(el, kept)
  const stops = op.stops.map((stop) => ({ ...stop, scale: stop.scale ?? 2 }))
  setEffects(el, [...kept, ...zoomSteps(stops, el, length, nextOrder(page.elements))])
  return { op: op.op, id: el.id, index: kept.length }
}
