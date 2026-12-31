// SPDX-License-Identifier: Apache-2.0
// The op that lays out photos, in a video to its music (docs/spec/photo-film.md). The host reads
// the photos' pixels and the sound before the batch runs (photo-host.ts; the CLI's design-photos.ts).
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import { addPhotos, heardClip, MOST_PHOTOS, musicOf } from '../photos/film'
import type { ArtboardDocument, AudioClip } from '../types'
import { uid } from '../utils/id'
import { message, type OpContext, type OpRecord } from './op-common'

export const PHOTO_OP_SCHEMAS = {
  addPhotos: z
    .object({
      op: z.literal('addPhotos'),
      photos: z
        .array(
          z
            .object({
              src: z.string().min(1).describe('a picture, as an image src'),
              alt: z.string().max(2000).optional().describe('what it shows'),
            })
            .strict(),
        )
        .min(1)
        .max(MOST_PHOTOS)
        .describe('in the order they are shown'),
      title: z.string().trim().min(1).max(200).optional().describe('on the first photo'),
      piece: z.string().optional().describe("a video's music: a music library piece id"),
      file: z
        .string()
        .optional()
        .describe('or a sound file (as addAudioClip takes it); its beat is heard'),
      beats: z
        .number()
        .int()
        .min(1)
        .max(64)
        .optional()
        .describe('beats each photo stays in a video (default: about 2.4 s in whole bars)'),
    })
    .strict()
    .describe(
      "Lay out photos on new pages: full page, side by side or whole, cropped to their subject, on colours from the photos. In a video: scenes cut on the beat of piece, file or the video's own music, which ends with them. Replaces a single empty page. Returns the page ids and the bpm cut to",
    ),
} as const

type PhotoOp = z.infer<(typeof PHOTO_OP_SCHEMAS)['addPhotos']>

/** the photos a batch lays out, each once */
export const photoSources = (ops: readonly unknown[]): string[] => [
  ...new Set(
    ops.flatMap((raw) => {
      const { op, photos } = (raw ?? {}) as { op?: unknown; photos?: unknown }
      if (op !== 'addPhotos' || !Array.isArray(photos)) return []
      return photos.flatMap((p: { src?: unknown } | null) =>
        // a web address would be fetched to read its colours
        typeof p?.src === 'string' && /^data:image\//i.test(p.src) ? [p.src] : [],
      )
    }),
  ),
]

export function applyPhotoOp(doc: ArtboardDocument, op: PhotoOp, context: OpContext): OpRecord {
  const kind = resolveKind(doc)
  if (kind === 'site' || kind === 'app')
    throw new OpError('addPhotos is for a design, a presentation or a video')
  const { piece, file, title, beats } = op
  const source = piece !== undefined ? `piece:${piece}` : file !== undefined ? `file:${file}` : null
  if (kind !== 'video' && (source || beats))
    throw new OpError('piece, file and beats are for a video')
  if (piece !== undefined && file !== undefined) throw new OpError('give piece or file, not both')
  const own = musicOf(doc)
  if (source && own)
    throw new OpError(
      'the video has music: leave out piece and file, or remove its Music clip first',
    )
  const photos = op.photos.map(({ src, alt }, i) => {
    const read = context.photos?.get(src)
    if (!read)
      throw new OpError(
        `photo ${i} could not be read: src is an image file, an attached picture, a library picture or a data:image URL`,
      )
    return { src, read, ...(alt === undefined ? {} : { alt }) }
  })
  let music: AudioClip | undefined
  const heard = own && context.audio?.get(`clip:${own.id}`)
  if (own && heard?.duration) music = heardClip(own, { ...heard, duration: heard.duration })
  if (source) {
    const sound = context.audio?.get(source)
    if (!sound?.duration) throw new OpError(`the music "${piece ?? file}" could not be read here`)
    music = {
      id: uid(),
      track: 'music',
      start: 0,
      ...sound,
      duration: sound.duration,
      ...(piece === undefined ? {} : { piece }),
    }
  }
  let added: ReturnType<typeof addPhotos>
  try {
    added = addPhotos(doc, photos, { title, beats, music })
  } catch (error) {
    throw new OpError(message(error))
  }
  return {
    op: op.op,
    ids: added.pages,
    ...(added.bpm === undefined ? {} : { bpm: added.bpm }),
    ...(kind === 'video' && added.bpm === undefined
      ? {
          warnings: [
            'no music with a steady beat was read before the batch: the photos change every 2.4 s',
          ],
        }
      : {}),
  }
}
