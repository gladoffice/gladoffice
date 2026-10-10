// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/ko.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI 검사',
    prompt:
      '이 시트의 문제를 검사해 주세요: 1) 수식 오류(#REF!, #DIV/0! 등), 데이터 전체를 포함하지 않는 참조 범위, 합계 행에서 누락된 열 2) 같은 열에 숫자와 텍스트 혼용, 일관되지 않은 날짜 형식, 명백한 이상값과 중복 행 3) 합계와 세부 내역 불일치, 100%가 되지 않는 백분율 열 등 구조 문제. 발견한 문제를 나열하고 수정 방안을 제안해 주세요',
  },
  'sheets.analyze': {
    label: 'AI 분석',
    prompt: '이 시트의 데이터를 분석하고 주요 발견 사항, 추세, 이상값을 요약해 주세요',
  },
  'sheets.translate': {
    label: '번역',
    prompt: '선택한 범위의 텍스트를 {language}로 번역하여 원래 셀에 다시 써 주세요.',
  },
} satisfies AgentPanelSheetsPresetStrings
