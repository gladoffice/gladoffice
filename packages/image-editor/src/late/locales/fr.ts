// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Pivoter d’un angle',
  rotateAngleField: 'Angle',
  rotateAngleHint:
    'Un angle positif donne une rotation dans le sens horaire, un angle négatif dans le sens inverse.',
  transform: 'Transformer',
  adjustments: 'Réglages',
  imageRotation: 'Rotation de l’image',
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
  aiFill: 'AI',
  aiFillHint:
    'Supprimez un objet ou un défaut à l’aide d’un modèle d’IA. Il se télécharge à la première utilisation (environ 14 MB).',
  aiFillHintInApp: 'Supprimez un objet ou un défaut à l’aide d’un modèle d’IA.',
  searchCommands: 'Rechercher des commandes',
  regions: 'Basculer entre la barre supérieure et l’éditeur',
  fontOnDevice: 'Sur cet appareil',
  fontGladOffice: 'Polices GladOffice',
  fontInDocument: 'Dans ce document',
  fontShowAll: 'Afficher toutes les polices de cet appareil',
  fontUnavailable: 'Non disponible sur cet appareil',
  fontSearch: 'Rechercher parmi {count} polices…',
  fontNoMatch: 'Aucune police correspondante',
} satisfies Record<keyof typeof en, string>
