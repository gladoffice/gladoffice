// SPDX-License-Identifier: Apache-2.0
import type { SoundOutputError } from '@gladoffice/platform/sound-output'

/**
 * What Music, its library and the Audio editor say when the browser opens no sound output.
 * The words load on that failure; offline before they came, the error's own English stands in.
 */
export const soundOutputText = (error: SoundOutputError, lang: string): Promise<string> =>
  import('./sound-output/strings')
    .then(({ noSoundOutput }) => noSoundOutput(lang))
    .catch(() => error.message)
