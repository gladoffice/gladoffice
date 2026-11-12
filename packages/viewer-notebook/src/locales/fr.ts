// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Ce notebook ne contient aucune cellule',
  htmlOutput: 'Sortie HTML',
  notNotebook: 'Ce fichier n’est pas un notebook Jupyter lisible',
} satisfies Record<keyof typeof en, string>
