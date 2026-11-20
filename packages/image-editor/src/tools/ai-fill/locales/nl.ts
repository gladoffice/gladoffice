// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Verwijder met een AI-model een object of oneffenheid. Het model wordt bij het eerste gebruik gedownload (ongeveer 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
