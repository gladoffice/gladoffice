// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modèle 3D',
  editIn3d: 'Modifier dans l’éditeur 3D',
  resetView: 'Réinitialiser la vue',
  wireframe: 'Fil de fer',
  grid: 'Grille',
  axes: 'Axes',
  size: 'Taille {x} × {y} × {z}',
  triangles: 'Triangles : {count}',
  vertices: 'Sommets : {count}',
  missing: 'Non chargé, extérieur à ce fichier : {names}',
  errorOutside: 'Ce modèle nécessite des fichiers qui ne sont pas inclus : {names}',
  errorDecoder: 'Impossible de charger le décodeur {names}.',
  errorUnreadable: 'Ce modèle ne peut pas être lu',
  errorWebgl: 'Ce navigateur ne peut pas afficher de modèles 3D (WebGL n’est pas disponible)',
  saveFailed: 'Ce modèle n’a pas pu être enregistré dans ce format',
} satisfies Record<keyof typeof en, string>
