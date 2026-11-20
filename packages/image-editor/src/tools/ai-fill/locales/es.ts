// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Borra un objeto o una mancha con un modelo de IA. Se descarga al usarlo por primera vez (unos 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
