// SPDX-License-Identifier: Apache-2.0
// What a video or audio clip holds (docs/spec/video.md, 11, Clips from outside), read from
// its container by the export's own readers (export/video/media.ts, Mediabunny): its length,
// its picture's size and whether it carries sound. Nothing is decoded, so it runs in Node
// too (the CLI's ops and `design check`).
import { blobOf } from '@gladoffice/platform/base64'
import type { ArtboardDocument, MediaElement } from '../types'
import { forEachElement } from '../utils/pages'

export interface MediaProbe {
  /** ms, rounded */
  duration?: number
  /** the picture's size, px (a video) */
  width?: number
  height?: number
  /** the file carries a sound track */
  audio: boolean
}

/**
 * what the container of `file` says (a probe and the codecs); null when it cannot be read.
 * Without `length` the duration is not computed: an unindexed recording can need a scan to
 * its end for it, and the codecs and the sound track need none.
 */
async function readContainer(
  file: Blob,
  length = true,
  soundStart = false,
): Promise<{
  /** s from the file's start to its sound, when asked for and it has a picture too */
  soundStart: number
  probe: MediaProbe
  video: string | null
  audio: string | null
  container: string
} | null> {
  let input: { dispose(): void } | null = null
  try {
    const { BlobSource, Input, MATROSKA, MP3, MP4, OGG, QTFF, WAVE, WEBM } =
      await import('../export/video/media')
    const source = new Input({
      source: new BlobSource(file),
      formats: [MP4, QTFF, WEBM, MATROSKA, MP3, WAVE, OGG],
    })
    input = source
    const [video, sound, seconds, format] = await Promise.all([
      source.getPrimaryVideoTrack(),
      source.getPrimaryAudioTrack(),
      length ? source.computeDuration() : 0,
      source.getFormat(),
    ])
    const ms = Math.round(seconds * 1000)
    return {
      soundStart: soundStart && video && sound ? await sound.getFirstTimestamp() : 0,
      probe: {
        ...(ms > 0 ? { duration: ms } : {}),
        ...(video ? { width: video.displayWidth, height: video.displayHeight } : {}),
        audio: !!sound,
      },
      // a track whose codec Mediabunny cannot name (MPEG-4 Part 2…) is there all the same
      video: video ? (video.codec ?? 'unknown') : null,
      audio: sound ? (sound.codec ?? 'unknown') : null,
      // the container's own type (`video/mp4`, `video/webm`, `video/quicktime`…), not the name's
      container: format.mimeType,
    }
  } catch {
    return null
  } finally {
    input?.dispose()
  }
}

/**
 * a media data URL's container read; null when it cannot be read as mp4 (m4a), mov, webm,
 * mp3, wav or ogg
 */
export async function probeMedia(src: string): Promise<MediaProbe | null> {
  try {
    return (await readContainer(await blobOf(src)))?.probe ?? null
  } catch {
    return null
  }
}

/** a media file's length, ms; undefined when its container cannot be read or does not say */
export const fileLength = async (file: Blob): Promise<number | undefined> =>
  (await readContainer(file))?.probe.duration

/**
 * The codecs of a media file's first video and sound tracks, by Mediabunny's names (`avc`,
 * `hevc`, `av1`, `vp9`, `aac`, `opus`…; `unknown` for a track it cannot name, null for a
 * track the file does not have), and the container's type as Mediabunny reads it (`container`);
 * null when the file cannot be read as mp4 (m4a), mov, webm, mp3, wav or ogg. Nothing is decoded.
 */
export async function probeCodecs(
  file: Blob,
): Promise<{ video: string | null; audio: string | null; container: string } | null> {
  const read = await readContainer(file, false)
  return read ? { video: read.video, audio: read.audio, container: read.container } : null
}

/** whether a media data URL's file has a sound track (its length not computed) */
export async function probeSound(src: string): Promise<boolean> {
  try {
    return (await readContainer(await blobOf(src), false))?.probe.audio ?? false
  } catch {
    return false
  }
}

/** s a video file's sound starts after the file does; 0 for any other file */
export async function probeSoundStart(src: string): Promise<number> {
  try {
    return Math.max(0, (await readContainer(await blobOf(src), false, true))?.soundStart ?? 0)
  } catch {
    return 0
  }
}

/** every media element of the document, groups included */
function mediaElements(doc: ArtboardDocument): MediaElement[] {
  const out: MediaElement[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'media') out.push(el)
    })
  return out
}

/**
 * The length of each video and audio data URL a batch's ops name as `src`, read before the
 * batch runs so its own ops can use it (OpContext.mediaLengths; docs/spec/video.md, 11)
 */
export async function opMediaLengths(ops: readonly unknown[]): Promise<Map<string, number>> {
  const lengths = new Map<string, number>()
  const visit = async (value: unknown): Promise<void> => {
    if (Array.isArray(value)) {
      for (const v of value) await visit(v)
      return
    }
    if (!value || typeof value !== 'object') return
    for (const [key, v] of Object.entries(value)) {
      if (key !== 'src' || typeof v !== 'string') await visit(v)
      else if (/^data:(?:video|audio)\//.test(v) && !lengths.has(v)) {
        const duration = (await probeMedia(v))?.duration
        if (duration) lengths.set(v, duration)
      }
    }
  }
  await visit(ops)
  return lengths
}

/**
 * Each clip without a length given its file's, as Insert › Video reads it on import
 * (media/import.ts): the CLI's ops add files the browser never saw. In place.
 */
export async function fillMediaLengths(
  doc: ArtboardDocument,
  known: ReadonlyMap<string, number> = new Map(),
): Promise<void> {
  for (const el of mediaElements(doc)) {
    if (el.duration || el.music || !el.src.startsWith('data:')) continue
    const duration = known.get(el.src) ?? (await probeMedia(el.src))?.duration
    if (duration) el.duration = duration
  }
}
