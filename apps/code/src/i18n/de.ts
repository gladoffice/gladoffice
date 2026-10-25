// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Zeilen umbrechen',
  preview: 'Vorschau',
  find: 'Suchen',
  syntax: 'Syntax',
  plainText: 'Nur Text',
  position: 'Zeile {line}, Spalte {col}',
  print: 'Drucken…',
  exportWord: 'Als Word exportieren…',
  checkSpelling: 'Rechtschreibung prüfen',
  outline: 'Gliederung',
  noHeadings: 'Noch keine Überschriften',
  diagram: 'Diagramm',
  previewOf: 'Vorschau von {name}',
  remoteNotLoaded: 'In dieser Vorschau werden keine Inhalte von anderen Websites geladen.',
  editorLabel: 'Text von {name}',
  notText:
    '„{name}“ ist keine Textdatei in UTF-8 oder UTF-16 und kann daher hier nicht bearbeitet werden.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
