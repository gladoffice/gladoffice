// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported: '无法附加此类文件。请附加文本、Word、Excel、PowerPoint 或 PDF 文件。',
  needsOcr: '开启文字识别（OCR）后才能附加图片。',
  fileTooLarge: '此文件太大，无法附加。',
  totalTooLarge: '所附文件总大小过大。请移除一个后重试。',
  tooMany: '附加的文件过多。请移除一个后重试。',
  unavailable: '目前无法使用附件功能。',
  ocrToggle: '识别图片和扫描页面中的文字（OCR，在此设备上）',
} satisfies AgentAttachmentStrings
