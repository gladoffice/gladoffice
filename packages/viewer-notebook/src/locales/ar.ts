// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'دفتر ملاحظات',
  emptyNotebook: 'لا يحتوي دفتر الملاحظات هذا على خلايا',
  htmlOutput: 'مخرجات HTML',
  notNotebook: 'هذا الملف ليس دفتر Jupyter يمكن قراءته',
} satisfies Record<keyof typeof en, string>
