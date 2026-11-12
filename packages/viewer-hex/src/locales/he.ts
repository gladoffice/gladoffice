// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'לא ניתן לפתוח את הפורמט הזה; מוצג בהקסדצימלי',
  size: 'גודל: {size}',
  type: 'סוג: {type}',
  unknown: 'לא ידוע',
  dump: 'תצוגה הקסדצימלית',
} satisfies Record<keyof typeof en, string>
