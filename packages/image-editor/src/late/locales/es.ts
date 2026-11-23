// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar con un ángulo personalizado',
  rotateAngleField: 'Ángulo',
  rotateAngleHint:
    'Un ángulo positivo gira en sentido horario y uno negativo en sentido antihorario.',
  transform: 'Transformar',
  adjustments: 'Ajustes',
  imageRotation: 'Rotación de imagen',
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
  aiFill: 'AI',
  aiFillHint:
    'Borra un objeto o una mancha con un modelo de IA. Se descarga al usarlo por primera vez (unos 14 MB).',
  aiFillHintInApp: 'Borra un objeto o una mancha con un modelo de IA.',
  searchCommands: 'Buscar comandos',
  regions: 'Cambiar el foco entre la barra superior y el editor',
  fontOnDevice: 'En este dispositivo',
  fontGladOffice: 'Fuentes de GladOffice',
  fontInDocument: 'En este documento',
  fontShowAll: 'Mostrar todas las fuentes de este dispositivo',
  fontUnavailable: 'No disponible en este dispositivo',
  fontSearch: 'Buscar entre {count} fuentes…',
  fontNoMatch: 'Ninguna fuente coincide',
} satisfies Record<keyof typeof en, string>
