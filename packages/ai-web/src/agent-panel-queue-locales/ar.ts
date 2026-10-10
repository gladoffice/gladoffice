// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'تعديلات في الانتظار',
  count: '{count} / {max}',
  locate: 'تحديد موضع المقطع',
  edit: 'تعديل التعليمات',
  instruction: 'التعليمات',
  discard: 'إزالة التعديل من قائمة الانتظار',
  clear: 'مسح قائمة الانتظار',
  confirmClear: 'إزالة جميع التعديلات من قائمة الانتظار؟ العدد: {count}',
  send: 'إرسال التعديلات في قائمة الانتظار',
  orphan: 'لم يعد المقطع الأصلي متاحًا.',
  unavailable: 'تعذّر إعداد التعديلات في قائمة الانتظار. راجع القائمة وحاول مرة أخرى.',
  fold: 'إظهار التعديلات في قائمة الانتظار أو إخفاؤها',
} satisfies AgentPanelQueueStrings
