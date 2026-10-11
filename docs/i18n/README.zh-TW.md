<!-- SPDX-License-Identifier: Apache-2.0; Modified by GladOffice: browser adaptation and branding. -->

# GladOffice

一套以本機使用為優先的瀏覽器辦公套件，適用於文件、試算表、簡報、PDF、Markdown 和 HTML。首頁直接開啟工作介面。不需要帳號、應用程式伺服器、廣告或分析服務。AI 為選用功能，使用你提供的金鑰直接連線至你選擇的服務供應商。

以 Mainfunc, Inc. 的 GenOffice 為基礎，採用 Apache-2.0 授權。原始歷史透過 `upstream` 遠端儲存庫保留；確切的基準版本請見 UPSTREAM.md。

## 在 Ubuntu 上建置

使用 Node 22.12+（建議 24）、Bun 1.4+、Rust 穩定版、wasm32 目標平台及 wasm-bindgen-cli 0.2.114：

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

靜態網站輸出至 `dist/`。請透過 HTTP 伺服器提供存取；以檔案方式開啟 index.html 無法提供所需的模組與 service worker API。正式環境需要 HTTPS。快取、MIME 類型及標頭設定請見 apps/web/STATIC-HOSTING.md。本專案任務並未部署任何網站。

## 檔案與隱私

開啟本機檔案，或將檔案拖入套件。在支援的瀏覽器中使用 File System Access API；Firefox/Safari 則改用檔案選取及明確下載。最近使用的文件、設定及復原快照儲存在瀏覽器本機的 IndexedDB 中。瀏覽器儲存空間可能被清除或受到配額限制，因此請為重要文件保留下載副本。離線使用需要相關資源已事先載入並快取；首次開啟編輯器需要載入該編輯器的資源。

AI 金鑰預設僅存於記憶體中，也可由使用者明確選擇在本機記住。金鑰絕不會傳送至 GladOffice 伺服器。所選供應商會收到你提交的內容，並可能收取 API 使用費。瀏覽器或供應商的 CORS 政策可能使部分自訂端點無法使用。不要在不可信任的主機上暴露你的金鑰。

## 驗證與限制

這是仍在進行的移植，並不代表已實現完整的瀏覽器功能對等。請閱讀 docs/perf.md、packages/platform/VERIFY.md、apps/web/README.md 及各編輯器的 Web README，了解測量結果及明確不支援的原生功能。最終交接報告區分通過、失敗及未執行的檢查。現有原生原始碼及測試可能保留在強制執行的瀏覽器建置相依圖之外，供比對使用；Electron、原生 CLI、更新服務及企業版程式碼均非 Web 相依項目。

    bun run check:web
    bun run test:e2e:web

測試機器必須安裝 Playwright 支援的瀏覽器及 Linux 系統相依套件。在執行三瀏覽器測試套件前，執行 `bunx playwright install --with-deps chromium firefox webkit`。不要將缺少瀏覽器視為測試通過。

## 授權

源自上游的程式碼仍採用 Apache-2.0（LICENSE-APACHE），修改過的上游檔案帶有標記。GladOffice 新增的原創程式碼採用 Apache-2.0（LICENSE-APACHE）。第三方字型、函式庫及納入儲存庫的程式碼保留各自的著作權及授權。靜態發行套件隨附 NOTICE 及產生的第三方聲明。企業版 `ee/` 目錄已移除。法律歸屬聲明及確切的上游來源均予以保留，即使其中提及原始專案名稱。
