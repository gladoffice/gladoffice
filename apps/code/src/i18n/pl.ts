// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Zawijaj wiersze',
  preview: 'Podgląd',
  find: 'Znajdź',
  syntax: 'Składnia',
  plainText: 'Zwykły tekst',
  position: 'Wiersz {line}, kol. {col}',
  print: 'Drukuj…',
  exportWord: 'Eksportuj jako Word…',
  checkSpelling: 'Sprawdzaj pisownię',
  outline: 'Konspekt',
  noHeadings: 'Nie ma jeszcze nagłówków',
  diagram: 'Diagram',
  previewOf: 'Podgląd: {name}',
  remoteNotLoaded: 'W tym podglądzie treści z innych witryn nie są wczytywane.',
  editorLabel: 'Tekst: {name}',
  notText:
    '„{name}” nie jest plikiem tekstowym w UTF-8 ani UTF-16, więc nie można go tutaj edytować.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
