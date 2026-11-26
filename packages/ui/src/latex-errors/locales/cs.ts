// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Vzorec nelze přečíst. Zkontrolujte zápis v jazyce LaTeX.',
  unknownCommand: 'Neznámý příkaz „{name}“ na pozici {n}.',
  unknownEnvironment: 'Neznámé prostředí „{name}“ na pozici {n}.',
  missingClose: '„{name}“ na pozici {n} není uzavřeno.',
  unmatchedClose: 'Pro „{name}“ na pozici {n} chybí odpovídající otevírací znak.',
  missingArgument: '„{name}“ na pozici {n} vyžaduje argument.',
  missingEnd: 'Prostředí „{name}“ na pozici {n} není ukončeno.',
  badDelimiter: '„{name}“ na pozici {n} nelze použít jako závorku.',
  unexpected: 'Neočekávaný prvek „{name}“ na pozici {n}.',
} satisfies Record<keyof typeof en, string>
