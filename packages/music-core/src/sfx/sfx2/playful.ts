// SPDX-License-Identifier: Apache-2.0
/** Cartoon moments, toys and play, small everyday handling (docs/spec/sound-effects.md). */
import type { Sfx1Module } from '../sfx1/types'
import { cartoonMoments } from './playful-cartoon'
import { handling } from './playful-handling'
import { toys } from './playful-toys'

export const playful: Sfx1Module[] = [...cartoonMoments, ...toys, ...handling]
