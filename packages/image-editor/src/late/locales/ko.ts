// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '지정한 각도로 회전',
  rotateAngleField: '각도',
  rotateAngleHint: '양수는 시계 방향, 음수는 시계 반대 방향으로 회전합니다.',
  transform: '변형',
  adjustments: '조정',
  imageRotation: '이미지 회전',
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
  aiFill: 'AI',
  aiFillHint: 'AI 모델로 물체나 잡티를 제거합니다. 처음 사용할 때 모델(약 14 MB)을 다운로드합니다.',
  aiFillHintInApp: 'AI 모델로 물체나 잡티를 제거합니다.',
  searchCommands: '명령 검색',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
