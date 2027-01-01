// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Data',
  chooseDate: 'Scegli una data',
  previousMonth: 'Mese precedente',
  nextMonth: 'Mese successivo',
  time: 'Ora a {city}',
  now: 'Adesso',
  copy: 'Copia l’ora in tutte le città',
  add: 'Aggiungi una città, un paese o una regione',
  nothingFound:
    'Nessuna città trovata. Prova con una città vicina più grande, il paese o la regione.',
  yourTime: 'Ora locale',
  remove: 'Rimuovi {city}',
  workingHours: 'Orario di lavoro, dalle {from} alle {to}',
  everyone: 'Orario di lavoro in comune',
  nobody: 'Non ci sono fasce di lavoro in comune.',
  forward: 'Il {date} le lancette avanzano di {time}',
  back: 'Il {date} le lancette tornano indietro di {time}',
} satisfies Record<keyof typeof en, string>
