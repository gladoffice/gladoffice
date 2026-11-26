// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: '수식을 읽을 수 없습니다. LaTeX 구문을 확인하세요.',
  unknownCommand: '알 수 없는 명령 “{name}”({n}번째 문자)',
  unknownEnvironment: '알 수 없는 환경 “{name}”({n}번째 문자)',
  missingClose: '{n}번째 문자의 “{name}”에 닫는 기호가 없습니다.',
  unmatchedClose: '{n}번째 문자의 “{name}”에 맞는 여는 기호가 없습니다.',
  missingArgument: '{n}번째 문자의 “{name}”에 인수가 필요합니다.',
  missingEnd: '{n}번째 문자의 환경 “{name}”에 종료 명령이 없습니다.',
  badDelimiter: '괄호로 쓸 수 없는 “{name}”({n}번째 문자)',
  unexpected: '예상치 못한 “{name}”({n}번째 문자)',
} satisfies Record<keyof typeof en, string>
