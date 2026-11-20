// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: '텍스트 인식(OCR)',
  ocrTitle: '텍스트 인식',
  ocrLanguage: '언어',
  ocrArea: '영역',
  ocrAreaSelection: '선택 영역',
  ocrAreaWhole: '전체 이미지',
  ocrRecognise: '인식',
  ocrRecognising: '텍스트 인식 중… {percent}',
  ocrResult: '인식된 텍스트',
  ocrNothing: '텍스트를 찾지 못했습니다.',
  ocrFailed: '텍스트를 인식하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도하세요.',
  ocrCopied: '복사됨',
  ocrAddLayers: '텍스트 레이어로 추가',
} satisfies Record<keyof typeof en, string>
