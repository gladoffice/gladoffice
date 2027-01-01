// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Contagem',
  stopwatch: 'Cronômetro',
  timer: 'Temporizador',
  hours: 'Horas',
  minutes: 'Minutos',
  seconds: 'Segundos',
  start: 'Iniciar',
  pause: 'Pausar',
  goOn: 'Continuar',
  startOver: 'Recomeçar',
  moreTime: 'Adicionar {time}',
  stopSound: 'Parar o som',
  remove: 'Remover este temporizador',
  endsAt: 'Termina às {time}',
  paused: 'Em pausa',
  over: 'O tempo acabou',
  sound: 'Som no fim',
  notification: 'Notificação no fim',
  notificationBlocked:
    'As notificações do GladOffice estão desativadas. Você pode permiti-las nas configurações do navegador ou do computador.',
  fullScreen: 'Tela cheia',
  leaveFullScreen: 'Sair da tela cheia',
  stop: 'Parar',
  lap: 'Volta',
  laps: 'Voltas',
  lapTime: 'Tempo',
  total: 'Total',
  reset: 'Zerar',
} satisfies Record<keyof typeof en, string>
