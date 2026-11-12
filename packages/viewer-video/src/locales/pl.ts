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
  saveFailed: 'Nie można zapisać tego filmu w tym formacie',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
