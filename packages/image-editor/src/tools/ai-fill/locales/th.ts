// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint: 'ลบวัตถุหรือตำหนิด้วยโมเดล AI ระบบจะดาวน์โหลดโมเดลเมื่อใช้งานครั้งแรก (ประมาณ 14 MB)',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
