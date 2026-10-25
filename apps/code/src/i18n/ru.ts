// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Перенос строк',
  preview: 'Предпросмотр',
  find: 'Найти',
  syntax: 'Синтаксис',
  plainText: 'Обычный текст',
  position: 'Стр. {line}, стлб. {col}',
  print: 'Печать…',
  exportWord: 'Экспортировать в Word…',
  checkSpelling: 'Проверка орфографии',
  outline: 'Структура',
  noHeadings: 'Заголовков пока нет',
  diagram: 'Диаграмма',
  previewOf: 'Предпросмотр: {name}',
  remoteNotLoaded: 'При предпросмотре содержимое с других сайтов не загружается.',
  editorLabel: 'Текст: {name}',
  notText:
    '«{name}» — не текстовый файл в кодировке UTF-8 или UTF-16, поэтому его нельзя редактировать здесь.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
