// SPDX-License-Identifier: Apache-2.0
/** Places and moods as loops (docs/spec/sound-effects.md), in the library's order. */
import type { Sfx1Module } from '../sfx1/types'
import { outdoors } from './ambience-outdoors'
import { rooms } from './ambience-rooms'
import { beds, space, stage, tales } from './ambience-tales'

export const ambience: Sfx1Module[] = [...rooms, ...stage, ...outdoors, ...space, ...tales, ...beds]
