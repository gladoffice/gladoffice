// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Блокнот',
  emptyNotebook: 'В этом блокноте нет ячеек',
  htmlOutput: 'Вывод HTML',
  notNotebook: 'Этот файл не является блокнотом Jupyter, который можно прочитать',
} satisfies Record<keyof typeof en, string>
