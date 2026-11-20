// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Pomocí modelu AI odstraňte z obrázku nežádoucí objekt nebo vadu. Při prvním použití se model stáhne (asi 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
