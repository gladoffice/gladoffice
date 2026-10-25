// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'Retour à la ligne',
  preview: 'Aperçu',
  find: 'Rechercher',
  syntax: 'Syntaxe',
  plainText: 'Texte brut',
  position: 'Ln {line}, Col {col}',
  print: 'Imprimer…',
  exportWord: 'Exporter au format Word…',
  checkSpelling: 'Vérifier l’orthographe',
  outline: 'Plan',
  noHeadings: 'Aucun titre pour l’instant',
  diagram: 'Diagramme',
  previewOf: 'Aperçu de {name}',
  remoteNotLoaded: 'Le contenu provenant d’autres sites n’est pas chargé dans cet aperçu.',
  editorLabel: 'Texte de {name}',
  notText:
    '« {name} » n’est pas un fichier texte en UTF-8 ou UTF-16 ; il ne peut donc pas être modifié ici.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
