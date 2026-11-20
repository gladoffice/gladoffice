// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'ИИ',
  aiFillHint:
    'Удалите объект или дефект с помощью модели ИИ. При первом использовании модель скачается (около 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
