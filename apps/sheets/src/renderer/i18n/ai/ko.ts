// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const ko = {
  aiOpenAssistant: 'AI 도우미 열기',
  aiAskBtn: 'AI 수정 요청',
  aiCheckBtn: 'AI 검사',
  aiCheckPrompt:
    '이 시트의 문제를 검사해 주세요: 1) 수식 오류(#REF!, #DIV/0! 등), 데이터 전체를 포함하지 않는 참조 범위, 합계 행에서 누락된 열 2) 같은 열에 숫자와 텍스트 혼용, 일관되지 않은 날짜 형식, 명백한 이상값과 중복 행 3) 합계와 세부 내역 불일치, 100%가 되지 않는 백분율 열 등 구조 문제. 발견한 문제를 나열하고 수정 방안을 제안해 주세요',
  aiAnalyzeBtn: 'AI 분석',
  aiAnalyzePrompt: '이 시트의 데이터를 분석하고 주요 발견 사항, 추세, 이상값을 요약해 주세요',
  aiComposerPlaceholder: 'AI에게 이 통합 문서의 분석이나 수정을 요청하세요…',
  aiSend: '보내기',
  aiCancel: '취소',
  aiToolWorkbookContext: '통합 문서 정보 읽기',
  aiToolReadRange: '범위 읽기',
  aiToolReadRangeOf: '범위 {range} 읽기',
  aiToolAggregate: '범위 집계',
  aiToolAggregateOf: '범위 {range} 집계',
  aiToolLoadGuide: '가이드 불러오기',
  aiToolLoadGuideOf: '가이드 {names} 불러오기',
  aiToolReadFormats: '서식 읽기',
  aiToolReadFormatsOf: '서식 {range} 읽기',
  aiToolSheetFeatures: '시트 기능 상태 읽기',
  aiToolReadCells: '셀 읽기',
  aiToolReadCellsCount: '셀 {count}개 읽기',
  aiToolPropose: '변경 미리 보기 생성',
  aiToolCreateDocument: '새 파일 만들기',
  aiToolFindCells: '셀 찾기',
  aiToolFindCellsOf: '"{query}" 검색({count}개 일치)',
  aiToolFindErrors: '수식 오류 검사({count}개)',
  aiToolSelectRange: '범위 선택',
  aiToolSelectRangeOf: '{range} 선택',
  aiToolTracePrecedents: '참조되는 셀 추적',
  aiToolTracePrecedentsOf: '{address}의 참조되는 셀 추적',
  aiToolTraceDependents: '참조하는 셀 추적',
  aiToolTraceDependentsOf: '{address}의 참조하는 셀 추적({count}개)',
} satisfies Record<keyof typeof zh, string>
