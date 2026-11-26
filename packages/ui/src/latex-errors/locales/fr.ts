// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Impossible de lire cette formule. Vérifiez le code LaTeX.',
  unknownCommand: 'Commande inconnue « {name} » au caractère {n}.',
  unknownEnvironment: 'Environnement inconnu « {name} » au caractère {n}.',
  missingClose: '« {name} » au caractère {n} n’est pas fermé.',
  unmatchedClose: '« {name} » au caractère {n} n’a pas d’ouverture correspondante.',
  missingArgument: 'Il manque un argument à « {name} » au caractère {n}.',
  missingEnd: 'L’environnement « {name} » au caractère {n} n’est pas terminé.',
  badDelimiter: '« {name} » au caractère {n} ne peut pas servir de délimiteur.',
  unexpected: '« {name} » est inattendu au caractère {n}.',
} satisfies Record<keyof typeof en, string>
