// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: '보낸 사람',
  to: '받는 사람',
  cc: '참조',
  date: '날짜',
  subject: '제목',
  noSubject: '(제목 없음)',
  attachments: '첨부 파일',
  openAttachment: '열기',
  saveAttachment: '저장',
  openAttachmentNamed: '{name} 열기',
  saveAttachmentNamed: '{name} 저장',
  body: '메시지',
  notMessage: '이 파일은 읽을 수 있는 이메일 메시지가 아닙니다',
} satisfies Record<keyof typeof en, string>
