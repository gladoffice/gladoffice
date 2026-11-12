// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Buku nota',
  emptyNotebook: 'Buku nota ini tiada sel',
  htmlOutput: 'Output HTML',
  notNotebook: 'Fail ini bukan buku nota Jupyter yang boleh dibaca',
} satisfies Record<keyof typeof en, string>
