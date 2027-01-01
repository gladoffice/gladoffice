// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Odpočet',
  stopwatch: 'Stopky',
  timer: 'Časovač',
  hours: 'Hodiny',
  minutes: 'Minuty',
  seconds: 'Sekundy',
  start: 'Spustit',
  pause: 'Pozastavit',
  goOn: 'Pokračovat',
  startOver: 'Spustit znovu',
  moreTime: 'Přidat {time}',
  stopSound: 'Vypnout zvuk',
  remove: 'Odebrat časovač',
  endsAt: 'Končí v {time}',
  paused: 'Pozastaveno',
  over: 'Čas vypršel',
  sound: 'Zvuk při vypršení',
  notification: 'Oznámení při vypršení',
  notificationBlocked:
    'Oznámení pro GladOffice jsou vypnutá. Můžete je povolit v nastavení prohlížeče nebo počítače.',
  fullScreen: 'Celá obrazovka',
  leaveFullScreen: 'Ukončit režim celé obrazovky',
  stop: 'Zastavit',
  lap: 'Kolo',
  laps: 'Kola',
  lapTime: 'Čas',
  total: 'Celkem',
  reset: 'Vynulovat',
} satisfies Record<keyof typeof en, string>
