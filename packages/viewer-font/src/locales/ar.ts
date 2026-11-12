// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'عروض الخط',
  info: 'معلومات',
  sample: 'عيّنة',
  glyphs: 'الغليفات',
  family: 'العائلة',
  style: 'النمط',
  version: 'الإصدار',
  designer: 'المصمم',
  license: 'الترخيص',
  glyphCount: 'الغليفات',
  unitsPerEm: 'وحدات لكل em',
  scripts: 'الكتابات',
  axes: 'المحاور المتغيرة',
  sampleText: 'نص العيّنة',
  sampleDefault: 'نص حكيم له سر قاطع وذو شأن عظيم مكتوب على ثوب أخضر ومغلف بجلد أزرق',
  noGlyphs: 'لا يحتوي هذا الخط على أي أحرف.',
  copied: 'تم نسخ {char}',
  unknown: 'هذا الملف ليس خطًا يستطيع GladOffice قراءته.',
  collection: 'مجموعات الخطوط غير مدعومة.',
  corrupt: 'الخط تالف ولا يمكن قراءته.',
} satisfies Record<keyof typeof en, string>
