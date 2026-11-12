// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Dessin',
  fit: 'Ajuster',
  zoomIn: 'Zoom avant',
  zoomOut: 'Zoom arrière',
  layers: 'Calques',
  lightGround: 'Fond clair',
  darkGround: 'Fond sombre',
  errorTooLarge: 'Ce dessin est trop grand pour être affiché',
  errorUnreadable: 'Ce fichier n’est pas un dessin DXF que GladOffice peut lire',
  saveFailed: 'Ce dessin n’a pas pu être enregistré dans ce format',
  pdfTextLeftOut:
    'Certains textes utilisent des caractères que la police du PDF ne peut pas écrire et ont été omis',
} satisfies Record<keyof typeof en, string>
