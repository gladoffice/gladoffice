// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Asystent AI',
  close: 'Zamknij panel AI',
  conversation: 'Rozmowa',
  you: 'Ty',
  assistant: 'Asystent',
  empty: 'Zadaj pytanie lub opisz zmianę w tym dokumencie.',
  prompt: 'Twoja wiadomość',
  placeholder: 'Co chcesz zrobić?',
  send: 'Wyślij',
  stop: 'Zatrzymaj',
  preparing: 'Przygotowywanie żądania…',
  running: 'Praca w toku…',
  stopping: 'Zatrzymywanie i sprawdzanie wykonanych zmian…',
  indeterminate: 'Stan zmian jest niepewny. Sprawdź go przed kontynuowaniem.',
  disposed: 'Ta sesja dokumentu została zamknięta.',
  reconcile: 'Sprawdź stan zmian',
  attach: 'Dołącz pliki',
  attaching: 'Przygotowywanie załączników…',
  attachments: 'Załączniki',
  removeAttachment: 'Usuń {name}',
  selection: 'Zaznaczony kontekst',
  clearSelection: 'Wyczyść zaznaczony kontekst',
  queue: 'Kolejka zaznaczeń',
  useSelection: 'Użyj {name}',
  removeSelection: 'Usuń zaznaczenie {name} z kolejki',
  presets: 'Sugerowane polecenia',
  restorePrompt: 'Użyj ostatniego polecenia',
  changes: 'Zmiany',
  changeCount: 'Zmiany: {count}',
  undoTool: 'Cofnij zmianę',
  undoRun: 'Cofnij wykonanie zadania',
  undoPending: 'Cofanie…',
  undone: 'Cofnięto',
  undoConflict: 'Te zmiany nakładają się na późniejsze prace. Nic nie zostało cofnięte.',
  undoExpired: 'Tych zmian nie można już cofnąć.',
  undoIndeterminate: 'Stan cofania jest niepewny. Sprawdź go przed kontynuowaniem.',
  undoTailOnly: 'Cofanie jest dostępne tylko wtedy, gdy są to ostatnie zmiany.',
  requestFailed: 'Nie udało się wykonać żądania. Niewysłany szkic został zachowany.',
  attachmentFailed: 'Nie udało się przygotować załączników.',
  actionFailed: 'Nie udało się wykonać działania.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Skonfiguruj dostawcę w ustawieniach, aby wysłać nowe żądanie.',
  tools: 'Aktywność narzędzi',
  toolRunning: 'Wykonywanie {name}…',
  toolFailed: 'Błąd narzędzia',
  keyboardHint: 'Enter, aby wysłać · Shift+Enter, aby dodać nowy wiersz · Esc, aby zatrzymać',
  noSaveNote: 'Zmiany AI nie są zapisywane automatycznie.',
  copyReply: 'Kopiuj odpowiedź',
  copied: 'Skopiowano',
  continue: 'Kontynuuj',
  incomplete: 'Odpowiedź zatrzymała się przed zakończeniem.',
  trackRevisions: 'Śledź edycje AI jako zmiany',
} satisfies AgentPanelStrings
