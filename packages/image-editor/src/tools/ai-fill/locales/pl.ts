// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Usuń obiekt lub drobną niedoskonałość obrazu za pomocą modelu AI. Przy pierwszym użyciu model zostanie pobrany (około 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
