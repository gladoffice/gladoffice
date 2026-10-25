// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Ajustar líneas',
  preview: 'Vista previa',
  find: 'Buscar',
  syntax: 'Sintaxis',
  plainText: 'Texto sin formato',
  position: 'Lín. {line}, col. {col}',
  print: 'Imprimir…',
  exportWord: 'Exportar como Word…',
  checkSpelling: 'Revisar ortografía',
  outline: 'Esquema',
  noHeadings: 'Aún no hay títulos',
  diagram: 'Diagrama',
  previewOf: 'Vista previa de {name}',
  remoteNotLoaded: 'En esta vista previa no se carga contenido de otros sitios web.',
  editorLabel: 'Texto de {name}',
  notText:
    '«{name}» no es un archivo de texto en UTF-8 o UTF-16, por lo que no se puede editar aquí.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
