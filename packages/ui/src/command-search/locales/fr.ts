// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Rechercher des commandes',
  placeholder: 'Rechercher des commandes',
  results: 'Commandes',
  noResults: 'Aucun résultat',
  resultCount: '{count, plural, one {# résultat} many {# résultats} other {# résultats}}',
  shortcut: 'Raccourci : {key}',
  contextMenu: 'Dans le menu contextuel (clic droit)',
  unavailable: 'Indisponible ici pour le moment',
  runCommand: 'Exécuter la commande',
  quickAccess: 'Accès rapide',
  saveAsType: 'Enregistrer au format {format}',
  topBar: 'Barre supérieure',
} satisfies Record<keyof typeof en, string>
