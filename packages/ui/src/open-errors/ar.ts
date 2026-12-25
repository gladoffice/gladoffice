// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword: 'هذا الملف محمي بكلمة مرور. احفظه أولًا دون كلمة المرور في Office، ثم افتحه هنا.',
  converterOffline:
    'يحتاج هذا التنسيق إلى محوّل المستندات، وهو غير موجود على هذا الجهاز بعد. اتصل بالإنترنت مرة واحدة لتنزيله، ثم حاول مرة أخرى.',
  encryptionUnsupported:
    'يستخدم هذا الملف تشفيرًا لا يستطيع GladOffice فتحه. احفظه أولًا دون كلمة مرور في Office.',
  encryptedDamaged: 'هذا الملف المحمي بكلمة مرور تالف.',
  savedWithoutPassword:
    'حُفظ ملف {format} دون كلمة مرور: لا يمكن الاحتفاظ بكلمة المرور إلا في ملفات Word وExcel وPowerPoint.',
  textInPdfPicture:
    'لن يعثر البحث والنسخ على هذا النص في ملف PDF، لأنه جزء من صورة الصفحة: {texts}',
} satisfies Record<keyof typeof en, string>
