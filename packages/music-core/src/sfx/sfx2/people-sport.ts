// SPDX-License-Identifier: Apache-2.0
/** People, sport and school sounds (docs/spec/sound-effects.md), in the library's order. */
import type { Sfx1Module } from '../sfx1/types'
import { body } from './people-sport-body'
import { sport } from './people-sport-games'
import { school } from './people-sport-school'
import { voices } from './people-sport-voices'

export const peopleSport: Sfx1Module[] = [...voices, ...body, ...sport, ...school]
