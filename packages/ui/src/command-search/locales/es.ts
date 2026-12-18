// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Buscar comandos',
  placeholder: 'Buscar comandos',
  results: 'Comandos',
  noResults: 'Sin resultados',
  resultCount: '{count, plural, one {# resultado} many {# resultados} other {# resultados}}',
  shortcut: 'Atajo: {key}',
  contextMenu: 'En el menú contextual',
  unavailable: 'No disponible aquí por ahora',
  runCommand: 'Ejecutar comando',
  quickAccess: 'Acceso rápido',
  saveAsType: 'Guardar como {format}',
  topBar: 'Barra superior',
} satisfies Record<keyof typeof en, string>
