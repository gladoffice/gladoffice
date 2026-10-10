// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Zařazené úpravy',
  count: '{count} / {max}',
  locate: 'Najít pasáž',
  edit: 'Upravit pokyn',
  instruction: 'Pokyn',
  discard: 'Zahodit úpravu ve frontě',
  clear: 'Vyprázdnit frontu',
  confirmClear: 'Zahodit všechny úpravy ve frontě? Počet: {count}',
  send: 'Odeslat úpravy z fronty',
  orphan: 'Původní pasáž již není dostupná.',
  unavailable: 'Úpravy ve frontě se nepodařilo připravit. Zkontrolujte frontu a zkuste to znovu.',
  fold: 'Zobrazit nebo skrýt úpravy ve frontě',
} satisfies AgentPanelQueueStrings
