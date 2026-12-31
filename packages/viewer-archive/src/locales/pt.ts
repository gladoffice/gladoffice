// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Itens do arquivo',
  filter: 'Filtrar',
  extract: 'Extrair',
  extractAll: 'Extrair tudo',
  name: 'Nome',
  size: 'Tamanho',
  packed: 'Compactado',
  modified: 'Modificado',
  empty: 'Este arquivo está vazio.',
  noMatch: 'Nenhum item correspondente.',
  tooLarge: 'Grande demais para extrair',
  unpacking: 'Descompactando {name}…',
  extracting: 'Extraindo {done} de {total}…',
  extracted:
    '{count, plural, one {# arquivo extraído.} many {# de arquivos extraídos.} other {# arquivos extraídos.}}',
  encrypted: 'Este arquivo está criptografado e não pode ser aberto.',
  rar: 'Arquivos RAR não são compatíveis.',
  unknown: 'Este arquivo não é um arquivo compactado que o GladOffice consiga ler.',
  corrupt: 'O arquivo compactado está danificado e não pode ser lido.',
  method: 'Este item foi compactado de uma forma que o GladOffice não consegue extrair.',
  tooLargeEntry: 'Este item é grande demais para ser extraído.',
  tooLargeArchive: 'Este arquivo compactado é grande demais para ser aberto.',
  skipped:
    '{count, plural, one {# item não pôde ser extraído e foi ignorado:} many {# de itens não puderam ser extraídos e foram ignorados:} other {# itens não puderam ser extraídos e foram ignorados:}} {names}',
} satisfies Record<keyof typeof en, string>
