// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'GladOfficeを開く',
  navAbout: '概要',
  navPrivacy: 'プライバシー',
  navLicenses: 'ライセンスとクレジット',
  navStyles: 'スタイル',
  opensInNewTab: '新しいタブで開きます',

  // Not found (404.html)
  notFoundTitle: 'ページが見つかりません',
  notFoundText:
    'このアドレスには何もありません。リンクが古いか、入力に誤りがある可能性があります。',

  // About
  aboutTitle: 'GladOfficeについて',
  aboutDescription:
    'GladOfficeは、アカウントなしでブラウザー上で使える無料のオフィススイートです。ファイルはお使いのデバイス内にとどまります。',
  aboutIntro: 'GladOfficeは、ブラウザー上で使える無料のオフィススイートです。',
  aboutApps:
    '文書、表計算、プレゼンテーション、PDF、デザイン、Webサイトやアプリのモックアップ、コードとテキストを扱えます。',
  aboutNoAccount: 'アカウントは不要です。',
  aboutOffline: 'オフラインでも使えます。',
  aboutLocal: 'ファイルはお使いのデバイス内にとどまります。',
  aboutFormats: 'Word、Excel、PowerPoint、PDFファイルを開いて保存できます。',
  aboutAi: 'ご自身のプロバイダーでAIを任意に利用できます。',
  versionHeading: 'バージョン',
  version: 'バージョン{version}',
  licensesPointer: 'ソースコード、ライセンス、利用許諾：{licenses}。',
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
    'GladOfficeはApache-2.0ライセンスのオープンソースソフトウェアです：{license}。ソースコード：{github}。サードパーティー製コンポーネントには、それぞれのライセンスが適用されます。',
  ownershipHeading: 'ファイルはあなたのものです',
  ownershipText:
    '作成した文書やその他の作品は、あなたのものです。当プロジェクトは、それらに対して一切の権利を主張しません。',
  permissionHeading: 'Apache-2.0ライセンスに加えて付与される許諾',
  permissionText:
    'MITライセンスに加えて、GladOfficeのテンプレート、画像、アイコン、音楽、サウンドを使って作成した文書、スライド、サイト、動画、音楽、その他の作品は、商用利用を含むあらゆる目的に、クレジット表示やライセンス表記を付けずに利用できます。',
  permissionScope:
    'この許諾は、あなたの作品を対象としています。フォントとサードパーティー製コンポーネントには、それぞれのライセンスが引き続き適用されます。',
  templatesHeading: 'テンプレート',
  templatesText: 'GladOfficeのテンプレートは、貢献者がAIの支援を受けて作成しています。',
  templatesGallery:
    'TheGalleryコレクションのWebサイトテンプレートは、Kyle ProvostによるTheGallery（MITライセンス、copyright 2026 Kyle Provost）を改変したものです。原作もAIの支援を受けて作成されています。すべてのテンプレートはMITライセンスで提供され、それらで作成した作品には上記の追加許諾も適用されます。',
  picturesHeading: '画像',
  picturesText:
    'GladOfficeの画像は、貢献者がAIの支援を受けて作成し、CC0 1.0 Universalに基づいてパブリックドメインに提供しています。',
  picturesGallery:
    'TheGalleryのWebサイトテンプレートの画像は、各サイト自体のコードから取得したもので、MITライセンスです：TheGallery、copyright 2026 Kyle Provost。感謝申し上げます。完全なクレジットとライセンスは{notice}に記載されています。',
  iconsHeading: 'アイコン',
  iconsText:
    'Phosphor Iconsは、MITライセンスのサードパーティー製アイコンライブラリです。ライセンス全文は{notices}に記載されています。',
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
    '音は、GladOfficeのシンセサイザー（Apache-2.0ライセンスのコード）がお使いのブラウザー内で生成します。楽器の音色はこのシンセサイザーのパラメーターファイルで、Apache-2.0ソフトウェアの一部です。パラメーターはCC0またはパブリックドメインの録音に合わせて調整したもので、録音自体は同梱されません。出典は{notice}と{assets}に記載されています。',
  musicEffects:
    '効果音は、コード内に定義された合成パラメーターからシンセサイザーが生成します（MIT）。一部のパラメーターは、参照用録音の分析から得られたもので、録音自体は同梱されません。{assets}の「Sound effects analysed from recordings」をご覧ください。',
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
  builtOnPdf: 'PDFium、PDF.js、pdf-lib、Tesseract、QuickJS（PDF）；',
  builtOnCode: 'CodeMirror、marked、KaTeX、Mermaid（Code & Text）；',
  builtOnMusic: 'VexFlowとtonal（Music）；',
  builtOnLayout: 'Pretext、opentype.js、HarfBuzz、Mediabunny（レイアウト、フォント、動画）；',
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
    'Cookieやそれに類するデータをサーバーに送信しません。GladOfficeがブラウザーに保存するもの（言語やテーマなどの設定、最近使ったファイル、復元用コピー）は、アプリの動作にのみ使用します。これらはブラウザー内にとどまり、デバイス間で同期されることはなく、このサイトのブラウザーデータを消去すると削除されます。サイト自体は静的で、アプリはブラウザー内でローカルに動作します。',
  noneFonts:
    '外部のフォントはありません。すべてのフォントを当プロジェクトのドメインで配信し、Google Fontsなどのフォントサービスは使用しません。',
  noneResources:
    '外部のリソースはありません。テンプレートやその他のファイルは当プロジェクトのドメインで配信し、他のサイトのコンテンツを直接読み込んだり埋め込んだりしません。',
  documentsHeading: 'あなたの文書',
  documentsText:
    '開いた文書、作成した文書、編集した文書がお使いのデバイスの外に出ることはありません。最近使ったファイルの一覧と、未保存の作業を保護する復元用コピーは、ブラウザーのストレージ（IndexedDB）に保存されます。オフラインキャッシュに保存されるのは、アプリ、テンプレート、フォントのみで、文書は保存されません。',
  aiHeading: 'AI',
  aiText:
    'AIは初期状態では無効です。ご自身のAIプロバイダーを設定して「送信」を押した場合に限り、そのプロバイダーのプライバシーポリシーに従って、ブラウザーから直接コンテンツが送信されます。当プロジェクトのサーバーを経由することはなく、キーはお使いのデバイスにとどまります。',
  externalHeading: '文書内の外部コンテンツ',
  externalText:
    '文書から他のサイトへリンクされている画像は読み込みません。代わりにGladOfficeがプレースホルダーまたはリンクを表示するため、文書を開いても他のサイトに接続することはありません。',
  logsHeading: 'サーバーログ',
  logsText:
    'サイトはCloudflareでホストされる静的ページで構成されています。当プロジェクトは独自のサーバーを運用せず、アクセスログも保存しません。ページの配信と攻撃の防止のため、Cloudflareは各アクセスの技術情報（IPアドレス、ブラウザー情報、必要に応じてセキュリティCookieなど）を{cloudflarePolicy}に基づいて処理し、この処理は当プロジェクトの管理下にはありません。Cloudflareの任意の統計機能（Web Analyticsやブラウザーのパフォーマンス分析など）はすべて無効にしており、ページにはいかなる分析スクリプトも含まれていません。ダッシュボードに表示されるのはプラットフォーム標準の集計値のみで、個々の訪問者の情報は表示されません。',
  cloudflarePolicy: 'Cloudflare独自のプライバシーポリシー',
  logsOtherSites:
    'gladoffice.com配下の他のサイト（テンプレートサイトのtmpl…、フォントサイトのfont…、画像サイトのimg…）と文書コンバーターのファイルも、同じ方法でホストされています。',
  extensionHeading: 'ブラウザー拡張機能とコンピューター上のAIツール',
  extensionText:
    'GladOfficeのブラウザー拡張機能は任意で利用できます。gladoffice.comでのみ動作し、要求する権限は1つ（コンピューター上のプログラムとの通信）だけです。情報を収集せず、インターネットに何も送信しません。GladOfficeのページとコンピューター上のGladOfficeコマンドラインツールの間でメッセージを受け渡すだけで、ご自身で実行するAIツールは、このコマンドラインツールを介してページ上で開いている文書を読み取り、編集できます。ページ上で許可するまで接続は行われません。ツールが接続中はページにその旨が表示され、いつでも切断できます。デスクトップアプリでも同じ接続を受け付けますが、お使いのコンピューターからの接続に限ります。そのツールがAIプロバイダーに送る内容は、ツールとプロバイダーによって決まります。',
  desktopHeading: 'デスクトップ・モバイルアプリとコマンドライン',
  desktopText:
    'デスクトップアプリ、モバイルアプリ、コマンドラインツールは情報を一切収集しません。アプリ内のAIは上記と同じ仕組みですが、リクエストはブラウザーではなくアプリから送信され、保存を選択したキーはシステムの安全なストレージに保管されます。コマンドラインツール自体はネットワークリクエストを行いません。',
  changesHeading: '変更',
  changesText: 'このページの内容を変更した場合は、末尾の日付を更新します。',
  questionsHeading: 'ご提案・ご質問',
  questionsText:
    'ご提案やご質問は、GitHub（{github}）のIssueやディスカッション、または{email}へのメールでお寄せください。',
  updated: '最終更新：{date}',
} satisfies SiteStrings
