// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/ar.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'فحص AI',
    prompt:
      'افحص هذا الجدول بحثًا عن المشكلات: 1) أخطاء الصيغ (#REF! و#DIV/0! وغيرها)، ونطاقات لا تغطي كل البيانات، وأعمدة ناقصة في صفوف الإجمالي؛ 2) خلط الأرقام والنصوص في العمود نفسه، وتنسيقات تواريخ غير موحدة، وقيم شاذة وصفوف مكررة؛ 3) إجماليات لا تطابق التفاصيل، وأعمدة نسب مئوية لا يبلغ مجموعها 100%. اذكر المشكلات التي وجدتها واقترح الإصلاحات',
  },
  'sheets.analyze': {
    label: 'تحليل AI',
    prompt: 'حلّل بيانات هذا الجدول ولخّص أهم النتائج والاتجاهات والقيم الشاذة',
  },
  'sheets.translate': {
    label: 'ترجمة',
    prompt: 'ترجم نص النطاق المحدد إلى {language} واكتب الترجمات في الخلايا نفسها.',
  },
} satisfies AgentPanelSheetsPresetStrings
