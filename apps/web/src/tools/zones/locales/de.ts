// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Datum',
  chooseDate: 'Datum wählen',
  previousMonth: 'Vorheriger Monat',
  nextMonth: 'Nächster Monat',
  time: 'Uhrzeit in {city}',
  now: 'Jetzt',
  copy: 'Uhrzeit für alle Städte kopieren',
  add: 'Stadt, Land oder Region hinzufügen',
  nothingFound:
    'Keine Stadt gefunden. Suchen Sie nach einer größeren Stadt in der Nähe oder nach dem Land oder der Region.',
  yourTime: 'Ihre Ortszeit',
  remove: '{city} entfernen',
  workingHours: 'Arbeitszeit von {from} bis {to}',
  everyone: 'Gemeinsame Arbeitszeit',
  nobody: 'Es gibt keine gemeinsame Arbeitszeit für alle Städte.',
  forward: 'Uhr wird am {date} um {time} vorgestellt',
  back: 'Uhr wird am {date} um {time} zurückgestellt',
} satisfies Record<keyof typeof en, string>
