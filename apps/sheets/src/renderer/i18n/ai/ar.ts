// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const ar = {
  aiOpenAssistant: 'فتح مساعد الذكاء الاصطناعي',
  aiAskBtn: 'اسأل الذكاء الاصطناعي',
  aiCheckBtn: 'فحص بالذكاء الاصطناعي',
  aiCheckPrompt:
    'افحص هذا الجدول بحثًا عن المشكلات: 1) أخطاء الصيغ (#REF! و#DIV/0! وغيرها)، ونطاقات لا تغطي كل البيانات، وأعمدة ناقصة في صفوف الإجمالي؛ 2) خلط الأرقام والنصوص في العمود نفسه، وتنسيقات تواريخ غير موحدة، وقيم شاذة وصفوف مكررة؛ 3) إجماليات لا تطابق التفاصيل، وأعمدة نسب مئوية لا يبلغ مجموعها 100%. اذكر المشكلات التي وجدتها واقترح الإصلاحات',
  aiAnalyzeBtn: 'تحليل بالذكاء الاصطناعي',
  aiAnalyzePrompt: 'حلّل بيانات هذا الجدول ولخّص أهم النتائج والاتجاهات والقيم الشاذة',
  aiComposerPlaceholder: 'اطلب من الذكاء الاصطناعي تحليل هذا المصنف أو تعديله…',
  aiSend: 'إرسال',
  aiCancel: 'إلغاء',
  aiToolWorkbookContext: 'قراءة معلومات المصنف',
  aiToolReadRange: 'قراءة النطاق',
  aiToolReadRangeOf: 'قراءة النطاق {range}',
  aiToolAggregate: 'تجميع النطاق',
  aiToolAggregateOf: 'تجميع النطاق {range}',
  aiToolLoadGuide: 'تحميل الدليل',
  aiToolLoadGuideOf: 'تحميل الأدلة {names}',
  aiToolReadFormats: 'قراءة التنسيقات',
  aiToolReadFormatsOf: 'قراءة التنسيقات {range}',
  aiToolSheetFeatures: 'قراءة حالة ميزات الورقة',
  aiToolReadCells: 'قراءة الخلايا',
  aiToolReadCellsCount: 'قراءة {count} من الخلايا',
  aiToolPropose: 'إنشاء خطة تغييرات',
  aiToolCreateDocument: 'إنشاء ملف جديد',
  aiToolFindCells: 'البحث عن خلايا',
  aiToolFindCellsOf: 'تم العثور على "{query}" ({count} من التطابقات)',
  aiToolFindErrors: 'تم فحص أخطاء الصيغ (عُثر على {count})',
  aiToolSelectRange: 'تحديد نطاق',
  aiToolSelectRangeOf: 'تم تحديد {range}',
  aiToolTracePrecedents: 'تتبع الخلايا المؤثرة',
  aiToolTracePrecedentsOf: 'الخلايا المؤثرة في {address}',
  aiToolTraceDependents: 'تتبع الخلايا التابعة',
  aiToolTraceDependentsOf: 'الخلايا التابعة لـ {address} ({count})',
} satisfies Record<keyof typeof zh, string>
