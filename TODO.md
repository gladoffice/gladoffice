<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

更新：2026-10-08。云端阶段（Dot）交接后，已在本机 Ubuntu 完成剩余的构建、验证和修复。

目标与完整需求见 [`handoff/snapshot/USER-SPEC.md`](handoff/snapshot/USER-SPEC.md)：
把 GenOffice（Electron 办公套件）改成纯静态 Web 应用 GladOffice（https://gladoffice.org/），
六个编辑器 + 标签式 shell、文件只在浏览器、BYOK AI、Rust XLSX → WASM Worker，
无后端、无登录、无遥测。**禁止部署。**

## 当前状态

- 分支：
  - `main` = `82219990`：云端冻结的源码，没有改动。
  - `local/handoff-import`：导入交接资料。
  - `local/ubuntu-completion`：本机验证和修复，所有新工作都在这里。
- 9 个 `web-*` 功能分支都已完全合入 main。
- 上游历史和 tag 完整保留。远端 `origin` = gladoffice/gladoffice，`upstream` = genspark-ai/genoffice。
- **从未推送、从未部署。**
- `dist/`（git 忽略）是本机最终构建的产物 `742c7c9f0e7a90dd`。
- 本机验证的证据和说明：[`handoff/evidence/ubuntu-local-20261008/`](handoff/evidence/ubuntu-local-20261008/README.md)。

## 已完成（本机，`local/ubuntu-completion`）

- [x] 完整 `npm run build`（Rust/WASM + Web）、`check:web`、`typecheck:all` 通过；`lint` 0 错误（13 条已有警告）；`licenses`、`check:theme-colors`、`check:skill-version` 通过。
- [x] CI（`web.yml`）在单元测试和 E2E 之前先生成 Sheets fixture。CLI 测试和新增的 E2E 都依赖它，之前 CI 里缺这一步。
- [x] 单元测试 30 个包全部通过（16,530 通过、43 跳过）。云端失败的 CLI/Shell（Unix socket）和 html2docx（Chromium）在本机都过了。
- [x] 生产 E2E：Chromium、Firefox、WebKit 各 44/44；之后新增的刷新恢复用例也在三个引擎上单独跑过。
- [x] 新增 E2E 覆盖：
  - 12 个上游 OOXML fixture 原样往返。
  - 编辑后未改动的 ZIP 成员逐字节保留。
  - 六个编辑器在手机宽度下正常显示。
  - 四个编辑器预取后首次离线新建。
  - DOCX 打开后保持干净，未修改时关闭不提示保存。
  - 编辑后刷新页面，未保存内容能恢复，关闭时仍会询问保存。
- [x] 各包浏览器测试三引擎通过：platform、ai-web、docs、xlsx-wasm、PDF 往返。
- [x] Lighthouse desktop（本机）：性能、无障碍、最佳实践、SEO 均 100（浅色、深色）。
- [x] 修复的产品问题：
  - 离线刷新白屏。
  - Safari 预取失效。
  - 预取清单和 SW 预缓存引用了不存在的文件。
  - 漏预取 Worker 脚本。
  - 字体缺失导致 Sheets 打不开。
  - DOCX 打开即标"未保存"。
  - 首页对比度、ARIA 和 `robots.txt`。
  - 详见证据目录的 README。
- [x] XLSX WASM 在本机新二进制上补测（结果见 `PERF.md` 末尾一节）。

## 已完成：界面与多语言（2026-10-08）

- [x] 文件类型图标改回 GenOffice 风格的深色方块（Lucide 图形，只内嵌用到的几个，ISC 许可随包发布）。
- [x] 首页去掉 Home 标签，字号加大；页头放 GladOffice 横版标志、语言、主题（太阳/月亮两档，首访跟随系统）、AI 设置、GitHub 链接。
- [x] 六个编辑器都有同一个 File 菜单（Open / Save / Save As，快捷键按平台显示）；去掉了 shell 的文档工具栏。
- [x] 未配置 AI 密钥时，所有 AI 界面都隐藏，只保留右上角的 AI 设置按钮。
- [x] 标语：Free Office directly in your browser, no account, no tracking. / Open-source, local, optional AI with your own key.
- [x] 多语言（21 种）：
  - 首次访问跟随浏览器语言；在页头语言菜单中选择后存进 localStorage，并重新加载页面生效。
  - 语言会传给全部六个编辑器。编辑器自带的上游词典原本就有 21 种语言。
  - shell 和 AI 设置面板新增了 21 种语言的翻译。只有英文打进首屏包，其他语言按需加载，首屏 JS 为 19.6 KiB Brotli。
  - 阿拉伯语和希伯来语从右到左排版。
  - 有未保存的文件时切换语言，只弹一次确认框；重新加载后，未保存的内容会恢复。（修复：重新加载前会先写入恢复副本和标签页会话；之前新建的文档在重新加载后会丢失标签页。）
  - 三个浏览器引擎的 E2E 全部通过。

## 待办：多语言收尾

- [ ] 翻译由 Opus 一次写成，没有母语者审校，尤其是 ar、he、hi、th。
- [ ] 阿拉伯语、希伯来语句子里嵌入的拉丁文件名，若含数字或标点，可能出现双向文本错位。可以在 `format()` 里给参数加 U+2068/U+2069 隔离符。
- [ ] 部分错误消息仍是英文，偶尔才会出现：
  - 编辑器 Web 适配层抛出的错误，例如"某功能浏览器不支持"，约 77 处。
  - AI 客户端的网络错误（`packages/ai-web/src/client.ts`）。
  - 平台层的文件错误。
- [ ] Docs 的"查找/替换"功能区分组在 macOS 上被上游隐藏（`apps/docs/src/renderer/components/Ribbon.tsx` 里的 `!IS_MAC`）。Web 版的 Mac 用户因此看不到功能区里的查找入口。

## 以后再做（已评估，暂缓）

- [ ] 合并 GladOffice PDF、Artboard、SVG Editor：用户已决定暂不合并。
- [ ] 完整 PWA：现在有 Service Worker 离线缓存，但还没有 manifest，也没有"一次下载全部编辑器"。
- [ ] 其他格式：xls、ods、csv 会被明确拒绝；odt、odp、rtf、doc、ppt 不支持。
- [ ] 部署：Cloudflare Pages 免费版可以托管。构建命令 `npm run build:web`，输出目录 `dist/`，`_headers` 已在产物里。**仍禁止部署，等你决定。**

## 待办：需要你自己做或决定

- [ ] **原生 File System Access 文件选择器**：需要真人在 Chrome 或 Edge 里点一遍，Playwright 无法驱动系统文件对话框。步骤：
  1. `npm run preview -w @gladoffice/web`
  2. 打开 http://127.0.0.1:4173
  3. 点"Open file"选一个 DOCX，确认弹出的是系统对话框。
  4. 编辑后按 Save，确认是原地保存（不触发下载），再用 Word 打开检查。
  5. 试一次 Save as，再试一次取消 Save as。
  6. 刷新后从最近文件重新打开，确认会请求重新授权。
- [ ] **真实 BYOK 服务商 CORS**（Anthropic / OpenAI / Gemini / 自定义端点）：需要真实 API 密钥，会产生费用，从未实网验证。
- [ ] **推送**：拿到 gladoffice/gladoffice 的推送权限后再推。推送前先确认要推哪些分支和 tag。
- [ ] **分支整理**：
  - 是否把 `local/ubuntu-completion` 合回 `main`？它包含导入分支。
  - 是否删除已合并的 9 个 `web-*` 分支？
- [ ] **推送前的两项 CI 检查**（本机已实测）：
  - `format:check -- --base main` 会对 `handoff/` 下 28 个文件报格式问题。这些证据文件必须逐字节保持原样（哈希记在各自的 MANIFEST），不能用 prettier 改写。
  - `check:english-comments` 要求被跟踪的 `.md` 里不能有中文。会报错的有：`TODO.md`、`handoff/` 下的中文交接文档、本机证据 README。
  - 二选一：
    - 把 `handoff/` 加进 `.prettierignore`、加进 `tools/check-english-comments.mjs` 的排除列表，并把 `TODO.md` 改成英文。这两个文件都是上游文件，改动要按许可规则登记。
    - 不把 `handoff/` 和 `TODO.md` 推到公开仓库。
- [ ] **`.nvmrc`** 还写着 22，实际验证用的是 Node 24。是否改成 24？
- [ ] **`.handoff-archive/`** 里的原始 5 个分片（约 100 MB）与仓库内容重复，确认不需要后可以删除。

## 已知小问题与限制（不阻塞）

- WebKit 系统库：Playwright WebKit 需要 `libmanette-0.2-0`。本机是解压到 `~/.local/share/gladoffice-sysdeps` 并配合 `LD_LIBRARY_PATH` 用的，没有改系统。也可以直接 `sudo apt-get install libmanette-0.2-0`。
- Playwright WebKit 无法模拟离线导航（工具本身的限制），所以 Safari 的离线行为没有自动化覆盖。离线逻辑由 Chromium 和 Firefox 覆盖。
- 首次离线打开 Sheets 时，排版断字用的 `en-gb` 语言模式文件取不到，会产生一个未处理的 Promise rejection。断字会回退，编辑器正常工作。
- 机器负载高时，个别 CPU 密集的单元测试可能偶尔超过 20 秒，例如 docx-engine 的 2000 层嵌套表格用例；单独重跑能过。
- 本机 Rust 是 1.94，云端是 1.99，编出的 WASM 二进制不同。如果要复现云端测过的那个二进制，先 `rustup update stable`。
- Lighthouse 和测速都是本机回环地址上测的，不代表公网加载速度。

## 按设计未实现（取舍，不算 bug，但对外需如实说明）

详见 `DECISIONS.md`、[`handoff/DOCS-EDITORS.md`](handoff/DOCS-EDITORS.md)、[`handoff/SHEETS-SLIDES.md`](handoff/SHEETS-SLIDES.md)。

- 去掉了 OS OCR、自动更新、desktop CLI、原生菜单、多窗口、整机 SQLite 索引。
- PDF：不支持原有内容改写、真正不可逆的涂黑、PDF 转 Office、原生字体子集化；加密 PDF 只读。
- Slides 用 Canvas/FontFace 代替原生 HarfBuzz，视觉一致性和换行还需要更大的 corpus 来验证。
- 浏览器版 XLSX 限制：压缩文件 128 MiB、单项解压 64 MiB、总解压 256 MiB。
- AI 密钥默认只放内存，用户明确选择后才存 IndexedDB（不加密）。

## 目录说明

| 路径                                      | 内容                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------- |
| `handoff/evidence/ubuntu-local-20261008/` | **本机验证结果和修复清单**（先读这里）                               |
| `handoff/LOCAL-CODEX-HANDOFF.zh.md`       | 云端主交接文档：工具链、命令、云端验收矩阵（历史）                   |
| `handoff/PROMPT-FOR-LOCAL-CODEX.zh.md`    | 云端写给本机 agent 的续作提示（已执行完）                            |
| `handoff/evidence/`                       | 云端的精选测试日志和回执                                             |
| `handoff/snapshot/`                       | 原快照的 `USER-SPEC.md`、`STATUS.md`、`manifest.json`、`refs.txt` 等 |
| `handoff/package/`                        | 交付包的回执、校验和与恢复脚本                                       |
| `dist/`                                   | 本机最终构建产物（git 忽略）                                         |
| `.handoff-archive/`                       | 原始交付分片（git 忽略，经 `.git/info/exclude`）                     |

另：`STATUS.md` 里提到的 "KR derive"（616 字形 / 22 批）是另一项独立任务，与 GladOffice 无关。
