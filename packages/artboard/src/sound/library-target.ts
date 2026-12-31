// SPDX-License-Identifier: Apache-2.0
/**
 * The Sound menu that opened the sound library (docs/spec/libraries.md, 5, `into: 'effect'`):
 * what a chosen sound is given to, until that menu goes.
 */
import type { SfxId } from '@gladoffice/music-core/sfx-ids'

type Target = (sound: SfxId) => void
let target: Target | undefined

export const setSoundTarget = (next: Target): void => void (target = next)

/** the menu went: a sound chosen for it is refused */
export const dropSoundTarget = (old: Target): void => {
  if (target === old) target = undefined
}

/** gives the sound to the menu; false when it is gone */
export function giveSound(sound: SfxId): boolean {
  target?.(sound)
  return !!target
}
