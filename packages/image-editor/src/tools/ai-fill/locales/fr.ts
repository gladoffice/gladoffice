// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Supprimez un objet ou un défaut à l’aide d’un modèle d’IA. Il se télécharge à la première utilisation (environ 14 MB).',
} satisfies Record<keyof typeof en, string>
