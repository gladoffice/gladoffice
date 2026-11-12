// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Notebook ini tidak memiliki sel',
  htmlOutput: 'Output HTML',
  notNotebook: 'File ini bukan notebook Jupyter yang dapat dibaca',
} satisfies Record<keyof typeof en, string>
