// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: '보낼 수정 목록',
  count: '{count} / {max}',
  locate: '원문 위치 찾기',
  edit: '지시 사항 편집',
  instruction: '지시 사항',
  discard: '대기열의 수정 버리기',
  clear: '대기열 비우기',
  confirmClear: '대기열의 수정을 모두 버릴까요? 개수: {count}',
  send: '대기열의 수정 보내기',
  orphan: '원문을 더 이상 사용할 수 없습니다.',
  unavailable: '대기열의 수정을 준비하지 못했습니다. 대기열을 확인하고 다시 시도하세요.',
  fold: '대기열의 수정 표시 또는 숨기기',
} satisfies AgentPanelQueueStrings
