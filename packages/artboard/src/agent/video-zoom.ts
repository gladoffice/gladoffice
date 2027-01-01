// SPDX-License-Identifier: Apache-2.0
/**
 * The zoomPath op of the video op group (docs/spec/video.md, 15): places of an element the camera
 * looks at, written as ordinary Custom motion steps, as a screen recording's own zooms are
 * (video/zoom-path.ts). DOM-free.
 */
import { z } from 'zod'
import { OpError, type OpFailure } from '@gladoffice/platform/op-catalog'
import { effectsOf, nextOrder, setEffects } from '../animation/effects'
import type { ArtboardDocument } from '../types'
import { zoomClip, type Watched } from '../video/clip-zooms'
import { sceneLength } from '../video/model'
import { ZOOM_PAN, isZoomStep, zoomSteps } from '../video/zoom-path'
import {
  element,
  elementId,
  locate,
  message,
  type Located,
  type OpContext,
  type OpRecord,
} from './op-common'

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
        .optional()
        .describe(
          '1-31 places in order; left out for a video that is a screen recording: where things happen in it is found',
        ),
    })
    .strict()
    .describe(
      'Zoom in on places of an element, one after another, as a camera does; it always covers its own box. Writes Custom motion steps (replacing the ones it wrote before)',
    ),
}

export type ZoomOp = z.infer<typeof ZOOM_SCHEMAS.zoomPath>

export const isZoomOp = (op: { op: string }): op is ZoomOp => op.op in ZOOM_SCHEMAS

export const ZOOM_NOTES = [
  'zoomPath: a screen recording or a screenshot shown closer where things happen: stops with at and until (ms), x and y (% of the element) and scale. It moves 800 ms in and out, straight on when two places are close in time. Without stops it finds the places in a video clip itself, where the picture changes in one small area for a while (a menu, typing); a film, or a clip where nothing does, gets none and the record warns. For a screenshot, render it first and give the stops.',
]

/**
 * The clips a batch's zoomPath ops without stops name, watched by the host before it runs, by
 * their `src`; a failure names the op.
 */
export async function watchClips(
  ops: readonly unknown[],
  doc: ArtboardDocument,
  watch: (src: string) => Promise<Watched>,
): Promise<{ watched: Map<string, Watched> } | { failure: OpFailure }> {
  const watched = new Map<string, Watched>()
  for (const [index, raw] of ops.entries()) {
    const op = ZOOM_SCHEMAS.zoomPath.safeParse(raw).data
    const el = op && !op.stops && locate(doc, op.id)?.el
    if (!el || el.type !== 'media' || el.kind !== 'video' || watched.has(el.src)) continue
    try {
      watched.set(el.src, await watch(el.src))
    } catch (error) {
      const failure = { index, op: 'zoomPath', error: `zoomPath: ${message(error)}` }
      return { failure: { ...failure, reason: 'op_rejected' } }
    }
  }
  return { watched }
}

function findStops({ op, id }: ZoomOp, { el, page }: Located, { watched }: OpContext): OpRecord {
  if (el.type !== 'media' || el.kind !== 'video')
    throw new OpError('zoomPath finds the places of a video clip only: give stops')
  const seen = watched?.get(el.src)
  if (!seen)
    throw new OpError(
      'zoomPath: a clip added in this batch is not watched yet: send it again alone',
    )
  if (zoomClip(el, page, seen)) return { op, id }
  return { op, id, warnings: ['nothing to zoom in on was found in the clip: it is as it was'] }
}

export function applyZoomOp(doc: ArtboardDocument, op: ZoomOp, context: OpContext): OpRecord {
  const found = element(doc, op.id)
  if (!op.stops) return findStops(op, found, context)
  const { el, page } = found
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
