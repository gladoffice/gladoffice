// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive s’ouvre dans une fenêtre séparée.',
  cloudGoOn: 'Continuer',
  cloudWaiting:
    'Continuez dans la fenêtre Google. Elle se fermera automatiquement quand vous aurez terminé.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Rouvrir la fenêtre',
  cloudWindowDone: 'Terminé. Vous pouvez fermer cette fenêtre.',
  cloudSaveWhere: 'Où enregistrer le fichier dans Google Drive ?',
  cloudMyDrive: 'Mon Drive',
  cloudChooseFolder: 'Choisir un dossier…',
  cloudChanged:
    '{name} a été modifié dans Google Drive depuis son ouverture ici. Le remplacer par votre version ou enregistrer votre version comme copie ?',
  cloudSaveCopy: 'Enregistrer une copie',
  cloudKept: 'Vos modifications sont conservées sur cet appareil.',
  cloudError_offline: 'Impossible d’accéder à Google Drive. Vérifiez votre connexion.',
  'cloudError_signed-out': 'Google Drive a refusé la connexion.',
  cloudError_gone:
    'Le fichier n’est plus dans Google Drive ou ce compte Google ne peut pas l’ouvrir.',
  cloudError_denied: 'Google Drive n’autorise pas cette action sur ce fichier ou ce dossier.',
  cloudError_busy: 'Google Drive est occupé. Réessayez dans quelques minutes.',
  cloudError_full: 'Il n’y a plus d’espace disponible dans ce Google Drive.',
  'cloudError_google-format':
    'Il s’agit d’un document Google. Dans Google Drive, téléchargez-le au format Office, puis ouvrez le fichier téléchargé.',
  'cloudError_too-large':
    'Ce navigateur ne permet pas d’enregistrer des fichiers de plus de 5 Mo dans Google Drive.',
  cloudError_unconfirmed: 'Google Drive n’a pas confirmé la réception du fichier complet.',
  cloudError_failed: 'Google Drive a renvoyé une erreur.',
} satisfies Record<keyof typeof en, string>
