// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Datum',
  chooseDate: 'Vybrat datum',
  previousMonth: 'Předchozí měsíc',
  nextMonth: 'Další měsíc',
  time: 'Čas ve městě {city}',
  now: 'Teď',
  copy: 'Kopírovat čas ve všech městech',
  add: 'Přidat město, zemi nebo oblast',
  nothingFound: 'Žádné město nebylo nalezeno. Zkuste větší město v okolí nebo zemi či oblast.',
  yourTime: 'Váš čas',
  remove: 'Odebrat: {city}',
  workingHours: 'Pracovní doba od {from} do {to}',
  everyone: 'Společná pracovní doba',
  nobody: 'Města nemají žádnou společnou pracovní dobu.',
  forward: 'Posun času vpřed: {time} ({date})',
  back: 'Posun času zpět: {time} ({date})',
} satisfies Record<keyof typeof en, string>
