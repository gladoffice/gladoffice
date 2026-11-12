// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Tento notebook neobsahuje žádné buňky',
  htmlOutput: 'Výstup HTML',
  notNotebook: 'Tento soubor není notebook Jupyter, který lze přečíst',
} satisfies Record<keyof typeof en, string>
