// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Чертёж',
  fit: 'Вписать',
  zoomIn: 'Увеличить',
  zoomOut: 'Уменьшить',
  layers: 'Слои',
  lightGround: 'Светлый фон',
  darkGround: 'Тёмный фон',
  errorTooLarge: 'Этот чертёж слишком большой для отображения',
  errorUnreadable: 'Этот файл не является чертежом DXF, который GladOffice может прочитать',
  saveFailed: 'Не удалось сохранить этот чертёж в этом формате',
  pdfTextLeftOut:
    'Часть текста содержит символы, которые шрифт PDF не может записать, и была пропущена',
} satisfies Record<keyof typeof en, string>
