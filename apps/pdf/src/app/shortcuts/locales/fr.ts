// SPDX-License-Identifier: Apache-2.0
import type { en } from './en';

export default {
  scGroupFile: 'Fichier',
  scGroupView: 'Affichage',
  scGroupMove: 'Se déplacer dans le document',
  scGroupEdit: 'Édition',
  scGroupTools: 'Outils',
  scGroupText: 'Modification du texte',
  scOpen: 'Ouvrir',
  scSave: 'Enregistrer',
  scSaveAs: 'Enregistrer sous',
  scFind: 'Rechercher',
  scPage: 'Page précédente ou suivante',
  scScreen: 'Descendre ou monter d’un écran',
  scEdge: 'Début ou fin du document',
  scUndo: 'Annuler',
  scRedo: 'Rétablir',
  scCopy: 'Copier la sélection (texte ou image)',
  scDelete: 'Supprimer le commentaire ou le champ de formulaire sélectionné',
  scEscape: 'Fermer la recherche, annuler la sélection ou revenir à l’outil Main',
  scDuplicate: 'Dupliquer le texte sélectionné',
  scSelectAll: 'Sélectionner tout le texte',
  scMerge: 'Fusionner les zones de texte sélectionnées',
  scDeleteText: 'Supprimer la sélection (texte ou image)',
  scLeave: 'Annuler la sélection ou quitter la modification du texte',
  scSearchCommands: 'Rechercher des commandes',
} satisfies Record<keyof typeof en, string>;
