// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'ИИ-помощник',
  close: 'Закрыть панель ИИ',
  conversation: 'Диалог',
  you: 'Вы',
  assistant: 'Помощник',
  empty: 'Задайте вопрос или опишите изменение в этом документе.',
  prompt: 'Ваше сообщение',
  placeholder: 'Что вы хотите сделать?',
  send: 'Отправить',
  stop: 'Остановить',
  preparing: 'Подготовка запроса…',
  running: 'Выполняется…',
  stopping: 'Остановка и проверка выполненных изменений…',
  indeterminate: 'Состояние изменений неизвестно. Проверьте его, прежде чем продолжить.',
  disposed: 'Этот сеанс документа закрыт.',
  reconcile: 'Проверить состояние изменений',
  attach: 'Прикрепить файлы',
  attaching: 'Подготовка вложений…',
  attachments: 'Вложения',
  removeAttachment: 'Удалить {name}',
  selection: 'Выбранный контекст',
  clearSelection: 'Очистить выбранный контекст',
  queue: 'Очередь выделений',
  useSelection: 'Использовать {name}',
  removeSelection: 'Удалить выделение {name} из очереди',
  presets: 'Предлагаемые запросы',
  restorePrompt: 'Использовать последний запрос',
  changes: 'Изменения',
  changeCount: 'Изменения: {count}',
  undoTool: 'Отменить изменение',
  undoRun: 'Отменить изменения запроса',
  undoPending: 'Отмена…',
  undone: 'Отменено',
  undoConflict: 'Эти изменения пересекаются с последующей работой. Ничего не отменено.',
  undoExpired: 'Эти изменения больше нельзя отменить.',
  undoIndeterminate: 'Состояние отмены неизвестно. Проверьте его, прежде чем продолжить.',
  undoTailOnly: 'Отмена доступна, только пока эти изменения остаются последними.',
  requestFailed: 'Не удалось выполнить запрос. Неотправленный черновик сохранён.',
  attachmentFailed: 'Не удалось подготовить вложения.',
  actionFailed: 'Не удалось выполнить действие.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Настройте поставщика в настройках, чтобы отправить новый запрос.',
  tools: 'Активность инструментов',
  toolRunning: 'Выполняется {name}…',
  toolFailed: 'Ошибка инструмента',
  keyboardHint: 'Enter — отправить · Shift+Enter — новая строка · Esc — остановить',
  noSaveNote: 'Изменения ИИ не сохраняются автоматически.',
  copyReply: 'Копировать ответ',
  copied: 'Скопировано',
  continue: 'Продолжить',
  incomplete: 'Ответ оборвался до завершения.',
  trackRevisions: 'Записывать правки ИИ как исправления',
} satisfies AgentPanelStrings
