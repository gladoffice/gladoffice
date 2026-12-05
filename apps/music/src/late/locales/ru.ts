// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'По ширине (до 100 %)',
  regions: 'Переключиться между верхней панелью и редактором',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Записать мелодию',
  humCountIn: 'Начните петь после отсчёта: {beats}',
  humRecording: 'Идёт запись. Напойте одну мелодическую линию со словами или без них.',
  humLevel: 'Уровень входного сигнала',
  humStop: 'Остановить',
  humAnalysing: 'Распознавание мелодии…',
  humSummary: 'Нот: {notes}, тактов: {bars}, тональность исполнения: {key}',
  humPreview: 'Распознанные ноты по тактам',
  humGrid: 'Сетка',
  humEighths: 'Восьмые',
  humSixteenths: 'Шестнадцатые',
  humOctave: 'Октава',
  humOctaveDown: 'На октаву ниже',
  humOctaveUp: 'На октаву выше',
  humAsSung: 'Как спето',
  humAsSungTooltip:
    'Записать ноты так, как они были спеты, не подстраивая их под гамму выбранной тональности',
  humToKey: 'Транспонировать в тональность партитуры ({key})',
  humInsert: 'Вставить',
  humAgain: 'Записать ещё раз',
  humDenied:
    'Доступ к микрофону запрещён. Разрешите этому сайту использовать микрофон в настройках браузера и попробуйте снова.',
  humNoMicrophone: 'Микрофон не найден. Подключите его и попробуйте снова.',
  humUnsupported: 'Этот браузер не поддерживает запись с микрофона.',
  humNothing:
    'Не удалось распознать мелодию. Попробуйте спеть или напеть чуть громче, по одной ноте.',
  humFailed: 'Не удалось записать мелодию: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
