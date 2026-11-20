// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Entfernt Objekte oder Bildfehler mit einem KI-Modell. Beim ersten Einsatz wird das Modell heruntergeladen (ca. 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
