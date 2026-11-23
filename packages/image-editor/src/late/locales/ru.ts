// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Повернуть на заданный угол',
  rotateAngleField: 'Угол',
  rotateAngleHint: 'Положительный угол — поворот по часовой стрелке, отрицательный — против.',
  transform: 'Преобразовать',
  adjustments: 'Коррекция',
  imageRotation: 'Поворот изображения',
  ocrMenu: 'Распознать текст (OCR)',
  ocrTitle: 'Распознать текст',
  ocrLanguage: 'Язык',
  ocrArea: 'Область',
  ocrAreaSelection: 'Выделение',
  ocrAreaWhole: 'Всё изображение',
  ocrRecognise: 'Распознать',
  ocrRecognising: 'Распознавание текста… {percent}',
  ocrResult: 'Распознанный текст',
  ocrNothing: 'Текст не найден.',
  ocrFailed: 'Не удалось распознать текст. Проверьте подключение и попробуйте ещё раз.',
  ocrCopied: 'Скопировано',
  ocrAddLayers: 'Добавить как текстовые слои',
  aiFill: 'ИИ',
  aiFillHint:
    'Удалите объект или дефект с помощью модели ИИ. При первом использовании модель скачается (около 14 MB).',
  aiFillHintInApp: 'Удалите объект или дефект с помощью модели ИИ.',
  searchCommands: 'Поиск команд',
  regions: 'Переключиться между верхней панелью и редактором',
} satisfies Record<keyof typeof en, string>
