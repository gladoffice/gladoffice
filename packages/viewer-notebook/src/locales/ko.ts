// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: '노트북',
  emptyNotebook: '이 노트북에는 셀이 없습니다',
  htmlOutput: 'HTML 출력',
  notNotebook: '이 파일은 읽을 수 있는 Jupyter 노트북이 아닙니다',
} satisfies Record<keyof typeof en, string>
