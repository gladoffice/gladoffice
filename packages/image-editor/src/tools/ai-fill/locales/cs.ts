// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Pomocí modelu AI odstraňte z obrázku nežádoucí objekt nebo vadu. Při prvním použití se model stáhne (asi 14 MB).',
} satisfies Record<keyof typeof en, string>
