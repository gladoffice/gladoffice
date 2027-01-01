// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladsound` as a clip's sound (docs/spec/sound-effects.md, .gladsound documents): made by
 * music-core, with the document kept behind the samples as an imported file's bytes are
 * (`./source-media`), so a project keeps it, Undo brings it back and it can be changed again.
 * Loaded on use.
 */
import { cleanMetadata, METADATA_FIELDS, readMetadata } from '@gladoffice/gladformat/metadata'
import {
  readSoundFile,
  renderSoundFile,
  SOUND_FILE_RATE,
  SoundFileError,
  soundFrom,
  writeSoundFile,
  type SoundFile,
} from '@gladoffice/music-core/sound-file'
import { OpError } from '@gladoffice/platform/op-catalog'
import { AudioDoc, type Channels } from './model'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import { resample } from './resample'
import { isGladsoundBytes, onlyGladsound } from './score-bytes'
import { keepSourceMedia, sourceMediaOf } from './source-media'

/** a `.gladsound`'s bytes as a decoder gives a sound; throws what its reader throws */
export const decodeGladsound = (bytes: Uint8Array): { channels: Channels; sampleRate: number } => ({
  channels: [renderSoundFile(readSoundFile(bytes).sound)],
  sampleRate: SOUND_FILE_RATE,
})

/** the sound at a document's rate, its file noted behind it, as importing that file gives it */
export function gladsoundChannels(sound: SoundFile, rate: number, name: string): Channels {
  const made = [renderSoundFile(sound)]
  // a copy at the same rate too: the document owns its samples
  return keepSourceMedia(resample(made, SOUND_FILE_RATE, rate), {
    bytes: writeSoundFile(sound),
    rate: SOUND_FILE_RATE,
    channels: 1,
    frames: made[0]!.length,
    name: `${name}.gladsound`,
  })
}

/** an op's `document` */
export interface OpDocument {
  /** its title, or "sound" */
  name: string
  /** for the op's record: what in it this version does not know */
  note: string
  channels(rate: number): Channels
}

/** `otherwise`: the name of a sound without a title */
export function documentOf(value: unknown, otherwise = 'sound'): OpDocument {
  try {
    const { sound, unknown } = soundFrom(value)
    const { title } = readMetadata(sound.meta)
    const name = title ?? otherwise
    return {
      name,
      note: unknown.length ? `; kept but not used: ${unknown.join(', ')}` : '',
      channels: (rate) => gladsoundChannels(sound, rate, name),
    }
  } catch (error) {
    if (!(error instanceof SoundFileError)) throw error
    throw new OpError(`document${error.path ? '.' : ': '}${error.message}`, 'op_rejected')
  }
}

/** the document a clip's channels were made from, or undefined */
export function soundFileOf(channels: Channels): SoundFile | undefined {
  const media = sourceMediaOf(channels)
  return media && isGladsoundBytes(media.bytes) ? readSoundFile(media.bytes).sound : undefined
}

/** a `.gladsound` opened: one track that plays it, its Info the document's */
export function gladsoundDoc(bytes: Uint8Array, name: string): AudioDoc {
  const source = gladsoundChannels(readSoundFile(bytes).sound, SOUND_FILE_RATE, name)
  const clip = { source, offset: 0, length: source[0]!.length, at: 0 }
  const track = AudioDoc.newTrack(name, [clip])
  return new AudioDoc(SOUND_FILE_RATE, 1, [track], [], gladsoundInfo(bytes))
}

/** the Info of a document opened from a `.gladsound` */
export const gladsoundInfo = (bytes: Uint8Array): ProjectMeta =>
  cleanProjectMeta(readMetadata(readSoundFile(bytes).sound.meta))

/**
 * The file of a document that is one whole `.gladsound` and nothing more; undefined when a
 * `.gladsound` would lose something of what is heard. The document's Info goes into it when it is no
 * longer `opened`, what it was at first; until then the sound's own stays. `dropped`: the Info
 * the format has no field for.
 */
export function wholeGladsound(
  doc: Pick<AudioDoc, 'tracks' | 'labels' | 'meta'>,
  opened: ProjectMeta = {},
): { bytes: Uint8Array; dropped: string[] } | undefined {
  const source = onlyGladsound(doc)
  const sound = source && soundFileOf(source)
  if (!sound) return undefined
  if (JSON.stringify(cleanProjectMeta(doc.meta)) === JSON.stringify(cleanProjectMeta(opened)))
    return { bytes: writeSoundFile(sound), dropped: [] }
  const { album, date, ...info } = doc.meta
  const others = Object.entries(sound.meta ?? {}).filter(
    ([key]) => !(METADATA_FIELDS as readonly string[]).includes(key),
  )
  const meta = { ...cleanMetadata(info), ...Object.fromEntries(others) }
  return {
    bytes: writeSoundFile({ ...sound, meta: Object.keys(meta).length ? meta : undefined }),
    dropped: Object.entries({ album, date }).flatMap(([key, value]) => (value ? [key] : [])),
  }
}
