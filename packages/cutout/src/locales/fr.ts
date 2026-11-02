// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Supprimer l’arrière-plan',
  method: 'Méthode',
  oneClick: 'Supprimer en un clic',
  byColor: 'Par couleur',
  original: 'Original',
  result: 'Résultat',
  firstUse: 'Téléchargement unique d’environ {size}',
  downloading: 'Téléchargement… {percent} %',
  finding: 'Détection du sujet…',
  failed: '« Supprimer en un clic » ne fonctionne pas sur cet appareil. Essayez « Par couleur ».',
  cannotChange: 'Cette image ne peut pas être modifiée ici.',
  colorToRemove: 'Couleur à supprimer',
  clickColor: 'Cliquez sur la couleur à supprimer',
  tolerance: 'Tolérance',
  fromEdges: 'Uniquement là où elle touche les bords',
  apply: 'Appliquer',
  cancel: 'Annuler',
  close: 'Fermer',
} satisfies Record<keyof typeof en, string>
