<!-- SPDX-License-Identifier: Apache-2.0 -->
# GladOffice TODO

更新：2026-10-08。云端阶段（Dot）已停止开发并交接；本仓库由交接包
`gladoffice-final-handoff-20261008T005458Z.zip`（5 个分片）导入。

目标与完整需求见 [`handoff/snapshot/USER-SPEC.md`](handoff/snapshot/USER-SPEC.md)：
把 GenOffice（Electron 办公套件）改成纯静态 Web 应用 GladOffice（https://gladoffice.org/），
六个编辑器 + 标签式 shell、文件只在浏览器、BYOK AI、Rust XLSX → WASM Worker，
无后端、无登录、无遥测。**禁止部署。**

## 当前状态

- 源码冻结在 `main` = `822199906ce42578f1379dea6d72d7116a1169b4`，工作区干净。
- 9 个功能分支（`web-shell`、`web-platform`、`web-wasm`、`web-docs`、`web-sheets`、
  `web-pdf`、`web-notices`、`web-test-fixes`、`web-acceptance-fixes`）都已完全合入 main（ahead 0），可删可留。
- 上游基线 `2490e20db8a9e89feb95a6914211c9aad3b34a2b`，上游历史和 tag 完整保留；
  远端：`origin` = gladoffice/gladoffice，`upstream` = genspark-ai/genoffice。
- **从未推送、从未部署。** 云端环境没有 gladoffice/gladoffice 的推送权限。
- `dist/`（git 忽略）是已验证的生产产物 `cf7cba73e6263461`，对应 82219990。
  下次 `npm run build` 会覆盖它。
- 导入核验（2026-10-08 本地）：分片 → ZIP → 快照逐文件 SHA-256 全部通过；
  45 个 ref 与 `handoff/snapshot/refs.txt` 逐一一致；`git fsck --full --strict` 通过。

## 已通过（均对应 82219990，除非另注）

- `build:web` + graph gate，exit 0；初始 JS 13,512 B Brotli / 41,864 B raw（预算 150 KB）。
  - 注意：**完整** `npm run build`（Rust/WASM + Web）最近一次通过是在较早的 `e0df5947`，82219990 上没有重跑。
- 生产 Firefox E2E 16/16（0 skip / 0 flaky）。
- `typecheck:all` exit 0；`lint` 0 errors / 13 条上游已有 warning（不是零 warning）。
- `test:web:unit`：platform 33、AI 30、WASM 5、web 39 + notices。
- AI-search 181/181，AI-provider 400/400。
- Docs 完整包 3261 pass（运行期间 SHA 有漂移，已核对与 Docs 无关）。
- 最新产物的品牌/许可审计通过。
- XLSX WASM profile 已测量，选用 `speed`（1,087,643 B Brotli），数据见 `PERF.md`。

## 待办：本机验证（云端环境做不了的）

具体命令见 [`handoff/LOCAL-CODEX-HANDOFF.zh.md`](handoff/LOCAL-CODEX-HANDOFF.zh.md) 第 2、3 节。

- [ ] 装工具链：Node 24（`.nvmrc` 还写着 22，需决定是否改）、Rust stable + `wasm32-unknown-unknown`、`wasm-bindgen-cli 0.2.114`，`npm ci --ignore-scripts`。
- [ ] 在 82219990 上重跑完整 `npm run build`（Rust/WASM + Web），留日志和退出码。
- [ ] 先生成 Sheets fixture：`cd apps/sheets && node --import tsx scripts/generate-fixtures.ts`。
- [ ] `npm run test:all` 从未完整全绿，需要跑出一次全量结果。已知剩余失败：
  - [ ] CLI 3 项 + desktop Shell 1 项：Unix socket `EPERM`（云端环境问题，本机应能跑）。
  - [ ] CLI 完整套件只跑过一次（418 pass / 5 fail / 2 skip），其中缺 fixture 的 2 项只做过针对性重跑 18/18，需要完整重跑。
  - [ ] html2docx：Chromium 启动失败导致 2 个 suite hook 挂掉（39 pass / 69 skip）。
- [ ] Playwright E2E 补 Chromium 和 WebKit（`npm run test:e2e:web -- --project=chromium|webkit`），以及 platform、docs、xlsx-wasm、pdf 的浏览器测试的三引擎版本。
- [ ] Lighthouse desktop ≥ 95；首页交互 < 1 s；FCP 前无 WASM 请求；主线程不编译 WASM（`tools/check-web-performance.mjs`）。
- [ ] 原生 File System Access 选择器（open / save in place）手动验证，Chrome/Edge。
- [ ] 六个编辑器在三引擎上完整 create/edit/save/reopen；真实上游 DOCX/XLSX/PPTX fixture 的 no-op 字节一致和编辑后保真。
- [ ] 移动端基本布局不崩。
- [ ] 离线：区分 Home 预取是否完成、WASM/字体是否已缓存，验证首次离线行为。
- [ ] 真实 BYOK provider 的 CORS（Anthropic / OpenAI / Gemini / 自定义端点）从未实网验证，需要真实密钥，须用户授权。
- [ ] CJK 字体按需加载在最终 dist 中的实际请求和换行表现。

## 待办：需要用户决定或处理

- [ ] 获取 gladoffice/gladoffice 的推送权限后再推送（推送前先确认要推哪些分支和 tag）。
- [ ] 是否删除已合并的 9 个 `web-*` 分支。
- [ ] 本地导入分支 `local/handoff-import` 是否合并回 main。合并/推送前注意：CI 的
  `format:check` 会对改动文件跑 prettier，而 `handoff/` 证据必须保持原字节（哈希记在
  `handoff/evidence/MANIFEST.json`）。需要把 `handoff/` 加进 `.prettierignore`（上游文件，
  改动要按许可规则登记），或者不把 `handoff/` 推到公开仓库。`handoff/` 下的 `*.log` 是用
  `git add -f` 加入的（上游 `.gitignore` 忽略 `*.log`）。
- [ ] `.handoff-archive/` 里的原始 5 个分片（约 100 MB）与仓库内容重复，确认不再需要后可删除。

## 按设计未实现（取舍，不算 bug，但对外需如实说明）

详见 `DECISIONS.md`、[`handoff/DOCS-EDITORS.md`](handoff/DOCS-EDITORS.md)、[`handoff/SHEETS-SLIDES.md`](handoff/SHEETS-SLIDES.md)。

- 去掉 OS OCR、自动更新、desktop CLI、原生菜单、多窗口、整机 SQLite 索引。
- PDF：原有内容改写、真正不可逆涂黑、PDF-to-Office、原生字体子集化不在浏览器版；加密 PDF 只读。
- Slides 用 Canvas/FontFace 代替 native HarfBuzz，视觉一致性和换行需要 corpus 验证。
- 浏览器 XLSX 限制：压缩文件 128 MiB、单项解压 64 MiB、总解压 256 MiB。
- AI 密钥默认只放内存，用户明确选择后才存 IndexedDB（不加密）。

## 目录说明

| 路径 | 内容 |
|---|---|
| `handoff/LOCAL-CODEX-HANDOFF.zh.md` | 主交接文档：工具链、构建、验证命令、验收矩阵、取舍 |
| `handoff/PROMPT-FOR-LOCAL-CODEX.zh.md` | 给本机 agent 的续作提示，可直接交给它 |
| `handoff/evidence/` | 精选测试日志和回执；先读 `CURRENT-EVIDENCE-SUMMARY.zh.md` |
| `handoff/snapshot/` | 原快照的 `USER-SPEC.md`、`STATUS.md`（开发时间线）、`manifest.json`、`refs.txt`、凭据扫描、打包脚本与日志 |
| `handoff/package/` | 交付包的回执、校验和与恢复脚本（`verify.py`） |
| `handoff/restore/` | 恢复脚本副本及其自测 |
| `dist/` | 已验证生产产物 cf7cba73e6263461（git 忽略） |
| `.handoff-archive/` | 原始交付分片（git 忽略，经 `.git/info/exclude`） |

另：`STATUS.md` 里提到的 “KR derive”（616 字形 / 22 批）是另一项独立任务，与 GladOffice 无关。
