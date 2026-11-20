// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Buang objek atau cela pada imej menggunakan model AI. Model akan dimuat turun ketika digunakan buat kali pertama (kira-kira 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
