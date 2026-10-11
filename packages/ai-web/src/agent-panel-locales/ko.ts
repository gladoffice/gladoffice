// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AI 도우미',
  close: 'AI 패널 닫기',
  conversation: '대화',
  you: '나',
  assistant: '도우미',
  empty: '질문하거나 이 문서에서 변경할 내용을 설명하세요.',
  prompt: '메시지',
  placeholder: '무엇을 하고 싶으신가요?',
  send: '보내기',
  stop: '중지',
  preparing: '요청 준비 중…',
  running: '작업 중…',
  stopping: '중지하고 완료된 변경 사항을 확인하는 중…',
  indeterminate: '변경 상태가 불확실합니다. 확인 후 계속하세요.',
  disposed: '이 문서 세션이 종료되었습니다.',
  reconcile: '변경 상태 확인',
  attach: '파일 첨부',
  attaching: '첨부 파일 준비 중…',
  attachments: '첨부 파일',
  removeAttachment: '{name} 제거',
  selection: '선택한 컨텍스트',
  clearSelection: '선택한 컨텍스트 지우기',
  queue: '선택 영역 대기열',
  useSelection: '{name} 사용',
  removeSelection: '대기열에서 선택 영역 {name} 제거',
  presets: '추천 프롬프트',
  restorePrompt: '마지막 프롬프트 사용',
  changes: '변경 사항',
  changeCount: '변경 사항: {count}',
  undoTool: '변경 사항 실행 취소',
  undoRun: '이번 실행의 변경 사항 실행 취소',
  undoPending: '실행 취소 중…',
  undone: '실행 취소됨',
  undoConflict: '이 변경 사항이 이후 작업과 겹칩니다. 아무것도 실행 취소하지 않았습니다.',
  undoExpired: '이 변경 사항은 더 이상 실행 취소할 수 없습니다.',
  undoIndeterminate: '실행 취소 상태가 불확실합니다. 확인 후 계속하세요.',
  undoTailOnly: '이 변경 사항이 최신 편집인 동안에만 실행 취소할 수 있습니다.',
  requestFailed: '요청을 완료하지 못했습니다. 보내지 않은 초안은 보관됩니다.',
  attachmentFailed: '첨부 파일을 준비하지 못했습니다.',
  actionFailed: '작업을 완료하지 못했습니다.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: '새 요청을 보내려면 설정에서 제공업체를 구성하세요.',
  tools: '도구 활동',
  toolRunning: '{name} 실행 중…',
  toolFailed: '도구 실행 실패',
  keyboardHint: 'Enter로 보내기 · Shift+Enter로 줄 바꿈 · Esc로 중지',
  noSaveNote: 'AI 변경 사항은 자동으로 저장되지 않습니다.',
  copyReply: '답변 복사',
  copied: '복사됨',
  continue: '계속',
  incomplete: '답변이 완료되기 전에 중단되었습니다.',
  trackRevisions: 'AI 편집을 변경 내용 추적으로 기록',
} satisfies AgentPanelStrings
