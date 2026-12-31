// SPDX-License-Identifier: Apache-2.0
/** History and handcraft, adventure, and the future (docs/spec/sound-effects.md). */
import type { Sfx1Module } from '../sfx1/types'
import { craft } from './adventure-craft'
import { future } from './adventure-future'
import { quest } from './adventure-quest'

export const adventure: Sfx1Module[] = [...craft, ...quest, ...future]
