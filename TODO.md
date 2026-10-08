<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO（阶段台账）

更新：2026-10-08。正在做"换壳保芯"重构，工作分支是 `next`。改造前的状态打了 tag `legacy-web-v0`（React 版 Web 外壳，三引擎 E2E 全绿）。

- 规格见 [`docs/spec/`](docs/spec/README.md)，所有 agent 都要遵守的规则见 [`AGENTS.md`](AGENTS.md)。
- 本文件记录每个阶段的状态和下一步。接手的 agent 先读这里，再读 `docs/spec/README.md`。
- **禁止 push，禁止部署。**

## 阶段台账

| 阶段 | 内容                                                                              | 状态   |
| ---- | --------------------------------------------------------------------------------- | ------ |
| 0    | 规格、AGENTS.md、删除 Electron、Genspark 云服务和死代码；构建和 E2E 保持全绿      | 已完成 |
| 1    | Svelte 5 外壳；Docs、Sheets、Slides 和旧 PDF 原样挂入；现有 E2E 移植后全绿        | 已完成 |
| 2    | Code & Text（CodeMirror 6）取代 Markdown 和 HTML 编辑器                           | 未开始 |
| 3    | gladoffice-pdf 取代 PDF 编辑器，加入 GenOffice 的浏览器内格式转换，界面补齐 21 种语言 | 待合并 |
| 4    | Design（artboard）接入；首页模板库；自托管字体；AI 模板接口                   | 未开始 |
| 5    | Web & App 设计类别和 HTML 导出                                                    | 未开始 |
| 6    | Docs 界面用 Svelte 重写；抽出 `packages/docs-core`                                | 未开始 |
| 7    | Sheets 外层界面改用 Svelte                                                        | 未开始 |
| 8    | 新 Slides：画布、富文本、PPTX 导入导出、兼容模式                                  | 未开始 |
| 9    | 应用内 agent 面板；CLI/MCP 去掉云服务和 Electron                                  | 未开始 |
| 10   | Tauri 打包（nsis、dmg、deb）；Linux/macOS/Windows CI                              | 未开始 |

## 阶段 0 明细

- [x] 打 tag `legacy-web-v0`，建分支 `next`
- [x] `AGENTS.md`（`CLAUDE.md` 指向它），`docs/spec/*`
- [x] 删除 `apps/shell`、`packages/electron-utils`（仍在用的小工具先挪走）、`ai-search` 和 Genspark 云功能、各 app 的 `src/main` 和 `src/preload`、Electron 配置、`packaging/` 下的 Flatpak/Nix/Docker（分支 `phase0-delete-electron`）
  - `headless-export`（只留渲染端一半）和 `safe-external-url` 挪到 `@gladoffice/ui`；`remote-image`、`safe-remote-url`、`atomic-write` 和 Sheets 的 xlsx sidecar 客户端挪到 `packages/cli`
  - `project-store` 只保留类型（编辑器渲染端的 `env.d.ts` 还引用 `ProjectApi`）
- [x] 根 `package.json` 的脚本只列还存在的工作区
- [x] 门槛：`npm install`、`typecheck:all`、`build:web`、`check-web-build`（19.7 KiB）、lint、licenses、英文注释检查都通过，Chromium E2E 69/69
- [ ] `test:all`：除下面两处外全过。`apps/markdown` 和 `apps/html` 的 `ribbon-save-as` / `ribbon-source-mode` 共 5 个用例在 `next` 上本来就失败（提交 78590eb3 把另存为挪进了 File 菜单，测试没跟着改）；这两个编辑器会在阶段 2 被替换

## 接手须知（2026-10-08 晚，额度将尽时保存）

`next` = `ea60d14d`，已合并阶段 0、1、2、artboard 导入和桌面版。Chromium E2E 74/74。下一步按顺序做：

1. **合并阶段 3**：分支 `phase3-pdf-gladoffice-pdf`（worktree 在 `.claude/worktrees/agent-ada16599fc8993a9a`，已完成，715 个单元测试、Chromium E2E 71/71 都过了）。预计在 `package.json`、`package-lock.json`、`apps/web/vite.config.ts`、`TODO.md`、`e2e/web/i18n.spec.ts` 上有冲突；lock 用 `git checkout --theirs package-lock.json && npm install` 重新生成。合并后跑 build、`check-web-build`、Chromium E2E，再 `git worktree remove` 并删除分支。
2. **阶段 9a CLI/MCP**：子 agent 在 worktree 分支上做（`git worktree list` 可以看到）。若它没做完，从它的分支继续，规格见 `docs/spec/ai.md`。
3. **补翻译**（交给 Sonnet 5.5 high；在 Codex 上用 Sol 6.1 high）：
   - `apps/web/src/i18n/*.ts` 里标了 `// TODO(translate)` 的 4 个键：`label_code`、`action_code`、`description_code`、`untitled_code`；
   - `apps/code/src/strings.ts` 的 20 种语言（放到 `apps/code/src/i18n/<lang>.ts`）。
4. **阶段 4 外壳集成**：
   - Design 用 iframe island 运行，因为 artboard 的状态在模块级 store 里，同一个页面里只能挂一个；
   - 加 `design` 类型和 `.oab`（`EditorKind`、`mimeTypeForName`、`file-kind.ts`）；
   - initialize 消息带上模板 id；
   - 首页加 `TemplateStrip` 和 `TemplateGallery`（`@gladoffice/artboard/gallery`，按需加载）；
   - 把 "Six tools" 文案改成七类。
5. 然后做阶段 5（Web & App）、7（Sheets 界面）、6（Docs 界面，先抽出 `packages/docs-core`）、8（新 Slides）、9b（应用内 agent 面板），最后 10（重新打 deb；deb 的 `%F` 模板改了，还没重打）。

已知问题：

- WebKit 下 "docs: unsaved edits survive a reload" 偶尔失败；
- `apps/markdown` 保留着，因为 CLI 还用它的 Markdown 转换器（阶段 9 挪到包里后删除）。

## 阶段 1 结果

- 外壳改为 Svelte 5（runes）：`apps/web/src/App.svelte`、`components/`、`lib/*.svelte.ts`。旧的 `main.ts` 逻辑原样搬进 `lib/workspace.svelte.ts`。
- 语言菜单：鼠标悬停、点按或键盘都能打开；切换时实时生效、不刷新页面，打开的编辑器（包括 iframe 里的 React 编辑器）同时切换。
- Ctrl/⌘K 命令面板，在编辑器里按也能打开。
- 支持把编辑器直接挂在页面里（不用 iframe）：`page-editors.ts` 加 `mountInPage`，留给 Code & Text、Design 等 Svelte 编辑器用。
- 首屏 JS 从 19.6 增至 36.0 KiB Brotli（多了 Svelte 运行时），预算 150 KB。

## 阶段 10 进展（桌面版和 PWA）

- `apps/desktop`：Tauri 2 外壳，加载同一份静态构建。本机能打出 Linux `deb`；Windows `nsis` 和 macOS `dmg` 由 CI 打包。
- 原生文件读写：`packages/platform/src/tauri.ts` 把原生路径包装成和 File System Access 一样的文件句柄，所以桌面版也是原地保存，走的是同一套代码；路径存在 IndexedDB 里。
- 系统打开的文件（桌面文件关联、PWA 的 `file_handlers`）都通过 `platform.files.openHandles` 在标签页中打开。
- PWA：新增 `manifest.webmanifest` 和图标。桌面版不注册 Service Worker。
- CI：`.github/workflows/cross-platform.yml`，在 macOS 和 Windows 上跑单元测试和浏览器 E2E，在三个系统上打桌面包。仓库还没建，所以从没跑过。
- [ ] 需要你手动验证：安装 deb，双击一个 .docx 打开，编辑后保存，确认是原地保存。我这边没有虚拟显示器，又不想在你的桌面上弹窗，所以没有做。

## 阶段 4 明细（分支 `phase4-artboard`）

- [x] artboard 连同历史导入：`packages/artboard`（编辑器 + 模板库组件）、`packages/templates`；其余（web、Tauri、npm 安装器、CI、Biome、pnpm、knip）删除
- [x] `mountEditor` 按文件工作（`.oab`、模板 id、空白设计），语言和主题实时切换；样式只作用于 `.gladoffice-artboard`
- [x] 自托管字体：356 个字体族，2,930 个 woff2，230.5 MiB；字体选择器只列自托管字体
- [x] 界面 21 种语言（Sonnet 子代理翻译，未经母语者审校）
- [ ] 外壳接入：首页模板条和模板库、打开模板、`.oab` 文件类型、`check-web-build` 预算
- [ ] 同一时间只能挂载一个设计编辑器（store 是模块单例）；多个设计标签需要切换时保存并卸载
- [ ] 导出仍走浏览器下载，没有经过 `@gladoffice/platform`
- [ ] 设计的 AI 接口（描述生成、改风格、填内容）

## 阶段 3 明细（分支 `phase3-pdf-gladoffice-pdf`）

- [x] `git subtree` 带历史导入 gladoffice-pdf 到 `apps/pdf`，删除 GenOffice PDF 编辑器
- [x] 改成 npm 工作区 `@gladoffice/pdf`；删掉 Tauri、桌面工具（LibreOffice、Ghostscript、veraPDF、NAPS2）、官网、CI、pnpm
- [x] `src/web/index.ts` 的 `mountEditor`：单文档、dirty/标题上报、`save()`、`setLang`、`setTheme`；文件菜单用 `@gladoffice/ui` 的 `FileMenu`
- [x] 浏览器内转 Word/Excel/PowerPoint（`pdf2docx`，在 worker 里，和查看器共用一个 PDFium WASM）
- [x] 字体和 21 种语言的 OCR 数据都从自己的域名提供；Rare Han 字体 gzip 后 17.9 MB（原 30.7 MB 超过 25 MiB 限制）
- [x] 界面 21 种语言（翻译由 Sonnet 子代理完成，键和占位符有单元测试）
- [ ] 外壳实现 `setLang`/`setTheme` 调用（目前换语言会重新加载，主题走 `gladoffice-theme-changed`）
- [ ] 验收用例补齐：编辑现有文字、涂黑（redaction）的端到端测试（转 docx/pptx/xlsx 已有）
- [ ] gladoffice-pdf 原有的 Playwright 用例（编辑、表单、签名、CJK 等）只移植了打开/批注/保存/转换，其余待移植到 `e2e/web`
- [ ] 转换时扫描页可接 tesseract OCR（现在扫描页保持图片）

## 基线数字

- 首屏 JS：37.0 KiB Brotli（阶段 1 Svelte 外壳和 PWA；`legacy-web-v0` 时为 19.6）。预算 150 KB。
- E2E：69 个用例，三引擎全绿（`legacy-web-v0`）。

## 需要你自己做或决定的（不阻塞开发）

- [ ] 在 Chrome 或 Edge 里手动试一次原生文件选择器的原地保存（Playwright 驱动不了系统对话框）。
- [ ] 用真实 API key 测各 AI 服务商的跨域请求（会产生费用）。
- [ ] 建好 GitHub 仓库 gladoffice/gladoffice 之后再推送，同时第一次跑 macOS 和 Windows 的 CI。
- [ ] `.nvmrc` 还写着 22，本机用的是 Node 24。
- [ ] `.handoff-archive/` 里的原始分片（约 100 MB）确认不需要后可以删。
- [ ] 翻译都由模型完成，没有母语者审校。

## 已知限制

- Playwright WebKit 依赖 `libmanette`：本机是解压到 `~/.local/share/gladoffice-sysdeps` 后，用 `LD_LIBRARY_PATH` 指过去。
- Playwright WebKit 无法模拟离线导航，所以 Safari 的离线行为没有自动化覆盖。
- 本机负载高时，个别 CPU 密集的单元测试偶尔超时，单独重跑能过。
- Lighthouse 和测速都是在本机回环地址上测的，不代表公网速度。

## 历史

`legacy-web-v0` 之前的工作（导入 Dot 的交接资料、Ubuntu 本机验证、React 版界面改进、21 种语言）见 `git log legacy-web-v0` 和 `handoff/evidence/ubuntu-local-20261008/README.md`。
