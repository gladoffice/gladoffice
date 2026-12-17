// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: '명령 검색',
  placeholder: '명령 검색',
  results: '명령',
  noResults: '검색 결과 없음',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: '단축키: {key}',
  contextMenu: '오른쪽 클릭 메뉴에 있음',
  unavailable: '지금은 여기에서 사용할 수 없음',
  runCommand: '명령 실행',
  quickAccess: '빠른 실행',
  saveAsType: '{format} 형식으로 저장',
  topBar: '상단 표시줄',
} satisfies Record<keyof typeof en, string>
