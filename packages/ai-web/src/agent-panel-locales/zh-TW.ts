// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AI助理',
  close: '關閉AI面板',
  conversation: '對話',
  you: '你',
  assistant: '助理',
  empty: '提出問題或描述你想對這份文件做的變更。',
  prompt: '你的訊息',
  placeholder: '你想做什麼？',
  send: '傳送',
  stop: '停止',
  preparing: '正在準備請求…',
  running: '正在處理…',
  stopping: '正在停止並檢查已完成的變更…',
  indeterminate: '變更狀態不確定。請先檢查再繼續。',
  disposed: '此文件工作階段已關閉。',
  reconcile: '檢查變更狀態',
  attach: '附加檔案',
  attaching: '正在準備附件…',
  attachments: '附件',
  removeAttachment: '移除{name}',
  selection: '所選內容',
  clearSelection: '清除所選內容',
  queue: '選取佇列',
  useSelection: '使用{name}',
  removeSelection: '移除佇列中的選取範圍{name}',
  presets: '建議提示詞',
  restorePrompt: '使用上次提示詞',
  changes: '變更',
  changeCount: '變更：{count}',
  undoTool: '復原變更',
  undoRun: '復原本次執行',
  undoPending: '正在復原…',
  undone: '已復原',
  undoConflict: '這些變更與後續操作重疊。未復原任何變更。',
  undoExpired: '這些變更已無法復原。',
  undoIndeterminate: '復原狀態不確定。請先檢查再繼續。',
  undoTailOnly: '只有在這些變更仍是最新編輯時才能復原。',
  requestFailed: '無法完成請求。未傳送的草稿已保留。',
  attachmentFailed: '無法準備附件。',
  actionFailed: '無法完成操作。',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: '請在設定中配置服務商，以傳送新請求。',
  tools: '工具活動',
  toolRunning: '正在執行{name}…',
  toolFailed: '工具執行失敗',
  keyboardHint: 'Enter傳送 · Shift+Enter換行 · Esc停止',
  noSaveNote: 'AI變更不會自動儲存。',
  copyReply: '複製回覆',
  copied: '已複製',
  continue: '繼續',
  incomplete: '回覆在完成前已中斷。',
  trackRevisions: '將AI編輯記錄為修訂',
} satisfies AgentPanelStrings
