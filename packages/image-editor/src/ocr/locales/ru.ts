// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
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
} satisfies Record<keyof typeof en, string>
