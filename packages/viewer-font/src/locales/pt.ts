// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Visualizações da fonte',
  info: 'Informações',
  sample: 'Amostra',
  glyphs: 'Glifos',
  family: 'Família',
  style: 'Estilo',
  version: 'Versão',
  designer: 'Designer',
  license: 'Licença',
  glyphCount: 'Glifos',
  unitsPerEm: 'Unidades por em',
  scripts: 'Escritas',
  axes: 'Eixos variáveis',
  sampleText: 'Texto de amostra',
  sampleDefault: 'Um pequeno jabuti xereta viu dez cegonhas felizes',
  noGlyphs: 'Esta fonte não mapeia nenhum caractere.',
  copied: '{char} copiado',
  unknown: 'Este arquivo não é uma fonte que o GladOffice consiga ler.',
  collection: 'Coleções de fontes não são compatíveis.',
  corrupt: 'A fonte está danificada e não pode ser lida.',
} satisfies Record<keyof typeof en, string>
