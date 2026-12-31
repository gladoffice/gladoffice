// SPDX-License-Identifier: Apache-2.0
/** The animal sounds (docs/spec/sound-effects.md): pets and farm, birds, then the wild. */
import { birds } from './animals-birds'
import { homeAnimals } from './animals-home'
import type { Sfx2Sound } from './animals-kit'
import { wildAnimals } from './animals-wild'

export const animals: Sfx2Sound[] = [...homeAnimals, ...birds, ...wildAnimals]
