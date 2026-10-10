// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Правки в очереди',
  count: '{count} / {max}',
  locate: 'Найти фрагмент',
  edit: 'Изменить инструкцию',
  instruction: 'Инструкция',
  discard: 'Удалить правку из очереди',
  clear: 'Очистить очередь',
  confirmClear: 'Удалить все правки из очереди? Количество: {count}',
  send: 'Отправить правки из очереди',
  orphan: 'Исходный фрагмент больше недоступен.',
  unavailable: 'Не удалось подготовить правки из очереди. Проверьте очередь и попробуйте снова.',
  fold: 'Показать или скрыть правки в очереди',
} satisfies AgentPanelQueueStrings
