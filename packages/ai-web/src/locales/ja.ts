// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: '{topic}について',
  notReady: '設定は保存されましたが、接続テストに成功するまでAIアシスタントはオフのままです。',
  byokNote:
    'GladOfficeには独自のAIサーバー、アカウント、クレジットはありません。選択したプロバイダーと通信するのは「この設定を使う」「接続をテスト」「送信」を押したときだけで、利用料がかかる場合があります。',
  provider: 'プロバイダー',
  customProvider: 'カスタム（OpenAI互換）',
  customBaseUrl: 'カスタムAPIベースURL',
  hostsLabel: 'アプリが接続できるその他のホスト（1行に1つ）',
  hostsNote: '追加したホストは、ページを再読み込みすると有効になります。',
  hostNotAllowed:
    'このページは{host}に接続できません。「アプリが接続できるその他のホスト」に追加してから、ページを再読み込みしてください。',
  modelId: 'モデルID',
  modelPlaceholder: 'プロバイダーのモデルIDを入力',
  apiKey: 'APIキー',
  remember: 'このブラウザーにキーを記憶する',
  rememberNote:
    'オフ: メモリにのみ保持し、ページを閉じるか再読み込みすると消去されます。オン: 消去するかサイトデータを削除するまで、このブラウザーのプロファイルに暗号化せずに保存されます。このオリジンのスクリプトやブラウザー拡張機能から読み取られる可能性があります。共有キーは絶対に使わないでください。',
  useSettings: 'この設定を使う',
  forgetKey: 'キーを消去',
  askTitle: 'AIに質問',
  storageUnavailable:
    'ブラウザーのストレージを利用できません。許可されている場合、キーはメモリ内でのみ使用できます。',
  savedRemembered:
    'このブラウザーに保存しました。「送信」または「接続をテスト」を押すまで、何も送信されません。',
  savedSession:
    '使用できます。キーは、このページを閉じるか再読み込みするまで保持されます。「送信」または「接続をテスト」を押すまで、何も送信されません。',
  sessionNotStored:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがブラウザーのストレージに残り、再読み込み後に戻る可能性があります。削除するには、ブラウザーの設定でこのサイトのデータを消去してください。',
  saveFailed: '設定を保存できませんでした。',
  forgotten: 'キーを消去しました。',
  forgetPartial:
    'このページではキーを無効にしましたが、以前に保存したキーがブラウザーのストレージに残っている可能性があります。削除するには、ブラウザーの設定でこのサイトのデータを消去してください。',
  forgetFailed:
    'ブラウザーのストレージを消去できませんでした。ブラウザーの設定でこのサイトのデータを消去してください。',
  help_anthropic:
    'リクエストはapi.anthropic.comに直接送信されます。キーと送信するテキストは、そこにだけ送られます。',
  help_openai:
    'リクエストはapi.openai.comに直接送信されます。キーはこのブラウザー内に残り、このサイトの他のスクリプトやブラウザー拡張機能に読み取られる可能性があります。無効にできるキーを使ってください。',
  help_gemini:
    'リクエストはgenerativelanguage.googleapis.comに直接送信されます。キーはヘッダーで送られ、アドレスには含まれません。',
  help_custom:
    'OpenAIのチャットAPIと同じように動作するサービスで使えます。ベースURLを入力してください。通常は/v1で終わります。サービスはWebページからのリクエストを受け付ける必要があります。受け付けない場合は「接続をテスト」でわかります。暗号化されていないhttp://はlocalhostでのみ使えます。',
  error_provider: '対応しているAIプロバイダーを選んでください。',
  error_key: '自分のAPIキーを入力してください。',
  error_model: 'プロバイダーのモデルIDを入力してください。',
  error_modelSpaces: 'モデルIDにスペースは使えません。',
  error_baseUrl: 'サービスの完全なベースURLを入力してください（例：https://api.example.com/v1）。',
  error_ipv6:
    'ローカルのHTTPエンドポイントにはhttp://localhostまたはhttp://127.0.0.1を使ってください。IPv6のHTTPはブラウザーのセキュリティポリシーでブロックされます。',
  error_https: 'カスタムエンドポイントはHTTPSを使う必要があります（localhostではHTTPも可）。',
  error_endpointParts:
    'エンドポイントに認証情報、クエリパラメーター、フラグメントを含めることはできません。',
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
  editor_music: '音楽',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'キーをシステムのキーチェーンに記憶する',
  rememberNoteDesktop:
    'オフ:メモリにのみ保持し、GladOfficeを閉じるかこのウィンドウを再読み込みすると消去されます。オン:消去するまで、システムのキーチェーン（macOSではKeychain、Windowsでは資格情報マネージャー、LinuxではSecret Service）に保存されます。共有キーは絶対に使わないでください。',
  storageUnavailableDesktop:
    'システムのキーチェーンを利用できません。キーはメモリ内でのみ使用できます。',
  savedRememberedDesktop:
    'システムのキーチェーンに保存しました。「送信」または「接続をテスト」を押すまで、何も送信されません。',
  sessionNotStoredDesktop:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがシステムのキーチェーンに残り、再起動後に戻る可能性があります。削除するには、キーチェーンアプリでGladOfficeの項目を削除してください。',
  forgetPartialDesktop:
    'このウィンドウではキーを無効にしましたが、以前に保存したキーがシステムのキーチェーンに残っている可能性があります。削除するには、キーチェーンアプリでGladOfficeの項目を削除してください。',
  forgetFailedDesktop:
    'システムのキーチェーンを消去できませんでした。キーチェーンアプリでGladOfficeの項目を削除してください。',
  help_customDesktop:
    'OpenAIのチャットAPIと同じように動作するサービスで使えます。ベースURLを入力してください。通常は/v1で終わります。暗号化されていないhttp://はlocalhostでのみ使えます。',
  instructionsNoteApp:
    'AIが特定のエディターで常に従う指示です（数値の書式やブランドルールなど）。GladOfficeのこの端末内に保存され、そのエディターからのすべてのリクエストと一緒に送信されます。',
  instructionsSavedApp: 'この端末に保存しました。',
  rememberMobile: 'キーをこの端末に記憶する',
  rememberNoteMobile:
    'オフ:メモリにのみ保持し、GladOfficeを閉じると消去されます。オン:消去するまで、この端末のセキュアストレージ（Android KeystoreまたはiOS Keychain）に保存されます。共有キーは絶対に使わないでください。',
  storageUnavailableMobile:
    'この端末のセキュアストレージを利用できません。キーはメモリ内でのみ使用できます。',
  savedRememberedMobile:
    'この端末のセキュアストレージに保存しました。「送信」または「接続をテスト」を押すまで、何も送信されません。',
  sessionNotStoredMobile:
    'このセッションで使用できます。新しいキーは保存されていませんが、以前に保存したキーがこの端末に残り、再起動後に戻る可能性があります。削除するには、端末の設定でGladOfficeのストレージを消去してください。',
  forgetPartialMobile:
    'キーは今のところ無効にしましたが、以前に保存したキーがこの端末に残っている可能性があります。削除するには、端末の設定でGladOfficeのストレージを消去してください。',
  forgetFailedMobile:
    'この端末のセキュアストレージを消去できませんでした。端末の設定でGladOfficeのストレージを消去してください。',
  help_customMobile:
    'OpenAIのチャットAPIと同じように動作するサービスで使えます。ベースURLを入力してください。通常は/v1で終わります。暗号化されていないhttp://はlocalhostでのみ使えます。',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'リクエストはapi.deepseek.comに直接送信されます。キーはplatform.deepseek.comで作成してください。deepseek-flashは画像を読み取れるため、描画したページを見ることができます。deepseek-v4-proはテキストのみ読み取ります。',
  help_openrouter:
    'リクエストはopenrouter.aiに直接送信され、選択したモデルに転送されます。キーはopenrouter.aiで作成してください。「接続をテスト」で、そのモデルIDの一覧を表示できます。',
  thinkingMode: '思考',
  thinkingAuto: '自動（エディターごと）',
  thinkingOn: '常にオン',
  thinkingOff: '常にオフ',
  thinkingModeNote:
    '思考は時間がかかりますが、ミスが減ります。「自動」では、正確さが重要なドキュメント、スプレッドシート、PDF、コードでは思考し、デザイン、Webサイト、アプリ、プレゼンテーション、音楽ではより速く回答します。',
  pictures: 'このモデルは画像を読み取れます',
  picturesNote:
    'モデルが画像（描画したページ、添付した画像、注釈）を受け付ける場合はオンにしてください。プロバイダーが対応を示す場合は、「接続をテスト」で自動的にオンになります。',
  modelReadsPictures: '画像を読み取れます',
  modelTextOnly: 'テキストのみ',
  testConnection: '接続をテスト',
  testing: '接続をテストしています…',
  testOk: '接続できました。キーは有効で、モデル「{model}」を利用できます。',
  testPictures: '画像を読み取れるため、描画したページを見ることができます。',
  testNoPictures: '画像を読み取れないため、描画したページを見ることはできません。',
  testModelMissing:
    '接続でき、キーも有効ですが、このプロバイダーの一覧にモデル「{model}」はありません。そのモデルIDのいずれかを選んでください。',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'プロバイダーがAPIキーを拒否しました。キー全体をコピーしたこと、キーがまだ有効であることを確認してください。',
  problem_rateLimit:
    'プロバイダーのレート制限または利用枠に達しました。しばらく待つか、プロバイダーでプランと残高を確認してください。',
  problem_notFound:
    'このアドレスには何も見つかりませんでした。ベースURLを確認してください。通常は/v1で終わり、/chat/completionsは付けません。',
  problem_model: 'プロバイダーがこのモデルIDを認識できません。AI設定でモデルIDを確認してください。',
  problem_tooLarge:
    'リクエストがモデルに対して大きすぎました。新しい会話を始めるか、添付するファイルを減らす、または小さくしてください。',
  problem_badRequest:
    'プロバイダーがリクエストを受け付けませんでした。AI設定でモデルIDを確認してください。画像やツールを扱えないモデルもあります。',
  problem_server: 'プロバイダー側で問題が起きました。しばらくしてからもう一度お試しください。',
  problem_unreachable:
    'プロバイダーに接続できませんでした。接続とアドレスを確認してください。Webページからのリクエストを受け付けないサービスもあります。',
  problem_unreachableDesktop:
    'プロバイダーに接続できませんでした。接続とAI設定のアドレスを確認してください。',
  problem_connectionLost:
    '回答が終わる前にプロバイダーとの接続が切れました。もう一度お試しください。',
  problem_invalidResponse:
    'プロバイダーから、GladOfficeが読み取れない回答が返されました。もう一度お試しください。何度も起きる場合は、別のモデルをお試しください。',
  localAgent: 'ローカルエージェント（ACP）',
  help_acp:
    'このコンピューターにインストールしてログインしたコーディングエージェントを使います。利用料金はエージェントのサブスクリプションに含まれます。GladOfficeがエージェントを起動するのは「送信」を押したときだけです。',
  acpAgent: 'エージェント',
  acpCustomAgent: 'カスタムエージェント',
  acpCommand: 'コマンド',
  acpTermsNote: 'ここでの利用には、エージェントの提供元の利用規約が適用されます。',
  acpChecking: 'エージェントを探しています…',
  acpFound: '見つかりました：{path}',
  acpNotFound: 'このコンピューターでエージェントが見つかりませんでした。インストールしてください：',
  acpLogin: '続いてログインしてください：',
  acpNeedsExtension: 'GladOfficeのブラウザー拡張機能とコネクターが必要です。',
  acpConnectorLink: '拡張機能とコネクターを入手',
  acpSetup: '続いてコネクターをセットアップしてください：',
  acpNeedsConnector: 'GladOfficeのコネクターが必要です。セットアップしてください：',
  copyCommand: 'コピー',
  commandCopied: 'コピーしました',
  error_agent: 'ローカルエージェントを選んでください。',
  acpProblem_noHost:
    'ローカルエージェントを使うには、GladOfficeのブラウザー拡張機能とコネクター、またはデスクトップアプリが必要です。AI設定を確認してください。',
  acpProblem_notFound:
    'このコンピューターでエージェントの起動コマンドが見つかりませんでした。AI設定を確認してください。',
  acpProblem_noConnector:
    'コネクターがセットアップされていないため、エージェントはGladOfficeに接続できません。AI設定を確認してください。',
  acpProblem_start: 'エージェントが起動しなかったか、応答がありませんでした。',
  acpProblem_login:
    'エージェントへのログインが必要です。ターミナルでログインしてから、もう一度お試しください：',
  acpProblem_exited: 'エージェントが予期せず終了しました。もう一度お試しください。',
  acpProblem_refused: 'エージェントがリクエストを受け付けませんでした。',
  acpProblem_protocol: 'エージェントから、GladOfficeが読み取れない回答が返されました。',
  acpProblem_off:
    'ローカルエージェントの利用がオフになっているか、このエージェントにチェックが入っていません。GladOffice拡張機能の設定で、利用をオンにしてこのエージェントにチェックを入れてください。',
  acpProblem_offDesktop:
    'ローカルエージェントの利用がオフになっているか、このエージェントにチェックが入っていません。AI設定の「このコンピューターのローカルエージェント」で、利用をオンにしてこのエージェントにチェックを入れてください。',
  acpOff: 'GladOffice拡張機能の設定で、この機能をオンにしてください。',
  acpOffDesktop:
    '下の「このコンピューターのローカルエージェント」で、この機能をオンにしてください。',
  acpNoneTicked: 'GladOffice拡張機能の設定で、エージェントにチェックを入れてください。',
  acpNoneTickedDesktop: '下の一覧でエージェントにチェックを入れてください。',
  acpOpenSettings: '拡張機能の設定を開く',
  acpLocalTitle: 'このコンピューターのローカルエージェント',
  acpSwitch: 'GladOfficeによるローカルAIエージェントの利用を許可',
  acpNoticeLead:
    'オンにすると、GladOfficeのページは、下の一覧でチェックを入れたAIエージェントをこのコンピューターで起動できます。エージェントは、お使いのアカウントとサブスクリプションで文書を編集します。',
  acpNoticeTrust:
    'gladoffice.comを信頼していることが前提です。このサイトで動くコードは、チェックを入れたエージェントを起動できます。エージェントが権限を求めると、あなたに代わって応答することもできます。',
  acpNoticeTerms:
    'エージェントを使う前に、このようにサードパーティーのアプリでサブスクリプションを使うことが、プロバイダーの利用規約で認められているか確認してください。この使い方を禁止しているプロバイダーもあります。たとえば、AnthropicのClaudeサブスクリプションはここでは使えません。',
  acpNoticeResponsible:
    'プロバイダーの利用規約に違反した場合、アカウントの制限や閉鎖など、その結果はご自身の責任となります。',
  acpNoticeTurnOff: '不要なときは、この機能をオフにしてください。',
  acpUnderstand: '内容を理解しました',
  acpAllowed: 'GladOfficeに起動を許可するエージェント',
  acpSaveFailed: '設定を保存できませんでした。',
  acpSaved: '保存しました。',
  acpSaveCancelled: '保存をキャンセルしました。変更はありません。',
  copyPromptProvider: '自分のAIツールにプロンプトをコピー（MCP経由）',
  help_prompt:
    'ここからは何も送信されません。AI機能を使うたびにプロンプトがコピーされます。GladOfficeのMCPサーバーに接続したご自身のAIツールに貼り付けてください。そのツールが、現在開いているドキュメントを編集します。接続を設定するには「npx gladoffice setup」を実行してください。',
  problem_offline:
    '設定で「完全にオフラインで作業」がオンのため、何も送信していません。このプロバイダーを使うにはオフにしてください。',
  acpProblem_offline:
    '設定で「完全にオフラインで作業」がオンのため、ローカルエージェントは起動しません。使用するにはオフにしてください。',
  encryptKey: 'Encrypt the API key with a passphrase',
  encryptKeyNote:
    'The key is stored encrypted, and the app asks for the passphrase once per page, before the first request. A forgotten passphrase cannot be recovered: forget the key and enter it again.',
  passphrase: 'Passphrase',
  passphraseConfirm: 'Confirm passphrase',
  passphraseKeep: 'Leave empty to keep the current passphrase',
  error_passphrase: 'Enter the same passphrase in both fields.',
  error_locked: 'The key is still locked. Enter its passphrase to change these settings.',
  unlockTitle: 'Unlock the API key',
  unlockText: 'Enter the passphrase that encrypts your API key in this browser.',
  unlockWrong: 'The passphrase is wrong.',
  unlockButton: 'Unlock',
  unlockCancel: 'Cancel',
} satisfies AiPanelStrings
