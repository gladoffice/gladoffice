// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Impossibile leggere la formula. Controlla il codice LaTeX.',
  unknownCommand: 'Comando sconosciuto «{name}» al carattere {n}.',
  unknownEnvironment: 'Ambiente sconosciuto «{name}» al carattere {n}.',
  missingClose: '«{name}» al carattere {n} non è stato chiuso.',
  unmatchedClose: 'Manca l’apertura corrispondente a «{name}» al carattere {n}.',
  missingArgument: '«{name}» al carattere {n} richiede un argomento.',
  missingEnd: 'L’ambiente «{name}» al carattere {n} non è stato chiuso.',
  badDelimiter: '«{name}» al carattere {n} non può essere usato come parentesi.',
  unexpected: 'Trovato «{name}» inatteso al carattere {n}.',
} satisfies Record<keyof typeof en, string>
