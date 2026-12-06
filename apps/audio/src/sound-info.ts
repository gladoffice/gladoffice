// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's Info in the Audio editor (docs/format/gladaudio.md, One save rule): the tag
 * reader, the one writer, the editor's encoding of each save format and its encoder
 * (`encode/save.ts`), one chunk with them
 * (`sound-tags`) out of the first open. mount.svelte.ts loads it beside an opened sound
 * file's decoding and before a save or export of a sound (loadTagParts).
 */
import {
  infoFault,
  inPlaceWriterOf,
  InfoNotWritten,
  planSave,
  sameInfo,
  soundEncoding,
  unheld,
  writeSoundInfo,
  type EncodingId,
} from '@gladoffice/audio-core/sound-write'
import { readSoundTags, soundInfo } from '@gladoffice/audio-core/tags-file'
import { encode } from './encode/save'
import type { FormatId } from './formats'

/** the encoding each format's encoder writes (sound-write.ts, ENCODINGS) */
const ENCODING: Partial<Record<FormatId, EncodingId>> = {
  wav: 'wav-pcm16',
  wav24: 'wav-pcm24',
  flac: 'flac16',
  flac24: 'flac24',
  mp3: 'mp3',
  m4a: 'm4a',
  ogg: 'opus',
}

/**
 * The format this editor writes the opened file's own encoding in (a float WAV through the
 * 24-bit WAV id with float set), or undefined: no writer here (none for an MP4 in place,
 * whatever its codec; review r13), so a plain Save after a sound edit becomes Save As, never
 * another encoding under the file's name. `source`: the opened file's bytes; `formats`: the
 * formats this browser writes.
 */
function sourceTarget(
  encoding: EncodingId | undefined,
  source: Uint8Array | undefined,
  formats: readonly { id: string }[],
): { id: FormatId; float?: 32 } | undefined {
  const writer = inPlaceWriterOf(encoding)
  if (!writer) return undefined
  // tags this version cannot read would be lost by an encode over the file (review r16)
  if (source && readSoundTags(source).unreadable !== undefined) return undefined
  const id: FormatId | undefined =
    writer.format === 'wav'
      ? writer.float || writer.bits === 24
        ? 'wav24'
        : 'wav'
      : writer.format === 'flac'
        ? writer.bits === 24
          ? 'flac24'
          : 'flac'
        : writer.format === 'opus'
          ? 'ogg'
          : writer.format
  if (!formats.some((f) => f.id === id)) return undefined
  return { id, ...(writer.float ? { float: writer.float } : {}) }
}

/** what the editor takes, as one value (the editor reads it after one dynamic import) */
export const soundInfoParts = {
  ENCODING,
  encode,
  infoFault,
  InfoNotWritten,
  planSave,
  sameInfo,
  soundEncoding,
  soundInfo,
  sourceTarget,
  unheld,
  writeSoundInfo,
}
