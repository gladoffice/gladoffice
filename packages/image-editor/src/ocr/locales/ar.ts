// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'التعرّف على النص (OCR)',
  ocrTitle: 'التعرّف على النص',
  ocrLanguage: 'اللغة',
  ocrArea: 'المنطقة',
  ocrAreaSelection: 'المنطقة المحددة',
  ocrAreaWhole: 'الصورة كاملة',
  ocrRecognise: 'تعرّف على النص',
  ocrRecognising: 'جارٍ التعرّف على النص… {percent}',
  ocrResult: 'النص المستخرج',
  ocrNothing: 'لم يُعثر على نص.',
  ocrFailed: 'تعذّر التعرّف على النص. تحقّق من الاتصال وحاول مرة أخرى.',
  ocrCopied: 'تم النسخ',
  ocrAddLayers: 'إضافة كطبقات نصية',
} satisfies Record<keyof typeof en, string>
