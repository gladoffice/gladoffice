// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's Info in the Audio editor (docs/format/gladaudio.md, One save rule): the tag
 * reader, the one writer, the editor's encoding of each save format and its encoder
 * (`encode/save.ts`) and a save's bytes by the One save rule (`soundBytes`), one chunk with
 * them (`sound-tags`) out of the first open. mount.svelte.ts loads it beside an opened sound
 * file's decoding and before a save or export of a sound (loadTagParts).
 */
import {
  mixSteps,
  MixTooLongError,
  mp3Kbps,
  MP3_TOO_LONG,
  type AudioDoc,
} from '@gladoffice/audio-core'
import { chapterLabels, sameLabels } from '@gladoffice/audio-core/chapters'
import {
  infoFault,
  inPlaceWriterOf,
  InfoNotWritten,
  planSave,
  sameInfo,
  soundEncoding,
  takesExtension,
  unheld,
  writeSoundInfo,
  type EncodingId,
  type HowWritten,
} from '@gladoffice/audio-core/sound-write'
import {
  recoverySource,
  withRecoverySource,
  type RecoverySource,
} from '@gladoffice/audio-core/recovery-source'
import { soundInfo, tagLoss } from '@gladoffice/audio-core/tags-file'
import { projectTags } from '@gladoffice/audio-core/text-tags'
import { inSlices } from '@gladoffice/platform/slices'
import { withBeat } from '@gladoffice/platform/with-beat'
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
  // tags this version cannot read or write again would be lost by an encode over the file
  // (review r16; area review, 2026-12-17)
  if (source && tagLoss(source)) return undefined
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
  /** the file whose tags a new encode carries, when not `source`: a restored tab's own file */
  tagSource: Uint8Array | undefined
  /** the Info the sound file on disk holds, as read */
  diskMeta: AudioDoc['meta']
  /** the labels it holds */
  diskLabels: AudioDoc['labels']
  /** the editor's one Info writer, its failure worded in the user's language */
  tagged: (
    bytes: Uint8Array,
    meta: AudioDoc['meta'],
    how: HowWritten,
  ) => { bytes: Uint8Array; dropped: string[] }
  /** the shell's save is still moving: restarts its capture timeout (EditorSaveOptions) */
  onProgress?: () => void
  /** stops a quiet encode (a recovery copy a newer capture or a save replaces) */
  signal?: AbortSignal
}

/**
 * A save's bytes in sound format `id` by the One save rule (docs/format/gladaudio.md;
 * planSave): the opened file's own bytes, only when neither the sound (doc.soundEdited) nor
 * the Info changed since it was opened or saved, no format was chosen with a bitrate and the
 * destination's encoding is the file's actual one; else the mix encoded with that encoding's
 * exact writer (a float WAV stays float), with the labels as cue points in a WAV, as chapters in
 * an MP3, FLAC or Ogg, and the Info tagged. `quiet` (a recovery copy, the
 * agent's export) shows no status; `inPlace`: the destination is the source file itself (a
 * plain Save), where Info the file cannot take refuses before anything is written; `chosen`:
 * the format was chosen (Save As, an export), so its own encoding is the destination's;
 * `explicit`: a chosen format with a bitrate; `recovery`: a recovery copy, always the mix
 * encoded, never the file itself (a float WAV's as float). `dropped`: the fields left out,
 * `labels` where the file does not hold them as they are now.
 * Nothing awaits before the encode starts: "Saving…" shows in the same turn as the Save (Long
 * actions).
 */
async function soundBytes(
  id: FormatId,
  kbps: number | undefined,
  quiet: boolean,
  {
    inPlace,
    chosen,
    explicit,
    recovery = false,
  }: { inPlace: boolean; chosen: boolean; explicit: boolean; recovery?: boolean },
  save: SoundSave,
): Promise<{ bytes: Uint8Array; state: AudioDoc['state']; rev: number; dropped: string[] }> {
  const { doc, revision, controller, source, tagSource, diskMeta, diskLabels } = save
  const { tagged, onProgress, signal } = save
  let state = doc.state
  let rev = revision()
  let { length, moved } = doc
  const infoChanged = !sameInfo(state.meta, diskMeta)
  // a plain Save of the file on disk is into its actual encoding (sniffed: a float WAV
  // named .flac stays a float WAV); a chosen format is that format's own encoding
  const plan = recovery
    ? undefined
    : planSave({
        source,
        soundEdited: doc.soundEdited,
        infoChanged,
        inPlace: !chosen && !!source,
        explicit,
        destination: ENCODING[id],
      })
  if (plan?.route === 'refuse')
    throw new Error(controller.t('infoNotWritten', { reason: plan.why }))
  if (plan?.route === 'keep' && source) {
    const dropped = sameLabels(state.labels, diskLabels) ? [] : ['labels']
    return { bytes: source, state, rev, dropped }
  }
  // an encode with the destination encoding's exact writer (a float WAV as float)
  const float =
    plan?.route === 'encode'
      ? plan.writer.float
      : source && soundEncoding(source) === 'wav-float32'
        ? 32
        : undefined
  let sound: Uint8Array
  try {
    sound = await withBeat(onProgress, async () =>
      quiet
        ? encode(id, await inSlices(mixSteps(doc), signal), doc.sampleRate, {
            signal,
            progress: onProgress,
            kbps,
            float,
            inPlace,
          })
        : // "Saving…" with the share encoded and a Cancel that rejects with an AbortError
          // (docs/spec/audio.md, Long actions); it paints before the mix and the encoder hold
          // the page, and an edit made meanwhile stays unsaved: the state is the one mixed
          controller.runTask(
            () => controller.t('saving'),
            async (cancel, progress) => {
              state = doc.state
              rev = revision()
              ;({ length, moved } = doc)
              return encode(id, await inSlices(mixSteps(doc), cancel), doc.sampleRate, {
                signal: cancel,
                progress: (share) => {
                  progress(share)
                  onProgress?.()
                },
                kbps,
                float,
                // an MP3 written back into itself keeps its channels and rate (Bitrate)
                inPlace,
              })
            },
          ),
    )
  } catch (error) {
    // the save's failure says why in the user's language; the project stays as it is
    if (error instanceof MixTooLongError)
      throw new Error(controller.t('mixTooLong'), { cause: error })
    if (error instanceof Error && error.message === MP3_TOO_LONG)
      throw new Error(controller.t('mp3TooLong'), { cause: error })
    throw error
  }
  // a WAV keeps the labels as cue points, `tagged` writes them as chapters elsewhere
  // (docs/spec/audio.md, Labels)
  const labelled =
    (id === 'wav' || id === 'wav24') && state.labels.length
      ? (await import('@gladoffice/audio-core/wav-labels')).withWavLabels(sound, state.labels)
      : sound
  // the Info the format holds is in the file as asked, or the save is refused; what it
  // cannot hold is left out and named; into the file itself nothing may be left out (Tags);
  // a FLAC from a FLAC carries its cover art. The labels are the mixed state's, as the sound is
  const marked = { labels: state.labels, sampleRate: doc.sampleRate, length }
  const { channelCount, sampleRate, speakers } = doc
  const from = { channelCount, sampleRate, speakers, moved }
  const how = { toSource: inPlace, source: tagSource ?? source, from, marked }
  const out = tagged(labelled, state.meta, how)
  return { bytes: out.bytes, state, rev, dropped: out.dropped }
}

/**
 * A recovery copy, the WAV `wav` of the sound file `source` named `name` (docs/spec/audio.md,
 * Recovery): with the file's tags and cover kept in it (`keepsTags`), so a restored tab's Save
 * writes them back; marked `saveAsFirst` where a Save of the file itself would ask where too,
 * for a coding or tags not written here. `source`: undefined for no such file on disk, and in
 * a restored tab what its own copy kept, `name` then left out.
 */
function recoveryCopy(
  wav: Uint8Array,
  source: Uint8Array | undefined,
  meta: RecoverySource['meta'],
  moved: boolean,
  name?: string,
): { bytes: Uint8Array; keepsTags?: true; saveAsFirst?: true } {
  if (!source) return { bytes: wav }
  const encoding = soundEncoding(source)
  if (
    !encoding ||
    !inPlaceWriterOf(encoding) ||
    (name !== undefined && !takesExtension(encoding, name.split('.').pop()!)) ||
    tagLoss(source)
  )
    return { bytes: wav, saveAsFirst: true }
  // a WAV's own tags are in its copy already
  if (encoding.startsWith('wav')) return { bytes: wav }
  return { bytes: withRecoverySource(wav, source, meta, moved), keepsTags: true }
}

/** what the editor takes, as one value (the editor reads it after one dynamic import) */
export const soundInfoParts = {
  chapterLabels,
  // here, as a save loads its parts from its own modules (shell.md, Idle preload)
  bitrateDialog: () => import('./ask-bitrate'),
  infoFault,
  InfoNotWritten,
  mp3Kbps,
  projectTags,
  recoveryCopy,
  recoverySource,
  sameInfo,
  sameLabels,
  soundBytes,
  soundEncoding,
  soundInfo,
  sourceTarget,
  tagLoss,
  unheld,
  writeSoundInfo,
}
