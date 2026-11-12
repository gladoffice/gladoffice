// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: '글꼴 보기',
  info: '정보',
  sample: '샘플',
  glyphs: '글리프',
  family: '글꼴 패밀리',
  style: '스타일',
  version: '버전',
  designer: '디자이너',
  license: '라이선스',
  glyphCount: '글리프',
  unitsPerEm: 'em당 단위 수',
  scripts: '문자 체계',
  axes: '가변 축',
  sampleText: '샘플 텍스트',
  sampleDefault: '다람쥐 헌 쳇바퀴에 타고파',
  noGlyphs: '이 글꼴에는 매핑된 문자가 없습니다.',
  copied: '{char} 복사됨',
  unknown: '이 파일은 GladOffice에서 읽을 수 있는 글꼴이 아닙니다.',
  collection: '글꼴 컬렉션은 지원되지 않습니다.',
  corrupt: '글꼴이 손상되어 읽을 수 없습니다.',
} satisfies Record<keyof typeof en, string>
