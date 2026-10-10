// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported: '無法附加此類檔案。請附加文字、Word、Excel、PowerPoint 或 PDF 檔案。',
  needsOcr: '開啟文字辨識（OCR）後才能附加圖片。',
  fileTooLarge: '此檔案太大，無法附加。',
  totalTooLarge: '所附檔案總大小過大。請移除一個後再試一次。',
  tooMany: '附加的檔案過多。請移除一個後再試一次。',
  unavailable: '目前無法使用附件功能。',
  ocrToggle: '辨識圖片和掃描頁面中的文字（OCR，在此裝置上）',
} satisfies AgentAttachmentStrings
