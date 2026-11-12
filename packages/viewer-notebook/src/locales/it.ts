// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Questo notebook non ha celle',
  htmlOutput: 'Output HTML',
  notNotebook: 'Questo file non è un notebook Jupyter leggibile',
} satisfies Record<keyof typeof en, string>
