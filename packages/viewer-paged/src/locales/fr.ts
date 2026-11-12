// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Pages du document',
  pageLabel: 'Page {page}',
  previousPage: 'Page précédente',
  nextPage: 'Page suivante',
  pageNumber: 'Numéro de page',
  pageCount: '/ {count}',
  zoomOut: 'Zoom arrière',
  zoomIn: 'Zoom avant',
  fitWidth: 'Ajuster à la largeur',
  pageFailed: 'Cette page n’a pas pu être dessinée',
  notPaged: 'Ce fichier n’est pas un document DjVu ou XPS lisible',
  djvuIndirect: 'Ce fichier DjVu conserve ses pages dans d’autres fichiers',
  xpsProtected: 'Ce document XPS est protégé et ne peut pas être ouvert',
  pdfNoText: 'Le PDF contient des images des pages ; son texte ne peut pas être sélectionné',
} satisfies Record<keyof typeof en, string>
