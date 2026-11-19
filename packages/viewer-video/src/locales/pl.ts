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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'Nie można zapisać tego filmu w tym formacie',
  noSound:
    'Ta przeglądarka nie może zakodować dźwięku dla formatu {format}: zapisany film nie ma dźwięku',
  scaledDown:
    'Ta przeglądarka nie może zakodować formatu {format} przy tym rozmiarze filmu: zapisano w rozmiarze {width} × {height}',
} satisfies Record<keyof typeof en, string>
