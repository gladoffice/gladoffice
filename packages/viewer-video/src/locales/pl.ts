// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Wideo',
  play: 'Odtwórz',
  pause: 'Wstrzymaj',
  frameBack: 'Poprzednia klatka',
  frameForward: 'Następna klatka',
  position: 'Pozycja',
  speed: 'Szybkość',
  volume: 'Głośność',
  mute: 'Wycisz',
  unmute: 'Włącz dźwięk',
  fullScreen: 'Pełny ekran',
  exitFullScreen: 'Zamknij pełny ekran',
  markStart: 'Ustaw początek',
  markEnd: 'Ustaw koniec',
  clearPart: 'Wyczyść fragment',
  part: 'Fragment {start} – {end}',
  saveFrame: 'Zapisz klatkę jako PNG',
  editFrame: 'Edytuj klatkę w edytorze obrazów',
  cannotPlay: 'Ten film nie może być odtworzony w tej przeglądarce',
  damaged: 'Plik jest prawdopodobnie uszkodzony lub nie jest plikiem wideo',
  noPicture: 'Ta przeglądarka nie może wyświetlić obrazu z filmu, ale nadal odtwarza dźwięk.',
  noPictureSilent: 'Ta przeglądarka nie może wyświetlić obrazu z filmu',
  saveFailed: 'Nie można zapisać tego filmu w tym formacie',
  noSound:
    'Ta przeglądarka nie może zakodować dźwięku dla formatu {format}: zapisany film nie ma dźwięku',
  scaledDown:
    'Ta przeglądarka nie może zakodować formatu {format} przy tym rozmiarze filmu: zapisano w rozmiarze {width} × {height}',
  // English until translated
  opusSound:
    'Dźwięk zapisano w formacie Opus, ponieważ ta przeglądarka nie może kodować w AAC. Niektóre odtwarzacze i aplikacje mogą go nie odtworzyć',
  installAdvice:
    'Aby dodać obsługę MP4 (H.264 i AAC), uruchom polecenie {command} w terminalu, a następnie uruchom ponownie GladOffice.',
  installAdviceGeneric:
    'Aby dodać obsługę MP4 (H.264 i AAC), zainstaluj dostępny w swojej dystrybucji zestaw wtyczek GStreamer „bad”, a następnie uruchom ponownie GladOffice.',
} satisfies Record<keyof typeof en, string>
