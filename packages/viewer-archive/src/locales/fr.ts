// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Éléments de l’archive',
  filter: 'Filtrer',
  extract: 'Extraire',
  extractAll: 'Tout extraire',
  name: 'Nom',
  size: 'Taille',
  packed: 'Compressé',
  modified: 'Modifié',
  empty: 'Cette archive est vide.',
  noMatch: 'Aucun élément ne correspond.',
  tooLarge: 'Trop volumineux pour être décompressé',
  unpacking: 'Décompression de {name}…',
  extracting: 'Extraction de {done} sur {total}…',
  extracted:
    '{count, plural, one {# fichier extrait.} many {# de fichiers extraits.} other {# fichiers extraits.}}',
  encrypted: 'Cette archive est chiffrée et ne peut pas être ouverte.',
  rar: 'Les archives RAR ne sont pas prises en charge.',
  unknown: 'Ce fichier n’est pas une archive que GladOffice peut lire.',
  corrupt: 'L’archive est endommagée et ne peut pas être lue.',
  method: 'Cet élément est compressé d’une manière que GladOffice ne peut pas décompresser.',
  tooLargeEntry: 'Cet élément est trop volumineux pour être décompressé.',
  tooLargeArchive: 'Cette archive est trop volumineuse pour être ouverte.',
  skipped:
    '{count, plural, one {# élément n’a pas pu être extrait et a été ignoré :} many {# d’éléments n’ont pas pu être extraits et ont été ignorés :} other {# éléments n’ont pas pu être extraits et ont été ignorés :}} {names}',
} satisfies Record<keyof typeof en, string>
