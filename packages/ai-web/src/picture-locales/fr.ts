// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Générer une image',
  fillTitle: 'Remplissage génératif',
  prompt: 'Décrivez l’image',
  fillPrompt: 'Décrivez ce qu’il faut placer dans la sélection',
  shape: 'Forme',
  fromFrame: 'La forme du cadre',
  landscape: 'Paysage',
  square: 'Carré',
  portrait: 'Portrait',
  model: 'ID du modèle',
  cost: 'Générer envoie la description à {provider}, votre fournisseur d’IA, qui vous facture l’image.',
  fillCost:
    'Générer envoie la description et la partie de l’image autour de la sélection à {provider}, votre fournisseur d’IA, qui vous facture l’image.',
  generate: 'Générer',
  cancel: 'Annuler',
  close: 'Fermer',
  started: 'Generating the picture…',
  working:
    'Génération de l’image… {seconds} s. {provider} peut vous facturer même si vous annulez.',
  refused:
    '{provider} a refusé cette description en raison de ses règles de contenu. Modifiez-la et réessayez.',
  noPicture:
    '{provider} n’a envoyé aucune image. Il a peut-être refusé la description : modifiez-la et réessayez.',
  changed:
    'Les paramètres d’IA ont changé : rien n’a donc été envoyé. Fermez cette fenêtre et réessayez.',
  change: 'Modifier l’image présente',
  changePrompt: 'Décrivez ce qu’il faut changer',
  changeCost:
    'Générer envoie la description et l’image présente, telle que rognée mais sans ses filtres ni sa forme, à {provider}, votre fournisseur d’IA, qui vous facture l’image.',
  count: 'Images au choix',
  each: '{provider} vous facture chaque image.',
  choose:
    'Choisissez l’image à utiliser. Les autres ne sont pas conservées, et Annuler les supprime toutes.',
  option: 'Image {number}',
  unreadable: 'Impossible de lire cette image : rien n’a donc été envoyé.',
} satisfies PictureStrings
