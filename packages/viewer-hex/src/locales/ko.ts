// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: '이 형식은 열 수 없어 16진수로 표시합니다',
  size: '크기: {size}',
  type: '형식: {type}',
  unknown: '알 수 없음',
  dump: '16진수 덤프',
} satisfies Record<keyof typeof en, string>
