// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Wygeneruj obraz',
  fillTitle: 'Wypełnienie generatywne',
  prompt: 'Opisz obraz',
  fillPrompt: 'Opisz, co umieścić w zaznaczeniu',
  shape: 'Kształt',
  fromFrame: 'Kształt ramki',
  landscape: 'Poziomy',
  square: 'Kwadratowy',
  portrait: 'Pionowy',
  model: 'Identyfikator modelu',
  cost: 'Przycisk Generuj wysyła opis do {provider}, twojego dostawcy AI, który pobiera opłatę za obraz.',
  fillCost:
    'Przycisk Generuj wysyła opis i fragment obrazu wokół zaznaczenia do {provider}, twojego dostawcy AI, który pobiera opłatę za obraz.',
  generate: 'Generuj',
  cancel: 'Anuluj',
  close: 'Zamknij',
  started: 'Generating the picture…',
  working: 'Generowanie obrazu… {seconds} s. {provider} może pobrać opłatę, nawet jeśli anulujesz.',
  refused:
    '{provider} odrzucił ten opis zgodnie ze swoimi zasadami dotyczącymi treści. Zmień go i spróbuj ponownie.',
  noPicture:
    '{provider} nie przesłał obrazu. Być może opis został odrzucony: zmień go i spróbuj ponownie.',
  changed: 'Ustawienia AI się zmieniły, więc nic nie wysłano. Zamknij to okno i spróbuj ponownie.',
  change: 'Zmień istniejący obraz',
  changePrompt: 'Opisz, co zmienić',
  changeCost:
    'Przycisk Generuj wysyła opis i istniejący obraz (przycięty, ale bez filtrów i kształtu) do {provider}, twojego dostawcy AI, który pobiera opłatę za obraz.',
  count: 'Liczba obrazów do wyboru',
  each: '{provider} pobiera opłatę za każdy obraz.',
  choose:
    'Wybierz obraz, którego chcesz użyć. Pozostałe nie zostaną zachowane, a Anuluj odrzuca wszystkie.',
  option: 'Obraz {number}',
  unreadable: 'Nie udało się odczytać tego obrazu, więc nic nie wysłano.',
} satisfies PictureStrings
