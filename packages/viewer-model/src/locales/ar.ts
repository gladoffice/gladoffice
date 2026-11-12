// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'نموذج ثلاثي الأبعاد',
  editIn3d: 'Edit in 3D editor',
  resetView: 'إعادة تعيين العرض',
  wireframe: 'الإطار السلكي',
  grid: 'الشبكة',
  axes: 'المحاور',
  size: 'الحجم {x} × {y} × {z}',
  triangles: 'المثلثات: {count}',
  vertices: 'الرؤوس: {count}',
  missing: 'لم يُحمَّل، خارج هذا الملف: {names}',
  errorOutside: 'يحتاج هذا النموذج إلى ملفات غير موجودة بداخله: {names}',
  errorDecoder: 'يحتاج هذا النموذج إلى مفكك ترميز غير مضمّن: {names}',
  errorUnreadable: 'لا يمكن قراءة هذا النموذج',
  errorWebgl: 'لا يستطيع هذا المتصفح عرض النماذج ثلاثية الأبعاد (WebGL غير متاح)',
  saveFailed: 'تعذّر حفظ هذا النموذج بهذه الصيغة',
} satisfies Record<keyof typeof en, string>
