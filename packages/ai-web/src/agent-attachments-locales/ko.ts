// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    '이 파일 형식은 첨부할 수 없습니다. 텍스트, Word, Excel, PowerPoint 또는 PDF 파일을 첨부하세요.',
  needsOcr: '이미지를 첨부하려면 텍스트 인식(OCR)을 켜세요.',
  fileTooLarge: '이 파일은 너무 커서 첨부할 수 없습니다.',
  totalTooLarge: '첨부한 파일의 전체 크기가 너무 큽니다. 하나를 제거한 뒤 다시 시도하세요.',
  tooMany: '첨부한 파일이 너무 많습니다. 하나를 제거한 뒤 다시 시도하세요.',
  unavailable: '지금은 첨부 기능을 사용할 수 없습니다.',
  ocrToggle: '이미지와 스캔한 페이지의 텍스트 인식(OCR, 이 기기에서 처리)',
} satisfies AgentAttachmentStrings
