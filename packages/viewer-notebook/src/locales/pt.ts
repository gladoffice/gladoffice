// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Este notebook não tem células',
  htmlOutput: 'Saída HTML',
  notNotebook: 'Este arquivo não é um notebook Jupyter que possa ser lido',
} satisfies Record<keyof typeof en, string>
