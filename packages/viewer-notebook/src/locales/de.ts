// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Dieses Notebook enthält keine Zellen',
  htmlOutput: 'HTML-Ausgabe',
  notNotebook: 'Diese Datei ist kein lesbares Jupyter-Notebook',
} satisfies Record<keyof typeof en, string>
