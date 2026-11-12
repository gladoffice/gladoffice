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
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
