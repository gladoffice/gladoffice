// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Nie można odczytać wzoru. Sprawdź składnię LaTeX.',
  unknownCommand: 'Nieznane polecenie „{name}” na pozycji {n}.',
  unknownEnvironment: 'Nieznane środowisko „{name}” na pozycji {n}.',
  missingClose: 'Brak zamknięcia dla „{name}” na pozycji {n}.',
  unmatchedClose: 'Brak pasującego otwarcia dla „{name}” na pozycji {n}.',
  missingArgument: '„{name}” na pozycji {n} wymaga argumentu.',
  missingEnd: 'Środowisko „{name}” na pozycji {n} nie zostało zakończone.',
  badDelimiter: '„{name}” na pozycji {n} nie może być użyte jako nawias.',
  unexpected: 'Nieoczekiwane „{name}” na pozycji {n}.',
} satisfies Record<keyof typeof en, string>
