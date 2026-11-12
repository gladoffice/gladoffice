// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'يتعذر فتح هذا التنسيق؛ يُعرض بالنظام السداسي عشري',
  size: 'الحجم: {size}',
  type: 'النوع: {type}',
  unknown: 'غير معروف',
  dump: 'تفريغ سداسي عشري',
} satisfies Record<keyof typeof en, string>
