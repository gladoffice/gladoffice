// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AI助手',
  close: '关闭AI面板',
  conversation: '对话',
  you: '你',
  assistant: '助手',
  empty: '提出问题或描述你想对本文档做的更改。',
  prompt: '你的消息',
  placeholder: '你想做什么？',
  send: '发送',
  stop: '停止',
  preparing: '正在准备请求…',
  running: '正在处理…',
  stopping: '正在停止并检查已完成的更改…',
  indeterminate: '更改状态不确定。请先检查再继续。',
  disposed: '此文档会话已关闭。',
  reconcile: '检查更改状态',
  attach: '添加附件',
  attaching: '正在准备附件…',
  attachments: '附件',
  removeAttachment: '移除{name}',
  selection: '选中内容',
  clearSelection: '清除选中内容',
  queue: '选区队列',
  useSelection: '使用{name}',
  removeSelection: '移除队列中的选区{name}',
  presets: '建议提示词',
  restorePrompt: '使用上次提示词',
  changes: '更改',
  changeCount: '更改：{count}',
  undoTool: '撤销更改',
  undoRun: '撤销本次运行',
  undoPending: '正在撤销…',
  undone: '已撤销',
  undoConflict: '这些更改与后续操作重叠。未撤销任何更改。',
  undoExpired: '这些更改已无法撤销。',
  undoIndeterminate: '撤销状态不确定。请先检查再继续。',
  undoTailOnly: '仅当这些更改仍是最新编辑时才能撤销。',
  requestFailed: '无法完成请求。未发送的草稿已保留。',
  attachmentFailed: '无法准备附件。',
  actionFailed: '无法完成操作。',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: '请在设置中配置服务商，以发送新请求。',
  tools: '工具活动',
  toolRunning: '正在运行{name}…',
  toolFailed: '工具运行失败',
  keyboardHint: 'Enter发送 · Shift+Enter换行 · Esc停止',
  noSaveNote: 'AI更改不会自动保存。',
  copyReply: '复制回复',
  copied: '已复制',
  continue: '继续',
  incomplete: '回复在完成前已中断。',
  trackRevisions: '将AI编辑记录为修订',
} satisfies AgentPanelStrings
