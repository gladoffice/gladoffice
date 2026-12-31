// SPDX-License-Identifier: Apache-2.0
/**
 * Sounds of animals, people, bells and instruments that the films asked for
 * (docs/spec/sound-effects.md, Adding sounds).
 */
import type { Sfx1Module } from '../sfx1/types'
import { lifeAnimals } from './film-life-animals'
import { lifeBirds } from './film-life-birds'
import { lifeMusic } from './film-life-music'
import { lifePeople } from './film-life-people'

export const filmLife: Sfx1Module[] = [...lifeAnimals, ...lifeBirds, ...lifePeople, ...lifeMusic]
