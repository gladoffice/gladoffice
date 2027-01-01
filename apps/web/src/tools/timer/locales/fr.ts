// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Compte à rebours',
  stopwatch: 'Chronomètre',
  timer: 'Minuteur',
  hours: 'Heures',
  minutes: 'Minutes',
  seconds: 'Secondes',
  start: 'Démarrer',
  pause: 'Mettre en pause',
  goOn: 'Reprendre',
  startOver: 'Recommencer',
  moreTime: 'Ajouter {time}',
  stopSound: 'Couper le son',
  remove: 'Supprimer ce minuteur',
  endsAt: 'Se termine à {time}',
  paused: 'En pause',
  over: 'Temps écoulé',
  sound: 'Son à la fin',
  notification: 'Notification à la fin',
  notificationBlocked:
    'Les notifications de GladOffice sont désactivées. Vous pouvez les autoriser dans les paramètres du navigateur ou de l’ordinateur.',
  fullScreen: 'Plein écran',
  leaveFullScreen: 'Quitter le plein écran',
  stop: 'Arrêter',
  lap: 'Tour',
  laps: 'Tours',
  lapTime: 'Temps',
  total: 'Total',
  reset: 'Remettre à zéro',
} satisfies Record<keyof typeof en, string>
