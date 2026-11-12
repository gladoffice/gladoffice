// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'מחברת',
  emptyNotebook: 'במחברת זו אין תאים',
  htmlOutput: 'פלט HTML',
  notNotebook: 'קובץ זה אינו מחברת Jupyter שניתן לקרוא',
} satisfies Record<keyof typeof en, string>
