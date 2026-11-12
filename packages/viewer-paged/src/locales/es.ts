// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Páginas del documento',
  pageLabel: 'Página {page}',
  previousPage: 'Página anterior',
  nextPage: 'Página siguiente',
  pageNumber: 'Número de página',
  pageCount: '/ {count}',
  zoomOut: 'Alejar',
  zoomIn: 'Acercar',
  fitWidth: 'Ajustar al ancho',
  pageFailed: 'No se pudo dibujar esta página',
  notPaged: 'Este archivo no es un documento DjVu o XPS que se pueda leer',
  djvuIndirect: 'Este archivo DjVu guarda sus páginas en otros archivos',
  xpsProtected: 'Este documento XPS está protegido y no se puede abrir',
  pdfNoText: 'El PDF contiene imágenes de las páginas; no se puede seleccionar su texto',
} satisfies Record<keyof typeof en, string>
