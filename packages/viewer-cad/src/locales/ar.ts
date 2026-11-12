// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'الرسم',
  fit: 'ملاءمة',
  zoomIn: 'تكبير',
  zoomOut: 'تصغير',
  layers: 'الطبقات',
  lightGround: 'خلفية فاتحة',
  darkGround: 'خلفية داكنة',
  errorTooLarge: 'هذا الرسم كبير جدًا بحيث يتعذّر عرضه',
  errorUnreadable: 'هذا الملف ليس رسم DXF يمكن لـ GladOffice قراءته',
  saveFailed: 'تعذّر حفظ هذا الرسم بهذا التنسيق',
  pdfTextLeftOut: 'يستخدم بعض النص أحرفًا لا يستطيع خط PDF كتابتها، فتم تخطيه',
} satisfies Record<keyof typeof en, string>
