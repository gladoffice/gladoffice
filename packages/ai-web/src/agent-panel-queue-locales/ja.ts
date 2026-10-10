// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: '送信待ちの修正',
  count: '{count} / {max}',
  locate: '対象箇所を表示',
  edit: '指示を編集',
  instruction: '指示',
  discard: 'キュー内の修正を破棄',
  clear: 'キューをクリア',
  confirmClear: 'キュー内の修正をすべて破棄しますか？件数：{count}',
  send: 'キュー内の修正を送信',
  orphan: '元の箇所は利用できなくなりました。',
  unavailable: 'キュー内の修正を準備できませんでした。キューを確認して再試行してください。',
  fold: 'キュー内の修正を表示・非表示',
} satisfies AgentPanelQueueStrings
