// SPDX-License-Identifier: Apache-2.0
// The audio area's headless export routes (exports/types.ts): data only, loaded at startup.
// A sound file into another sound format by the code of `audio render` (docs/spec/conversions.md,
// Export front door).
import type { OptionDef } from '../registry'
import type { ExportArea } from './types'

/** the sound files the CLI decodes in Node (formats/audio.ts, decodeAudioFile) */
const NODE_DECODED = ['wav', 'flac']
/**
 * the ones the Audio editor's decoder opens in the local browser (formats/audio-decode.ts),
 * a video's sound among them (docs/spec/audio.md, Opens)
 */
const BROWSER_DECODED = ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'mp4', 'webm']
/** every sound file `audio` and convert read; a new decoder adds its extension and its routes follow */
export const AUDIO_SOURCES: readonly string[] = [...NODE_DECODED, ...BROWSER_DECODED]
/** what `audio render` writes (formats/audio.ts, RENDER_FORMATS) */
export const AUDIO_TARGETS: readonly string[] = ['wav', 'flac', 'mp3', 'm4a']

/** the options of a sound output, also `audio render`'s and `music render`'s */
export const AUDIO_OPTIONS: readonly OptionDef[] = [
  {
    name: 'bits',
    value: '16|24',
    description: "sound: WAV or FLAC bit depth (default: the source's; music: 16, FLAC 24)",
  },
  {
    name: 'bitrate',
    value: 'kbps',
    description:
      'sound: MP3 bitrate, an MPEG-1 rate from 32 to 320 (default 192); M4A is AAC-LC at 192',
  },
]

export const AUDIO_EXPORTS: ExportArea = {
  name: 'audio',
  routes: Object.fromEntries(
    AUDIO_SOURCES.map((from) => [from, AUDIO_TARGETS.filter((to) => to !== from)]),
  ),
  notes: [
    `${AUDIO_SOURCES.join(',')} → ${AUDIO_TARGETS.join(', ')} (the mix, as \`audio render\` writes it; ${BROWSER_DECODED.join(', ')} decoded in a local Chrome; --bits, --bitrate)`,
  ],
  load: () => import('./audio'),
}
