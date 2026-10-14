// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI プロバイダーとローカルキーの設定',
  byokTitle: '自分のキーを使う',
  byokNote:
    'GladOffice には AI サーバー、アカウント、クレジットはありません。「送信」をクリックしたときだけ選択したプロバイダーに接続し、その API 料金が発生する場合があります。',
  provider: 'プロバイダー',
  customProvider: 'カスタム（OpenAI 互換）',
  customBaseUrl: 'カスタム API ベース URL',
  modelId: 'モデル ID',
  modelPlaceholder: 'プロバイダーのモデル ID を入力',
  apiKey: 'API キー',
  remember: 'このブラウザーにキーを記憶する',
  rememberNote:
    'オフ: メモリにのみ保持し、ページを閉じるか再読み込みすると消去されます。オン: 消去するかサイトデータを削除するまで、このブラウザーのプロファイルに暗号化せずに保存されます。このオリジンのスクリプトやブラウザー拡張機能から読み取られる可能性があります。共有キーは絶対に使わないでください。',
  useSettings: 'この設定を使う',
  forgetKey: 'キーを消去',
  askTitle: 'AI に質問',
  storageUnavailable:
    'ブラウザーのストレージを利用できません。許可されている場合、キーはメモリ内でのみ使用できます。',
  savedRemembered: 'このブラウザーに保存しました。ネットワーク通信は行っていません。',
  savedSession: 'このセッションで使用できます。ネットワーク通信は行っていません。',
  sessionNotStored:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがブラウザーのストレージに残り、再読み込み後に戻る可能性があります。削除するには、ブラウザーの設定でこのサイトのデータを消去してください。',
  saveFailed: '設定を保存できませんでした。',
  forgotten: 'キーを消去しました。',
  forgetPartial:
    'このページではキーを無効にしましたが、以前に保存したキーがブラウザーのストレージに残っている可能性があります。削除するには、ブラウザーの設定でこのサイトのデータを消去してください。',
  forgetFailed:
    'ブラウザーのストレージを消去できませんでした。ブラウザーの設定でこのサイトのデータを消去してください。',
  help_anthropic:
    '直接リクエストには Anthropic が求める direct-browser-access ヘッダーが含まれます。キーと選択したテキストは api.anthropic.com にのみ送信されます。',
  help_openai:
    '直接リクエストは api.openai.com に送信されます。OpenAI はキーをサーバー側で管理することを推奨しています。ブラウザーで個人のキーを使うと、スクリプトや拡張機能からキーが見える可能性があります。CORS の対応はエンドポイントやアカウントによって異なる場合があります。',
  help_gemini:
    '直接リクエストは generativelanguage.googleapis.com に送信され、キーは URL ではなくヘッダーに入ります。Google は本番用のキーをサーバー側で管理することを推奨しています。',
  help_custom:
    '信頼できるエンドポイントを使ってください。POST /chat/completions と、このオリジン・Content-Type・Authorization を許可する OPTIONS プリフライトに対応している必要があります。GladOffice は CORS を回避できません。HTTP は localhost または 127.0.0.1 でのみ使用でき、ブラウザーのローカルネットワーク権限の対象になります。',
  error_provider: '対応している AI プロバイダーを選んでください。',
  error_key: '自分の API キーを入力してください。',
  error_model: 'プロバイダーのモデル ID を入力してください。',
  error_modelSpaces: 'モデル ID にスペースは使えません。',
  error_baseUrl: 'カスタム API ベース URL を完全な形で入力してください。',
  error_ipv6:
    'ローカルの HTTP エンドポイントには http://localhost または http://127.0.0.1 を使ってください。IPv6 の HTTP はブラウザーのセキュリティポリシーでブロックされます。',
  error_https: 'カスタムエンドポイントは HTTPS を使う必要があります（localhost では HTTP も可）。',
  error_endpointParts:
    'エンドポイントに認証情報、クエリパラメーター、フラグメントを含めることはできません。',
  decisionsTitle: '判断',
  decisionsNote:
    '適したレイアウトを選ぶなど、文章を作らずに判断するステップもあります。通常はチャットモデルが対応しますが、OpenRouter 経由で判断用モデルの Jev を選ぶこともできます。',
  decisionsChatModel: 'チャットモデルを使う',
  decisionsJev: 'OpenRouter 経由で Jev を使う',
  openRouterKey: 'OpenRouter API キー',
  help_jev:
    '判断が必要なステップでのみ、このキーを使って openrouter.ai にリクエストを送ります。キーの保存は上の「キーを記憶する」設定に従います。',
  error_decisionsKey: 'Jev 用の OpenRouter API キーを入力してください。',
  error_decisionsKeyRejected:
    'OpenRouter が Jev の判断用キーを拒否しました。AI 設定でキーを確認してください。',
} satisfies AiPanelStrings
