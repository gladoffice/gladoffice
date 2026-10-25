// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'A capo automatico',
  preview: 'Anteprima',
  find: 'Trova',
  syntax: 'Sintassi',
  plainText: 'Testo normale',
  position: 'Riga {line}, col. {col}',
  print: 'Stampa…',
  exportWord: 'Esporta come Word…',
  checkSpelling: 'Controllo ortografico',
  outline: 'Struttura',
  noHeadings: 'Ancora nessun titolo',
  diagram: 'Diagramma',
  previewOf: 'Anteprima di {name}',
  remoteNotLoaded: 'In questa anteprima non vengono caricati contenuti da altri siti.',
  editorLabel: 'Testo di {name}',
  notText:
    '«{name}» non è un file di testo in UTF-8 o UTF-16, quindi non può essere modificato qui.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
