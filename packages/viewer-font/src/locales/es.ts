// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Vistas de la fuente',
  info: 'Información',
  sample: 'Muestra',
  glyphs: 'Glifos',
  family: 'Familia',
  style: 'Estilo',
  version: 'Versión',
  designer: 'Diseñador',
  license: 'Licencia',
  glyphCount: 'Glifos',
  unitsPerEm: 'Unidades por em',
  scripts: 'Escrituras',
  axes: 'Ejes variables',
  sampleText: 'Texto de muestra',
  sampleDefault: 'El veloz murciélago hindú comía feliz cardillo y kiwi',
  noGlyphs: 'Esta fuente no asigna ningún carácter.',
  copied: '{char} copiado',
  unknown: 'Este archivo no es una fuente que GladOffice pueda leer.',
  collection: 'Las colecciones de fuentes no son compatibles.',
  corrupt: 'La fuente está dañada y no se puede leer.',
} satisfies Record<keyof typeof en, string>
