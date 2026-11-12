// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: '도면',
  fit: '맞춤',
  zoomIn: '확대',
  zoomOut: '축소',
  layers: '레이어',
  lightGround: '밝은 배경',
  darkGround: '어두운 배경',
  errorTooLarge: '이 도면은 너무 커서 표시할 수 없습니다',
  errorUnreadable: '이 파일은 GladOffice에서 읽을 수 있는 DXF 도면이 아닙니다',
  saveFailed: '이 도면을 이 형식으로 저장할 수 없습니다',
  pdfTextLeftOut: '일부 텍스트에 PDF 글꼴로 쓸 수 없는 문자가 있어 제외되었습니다',
} satisfies Record<keyof typeof en, string>
