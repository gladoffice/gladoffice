// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '{brand}を開く',
  navAbout: '概要',
  navPrivacy: 'プライバシー',
  navLicenses: 'ライセンス',
  navStyles: 'スタイル',
  navHelp: 'ヘルプ',
  navDocs: '開発者向けドキュメント',
  opensInNewTab: '新しいタブで開きます',

  // Not found (404.html)
  notFoundTitle: 'ページが見つかりません',
  notFoundText:
    'このアドレスには何もありません。リンクが古いか、入力に誤りがある可能性があります。',

  // About
  aboutTitle: '{brand}について',
  aboutDescription:
    'プライバシー重視のオープンソースオフィス（Web版・PC版）：ドキュメント、スプレッドシート、プレゼンテーション、PDF、デザイン、ビデオ、画像、音楽と楽譜など。登録不要・追跡なし',
  aboutIntro:
    '{brand}は、ブラウザーとデスクトップで使える無料のオープンソースのオフィススイートです。',
  aboutApps:
    '文書、表計算、プレゼンテーション、PDF、デザイン、ウェブサイトやアプリのモックアップ、動画、画像、ベクター描画、音楽、音声、コード、テキストを扱えます。',
  aboutNoAccount: 'アカウントは不要です。追跡は行いません。',
  aboutOffline: 'オフラインでも使えます。',
  aboutLocal: 'ファイルはお使いのデバイス内にとどまります。',
  aboutFormats: 'Word、Excel、PowerPoint、PDFファイルを開いて保存できます。',
  aboutAi:
    'AIは任意で、ご自身のプロバイダーを使えます。テキスト認識、背景の除去、オブジェクトの除去、テキスト読み上げは端末上で処理します。',
  versionHeading: 'バージョン',
  version: 'バージョン{version}',
  licensesPointer: 'ソースコード、ライセンス、利用許諾：{licenses}。',
  footerLicence: 'テキスト{text} · 画像{pictures} · コード{code}',
  connectorPointer:
    'Claude CodeやCodexなど、コンピューター上のAIツールは、{connector}を介してGladOfficeで作業できます。',
  licenseLink: 'ライセンス',
  thirdPartyNotices: 'サードパーティーに関する表記',
  noticeLink: '表記',
  converterText:
    '任意で利用できるコンバーターは、WebAssembly向けにビルドされたLibreOfficeを使い、旧形式のOfficeファイルやOpenDocumentファイル（doc、xls、ppt、odt、ods、odp、rtf）を開いて保存します。LibreOfficeのライセンスはMozilla Public License 2.0です。ソースコード：{libreoffice}。当プロジェクトによる変更とビルドスクリプト：{buildScripts}。',
  contactHeading: 'お問い合わせ',
  contactText: 'ご質問やご提案は{email}までお寄せください。',
  privacyPointer: 'GladOfficeでのデータの取り扱い：{privacy}。',

  // Licences & credits
  licensesTitle: 'ライセンスとクレジット',
  licensesDescription:
    'GladOfficeとそのライブラリ、およびGladOfficeで作成した作品に関するライセンス、利用許諾、クレジット。',
  openSourceHeading: 'オープンソース',
  openSourceText:
    'GladOfficeはApache License 2.0の下で公開されているオープンソースソフトウェアです（{license}）。ソースコードは{github}で公開しています。サードパーティー製コンポーネントには、それぞれのライセンスが適用されます。',
  ownershipHeading: 'ファイルはあなたのものです',
  ownershipText:
    '作成した文書やその他の作品は、あなたのものです。当プロジェクトは、それらに対して一切の権利を主張しません。',
  permissionHeading: 'あなたの作品への追加許諾',
  permissionText:
    'また、GladOfficeのテンプレート、画像、アイコン、音楽、サウンドを使って作成した文書、スライド、サイト、動画、音楽、その他の作品は、商用利用を含むあらゆる目的に、クレジット表示やライセンス表記を付けずに利用できます。',
  permissionScope:
    'この許諾は、あなたの作品を対象としています。フォントとサードパーティー製コンポーネントには、それぞれのライセンスが引き続き適用されます。',
  templatesHeading: 'テンプレート',
  templatesText: 'GladOfficeのテンプレートは、貢献者がAIの支援を受けて作成しています。',
  websiteTextHeading: 'Webサイトのテキストとプロンプト',
  websiteText:
    'GladOfficeのウェブサイトのみで公開している文章（スタイルサイトのスタイル説明とヘルプサイトの記事）には、{ccBySa}が適用されます。AIガイドやアプリ内ヘルプなど、アプリやコマンドラインツールにも同梱する文章には、コードと同じApacheライセンス2.0が適用されます。',
  promptsText:
    'スタイルサイトとアプリでコピーできるプロンプトは、{cc0}に基づいてパブリックドメインに提供されています。',
  promptsCheck:
    'プロンプトからAIが生成した内容を使う前に、他者の権利を侵害していないかも含めて確認してください。',
  picturesHeading: '画像',
  picturesText:
    'GladOfficeの画像は、貢献者がAIの支援を受けて作成し、CC0 1.0 Universalに基づいてパブリックドメインに提供しています。',
  illustrationsText:
    'SVG素材ライブラリに収録されている人物イラストの一部は、CC0 1.0に基づいてパブリックドメインに提供された4つのセットに由来します。Pablo Stanleyの「Humaaans」と「Open Peeps」、Kenneyの「Toon Characters 1」と「Shape Characters」です。作者の皆さんに感謝します。イラストはGladOffice向けにパーツに切り分け直し、アニメーション用のリグを設定しました。Open Peepsの人物には同セットの公式カラーパレットで色を付けました。各イラストの出典は{assets}に記載されています。',
  iconsHeading: 'アイコン',
  iconLibrariesText:
    'アイコンには、サードパーティー製アイコンライブラリのPhosphor Icons、Octicons、Fluent UI System Icons（MITライセンス）とLucide（ISCライセンス）を使用しています。ライセンス全文は{notices}に記載されています。',
  fontsHeading: 'フォント',
  fontsText:
    'GladOfficeに含まれるすべてのフォントファミリーのライセンスは、SIL Open Font License（OFL）またはApache 2.0です。文書への埋め込みが許可されています。予約フォント名（Reserved Font Names）とローカルでの名称変更は、{notice}および{notices}のフォントライセンスに記載されています。OFLフォントのファイルを単体で販売することはできません。',
  musicHeading: '音楽とサウンド',
  musicIntro:
    'GladOfficeの音楽とサウンドは、録音ではなく、楽譜またはコード内の合成パラメーターとして保存されています。',
  musicScores:
    '.gladmusicファイルには、音符、リズム、楽器の選択といった音符データが保存されます。オリジナル曲とクラシック曲の楽譜ファイルは、いずれもCC0 1.0 Universalで提供されます。{scoreLicense}をご覧ください。',
  musicSources:
    'クラシックの楽譜は、パブリックドメインの印刷譜と、CC0またはパブリックドメインの符号化データに由来します。OpenScore、PDMX、Mutopia、および{notice}に記載されたその他の提供元に感謝します。',
  musicSynth:
    '音は、GladOfficeのシンセサイザー（Apache-2.0コード）がお使いのブラウザー内で生成します。楽器の音色を定義するシンセサイザーのパラメーターファイルも、Apache-2.0ソフトウェアの一部です。パラメーターはCC0またはパブリックドメインの録音に合わせて調整しており、その録音は同梱していません。出典は{notice}と{assets}に記載されています。',
  musicEffects:
    'シンセサイザーは、コード（Apache-2.0）で定義された合成パラメーターから効果音を生成します。一部のパラメーターは参照用録音を分析して得たもので、その録音は同梱していません。{assets}の「Sound effects analysed from recordings」をご覧ください。',
  musicExports:
    '書き出した音楽やサウンド、またはプレゼンテーションに挿入した音楽やサウンドは、あなたの作品として上記の追加許諾の対象となります。MP3、WAV、FLAC、M4A、PDF/PNG/SVGの楽譜、動画も含まれます。',
  builtOnHeading: '使用しているプロジェクトとソースコード',
  builtOnIntro:
    'GladOfficeは、主に次のサードパーティー製エンジンとライブラリなどを使用しています。',
  builtOnSvelte: 'Svelte（Sheetsを除く、ほぼすべてのインターフェース）；',
  builtOnText:
    'Mainfunc, Inc.（Genspark）によるGenOffice、Apache-2.0（文書エディター、および.docx、.xlsx、.pptxファイルの読み込み、書き込み、変換エンジン）；',
  builtOnDocs: 'TiptapとProseMirror（Docs）；',
  builtOnSheets: 'Univer、React、IronCalc、Calamine（Sheets）；',
  builtOnPdf:
    'PDFium、PDF.js、pdf-lib、Tesseract、QuickJS（PDFの処理に使用。Tesseractは画像内のテキスト認識にも使用）；',
  builtOnCode: 'CodeMirror、marked、KaTeX、Mermaid（Code & Text）；',
  builtOnMusic: 'VexFlowとtonal（Music）；',
  builtOnLayout: 'Pretext、opentype.js、HarfBuzz、Mediabunny（レイアウト、フォント、動画）；',
  builtOn3d: 'three.js（3Dモデルとシーン）；',
  builtOnPictures:
    'ONNX Runtime、U²-Net（画像の背景を除去）、MI-GAN（オブジェクトや傷を除去。学習には、データセットの作成者が学術研究・教育向けに提供するPlaces2を使用）；',
  builtOnUpscale:
    'Real-ESRGAN（画像の拡大に使用。開発者はDF2KとOSTの画像データセットで学習を行いました。DF2Kに含まれるDIV2Kは「学術研究目的に限って提供」されています）；',
  builtOnSpeech:
    'Kokoro、CMUdict、jieba、pypinyin（オフラインのテキスト読み上げ。Kokoroの中国語音声の学習データはLongMaoDataからライセンスを受けたもの）；',
  builtOnSpeechToText: 'Whisper、Silero VAD、OpenCC（オフラインの音声テキスト変換）；',
  enginesText: '各ライセンスとクレジットは{notices}に、その他の謝辞は{notice}に記載されています。',
  mtxText:
    'MicroType Express（MTX）デコーダーはMPL-2.0で提供されます。ソースコードはリポジトリ内の{mtx}にあります。',
  trademarksHeading: '声明',
  trademarksText:
    'GladOfficeは独立したプロジェクトです。Microsoft、Adobe、Gensparkをはじめ、いかなる企業や組織とも関係はありません。記載されているWord、Excel、PowerPoint、PDFなどの名称は各所有者の商標であり、ファイル形式の互換性を説明するためにのみ使用しています。',
  sourceStatementText:
    '本プロジェクトでは、プロプライエタリな非公開ソースのソフトウェアに対する逆アセンブルやリバースエンジニアリングは行っていません。使用する外部のコードとライブラリはすべて、MIT、Apache 2.0、BSDなどの寛容なライセンス、または弱いコピーレフトのライセンス（MPL 2.0）による自由かつオープンソースのソフトウェアです。GPL、AGPL、LGPLなどの強いコピーレフトのライセンスのコードは使用していません。',
  copyrightHeading: '著作権に関するお問い合わせ',
  copyrightText:
    '著作権に関する懸念がある場合は、調査できるよう、該当する項目と詳細を{email}までお知らせください。',
  scoreLicenseLink: '楽譜のライセンス（CC0 1.0）',
  assetModificationsLink: 'アセットの変更',

  // Connector (connector.html)
  connectorTitle: 'GladOfficeコネクター',
  connectorDescription:
    'GladOfficeコネクターをインストールします。コンピューター上のAIツールからGladOfficeを操作できるようにする小さなプログラムです。',
  connectorIntro:
    'Claude Code、Codex、Cursorなどのコンピューター上のAIツールは、同じコンピューター上の小さなプログラム、GladOfficeコネクターを介してGladOfficeを操作します。Webページやブラウザー拡張機能ではこのプログラムの役割を果たせないため、ブラウザーとは別に一度だけインストールします。',
  connectorInstallHeading: 'インストール',
  connectorNode:
    'コネクターにはNode.js 22.12以降が必要です。ターミナルでお使いのシステム用のコマンドを実行してください。ブラウザーとAIツールの接続を一度に設定できます。',
  connectorMacLinux: 'macOSとLinux',
  connectorWindows: 'Windows（PowerShell）',
  connectorDevelopers: '開発者向け（npm）',
  connectorAfter:
    '続いて、起動済みのAIツールを再起動してコネクターを検出できるようにし、GladOfficeのブラウザー拡張機能で「再試行」を選択してください。',
  connectorRemoveHeading: '削除',
  connectorRemove: 'ブラウザーとAIツールの接続を解除するには、次を実行してください：',
  connectorReleases:
    'インストールスクリプトはGladOfficeの各リリースに含まれています（{releases}）。Node.jsの有無を確認し、上記のセットアップコマンドを実行します。',
  copy: 'コピー',
  copied: 'コピーしました',

  // Privacy
  privacyTitle: 'プライバシー',
  privacyDescription:
    'GladOfficeは、あなたに関する情報を一切収集しません。文書がお使いのデバイスの外に出ることはありません。',
  privacyIntro:
    'GladOfficeはブラウザー内で動作します。あなたに関する情報を一切収集せず、文書がお使いのデバイスの外に出ることもありません。',
  noneHeading: '利用していないもの',
  noneAnalytics: 'いかなる分析や統計も利用しません。',
  noneTracking: '広告や、ソーシャルメディアのプラグインによる追跡はありません。',
  noneAccounts: 'アカウントはありません。',
  noneCookies:
    'クッキーやそれに類するデータをサーバーに送信することはありません。GladOfficeがブラウザーに保存する情報（言語、テーマ、コメントに使う名前などの設定、最近使ったファイルの一覧、復元用コピー）は、アプリの動作にのみ使用します。情報はブラウザー内にとどまり、端末間で同期されず、このサイトのブラウザーデータを消去すると削除されます。「設定」では、設定をファイルに書き出して再び読み込めます。希望すればブラウザーに保存した文書も含められます。ファイルは選んだ保存先にとどまり、AIプロバイダーのキーは書き出されません。サイト自体は静的で、アプリはブラウザー内でローカルに動作します。',
  noneFonts:
    '外部のフォントはありません。すべてのフォントを当プロジェクトのドメインで配信し、Google Fontsなどのフォントサービスは使用しません。',
  noneResources:
    '外部のリソースはありません。テンプレートやその他のファイルは当プロジェクトのドメインで配信し、他のサイトのコンテンツを直接読み込んだり埋め込んだりしません。',
  documentsHeading: 'あなたの文書',
  documentsText:
    '開いた文書、作成した文書、編集した文書が端末の外に出ることはありません。ただし、AIプロバイダーに送る内容（下記）のほかに例外が2つあり、どちらもご自身の操作で始まります。別のWebサイトがGladOfficeにファイルを送り、開くことに同意した場合は、保存すると編集後のファイルがそのWebサイトに返送されます。デスクトップアプリの「スマホリモコン」は、スライドとスピーカーノートをローカルネットワーク経由で暗号化せずにスマートフォンへ送ります。最近使ったファイルの一覧と、未保存の作業を保護する復元用コピーは、ブラウザーのストレージ（IndexedDB）に保存されます。オフラインキャッシュに入るのは、アプリ本体とGladOfficeのサイトからダウンロードしたファイル（テンプレート、画像、音楽、フォントのほか、各機能の利用後に取得した変換ツール、テキスト認識用データ、AIモデル、読み上げ音声）のみで、文書が入ることはありません。',
  aiHeading: 'AI',
  aiText:
    'AIは既定でオフです。ご自身でAIプロバイダーを設定した後は、「送信」を押すか、「文書を翻訳」「スペルチェック」「画像を生成」などのAIコマンドを実行したときに限り、内容がブラウザーからそのプロバイダーに直接送信されます。「接続をテスト」と「この設定を使う」では、短いテストデータを送ります。GladOfficeのサーバーは経由せず、キーは端末内にとどまります。テキスト認識、音声認識、背景の除去、AIによるオブジェクトの除去、スマート拡大・補正、スマートノイズ除去、テキスト読み上げにはプロバイダーは不要です。初回利用時にGladOfficeのサイトからモデルとデータをダウンロードして端末上で実行し、処理対象のデータは端末内にとどまります。',
  externalHeading: '文書内の外部コンテンツ',
  externalText:
    '文書が他のサイトの画像を参照していても、その画像は読み込みません。GladOfficeは代わりにプレースホルダーまたはリンクを表示するため、文書を開いても他のサイトとは通信しません。Design、Website & App、Slidesでご自身が埋め込んだ動画や地図などは、「プレビュー」を押した場合に限り、提供元のサイトから読み込みます。書き出したサイトでは通常どおり読み込みます。文書にタイムスタンプ付きの署名をするときは、指定したタイムスタンプサーバーに署名のフィンガープリントだけを送信します。',
  publishHeading: 'Publishing a website',
  publishText:
    'When you press Publish, GladOffice sends the website’s files and your access token straight from your device to the service you chose, Cloudflare or GitHub, and to no one else. Nothing is sent before that. Anyone can open the published site, and everyone can see the files of a public repository.',
  publishToken:
    'The token is never part of a document or a settings backup. In the desktop app it is kept in your system’s keychain or, when there is none, only until you close the app. In the web app, which publishes only to GitHub, it is kept in memory until you close or reload the page or, if you choose to remember it, unencrypted in this browser until you clear the site’s data. Forget token removes it at any time.',
  publishKept:
    'The document remembers where the website is: for Cloudflare the account, name and address, for GitHub the repository, branch and folder. The repository also holds the document’s internal id and a list of the website’s files.',
  logsHeading: 'サーバーログ',
  logsText:
    'サイトはCloudflareでホストされる静的ページで構成されています。当プロジェクトは独自のサーバーを運用せず、アクセスログも保存しません。ページの配信と攻撃の防止のため、Cloudflareは各アクセスの技術情報（IPアドレス、ブラウザー情報、必要に応じてセキュリティCookieなど）を{cloudflarePolicy}に基づいて処理し、この処理は当プロジェクトの管理下にはありません。Cloudflareの任意の統計機能（Web Analyticsやブラウザーのパフォーマンス分析など）はすべて無効にしており、ページにはいかなる分析スクリプトも含まれていません。ダッシュボードに表示されるのはプラットフォーム標準の集計値のみで、個々の訪問者の情報は表示されません。',
  cloudflarePolicy: 'Cloudflare独自のプライバシーポリシー',
  logsOtherSites:
    'gladoffice.com配下の他のサイト（テンプレート用のtmpl…、フォント用のfont…、画像用のimg…、スタイルサイトの画像用のthumb…とpreview…、デスクトップアプリのパッケージリポジトリのapt…）および文書変換ツールのファイルも、同じ方法でホスティングしています。',
  extensionHeading: 'ブラウザー拡張機能とコンピューター上のAIツール',
  extensionText:
    'GladOfficeのブラウザー拡張機能は任意で利用できます。gladoffice.comでのみ動作し、求める権限は2つ（お使いのコンピューター上のプログラムとの通信と、拡張機能自身の設定の保存）だけです。情報を収集せず、インターネットに何も送信しません。拡張機能はGladOfficeのページとお使いのコンピューター上のGladOfficeコマンドラインツールの間でメッセージを受け渡すだけです。ご自身で実行するAIツールは、このコマンドラインツールを介してページで開いている文書を読み取ったり編集したりできます。ページ上で許可するまでは接続されません。ツールが接続されている間は、その状態がページに表示され、いつでも接続を解除できます。デスクトップアプリも同じ接続を受け付けますが、ご自身のコンピューターからの接続に限ります。そのツールがAIプロバイダーに送信する内容は、ツールとプロバイダーによって決まります。',
  extensionSees:
    'このようなツールを一度許可すると、その後は確認することなく読み取ります。これには2つの一覧も含まれます。GladOfficeで開いているタブ：それぞれの名前と種類、未保存の変更があるかどうか、保存できる形式、再生中の内容。最近のファイル：それぞれの名前、種類、サイズと最終更新日、スターを付けたかどうか、開いているかどうか。これらの一覧にファイルの中身は一切含まれません。',
  extensionOpenCheck:
    'お使いのコンピューター上のプログラムは、ファイルをフルパスで指定すれば、そのファイルがGladOfficeで開かれていて未保存の変更があるかどうかを、確認を求めることなく知ることができます。これにより、そのプログラムがあなたの作業内容を上書きするのを防ぎます。',
  extensionLimitedUse:
    'GladOffice Bridgeによる情報の使用は、限定的な使用（Limited Use）の要件を含め、Chrome Web Storeのユーザーデータに関するポリシーに準拠しています。',
  desktopHeading: 'デスクトップ・モバイルアプリとコマンドライン',
  desktopText:
    'デスクトップアプリ、モバイルアプリ、コマンドラインツールは情報を収集しません。アプリでのAIの動作は前述のとおりですが、リクエストはブラウザーではなくアプリから送信され、保存することを選んだキーはシステムの安全なストレージに保管されます。デスクトップアプリは、リリースの公開先であるGitHubでおおむね1日1回、新しいバージョンの有無を確認します。バージョン番号以外の識別情報は送信しません。「更新とストレージ」で、確認前に通知を受けるか、確認しないかを選べます。コマンドラインツールがダウンロードするのは、あなたがアドレスを指定した画像と、コマンドが必要とするときに当プロジェクトのサイトから取得するテンプレート、音楽、画像、テキスト認識用ファイルだけです。また、verify-siteコマンドは、あなたが指定したサイトとGitHub上のリリース一覧も読み取ります。',
  changesHeading: '変更',
  changesText: 'このページの内容を変更した場合は、末尾の日付を更新します。',
  questionsHeading: 'ご提案・ご質問',
  questionsText:
    'ご提案やご質問は、GitHub（{github}）のIssueやディスカッション、または{email}へのメールでお寄せください。',
  updated: '最終更新：{date}',
} satisfies SiteStrings
