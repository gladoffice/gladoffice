// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Cuenta atrás',
  stopwatch: 'Cronómetro',
  timer: 'Temporizador',
  hours: 'Horas',
  minutes: 'Minutos',
  seconds: 'Segundos',
  start: 'Iniciar',
  pause: 'Pausar',
  goOn: 'Continuar',
  startOver: 'Volver a empezar',
  moreTime: 'Añadir {time}',
  stopSound: 'Silenciar',
  remove: 'Quitar este temporizador',
  endsAt: 'Termina a las {time}',
  paused: 'En pausa',
  over: 'Se acabó el tiempo',
  sound: 'Sonido al terminar',
  notification: 'Notificación al terminar',
  notificationBlocked:
    'Las notificaciones de GladOffice están desactivadas. Puedes activarlas en la configuración del navegador o del equipo.',
  fullScreen: 'Pantalla completa',
  leaveFullScreen: 'Salir de pantalla completa',
  stop: 'Detener',
  lap: 'Vuelta',
  laps: 'Vueltas',
  lapTime: 'Tiempo',
  total: 'Total',
  reset: 'Restablecer',
} satisfies Record<keyof typeof en, string>
