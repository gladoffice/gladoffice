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
  saveFailed: 'Cette vidéo n’a pas pu être enregistrée dans ce format',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
