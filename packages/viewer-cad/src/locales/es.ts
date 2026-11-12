// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Dibujo',
  fit: 'Ajustar',
  zoomIn: 'Acercar',
  zoomOut: 'Alejar',
  layers: 'Capas',
  lightGround: 'Fondo claro',
  darkGround: 'Fondo oscuro',
  errorTooLarge: 'Este dibujo es demasiado grande para mostrarlo',
  errorUnreadable: 'Este archivo no es un dibujo DXF que GladOffice pueda leer',
  saveFailed: 'No se pudo guardar este dibujo en este formato',
  pdfTextLeftOut:
    'Parte del texto usa caracteres que la fuente del PDF no puede escribir y se omitió',
} satisfies Record<keyof typeof en, string>
