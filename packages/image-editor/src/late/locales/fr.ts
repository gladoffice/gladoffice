// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Pivoter d’un angle',
  rotateAngleField: 'Angle',
  rotateAngleHint:
    'Un angle positif donne une rotation dans le sens horaire, un angle négatif dans le sens inverse.',
  transform: 'Transformer',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Faites glisser un coin pour déformer, Maj+glisser pour redimensionner, faites glisser à l’intérieur pour déplacer',
  textHint: 'Saisissez le texte, puis appuyez sur Ctrl+Entrée ou cliquez à l’extérieur',
  copyPressKeys: 'Le presse-papiers ne peut pas être modifié ici. Appuyez plutôt sur {keys}.',
  removingBackground: 'Suppression de l’arrière-plan…',
  magneticHint: 'Cliquez pour démarrer, suivez le bord, double-clic ou Entrée pour fermer',
  penHint: 'Cliquez pour ajouter des points, faites glisser pour des points lisses ; cliquez sur le premier point pour fermer',
  warpHint: 'Faites glisser un point pour déformer l’image ; Entrée applique, Échap annule',
  sampleAllLayers: 'Échantillonner tous les calques',
  swapSides: 'Permuter largeur et hauteur',
  foregroundToTransparent: 'Premier plan vers transparent',
  batchFailed: 'Impossible d’exporter les images : {error}',
  batchProgress: '{current} sur {total}',
} satisfies Record<keyof typeof en, string>
