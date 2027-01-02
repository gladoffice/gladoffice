// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Narzędzia',
  failed: 'Nie udało się otworzyć narzędzia: {error}',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  notCopied: 'Przeglądarka nie zezwoliła na kopiowanie.',
  files: 'Pliki',
  everyday: 'Na co dzień',
  'short_merge-pdf': 'Połącz PDF-y',
  'short_compress-pictures': 'Kompresuj obrazy',
  'short_remove-background': 'Usuń tło',
  'short_picture-text': 'Tekst z obrazu',
  'short_recording-text': 'Tekst z nagrania',
  tool_calculator: 'Kalkulator',
  tool_qr: 'Kod QR',
  tool_zones: 'Strefy czasowe',
  tool_timer: 'Minutnik',
  tool_dates: 'Daty',
  tool_units: 'Jednostki',
  tool_text: 'Tekst',
  about_calculator: 'Działania, procenty i raty',
  about_qr: 'Tworzenie i odczyt kodów QR',
  about_zones: 'Ta sama chwila w kilku miastach',
  about_timer: 'Odliczanie i stoper',
  about_dates: 'Kalendarz, święta i liczenie dni',
  about_units: 'Długość, masa, temperatura i inne',
  about_text: 'Zliczanie, sortowanie, porządkowanie i porównywanie',
  words_convert:
    'konwerter plików, zmiana formatu, przekonwertuj plik, zamiana na inny format, wiele plików naraz, masowa konwersja plików',
  words_calculator:
    'obliczenia, procent, procenty, rabat, zniżka, kredyt, pożyczka, odsetki, oprocentowanie, rata miesięczna, dodawanie',
  words_qr:
    'kod kreskowy, skaner kodów, skanowanie kodu, odczyt kamerą, odczyt kodu ze zdjęcia, kod wi-fi, wizytówka, vcard',
  words_zones:
    'zegar światowy, różnica czasu, czas lokalny, która godzina, godzina w innych miastach, godzina spotkania, utc, gmt',
  words_timer: 'stoper, odliczanie, alarm, minutnik kuchenny, międzyczas, pomiar czasu',
  words_dates:
    'kalendarz, święto, święta, dni ustawowo wolne, wiek, ile mam lat, urodziny, dni między datami, ile dni do, dni robocze, dodaj dni, numer tygodnia',
  words_units:
    'przelicznik jednostek, konwerter jednostek, długość, masa, temperatura, powierzchnia, objętość, prędkość, jednostki danych, cale na cm, funty na kg, fahrenheit na celsjusza, hektar na metry kwadratowe, mililitry na litry, km/h na m/s, megabajty na gigabajty',
  words_text:
    'licznik słów, liczba słów, licznik znaków, liczba znaków, porównaj teksty, różnice w tekście, sortuj wiersze, usuń powtarzające się linie, wielkie litery, małe litery, usuń nadmiarowe spacje',
  'words_merge-pdf':
    'scal pdf, scalanie plików pdf, pdf w jeden plik, łączenie dokumentów pdf, sklej pdf-y',
  'words_compress-pictures':
    'zmniejsz zdjęcie, mniejszy rozmiar pliku, kompresja zdjęć, zmień wymiary obrazu, zmniejsz wagę zdjęcia, kompresja jpg',
  'words_remove-background':
    'wytnij obiekt, przezroczyste tło, wymaż tło, wytnij postać, zdjęcie bez tła',
  'words_picture-text':
    'ocr, skan, rozpoznawanie tekstu, odczyt tekstu ze zdjęcia, wydobądź tekst ze skanu, zdjęcie na tekst',
  'words_recording-text':
    'transkrypcja nagrania, przepisz nagranie, audio na tekst, zamiana mowy na tekst, rozpoznawanie mowy z pliku, mp3 na tekst',
} satisfies Record<keyof typeof en, string>
