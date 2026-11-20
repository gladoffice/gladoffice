// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'AIモデルで不要な物や汚れを取り除きます。初回利用時にモデルをダウンロードします（約14 MB）。',
} satisfies Record<keyof typeof en, string>
