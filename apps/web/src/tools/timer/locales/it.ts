// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Conto alla rovescia',
  stopwatch: 'Cronometro',
  timer: 'Timer',
  hours: 'Ore',
  minutes: 'Minuti',
  seconds: 'Secondi',
  start: 'Avvia',
  pause: 'Pausa',
  goOn: 'Riprendi',
  startOver: 'Ricomincia',
  moreTime: 'Aggiungi {time}',
  stopSound: 'Ferma il suono',
  remove: 'Rimuovi questo timer',
  endsAt: 'Termina alle {time}',
  paused: 'In pausa',
  over: 'Tempo scaduto',
  sound: 'Suono allo scadere',
  notification: 'Notifica allo scadere',
  notificationBlocked:
    'Le notifiche per GladOffice sono disattivate. Puoi abilitarle nelle impostazioni del browser o del computer.',
  fullScreen: 'Schermo intero',
  leaveFullScreen: 'Esci da schermo intero',
  stop: 'Ferma',
  lap: 'Giro',
  laps: 'Giri',
  lapTime: 'Tempo',
  total: 'Totale',
  reset: 'Azzera',
} satisfies Record<keyof typeof en, string>
