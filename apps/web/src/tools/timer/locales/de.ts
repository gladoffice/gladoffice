// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Countdown',
  stopwatch: 'Stoppuhr',
  timer: 'Timer',
  hours: 'Stunden',
  minutes: 'Minuten',
  seconds: 'Sekunden',
  start: 'Starten',
  pause: 'Pausieren',
  goOn: 'Fortsetzen',
  startOver: 'Neu starten',
  moreTime: '{time} hinzufügen',
  stopSound: 'Ton ausschalten',
  remove: 'Timer entfernen',
  endsAt: 'Endet um {time}',
  paused: 'Pausiert',
  over: 'Zeit abgelaufen',
  sound: 'Ton bei Ablauf',
  notification: 'Benachrichtigung bei Ablauf',
  notificationBlocked:
    'Benachrichtigungen für GladOffice sind deaktiviert. Sie können sie in den Browser- oder Systemeinstellungen erlauben.',
  fullScreen: 'Vollbild',
  leaveFullScreen: 'Vollbild verlassen',
  stop: 'Anhalten',
  lap: 'Runde',
  laps: 'Runden',
  lapTime: 'Zeit',
  total: 'Gesamt',
  reset: 'Zurücksetzen',
} satisfies Record<keyof typeof en, string>
