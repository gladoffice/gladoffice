<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Generated from README.zh-CN.md by tools/zh-tw.mjs; do not edit. -->

# GladOffice

一套以本地使用為優先的瀏覽器辦公套件，適用於文件、電子表格、簡報、PDF、Markdown 和 HTML。首頁直接進入工作介面。不需要帳號、應用程式伺服器、廣告或分析服務。AI 為可選功能，使用你提供的金鑰直接連線你選擇的服務提供商。

基於 Mainfunc, Inc. 的 GenOffice，採用 Apache-2.0 許可證。原始歷史通過 `upstream` 遠端倉庫保留；準確的基線版本見 UPSTREAM.md。

## 配置開發環境

若要快速克隆，請使用`git clone --filter=blob:none https://github.com/gladoffice/gladoffice`，它只在命令需要時才獲取舊提交中的檔案。

克隆之後，以及每次拉取之後，請在倉庫根目錄執行這兩條命令：

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git中不包含範本圖片和託管字型（packs.json將它們固定到[gladoffice/assets](https://github.com/gladoffice/assets)倉庫`assets-*`釋出版中的資源包），因此只執行`bun install`會缺少這些檔案，構建會報錯並停止。首次獲取會下載約8.5 GB；同一臺機器上的其他克隆和worktree會複用已下載的資源包。之後執行`bun run dev`即可啟動開發伺服器。

## 在 Ubuntu 上構建

使用 Node 22.12+（推薦 24）、Bun 1.4+、Rust 穩定版、wasm32 目標平臺以及 wasm-bindgen-cli 0.2.114：

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

靜態網站輸出到 `dist/`。請通過 HTTP 伺服器提供存取；以檔案方式開啟 index.html 無法提供所需的模組和 service worker API。生產環境需要 HTTPS。快取、MIME 型別和響應頭配置見 apps/web/STATIC-HOSTING.md。本專案任務沒有部署任何網站。

## 檔案與隱私

開啟本地檔案，或將檔案拖入套件。在支援的瀏覽器中使用 File System Access API；Firefox/Safari 則回退到檔案選擇和顯式下載。最近使用的文件、設定和還原快照存放在瀏覽器本地的 IndexedDB 中。瀏覽器儲存可能被清除或受到配額限制，因此請為重要文件保留下載副本。離線使用要求相關資源已提前載入並快取；首次開啟編輯器需要載入該編輯器的資源。

AI 金鑰預設僅存於記憶體中，也可由使用者明確選擇在本地記住。金鑰從不傳送到 GladOffice 伺服器。所選服務提供商會收到你提交的內容，並可能收取 API 使用費用。瀏覽器或服務提供商的 CORS 策略可能使部分自訂端點無法使用。不要在不可信的託管環境中暴露你的金鑰。

## 驗證與限制

這是仍在進行的移植，不代表已實現完整的瀏覽器功能對等。請閱讀 docs/perf.md、packages/platform/VERIFY.md、apps/web/README.md 以及各編輯器的 Web README，瞭解測量結果和明確不支援的原生功能。最終交接報告區分通過、失敗和未執行的檢查。現有原生原始碼和測試可能保留在強制執行的瀏覽器構建依賴圖之外，用於對照；Electron、原生 CLI、更新服務和企業版程式碼都不是 Web 依賴。

    bun run check:web
    bun run test:e2e:web

測試機器必須安裝 Playwright 支援的瀏覽器及 Linux 系統依賴。在執行三瀏覽器測試套件前，執行 `bunx playwright install --with-deps chromium firefox webkit`。不要將缺少瀏覽器視為測試通過。

## 許可證

GladOffice 的程式碼（包括源自上游的程式碼）採用 Apache-2.0（LICENSE），修改過的上游檔案帶有標記。範本（`packages/templates`）採用 MIT；圖片和音樂庫中的樂譜採用 CC0-1.0；僅在網站上出現的文字採用 CC BY-SA 4.0，供複製的提示詞采用 CC0-1.0。第三方字型、庫和納入倉庫的程式碼保留各自的版權和許可證。靜態發行包隨附 NOTICE.md 和生成的第三方宣告。企業版 `ee/` 目錄已移除。法律歸屬宣告和準確的上游來源均予以保留，即使其中提及原始專案名稱。
