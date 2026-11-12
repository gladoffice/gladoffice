// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Режимы просмотра шрифта',
  info: 'Сведения',
  sample: 'Образец',
  glyphs: 'Глифы',
  family: 'Семейство',
  style: 'Начертание',
  version: 'Версия',
  designer: 'Дизайнер',
  license: 'Лицензия',
  glyphCount: 'Глифы',
  unitsPerEm: 'Единиц на em',
  scripts: 'Системы письма',
  axes: 'Оси вариативности',
  sampleText: 'Текст образца',
  sampleDefault: 'Съешь же ещё этих мягких французских булок, да выпей чаю',
  noGlyphs: 'В этом шрифте нет ни одного символа.',
  copied: 'Скопировано: {char}',
  unknown: 'Этот файл не является шрифтом, который GladOffice может прочитать.',
  collection: 'Коллекции шрифтов не поддерживаются.',
  corrupt: 'Шрифт повреждён и не может быть прочитан.',
} satisfies Record<keyof typeof en, string>
