// SPDX-License-Identifier: Apache-2.0
// A built-in sound as a file (docs/spec/libraries.md, 4): the sound rendered at 48 kHz, as
// the Audio editor's Sound effects insert renders it, written as a WAV file named after it,
// for a new Audio tab, an applied document or a design editor's insert.
import type { OfficeFile } from '@gladoffice/platform'
import { loadSfx, sfxWav } from '@gladoffice/music-core/sfx'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'

/** the rate a sound from the library is rendered at: a new Audio document's */
export const SOUND_FILE_RATE = 48_000

/** the sound `id` as a WAV file named `<name>.wav` */
export async function soundFile(id: SfxId, name: string): Promise<OfficeFile> {
  await loadSfx([id])
  return {
    id: crypto.randomUUID(),
    name: `${name}.wav`,
    // the sounds' own WAV writer, not the Audio editor's: this chunk shares nothing with the
    // editor's first open (its request budget)
    bytes: sfxWav(id, SOUND_FILE_RATE),
    mimeType: 'audio/wav',
    lastModified: Date.now(),
  }
}
