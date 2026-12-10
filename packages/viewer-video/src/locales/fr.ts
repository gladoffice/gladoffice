// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Vidéo',
  play: 'Lecture',
  pause: 'Pause',
  frameBack: 'Photogramme précédent',
  frameForward: 'Photogramme suivant',
  position: 'Position',
  speed: 'Vitesse',
  volume: 'Volume',
  mute: 'Couper le son',
  unmute: 'Réactiver le son',
  fullScreen: 'Plein écran',
  exitFullScreen: 'Quitter le plein écran',
  markStart: 'Définir le début',
  markEnd: 'Définir la fin',
  clearPart: 'Effacer la sélection',
  part: 'Partie {start} – {end}',
  saveFrame: 'Enregistrer le photogramme en PNG',
  editFrame: 'Modifier le photogramme dans Image',
  cannotPlay: 'Cette vidéo ne peut pas être lue dans ce navigateur',
  damaged: 'Ce fichier semble endommagé ou n’est pas une vidéo',
  noPicture: 'Ce navigateur ne peut pas afficher l’image de la vidéo, mais le son reste audible',
  noPictureSilent: 'Ce navigateur ne peut pas afficher l’image de la vidéo',
  saveFailed: 'Cette vidéo n’a pas pu être enregistrée dans ce format',
  noSound:
    'Ce navigateur ne peut pas encoder le son pour {format} : la vidéo enregistrée n’a pas de son',
  scaledDown:
    'Ce navigateur ne peut pas encoder {format} à cette taille de vidéo : elle a été enregistrée en {width} × {height}',
  // English until translated
  opusSound:
    'Le son est au format Opus, car ce navigateur ne peut pas encoder en AAC. Certains lecteurs et applications risquent de ne pas pouvoir le lire',
  installAdvice:
    'Pour ajouter la prise en charge du MP4 (H.264 et AAC), exécutez {command} dans un terminal, puis redémarrez GladOffice.',
  installAdviceGeneric:
    'Pour ajouter la prise en charge du MP4 (H.264 et AAC), installez les greffons « bad » de GStreamer fournis par votre distribution, puis redémarrez GladOffice.',
} satisfies Record<keyof typeof en, string>
