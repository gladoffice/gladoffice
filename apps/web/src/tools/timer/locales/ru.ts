// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Отсчёт',
  stopwatch: 'Секундомер',
  timer: 'Таймер',
  hours: 'Часы',
  minutes: 'Минуты',
  seconds: 'Секунды',
  start: 'Запустить',
  pause: 'Пауза',
  goOn: 'Продолжить',
  startOver: 'Запустить заново',
  moreTime: 'Добавить {time}',
  stopSound: 'Выключить звук',
  remove: 'Удалить этот таймер',
  endsAt: 'Окончание в {time}',
  paused: 'На паузе',
  over: 'Время вышло',
  sound: 'Звук по окончании',
  notification: 'Уведомление по окончании',
  notificationBlocked:
    'Уведомления GladOffice отключены. Их можно разрешить в настройках браузера или компьютера.',
  fullScreen: 'Полноэкранный режим',
  leaveFullScreen: 'Выйти из полноэкранного режима',
  stop: 'Остановить',
  lap: 'Круг',
  laps: 'Круги',
  lapTime: 'Время',
  total: 'Всего',
  reset: 'Сбросить',
} satisfies Record<keyof typeof en, string>
