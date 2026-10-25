// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Zalamovat řádky',
  preview: 'Náhled',
  find: 'Najít',
  syntax: 'Syntaxe',
  plainText: 'Prostý text',
  position: 'Řádek {line}, sl. {col}',
  print: 'Tisk…',
  exportWord: 'Exportovat jako Word…',
  checkSpelling: 'Kontrola pravopisu',
  outline: 'Osnova',
  noHeadings: 'Zatím žádné nadpisy',
  diagram: 'Diagram',
  previewOf: 'Náhled souboru {name}',
  remoteNotLoaded: 'V tomto náhledu se nenačítá obsah z jiných webů.',
  editorLabel: 'Text souboru {name}',
  notText:
    '„{name}“ není textový soubor v kódování UTF-8 ani UTF-16, a proto jej zde nelze upravovat.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
