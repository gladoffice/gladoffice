// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Elementi dell’archivio',
  filter: 'Filtra',
  extract: 'Estrai',
  extractAll: 'Estrai tutto',
  name: 'Nome',
  size: 'Dimensione',
  packed: 'Compresso',
  modified: 'Modificato',
  empty: 'Questo archivio è vuoto.',
  noMatch: 'Nessun elemento corrispondente.',
  tooLarge: 'Troppo grande per essere estratto',
  unpacking: 'Estrazione di {name}…',
  extracting: 'Estrazione di {done} su {total}…',
  extracted: '{count, plural, one {# file estratto.} other {# file estratti.}}',
  encrypted: 'Questo archivio è crittografato e non può essere aperto.',
  rar: 'Gli archivi RAR non sono supportati.',
  unknown: 'Questo file non è un archivio che GladOffice può leggere.',
  corrupt: 'L’archivio è danneggiato e non può essere letto.',
  method: 'Questo elemento è compresso in un modo che GladOffice non può estrarre.',
  tooLargeEntry: 'Questo elemento è troppo grande per essere estratto.',
  tooLargeArchive: 'Questo archivio è troppo grande per essere aperto.',
  skipped:
    '{count, plural, one {Non è stato possibile estrarre # elemento, che è stato saltato:} other {Non è stato possibile estrarre # elementi, che sono stati saltati:}} {names}',
} satisfies Record<keyof typeof en, string>
