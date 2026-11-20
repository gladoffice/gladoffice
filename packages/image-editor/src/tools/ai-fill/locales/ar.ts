// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'أزل عنصرًا أو عيبًا في الصورة باستخدام نموذج ذكاء اصطناعي. يُنزّل النموذج عند أول استخدام (حوالي 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
