// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Data',
  chooseDate: 'Wybierz datę',
  previousMonth: 'Poprzedni miesiąc',
  nextMonth: 'Następny miesiąc',
  time: 'Czas lokalny: {city}',
  now: 'Teraz',
  copy: 'Kopiuj czas we wszystkich miastach dla tej chwili',
  add: 'Dodaj miasto, kraj lub region',
  nothingFound:
    'Nie znaleziono miasta. Wyszukaj większe miasto w pobliżu lub jego kraj albo region.',
  yourTime: 'Twój czas',
  remove: 'Usuń {city}',
  workingHours: 'Godziny pracy: od {from} do {to}',
  everyone: 'Wspólne godziny pracy',
  nobody: 'Nie ma godzin pracy wspólnych dla wszystkich miast.',
  forward: 'Zmiana czasu {date}: o {time} do przodu',
  back: 'Zmiana czasu {date}: o {time} do tyłu',
} satisfies Record<keyof typeof en, string>
