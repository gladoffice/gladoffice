// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Дата',
  chooseDate: 'Выберите дату',
  previousMonth: 'Предыдущий месяц',
  nextMonth: 'Следующий месяц',
  time: 'Местное время: {city}',
  now: 'Сейчас',
  copy: 'Копировать время на этот момент во всех городах',
  add: 'Добавить город, страну или регион',
  nothingFound:
    'Город не найден. Попробуйте найти более крупный город поблизости, страну или регион.',
  yourTime: 'Ваше время',
  remove: 'Удалить: {city}',
  workingHours: 'Рабочее время: с {from} до {to}',
  everyone: 'Общее рабочее время',
  nobody: 'Нет времени, которое было бы рабочим во всех городах сразу.',
  forward: '{date} часы переведут на {time} вперёд',
  back: '{date} часы переведут на {time} назад',
} satisfies Record<keyof typeof en, string>
