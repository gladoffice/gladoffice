// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Elementos del archivo comprimido',
  filter: 'Filtrar',
  extract: 'Extraer',
  extractAll: 'Extraer todo',
  name: 'Nombre',
  size: 'Tamaño',
  packed: 'Comprimido',
  modified: 'Modificado',
  empty: 'Este archivo comprimido está vacío.',
  noMatch: 'Ningún elemento coincide.',
  tooLarge: 'Demasiado grande para descomprimir',
  unpacking: 'Descomprimiendo {name}…',
  extracting: 'Extrayendo {done} de {total}…',
  extracted:
    '{count, plural, one {# archivo extraído.} many {# de archivos extraídos.} other {# archivos extraídos.}}',
  encrypted: 'Este archivo comprimido está cifrado y no se puede abrir.',
  rar: 'Los archivos RAR no son compatibles.',
  unknown: 'Este archivo no es un archivo comprimido que GladOffice pueda leer.',
  corrupt: 'El archivo comprimido está dañado y no se puede leer.',
  method: 'Este elemento está comprimido de una forma que GladOffice no puede descomprimir.',
  tooLargeEntry: 'Este elemento es demasiado grande para descomprimir.',
  tooLargeArchive: 'Este archivo comprimido es demasiado grande para abrirlo.',
  skipped:
    '{count, plural, one {No se pudo extraer # elemento y se omitió:} many {No se pudo extraer # de elementos y se omitieron:} other {No se pudieron extraer # elementos y se omitieron:}} {names}',
} satisfies Record<keyof typeof en, string>
