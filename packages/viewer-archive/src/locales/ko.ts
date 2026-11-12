// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: '압축 파일 항목',
  filter: '필터',
  extract: '압축 풀기',
  extractAll: '모두 압축 풀기',
  name: '이름',
  size: '크기',
  packed: '압축 크기',
  modified: '수정한 날짜',
  empty: '이 압축 파일은 비어 있습니다.',
  noMatch: '일치하는 항목이 없습니다.',
  tooLarge: '너무 커서 압축을 풀 수 없습니다',
  extracting: '{total}개 중 {done}개 압축 푸는 중…',
  extracted: '{count, plural, other {파일 #개의 압축을 풀었습니다.}}',
  encrypted: '이 압축 파일은 암호화되어 있어 열 수 없습니다.',
  rar: 'RAR 압축 파일은 지원되지 않습니다.',
  unknown: '이 파일은 GladOffice에서 읽을 수 있는 압축 파일이 아닙니다.',
  corrupt: '압축 파일이 손상되어 읽을 수 없습니다.',
  method: '이 항목은 GladOffice에서 압축을 풀 수 없는 방식으로 압축되어 있습니다.',
  tooLargeEntry: '이 항목은 너무 커서 압축을 풀 수 없습니다.',
  tooLargeArchive: '이 압축 파일은 너무 커서 열 수 없습니다.',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
