// SPDX-License-Identifier: Apache-2.0
// The audio area's headless export routes (exports/types.ts): data only, loaded at startup.
// A sound file into another sound format by the code of `audio render` (docs/spec/conversions.md,
// Export front door).
import type { OptionDef } from '../registry'
import type { ExportArea } from './types'

/**
 * The sound files the CLI decodes itself (formats/audio.ts, decodeAudioFile). A decoder for
 * another format (MP3, M4A) adds its extension here and its routes follow.
 */
export const AUDIO_SOURCES: readonly string[] = ['wav', 'flac']
/** what `audio render` writes (formats/audio.ts, RENDER_FORMATS) */
export const AUDIO_TARGETS: readonly string[] = ['wav', 'flac', 'mp3']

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
    description: 'sound: MP3 bitrate, an MPEG-1 rate from 32 to 320 (default 192)',
  },
]

export const AUDIO_EXPORTS: ExportArea = {
  name: 'audio',
  routes: Object.fromEntries(
    AUDIO_SOURCES.map((from) => [from, AUDIO_TARGETS.filter((to) => to !== from)]),
  ),
  notes: [
    `${AUDIO_SOURCES.join(',')} → ${AUDIO_TARGETS.join(', ')} (the mix, as \`audio render\` writes it; --bits, --bitrate)`,
  ],
  load: () => import('./audio'),
}
