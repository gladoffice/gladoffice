// SPDX-License-Identifier: Apache-2.0
// The command line's side of the design op `addPhotos` (docs/spec/photo-film.md): the photos'
// pixels, by the reader `removeBackground` uses, and a sound file's length and beat.
import { dataUrlBytes } from '@gladoffice/platform/base64'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { photoSources } from '@gladoffice/artboard/agent/photo-ops'
import { readPhoto, type PhotoRead } from '@gladoffice/artboard/photos/read'
import { hearBeat } from '@gladoffice/artboard/video/heard-beat'
import type { CommandContext } from '../registry'
import { decodeAudioFile } from './audio'
import { elementPixels } from './design-cutouts'
import { pictureBrowser } from './image-browser'

/** what is read of each photo of the batch; the first that cannot be is the batch's failure */
export async function designPhotos(
  ops: unknown[],
  ctx: CommandContext,
): Promise<{ photos?: Map<string, PhotoRead> } | { failure: OpFailure }> {
  if (!photoSources(ops).length) return {}
  const browser = pictureBrowser(ctx.env)
  const photos = new Map<string, PhotoRead>()
  try {
    for (const [index, op] of ops.entries())
      for (const src of photoSources([op])) {
        if (photos.has(src)) continue
        const i = (op as { photos: ({ src?: unknown } | null)[] }).photos.findIndex(
          (p) => p?.src === src,
        )
        try {
          const p = await elementPixels(src, `photo ${i}`, browser, ctx, 512)
          photos.set(src, readPhoto({ w: p.width, h: p.height, data: p.data }))
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error)
          return { failure: { index, op: 'addPhotos', error: why, reason: 'op_rejected' } }
        }
      }
  } finally {
    await browser.close()
  }
  return { photos }
}

/** a sound's whole length, ms, and its tempo when a steady beat is heard */
export async function heardMusic(src: string, name: string, env: NodeJS.ProcessEnv) {
  const { channels, sampleRate } = await decodeAudioFile(dataUrlBytes(src), name, env)
  const duration = Math.round((1000 * (channels[0]?.length ?? 0)) / sampleRate)
  return { duration, ...hearBeat(channels, sampleRate) }
}
