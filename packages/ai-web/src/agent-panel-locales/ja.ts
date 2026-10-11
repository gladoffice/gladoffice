// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AIアシスタント',
  close: 'AIパネルを閉じる',
  conversation: '会話',
  you: 'あなた',
  assistant: 'アシスタント',
  empty: '質問するか、このドキュメントへの変更内容を説明してください。',
  prompt: 'メッセージ',
  placeholder: '何をしたいですか？',
  send: '送信',
  stop: '停止',
  preparing: 'リクエストを準備中…',
  running: '処理中…',
  stopping: '停止して完了した変更を確認中…',
  indeterminate: '変更の状態が不明です。確認してから続行してください。',
  disposed: 'このドキュメントのセッションは終了しました。',
  reconcile: '変更の状態を確認',
  attach: 'ファイルを添付',
  attaching: '添付ファイルを準備中…',
  attachments: '添付ファイル',
  removeAttachment: '{name}を削除',
  selection: '選択したコンテキスト',
  clearSelection: '選択したコンテキストをクリア',
  queue: '選択範囲のキュー',
  useSelection: '{name}を使用',
  removeSelection: 'キューから選択範囲{name}を削除',
  presets: 'おすすめのプロンプト',
  restorePrompt: '前回のプロンプトを使用',
  changes: '変更',
  changeCount: '変更：{count}',
  undoTool: '変更を元に戻す',
  undoRun: 'この実行を元に戻す',
  undoPending: '元に戻しています…',
  undone: '元に戻しました',
  undoConflict: 'これらの変更は後の編集と重複しています。何も元に戻していません。',
  undoExpired: 'これらの変更はもう元に戻せません。',
  undoIndeterminate: '元に戻したかどうかが不明です。確認してから続行してください。',
  undoTailOnly: 'これらの変更が最新の編集である間だけ元に戻せます。',
  requestFailed: 'リクエストを完了できませんでした。未送信の下書きは保持されています。',
  attachmentFailed: '添付ファイルを準備できませんでした。',
  actionFailed: '操作を完了できませんでした。',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: '新しいリクエストを送るには、設定でプロバイダーを構成してください。',
  tools: 'ツールの動作',
  toolRunning: '{name}を実行中…',
  toolFailed: 'ツールの実行に失敗',
  keyboardHint: 'Enterで送信 · Shift+Enterで改行 · Escで停止',
  noSaveNote: 'AIによる変更は自動保存されません。',
  copyReply: '回答をコピー',
  copied: 'コピーしました',
  continue: '続ける',
  incomplete: '回答が完了する前に停止しました。',
  trackRevisions: 'AIの編集を変更履歴として記録',
} satisfies AgentPanelStrings
