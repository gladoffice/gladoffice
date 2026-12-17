// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Поиск команд',
  placeholder: 'Поиск команд',
  results: 'Команды',
  noResults: 'Ничего не найдено',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'Сочетание клавиш: {key}',
  contextMenu: 'В контекстном меню',
  unavailable: 'Сейчас здесь недоступно',
  runCommand: 'Выполнить команду',
  quickAccess: 'Быстрый доступ',
  saveAsType: 'Сохранить как {format}',
  topBar: 'Верхняя панель',
} satisfies Record<keyof typeof en, string>
