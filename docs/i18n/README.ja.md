<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

ローカルでの利用を優先する、ブラウザー上のオフィススイートです。文書、表計算、プレゼンテーション、PDF、Markdown、HTML を扱えます。ホームページから直接作業画面が開きます。アカウント、アプリケーションサーバー、広告、アクセス解析は必要ありません。AI は任意で、自分で用意したキーを使い、選んだプロバイダーに直接接続します。

Mainfunc, Inc. の GenOffice を基にしており、ライセンスは Apache-2.0 です。元の履歴はリモート `upstream` を通じて保存されています。正確な基準バージョンは UPSTREAM.md を参照してください。

## 開発環境のセットアップ

高速にクローンするには、`git clone --filter=blob:none https://github.com/gladoffice/gladoffice`を使います。過去のコミットのファイルは、コマンドが必要としたときにだけ取得されます。

クローンした後と、プルするたびに、リポジトリのルートで次の2つのコマンドを実行してください。

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

テンプレートの画像とホストされるフォントはGitに含まれていません（packs.jsonが、[gladoffice/assets](https://github.com/gladoffice/assets)リポジトリの`assets-*`リリースにあるパックに固定しています）。そのため`bun install`だけでは取得されず、ビルドがエラーで停止します。最初のフェッチでは約8.5 GBをダウンロードします。同じマシン上の他のクローンやworktreeは、ダウンロード済みのパックを再利用します。そのあと`bun run dev`で開発サーバーが起動します。

## Ubuntu でのビルド

Node 22.15+（24 推奨）、Bun 1.4+、Rust stable、wasm32 ターゲット、wasm-bindgen-cli 0.2.114 を使用してください。

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

静的サイトは `dist/` に出力されます。HTTP サーバー経由で配信してください。index.html をファイルとして開いても、必要なモジュールや service worker の API は利用できません。本番環境には HTTPS が必要です。キャッシュ、MIME、ヘッダーの設定は apps/web/STATIC-HOSTING.md を参照してください。このプロジェクトの作業では、ウェブサイトのデプロイは行っていません。

## ファイルとプライバシー

ローカルファイルを開くか、スイートにドラッグ＆ドロップしてください。対応するブラウザーでは File System Access API を使用し、Firefox/Safari ではファイル選択と明示的なダウンロードに切り替わります。最近使った文書、設定、復旧用スナップショットは、ブラウザー内のローカル IndexedDB に保存されます。ブラウザーのストレージは消去されたり、容量制限を受けたりすることがあるため、重要な文書はダウンロードしたコピーを保管してください。オフラインで使うには、必要なリソースが事前に読み込まれ、キャッシュされている必要があります。編集画面を初めて開く際は、そのリソースが必要です。

AI キーは標準ではメモリー内だけに保持され、明示的に選択した場合にローカルに記憶できます。GladOffice のサーバーに送信されることはありません。選んだプロバイダーは送信した内容を受け取り、API の利用料金を請求する場合があります。ブラウザーやプロバイダーの CORS ポリシーにより、一部のカスタムエンドポイントが使えないことがあります。信頼できないホストでキーを公開しないでください。

## 検証と制限事項

これは移植作業の途中であり、ブラウザーでの完全な機能同等性を保証するものではありません。測定結果と、明示的に非対応となっているネイティブ機能については、docs/perf.md、packages/platform/VERIFY.md、apps/web/README.md、および各エディターのウェブ版 README を参照してください。最終引き継ぎレポートでは、成功、失敗、未実行のチェックを区別します。比較のため、既存のネイティブソースやテストを、適用されるブラウザービルドの依存関係グラフの外に残す場合があります。Electron、ネイティブ CLI、更新サービス、エンタープライズコードはウェブ版の依存関係ではありません。

    bun run check:web
    bun run test:e2e:web

テストマシンには、Playwright がサポートするブラウザーと Linux のシステム依存関係をインストールする必要があります。3 ブラウザーのテストスイートを実行する前に、`bunx playwright install --with-deps chromium firefox webkit` を実行してください。ブラウザーがない場合をテスト成功と見なさないでください。

## ライセンス

上流由来のソースを含む GladOffice のコードは Apache-2.0（LICENSE）で提供され、変更した上流ファイルにはその旨を記しています。テンプレート（`packages/templates`）は MIT、画像と音楽ライブラリーの楽譜は CC0-1.0、ウェブサイトのみに掲載されるテキストは CC BY-SA 4.0、コピーできるプロンプトは CC0-1.0 です。サードパーティーのフォント、ライブラリー、同梱コードは、それぞれの著作権とライセンスを維持します。静的配布物には NOTICE.md と生成されたサードパーティー通知が付属します。エンタープライズ用の `ee/` ディレクトリーは削除されています。元のプロジェクト名を含む場合でも、法的な帰属表示と正確な上流の出自は保持されています。
