// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Dit notebook heeft geen cellen',
  htmlOutput: 'HTML-uitvoer',
  notNotebook: 'Dit bestand is geen Jupyter-notebook dat kan worden gelezen',
} satisfies Record<keyof typeof en, string>
