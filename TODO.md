<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO（阶段台账）

更新：2026-10-09。正在做"换壳保芯"重构，工作分支是 `next`。改造前的状态打了 tag `legacy-web-v0`（React 版 Web 外壳，三引擎 E2E 全绿）。

- 规格见 [`docs/spec/`](docs/spec/README.md)，所有 agent 都要遵守的规则见 [`AGENTS.md`](AGENTS.md)。
- 本文件记录每个阶段的状态和下一步。接手的 agent 先读这里，再读 `docs/spec/README.md`。
- **禁止 push，禁止部署。**

## 阶段台账

| 阶段 | 内容                                                                              | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | 规格、AGENTS.md、删除 Electron、Genspark 云服务和死代码；构建和 E2E 保持全绿      | 已完成                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 1    | Svelte 5 外壳；Docs、Sheets、Slides 和旧 PDF 原样挂入；现有 E2E 移植后全绿        | 已完成                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2    | Code & Text（CodeMirror 6）取代 Markdown 和 HTML 编辑器                           | 已完成                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3    | gladoffice-pdf 取代 PDF 编辑器，加入 GenOffice 的浏览器内格式转换，界面补齐 21 种语言 | 已完成                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4    | Design（artboard）接入；首页模板库；自托管字体；AI 模板接口                   | 已完成（File 菜单、导出、AI 待做）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5    | Web & App 设计类别和 HTML 导出                                                    | 已完成（首页卡片、HTML 压缩包、AI 语义化代码）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 6    | Docs 界面用 Svelte 重写；抽出 `packages/docs-core`                                | 6a docs-core 已抽出；6b 未做                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 7    | Sheets 外层界面改用 Svelte                                                        | 已完成（部分浮动面板仍为 React）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 8    | 新 Slides：画布、富文本、PPTX 导入导出、兼容模式                                  | 8a 富文本、8b 第 1 步（幻灯片布局、备注、演讲者视图）、第 2 步（PPTX 导出：文本、图片、形状、线条、组合）、第 4 步（PPTX 导入，含进入动画）和第 5 步（打开 .pptx：新 Slides 或兼容模式、顶部提示条、保存回 .pptx 首次先选位置）已完成；第 3 步（导出链接、进入动画、切换效果）、schema 3（文本框垂直对齐、隐藏幻灯片）已完成；形状自带路径 `ShapeElement.path`（PowerPoint 预设形状与自由形状精确导入，不再触发兼容模式）已完成；段落级对齐、间距、列表层级已完成；导入真实 pptx 的语料扫描（`CORPUS_DIRS`）23 份 776 页无崩溃，10 份需兼容模式（图表、媒体、动画等）；图片拉伸（`ImageElement.stretch`）已完成；剩：上下标、运行级链接、更多切换效果、图表编辑；由 Claude 负责 |
| 9    | 应用内 agent 面板；CLI/MCP 去掉云服务和 Electron                                  | 9a CLI/MCP 已完成；9b 应用内 agent 面板未做                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 10   | Tauri 打包（nsis、dmg、deb）；Linux/macOS/Windows CI                              | 进行中（deb 已打；CI 未跑）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 功能标准（2026-10-10，用户决定）

对标微软 Office：功能尽量都要，做不完先记成待办；只有实在、绝对做不到或完全没必要的才砍（写明理由）。可以精简的是验证负担，不是功能。

- 验证：不再要求每项功能都配专门的行为测试；三引擎全量和 21 语言布局矩阵只在里程碑（6b 收口、发布前）跑；每次合入 `next` 前跑全仓 lint、类型检查、相关单测和相关 Chromium E2E。分支少开，已合入的及时清理；TODO 只记结论。
- 6b Docs：功能全部保留；旧 React 代码删除是清理，可放到后面。
- Slides：新 Slides 完全取代 GenOffice Slides（见下条）。兼容模式最终删除，所以它的 12 个桥接方法停做（这些功能在新 Slides 里实现，不算砍）。
- PDF 28 项缺口：全部实现。
- Sheets：38 项测试缺口可放宽；但文件格式和打印是功能，要做：打开/另存 xlsm（宏原样保留）、xls、ods、csv/tsv，导出 CSV、PDF，打印，插入屏幕截图——由 Claude 做（Codex 忙 6b）。唯一去掉的是旧云账号登录 AI（云服务已按决定移除）。
- **文件格式**（用户决定，同日；详见 `docs/spec/architecture.md` 的 File formats 和 `docs/HANDOVER.md` §4.11），分层做：
  1. 同一家族直接用现有引擎：docm/dotx/dotm、pptm/ppsx/potx、xlsm/xltx，加 Docs 的 txt/md/html、Sheets 的 csv/tsv。
  2. 轻量的单格式转换器：xls/xlsb/ods 用 Sheets 引擎里现成的 calamine（数值、公式、日期格式，样式会丢）——**已完成**（连同 xlsm、csv、tsv，2026-10-10）；rtf 用 rtf.js 转 HTML 再进 `html2docx`。
  3. 浏览器内的 LibreOffice（WebAssembly，自托管、按需下载）负责 doc、ppt 和高保真的 odt/odp/ods（以及带样式的 xls/ods）。实测只做转换的完整版（npm `@matbee/libreoffice-converter`）：程序 140.6 MB/brotli 37.4 MB，数据 95.1 MB/brotli 17.4 MB，合计约 55 MB。单个格式拆不出来（格式过滤器依赖整个应用核心），但可以按应用编译（只含 Writer / Impress / Calc）并精简数据文件。**正在试编只含 Writer 的版本**：`~/build/lo-wasm/`（进度看 `progress.log`）。
  4. 导出：所有编辑器导出 PDF（文字保持为文字），Sheets 打印，Slides 导出图片。以后：bento（.bento.html）。
  - 原版 GenOffice 只有桌面版 Sheets 能打开 xls/csv/tsv，从不支持 doc、ppt、ODF、rtf。
- **新 Slides 完全取代 GenOffice Slides**：待做清单见 `docs/spec/parity/slides-replacement.md`（139 项：34 完成、31 部分、74 待做，PowerPoint 都有，一项不砍）。先做 P1：以原文件为底的保存、可编辑表格、图表、视频音频；语料扫描不再需要兼容模式且用户同意后删除 `apps/slides`。

## 下一步（2026-10-10）

- **Claude：** ① LibreOffice Writer 精简版已编成并在浏览器实测（`tools/lo-wasm/`）：裁掉字体等后下载约 28 MB（brotli），启动加转换 1.3–2.5 秒；33 份文件 docx→doc→docx 全部成功、段落/表格/图片全在、文字 30 份完全一致；doc/odt/rtf→docx 可用；需要跨源隔离。Impress、Calc 版编译中，之后接入应用（懒加载 worker），见 §4.11；② 新 Slides 的 P1：~~以原文件为底保存 pptx~~（已完成：未改动的幻灯片和元素逐字节保留，语料 23 份无改动保存零差异；大文件保存要几秒，之后移到 Web Worker，并用 Codex 的 `background` 保存选项推迟自动保存）→ ~~可编辑表格~~（已完成：插入、单元格富文本、行列增删、合并拆分、填充、边框、垂直对齐、拖动边线调列宽行高、右键菜单；表格样式（6 种）、标题行、镶边行、从右到左；导入导出为真正的 PowerPoint 表格；PowerPoint 其余样式和首列/末列/汇总行选项待做）→ ~~可编辑图表~~（已完成：8 种类型、堆积/百分比、编辑数据、图表元素、配色，导入导出为真正的 PowerPoint 图表；语料里 9 个图表可编辑，组合图、次坐标轴、三维图仍为图片，待做）→ ~~视频音频~~（已完成：插入、就地播放、循环、放映时自动播放、音量、用当前帧作海报；嵌入的 mp4/webm/mp3 等导入导出为真正的 PowerPoint 媒体；循环和自动播放尚未写进 PowerPoint 的计时，媒体动画待做）；③ Sheets：导出 CSV、打印和 PDF、插入屏幕截图；④ rtf；⑤ 新 Slides 的 P2、P3。
- **Claude 剩余清单（2026-10-10，用户要求全部做完；按顺序）：**
  - [x] 新 Slides P1：媒体播放/暂停/停止动画、三维柱形/三维饼图/组合图、单个数据点颜色（2026-10-10 完成）
  - [x] chartex 图表：漏斗图、旭日图、瀑布图、直方图、帕累托图、箱形图、树状图都能显示（图片，`packages/pptx-artboard/src/chartex.ts`）（2026-10-10）
  - [x] CSV/TSV 编辑器选择（Sheets ↔ Code & Text）和 Code & Text 的 CSV 表格预览
  - [x] 同类格式：pptm/ppsx（保存仍为原类型、保留宏）、potx/xltx/xltm（作为新文档打开）
  - [ ] Sheets 导出 PDF 改为真文字（现在是图片）
  - [ ] LibreOffice：Writer 版裁剪 ICU（含字符集表）后约 24.4 MB（brotli，35 份结果和裁剪前一致）；Impress、Calc 版已编译并实测（ppt/odp/xls/ods 往返都正确）；继续：Impress/Calc 同样裁剪、去掉 JS↔UNO 绑定、试按需加载；转换器接入应用（doc/ppt/xls/odt/odp/ods/rtf 打开时转换；二进制放哪里需要用户定）
  - [ ] .pptx 保存移到 Worker；大文件自动保存放后台
  - [ ] 新 Slides 和 Design 的 AI 钩子（配合 Codex 9b）
  - [x] 新 Slides P2 完成一批（2026-10-10）：打印和 ⌘P（经外壳转发）、设置背景格式（图片拉伸/平铺/透明度、隐藏背景图形、重置、全部应用）、段落（缩进、按段落对齐、段前段后）、强调和退出动画与“添加动画”、放映的笔/激光笔/黑白屏、演讲者视图计时暂停/时钟/缩略图条、右键菜单（PowerPoint 顺序、另存为图片、文字菜单）、SmartArt 和 OLE 按后备图形导入、chartex 图表
  - [x] 幻灯片母版视图（150）：母版和版式作为页面编辑，关闭时把占位符、背景图形、背景传到幻灯片；pptx 母版/版式部件写回背景、移动、缩放、删除（2026-10-10）
  - [ ] 新 Slides 剩余 P2：母版继承仍是“展开 + 关闭时传播”，没有渲染时链接（243）；右键菜单余项（编辑顶点、设为默认形状、大小和位置、设置格式）（229）；“导出为 PDF”保持图片，带真文字的 PDF 走“打印 › 另存为 PDF”（36，原因见规范）
  - [x] 新 Slides P3：批注（90、145）：批注窗格（列表、⌘Enter 发布、删除、计数）、元素和幻灯片右键菜单“新建批注”、画布标记、PowerPoint 经典批注读写（2026-10-10）
  - [ ] 新 Slides P3（剩 39 项未完成），见 `docs/spec/parity/slides-replacement.md`
  - [x] 用户已决定（2026-10-10）：首要目标是网页版（静态、无后端、无账号、免费）；桌面版近期不做，以后做时继续用同一份 WASM，只在本机装了 LibreOffice 时用它转换（见 `docs/HANDOVER.md` §4.12）
  - [ ] 兼容模式退役：用户决定（2026-10-10）等新 Slides 覆盖语料里仍需兼容模式的文稿后再删 `apps/slides`；剩余各项做完后重扫语料，再请用户确认
  - [ ] 新 Slides 剩余项并行（2026-10-10 起）：Opus 子代理 `slides-text`（文字和格式：200、201、192、189、190、188、187、210、92、185、104、70）和 `slides-show`（放映、动画、视图、右键菜单、插入：121、229、233、232、153、128、89、96、85、203、99、109）各用独立工作树；Claude 做画布交互（82、84、175、176、178、179、83、101–103）；pptx 读写的单元可测项（48、243、209、245）写成任务清单交给 Dot
  - [ ] 手机窄屏（用户要求 2026-10-10，后半段做）：所有界面在 390×844 下可用。现状：外壳首页有窄屏 E2E（`shell.spec.ts`、`layout.spec.ts`）；Design/新 Slides 有手机布局（底部标签加面板抽屉），但 2026-10 新加的表格、图表、媒体、版式、幻灯片浏览、打印等对话框和工具栏没有在窄屏下测过；Sheets、Code & Text 未系统检查；Docs 和 PDF 归 Codex（见下方 Codex ⑥）；兼容模式 Slides 要退役，不做窄屏。Claude 负责外壳、新 Slides、Design、Web & App、Sheets、Code & Text。做法：每个编辑器加一条 390×844 的 E2E（打开、主要工具栏可达、对话框不超出屏幕、无横向滚动），逐个修
  - [ ] 需要你在本机 Safari（macOS）手动验证：Sheets「插入 › 屏幕截图」。本机 Linux 的 Playwright WebKit 播放不了 MediaStream（`video.play()` 一直不返回），对应 E2E 在 WebKit 下跳过（`e2e/web/sheets-output.spec.ts`）。步骤：打开任意表格 → 插入 › 屏幕截图 → 选一个窗口 → 状态栏显示“Picture inserted”，图片出现在活动单元格
- **Codex：** ① 6b Docs 收口（Chromium 全绿；三引擎和 21 语言只跑一次）；② PDF 28 项全部实现；③ 9b 应用内 AI；④ 阶段 10（导出统一走 `context.exportFile`、CI 配置）；⑤ 6b 之后接 Docs 的格式入口（docm/dotx、txt/md/html，转换器就绪后接 doc/odt/rtf）。⑥ 手机窄屏（用户要求 2026-10-10，后半段做）：Docs 和 PDF 的界面在 390×844 下可用，各加一条窄屏 E2E；Docs 在 6b 新界面上做，不改旧界面。Slides 兼容模式的桥接停做。
- **Codex 提给 Claude 的需求（2026-10-10）：** New PDF 入口（PDF-030）已完成；`@gladoffice/ui` 无 React 子路径已完成（`@gladoffice/ui/svelte/{Dropdown,MenuSelect,EditableMenuSelect,ColorPicker,ColorDropdown}.svelte`、`svelte/menu`、`popover-dismiss`、`wheel-zoom`、`symbol-fonts`、`color-palette`、`shape-library`；见 `docs/spec/architecture.md`。Docs 字体框用 `EditableMenuSelect commitOn="enter"`：失焦丢弃草稿但不关列表，Enter/Escape 不阻止冒泡，用 `onDone` 把焦点还给编辑器；颜色控件需传 `themeColors`/`standardColors`；`menu-select*`、`color-tool*` 的样式目前只在 Sheets，Docs 需自带）；Docs 打开和另存 `.md` 的路由与编辑器选择入口外壳侧已完成：Codex 合并 6b 时在 `apps/web/src/file-kind.ts` 的 `markdownEditors` 里加上 `'docs'`，`e2e/web/shell-markdown.spec.ts` 的切换测试就会启用（现在跳过）。
- **用户：** 装 deb 手测原地保存；建 GitHub 仓库后跑 CI；审批前先看 `docs/spec/parity/slides-replacement.md`。

## 功能对照（2026-10-09 审计）

原版（GenOffice、gladoffice-pdf、artboard）每项用户可见功能的对照见 [`docs/spec/parity/`](docs/spec/parity/README.md)。规则：原有功能默认保留；确实没必要的可以去掉，但必须在表里写明理由；每个功能尽量有测试，修复或重写时一并补测试。

- [ ] 回归，优先修复（README「Fix first」）：
  - [x] Design：生成多尺寸副本、⌘K、File 菜单（Claude，已修，带测试）
  - [x] Design 导出改走外壳的平台保存（`files.export`，桌面版用原生对话框，不进最近文件）（Claude）
  - 其他孤岛（Sheets/Slides/PDF）的导出若仍直接下载，桌面版同样需要改走 `context.exportFile`（阶段 10，Codex）
  - Docs：比较文档；打印、导出 HTML、偏好设置、快捷键这几项缺入口；缩放快捷键（Codex，6b 时一并处理）
  - Slides 兼容模式：浏览器桥缺 12 个方法（Codex）。**注意**：主页“新建 Slides”和打开 .pptx 现在进入新 Slides；GenOffice Slides 只在兼容模式出现。E2E 里要测 GenOffice Slides，请用 `openInCompatibilityMode(page, path)`（`e2e/web/helpers.ts`），空白文稿用 `fixtures/blank/blank.pptx`
  - PDF：GenOffice 独有的 28 项（Codex）
  - [x] 离线：PWA 补 .oab 关联、Design 离线预取、持久化存储申请（Claude，已修，带测试）
- [ ] 补测试：「present」但 Test=`none` 的功能（Docs 74、Sheets 38、Slides 33、PDF 17、外壳与设计 24、Code 5）
- [ ] 所有者审阅各表 `drop?` 项
- [x] Code & Text（Claude，带测试）：工具栏与状态栏、打印（Ctrl+P，浏览器里即导出 PDF）、
      KaTeX 公式和 Mermaid 图（首次用到才加载，自托管）、front matter 不再渲染
- [x] Code & Text：Markdown 导出 Word。CLI 的 `formats/markdown-docx.ts` 和无头 Tiptap 编辑器已移到
      新包 `packages/markdown-docx`（`@gladoffice/markdown-docx`），CLI 的 `formats/markdown.ts` 只保留 jsdom
      和本地图片读取（**Codex 注意**：以后改 Markdown→Word 请改新包）
- [ ] 行内公式导出为 Word 公式（目前保留 LaTeX 源码，块级公式已是 OMML）；WaveDrom
- [ ] Docs 打开/保存 .md（承接原 Markdown 编辑器的所见即所得编辑，6b 时考虑）

## 2026-10-09 修掉的真实 bug（都带回归测试）

- ⌘K 被外壳在捕获阶段抢走：Docs/Sheets 插入链接、Design 命令面板失效。现在编辑器优先。
- 编辑器 iframe 抢外壳焦点：Univer 选区更新约 150ms 后聚焦隐藏输入框，外壳菜单被关掉
  （之前"偶发失败"的 Sheets 语言测试的真正原因）。`apps/web/src/focus-guard.ts`。
- 刚重载后点「最近文件」：Home 列表里的文件是 Svelte `$state` 代理，postMessage 克隆失败，
  编辑器永远停在加载中（与会话恢复竞速，所以时有时无）。`createTab` 现在复制成普通对象。
- Sheets 窄窗口功能区溢出：组从右往左折叠成「组名 ▾」；AI 门控 CSS 曾把折叠组隐藏，快照更新曾关掉
  已打开的折叠组，都已修。
- 新建表格/演示文稿一打开就显示「未保存」。

## 本机环境注意

- `/tmp` 是带用户配额的 tmpfs（32G），其他项目的 Claude 临时目录占了 10G+，长时间 E2E 时
  Chromium 会因配额写失败。本项目 E2E 请设 `TMPDIR=~/.cache/gladoffice-e2e-tmp`。
- Sheets 单元测试里依赖 Rust sidecar 的 20 个测试，需要先编译 `apps/sheets/native/xlsx-engine`
  （工作树里没有二进制时会 ENOENT 失败，与代码改动无关）。

## 阶段 0 明细

- [x] 打 tag `legacy-web-v0`，建分支 `next`
- [x] `AGENTS.md`（`CLAUDE.md` 指向它），`docs/spec/*`
- [x] 删除 `apps/shell`、`packages/electron-utils`（仍在用的小工具先挪走）、`ai-search` 和 Genspark 云功能、各 app 的 `src/main` 和 `src/preload`、Electron 配置、`packaging/` 下的 Flatpak/Nix/Docker（分支 `phase0-delete-electron`）
  - `headless-export`（只留渲染端一半）和 `safe-external-url` 挪到 `@gladoffice/ui`；`remote-image`、`safe-remote-url`、`atomic-write` 和 Sheets 的 xlsx sidecar 客户端挪到 `packages/cli`
  - `project-store` 只保留类型（编辑器渲染端的 `env.d.ts` 还引用 `ProjectApi`）
- [x] 根 `package.json` 的脚本只列还存在的工作区
- [x] 门槛：`npm install`、`typecheck:all`、`build:web`、`check-web-build`（19.7 KiB）、lint、licenses、英文注释检查都通过，Chromium E2E 69/69
- [ ] `test:all`：除下面两处外全过。`apps/markdown` 和 `apps/html` 的 `ribbon-save-as` / `ribbon-source-mode` 共 5 个用例在 `next` 上本来就失败（提交 78590eb3 把另存为挪进了 File 菜单，测试没跟着改）；这两个编辑器会在阶段 2 被替换

## 接手须知（2026-10-09，转交 Codex Astra xhigh）

**完整交接文档在 [`docs/HANDOVER.md`](docs/HANDOVER.md)**（英文，写给接手的 agent）：现状、必须遵守的决定、本机环境、每个剩余阶段的分步计划和验收用例、合并前的验证流程。

截至 `next` 最新提交：

- 已合并：阶段 0、1、2、3、4（外壳集成）、5（Web & App）、6a、7、8a、8b 第 1、2、4 步、9a 和桌面版。
- 验证结果：Chromium E2E 80/80；单元测试 docs 3205、sheets 2992、artboard 253、CLI 424 全过。
- 首屏 JS 42.3 KiB；`dist` 共 7,727 个文件。

剩下的工作：

- 进行中：6b（Docs 的 Svelte 界面，Codex）、8b 第 3、5、6 步（新 Slides，Claude）、9b（应用内 AI 面板，Codex）。
- 10 待完成：重打 deb，跑 CI。
- 3 和 4 的遗留：PDF 编辑文字和涂黑的验收用例；Design 的 File 菜单、导出、AI 接口；CLI 的富文本修正。

翻译规则：在 Codex 上用 **Sol 6.1 high**，在 Claude 上用 Sonnet 5.5 high。

### Codex 接手验证（2026-10-09，完成）

- [x] 确认 `next` 和干净工作区；按顺序阅读交接文档、规则和规格。
- [x] `npm install`、全量类型检查、lint（0 错误）、英文注释、主题颜色、许可证检查通过。
- [x] 修复根目录 OOXML 校验工具未声明 `@xmldom/xmldom` / `jszip` 的依赖；保留现有 JSZip 3.10.1。原先 5 个测试文件加载失败，修复后加载正常。
- [x] 本机补充 `xmllint`，实际执行 schema 校验：25 通过、1 个外部语料用例按原规则跳过。PPTX 的另 2 个超时文件单独重跑 18/18 通过。
- [x] 全量单元测试通过（失败文件修复/单独重跑）：Docs 3205、Sheets 2992 + Rust 220、Slides 1197、PDF 715、CLI 424、artboard 253；Web 单元测试 48，许可证生成测试 11。
- [x] 修正阶段 4 后过时的“五个编辑器”测试：精确检查六个编辑器，并覆盖 `.oab` 选择和路由。
- [x] `build:web` 和构建检查通过：首屏 42.3 KiB Brotli，各编辑器延迟加载，静态输出完整。
- [x] 4174 preview 三引擎全量 E2E：Chromium 80/80、Firefox 80/80、WebKit 80/80。
- [x] 修复并行 worktree 污染 lint：排除 `.claude/worktrees/`，固定当前 checkout 的 TypeScript 配置根目录；新增回归测试，先失败再通过。

### PDF 验收补齐（2026-10-09，验证中）

- [x] 从导入历史恢复 22 个浏览器用例，覆盖编辑/选词、脱敏、表单/脚本、签名/密码、CJK、页面布局、批注、批处理、测量、转换、打印、OCR、标签页、最近文件和实时语言切换；Chromium 专项 22/22。
- [x] 扁平化验收先失败，定位并修复自动字号缺失字体声明，以及 PDFium 注释矩形上下坐标次序错误；PDF 全套 716 项通过后，再补的字号修改和图章外观 2 项也通过。
- [x] 全量类型检查通过，lint 0 错误 / 11 个原有警告，英文注释、主题颜色、许可证检查通过。
- [ ] 完成扩展后的三引擎全量 102 个 E2E、全量单元测试和构建检查。
- [x] `apps/pdf` Prettier 单独提交：305 个文件，格式检查和全量类型检查通过；PDF 718 项全部通过（其中签名时间戳用例负载下超时，单独重跑该文件 3/3）；lint 0 错误 / 11 个原有警告，静态检查通过。

### CLI 修正（2026-10-09，功能完成，综合验收中）

- [x] `design setText` / `fillFields` 改用 artboard 文本助手；`design read` 暴露 `paragraphs`，新增 `setRichText`，同步 guide、MCP schema、README 和内置 skill。
- [x] 富文本回归先复现 7 个失败，修复后相关 11/11 通过；覆盖样式保留、跨 run 占位符、纯文本替换和整批原子校验。
- [x] `sheet apply` 重算保存后的全部公式缓存，包含跨表依赖、插入行和重命名后的坐标、公式改为常量，以及不支持公式的旧缓存清理；4 个回归先失败再通过，直接检查保存的 XML。
- [x] 没有改上游引擎；CLI 全套 434/434、类型检查、独立打包、打包后富文本 guide 冒烟通过。
- [ ] 与 PDF 阶段一起完成最终静态检查及扩展后的三浏览器全量验收。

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

## 阶段 7 明细（分支 `phase7-sheets-chrome`）

- [x] Sheets 的功能区（含图表设计上下文选项卡）、菜单、19 个对话框、状态栏、快速访问栏、Toast 改用 Svelte 5（`apps/sheets/src/chrome`）；Univer 和 iframe island 不变
- [x] 一个命令注册表 `src/chrome/commands.ts` 驱动功能区、菜单和快捷键；对话框命令由 chrome 处理，其余交给原有的 `ribbon-actions.ts`
- [x] `App.tsx` 保留为 React 控制器：每次渲染把快照发布到 Svelte store，AI 面板通过 portal 渲染进框架
- [x] 删除 React 版 ExcelShell、ribbon-icons、对应对话框、开发用 renderer 入口；浏览器版里只会提示“不可用”的“屏幕截图”入口一并删除
- [x] 新增 2 个界面字符串（数字格式、颜色选项），20 种语言由 Sonnet 子代理翻译，有键和占位符测试
- [ ] 仍为 React：AI 面板和选区提问（阶段 9b）、查找替换面板、监视窗口、切片器/日程表面板及其字段选择框、图表格式窗格和“选择数据”（它们仍用 React 版 `ColorDropdown` 和 `@gladoffice/ui` 的 `Dropdown`）
- [ ] Svelte 版 `ColorPicker`/`Dropdown`/`MenuSelect` 暂放在 `apps/sheets/src/chrome/controls`；阶段 6（Docs）需要时再移到 `packages/ui`
- [ ] `AiChatPanel` 仍从 `apps/docs` 引用 `GladOfficeMark`（原有的跨应用引用），阶段 9b 处理

## 阶段 6a 明细（分支 `phase-6a-docs-core`）

- [x] 新包 `@gladoffice/docs-core`（`packages/docs-core`，按子路径导入，如 `@gladoffice/docs-core/editor/convert`、`@gladoffice/docs-core/ai/ops`）：Tiptap schema 和扩展、DOCX 转换和保存、批注、修订、页眉页脚、域、页面设置、分页、AI 操作目录和执行器、docs 全部字符串表。194 个文件用 `git mv` 挪过来，历史可追
- [x] `i18n/locale.tsx` 拆开：核心 `locale.ts`（字符串表、模块级语言、`t`）在包里；React 的 `LocaleProvider`/`useI18n` 留在 `apps/docs`，并转出核心，保证只有一个模块级语言
- [x] 包里不许有 React：`tests/boundary.test.ts` 和 ESLint `no-restricted-imports` 双重检查；`@gladoffice/ui` 只能用无 React 的子路径（新增 `font-list`、`wordart-presets`、`shape-clip`）
- [x] CLI 不再用 `../../../../apps/docs/...` 相对路径；CLI 打包后不再含 React
- [ ] 留给 6b：`image-drop.ts`、`paste-actions.ts` 还依赖 React 功能区，留在 `apps/docs`；核心通过全局 `window.desktop`（`shared/ipc.ts`）访问宿主，Svelte 界面最好改成注入接口；只测核心的用例还在 `apps/docs/tests`

## 阶段 9a 明细（分支 `phase9a-cli`）

- [x] `packages/cli` 改名为 npm 包 `gladoffice`（bin `gladoffice`，Node 22+），不再需要 Electron 或桌面版：删掉 `open`、`selection`、`install-cli`、控制通道、"文件已在 GUI 打开"检查、无头导出（所以转 PDF、`create --type pdf`、`slides render`、Office 文档的 `render` 一律返回 `unsupported`），退出码 4 也去掉了
- [x] 打包：`build.mjs` 用 esbuild 打成 `dist/gladoffice.cjs`，旁边带 `pdfium.wasm`、表格引擎 wasm、技能文件、设计校验目录、许可证和 `THIRD-PARTY-LICENSES.txt`；运行时依赖只有 jsdom；`npm pack --dry-run` 通过
- [x] 表格改用 `packages/xlsx-wasm` 在进程内运行（和浏览器同一个引擎），不再依赖原生 sidecar；原 sidecar 客户端挪到 `apps/sheets/tests`
- [x] Markdown 转换不再引用 `apps/markdown`（阶段 2 会删掉它），改用 CLI 自带的无头 Tiptap 编辑器
- [x] 新增 `design read|apply|check|create`（.oab）和 `text read|apply`，以及对应的 MCP 工具和 `guide design|text`
- [x] 技能 `skills/gladoffice` 升到 3.0.0：读 → 改 → 检查 → 再读；README 重写
- [ ] 模板库（约 80 MB）没有放进 npm 包；`design create --template <id>` 只在仓库里能用，其他地方要给模板 JSON 路径
- [ ] 发布到 npm 需要你决定（包名 `gladoffice` 目前没人占）

## 阶段 4 明细（分支 `phase4-artboard`）

- [x] artboard 连同历史导入：`packages/artboard`（编辑器 + 模板库组件）、`packages/templates`；其余（web、Tauri、npm 安装器、CI、Biome、pnpm、knip）删除
- [x] `mountEditor` 按文件工作（`.oab`、模板 id、空白设计），语言和主题实时切换；样式只作用于 `.gladoffice-artboard`
- [x] 自托管字体：356 个字体族，2,930 个 woff2，230.5 MiB；字体选择器只列自托管字体
- [x] 界面 21 种语言（Sonnet 子代理翻译，未经母语者审校）
- [x] 外壳接入：首页模板条和模板库、打开模板、`.oab` 文件类型（作为 island 运行，所以多个设计标签互不影响）
- [ ] 导出仍走浏览器下载，没有经过 `@gladoffice/platform`
- [ ] 设计的 AI 接口（描述生成、改风格、填内容）

## 阶段 3 明细（分支 `phase3-pdf-gladoffice-pdf`）

- [x] `git subtree` 带历史导入 gladoffice-pdf 到 `apps/pdf`，删除 GenOffice PDF 编辑器
- [x] 改成 npm 工作区 `@gladoffice/pdf`；删掉 Tauri、桌面工具（LibreOffice、Ghostscript、veraPDF、NAPS2）、官网、CI、pnpm
- [x] `src/web/index.ts` 的 `mountEditor`：单文档、dirty/标题上报、`save()`、`setLang`、`setTheme`；文件菜单用 `@gladoffice/ui` 的 `FileMenu`
- [x] 浏览器内转 Word/Excel/PowerPoint（`pdf2docx`，在 worker 里，和查看器共用一个 PDFium WASM）
- [x] 字体和 21 种语言的 OCR 数据都从自己的域名提供；Rare Han 字体 gzip 后 17.9 MB（原 30.7 MB 超过 25 MiB 限制）
- [x] 界面 21 种语言（翻译由 Sonnet 子代理完成，键和占位符有单元测试）
- [x] 外壳在切换语言和主题时调用 `setLang`/`setTheme`（阶段 1 起实时切换）
- [ ] 验收用例补齐：编辑现有文字、涂黑（redaction）的端到端测试（转 docx/pptx/xlsx 已有）
- [ ] gladoffice-pdf 原有的 Playwright 用例（编辑、表单、签名、CJK 等）只移植了打开/批注/保存/转换，其余待移植到 `e2e/web`
- [ ] 转换时扫描页可接 tesseract OCR（现在扫描页保持图片）

## 基线数字

- 首屏 JS：42.0 KiB Brotli（含首页模板条的加载代码；`legacy-web-v0` 时为 19.6）。预算 150 KB。
- `dist`：7,727 个文件、450 MB（Cloudflare Pages 上限 2 万个文件、单文件 25 MiB）。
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
- 待查：本机 WebKit 上 `design.spec.ts` 的「semantic export opens the generated code in Code & Text」在 `next` 上也失败（2026-10-10，Claude 用干净的 `next` 构建复现），Chromium 和 Firefox 通过。
- 本机负载高时，个别 CPU 密集的单元测试偶尔超时，单独重跑能过。
- Lighthouse 和测速都是在本机回环地址上测的，不代表公网速度。

## 历史

`legacy-web-v0` 之前的工作（导入 Dot 的交接资料、Ubuntu 本机验证、React 版界面改进、21 种语言）见 `git log legacy-web-v0` 和 `handoff/evidence/ubuntu-local-20261008/README.md`。

## Dot PowerPoint adapter handoff (2026-10-10)

This standalone task uses `dot/base` at
`b41722ef78a882bb0f9b3e95d14ce741773ac188`; integration is `dot/slides-pptx`.
It does not apply earlier GladOffice deltas. See `STATUS.md` for exact validation and
branch heads. Remaining integration owned by the new Slides UI maintainer:

- Picture rendering: apply `recolorFilter(image.recolor)` with a unique SVG filter
  identifier and attach it to the rendered image. The adapter's effects round-trip;
  parity row 209 remains partial until renderer integration is verified.
- Embedded fonts: register returned `importPptx(...).fonts` with the self-hosted
  font-face lifecycle and correct family/bold/italic matching, then release resources
  when documents close. Decoded EOT/XOR/MTX faces alone do not prove rendering parity;
  row 48 remains partial. Unsupported font collections/EUDC merging and non-v3 MTX
  remain outside the decoder's supported subset; decompression has a 32 MiB limit.
- Existing product issue, not an environment failure: `.oab` `sanitizeTable` in
  `packages/artboard/src/export/oab.ts` discards uniform cell run formatting promoted
  to its temporary paragraph holder. Re-express sanitized runs against the table base
  or retain cleaned explicit run overrides. This file is outside the authorized task
  scope. The table-style suite records the exact expected failure separately from
  normal adapter acceptance; remove the expected-failure marker when the owner fixes
  the sanitizer and confirms the now-normal assertion passes.
- On the user's machine after integration: open representative recolored images,
  embedded-font decks, custom/built-in styled tables, and looping/autoplay audio/video
  in desktop PowerPoint. Compare rendering and playback with the source. Cloud checks
  exercise adapter behavior and actual OOXML schema validation, not desktop playback.

### Assigned adapter work completed

The six DOT-SLIDES-PPTX worker rows are implemented and independently reviewed on
`dot/slides-pptx`, including MTX, all 74 styles, multi-theme definition collisions,
retained table image resources, recoloring and loop/autoplay timing. Final integrated
validation: 215 normal PPTX passes plus the explicitly expected existing OAB failure;
355 artboard passes; both typechecks and scoped static checks pass. Exact commits,
new model metadata, restore commands and owner-side follow-ups are in STATUS.md.
No remaining package-test environment blocker is being deferred to the user.
