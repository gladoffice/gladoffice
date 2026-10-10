// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const ru = {
  aiOpenAssistant: 'Открыть ИИ-помощника',
  aiAskBtn: 'Спросить ИИ',
  aiCheckBtn: 'ИИ-проверка',
  aiCheckPrompt:
    'Проверьте этот лист на проблемы: 1) ошибки формул (#REF!, #DIV/0! и т. д.), диапазоны, не охватывающие все данные, пропущенные столбцы в итоговых строках; 2) числа и текст в одном столбце, разнобой в форматах дат, явные выбросы и повторяющиеся строки; 3) итоги, не совпадающие с детализацией, столбцы процентов, не дающие в сумме 100%. Перечислите найденные проблемы и предложите исправления',
  aiAnalyzeBtn: 'ИИ-анализ',
  aiAnalyzePrompt:
    'Проанализируйте данные на этом листе и кратко изложите ключевые выводы, тенденции и аномалии',
  aiComposerPlaceholder: 'Попросите ИИ проанализировать или изменить эту книгу…',
  aiSend: 'Отправить',
  aiCancel: 'Отмена',
  aiToolWorkbookContext: 'Чтение сведений о книге',
  aiToolReadRange: 'Чтение диапазона',
  aiToolReadRangeOf: 'Чтение диапазона {range}',
  aiToolAggregate: 'Агрегация диапазона',
  aiToolAggregateOf: 'Агрегация диапазона {range}',
  aiToolLoadGuide: 'Загрузка руководства',
  aiToolLoadGuideOf: 'Загрузка руководств {names}',
  aiToolReadFormats: 'Чтение форматов',
  aiToolReadFormatsOf: 'Чтение форматов {range}',
  aiToolSheetFeatures: 'Чтение состояния функций листа',
  aiToolReadCells: 'Чтение ячеек',
  aiToolReadCellsCount: 'Чтение {count} ячеек',
  aiToolPropose: 'Создание предварительного просмотра изменений',
  aiToolCreateDocument: 'Создание нового файла',
  aiToolCreatedDocument: 'Создан {name}',
  aiToolFindCells: 'Поиск ячеек',
  aiToolFindCellsOf: 'Поиск «{query}» ({count} совпадений)',
  aiToolFindErrors: 'Поиск ошибок в формулах ({count})',
  aiToolSelectRange: 'Выделение диапазона',
  aiToolSelectRangeOf: 'Выделен {range}',
  aiToolTracePrecedents: 'Влияющие ячейки',
  aiToolTracePrecedentsOf: 'Влияющие ячейки для {address}',
  aiToolTraceDependents: 'Зависимые ячейки',
  aiToolTraceDependentsOf: 'Зависимые ячейки для {address} ({count})',
} satisfies Record<keyof typeof zh, string>
