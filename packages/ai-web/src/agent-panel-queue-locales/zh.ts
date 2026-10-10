// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: '待发送的修改',
  count: '{count} / {max}',
  locate: '定位原文',
  edit: '编辑指令',
  instruction: '指令',
  discard: '丢弃队列中的修改',
  clear: '清空队列',
  confirmClear: '丢弃队列中的全部修改？数量：{count}',
  send: '发送队列中的修改',
  orphan: '原文已不可用。',
  unavailable: '无法准备队列中的修改。请检查队列后重试。',
  fold: '显示或隐藏队列中的修改',
} satisfies AgentPanelQueueStrings
