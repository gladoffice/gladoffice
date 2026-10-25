// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Quebrar linhas',
  preview: 'Visualização',
  find: 'Localizar',
  syntax: 'Sintaxe',
  plainText: 'Texto simples',
  position: 'Ln {line}, Col {col}',
  print: 'Imprimir…',
  exportWord: 'Exportar como Word…',
  checkSpelling: 'Verificar ortografia',
  outline: 'Estrutura de tópicos',
  noHeadings: 'Ainda não há títulos',
  diagram: 'Diagrama',
  previewOf: 'Visualização de {name}',
  remoteNotLoaded: 'O conteúdo de outros sites não é carregado nesta visualização.',
  editorLabel: 'Texto de {name}',
  notText:
    '“{name}” não é um arquivo de texto em UTF-8 ou UTF-16, então não pode ser editado aqui.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
