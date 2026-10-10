// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Zmiany w kolejce',
  count: '{count} / {max}',
  locate: 'Znajdź fragment',
  edit: 'Edytuj polecenie',
  instruction: 'Polecenie',
  discard: 'Odrzuć zmianę z kolejki',
  clear: 'Wyczyść kolejkę',
  confirmClear: 'Odrzucić wszystkie zmiany w kolejce? Liczba: {count}',
  send: 'Wyślij zmiany z kolejki',
  orphan: 'Oryginalny fragment nie jest już dostępny.',
  unavailable: 'Nie udało się przygotować zmian z kolejki. Sprawdź kolejkę i spróbuj ponownie.',
  fold: 'Pokaż lub ukryj zmiany w kolejce',
} satisfies AgentPanelQueueStrings
