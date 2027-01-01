// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  noSoundOutput:
    'Le navigateur n’a pas pu ouvrir de sortie audio. Branchez des haut-parleurs ou un casque et réessayez.',
} satisfies Record<keyof typeof en, string>
