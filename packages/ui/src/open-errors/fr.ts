// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Ce fichier est protégé par un mot de passe. Enregistrez-le d’abord sans mot de passe dans Office, puis ouvrez-le ici.',
  converterOffline:
    'Ce format nécessite le convertisseur de documents, qui n’est pas encore sur cet appareil. Connectez-vous une fois à Internet pour le télécharger, puis réessayez.',
  encryptionUnsupported:
    'Ce fichier utilise un chiffrement que GladOffice ne peut pas ouvrir. Enregistrez-le d’abord sans mot de passe dans Office.',
  encryptedDamaged: 'Ce fichier protégé par mot de passe est endommagé.',
  savedWithoutPassword:
    'Le fichier {format} a été enregistré sans mot de passe : seuls les fichiers Word, Excel et PowerPoint peuvent en conserver un.',
  textInPdfPicture:
    'La recherche et la copie ne trouvent pas ce texte dans le PDF, car il fait partie de l’image de la page : {texts}',
} satisfies Record<keyof typeof en, string>
