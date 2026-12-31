// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Элементы архива',
  filter: 'Фильтр',
  extract: 'Извлечь',
  extractAll: 'Извлечь всё',
  name: 'Имя',
  size: 'Размер',
  packed: 'Сжатый размер',
  modified: 'Изменён',
  empty: 'Этот архив пуст.',
  noMatch: 'Подходящих элементов нет.',
  tooLarge: 'Слишком большой для распаковки',
  unpacking: 'Распаковка {name}…',
  extracting: 'Извлечение: {done} из {total}…',
  extracted:
    '{count, plural, one {Извлечён # файл.} few {Извлечено # файла.} many {Извлечено # файлов.} other {Извлечено # файла.}}',
  encrypted: 'Этот архив зашифрован и не может быть открыт.',
  rar: 'Архивы RAR не поддерживаются.',
  unknown: 'Этот файл не является архивом, который GladOffice может прочитать.',
  corrupt: 'Архив повреждён и не может быть прочитан.',
  method: 'Этот элемент сжат способом, который GladOffice не может распаковать.',
  tooLargeEntry: 'Этот элемент слишком большой для распаковки.',
  tooLargeArchive: 'Этот архив слишком большой для открытия.',
  skipped:
    '{count, plural, one {Не удалось распаковать # элемент, он пропущен:} few {Не удалось распаковать # элемента, они пропущены:} many {Не удалось распаковать # элементов, они пропущены:} other {Не удалось распаковать # элемента, они пропущены:}} {names}',
} satisfies Record<keyof typeof en, string>
