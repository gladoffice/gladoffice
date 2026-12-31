// SPDX-License-Identifier: Apache-2.0
/**
 * A built-in loop on a page (docs/spec/living-photo.md, 4.5): an ordinary looping audio clip
 * whose WAV says which sound it is, so nothing else has to be stored and a file that went
 * through PowerPoint still has it.
 */
import { isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
import type { CanvasElement } from '../types'

/** the mark is the file's last chunk (music-core's `sfxWav`): the megabyte before is not read */
const TAIL = 160

/** the built-in loop a clip plays over and over; undefined for any other element */
export function loopSoundOf(el: CanvasElement): SfxId | undefined {
  if (el.type !== 'media' || el.kind !== 'audio' || !el.loop) return undefined
  if (!/^data:audio\/(?:x-|vnd\.)?wave?;base64,/.test(el.src)) return undefined
  const coded = el.src.slice(-TAIL)
  try {
    const id = /gladoffice-sfx:([a-z0-9-]+-loop)/.exec(atob(coded))?.[1]
    return isSfxId(id) ? id : undefined
  } catch {
    return undefined
  }
}
