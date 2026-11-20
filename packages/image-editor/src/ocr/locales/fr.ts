// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Reconnaître le texte (OCR)',
  ocrTitle: 'Reconnaître le texte',
  ocrLanguage: 'Langue',
  ocrArea: 'Zone',
  ocrAreaSelection: 'Sélection',
  ocrAreaWhole: 'Image entière',
  ocrRecognise: 'Reconnaître',
  ocrRecognising: 'Reconnaissance du texte… {percent}',
  ocrResult: 'Texte reconnu',
  ocrNothing: 'Aucun texte trouvé.',
  ocrFailed: 'Impossible de reconnaître le texte. Vérifiez votre connexion et réessayez.',
  ocrCopied: 'Copié',
  ocrAddLayers: 'Ajouter comme calques de texte',
} satisfies Record<keyof typeof en, string>
