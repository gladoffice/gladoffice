// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Datum',
  chooseDate: 'Kies een datum',
  previousMonth: 'Vorige maand',
  nextMonth: 'Volgende maand',
  time: 'Tijd in {city}',
  now: 'Nu',
  copy: 'Tijden op dit moment in alle steden kopiëren',
  add: 'Voeg een stad, land of regio toe',
  nothingFound:
    'Geen stad gevonden. Probeer een grotere stad in de buurt of zoek op land of regio.',
  yourTime: 'Jouw tijd',
  remove: '{city} verwijderen',
  workingHours: 'Werktijd van {from} tot {to}',
  everyone: 'Overlappende werktijd',
  nobody: 'De werktijden van alle steden overlappen nergens.',
  forward: 'Op {date} gaat de klok {time} vooruit',
  back: 'Op {date} gaat de klok {time} achteruit',
} satisfies Record<keyof typeof en, string>
