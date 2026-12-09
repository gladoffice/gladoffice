// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's Info in the Audio editor (docs/format/gladaudio.md, One save rule): the tag
 * reader, the one writer, the editor's encoding of each save format and its encoder
 * (`encode/save.ts`) and a save's bytes by the One save rule (`soundBytes`), one chunk with
 * them (`sound-tags`) out of the first open. mount.svelte.ts loads it beside an opened sound
 * file's decoding and before a save or export of a sound (loadTagParts).
 */
import { mix, MixTooLongError, type AudioDoc } from '@gladoffice/audio-core'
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
  type InfoWrite,
} from '@gladoffice/audio-core/sound-write'
import { readSoundTags, soundInfo } from '@gladoffice/audio-core/tags-file'
import type { AudioController } from './controller.svelte'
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

/** what a save of a sound takes from the editor (mount.svelte.ts, bytesFor) */
interface SoundSave {
  doc: AudioDoc
  /** the document's revision for the shell, read with the state it mixes (shell.md, Save state) */
  revision: () => number
  controller: Pick<AudioController, 'runTask' | 't'>
  /** the opened file's bytes, when the file on disk holds this document's sound */
  source: Uint8Array | undefined
  /** the Info the sound file on disk holds, as read */
  diskMeta: AudioDoc['meta']
  /** the editor's one Info writer, its failure worded in the user's language */
  tagged: (
    bytes: Uint8Array,
    meta: AudioDoc['meta'],
    how: InfoWrite,
  ) => { bytes: Uint8Array; dropped: string[] }
}

/**
 * A save's bytes in sound format `id` by the One save rule (docs/format/gladaudio.md;
 * planSave): the opened file's own bytes, a WAV's or FLAC's tags rewritten when the Info
 * changed, only when no sound edit was made since it was opened or saved (doc.soundEdited),
 * no format was chosen with a bitrate and the destination's encoding is the file's actual
 * one; else the mix encoded with that encoding's exact writer (a float WAV stays float), with
 * the labels as cue points in a WAV and the Info tagged. `quiet` (a recovery copy, the
 * agent's export) shows no status; `inPlace`: the destination is the source file itself (a
 * plain Save), where Info the file cannot take refuses before anything is written; `chosen`:
 * the format was chosen (Save As, an export), so its own encoding is the destination's;
 * `explicit`: a chosen format with a bitrate. `dropped`: the fields left out. Nothing awaits
 * before the encode starts: "Saving…" shows in the same turn as the Save (Long actions).
 */
async function soundBytes(
  id: FormatId,
  kbps: number | undefined,
  quiet: boolean,
  { inPlace, chosen, explicit }: { inPlace: boolean; chosen: boolean; explicit: boolean },
  { doc, revision, controller, source, diskMeta, tagged }: SoundSave,
): Promise<{ bytes: Uint8Array; state: AudioDoc['state']; rev: number; dropped: string[] }> {
  let state = doc.state
  let rev = revision()
  const infoChanged = !sameInfo(state.meta, diskMeta)
  // a plain Save of the file on disk is into its actual encoding (sniffed: a float WAV
  // named .flac stays a float WAV); a chosen format is that format's own encoding
  const plan = planSave({
    source,
    soundEdited: doc.soundEdited,
    infoChanged,
    inPlace: !chosen && !!source,
    explicit,
    destination: ENCODING[id],
  })
  // a recovery copy is never the file itself, nor its encoding: it is written in the
  // format the tab saves as, so the document is kept even when its own encoding has no writer
  const recovery = !chosen && !inPlace
  if (plan.route === 'refuse' && !recovery)
    throw new Error(controller.t('infoNotWritten', { reason: plan.why }))
  if (plan.route === 'keep' && source) {
    // an Info-only save: the file's own bytes, a WAV's or FLAC's tags rewritten, never encoded
    if (!infoChanged) return { bytes: source, state, rev, dropped: [] }
    const out = tagged(source, state.meta, { keep: true, toSource: inPlace })
    return { bytes: out.bytes, state, rev, dropped: out.dropped }
  }
  // an encode with the destination encoding's exact writer (a float WAV as float)
  const float = plan.route === 'encode' ? plan.writer.float : undefined
  let sound: Uint8Array
  try {
    if (quiet) sound = await encode(id, mix(doc), doc.sampleRate, { kbps, float })
    else
      // "Saving…" with the share encoded and a Cancel that rejects with an AbortError
      // (docs/spec/audio.md, Long actions); it paints before the mix and the encoder hold the
      // page, and an edit made meanwhile stays unsaved: the state is the one mixed
      sound = await controller.runTask(
        () => controller.t('saving'),
        (signal, progress) => {
          state = doc.state
          rev = revision()
          return encode(id, mix(doc), doc.sampleRate, { signal, progress, kbps, float })
        },
      )
  } catch (error) {
    // the save's failure says why in the user's language; the project stays as it is
    if (error instanceof MixTooLongError)
      throw new Error(controller.t('mixTooLong'), { cause: error })
    throw error
  }
  // a WAV keeps the labels as cue points; another format cannot (docs/spec/audio.md, Labels)
  const labelled =
    (id === 'wav' || id === 'wav24') && state.labels.length
      ? (await import('@gladoffice/audio-core/wav-labels')).withWavLabels(sound, state.labels)
      : sound
  // the Info the format holds is in the file as asked, or the save is refused; what it
  // cannot hold is left out and named; into the file itself nothing may be left out (Tags)
  const out = tagged(labelled, state.meta, { keep: false, toSource: inPlace })
  return { bytes: out.bytes, state, rev, dropped: out.dropped }
}

/** what the editor takes, as one value (the editor reads it after one dynamic import) */
export const soundInfoParts = {
  infoFault,
  InfoNotWritten,
  sameInfo,
  soundBytes,
  soundEncoding,
  soundInfo,
  sourceTarget,
  unheld,
  writeSoundInfo,
}
