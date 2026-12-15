// SPDX-License-Identifier: Apache-2.0
// The music area's headless export routes (exports/types.ts): data only, loaded at startup.
// A song as sound or as its score by the code of `music render` (docs/spec/conversions.md,
// Export front door).
import type { OptionDef } from '../registry'
import type { ExportArea } from './types'

/** what `music render` writes outside the app (formats/music.ts, RENDER_FORMATS without ogg) */
export const MUSIC_TARGETS: readonly string[] = ['wav', 'mp3', 'm4a', 'flac', 'pdf', 'svg', 'png']

/** `music render`'s own options beside --bits */
export const MUSIC_OPTIONS: readonly OptionDef[] = [
  {
    name: 'start',
    value: 'seconds',
    description: 'music → sound, video → gif: start at this second (default 0)',
  },
  {
    name: 'end',
    value: 'seconds',
    description: 'music → sound, video → gif: stop at this second (default: the end)',
  },
  {
    name: 'no-accompaniment',
    description: 'music → pdf/svg/png: the notes tracks only, without the auto tracks',
  },
]

export const MUSIC_EXPORTS: ExportArea = {
  name: 'music',
  routes: { gladmusic: MUSIC_TARGETS },
  notes: [
    'gladmusic → wav, mp3, m4a, flac (the mix; --bits, --start, --end), pdf, svg, png (the score, png in a local Chrome; --no-accompaniment), as `music render` writes them',
  ],
  load: () => import('./music'),
}
