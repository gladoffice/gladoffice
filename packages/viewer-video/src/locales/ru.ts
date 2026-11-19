// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Видео',
  play: 'Воспроизвести',
  pause: 'Приостановить',
  frameBack: 'Предыдущий кадр',
  frameForward: 'Следующий кадр',
  position: 'Позиция',
  speed: 'Скорость',
  volume: 'Громкость',
  mute: 'Без звука',
  unmute: 'Включить звук',
  fullScreen: 'Во весь экран',
  exitFullScreen: 'Выйти из полноэкранного режима',
  markStart: 'Задать начало',
  markEnd: 'Задать конец',
  clearPart: 'Сбросить фрагмент',
  part: 'Фрагмент {start} – {end}',
  saveFrame: 'Сохранить кадр как PNG',
  editFrame: 'Править кадр в редакторе изображений',
  cannotPlay: 'Это видео нельзя воспроизвести в этом браузере',
  damaged: 'Похоже, файл повреждён или не является видео',
  noPicture:
    'Браузер не может показать изображение этого видео, но звук по-прежнему воспроизводится',
  noPictureSilent: 'Браузер не может показать изображение этого видео',
  saveFailed: 'Не удалось сохранить это видео в таком формате',
  noSound:
    'Этот браузер не может закодировать звук для {format}: в сохранённом видео не будет звука',
  scaledDown:
    'Этот браузер не может закодировать {format} при таком размере видео: оно сохранено в размере {width} × {height}',
} satisfies Record<keyof typeof en, string>
