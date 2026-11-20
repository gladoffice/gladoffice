// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Reconocer texto (OCR)',
  ocrTitle: 'Reconocer texto',
  ocrLanguage: 'Idioma',
  ocrArea: 'Área',
  ocrAreaSelection: 'Selección',
  ocrAreaWhole: 'Imagen completa',
  ocrRecognise: 'Reconocer',
  ocrRecognising: 'Reconociendo texto… {percent}',
  ocrResult: 'Texto reconocido',
  ocrNothing: 'No se encontró texto.',
  ocrFailed: 'No se pudo reconocer el texto. Comprueba la conexión y vuelve a intentarlo.',
  ocrCopied: 'Copiado',
  ocrAddLayers: 'Añadir como capas de texto',
} satisfies Record<keyof typeof en, string>
