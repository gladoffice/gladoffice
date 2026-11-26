// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Deze formule kan niet worden gelezen. Controleer de LaTeX-code.',
  unknownCommand: 'Onbekend commando ‘{name}’ op positie {n}.',
  unknownEnvironment: 'Onbekende omgeving ‘{name}’ op positie {n}.',
  missingClose: 'Bij ‘{name}’ op positie {n} ontbreekt de afsluiting.',
  unmatchedClose: 'Bij ‘{name}’ op positie {n} ontbreekt de bijbehorende opening.',
  missingArgument: '‘{name}’ op positie {n} heeft een argument nodig.',
  missingEnd: 'De omgeving ‘{name}’ op positie {n} is niet afgesloten.',
  badDelimiter: '‘{name}’ op positie {n} kan niet als haakje worden gebruikt.',
  unexpected: 'Onverwacht ‘{name}’ op positie {n}.',
} satisfies Record<keyof typeof en, string>
