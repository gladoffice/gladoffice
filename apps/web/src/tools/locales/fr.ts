// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Outils',
  failed: 'Impossible d’ouvrir l’outil : {error}',
  copy: 'Copier',
  copied: 'Copié',
  notCopied: 'Le navigateur n’a pas autorisé la copie.',
  files: 'Fichiers',
  everyday: 'Au quotidien',
  'short_merge-pdf': 'Fusionner des PDF',
  'short_compress-pictures': 'Compresser des images',
  'short_remove-background': 'Supprimer l’arrière-plan',
  'short_picture-text': 'Extraire le texte d’une image',
  'short_recording-text': 'Transcrire un enregistrement',
  tool_calculator: 'Calculatrice',
  tool_qr: 'Code QR',
  tool_zones: 'Fuseaux horaires',
  tool_timer: 'Minuteur',
  tool_dates: 'Dates',
  tool_units: 'Unités',
  tool_text: 'Texte',
  about_calculator: 'Calculs, pourcentages et prêts',
  about_qr: 'Créer ou lire un code',
  about_zones: 'Un même instant dans plusieurs villes',
  about_timer: 'Compte à rebours et chronomètre',
  about_dates: 'Calendrier, jours fériés et écarts entre dates',
  about_units: 'Longueur, poids, température et autres unités',
  about_text: 'Compter, trier, nettoyer et comparer',
  words_convert:
    'convertisseur de fichiers, changer de format, convertir des fichiers, convertir plusieurs fichiers, conversion en masse, changer l’extension d’un fichier',
  words_calculator:
    'calcul, addition, pourcentage, remise, réduction de prix, prêt, emprunt, taux d’intérêt, mensualité, crédit immobilier',
  words_qr:
    'code-barres, scanner un qr, lecteur qr, générateur qr, qr wi-fi, qr wifi, carte de contact, vcard, scanner avec la caméra, lire un qr sur une photo',
  words_zones:
    'horloge mondiale, décalage horaire, heure locale, heure dans le monde, quelle heure est-il, heure de réunion, utc, gmt',
  words_timer:
    'chronomètre, compte à rebours, alarme, minuterie, minuteur de cuisine, chrono, temps au tour',
  words_dates:
    'calendrier, jour férié, jours fériés, âge, calculer son âge, anniversaire, jours entre deux dates, nombre de jours, jour ouvré, jours ouvrés, ajouter des jours, numéro de semaine, jours restants',
  words_units:
    'convertisseur d’unités, conversion d’unités, longueur, poids, température, surface, volume, vitesse, données, pouces en cm, livres en kg, fahrenheit en celsius, mètre carré, litre, km/h, mégaoctet',
  words_text:
    'compter les mots, nombre de mots, compter les caractères, nombre de caractères, comparer deux textes, différences, trier les lignes, supprimer les doublons, changer la casse, majuscules, minuscules, temps de lecture',
  'words_merge-pdf':
    'fusion pdf, assembler des pdf, réunir des pdf, joindre des pdf, combiner des pdf, regrouper plusieurs pdf',
  'words_compress-pictures':
    'réduire le poids d’une image, alléger une photo, réduire la taille d’un jpg, compresser une photo, réduire la taille du fichier, compresseur d’images, redimensionner une image, photo moins lourde',
  'words_remove-background':
    'détourer, détourage, fond transparent, effacer le fond, découper le sujet, isoler le sujet, image sans fond, supprimer le fond',
  'words_picture-text':
    'ocr, reconnaissance de texte, reconnaissance optique de caractères, scanner un texte, lire le texte d’une photo, récupérer le texte d’un scan, copier le texte d’une image, convertir une photo en texte',
  'words_recording-text':
    'transcrire un audio, transcription audio, audio en texte, voix en texte, convertir un mp3 en texte, transcrire un fichier son, transcrire une note vocale',
} satisfies Record<keyof typeof en, string>
