// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Buscar comandos',
  placeholder: 'Buscar comandos',
  results: 'Comandos',
  noResults: 'Nenhum resultado',
  resultCount: '{count, plural, one {# resultado} many {# resultados} other {# resultados}}',
  shortcut: 'Atalho: {key}',
  contextMenu: 'No menu do botão direito',
  unavailable: 'Indisponível aqui no momento',
  runCommand: 'Executar comando',
  quickAccess: 'Acesso rápido',
  saveAsType: 'Salvar como {format}',
  topBar: 'Barra superior',
} satisfies Record<keyof typeof en, string>
