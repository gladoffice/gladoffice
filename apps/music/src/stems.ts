// SPDX-License-Identifier: Apache-2.0
/**
 * File › Export › Stems (docs/spec/music/interchange.md, Stems): a ZIP of one sound file per
 * track. Each stem is rendered in a short-lived Worker and encoded before the next one starts.
 */
import { soundTags, type MusicDoc } from '@gladoffice/music-core'
import { writeStems } from '@gladoffice/music-core/stem-files'
import { numberedName } from '@gladoffice/platform/numbered-name'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import type { AudioFormat } from './audio-formats'
import { lateText } from './late/strings.svelte'
import { trackName } from './names'
import type { StemReply, StemRequest } from './render-worker'
import type { MusicStrings } from './strings'

export interface StemsOptions {
  format: 'wav' | AudioFormat
  bits: 16 | 24
  /** the muted tracks too */
  muted: boolean
  /** a file is named after its track as the editor shows it */
  lang: string
  strings: MusicStrings
  /** hears the share of the stems done; it starts again when they are written a second time */
  progress: (share: number) => void
  signal?: AbortSignal
}

export interface StemsZip {
  bytes: Uint8Array
  /** the song's fields the format cannot hold */
  dropped: string[]
  /** what to tell the user when the stems had to be written at a lower level */
  lowered?: string
}

/** the encoded stems and their ZIP are both in memory, and the ZIP writer ends at 4 GB */
const ZIP_LIMIT = 2e9

/** Every stem in one ZIP, or null when no track sounds. */
export async function stemsZip(
  doc: MusicDoc,
  { format, bits, muted, lang, strings, progress, signal }: StemsOptions,
): Promise<StemsZip | null> {
  const [{ zipSync }, { encodeWav }, { encodeAudio }, { writeSoundInfo }] = await Promise.all([
    import('fflate'),
    import('@gladoffice/music-core/wav'),
    import('./audio-encode'),
    import('@gladoffice/audio-core/sound-write'),
  ])
  const cancel = signal ? { signal } : {}
  let dropped: string[] = []
  let size = 0
  const lossy = format !== 'wav' && format !== 'flac'
  const files: Record<string, [Uint8Array, { level: 0 }]> = {}
  const { count, gainDb } = await writeStems({
    lossy,
    render: async (index) => {
      const request: StemRequest = { type: 'stem', doc, index, muted, lossy }
      const { stem } = await runWorkerTask<StemReply>(
        new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' }),
        request,
        { ...cancel, progress },
      )
      return stem
    },
    keep: async (stem, index) => {
      const bytes =
        format === 'wav'
          ? encodeWav([stem.left, stem.right], stem.sampleRate, bits)
          : await encodeAudio(stem, format, cancel)
      // the song's tags, as on an export of the mix
      const tagged = writeSoundInfo(bytes, soundTags(doc.meta), { toSource: false })
      dropped = tagged.dropped
      // the stems are written again from the first when one is too loud
      size = (index ? size : 0) + tagged.bytes.length
      const total = (size / (index + 1)) * stem.count
      if (total > ZIP_LIMIT) {
        const gb = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(total / 1e9)
        throw new Error(lateText(lang, 'stemsTooBig', { gb }))
      }
      const track = doc.tracks.find((other) => other.id === stem.id)!
      const name = numberedName(index, stem.count, trackName(track, strings), 'Track')
      files[`${name}.${format}`] = [tagged.bytes, { level: 0 }]
    },
  })
  if (!count) return null
  const db = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(-gainDb)
  return {
    bytes: zipSync(files),
    dropped,
    ...(gainDb ? { lowered: lateText(lang, 'stemsLowered', { db }) } : {}),
  }
}
