// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: '待傳送的修改',
  count: '{count} / {max}',
  locate: '定位原文',
  edit: '編輯指令',
  instruction: '指令',
  discard: '捨棄佇列中的修改',
  clear: '清空佇列',
  confirmClear: '捨棄佇列中的全部修改？數量：{count}',
  send: '傳送佇列中的修改',
  orphan: '原文已無法使用。',
  unavailable: '無法準備佇列中的修改。請檢查佇列後重試。',
  fold: '顯示或隱藏佇列中的修改',
} satisfies AgentPanelQueueStrings
