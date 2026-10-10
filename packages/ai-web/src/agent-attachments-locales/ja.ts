// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'この種類のファイルは添付できません。テキスト、Word、Excel、PowerPoint、PDF のファイルを添付してください。',
  needsOcr: '画像を添付するには、テキスト認識 (OCR) をオンにしてください。',
  fileTooLarge: 'このファイルは大きすぎて添付できません。',
  totalTooLarge:
    '添付したファイルの合計サイズが大きすぎます。1 つ削除してから、もう一度お試しください。',
  tooMany: '添付しているファイルが多すぎます。1 つ削除してから、もう一度お試しください。',
  unavailable: '現在、添付ファイルは利用できません。',
  ocrToggle: '画像やスキャンしたページ内のテキストを認識する (OCR、このデバイス上)',
} satisfies AgentAttachmentStrings
