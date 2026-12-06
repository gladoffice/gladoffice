// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'المؤلفون',
  authorName: 'الاسم',
  authorRole: 'الدور',
  addAuthor: 'إضافة مؤلف',
  removeAuthor: 'إزالة',
  description: 'الوصف',
  language: 'اللغة',
  languageError: 'استخدم وسوم لغة مثل en أو zh-Hans، وافصل بينها بفواصل.',
  limitError: 'استخدم ما لا يزيد على 100 إدخال، بحد أقصى 4,096 حرفًا لكل إدخال.',
  license: 'الترخيص',
  licenseError: 'استخدم تعبير ترخيص SPDX مثل CC-BY-4.0 أو MIT OR Apache-2.0.',
  licenseText: 'نص الترخيص',
  source: 'المصدر',
  roleAuthor: 'المؤلف',
  roleComposer: 'الملحن',
  roleLyricist: 'كاتب الكلمات',
  roleArranger: 'الموزع الموسيقي',
  roleArtist: 'الفنان',
  roleEditor: 'المحرر',
  roleTranslator: 'المترجم',
  roleIllustrator: 'الرسام التوضيحي',
} satisfies Record<keyof typeof en, string>
