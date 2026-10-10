// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/ru.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'ИИ-проверка',
    prompt:
      'Проверьте этот лист на проблемы: 1) ошибки формул (#REF!, #DIV/0! и т. д.), диапазоны, не охватывающие все данные, пропущенные столбцы в итоговых строках; 2) числа и текст в одном столбце, разнобой в форматах дат, явные выбросы и повторяющиеся строки; 3) итоги, не совпадающие с детализацией, столбцы процентов, не дающие в сумме 100%. Перечислите найденные проблемы и предложите исправления',
  },
  'sheets.analyze': {
    label: 'ИИ-анализ',
    prompt:
      'Проанализируйте данные на этом листе и кратко изложите ключевые выводы, тенденции и аномалии',
  },
  'sheets.translate': {
    label: 'Перевод',
    prompt: 'Переведи текст выделенного диапазона на {language} и запиши перевод в те же ячейки.',
  },
} satisfies AgentPanelSheetsPresetStrings
