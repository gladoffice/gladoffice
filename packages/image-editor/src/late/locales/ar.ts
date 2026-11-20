// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'تدوير بزاوية محددة',
  rotateAngleField: 'الزاوية',
  rotateAngleHint: 'القيم الموجبة للتدوير باتجاه عقارب الساعة، والسالبة للتدوير عكس اتجاهها.',
  transform: 'تحويل',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'اسحب زاوية للتشويه، أو اضغط Shift واسحب للتحجيم، أو اسحب من الداخل للنقل',
  textHint: 'اكتب، ثم اضغط Ctrl+Enter أو انقر خارج المربع',
  copyPressKeys: 'لا يمكن الكتابة في الحافظة هنا. اضغط {keys} بدلًا من ذلك.',
  removingBackground: 'جارٍ إزالة الخلفية…',
  magneticHint: 'انقر للبدء، وتحرك على امتداد الحافة، ثم انقر نقرًا مزدوجًا أو اضغط Enter للإغلاق',
  penHint: 'انقر لإضافة نقاط، واسحب للحصول على نقاط ناعمة؛ وانقر النقطة الأولى للإغلاق',
  warpHint: 'اسحب نقطة لثني الصورة؛ Enter للتطبيق وEsc للإلغاء',
  sampleAllLayers: 'أخذ عينات من كل الطبقات',
  swapSides: 'تبديل العرض والارتفاع',
  foregroundToTransparent: 'من المقدمة إلى الشفافية',
  batchFailed: 'تعذّر تصدير الصور: {error}',
  batchProgress: '{current} من {total}',
} satisfies Record<keyof typeof en, string>
