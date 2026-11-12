// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Páginas do documento',
  pageLabel: 'Página {page}',
  previousPage: 'Página anterior',
  nextPage: 'Próxima página',
  pageNumber: 'Número da página',
  pageCount: '/ {count}',
  zoomOut: 'Diminuir zoom',
  zoomIn: 'Aumentar zoom',
  fitWidth: 'Ajustar à largura',
  pageFailed: 'Não foi possível desenhar esta página',
  notPaged: 'Este arquivo não é um documento DjVu ou XPS que possa ser lido',
  djvuIndirect: 'Este arquivo DjVu mantém suas páginas em outros arquivos',
  xpsProtected: 'Este documento XPS está protegido e não pode ser aberto',
  pdfNoText: 'O PDF contém imagens das páginas; não é possível selecionar o texto',
} satisfies Record<keyof typeof en, string>
