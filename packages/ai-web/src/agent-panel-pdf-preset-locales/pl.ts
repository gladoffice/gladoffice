// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Podsumuj',
    prompt:
      'Podsumuj przechwycone zaznaczenie lub PDF, jeśli nie przechwycono żadnego zaznaczenia. Czytaj kolejne strony tylko wtedy, gdy pozwala na to zakres. Pozostaw PDF bez zmian.',
  },
  'pdf.key-points': {
    label: 'Kluczowe punkty',
    prompt:
      'Wymień kluczowe punkty przechwyconego zaznaczenia lub PDF, jeśli nie przechwycono żadnego zaznaczenia. Pozostaw PDF bez zmian.',
  },
  'pdf.review-summary': {
    label: 'Podsumowanie recenzji',
    prompt:
      'Podsumuj problemy, pytania i dalsze działania w przechwyconym zaznaczeniu. Jeśli nie ma zaznaczenia, przeczytaj PDF i jego komentarze do recenzji. Pozostaw PDF bez zmian.',
  },
  'pdf.process-notes': {
    label: 'Przetwórz komentarze',
    prompt:
      'Przeczytaj komentarze do recenzji PDF w bieżącym zakresie i zaproponuj kolejne działania. Zapytaj o zgodę przed wprowadzeniem zmian w dokumencie, o które użytkownik nie prosił.',
  },
  'pdf.fill-form': {
    label: 'Wypełnij formularz',
    prompt:
      'Sprawdź edytowalne pola formularza. Zapytaj o brakujące odpowiedzi; nigdy nie wymyślaj danych osobowych. Wpisz tylko wartości, które użytkownik wyraźnie poda. Nigdy nie podpisuj, nie zapisuj ani nie eksportuj.',
  },
  'pdf.explain': {
    label: 'Wyjaśnij zaznaczenie',
    prompt: 'Wyjaśnij tylko przechwycony zaznaczony tekst. Pozostaw PDF bez zmian.',
  },
  'pdf.translate': {
    label: 'Przetłumacz zaznaczenie',
    prompt:
      'Przetłumacz tylko przechwycony zaznaczony tekst na język wskazany przez użytkownika. Jeśli brakuje języka docelowego, zapytaj o niego. Przedstaw tłumaczenie w rozmowie i pozostaw PDF bez zmian, chyba że użytkownik wyraźnie poprosi o zastąpienie tekstu.',
  },
  'pdf.rewrite': {
    label: 'Przeredaguj zaznaczenie',
    prompt:
      'Popraw przejrzystość przechwyconego zaznaczonego tekstu bez wymyślania faktów ani zmiany jego znaczenia. Zastosuj przeredagowanie tylko w obrębie tego przechwyconego zaznaczenia za pomocą narzędzia do zastępowania zaznaczenia. Nigdy nie zapisuj ani nie eksportuj.',
  },
  'pdf.redact': {
    label: 'Usuń treść zaznaczenia',
    prompt:
      'Zastosuj rzeczywistą redakcję z usunięciem treści tylko do przechwyconego zaznaczonego tekstu za pomocą narzędzia do redakcji zaznaczenia. Nie poddawaj redakcji żadnej innej treści. Nigdy nie zapisuj ani nie eksportuj. Poinformuj, że tę operację można cofnąć tylko dopóty, dopóki pozostaje najnowszą zmianą.',
  },
} satisfies AgentPanelPdfPresetStrings
