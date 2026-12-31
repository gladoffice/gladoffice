// SPDX-License-Identifier: Apache-2.0
import type { Sfx1Module } from '../sfx1/types'
import { office } from './devices-office'
import { phones } from './devices-phones'
import { screens } from './devices-screens'

/** Telephones, devices old and new, office tools (docs/spec/sound-effects.md) */
export const devices: Sfx1Module[] = [...phones, ...screens, ...office]
