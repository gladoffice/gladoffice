// SPDX-License-Identifier: Apache-2.0
/**
 * Video and audio elements as clips for the AI (docs/spec/video.md, 11): the ops
 * `setMediaClip` and `splitElement`, a clip as `design read` shows it, and the check that a
 * clip plays past its source. Part of the video op group (video-ops.ts); the same pure
 * helpers as the timeline (video/media-clip.ts). DOM-free and Node-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, CanvasElement, MediaElement, Page } from '../types'
import {
  RATE_MAX,
  RATE_MIN,
  TIME_MIN,
  clipSettings,
  elementWindow,
  sceneLength,
} from '../video/model'
import { playable, splitClip, withClip } from '../video/media-clip'
import { uid } from '../utils/id'
import { element, elementId, type OpRecord } from './op-common'

export const CLIP_SCHEMAS = {
  setMediaClip: z
    .object({
      op: z.literal('setMediaClip'),
      id: elementId,
      offset: z.number().min(0).optional().describe('ms into the source where it starts (trim)'),
      rate: z
        .number()
        .optional()
        .describe(`playback speed multiple, ${RATE_MIN} to ${RATE_MAX} (1 normal; the pitch follows)`),
      muted: z.boolean().optional(),
      fadeIn: z.number().min(0).optional().describe('ms'),
      fadeOut: z.number().min(0).optional().describe('ms'),
      volume: z.number().min(0).max(1).optional().describe('0 to 1 (default 1)'),
      loop: z.boolean().optional().describe('starts the source again when it ends'),
    })
    .strict()
    .describe(
      'Trim, speed up or slow down, mute, fade or loop a video or audio element; it plays while it shows (setElementTime)',
    ),
  splitElement: z
    .object({
      op: z.literal('splitElement'),
      id: elementId,
      at: z.number().describe("ms ≥ 0 on the scene's clock, inside the element's time"),
      newId: z.string().min(1).optional(),
    })
    .strict()
    .describe(
      'Cut a video or audio element in two at a time: the second part starts there and plays on. Returns its id',
    ),
}

export type ClipOp = {
  [K in keyof typeof CLIP_SCHEMAS]: z.infer<(typeof CLIP_SCHEMAS)[K]>
}[keyof typeof CLIP_SCHEMAS]

export const isClipOp = (op: { op: string }): op is ClipOp => op.op in CLIP_SCHEMAS

export const CLIP_NOTES = [
  "Video and audio elements play by themselves while they show (no Play effect needed). setMediaClip sets offset (trim), rate (speed), muted, fades, volume and loop; splitElement cuts one in two at a time. design read shows each one's clip and source length.",
]

function media(doc: ArtboardDocument, id: string) {
  const found = element(doc, id)
  if (found.el.type !== 'media')
    throw new OpError(
      `element "${id}" is a ${found.el.type}: only video and audio elements are clips`,
    )
  return found as typeof found & { el: MediaElement }
}

export function applyClipOp(doc: ArtboardDocument, op: ClipOp): OpRecord {
  if (op.op === 'setMediaClip') {
    const { el } = media(doc, op.id)
    const { op: _op, id: _id, volume, loop, ...clip } = op
    if (!Object.keys(op).some((k) => k !== 'op' && k !== 'id'))
      throw new OpError('give a field to change')
    if (clip.rate !== undefined && !(clip.rate >= RATE_MIN && clip.rate <= RATE_MAX))
      throw new OpError(`rate ${clip.rate} is outside ${RATE_MIN}-${RATE_MAX}`, 'out_of_range', {
        valid_range: [RATE_MIN, RATE_MAX],
      })
    if (clip.offset !== undefined && el.duration && clip.offset >= el.duration)
      throw new OpError(
        `offset ${clip.offset} is outside 0-${el.duration - 1} ms (the source's length)`,
        'out_of_range',
        { valid_range: [0, el.duration - 1] },
      )
    if (volume !== undefined) {
      if (volume >= 1) delete el.volume
      else el.volume = volume
    }
    if (loop !== undefined) {
      if (loop) el.loop = true
      else delete el.loop
    }
    const next = withClip(el.clip, {
      ...('offset' in clip ? { offset: clip.offset || undefined } : {}),
      ...('rate' in clip ? { rate: clip.rate === 1 ? undefined : clip.rate } : {}),
      ...('muted' in clip ? { muted: clip.muted ? (true as const) : undefined } : {}),
      ...('fadeIn' in clip ? { fadeIn: clip.fadeIn || undefined } : {}),
      ...('fadeOut' in clip ? { fadeOut: clip.fadeOut || undefined } : {}),
    })
    if (next) el.clip = next
    else delete el.clip
    return { op: op.op, id: el.id }
  }
  const { el, list, page } = media(doc, op.id)
  const scene = sceneLength(page)
  const { start, end } = elementWindow(el, scene)
  const stop = Math.min(end, scene)
  if (!(op.at - start >= TIME_MIN && stop - op.at >= TIME_MIN))
    throw new OpError(
      `at ${op.at} is outside ${start + TIME_MIN}-${stop - TIME_MIN} ms (inside the element's time)`,
      'out_of_range',
      { valid_range: [start + TIME_MIN, stop - TIME_MIN] },
    )
  if (op.newId && allIds(doc).has(op.newId)) throw new OpError(`id "${op.newId}" is taken`)
  const second = splitClip(el, op.at, scene, op.newId ?? uid())!
  list.splice(list.indexOf(el) + 1, 0, second)
  return { op: op.op, id: el.id, created: second.id }
}

function allIds(doc: ArtboardDocument): Set<string> {
  const out = new Set<string>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      out.add(el.id)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const p of doc.pages) walk(p.elements)
  return out
}

/** a media element's clip as `design read` shows it (its source length, when known) */
export function clipSummary(el: CanvasElement): Record<string, unknown> {
  if (el.type !== 'media') return {}
  const c = clipSettings(el)
  return {
    kind: el.kind,
    ...(el.duration ? { source: el.duration } : {}),
    clip: {
      ...(c.offset ? { offset: c.offset } : {}),
      ...(c.rate !== 1 ? { rate: c.rate } : {}),
      ...(c.muted ? { muted: true } : {}),
      ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
      ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
      ...(el.volume !== undefined ? { volume: el.volume } : {}),
      ...(el.loop ? { loop: true } : {}),
    },
  }
}

/**
 * The media elements of `page` that play past their source's end without `loop` (they
 * hold their last frame, silent): each with how long it shows and how long it can play
 */
export function clipsPastSource(page: Page): { id: string; shows: number; plays: number }[] {
  const scene = sceneLength(page)
  const out: { id: string; shows: number; plays: number }[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') walk(el.children)
      if (el.type !== 'media' || el.music || el.hidden) continue
      const { start, end } = elementWindow(el, scene)
      const shows = Math.min(end, scene) - start
      const plays = playable(el)
      if (shows > plays + 1) out.push({ id: el.id, shows, plays: Math.round(plays) })
    }
  }
  walk(page.elements)
  return out
}
