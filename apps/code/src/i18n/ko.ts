// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: '줄 바꿈',
  preview: '미리 보기',
  find: '찾기',
  syntax: '구문',
  plainText: '일반 텍스트',
  position: '줄 {line}, 열 {col}',
  print: '인쇄…',
  exportWord: 'Word로 내보내기…',
  checkSpelling: '맞춤법 검사',
  outline: '개요',
  noHeadings: '아직 제목이 없습니다',
  diagram: '다이어그램',
  previewOf: '{name} 미리 보기',
  remoteNotLoaded: '이 미리 보기에서는 다른 사이트의 콘텐츠를 불러오지 않습니다.',
  editorLabel: '{name} 텍스트',
  notText: '“{name}” 파일은 UTF-8 또는 UTF-16 텍스트 파일이 아니므로 여기서 편집할 수 없습니다.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
