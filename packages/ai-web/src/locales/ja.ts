// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AIプロバイダーとローカルキーの設定',
  byokTitle: '自分のキーを使う',
  byokNote:
    'GladOfficeにはAIサーバー、アカウント、クレジットはありません。「送信」をクリックしたときだけ選択したプロバイダーに接続し、そのAPI料金が発生する場合があります。',
  provider: 'プロバイダー',
  customProvider: 'カスタム（OpenAI互換）',
  customBaseUrl: 'カスタムAPIベースURL',
  modelId: 'モデルID',
  modelPlaceholder: 'プロバイダーのモデルIDを入力',
  apiKey: 'APIキー',
  remember: 'このブラウザーにキーを記憶する',
  rememberNote:
    'オフ:メモリにのみ保持し、ページを閉じるか再読み込みすると消去されます。オン:消去するかサイトデータを削除するまで、このブラウザーのプロファイルに暗号化せずに保存されます。このオリジンのスクリプトやブラウザー拡張機能から読み取られる可能性があります。共有キーは絶対に使わないでください。',
  useSettings: 'この設定を使う',
  forgetKey: 'キーを消去',
  askTitle: 'AIに質問',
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
    '直接リクエストにはAnthropicが求めるdirect-browser-accessヘッダーが含まれます。キーと選択したテキストはapi.anthropic.comにのみ送信されます。',
  help_openai:
    '直接リクエストはapi.openai.comに送信されます。OpenAIはキーをサーバー側で管理することを推奨しています。ブラウザーで個人のキーを使うと、スクリプトや拡張機能からキーが見える可能性があります。CORSの対応はエンドポイントやアカウントによって異なる場合があります。',
  help_gemini:
    '直接リクエストはgenerativelanguage.googleapis.comに送信され、キーはURLではなくヘッダーに入ります。Googleは本番用のキーをサーバー側で管理することを推奨しています。',
  help_custom:
    '信頼できるエンドポイントを使ってください。POST /chat/completionsと、このオリジン・Content-Type・Authorizationを許可するOPTIONSプリフライトに対応している必要があります。GladOfficeはCORSを回避できません。HTTPはlocalhostまたは127.0.0.1でのみ使用でき、ブラウザーのローカルネットワーク権限の対象になります。',
  error_provider: '対応しているAIプロバイダーを選んでください。',
  error_key: '自分のAPIキーを入力してください。',
  error_model: 'プロバイダーのモデルIDを入力してください。',
  error_modelSpaces: 'モデルIDにスペースは使えません。',
  error_baseUrl: 'カスタムAPIベースURLを完全な形で入力してください。',
  error_ipv6:
    'ローカルのHTTPエンドポイントにはhttp://localhostまたはhttp://127.0.0.1を使ってください。IPv6のHTTPはブラウザーのセキュリティポリシーでブロックされます。',
  error_https: 'カスタムエンドポイントはHTTPSを使う必要があります（localhostではHTTPも可）。',
  error_endpointParts:
    'エンドポイントに認証情報、クエリパラメーター、フラグメントを含めることはできません。',
  decisionsTitle: '判断',
  decisionsNote:
    '適したレイアウトを選ぶなど、文章を作らずに判断するステップもあります。通常はチャットモデルが対応しますが、OpenRouter経由で判断用モデルのJevを選ぶこともできます。',
  decisionsChatModel: 'チャットモデルを使う',
  decisionsJev: 'OpenRouter経由でJevを使う',
  openRouterKey: 'OpenRouter APIキー',
  help_jev:
    '判断が必要なステップでのみ、このキーを使ってopenrouter.aiにリクエストを送ります。キーの保存は上の「キーを記憶する」設定に従います。',
  error_decisionsKey: 'Jev用のOpenRouter APIキーを入力してください。',
  instructionsTitle: '指示',
  instructionsNote:
    'AIが特定のエディターで常に従う指示です（数値の書式やブランドルールなど）。このブラウザーに保存され、そのエディターからのすべてのリクエストと一緒に送信されます。',
  instructionsEditor: 'エディター',
  instructionsText: 'このエディターへの指示',
  instructionsPlaceholder: '例：日付はISO形式、小数点以下は2桁にする。',
  saveInstructions: '指示を保存',
  instructionsSaved: 'このブラウザーに保存しました。',
  instructionsFailed: '指示を保存できませんでした。',
  editor_docs: 'ドキュメント',
  editor_sheets: 'スプレッドシート',
  editor_slides: 'プレゼンテーション',
  editor_pdf: 'PDF',
  editor_design: 'デザイン、Webサイト、アプリ',
  editor_code: 'コードとテキスト',
  editor_music: 'Music',
  error_decisionsKeyRejected:
    'OpenRouterがJevの判断用キーを拒否しました。AI設定でキーを確認してください。',
  rememberDesktop: 'キーをシステムのキーチェーンに記憶する',
  rememberNoteDesktop:
    'オフ:メモリにのみ保持し、GladOfficeを閉じるかこのウィンドウを再読み込みすると消去されます。オン:消去するまで、システムのキーチェーン（macOSではKeychain、Windowsでは資格情報マネージャー、LinuxではSecret Service）に保存されます。共有キーは絶対に使わないでください。',
  storageUnavailableDesktop:
    'システムのキーチェーンを利用できません。キーはメモリ内でのみ使用できます。',
  savedRememberedDesktop:
    'システムのキーチェーンに保存しました。ネットワーク通信は行っていません。',
  sessionNotStoredDesktop:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがシステムのキーチェーンに残り、再起動後に戻る可能性があります。削除するには、キーチェーンアプリでGladOfficeの項目を削除してください。',
  forgetPartialDesktop:
    'このウィンドウではキーを無効にしましたが、以前に保存したキーがシステムのキーチェーンに残っている可能性があります。削除するには、キーチェーンアプリでGladOfficeの項目を削除してください。',
  forgetFailedDesktop:
    'システムのキーチェーンを消去できませんでした。キーチェーンアプリでGladOfficeの項目を削除してください。',
  help_customDesktop:
    '信頼できるエンドポイントを使ってください。POST /chat/completionsに対応している必要があります。デスクトップアプリがリクエストを直接送信するため、CORSは適用されません。HTTPはlocalhostまたは127.0.0.1でのみ使用できます。',
  decisionsNoteDesktop:
    '適したレイアウトを選ぶなど、文章を作らずに判断するステップもあります。通常はチャットモデルが対応しますが、OpenRouterまたはTypeSafe経由で判断用モデルのJevを選ぶこともできます。',
  decisionsJevTypeSafe: 'TypeSafe経由でJevを使う',
  typeSafeKey: 'TypeSafe APIキー',
  help_jevTypeSafe:
    '判断が必要なステップでのみ、このキーを使ってapi.typesafe.aiにリクエストを送ります。キーの保存は上の「キーを記憶する」設定に従います。',
  error_decisionsKeyTypeSafe: 'Jev用のTypeSafe APIキーを入力してください。',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafeがJevの判断用キーを拒否しました。AI設定でキーを確認してください。',
  instructionsNoteApp:
    'AIが特定のエディターで常に従う指示です（数値の書式やブランドルールなど）。GladOfficeのこの端末内に保存され、そのエディターからのすべてのリクエストと一緒に送信されます。',
  instructionsSavedApp: 'この端末に保存しました。',
  rememberMobile: 'キーをこの端末に記憶する',
  rememberNoteMobile:
    'オフ:メモリにのみ保持し、GladOfficeを閉じると消去されます。オン:消去するまで、この端末のセキュアストレージ（Android KeystoreまたはiOS Keychain）に保存されます。共有キーは絶対に使わないでください。',
  storageUnavailableMobile:
    'この端末のセキュアストレージを利用できません。キーはメモリ内でのみ使用できます。',
  savedRememberedMobile:
    'この端末のセキュアストレージに保存しました。ネットワーク通信は行っていません。',
  sessionNotStoredMobile:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがこの端末に残り、再起動後に戻る可能性があります。削除するには、端末の設定でGladOfficeのストレージを消去してください。',
  forgetPartialMobile:
    'キーは今のところ無効にしましたが、以前に保存したキーがこの端末に残っている可能性があります。削除するには、端末の設定でGladOfficeのストレージを消去してください。',
  forgetFailedMobile:
    'この端末のセキュアストレージを消去できませんでした。端末の設定でGladOfficeのストレージを消去してください。',
  help_customMobile:
    '信頼できるエンドポイントを使ってください。POST /chat/completionsに対応している必要があります。アプリがリクエストを直接送信するため、CORSは適用されません。HTTPはlocalhostまたは127.0.0.1でのみ使用できます。',
} satisfies AiPanelStrings
