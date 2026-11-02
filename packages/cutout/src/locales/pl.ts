// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Usuń tło',
  method: 'Metoda',
  oneClick: 'Usuń jednym kliknięciem',
  byColor: 'Według koloru',
  original: 'Oryginał',
  result: 'Wynik',
  firstUse: 'Jednorazowe pobranie około {size}',
  downloading: 'Pobieranie… {percent}%',
  finding: 'Wykrywanie głównego obiektu…',
  failed: 'Opcja „Usuń jednym kliknięciem” nie działa na tym urządzeniu. Wypróbuj „Według koloru”.',
  cannotChange: 'Tego obrazu nie można tutaj zmienić.',
  colorToRemove: 'Kolor do usunięcia',
  clickColor: 'Kliknij kolor do usunięcia',
  tolerance: 'Tolerancja',
  fromEdges: 'Tylko tam, gdzie dotyka krawędzi',
  apply: 'Zastosuj',
  cancel: 'Anuluj',
  close: 'Zamknij',
} satisfies Record<keyof typeof en, string>
