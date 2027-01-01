// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Odliczanie',
  stopwatch: 'Stoper',
  timer: 'Minutnik',
  hours: 'Godziny',
  minutes: 'Minuty',
  seconds: 'Sekundy',
  start: 'Start',
  pause: 'Wstrzymaj',
  goOn: 'Wznów',
  startOver: 'Zacznij od nowa',
  moreTime: 'Dodaj {time}',
  stopSound: 'Wyłącz dźwięk',
  remove: 'Usuń ten minutnik',
  endsAt: 'Koniec o {time}',
  paused: 'Wstrzymano',
  over: 'Czas minął',
  sound: 'Dźwięk na koniec',
  notification: 'Powiadomienie na koniec',
  notificationBlocked:
    'Powiadomienia GladOffice są wyłączone. Możesz na nie zezwolić w ustawieniach przeglądarki lub komputera.',
  fullScreen: 'Pełny ekran',
  leaveFullScreen: 'Wyjdź z trybu pełnoekranowego',
  stop: 'Zatrzymaj',
  lap: 'Okrążenie',
  laps: 'Okrążenia',
  lapTime: 'Czas',
  total: 'Łącznie',
  reset: 'Resetuj',
} satisfies Record<keyof typeof en, string>
