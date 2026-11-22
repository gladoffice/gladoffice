// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'تدوير بزاوية محددة',
  rotateAngleField: 'الزاوية',
  rotateAngleHint: 'القيم الموجبة للتدوير باتجاه عقارب الساعة، والسالبة للتدوير عكس اتجاهها.',
  transform: 'تحويل',
  adjustments: 'تعديلات',
  imageRotation: 'تدوير الصورة',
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
  aiFill: 'AI',
  aiFillHint:
    'أزل عنصرًا أو عيبًا في الصورة باستخدام نموذج ذكاء اصطناعي. يُنزّل النموذج عند أول استخدام (حوالي 14 MB).',
  aiFillHintInApp: 'أزل عنصرًا أو عيبًا في الصورة باستخدام نموذج ذكاء اصطناعي.',
  searchCommands: 'البحث عن الأوامر',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
