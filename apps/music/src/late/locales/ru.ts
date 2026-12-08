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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Длительности нот',
  noteValuesDouble: 'Удвоить',
  noteValuesHalve: 'Уменьшить вдвое',
  noteValuesTooShort:
    'Некоторые ноты уже имеют минимальную допустимую длительность (64-е). Уменьшить длительности вдвое не получится.',
  noteValuesTuplet: 'Особая группа деления пересечёт тактовую черту. Сначала измените эту группу.',
  noteValuesRefused: 'Здесь нельзя изменить длительности нот.',
} satisfies Record<keyof typeof en, string>
