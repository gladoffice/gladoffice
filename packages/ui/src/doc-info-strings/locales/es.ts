// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autores',
  authorName: 'Nombre',
  authorRole: 'Función',
  addAuthor: 'Añadir autor',
  removeAuthor: 'Quitar',
  description: 'Descripción',
  language: 'Idioma',
  languageError: 'Usa etiquetas de idioma como en o zh-Hans, separadas por comas.',
  limitError: 'Usa un máximo de 100 entradas de hasta 4096 caracteres cada una.',
  license: 'Licencia',
  licenseError: 'Usa una expresión de licencia SPDX como CC-BY-4.0 o MIT OR Apache-2.0.',
  licenseText: 'Texto de la licencia',
  source: 'Fuente',
  roleAuthor: 'Autor',
  roleComposer: 'Compositor',
  roleLyricist: 'Letrista',
  roleArranger: 'Arreglista',
  roleArtist: 'Artista',
  roleEditor: 'Editor',
  roleTranslator: 'Traductor',
  roleIllustrator: 'Ilustrador',
} satisfies Record<keyof typeof en, string>
