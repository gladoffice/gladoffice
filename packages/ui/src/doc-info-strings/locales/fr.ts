// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Auteurs',
  authorName: 'Nom',
  authorRole: 'Rôle',
  addAuthor: 'Ajouter un auteur',
  removeAuthor: 'Supprimer',
  description: 'Description',
  language: 'Langue',
  languageError: 'Utilisez des codes de langue comme en ou zh-Hans, séparés par des virgules.',
  limitError: 'Utilisez au maximum 100 entrées de 4 096 caractères chacune.',
  license: 'Licence',
  licenseError:
    'Utilisez une expression de licence SPDX, par exemple CC-BY-4.0 ou MIT OR Apache-2.0.',
  licenseText: 'Texte de la licence',
  source: 'Source',
  roleAuthor: 'Auteur',
  roleComposer: 'Compositeur',
  roleLyricist: 'Parolier',
  roleArranger: 'Arrangeur',
  roleArtist: 'Artiste',
  roleEditor: 'Éditeur',
  roleTranslator: 'Traducteur',
  roleIllustrator: 'Illustrateur',
} satisfies Record<keyof typeof en, string>
