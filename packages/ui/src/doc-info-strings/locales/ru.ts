// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Авторы',
  authorName: 'Имя',
  authorRole: 'Роль',
  addAuthor: 'Добавить автора',
  removeAuthor: 'Удалить',
  description: 'Описание',
  language: 'Язык',
  languageError: 'Укажите языковые теги, например en или zh-Hans, через запятую.',
  limitError: 'Допускается не более 100 записей длиной до 4 096 знаков каждая.',
  license: 'Лицензия',
  licenseError: 'Используйте выражение лицензии SPDX, например CC-BY-4.0 или MIT OR Apache-2.0.',
  licenseText: 'Текст лицензии',
  source: 'Источник',
  roleAuthor: 'Автор',
  roleComposer: 'Композитор',
  roleLyricist: 'Автор текста',
  roleArranger: 'Аранжировщик',
  roleArtist: 'Исполнитель',
  roleEditor: 'Редактор',
  roleTranslator: 'Переводчик',
  roleIllustrator: 'Иллюстратор',
} satisfies Record<keyof typeof en, string>
