// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '배경 제거',
  method: '방식',
  oneClick: '원클릭 제거',
  byColor: '색상으로 제거',
  original: '원본',
  result: '결과',
  firstUse: '처음 한 번만 약 {size} 다운로드',
  downloading: '다운로드 중… {percent}%',
  finding: '피사체 감지 중…',
  failed: '이 기기에서는 ‘원클릭 제거’가 작동하지 않습니다. ‘색상으로 제거’를 사용해 보세요.',
  cannotChange: '이 이미지는 여기서 변경할 수 없습니다.',
  colorToRemove: '제거할 색',
  clickColor: '제거할 색을 클릭하세요',
  tolerance: '허용 오차',
  fromEdges: '가장자리에 닿는 부분만',
  apply: '적용',
  cancel: '취소',
  close: '닫기',
} satisfies Record<keyof typeof en, string>
