// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: '저자 목록',
  authorName: '이름',
  authorRole: '역할',
  addAuthor: '저자 추가',
  removeAuthor: '제거',
  description: '설명',
  language: '언어',
  languageError: 'en, zh-Hans와 같은 언어 태그를 쉼표로 구분하여 입력하세요.',
  limitError: '최대 100개까지 입력할 수 있으며, 항목당 4,096자까지 허용됩니다.',
  license: '라이선스',
  licenseError: 'CC-BY-4.0 또는 MIT OR Apache-2.0 같은 SPDX 라이선스 표현식을 사용하세요.',
  licenseText: '라이선스 본문',
  source: '출처',
  roleAuthor: '저자',
  roleComposer: '작곡가',
  roleLyricist: '작사가',
  roleArranger: '편곡가',
  roleArtist: '아티스트',
  roleEditor: '편집자',
  roleTranslator: '번역가',
  roleIllustrator: '삽화가',
} satisfies Record<keyof typeof en, string>
