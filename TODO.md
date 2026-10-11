<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO（阶段台账）

更新：2026-10-11。正在做"换壳保芯"重构，工作分支是 `next`。改造前的状态打了 tag `legacy-web-v0`（React 版 Web 外壳，三引擎 E2E 全绿）。

- 规格见 [`docs/spec/`](docs/spec/README.md)，所有 agent 都要遵守的规则见 [`AGENTS.md`](AGENTS.md)。
- 本文件记录每个阶段的状态和下一步。接手的 agent 先读这里，再读 `docs/spec/README.md`。
- **禁止 push，禁止部署。**

## Dot 成果整合与接管（2026-10-10，Claude）

- 原 Codex/Dot 剩余任务由 Claude 接管（`handoff/` 已于 2026-10-11 移出工作树，下列路径在标签 `archive/handoff` 中；交接说明见 `handoff/dot/CLAUDE-CONTINUE.zh.md`；Dot 导入核查见 `handoff/dot/LOCAL-IMPORT-AUDIT.zh.md`）。
- [x] 整合最新 `next`（`d036cf5d`）：以冻结基线 `20945267` 做三方补丁（分支 `claude/dot-integration`），1,676 个文件，25 个冲突逐个处理；19 份翻译 README 在 next 一侧只有表格对齐变化，保留 Dot 的新译文并格式化，没有新写翻译。整仓类型检查、lint（0 错误/10 项已有警告）、英文与主题检查通过；全量单元测试全部通过（docs 4,575、sheets 3,187、pdf 1,580、templates 6,836、ai-web 495、docs-core 464 等）；生产构建通过，首屏 JS 60.0 KiB Brotli；Chromium E2E 见下。
- [x] 真实实现缺口第一轮（已合入 `claude/dot-integration`，2026-10-10）：共享 AI 停靠面板与附件入口（Office/PDF/OCR 提取）、Docs writer 注入与草稿 Keep/Discard、Sheets 混合源/输出原子撤销（带校验的补偿）、AI 输出强保留与撤销、Code/Design/新 Slides 的 AI 接口（artboard 按需加载）、Docs 分页 PDF（`@gladoffice/pdf-text`：真实文字层、hb-subset 嵌字、链接）与逐页 PNG 导出、跨格式另存（Save as type 对话框）并接入真实 `@gladoffice/office-convert`（`available()` 探测，转换器未部署时 doc/odt/rtf 不出现）、清理旧 Docs React 根/Genspark 残留/无用依赖（-11,001 行）。
- [x] 文件格式 `.oab` 改名 `.gladoffice`（2026-10-11；从未发布，所以不读 `.oab`）：设计、演示、网站、应用共用一个扩展名，MIME `application/vnd.gladoffice+json`；按文件里的 `kind` 选编辑器，deck 在 Slides 打开，其余在 Design（`apps/web/src/file-kind.ts`，`docs/spec/editors.md`）。桌面关联、PWA、Linux MIME、CLI 与技能同步改名；内部 CSS 前缀 `oab-` 和 `oabPlayer` 不变。
  - 验证（合入 next 前）：`typecheck:all`、lint（0 错误/10 项已有警告）、英文与主题检查通过；`test:all` 除 3 个 artboard 测试在高负载下 5 s 超时外全部通过（单独重跑 432/432，`lazy.test.ts` 已改 30 s）；生产构建首屏 JS 64.9 KiB Brotli（多出约 5 KiB 是外壳侧 AI 通信模块，预算 150 KiB）；Chromium E2E 503 通过，3 个失败均已处理：页眉页脚单独重跑通过（负载），`docs-pdf-export` 关闭中导出被生产 service worker 预缓存绕过路由（测试修正后 4/4），`pdf-mobile` 手机可达性遍历 30–100 s（加 `test.slow()`，未改断言）。
- [x] 第二轮（2026-10-11 合入 next）：AI 停靠栏与旧 React AI 面板功能对齐后删除旧面板（Docs/Sheets 一键预设、选区带指令发送、Svelte Ask AI 弹层、继续/复制/引用跳转、AI 修订开关、AI 合并附件工作簿），旧面板专用词条/样式清理；Docs/PDF 窄屏；长列表（Docs 字体列表、PDF 缩略图）；转换进度保活；移植原 Codex Sheets 对齐修复与测试。验证：`typecheck:all`、lint（0 错误）、英文/主题检查、各包单测全绿（负载下超时的 Docs 3 项、pptx-engine 2 项单独重跑通过；Docs 4,595、Sheets 3,300）、构建首屏 65.8 KiB Brotli、Chromium E2E 537 通过，唯一失败为 `convert.spec` 在无转换器构建上探测 manifest 时把 SPA 回落的 HTML 当 JSON（测试已修，按预期跳过）。
- [x] 原 Codex 分支逐行核对（2026-10-10，用户要求「改动都 merge 进来不要丢」）：52 个 `codex/*` 分支按内容逐提交比对 Dot 最终树与整合分支——Docs/PDF 全部已整合（未命中的少量行是 Dot 后续改写或重排）；未整合的只有两组：① Sheets 对齐测试与 3 个修复（数据工具原子撤销、样式/合并历史、字体/边框历史保留公式）——正在移植（`claude/sheets-parity`）；② Slides 兼容模式浏览器桥接（打印、剪贴板、演示者、本地操作）——按此前「Slides 兼容桥停做」的决定不合入，原样保留在 `codex/slides-compat-bridge`、`codex/slides-compat-print`、`backup/codex-slides-compat-bridge-wip`。五个工作区里未提交/未跟踪的改动先存为 `backup/codex-*-wip` 分支（内容均已在整合分支，Sheets 图表对齐规格随 ① 移植），然后移除了全部 Codex worktree；分支都保留。
- [x] 长列表卡顿（用户反馈，经 a6 转达；分支 `claude/long-lists`）：已实测并修复——Docs 功能区字体菜单首开 4.8 s→≈0.1 s、Font 对话框字体列表首开 18 s→≈0.1 s（只给屏上的行预览字形，滚动停 150 ms 后才加载，离开的行回到界面字体）；PDF 320 页缩略图离开视口即释放画布（2x 下 75 屏后 186 个/61 MB→6 个/2 MB）。实测不慢、未改：Docs 样式库与样式窗格（300 个样式展开 35 ms）、Docs 无模板库、PDF 字体下拉（无字形预览，564 项开发版首开约 1 s）。Docs/PDF 没有逐个写 `@font-face` 的加载器，无需批量。已合入 next 并改用 `@gladoffice/ui/in-view`（给 `nearView` 加了可选 `root`，自己滚动的面板需要），本地副本已删除。外壳首页模板库：旧测量为 172 个活跃渲染、32k 节点、滚动 120–820 ms；artboard 的修复（卡片只在离屏幕 300 px 内时实时渲染，575e333e0）已在 next，2026-10-11 复测：滚动 25 屏后 192 张卡片只有 8 个活跃渲染、约 5.2k 节点，单步滚动最慢约 120 ms；新增守护测试 `the template gallery keeps live renders near the viewport`（卡片全部实时渲染时它会失败：384 个）。守护测试 `e2e/web/long-lists.spec.ts`。
- [x] 窄屏（a6 在 390×844 探测）：Docs 编辑框横向溢出、功能区标签与 Home 分组在屏幕外；PDF 功能区标签与工具在屏幕外——均已修，docs/pdf 已加进 `e2e/web/narrow.spec.ts` 的 EDITORS（320×640、390×844 两档）。另修：手机上外壳通知改为页眉下的横条（`z-index: auto`），不再盖住编辑器对话框和页眉菜单；手机/RTL 下语言菜单不出窗口；Sheets 高对话框在矮窗口内滚动。
- [x] 第三轮（2026-10-11 合入 next）：每个编辑器都经外壳导出（Code「导出为 Word」也走外壳）；PDF 28 项对齐在生产构建的浏览器里逐项验收（`e2e/web/pdf-acceptance-*.spec.ts`，矩阵见 `docs/spec/pdf-parity-plan.md`「Acceptance (2026-10-11)」），侧栏宽度重载后保留，新建 PDF 只走 `gladoffice-new-request` 一条路，无文字的标注不再出空白边注卡；4 类 PDF AI 工作流用模拟提供方跑通；Docs 接真实 LibreOffice 转换器三浏览器通过（doc/odt/rtf 另存与打开、打开进度在外壳加载层之上、可取消重试），转换器保留 Liberation Sans，连续导出 Word 不再变成符号；Firefox 首次点击选区（`press-selection.ts`）、恢复保存不丢编辑；WebKit：字体框立即还焦点（`focusDocumentNow`）、页眉菜单在手机通知条之上、首次安装 service worker 不再误报「有更新」；合入 next 的 `.gladoffice` 改名与 Dot 的 PPTX 工作。
  - 最终验证（整合分支 `52d3d3805`，含 next `f3252001f`）：`npm install`、`typecheck:all`、lint（0 错误/10 项已有 React 警告）、英文与主题检查通过；各包单测全部通过（Docs 4,603、Sheets 3,300、Slides 1,197、PDF 1,585、templates 6,836、docx-engine 1,662、pptx-engine 1,200、artboard 457、外壳 89+532+5+256 等，无失败）；生产构建首屏 JS 65.9 KiB Brotli（预算 150 KiB）；E2E：Chromium 全量 575 通过/10 跳过，Firefox Docs 里程碑 292 通过/9 跳过，WebKit Docs 里程碑 291 通过/10 跳过——跳过的都是需转换器的用例（无转换器构建按预期跳过）和 WebKit Linux 剪贴板不能带 HTML 的 1 项；带转换器的构建（`GLADOFFICE_CONVERT_DIR`）上 `convert.spec` + `docs-converter.spec` 三引擎单独跑：Chromium、Firefox、WebKit 各 10/10 通过。PWA 离线（`offline.spec.ts`）在 Chromium 全量内通过。
  - 桌面：node 脚本 57/57、cargo 19/19；deb 未在整合树上重打（用户决定桌面暂缓）。云端手机 32/32、Linux 实包 15/15 保留为有范围的历史证据。
- [ ] 需要用户决定或用户环境的事项：PDF 文字/图片编辑的撤销历史在保存后丢失（保存即重建文档；是否跨保存保留撤销需用户定）；真实 AI 提供方密钥下的实测；签名、GitHub 仓库与 CI、发布；转换器托管与 COOP/COEP 响应头、关于页里 LibreOffice 源码链接措辞；Safari（macOS/iOS）手动检查；deb 安装实测。已知限制：跨格式另存丢失撤销历史和 AI 对话；WebKit Linux 剪贴板不能带 HTML（测试跳过）；PDF 字体下拉开发版首开约 1 s。

## 阶段台账

| 阶段 | 内容                                                                              | 状态                                                                                         |
| ---- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 0    | 规格、AGENTS.md、删除 Electron、Genspark 云服务和死代码；构建和 E2E 保持全绿      | 已完成                                                                                       |
| 1    | Svelte 5 外壳；Docs、Sheets、Slides 和旧 PDF 原样挂入；现有 E2E 移植后全绿        | 已完成                                                                                       |
| 2    | Code & Text（CodeMirror 6）取代 Markdown 和 HTML 编辑器                           | 已完成                                                                                       |
| 3    | gladoffice-pdf 取代 PDF 编辑器，加入 GenOffice 的浏览器内格式转换，界面补齐 21 种语言 | 已完成；PDF 28 项在生产构建验收通过，4 类 AI 工作流（模拟提供方）通过；保存后撤销待用户决定  |
| 4    | Design（artboard）接入；首页模板库；自托管字体；AI 模板接口                   | 已接入；File 菜单、导出和 AI 接口（AgentSurface）已完成                                      |
| 5    | Web & App 设计类别和 HTML 导出                                                    | 已完成（首页卡片、HTML 压缩包、AI 语义化代码）                                               |
| 6    | Docs 界面用 Svelte 重写；抽出 `packages/docs-core`                                | 6a 已完成；6b 已完成（Docs 三引擎里程碑含 21 语言布局通过，旧 React AI 面板已删）            |
| 7    | Sheets 外层界面改用 Svelte                                                        | 已完成（部分浮动面板仍为 React）                                                             |
| 8    | 新 Slides：画布、富文本、PPTX 导入导出、兼容模式                                  | 已完成；兼容模式（`apps/slides`）2026-10-11 删除；由 Claude 负责                             |
| 9    | 应用内 agent 面板；CLI/MCP 去掉云服务和 Electron                                  | 9a CLI/MCP 已完成；9b 已接完：外壳 AI 停靠栏覆盖全部编辑器，附件、预设、撤销；需真实密钥实测 |
| 10   | Tauri 打包（nsis、dmg、deb）；Linux/macOS/Windows CI                              | 进行中（用户决定暂缓；deb 需在整合树上重打；CI 未跑）                                        |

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
- **新 Slides 完全取代 GenOffice Slides**（已完成）：清单见 `docs/spec/parity/slides-replacement.md`；2026-10-11 用户同意后删除了兼容模式（`apps/slides`）。

## 下一步（2026-10-10）

- **Claude：** ① LibreOffice Writer 精简版已编成并在浏览器实测（`tools/lo-wasm/`）：裁掉字体等后下载约 28 MB（brotli），启动加转换 1.3–2.5 秒；33 份文件 docx→doc→docx 全部成功、段落/表格/图片全在、文字 30 份完全一致；doc/odt/rtf→docx 可用；需要跨源隔离。Impress、Calc 版编译中，之后接入应用（懒加载 worker），见 §4.11；② 新 Slides 的 P1：~~以原文件为底保存 pptx~~（已完成：未改动的幻灯片和元素逐字节保留，语料 23 份无改动保存零差异；大文件保存要几秒，之后移到 Web Worker，并用 Codex 的 `background` 保存选项推迟自动保存）→ ~~可编辑表格~~（已完成：插入、单元格富文本、行列增删、合并拆分、填充、边框、垂直对齐、拖动边线调列宽行高、右键菜单；表格样式（6 种）、标题行、镶边行、从右到左；导入导出为真正的 PowerPoint 表格；PowerPoint 其余样式和首列/末列/汇总行选项待做）→ ~~可编辑图表~~（已完成：8 种类型、堆积/百分比、编辑数据、图表元素、配色，导入导出为真正的 PowerPoint 图表；语料里 9 个图表可编辑，组合图、次坐标轴、三维图仍为图片，待做）→ ~~视频音频~~（已完成：插入、就地播放、循环、放映时自动播放、音量、用当前帧作海报；嵌入的 mp4/webm/mp3 等导入导出为真正的 PowerPoint 媒体；循环和自动播放尚未写进 PowerPoint 的计时，媒体动画待做）；③ Sheets：导出 CSV、打印和 PDF、插入屏幕截图；④ rtf；⑤ 新 Slides 的 P2、P3。
- **Claude 剩余清单（2026-10-10，用户要求全部做完；按顺序）：**
  - [x] 新 Slides P1：媒体播放/暂停/停止动画、三维柱形/三维饼图/组合图、单个数据点颜色（2026-10-10 完成）
  - [x] chartex 图表：漏斗图、旭日图、瀑布图、直方图、帕累托图、箱形图、树状图都能显示（图片，`packages/pptx-artboard/src/chartex.ts`）（2026-10-10）
  - [x] CSV/TSV 编辑器选择（Sheets ↔ Code & Text）和 Code & Text 的 CSV 表格预览
  - [x] 同类格式：pptm/ppsx（保存仍为原类型、保留宏）、potx/xltx/xltm（作为新文档打开）
  - [x] Sheets 导出 PDF 改为真文字（2026-10-10，`@gladoffice/pdf-text`：隐藏文字层、hb-subset 子集化嵌入字体）
  - [ ] LibreOffice：Writer 版裁剪 ICU（含字符集表）后约 24.4 MB（brotli，35 份结果和裁剪前一致）；Impress、Calc 版已编译并实测（ppt/odp/xls/ods 往返都正确）；继续：Impress/Calc 同样裁剪、去掉 JS↔UNO 绑定、试按需加载；转换器接入应用（doc/ppt/xls/odt/odp/ods/rtf 打开时转换；二进制放哪里需要用户定）
  - [x] 转换器接口 `@gladoffice/office-convert`（2026-10-10）：`convert(bytes, from, to)`、`canConvert`、`ConverterUnavailableError`，按格式族选 Writer/Impress/Calc；Docs 那边（gladoffice-e7）照此接口接入。实际运行（worker、字体挂载）待下面两项决定后接
  - [x] 用户已决定（2026-10-10）：LibreOffice 的 WASM 拆成分片放 Pages（每片 < 25 MiB，按内容哈希命名，浏览器里拼回再编译）；整站开启跨源隔离（COOP same-origin + COEP require-corp）。见 `docs/HANDOVER.md` §4.13
  - [x] 整站 COOP/COEP（2026-10-10）：`_headers` 已加；编辑器改为接收外壳算好的实际主题（Firefox 隔离 frame 读不到系统深色模式）；`e2e/web/isolation.spec.ts`
  - [x] LibreOffice 转换器接入（2026-10-10）：`tools/lo-wasm/runtime`（隐藏 frame、wasm 分片拼回、每种格式一个转换脚本）、`package.mjs`（分片 < 24 MiB，目录带内容哈希，`convert/manifest.json`）、`patches/no-dynamic-execution.patch`（不用 eval，符合 CSP）、`@gladoffice/office-convert` 默认 frame 运行器；`GLADOFFICE_CONVERT_DIR` 时构建把它复制进 dist（不进离线预缓存）。三浏览器通过（`e2e/web/convert.spec.ts`）
  - [x] 转换器在 Firefox 里连续转换会内存不足（2026-10-10 修复）：原来每个文件开一个新的 LibreOffice（共享内存固定 1 GiB），Firefox 在框架移除后不释放，同一页面第 4 个文件就报 out of memory。现在每个模块每个页面只开一个 LibreOffice 反复使用（BroadcastChannel 传任务，文件按任务编号命名，存完关闭文档），出错、无响应、取消或空闲 10 分钟才换新的；同一 LibreOffice 第二个文件约 1 秒。三浏览器连续 10 次转换通过（`convert.spec.ts`）
  - [x] 转换器字体缺口（2026-10-11 修复）：数据文件裁剪后只剩 OpenSymbol，它成了 LibreOffice 的默认字体，第二次另存为 .doc 时文字字体被标成符号字体，再打开全是 `w:sym`。现在 `trim-data.mjs` 保留 Liberation Sans Regular（0.4 MB），三个模块重新打包；`a doc file edited and saved reopens with its text` 去掉 `test.fail`
  - [ ] 转换器余项：~~Impress、Calc 的 ICU 裁剪~~（`tools/lo-wasm/trim-icu.sh`）；~~部署流程~~（不在 CI 里编译：在构建机上编译、裁剪、打包，`convert/` 作为发布附件保存，部署构建时设 `GLADOFFICE_CONVERT_DIR`，见 HANDOVER §4.13）；~~MPL-2.0 源码说明~~（每个模块文件夹带 `SOURCE.txt` 和 `patches/`）。剩：发布时由用户确认关于页里 LibreOffice 源码链接的措辞
  - [x] .pptx 保存移到 Worker（`pptx/pptxSaver.ts`，没有 Worker 或 Worker 出错时在页面里保存）；后台自动保存在拖动或编辑文字时推迟（`capture-state.ts`）
  - [x] 新 Slides 和 Design 的 AI 钩子（配合 Codex 9b）: agent surfaces for Code & Text, Design and Slides, see `docs/spec/agent-editors.md`
  - [x] 新 Slides P2 完成一批（2026-10-10）：打印和 ⌘P（经外壳转发）、设置背景格式（图片拉伸/平铺/透明度、隐藏背景图形、重置、全部应用）、段落（缩进、按段落对齐、段前段后）、强调和退出动画与“添加动画”、放映的笔/激光笔/黑白屏、演讲者视图计时暂停/时钟/缩略图条、右键菜单（PowerPoint 顺序、另存为图片、文字菜单）、SmartArt 和 OLE 按后备图形导入、chartex 图表
  - [x] 幻灯片母版视图（150）：母版和版式作为页面编辑，关闭时把占位符、背景图形、背景传到幻灯片；pptx 母版/版式部件写回背景、移动、缩放、删除（2026-10-10）
  - [ ] 新 Slides 剩余 P2：母版继承仍是“展开 + 关闭时传播”，没有渲染时链接（243）；右键菜单余项（编辑顶点、设为默认形状、大小和位置、设置格式）（229）；~~“导出为 PDF”带真文字（36）~~（2026-10-10 完成：页面图片上加可选中、可搜索的文字层，Office 字体用度量兼容字体，中文用 Noto Sans SC；链接可点）
  - [x] 新 Slides P3：批注（90、145）：批注窗格（列表、⌘Enter 发布、删除、计数）、元素和幻灯片右键菜单“新建批注”、画布标记、PowerPoint 经典批注读写（2026-10-10）
  - [ ] 新 Slides 剩余（2026-10-10：139 行中 135 完成、2 项待做、2 项放弃）：48 嵌入字体、209 图片重新着色效果，交给 Dot；艺术字 Button、Button: Pour 变形已能绘制，语料里已没有需要兼容模式的文稿。见 `docs/spec/parity/slides-replacement.md`
  - [x] 用户已决定（2026-10-10）：首要目标是网页版（静态、无后端、无账号、免费）；桌面版近期不做，以后做时继续用同一份 WASM，只在本机装了 LibreOffice 时用它转换（见 `docs/HANDOVER.md` §4.12）
  - [x] GenOffice 遗留清理第一轮（2026-10-11）：删 `.github/CODEOWNERS`（GenOffice 作者、不存在的 `ee/`）；Issue 模板换成现在的编辑器列表、安全联系指向 SECURITY.md；Sheets 提示"重启 Electron 应用"改为"重新加载页面"（20 种语言由 Sonnet 子代理翻译）；删 gsk 云登录接口与 `LegacyCloudAccountStatus`、两条无用文字键（21 种语言）、无用的 `.legacyCloud-badge` 样式；注释和测试数据里的 LegacyCloud、GenOffice 问题链接、作者名换成中性写法；XLSX 引擎临时目录改名 `gladoffice-xlsx-*`；删 Electron 时代的 `apps/sheets/docs/architecture.md`、`interface.md` 和 `packages/platform/ELECTRON-CAPABILITIES.md`，重写 Sheets README。待定：AI 设置里为旧云服务保留的 `legacyCloud` 安全占位、Docs 的 `aidocs.*` 设置键名、`handoff/` 目录
  - [x] GenOffice 遗留清理第二轮（2026-10-11，用户决定）：删 AI 设置里的 `legacyCloud` 占位（标识、注册表项、空设置槽）、`gskToolsEnabled` / `cloudToolsEnabled` 和没人调用的媒体可用性判断；设置里不认识的服务商条目一律丢弃（规格 `docs/spec/ai-provider-retirement.md`）。Docs 的浏览器偏好键 `aidocs.*` 改为 `gladoffice-docs.*`，`window.__aidocs` 改为 `window.__gladofficeDocs`，不做迁移（从未发布）；`.docx` 文件里的 `aidocs` 媒体名属于 docx 引擎的文件格式，不改。删 `handoff/` 目录（674 个文件），原件在标签 `archive/handoff`
  - [x] Lint 与格式化提速（2026-10-11，用户决定）：暂不换 Biome（它不能检查和格式化 Svelte 模板，也不格式化 Markdown；我们有 286 个 Svelte、312 个 Markdown 文件，还用 react-hooks 规则）；改为打开缓存：`bun run lint` 首次约 37 秒、再次约 1.8 秒，格式检查本来只查改动过的文件，也加了缓存（缓存在 `node_modules/.cache`）。等 Biome 支持 Svelte 模板和 Markdown 后再评估
  - [x] 包管理器改为 Bun（2026-10-11，用户决定）：`bun.lock` 由原 `package-lock.json` 转换，1107 个包版本一一相同；根目录脚本改为 `bun run --filter`；CI 加 setup-bun（v2.2.0，按提交哈希固定）；桌面版构建命令、预检和许可证检查（改为遍历已安装的依赖）随之更新；面向用户的 `npx gladoffice` / `npm install -g gladoffice` 保留并补上 Bun 写法。删除 `package-lock.json` 和 `MODIFICATIONS.json`
  - [x] 兼容模式退役（2026-10-11）：重扫本机语料（23 个文稿、776 张幻灯片）全部能导入、没有一个需要兼容模式，不改动保存时幻灯片、版式、母版、主题部件不变（顺带修了一个表格文字颜色导致整份文稿打不开的问题）；用户同意后删除 `apps/slides`。Slides 打开任何 .pptx；暂不能编辑的对象显示为图片或占位、原样保存，并在导入提示条的“详细信息”里列出
  - [ ] 新 Slides 剩余项并行（2026-10-10 起）：Opus 子代理 `slides-text`（文字和格式：200、201、192、189、190、188、187、210、92、185、104、70）和 `slides-show`（放映、动画、视图、右键菜单、插入：121、229、233、232、153、128、89、96、85、203、99、109）各用独立工作树；Claude 做画布交互（82、84、175、176、178、179、83、101–103）；pptx 读写的单元可测项（48、243、209、245）写成任务清单交给 Dot
  - [ ] 手机窄屏（用户要求 2026-10-10，后半段做）：所有界面在 390×844 下可用。现状：外壳首页有窄屏 E2E（`shell.spec.ts`、`layout.spec.ts`）；Design/新 Slides 有手机布局（底部标签加面板抽屉），但 2026-10 新加的表格、图表、媒体、版式、幻灯片浏览、打印等对话框和工具栏没有在窄屏下测过；Sheets、Code & Text 未系统检查；Docs 和 PDF 归 Codex（见下方 Codex ⑥）；兼容模式 Slides 要退役，不做窄屏。Claude 负责外壳、新 Slides、Design、Web & App、Sheets、Code & Text。做法：每个编辑器加一条 390×844 的 E2E（打开、主要工具栏可达、对话框不超出屏幕、无横向滚动），逐个修
    - 进展（2026-10-10，Claude）：`e2e/web/narrow.spec.ts` 在 390×844 下检查 Sheets、Slides、Design、Web & App、Code & Text（页面不横向滚动；按钮在屏内或在可滑动的条里；文件菜单不出屏；手机底部面板标签不被截断）。已修：Sheets 的 body 去掉桌面时代的 720px 最小宽度、功能区标签行可滑动、表格区与状态栏可收窄；新 Slides/Design 的手机底部面板标签可滑动、不再重叠。Docs 和 PDF 的问题（功能区溢出）已告知 gladoffice-e7。待做：各编辑器的对话框（插入表格、图表、自定义放映、打印、导出等）在手机上的检查
  - [ ] 需要你在本机 Safari（macOS）手动验证：Sheets「插入 › 屏幕截图」。本机 Linux 的 Playwright WebKit 播放不了 MediaStream（`video.play()` 一直不返回），对应 E2E 在 WebKit 下跳过（`e2e/web/sheets-output.spec.ts`）。步骤：打开任意表格 → 插入 › 屏幕截图 → 选一个窗口 → 状态栏显示“Picture inserted”，图片出现在活动单元格
- **原 Codex 任务（2026-10-10 起由 Claude 接管，见文件顶部「Dot 成果整合与接管」）：** ① 6b Docs 收口（Chromium 全绿；三引擎和 21 语言只跑一次）；② PDF 28 项验收；③ 9b 应用内 AI 正式接入；④ 阶段 10（导出统一走 `context.exportFile`、CI 配置）；⑤ Docs 的格式入口（docm/dotx/dotm、txt/md/html 已完成，转换器就绪后接 doc/odt/rtf，跨格式另存）；⑥ Docs 和 PDF 手机窄屏（云端 32 项有范围验收已过）。Slides 兼容模式的桥接停做。
- **Codex 提给 Claude 的需求（2026-10-10）：** New PDF 入口（PDF-030）已完成；`@gladoffice/ui` 无 React 子路径已完成（`@gladoffice/ui/svelte/{Dropdown,MenuSelect,EditableMenuSelect,ColorPicker,ColorDropdown}.svelte`、`svelte/menu`、`popover-dismiss`、`wheel-zoom`、`symbol-fonts`、`color-palette`、`shape-library`；见 `docs/spec/architecture.md`。Docs 字体框用 `EditableMenuSelect commitOn="enter"`：失焦丢弃草稿但不关列表，Enter/Escape 不阻止冒泡，用 `onDone` 把焦点还给编辑器；颜色控件需传 `themeColors`/`standardColors`；`menu-select*`、`color-tool*` 的样式目前只在 Sheets，Docs 需自带）；Docs 打开和另存 `.md` 的路由与编辑器选择入口外壳侧已完成：Codex 合并 6b 时在 `apps/web/src/file-kind.ts` 的 `markdownEditors` 里加上 `'docs'`，`e2e/web/shell-markdown.spec.ts` 的切换测试就会启用（现在跳过）。
- **用户：** 装 deb 手测原地保存；建 GitHub 仓库后跑 CI；审批前先看 `docs/spec/parity/slides-replacement.md`。
- **需要你决定（PDF，2026-10-11）：** 保存后，保存前做的文字和图片编辑不能再撤销（页面、表单、批注、装饰和 AI 编辑可以；保存前撤销正常）。原因是 gladoffice-pdf 保存后会重新载入文件、文字/图片编辑的历史随之清空。要保留，需要决定它与「已签名文件保存必须逐字节不变」怎么取舍（例如：只对未签名文件保留历史，或保存后重放编辑）。详见 `docs/spec/pdf-parity-plan.md`「Acceptance (2026-10-11)」。

## 功能对照（2026-10-09 审计）

原版（GenOffice、gladoffice-pdf、artboard）每项用户可见功能的对照见 [`docs/spec/parity/`](docs/spec/parity/README.md)。规则：原有功能默认保留；确实没必要的可以去掉，但必须在表里写明理由；每个功能尽量有测试，修复或重写时一并补测试。

- [ ] 回归，优先修复（README「Fix first」）：
  - [x] Design：生成多尺寸副本、⌘K、File 菜单（Claude，已修，带测试）
  - [x] Design 导出改走外壳的平台保存（`files.export`，桌面版用原生对话框，不进最近文件）（Claude）
  - 其他孤岛（Sheets/Slides/PDF）的导出若仍直接下载，桌面版同样需要改走 `context.exportFile`（阶段 10，Codex）
  - [x] Docs：比较文档；打印、导出 HTML、偏好设置、快捷键入口；缩放快捷键（Codex，已补入口与测试，仍需随 Svelte 迁移保留）
  - Slides 兼容模式：12 个桥接方法停做，功能由新 Slides 实现（Claude）；兼容模式（GenOffice Slides）已于 2026-10-11 删除，`openInCompatibilityMode` 也随之删除
  - PDF：GenOffice 独有的 28 项（Codex）
  - [x] 离线：PWA 补 .gladoffice 关联、Design 离线预取、持久化存储申请（Claude，已修，带测试）
- [ ] 可选测试改进（不阻塞功能收口）：「present」但 Test=`none` 的功能（Docs 74、Sheets 38、Slides 33、PDF 17、外壳与设计 24、Code 5）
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
  - `project-store` 只保留类型（编辑器渲染端的 `env.d.ts` 还引用 `ProjectApi`）. Deleted on 2026-10-11: nothing read `window.projectApi`.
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

- 分工更新（2026-10-10）：Codex 先 6b Docs 收口，再 PDF 28 项、9b AI、阶段 10；6b 后接 Docs 格式入口。兼容 Slides 桥停做，LibreOffice、新 Slides、Sheets 格式和打印由 Claude 负责。
- 10 待完成：重打 deb，跑 CI。
- 3 和 4 的遗留：PDF/CLI 综合验收收尾；Design 的 File 菜单、导出、AI 接口。PDF 编辑文字/涂黑用例和 CLI 富文本/公式修正已落地。

翻译规则：在 Codex 上用 **Sol 6.1 high**，在 Claude 上用 Sonnet 5.5 high。

原 3/9（33%）是旧范围的整项验收记录；新决定撤销兼容桥、放宽测试补缺并新增格式工作，旧百分比不再作为当前进度口径。当前结论：接手验证、原定 PDF 验收、CLI 已完成；Docs 收口中，其余按「下一步」执行。

### Codex 接手验证（2026-10-09，完成）

- [x] 确认 `next` 和干净工作区；按顺序阅读交接文档、规则和规格。
- [x] `npm install`、全量类型检查、lint（0 错误）、英文注释、主题颜色、许可证检查通过。
- [x] 修复根目录 OOXML 校验工具未声明 `@xmldom/xmldom` / `jszip` 的依赖；保留现有 JSZip 3.10.1。原先 5 个测试文件加载失败，修复后加载正常。
- [x] 本机补充 `xmllint`，实际执行 schema 校验：25 通过、1 个外部语料用例按原规则跳过。PPTX 的另 2 个超时文件单独重跑 18/18 通过。
- [x] 全量单元测试通过（失败文件修复/单独重跑）：Docs 3205、Sheets 2992 + Rust 220、Slides 1197、PDF 715、CLI 424、artboard 253；Web 单元测试 48，许可证生成测试 11。
- [x] 修正阶段 4 后过时的“五个编辑器”测试：精确检查六个编辑器，并覆盖 `.gladoffice` 选择和路由。
- [x] `build:web` 和构建检查通过：首屏 42.3 KiB Brotli，各编辑器延迟加载，静态输出完整。
- [x] 4174 preview 三引擎全量 E2E：Chromium 80/80、Firefox 80/80、WebKit 80/80。
- [x] 修复并行 worktree 污染 lint：排除 `.claude/worktrees/`，固定当前 checkout 的 TypeScript 配置根目录；新增回归测试，先失败再通过。

### PDF 原定验收补齐（2026-10-09，完成；新增 parity 缺口另列）

- [x] 从导入历史恢复 22 个浏览器用例，覆盖编辑/选词、脱敏、表单/脚本、签名/密码、CJK、页面布局、批注、批处理、测量、转换、打印、OCR、标签页、最近文件和实时语言切换；Chromium 专项 22/22。
- [x] 扁平化验收先失败，定位并修复自动字号缺失字体声明，以及 PDFium 注释矩形上下坐标次序错误；PDF 全套 716 项通过后，再补的字号修改和图章外观 2 项也通过。
- [x] 全量类型检查通过，lint 0 错误 / 11 个原有警告，英文注释、主题颜色、许可证检查通过。
- [x] 修复 WebKit 的 HTML 转 PDF 沙箱回调阻塞、CJK 字体缓存重载丢失：可信渲染回调可运行，输入脚本仍由清洗和 CSP 禁止；字体改用注入的 IndexedDB 存储并校验 hash。PDF 720/720，WebKit 定向 3/3。
- [x] 合并后综合验收：Sheets 焦点回归已修复；108 项全量 Chromium、Firefox 各 108/108，WebKit 107/108 加 Design 单例复跑 1/1；全工作区单测、类型和静态检查通过，构建首屏 42.4 KiB Brotli。新增 28 项 PDF 功能缺口仍见后文 parity 台账。
- [x] `apps/pdf` Prettier 单独提交：305 个文件，格式检查和全量类型检查通过；PDF 718 项全部通过（其中签名时间戳用例负载下超时，单独重跑该文件 3/3）；lint 0 错误 / 11 个原有警告，静态检查通过。

### CLI 修正（2026-10-09，完成）

- [x] `design setText` / `fillFields` 改用 artboard 文本助手；`design read` 暴露 `paragraphs`，新增 `setRichText`，同步 guide、MCP schema、README 和内置 skill。
- [x] 富文本回归先复现 7 个失败，修复后相关 11/11 通过；覆盖样式保留、跨 run 占位符、纯文本替换和整批原子校验。
- [x] `sheet apply` 重算保存后的全部公式缓存，包含跨表依赖、插入行和重命名后的坐标、公式改为常量，以及不支持公式的旧缓存清理；4 个回归先失败再通过，直接检查保存的 XML。
- [x] 没有改上游引擎；CLI 全套 434/434、类型检查、独立打包、打包后富文本 guide 冒烟通过。
- [x] 与 PDF 一起完成合并后的综合验收：全工作区测试、类型、静态检查通过；Chromium/Firefox 108/108，WebKit 107/108 加单例复跑 1/1。

### 阶段 6b 收口（`codex/6b-docs-ui`）

- [x] 原生 Svelte 根组件、完整功能区/上下文页签、面板、对话框、菜单、打印及文档生命周期已接入；`docs-core` 无 React。旧 AI 界面已由外壳 AI 停靠栏取代并删除（`claude/dock-parity`）。
- [x] 比较、打印/HTML 导出/偏好设置/快捷键入口、编辑器缩放、Mac Editing、焦点/选区、粘贴/格式刷、保存取消及派生文档等回归已修复；现有断言保留。
- [x] 最近完整基线 `8e4e4e75`：Docs 4438/4438、构建和产物检查通过（45.2 KiB Brotli）；表格/视图、图片导出及形状文字浏览器用例通过。`3518014f` 手机段落对话框 fr/de/ru/ar 4/4 通过。
- [x] `a7a1d087` 修复左右环绕形状重开后被正文透明区域挡住点击：正式 Chromium 3/3，包含正常点击、左右保存重开、正文光标；相关 Docs 单测 113/113、文件路由 22/22，lint 和静态检查通过。
- [ ] 最终里程碑：`a7a1d087` 运行时代码的构建/产物检查（45.2 KiB Brotli）、全仓类型/lint/静态检查及 Chromium 362/362 已通过，含 Docs 语言/布局 87/87；Firefox/WebKit 在同一产物验收中。先前暂停中断的检查不计通过。
- [x] 旧 React 根组件清理（2026-10-10，`claude/cleanup`）：删除 `App.tsx`、备用 renderer 入口、55 个 React 适配组件和孤立 helper、`web/text-bridge.ts`，以及 `@tiptap/react` 等 5 个无人引用的依赖；不再为原 74 个 Test=none 项逐项补专门测试。
- [x] Docs/Sheets 旧 React AI 面板已删除（2026-10-10，`claude/dock-parity`）：一键预设（总结、润色、整理、F7 校对、批注/修订审阅、翻译、同义词、Sheets 检查/分析/翻译）、选区提问"立即发送"、原生 Svelte 选区提问弹窗、回复复制/继续/引用链接、"AI 编辑记为修订"开关都已在 AI 停靠栏实现；Docs 和 Sheets 的 AI 按钮都打开停靠栏。对照表见 `docs/spec/docs-legacy-ai-boundary.md`。新英文界面字符串（copyReply、copied、continue、incomplete、trackRevisions）需要 20 种语言翻译。
- [ ] 6b 后接 Docs 格式入口：docm/dotx/dotm、txt/md/html；转换器就绪后接 doc/odt/rtf。已有 Markdown 会话、转换和工具复用，不重写。
- [ ] 停止开发的成果保留：Slides 兼容桥分支 `codex/slides-compat-bridge`；Sheets 分支 `codex/sheets-parity-tests` 的 Goal Seek/Subtotal/分组及格式撤销修复可复用（截至 `8c782d80`，67 个工作簿用例通过），不继续覆盖率补齐。均未混入 Docs 产物。
- [ ] 最新 `next@ea3b7d20` 已带入 Claude 的六处 lint 修复、Sheets 格式支持及新功能标准；合并版验收待完成。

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
- [x] 编辑器导出统一走外壳（2026-10-11，`claude/exports`）：审计结果 Docs、Sheets、PDF、Design、新 Slides 已经走 `context.exportFile`；唯一违规的是 Code 的「导出为 Word」（编辑器里直接 `files.save`，进了最近文件），已改。Code 挂在外壳页面里，以前没有 `exportFile`，现在外壳给它同一个导出入口。`e2e/web/shell-exports.spec.ts` 每个编辑器一条：先在外壳的保存框取消（不写、不报错），再保存；编辑器框架自己不弹保存框、不下载，导出不进最近文件。规则写进 `docs/spec/shell.md`「Exports」。
  - 不算导出、保持不变：PDF「用其他应用编辑图片」需要一直持有文件句柄（仅 Chromium）；兼容模式 Slides 在浏览器里没有导出 PDF/图片（提示不可用，兼容模式不加新功能）。
- [x] 手机上外壳通知不再盖住编辑器对话框：≤650px 时通知是页头下方的一条（最多占四分之一高度，可滚动），编辑器框架让出位置。顺带修了 Sheets 对话框在手机上超出屏幕（420px 下限）。`narrow.spec.ts` 390 和 320 宽各一条。
- PWA：新增 `manifest.webmanifest` 和图标。桌面版不注册 Service Worker。
- CI：`.github/workflows/cross-platform.yml`，在 macOS 和 Windows 上跑单元测试和浏览器 E2E，在三个系统上打桌面包。仓库还没建，所以从没跑过。
- [ ] 需要你手动验证：安装 deb，双击一个 .docx 打开，编辑后保存，确认是原地保存。我这边没有虚拟显示器，又不想在你的桌面上弹窗，所以没有做。

## 阶段 7 明细（分支 `phase7-sheets-chrome`）

- [x] Sheets 的功能区（含图表设计上下文选项卡）、菜单、19 个对话框、状态栏、快速访问栏、Toast 改用 Svelte 5（`apps/sheets/src/chrome`）；Univer 和 iframe island 不变
- [x] 一个命令注册表 `src/chrome/commands.ts` 驱动功能区、菜单和快捷键；对话框命令由 chrome 处理，其余交给原有的 `ribbon-actions.ts`
- [x] `App.tsx` 保留为 React 控制器：每次渲染把快照发布到 Svelte store；旧 AI 面板已删除，AI 在外壳停靠栏
- [x] 删除 React 版 ExcelShell、ribbon-icons、对应对话框、开发用 renderer 入口；浏览器版里只会提示“不可用”的“屏幕截图”入口一并删除
- [x] 新增 2 个界面字符串（数字格式、颜色选项），20 种语言由 Sonnet 子代理翻译，有键和占位符测试
- [ ] 仍为 React：选区提问弹窗（经停靠栏发送）、查找替换面板、监视窗口、切片器/日程表面板及其字段选择框、图表格式窗格和“选择数据”（它们仍用 React 版 `ColorDropdown` 和 `@gladoffice/ui` 的 `Dropdown`）
- [ ] Svelte 版 `ColorPicker`/`Dropdown`/`MenuSelect` 暂放在 `apps/sheets/src/chrome/controls`；阶段 6（Docs）需要时再移到 `packages/ui`
- [x] `AiChatPanel` 及其图标副本已随旧面板删除（2026-10-10，`claude/dock-parity`）

## 阶段 6a 明细（分支 `phase-6a-docs-core`）

- [x] 新包 `@gladoffice/docs-core`（`packages/docs-core`，按子路径导入，如 `@gladoffice/docs-core/editor/convert`、`@gladoffice/docs-core/ai/ops`）：Tiptap schema 和扩展、DOCX 转换和保存、批注、修订、页眉页脚、域、页面设置、分页、AI 操作目录和执行器、docs 全部字符串表。194 个文件用 `git mv` 挪过来，历史可追
- [x] `i18n/locale.tsx` 拆开：核心 `locale.ts`（字符串表、模块级语言、`t`）在包里；React 的 `LocaleProvider`/`useI18n` 留在 `apps/docs`，并转出核心，保证只有一个模块级语言
- [x] 包里不许有 React：`tests/boundary.test.ts` 和 ESLint `no-restricted-imports` 双重检查；`@gladoffice/ui` 只能用无 React 的子路径（新增 `font-list`、`wordart-presets`、`shape-clip`）
- [x] CLI 不再用 `../../../../apps/docs/...` 相对路径；CLI 打包后不再含 React
- [x] 6b 分支抽出 `image-actions.ts`，并将 `image-drop.ts`、`paste-actions.ts` 移入核心；功能区、上下文菜单、Paste Special 和主编辑器复用同一实现，不再反向依赖 React 功能区。
- [ ] 留给 6b：只测核心的用例仍有部分在 `apps/docs/tests`。

## 阶段 9a 明细（分支 `phase9a-cli`）

- [x] `packages/cli` 改名为 npm 包 `gladoffice`（bin `gladoffice`，Node 22+），不再需要 Electron 或桌面版：删掉 `open`、`selection`、`install-cli`、控制通道、"文件已在 GUI 打开"检查、无头导出（所以转 PDF、`create --type pdf`、`slides render`、Office 文档的 `render` 一律返回 `unsupported`），退出码 4 也去掉了
- [x] 打包：`build.mjs` 用 esbuild 打成 `dist/gladoffice.cjs`，旁边带 `pdfium.wasm`、表格引擎 wasm、技能文件、设计校验目录、许可证和 `THIRD-PARTY-LICENSES.txt`；运行时依赖只有 jsdom；`npm pack --dry-run` 通过
- [x] 表格改用 `packages/xlsx-wasm` 在进程内运行（和浏览器同一个引擎），不再依赖原生 sidecar；原 sidecar 客户端挪到 `apps/sheets/tests`
- [x] Markdown 转换不再引用 `apps/markdown`（阶段 2 会删掉它），改用 CLI 自带的无头 Tiptap 编辑器
- [x] 新增 `design read|apply|check|create`（.gladoffice）和 `text read|apply`，以及对应的 MCP 工具和 `guide design|text`
- [x] 技能 `skills/gladoffice` 升到 3.0.0：读 → 改 → 检查 → 再读；README 重写
- [ ] 模板库（约 80 MB）没有放进 npm 包；`design create --template <id>` 只在仓库里能用，其他地方要给模板 JSON 路径
- [ ] 发布到 npm 需要你决定（包名 `gladoffice` 目前没人占）

## 阶段 4 明细（分支 `phase4-artboard`）

- [x] artboard 连同历史导入：`packages/artboard`（编辑器 + 模板库组件）、`packages/templates`；其余（web、Tauri、npm 安装器、CI、Biome、pnpm、knip）删除
- [x] `mountEditor` 按文件工作（`.gladoffice`、模板 id、空白设计），语言和主题实时切换；样式只作用于 `.gladoffice-artboard`
- [x] 自托管字体：356 个字体族，2,930 个 woff2，230.5 MiB；字体选择器只列自托管字体
- [x] 界面 21 种语言（Sonnet 子代理翻译，未经母语者审校）
- [x] 外壳接入：首页模板条和模板库、打开模板、`.gladoffice` 文件类型（作为 island 运行，所以多个设计标签互不影响）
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
- [x] 验收用例补齐：编辑现有文字、涂黑（redaction）的端到端测试通过。
- [x] gladoffice-pdf 原有的 Playwright 流程已移植为 `e2e/web` 的 22 个用例，详情见 Codex PDF 验收记录。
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

## 功能审计转入的任务（Codex，2026-10-09）

以下一次性从 `b22d0057` 的对照表转入。编号中的数字是审计原表行号；表本身不作为进度台账。实际功能缺口保留；Test=none 为可选测试工作，不再逐项作为收口门槛。未勾选表示尚未核对实现及测试，不表示最新代码一定仍缺失。

- [x] 在 `codex/6b-docs-ui` 执行 `git merge next`，合入 `b22d0057`（合并提交 `c54b53c1`）。
- [x] `b22d0057` 合并构建：WebKit 全量 104/104；Chromium 103/104，Sheets 抢焦点回归已定位并补失败用例。
- [x] 再次同步 `next` 的 `3d711eb1`：编辑器优先 Ctrl/⌘K、Design File 菜单/副本、离线补缺已合入，`TODO.md` 和 lock 自动合并无冲突。
- [x] 第三次同步 `next` 的 `7a0ed040`（合并提交 `d95382a7`）：保留双方 Sheets 验收项，npm install 成功；合并版构建及体积检查通过（42.4 KiB Brotli），Chromium 全量 126/126，Code 单测 28/28、Web 单测 54/54。浏览器测试已按新规则将 TMPDIR 放到 `~/.cache/gladoffice-e2e-tmp`。
- [x] 第四次同步 `next` 的 `f31fdd1d`：自动合并无冲突，npm install 成功；Markdown 共享包 3/3、Code 30/30、Web 54/54、CLI 434/434、artboard 274/274 及对应类型检查通过。新包图片测试的 MIME 推断错误已修正；根目录 test/test:all/typecheck/typecheck:all 已补入 `@gladoffice/markdown-docx`，避免提取后的模块漏检。合并版 Chromium 全量 141/141；随后新增 Markdown 图片转换测试在三引擎各 1/1，验证内嵌图片写入、远程图片保留替代文字且没有远程请求。构建/产物检查通过（43.0 KiB Brotli）；lint 0 错误 / 10 个既有警告，英文、主题、许可证及 E2E 类型检查通过。
- [x] 第五次同步 `next` 的 `fde1e5d6`：合入 Web & App、Design 平台导出和 21 语言布局检查；仅 TODO 冲突，双方已完成事项均保留，lock 自动合并且 npm install 成功。平台 42/42、外壳 55/55、artboard 278/278；新增 `files.export` 导致 Docs 的模拟平台缺项，补齐后相关 9/9，全仓类型检查分段通过。Chromium 全量 188/188；构建/产物检查通过（43.4 KiB Brotli）；lint 0 错误 / 10 个既有警告，英文、主题、许可证通过。交接文档同步了 Claude 完成的阶段 5 和 Design 导出状态。
- [ ] 第七次同步 `next` 的 `e2461f8a`：合入 Claude 的 Slides 画布布局、备注、演讲者视图及 PPTX 导入/导出核心；保留 Docs 已完成台账、Slides 兼容模式 parity 退役门槛，以及根检查中的 markdown-docx 和 pptx-artboard 两个包。冲突已解决，集成构建/产物检查通过（43.6 KiB Brotli），PPTX 转换包 14/14 及类型检查通过；修好 Go To 浏览器回归后跑 Chromium 全量。
- [x] Sheets 语言菜单回归：捕获到 Univer 异步初始化/选区更新抢回 iframe 焦点；仅在当前编辑器窗口已有焦点时允许程序性回焦，不改外壳菜单及样式。单测 2/2，浏览器回归先失败后通过，返回单元格后输入值 42 也验证成功。
- [x] 第二次同步后的全量类型检查、英文/主题/许可证检查通过，lint 0 错误 / 11 个原有警告；Docs 比较与 Sheets 焦点定向 Chromium 2/2。
- [x] 第二次同步的新构建及体积检查通过（42.4 KiB Brotli），Chromium、Firefox 全量均 108/108；全工作区单测通过（含 Docs 3210、Sheets 2994 + Rust 220、Slides 1197、PDF 720）。WebKit 全量 107/108；Design 新尺寸副本用例创建成功后聚焦超时，用同样 60 秒限制单独复跑 1/1 通过，未改 Design 源码。
- [x] Docs 浏览器入口修复：Print / HTML 导出 / Preferences / Shortcuts / 编辑器缩放共用命令定义，Svelte File 菜单复用；Mac Editing、隐藏 Zotero、预览 PDF 转打印均已接入；悬挂缩进改 Ctrl/⌘+Alt+Shift+] / [。5 项新增用例在三引擎均验证通过，含打印全部/当前/自定义页与可见内容；WebKit 打印需通过通知自带的关闭按钮关闭更新提示。Docs 全量 3219/3219；随后 HTML 导出异常文件 3/3，命令/菜单/缩进定向 26/26；类型、lint、英文、主题与构建检查通过（42.4 KiB Brotli）。HTML 导出标签由 Sol 6.1（high）翻译，21 语言键及占位符机械检查通过。
- [x] 上述命令版本全量 Chromium 113/113；Firefox 112/113，一项 File 菜单测试因临时本地存储写入错误通知挡住点击而失败，按相同 60 秒限制单独复跑 1/1 通过。之后分页/加载状态修复的三引擎相关用例各 30/30；6b 合并前仍需执行完整工作区及三引擎验收。
- [ ] 保留 Docs 原有功能，实际缺口记待办；旧 React 删除后移，74 个无测试项不再逐项要求补齐。
- [ ] 下线 Slides 兼容模式前，逐行核对 193 个 present 功能和测试，并完成新编辑器的 139 个 todo-8b 项。
- [x] Docs 浏览器回归：Mac 显示 Home › Editing；接管编辑器缩放键；悬挂缩进换用浏览器不占用的快捷键；隐藏浏览器 Zotero；页面预览 Export PDF 改走打印。新用例同时作为 6b Svelte 入口切换的验收门槛。
- [ ] Docs 6b：⌘K 插入链接必须 `preventDefault()`，配合外壳编辑器优先的新规则；需要派生文档时使用 `EditorContext.openNew`。
- [ ] Docs 6b：新 Svelte 入口落实 `EditorHandle.saved(file)` 的保存后改名通知、`openNew` 的派生文档和 `exportFile` 的取消结果；遵守 iframe focus guard，不从后台夺取外壳焦点。
- [ ] Docs 6b：功能区按 Sheets `fit()` 的方式分阶段收缩，补 21 语言 × 桌面/手机布局验收，菜单命令在窄窗口仍可达。
- [x] Slides 演讲者视图浏览器复现：4174 Chromium，点击 Presenter View 后 iframe 内容为空；`presenterSync` / `presenterInk` 均为 undefined。
- [x] 按用户决定停止 Slides 兼容桥开发；对应功能全部进入 Claude 的新 Slides 清单。
- [ ] Sheets 优先补修改工作簿的行为测试：Goal Seek、Subtotal、Text to Columns、Group/Ungroup、Cell Styles、Merge 菜单；保留现有样式。
- [x] 分工变更：阶段 8b+ 新 Slides 整体交由 Claude，含 deck/备注、PPTX 映射、导入报告与导出验收；旧 Slides 兼容模式的桥接开发已按 2026-10-10 决定停止。Docs 需要的共享 Svelte 控件仍由 Claude 修改 `packages/ui`。
- [ ] 给 Claude 的 Docs 控件需求：请将 Sheets 的 Svelte Dropdown、MenuSelect、EditableMenuSelect、ColorPicker/ColorDropdown 提供为 `@gladoffice/ui` 独立子路径，内部避免经 React barrel 导入；颜色控件改为显式注入标签/主题色，不能依赖 Sheets 的 `getChrome()`。Docs 字体框需要 Enter 提交、Escape/失焦取消草稿（不同于 Sheets 的失焦提交），保留 IME、方向键、自动补全及选区 focus/blur 回调；Codex 负责 Docs 命令及交互接入，不修改共享样式文件。
- [ ] 给 Claude 的无框架缩放入口需求：请把 `packages/ui/src/wheel-zoom.ts` 导出为独立子路径；Docs 暂时直接引用该纯函数文件，避免 Svelte 导入 React barrel。
- [ ] 给 Claude 的菜单底层需求：`packages/ui/src/popover-dismiss.ts` 把 `installPopoverDismiss` 和 React hook 放在一起；请将无框架的关闭监听导出到独立子路径，供 Docs Svelte 菜单和上述共享控件复用，避免从 `@gladoffice/ui` barrel 加载 React。
- [ ] 给 Claude 的纯数据入口需求：请为 `symbol-fonts`、颜色面板常量和形状库数据/路径函数提供不加载 React 的独立子路径。Docs 字体对话框暂时直接引用纯 `symbol-fonts.ts`；颜色/形状数据在 Docs 内保留来源说明的有限副本，共享入口到位后删除副本。
- [ ] 给 Claude 的外壳需求：New PDF 入口（PDF-030）；Docs 打开/另存 `.md` 的路由与编辑器选择入口（阶段 6b）。Codex 不修改外壳组件、样式或 `App.svelte`。

### Docs：Codex，阶段 6b

来源：[`docs.md`](docs/spec/parity/docs.md)，转入 90 项。

- [ ] DOCS-027：补行为测试 — Tab row: Home, Insert, Draw, Design, Layout, References, Review, View。
- [ ] DOCS-031：补行为测试 — Screen tips on every control。
- [x] DOCS-034：`e2e/web/docs-home.spec.ts` 已覆盖，三引擎通过；Svelte 入口切换后继续执行 — 原测试缺口 — Undo / Redo buttons。
- [ ] DOCS-039：补行为测试 — Recent documents list。
- [ ] DOCS-041：补行为测试 — AI Summarize (one-click preset)。
- [ ] DOCS-042：补行为测试 — AI Polish (whole doc or selection)。
- [ ] DOCS-043：补行为测试 — AI Format (tidy formatting)。
- [x] DOCS-046：Svelte 组件用例及 `e2e/web/docs-clipboard.spec.ts` 覆盖 HTML / Unicode / Picture、取消、焦点与撤销；三引擎通过，Svelte 已接入真实入口。
- [x] DOCS-048：Cut / Copy 按钮及快捷键，真实浏览器验证剪贴板内容、剪切后撤销，三引擎各 1/1（`docs-clipboard.spec.ts`）。
- [x] DOCS-050：复制/粘贴格式快捷键，单测覆盖 Mac/其他平台组合、输入框和已消费按键；三引擎验证切换 View 后仍可用（`docs-format-painter.spec.ts`）。
- [x] DOCS-056：`e2e/web/docs-home.spec.ts` 已覆盖，三引擎通过；Svelte 入口切换后继续执行 — 原测试缺口 — Clear All Formatting。
- [ ] DOCS-059：补行为测试 — Text Highlight Color (pen + 15 Word highlight colors, No Color)。
- [ ] DOCS-060：补行为测试 — Font Color (pen + theme colors, standard colors, Automatic, More Colors…)。
- [x] DOCS-077：`e2e/web/docs-home.spec.ts` 已覆盖，三引擎通过；Svelte 入口切换后继续执行 — 原测试缺口 — Styles Pane toggle。
- [x] DOCS-078：`e2e/web/docs-home.spec.ts` 已覆盖，三引擎通过；Svelte 入口切换后继续执行 — 原测试缺口 — Find / Replace / Select All buttons。
- [ ] DOCS-095：补行为测试 — Drop Cap ▾ None / Dropped / In Margin。
- [ ] DOCS-105：补行为测试 — Page Number ▾ Remove Page Numbers。
- [ ] DOCS-106：补行为测试 — Symbol palette。
- [x] DOCS-109：Svelte Draw 与真实浏览器覆盖 Select 返回文字输入、离开 Draw 返回选择；三引擎通过。
- [x] DOCS-111：独立画笔/荧光笔颜色及线宽、21 语言保持焦点、保存后解析 DOCX 并重新打开编辑笔迹；三引擎通过。
- [x] DOCS-112：Clear All 清除批注并保存空笔迹；失败测试复现并修好只读/受保护文档仍能修改笔迹的问题。
- [ ] DOCS-118：补行为测试 — Watermark ▾ Custom Text Watermark… / Remove Watermark。
- [ ] DOCS-119：补行为测试 — Page Borders ▾ Box (single line) / None。
- [x] DOCS-124：Svelte 组件与三引擎浏览器测试已覆盖 — Size ▾ More Paper Sizes… dialog (width, height, apply to document / section)。
- [ ] DOCS-139：补行为测试 — Insert Citation ▾ (document sources)。
- [ ] DOCS-140：补行为测试 — Insert Citation ▾ Add New Source… dialog (Book / Journal / Web Site / Report / Misc)。
- [ ] DOCS-141：补行为测试 — Bibliography。
- [ ] DOCS-143：补行为测试 — Index ▾ Mark Entry (XE) dialog。
- [ ] DOCS-144：补行为测试 — Index ▾ Insert Index。
- [ ] DOCS-145：补行为测试 — Editor (AI proofread of selection or document, F7)。
- [x] DOCS-159：浏览器 Compare 经 `platform.files.open` 选择比较文件，保留未保存内容且不开新标签页；比较专项 9/9、真实选择文件 E2E 1/1。Svelte 接入后继续跑同一验收。
- [x] DOCS-162：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Print Layout。
- [x] DOCS-163：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Web Layout。
- [x] DOCS-165：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Read Mode (ribbon hidden, Esc exits)。
- [x] DOCS-167：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Zoom dialog (presets, percent, page width, text width, whole page)。
- [x] DOCS-169：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Page Width / One Page fit。
- [x] DOCS-172：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Ruler toggle。
- [x] DOCS-173：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Gridlines toggle (screen only)。
- [x] DOCS-176：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Split (two independently scrolling panes)。
- [ ] DOCS-184：补行为测试 — View Gridlines (dashed lines on borderless tables, screen only)。
- [ ] DOCS-192：补行为测试 — Row Height / Column Width inputs。
- [ ] DOCS-197：补行为测试 — Cell Margins… dialog。
- [ ] DOCS-199：补行为测试 — Remove Background dialog (edge-sampled cutout, tolerance)。
- [ ] DOCS-204：补行为测试 — Align Left / Center / Right (inline picture)。
- [ ] DOCS-205：补行为测试 — Height / Width (unit-aware), Lock aspect ratio, Reset Size。
- [ ] DOCS-212：补行为测试 — Date & Time ▾ Date / Time field。
- [ ] DOCS-213：补行为测试 — Go to Header / Go to Footer。
- [ ] DOCS-216：补行为测试 — Header from Top / Footer from Bottom distances。
- [ ] DOCS-217：补行为测试 — Close Header and Footer。
- [x] DOCS-220：Svelte 组件与三引擎浏览器测试已覆盖 — Heading context menu: Promote / Demote / New Heading Before / After / Delete / Select Heading and Content / Expand-Collapse All。
- [x] DOCS-221：Svelte 组件与三引擎浏览器测试已覆盖 — Pages tab (page thumbnails)。
- [x] DOCS-222：Svelte 组件与三引擎浏览器测试已覆盖 — Results tab (search the document)。
- [ ] DOCS-228：补行为测试 — Go To (⌥⌘G / Ctrl+G): page, section, line, bookmark, comment, footnote, endnote, table, heading; ±N relative。
- [x] DOCS-229：Svelte Styles 组件及 `docs-styles.spec.ts` 覆盖搜索、推荐/全部、字符/段落样式、撤销和保存后 DOCX 内容，三引擎通过。
- [ ] DOCS-231：补功能及入口测试 — Compare results panel (added / deleted / changed, collapsed identical runs)。
- [ ] DOCS-233：补行为测试 — Switch AI model。
- [ ] DOCS-235：补行为测试 — Snapshots / Roll back。
- [ ] DOCS-241：补行为测试 — Ask AI popover on a selection (chips: polish, shorten, expand, fix grammar, image/chart/table chips; send now / add to queue)。
- [ ] DOCS-245：补行为测试 — View Image overlay (actual size, fit to window)。
- [x] DOCS-257：Svelte 组件与三引擎浏览器测试已覆盖 — Paper Size (custom size, apply to whole document / this section)。
- [ ] DOCS-258：补行为测试 — Page Number Format (number format, start at, continue from previous section)。
- [x] DOCS-261：与 DOCS-046 共用 Svelte Paste Special 用例；21 种语言实时切换、只读/销毁确认、读取晚到和模态键盘行为均有测试。
- [x] DOCS-264：Svelte Zoom 组件和 `docs-view.spec.ts` 三引擎已覆盖。
- [ ] DOCS-265：补行为测试 — Prompt dialogs (custom watermark, mark index entry)。
- [ ] DOCS-274：补行为测试 — Image: copy image to clipboard。
- [ ] DOCS-275：补行为测试 — Table: Insert ▸, Delete ▸, Select ▸, Merge Cells, Split Cells…, Split Table, Distribute ▸, Cell Alignment ▸, Text Direction ▸, AutoFit ▸, Table Properties…。
- [x] DOCS-284：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Track Changes on/off indicator (click toggles)。
- [x] DOCS-285：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — Status messages (opened, saved, warnings)。
- [x] DOCS-286：`svelte-view.test.ts` / `docs-view.spec.ts` 已覆盖 — View buttons: Print Layout / Web Layout / Outline / Read Mode。
- [ ] DOCS-289：补行为测试 — ⌘S Save, ⇧⌘S Save As, ⌘O Open。
- [x] DOCS-291：补功能及入口测试 — ⌘P Print。
- [ ] DOCS-292：补行为测试 — ⌘Z / ⇧⌘Z / ⌘Y undo-redo, ⌘X / ⌘C / ⌘V, ⌘A。
- [ ] DOCS-293：补行为测试 — ⌥⇧⌘V Paste as Plain Text。
- [ ] DOCS-294：补行为测试 — ⌘F Find, Ctrl+H Replace, ⌥⌘G / Ctrl+G Go To。
- [x] DOCS-295：补功能及入口测试 — ⌘/ Keyboard Shortcuts dialog。
- [ ] DOCS-301：补行为测试 — ⌘K link, ⌥⌘A comment, ⌥⌘F footnote, ⌥⌘E endnote, ⌥⇧D date, ⌥⇧T time。
- [ ] DOCS-303：补行为测试 — ⌘8 formatting marks。
- [x] DOCS-304：补功能及入口测试 — ⌘= / ⌘- / ⌘0 zoom in / out / 100%。
- [x] DOCS-306：补功能及入口测试 — Print… dialog (all / current / custom range, page preview, browser print)。
- [x] DOCS-307：明确浏览器或桌面归属并补测试 — Export PDF (incl. mixed paper sizes merged by page)。 Browser: File › Export PDF renders the preview's sheets with real text (docs/spec/docs-pdf-export.md; e2e/web/docs-pdf-export.spec.ts, Chromium).
- [x] DOCS-308：补功能及入口测试 — Export HTML (standalone HTML)。
- [x] DOCS-309：明确浏览器或桌面归属并补测试 — Export pages as images。 Browser: File › Export Pages as Images writes 192 dpi PNGs (one PNG or one ZIP; docs/spec/docs-pdf-export.md).
- [x] DOCS-310：补功能及入口测试 — Preferences (measurement units: in / cm / mm / pt / pi)。
- [x] DOCS-311：补功能及入口测试 — Keyboard Shortcuts reference (searchable)。
- [ ] DOCS-316：明确浏览器或桌面归属并补测试 — w:altChunk embedded HTML converted to native content。
- [ ] DOCS-322：明确浏览器或桌面归属并补测试 — Atomic write, external-change detection (file changed on disk)。
- [ ] DOCS-326：明确浏览器或桌面归属并补测试 — OS font metrics for exact line breaking。
- [ ] DOCS-336：补行为测试 — Selection bar (left-margin line / paragraph selection)。
- [ ] DOCS-346：补行为测试 — Vertical text detected → notice。
- [ ] DOCS-352：明确浏览器或桌面归属并补测试 — MCP automation bridge driving the live editor。

### Sheets：可选测试改进，当前暂停

来源：[`sheets.md`](docs/spec/parity/sheets.md)，转入 38 项。

- [ ] SHEETS-046：补行为测试 — Ribbon collapse (double-click the tab row or click the active tab; remembered)。
- [ ] SHEETS-048：补行为测试 — Status message live region in the tab row。
- [ ] SHEETS-051：补行为测试 — "Opening workbook" overlay; the frame is inert while the workbook streams in。
- [ ] SHEETS-052：补行为测试 — Empty-CSV notice with Open and Close。
- [ ] SHEETS-053：补行为测试 — Toasts。
- [ ] SHEETS-065：补行为测试 — Check (one-click AI check prompt; disabled on an empty sheet)。
- [ ] SHEETS-066：补行为测试 — Analyze (one-click AI analysis prompt; disabled on an empty sheet)。
- [ ] SHEETS-072：补行为测试 — Font size box (preset list plus the current size; editable, 1–409)。
- [ ] SHEETS-075：补行为测试 — Font colour (split button, Automatic, palette, More colours)。
- [ ] SHEETS-078：补行为测试 — Border colour。
- [ ] SHEETS-083：补行为测试 — Merge menu: Merge & Center, Merge Across, Merge Cells, Unmerge。
- [ ] SHEETS-086：补行为测试 — Increase / Decrease decimal。
- [ ] SHEETS-089：补行为测试 — Cell Styles: 14 presets。
- [ ] SHEETS-111：补行为测试 — Icons dialog (search, colour, rasterised to PNG)。
- [ ] SHEETS-113：补行为测试 — Checkbox at the selection。
- [ ] SHEETS-124：补行为测试 — Equation (LaTeX-style input rendered to an image)。
- [ ] SHEETS-155：补行为测试 — Show Formulas (Ctrl+`)。
- [ ] SHEETS-157：补行为测试 — Watch Window panel。
- [ ] SHEETS-166：补行为测试 — Refresh pivot (shows an error when the selection is not in a pivot)。
- [ ] SHEETS-169：补行为测试 — Refresh All。
- [ ] SHEETS-174：补行为测试 — Load the full workbook before filtering a streamed workbook (or a "too large" notice)。
- [ ] SHEETS-175：补行为测试 — Text to Columns: comma, semicolon, space, tab。
- [ ] SHEETS-180：补行为测试 — What-If Analysis › Goal Seek dialog。
- [ ] SHEETS-182：补行为测试 — Ungroup menu: ungroup rows or columns, show detail。
- [ ] SHEETS-183：补行为测试 — Subtotal dialog (group by, function, add to)。
- [ ] SHEETS-189：补行为测试 — Workbook Statistics。
- [ ] SHEETS-190：补行为测试 — Translate with AI (11 target languages)。
- [ ] SHEETS-202：补行为测试 — Gridlines。
- [ ] SHEETS-203：补行为测试 — Formula Bar。
- [ ] SHEETS-214：补行为测试 — Quick Layout 1–4。
- [ ] SHEETS-216：补行为测试 — Disabled state with "select an editable chart"。
- [ ] SHEETS-241：补行为测试 — Watch Window。
- [ ] SHEETS-247：补行为测试 — Chart menu: Format Selection, Select Data, Add/Delete Data Labels, Delete Chart。
- [ ] SHEETS-260：补行为测试 — Go To ▾ button next to the Name Box (re-inserted when Univer remounts)。
- [ ] SHEETS-262：补行为测试 — Status message。
- [ ] SHEETS-264：补行为测试 — Normal / Page Break Preview view switch (radiogroup)。
- [ ] SHEETS-288：补行为测试 — Auto-rename an untitled workbook after the AI creates content。
- [ ] SHEETS-291：补行为测试 — Close guard (save before closing a dirty workbook)。

### Slides：功能移交 Claude 的新 Slides；Codex 不再修兼容桥

来源：[`slides.md`](docs/spec/parity/slides.md)，转入 47 项。

- [ ] SLIDES-037：明确浏览器或桌面归属并补测试 — Export as Images (one PNG per visible slide into a folder)。
- [ ] SLIDES-039：补行为测试 — AutoSave toggle (every 30 s)。
- [ ] SLIDES-047：明确浏览器或桌面归属并补测试 — Missing-font banner with "Download all"。
- [ ] SLIDES-051：明确浏览器或桌面归属并补测试 — Paste Options floater (Keep Source Formatting / Use Destination Theme)。
- [ ] SLIDES-062：补行为测试 — Superscript, Subscript。
- [ ] SLIDES-075：补行为测试 — Format Pane toggle。
- [ ] SLIDES-081：明确浏览器或桌面归属并补测试 — 3D Models (embeds glb/gltf; the canvas shows a poster placeholder)。
- [ ] SLIDES-099：明确浏览器或桌面归属并补测试 — Screen Recording, inserted as a webm video when stopped。
- [ ] SLIDES-100：明确浏览器或桌面归属并补测试 — Play embedded media in the editor (click the poster)。
- [ ] SLIDES-103：补行为测试 — Erase All ink on the slide。
- [ ] SLIDES-109：补行为测试 — Morph (elements tween between slides)。
- [ ] SLIDES-110：补行为测试 — None (remove the transition)。
- [ ] SLIDES-111：补行为测试 — Apply To All。
- [ ] SLIDES-116：补行为测试 — Motion paths: line right, line down, diagonal, circle, zigzag。
- [ ] SLIDES-126：补功能及入口测试 — Presenter View (single display): notes with font size, next slide, timer (pause, restart), clock, pen, laser, black screen, filmstrip。
- [ ] SLIDES-127：明确浏览器或桌面归属并补测试 — Presenter View on two displays: audience window, swap displays。
- [ ] SLIDES-129：补功能及入口测试 — Set Up Slide Show。
- [ ] SLIDES-132：补功能及入口测试 — Auto-advance by saved timings during the show。
- [ ] SLIDES-133：补功能及入口测试 — Record。
- [ ] SLIDES-139：补行为测试 — End-of-show black screen。
- [ ] SLIDES-141：明确浏览器或桌面归属并补测试 — Embedded video and audio play during the show。
- [ ] SLIDES-147：补行为测试 — Outline view (text outline; click to jump)。
- [ ] SLIDES-149：补行为测试 — Reading View (in a window; ‹ › buttons; Esc)。
- [ ] SLIDES-152：补行为测试 — Gridlines (half-inch grid)。
- [ ] SLIDES-153：补行为测试 — Guides: center lines; drag to move, drag off to remove; kept per document。
- [ ] SLIDES-154：补行为测试 — Notes pane toggle。
- [ ] SLIDES-155：补行为测试 — Thumbnail pane toggle。
- [ ] SLIDES-164：补行为测试 — Select, multi-select, marquee。
- [ ] SLIDES-169：补行为测试 — Tab / Shift+Tab cycles the selection in z-order。
- [ ] SLIDES-173：明确浏览器或桌面归属并补测试 — Duplicate (⌘D)。
- [ ] SLIDES-181：补行为测试 — Size and Position… (opens the Format pane)。
- [ ] SLIDES-188：补行为测试 — Ribbon fill menu: gradient light and dark variations, four directions。
- [ ] SLIDES-190：补行为测试 — Line compound type, cap type, join type。
- [ ] SLIDES-191：补行为测试 — Arrowheads on lines。
- [ ] SLIDES-197：补行为测试 — Text fill and outline。
- [ ] SLIDES-206：补行为测试 — Picture border: color, weight (0.5–6 pt), none。
- [ ] SLIDES-208：补行为测试 — Rotate 90°, flip。
- [ ] SLIDES-210：补行为测试 — Shape Styles presets (fill and outline combinations, including dashed)。
- [ ] SLIDES-211：补行为测试 — Outline menu: color, weight 0.5–6 pt, dash, none。
- [ ] SLIDES-221：补行为测试 — Change Colors (theme default, blues, warm, cool, monochromatic)。
- [ ] SLIDES-222：补行为测试 — Chart styles (9 presets)。
- [ ] SLIDES-223：补行为测试 — Switch Row/Column。
- [ ] SLIDES-225：补行为测试 — Change Chart Type。
- [ ] SLIDES-235：补行为测试 — ⌘A selects everything on the slide。
- [ ] SLIDES-236：明确浏览器或桌面归属并补测试 — ⌘P print。
- [ ] SLIDES-237：补行为测试 — ⌘K: ask the AI about the selection。
- [ ] SLIDES-242：补行为测试 — Save and load style templates。

### PDF：Codex，AI 四项归阶段 9b

来源：[`pdf.md`](docs/spec/parity/pdf.md)，转入 46 项。

- [ ] PDF-030：补功能及入口测试 — File ▸ New blank PDF (Ctrl/⌘+N)。
- [ ] PDF-040：补行为测试 — Autosave / crash-recovery copy。
- [ ] PDF-042：补行为测试 — Open-with / OS file association。
- [ ] PDF-047：补行为测试 — Welcome screen (New / Open, recent files, drop hint)。
- [ ] PDF-049：补行为测试 — App update prompt (PWA)。
- [ ] PDF-051：补功能及入口测试 — File ▸ CJK glyph forms (choose SC / TC / JP fallback)。
- [ ] PDF-055：补功能及入口测试 — Resizable sidebar width, remembered。
- [ ] PDF-057：补功能及入口测试 — Generated outline from headings when the PDF has no bookmarks。
- [ ] PDF-059：补行为测试 — Page number box / "page X of N"。
- [ ] PDF-060：补功能及入口测试 — Two-page (facing) view。
- [ ] PDF-061：补功能及入口测试 — Night mode (dark page display)。
- [ ] PDF-062：补功能及入口测试 — Return to last reading position per file。
- [ ] PDF-063：补功能及入口测试 — Keyboard navigation: ←/→ step a page, ↑/↓ step pages in thumbnails, Space/PageUp/PageDown/Home/End。
- [ ] PDF-064：补功能及入口测试 — Collapse / expand the ribbon。
- [ ] PDF-068：补行为测试 — Copy selected page text (Ctrl/⌘+C)。
- [ ] PDF-069：补行为测试 — Print with page range (all / current / custom)。
- [ ] PDF-070：补行为测试 — Ctrl/⌘+P。
- [ ] PDF-077：补功能及入口测试 — Comments margin: WPS-style cards beside the page, level with their pins, with leader lines。
- [ ] PDF-079：补行为测试 — Annotation properties (stroke, fill, opacity, width, size)。
- [ ] PDF-080：补行为测试 — Colour picker with theme / standard / more colours。
- [ ] PDF-089：补行为测试 — Drag a text block to move it。
- [ ] PDF-090：补行为测试 — Delete a text run。
- [ ] PDF-093：补行为测试 — Insert an image (click to place)。
- [ ] PDF-094：补行为测试 — Move / resize an existing image。
- [ ] PDF-095：补行为测试 — Rotate 90° left/right, flip horizontal/vertical。
- [ ] PDF-098：补行为测试 — Delete an image。
- [ ] PDF-099：补功能及入口测试 — Crop an image (drag handles, Enter applies)。
- [ ] PDF-100：补功能及入口测试 — Remove background (edge flood-fill cutout with a tolerance slider)。
- [ ] PDF-101：补功能及入口测试 — Image transparency (opacity)。
- [ ] PDF-103：补行为测试 — Visual signature: draw / type / image, colour, place on page。
- [ ] PDF-104：补行为测试 — Save signatures for reuse, delete saved ones。
- [ ] PDF-105：补功能及入口测试 — Image signature "Black & white" clean-up。
- [ ] PDF-106：补功能及入口测试 — Click an empty signature field to sign it (signature fitted into the /Sig widget)。
- [ ] PDF-113：补功能及入口测试 — Previous / next field buttons with "n / total" progress。
- [ ] PDF-114：补功能及入口测试 — "Finish filling" check for empty required fields。
- [ ] PDF-116：补功能及入口测试 — Place a check mark ✓ / cross ✗ on a flat form。
- [ ] PDF-117：补功能及入口测试 — XFA warning ("only AcroForm is supported; XFA data may be lost")。
- [ ] PDF-128：补功能及入口测试 — Reverse page order (one click)。
- [ ] PDF-130：补功能及入口测试 — Page size: scale all pages to a paper size。
- [ ] PDF-132：补功能及入口测试 — Merge pages: N-up, several pages per sheet (horizontal/vertical order, separator line)。
- [ ] PDF-133：补功能及入口测试 — Split pages: cut each page into a grid (1 into N)。
- [ ] PDF-137：补功能及入口测试 — Select an applied watermark / header / footer and remove it。
- [ ] PDF-152：补功能及入口测试 — AI assistant side panel (chat about the PDF, scope = selection)。
- [ ] PDF-153：补功能及入口测试 — "Ask AI" popover on a text selection (explain, translate, summarize, rewrite)。
- [ ] PDF-154：补功能及入口测试 — AI one-click presets: Summarize, Key points, Review summary, Process notes, Fill form。
- [ ] PDF-155：补功能及入口测试 — AI document tools (read/search pages, annotate, reply to notes, edit text, page ops, fill fields, images, watermark, metadata)。

### Markdown/HTML：按新归属分工

来源：[`markdown-html.md`](docs/spec/parity/markdown-html.md)，转入 45 项。

- [ ] MARKDOWN-HTML-057：补功能及入口测试 — WYSIWYG block editing (Tiptap document canvas instead of source)；Codex 6b；归属：Docs (open and save `.md`)。
- [ ] MARKDOWN-HTML-058：补功能及入口测试 — Block style dropdown: Text, Heading 1–6, Quote, Code block；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-059：补功能及入口测试 — Inline marks (bold, italic, strikethrough, inline code) and the link popover；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-060：补功能及入口测试 — Bullet, numbered and task lists, with loose-list round trip；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-061：补功能及入口测试 — Insert a table or divider; table menu (rows or columns before and after, delete, header row, delete table)；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-062：补功能及入口测试 — Slash command menu (`/` inserts headings, lists, quote, code, table, divider, formula, diagram, timing diagram, image)；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-063：补功能及入口测试 — Block grip: drag to move, add below, duplicate, move up and down, delete；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-064：补功能及入口测试 — Insert, paste or drop images (embedded as data URLs in the browser build)；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-066：补功能及入口测试 — Math rendered with KaTeX (`$…$`, `$$…$$`)；Claude；归属：Code & Text preview。
- [ ] MARKDOWN-HTML-067：补功能及入口测试 — Math editor popover (LaTeX input) and math clipboard (copy as LaTeX or MathML, paste formulas)；Codex 6b；归属：Docs (`.md`)。
- [ ] MARKDOWN-HTML-068：补功能及入口测试 — Mermaid diagrams rendered from ` ```mermaid ` fences；Claude；归属：Code & Text preview。
- [ ] MARKDOWN-HTML-069：补功能及入口测试 — WaveDrom timing diagrams rendered from ` ```wavedrom ` fences；Claude；归属：Code & Text preview。
- [ ] MARKDOWN-HTML-071：补行为测试 — GFM tables, task lists and strikethrough rendered；Claude；归属：Code & Text preview。
- [ ] MARKDOWN-HTML-072：补行为测试 — YAML frontmatter Properties panel；Claude；归属：Code & Text。
- [ ] MARKDOWN-HTML-073：补功能及入口测试 — Frontmatter kept out of the rendered document；Claude；归属：Code & Text preview。
- [ ] MARKDOWN-HTML-074：补功能及入口测试 — Outline pane (heading navigation, resizable)；Claude；归属：Code & Text。
- [ ] MARKDOWN-HTML-080：补功能及入口测试 — New untitled Markdown document, auto-named from its first heading；Claude；归属：Code & Text。
- [ ] MARKDOWN-HTML-081：补功能及入口测试 — Spelling check toggle；Claude；归属：Code & Text。
- [ ] MARKDOWN-HTML-085：补行为测试 — Undo and redo (buttons and keys)；Claude；归属：Code & Text。
- [ ] MARKDOWN-HTML-090：补行为测试 — Light and dark theme；Claude；归属：Code & Text (`src/theme.ts`, tokens)。
- [ ] MARKDOWN-HTML-091：补行为测试 — Restore of open Markdown and HTML tabs from an earlier session；Claude；归属：Shell。
- [ ] MARKDOWN-HTML-092：补功能及入口测试 — Export to Word (`.docx`) with images and math as OMML, from the app；Claude；归属：Code & Text File > Export。
- [ ] MARKDOWN-HTML-094：补功能及入口测试 — Mermaid and WaveDrom diagrams turned into pictures in the Word export；Claude；归属：CLI and Code & Text export。
- [ ] MARKDOWN-HTML-095：补功能及入口测试 — "Convert and open in Docs"；Codex 6b；归属：Docs (open `.md`)。
- [ ] MARKDOWN-HTML-097：明确浏览器或桌面归属并补测试 — Export to PDF；Claude；归属：Code & Text Print (browser "Save as PDF"); Tauri for direct PDF。
- [ ] MARKDOWN-HTML-098：明确浏览器或桌面归属并补测试 — Export pages as PNG images (192 DPI)；Codex 10；归属：Tauri desktop (phase 10)。
- [ ] MARKDOWN-HTML-099：补功能及入口测试 — Print the rendered document (Ctrl+P)；Claude；归属：Code & Text (print the preview)。
- [ ] MARKDOWN-HTML-100：补功能及入口测试 — AI assistant panel (chat, stop and retry, snapshots and rollback)；Codex 9b（Code 接口由 Claude 配合）；归属：Code & Text agent panel (phase 9b, user's own key)。
- [ ] MARKDOWN-HTML-101：补功能及入口测试 — AI ribbon presets: Summarize, Polish, Format, scoped to the selection when there is one；Codex 9b（Code 接口由 Claude 配合）；归属：Code & Text agent panel。
- [ ] MARKDOWN-HTML-102：补功能及入口测试 — Ask AI on a selection, plus a queue of anchored edits sent as one batch；Codex 9b（Code 接口由 Claude 配合）；归属：Code & Text agent panel。
- [ ] MARKDOWN-HTML-103：补功能及入口测试 — AI document tools: `get_document_context`, `read_blocks`, `apply_ops`, `write_document` (streaming draft), `read_frontmatter`；Codex 9b（Code 接口由 Claude 配合）；归属：Code & Text agent panel (Text ops)。
- [ ] MARKDOWN-HTML-109：补功能及入口测试 — Device widths for the preview: desktop, tablet, phone；Claude；归属：Web & App (website and mobile-app frames)。
- [ ] MARKDOWN-HTML-110：补功能及入口测试 — Click an element in the preview to select it, element-path breadcrumb, double-click to edit text；Claude；归属：Web & App。
- [ ] MARKDOWN-HTML-112：补功能及入口测试 — Element toolbar: bold, italic, align, font size ±, duplicate, move up and down, delete；Claude；归属：Web & App。
- [ ] MARKDOWN-HTML-113：补功能及入口测试 — Style panel: typography, width and height, radius, padding, opacity, background, color, custom CSS, revert；Claude；归属：Web & App inspector (custom CSS: Code & Text after "Generate semantic code")。
- [ ] MARKDOWN-HTML-114：补功能及入口测试 — Insert presets: heading, paragraph, list, button, image (file or URL), table (size picker), section, divider；Claude；归属：Web & App components。
- [ ] MARKDOWN-HTML-115：补功能及入口测试 — New blank page and "Insert skeleton" (page structure)；Claude；归属：Web & App templates。
- [ ] MARKDOWN-HTML-116：补功能及入口测试 — Image tools: replace, alt text, fit (stretch, contain, cover, original), natural size, lock aspect, flip, rotate, crop, remove background；Claude；归属：Web & App。
- [ ] MARKDOWN-HTML-118：补功能及入口测试 — Present in the tab or fullscreen；Claude；归属：Web & App (artboard Present mode)。
- [ ] MARKDOWN-HTML-120：补功能及入口测试 — Export to Word (html2docx layout conversion)；Claude；归属：Code & Text File > Export (html2docx through an in-page iframe `BrowserDriver`)。
- [ ] MARKDOWN-HTML-121：明确浏览器或桌面归属并补测试 — Export to PDF；Claude；归属：Code & Text Print (browser "Save as PDF"); Tauri for direct PDF。
- [ ] MARKDOWN-HTML-124：补功能及入口测试 — AI page generation: brief card, clarifying questions, `plan_page`, `write_document` with a live draft preview；Claude；归属：Web & App AI (generate a design from a prompt; "Generate semantic code")。
- [ ] MARKDOWN-HTML-125：补功能及入口测试 — AI theme directions (Minimal, Editorial, Tech, Playful, Dark), Restyle and Summarize presets；Claude；归属：Web & App AI (restyle and recolour ops)。
- [ ] MARKDOWN-HTML-126：补功能及入口测试 — AI source tools: `get_outline`, `read_source`, `apply_ops` (DOM ops)；Codex 9b（Code 接口由 Claude 配合）；归属：Code & Text agent panel (Text ops)。
- [ ] MARKDOWN-HTML-127：补功能及入口测试 — AI attachments (`read_attachment`, pick or paste files) and turning a pasted base64 image into an attachment；Codex 9b（Code 接口由 Claude 配合）；归属：Shared agent panel (phase 9b)。

### 外壳与 Design：Claude，Codex 不改所属文件

来源：[`shell-design.md`](docs/spec/parity/shell-design.md)，转入 52 项。

- [ ] SHELL-DESIGN-040：补功能及入口测试 — Hero template search box (submits to the gallery with `?q=`)。
- [ ] SHELL-DESIGN-041：补功能及入口测试 — Quick-size blank designs (Instagram Post, Story, Presentation 16:9, Poster, Flyer A4, Resume, Business Card, YouTube Thumbnail)。
- [ ] SHELL-DESIGN-042：补行为测试 — Drop hint panel with "Browse files"。
- [ ] SHELL-DESIGN-043：补行为测试 — Footer: privacy note, storage note, Licenses and Attribution links。
- [ ] SHELL-DESIGN-048：补行为测试 — Count badge, search by name, empty and no-match states。
- [ ] SHELL-DESIGN-049：补功能及入口测试 — Design thumbnails in the recent list。
- [ ] SHELL-DESIGN-050：明确浏览器或桌面归属并补测试 — Remove from list / delete。
- [ ] SHELL-DESIGN-051：明确浏览器或桌面归属并补测试 — Rename。
- [ ] SHELL-DESIGN-052：明确浏览器或桌面归属并补测试 — Star / Starred section。
- [ ] SHELL-DESIGN-055：补功能及入口测试 — Sort by last edited / name。
- [ ] SHELL-DESIGN-056：明确浏览器或桌面归属并补测试 — Folders, folder roots, move to folder, new folder and subfolder, delete folder。
- [ ] SHELL-DESIGN-057：明确浏览器或桌面归属并补测试 — Full-text file search with indexing and optional rerank。
- [ ] SHELL-DESIGN-058：明确浏览器或桌面归属并补测试 — Table and tree views, column sort (name, location, size, modified), multi-select, select all。
- [ ] SHELL-DESIGN-059：明确浏览器或桌面归属并补测试 — Missing-file prompt, name-conflict dialog (keep both / replace), copy path, reveal in folder。
- [ ] SHELL-DESIGN-064：补功能及入口测试 — Ask the browser for persistent storage (`navigator.storage.persist()`), show a "protected" badge。
- [ ] SHELL-DESIGN-067：补行为测试 — A new document requested from inside an editor (`gladoffice-new-request`)。
- [ ] SHELL-DESIGN-075：补功能及入口测试 — Deep links: `#/templates/<category>?q=…` routes, shareable search URL。
- [ ] SHELL-DESIGN-078：补行为测试 — Open a file that is already open: switch to its tab。
- [ ] SHELL-DESIGN-083：补行为测试 — Save result notices (saved, download started, saved but no recovery, failure)。
- [ ] SHELL-DESIGN-085：明确浏览器或桌面归属并补测试 — Autosave back to the original file (setting)。
- [ ] SHELL-DESIGN-087：补行为测试 — PDF password prompt。
- [ ] SHELL-DESIGN-092：补行为测试 — Leave-page guard (`beforeunload`) while work is unsaved。
- [ ] SHELL-DESIGN-096：补行为测试 — Middle-click and Delete key close a tab; Arrow/Home/End move between tabs。
- [ ] SHELL-DESIGN-098：补行为测试 — Window title shows `• name · GladOffice`。
- [ ] SHELL-DESIGN-099：补行为测试 — Editor load timeout (15 s) and failure panel with Try again。
- [ ] SHELL-DESIGN-100：明确浏览器或桌面归属并补测试 — Drag tabs to reorder。
- [ ] SHELL-DESIGN-101：明确浏览器或桌面归属并补测试 — Tear a tab off into its own window。
- [ ] SHELL-DESIGN-102：明确浏览器或桌面归属并补测试 — Rename the file from its tab。
- [ ] SHELL-DESIGN-111：补功能及入口测试 — Version, About and credits。
- [ ] SHELL-DESIGN-112：明确浏览器或桌面归属并补测试 — Update channel, download and restart。
- [ ] SHELL-DESIGN-114：明确浏览器或桌面归属并补测试 — Integrations: CLI launcher, agent skill install, MCP server (HTTP/stdio, port, log)。
- [ ] SHELL-DESIGN-116：明确浏览器或桌面归属并补测试 — Go back to "Follow system" after picking a theme (System / Light / Dark)。
- [ ] SHELL-DESIGN-118：明确浏览器或桌面归属并补测试 — Document page theme (follow app / light / dark page)。
- [ ] SHELL-DESIGN-124：补行为测试 — Offline indicator in the header。
- [ ] SHELL-DESIGN-125：补行为测试 — Installable PWA with `file_handlers` and `launchQueue`; Tauri file-open events。
- [ ] SHELL-DESIGN-126：补功能及入口测试 — `.gladoffice` (and HTML or code files) as a PWA file handler; design editor in the idle offline prefetch。
- [ ] SHELL-DESIGN-131：补功能及入口测试 — File menu (Open…, Save, Save As…) like the other GladOffice editors。
- [ ] SHELL-DESIGN-133：补功能及入口测试 — Exports go through the platform save path。
- [ ] SHELL-DESIGN-134：补行为测试 — PNG and JPG (scale 1×–3×, transparent PNG, this page or all pages, progress)。
- [ ] SHELL-DESIGN-139：补行为测试 — Copy the page as PNG to the clipboard。
- [ ] SHELL-DESIGN-142：补功能及入口测试 — Create resized copies for several formats ("magic resize")。
- [ ] SHELL-DESIGN-144：补行为测试 — Design command palette (add text, shapes, QR, icons, upload, templates, export, resize, present, bulk, animate, layers, shortcuts, undo/redo…)。
- [ ] SHELL-DESIGN-147：补行为测试 — Right-click context menu (clipboard, z-order, group, lock, align, page actions, crop, replace image, resize, present)。
- [ ] SHELL-DESIGN-148：补行为测试 — Crop overlay, placeholder "drop an image here" frames。
- [ ] SHELL-DESIGN-154：补行为测试 — Text panel: heading/body presets, font combinations。
- [ ] SHELL-DESIGN-156：补行为测试 — Effects: shadow, outline, highlight, blur。
- [ ] SHELL-DESIGN-157：补行为测试 — Image controls: crop, circle crop, corner radius, filters, replace, flip。
- [ ] SHELL-DESIGN-158：补行为测试 — Uploads library (images kept between sessions)。
- [ ] SHELL-DESIGN-160：补行为测试 — Layers panel: order, show/hide, lock/unlock, groups。
- [ ] SHELL-DESIGN-161：补行为测试 — Color picker (hex and alpha, gradients, document colors)。
- [ ] SHELL-DESIGN-163：补行为测试 — Searchable, virtualized font picker with category and CJK-style filters and previews。
- [ ] SHELL-DESIGN-168：补行为测试 — Page indicator and zoom controls (fit, ±)。

### 第六次同步 next（已验证）

- [x] 合入 `next@6d22ccb2`，32 个文件自动合并，0 冲突；再次 `git merge next` 已为最新。当前工作树不存在用户提到的进行中合并，`editors.md` 的两边修改均已保留。剪贴板改动暂存后完整恢复，尚未提交。
- [x] Code 单测 33/33，Sheets 折叠专项 6/6（附带 Rust 220/220）；Code、platform/ai-web/xlsx-wasm/Web/E2E 类型检查通过。
- [x] 新合并构建/产物检查通过（43.3 KiB Brotli），Chromium 全量 199/199；包含 Code 拼写/Markdown 目录/保存后改类型、Sheets 分阶段折叠及布局检查。剪贴板/格式刷三引擎专项各 11/11。

## Cloud integration checkpoint — 2026-10-10

- [ ] Docs 6b 正式三引擎验收仍未完成。当前生产构建已在支持的低内存配置下通过（de1f274，257.10 秒），Firefox 全量 195/195；旧构建 WebKit 191/195 中两项真实产品问题已修复，新构建受影响 Firefox 23/23、WebKit 22/22。Chromium 启动仍受环境限制；WPE 原生富剪贴板丢失已由无应用对照证实，保留本机待验。完整最新源码/三引擎验收及新手机布局生产复测仍待完成。历史 OOM/依赖问题见 handoff/dot/browser-environment.md，后续恢复证据见 production-docs-browser-status.md 和 build-profile-status.md。
- [ ] 临时集成分支codex/cloud-integration-pending-6b保存PDF可审查实现；授权6b分支与next保留，待验收后再按交接合并。阶段状态不虚报完成。
- [ ] P06嵌套图片底层保存语义已修复：de31f6c 的 Form copy-on-write 实现通过 86 项专项测试；root 已合入，嵌套图/输出/页序/mount 组合回归 38/38。AI 嵌套能力接入与最终浏览器验收仍在进行，不能据此将整个 P06 里程碑标绿。
- [ ] P05/P08/P09/P14已合入实际宿主，Firefox开发预览14/14通过；生产构建和其他引擎仍未验收。不能将开发预览通过当作生产里程碑完成。
- [ ] 原始输入 Library 包加最新累计备份可恢复；保留首次包及至少最近两份确认备份，不自动删除。最新已确认 08:05 UTC：libfile_32d519f035c88191bd5af155e5181cae，3,012,172 bytes，SHA-256 eaf2832d41d8fa5555fe2cd7fa0a0df08039ea573e0fd7050e6c80020ac7577d。07:35 包已在全新目录独立恢复核对全部 34 分支/12 工作区；08:05 常规备份 CRC、基准和 payload 校验通过。

### Cloud PDF integration evidence (2026-10-10 04:25 UTC)

- Firefox development-server acceptance at `ebdd746`: 14/14 tests passed across PDF comment margins (3), decoration removal (3), form completion (2), page tools (4), and XFA warnings (2). These exercise saved/reopened bytes, source-tab retention, live locale/layout changes, cancellation and narrow RTL controls. Production-bundle and other-engine acceptance remain pending; do not substitute this result for the 6b production milestone.
- Three initial browser failures were repaired without changing product behavior or increasing timeouts: precise CSS subpixel comparison, avoiding a second click that collapses an already-active ribbon tab, and accessible-role selectors for selects nested inside labels.
- Follow-on export/print/source-generation guards integrated through `2c57427`; full PDF unit regression is running and affected browser cases must be rerun against that final source.
- At `225a273`, all PDF unit tests passed: 1212/1212 across 153 files. The literal translation validator now recognizes real TypeScript plural calls with an explicit count and complete English one/other keys; 25 validator regressions retain unknown-key rejection. No locale changes were needed.
- Follow-on Firefox dev run at `dcae437`: 7/8 passed (heading outline, all page tools, both XFA cases); Save As reading restoration exposed a genuine pending-restore versus fit-width layout-effect race. A real PDFium mounted regression reproduces the bug; repair is in progress. This failure is not classified as an environment limit.

### Integrated follow-up — 2026-10-10 04:57 UTC

- Save As/reopen reading-position bug is fixed through `c266714`; root Firefox
  reading/comments rerun at `17f068b` passed 4/4, with exact 1300px restoration,
  1.5 zoom and unchanged source bytes. The earlier failed case above is superseded.
- Full PDF regression at `b3d29e6`: 1240/1240 in 155 files. Later agent form/note
  integration and mounted-agent lifecycle at `2fc9298`: 13/13 focused tests,
  PDF Svelte 0 errors/0 warnings and TypeScript passed; a new full regression is due.
- Shared AI runtime/RPC and reviewed Sol translations are integrated. Root checks
  at `8b2df34`: ai-web 147/147, platform 69/69, web endpoint 6/6; ai-web types pass.
  These are component/runtime checks, not completed production 9b acceptance.
- Shared panel isolated Firefox host at 4174 passed three assertion groups for
  280px Arabic/Hebrew layout, live focus/theme/draft and explicit mocked-provider
  Send. Production visual dock remains Claude-owned; source/session host plumbing,
  Docs/Sheets/PDF full adapter coverage and batch-queue parity are in progress.
- Actual translation invocation was gpt-6.1-sol/xhigh, although transfer PLAN asks
  for high. Do not label it high. Fast mode is not exposed or verifiable. No real
  provider credentials/calls, push, deployment or publication have been used.

- Final pre-checkpoint PDF regression at `393546a`: 1251/1251 in 157 files;
  web unit regression at `2fc9298`: 78/78 in 15 files. Logs are retained in the
  checkpoint status. Later worker changes require their affected checks again.

- `knip` audit at `72d4001` ran successfully as a diagnostic and exited 1 with
  findings: 72 unused files, 14 dependencies, 21 devDependencies, 104 unlisted
  dependencies, 11 unlisted binaries, 539 exports, 247 exported types and 4
  duplicate exports. This is not a clean pass. Dynamic locale imports, test hosts,
  upstream engine APIs and Claude-owned consumers require classification before
  deletion. Raw findings are retained in `handoff/dot/evidence/`; no dependency or
  feature was removed solely from this report. Offline attempt had no cached knip;
  normal registry acquisition succeeded, so this audit is not environment-blocked.

### Integrated follow-up — 2026-10-10 05:30 UTC

- Root web unit suite after live-policy host guard: 122/122 across 19 files. Web TypeScript and Svelte check pass. Earlier 05:19 test-only Reply typing failure is fixed, not an environment issue. Whole-repository typecheck is due again after current locale integration.
- Root shared AI suite after trusted PDF locale loader: 284/284 across 22 files; TypeScript passes. All 20 non-English PDF preset dictionaries received Sol linguistic review; root validates structure only.
- Mounted PDF now forwards acknowledged host output authority, with a reproduced failing mount test then 38/38 integrated mount/output/page-order/nested tests passing.
- Selective page-order undo preserves later manual rotation and inserted pages. Other tail-only operations remain mandatory unfinished whole-run undo work, not an accepted scope reduction. Mixed source/output and multi-iframe undo still need actual coordinated mutation reservations.
- Docs format entry points and Sheets real lazy-WASM adapter are under integration. The Claude-owned visual dock and unavailable converter consumers remain explicit cross-owner dependencies.

- At frozen `d59625c`, whole-repository `npm run typecheck:all` passed; full PDF regression passed 1335/1335 across 167 files. Subsequent Docs format, Sheets adapter, nested AI integration and cleanup commits require affected checks again.
- WebKit 26.5 now launches with extracted official Debian user-local libraries and passes a DOM smoke probe. Application browser acceptance remains pending. Tauri preflight version probes pass, but transitive pkg-config closure still lacks xi metadata; no native build success claimed.

### Cloud integration — 2026-10-10 05:51 UTC

- Confirmed 05:35 cumulative checkpoint: `libfile_5b1fb9d3594c819183e672508846b0ef`, 1,681,370 bytes, SHA-256 `2636427fc40fc84473e1e0df22133e8926613e5e8502f37e095b193855420a4b`; CRC/payload hash and original base verified. Captured 24 branches/21 worktrees including WIP after all writers paused; workers resumed after upload. Latest two and initial Library files retained.
- Removed nine completed, clean worktree copies only after matching their HEAD/index/work trees to that confirmed backup; all Git branches retained. Reclaimed 4,581,445,632 bytes. Audit in `handoff/dot/inactive-worktree-cleanup-0547.json`. Active source and Library backups were not removed.
- WebKit application tests now pass: PDF12/12, Docs8/8 at application snapshot38c972b plus loader-only fix. Native desktop library tests6/6 at59436b8 pass after official user-local dependencies and Cargo cache setup. Production frontend/bundle/GUI acceptance is still separate.
- Root Docs formats39/39 across three selected files and Sheets shared adapter39/39 across five files pass. The initial Sheets npm wrapper stopped because its Cargo pretest lacked the configured PATH; direct Vitest with verified generated WASM passed. This does not claim that wrapper's native prerequisite run passed.
- Root web135/135, platform77/77 and Web types pass. Word macro/template routing, MIME types, PWA/desktop associations and pre-write mismatched-extension rejection are integrated; native route tests4/4 and desktop script tests15/15 pass.
- Whole lint at59436b8 passed with0 errors/10 existing warnings. The later whole typecheck session was interrupted after xlsx-gateway with unavailable process receipt; no pass is claimed for that attempt. The prior complete whole typecheck atd59625c passed. A final fixed-source rerun remains required.
- PDF actual entry controls and authoritative mounted output locks are now connected; mounted lock/entry/native reservation regression20/20 passes. Final types and full affected regressions remain pending after the ongoing staged mixed-undo work.

### Cloud integration — 2026-10-10 06:02 UTC

- At cb28fd1, focused PDF entry/prepared adoption tests passed 20/20 and web tests passed 152/152. At 642c5cf, Sheets shared-agent tests passed 64/64. Desktop verification scripts passed 23/23. Subsequent mixed PDF integration requires affected reruns. Native desktop library evidence (6/6 at 59436b8) is retained under handoff/dot/evidence.
- Three more bounded production-build diagnostics failed with SIGKILL. Byte-equivalent deferred-template fixtures pass 14/14, but this does not certify a full build. Only the heavy slot was exclusive; smaller worker process activity and aggregate host memory were not independently established. No exact memory quota or sole kill cause is claimed. Production configuration remains unchanged.
- Independent transaction review found three genuine remaining protocol bugs: a pending acquisition can acknowledge release before late cleanup succeeds; an indeterminate acquisition can lose its cleanup participant at the host boundary; synchronous output teardown can reenter release before the durable commit receipt is installed. These must be repaired and regression-tested before mixed atomicity is accepted.
- Sheets selective names/protection/basic format inverses are integrated. Formula rewriting after sheet rename has an intentional failing draft regression in the Sheets worktree. Broad command/journal reservation remains incomplete; do not advertise full-family mixed atomicity.

### Cloud integration — 2026-10-10 06:25 UTC

- Confirmed cumulative checkpoint 06:05: `libfile_9537b2ceb13c8191b338d1dae0cf664c`, 1,960,907 bytes, SHA-256 `6daf3be54dd4a39ad5282869442254ae96dfa43041ae1a7b6db7b79533ac4031`. Captured 28 branches/16 worktrees including intentional failing Sheets draft after all writers paused. CRC, payload hash and immutable base verified; regular checkpoint, not a new fresh restore.
- Controlled quiet build at application `59436b8` plus guarded diagnostic overlay passed in 262.1 seconds. Artifact check passed: 55.8 KiB initial Brotli JS under 150 KiB, six editors lazy, 7,859 files/462,162,442 bytes, all 3,369 templates. All 7,648 previously emitted files were byte-identical. This supersedes the blanket build blocker but does not certify latest source or a supported normal build profile; that profile is being integrated.
- Production Firefox focused Docs gate passed 11/11 on that exact artifact. Full 195-case Docs Firefox sweep is ongoing; WebKit follows after the next checkpoint. Chromium remains blocked. Earlier development-preview passes are not substituted for this production evidence.
- Whole typecheck at `4110112` passed using offline npm/update-notifier disabled. The first 06:13 run lost its process receipt during a denied npm registry request and is not counted. PDF full suite at `44e6fef` passed 1387/1387 in 174 files. Later integrated attachment/formula/export changes: web162/162, Sheets75/75; PDF/Sheets/Web affected typechecks pass at `c12d96d`.
- The three original host reservation defects are repaired with regression tests. Independent review additionally reproduced reentrant PDF cleanup during observer publication and is investigating strong-prepare cleanup-success reconciliation; final atomicity acceptance remains open until these are resolved.

### Owner delivery order — 2026-10-10 06:30 UTC

Finish all cloud-feasible GladOffice implementation and verification, then upload the final cumulative result, restore instructions and precise local acceptance list to Library and confirm persistence. Only after that delivery, resume the previously paused CJK font-repair queue with six requested gpt-6-astra/xhigh workers. Font work stays paused meanwhile; recover its existing checkpoints rather than restarting batches.

### Integration before 06:35 checkpoint

- Docs derived export lifecycle fix is integrated; root focused/adjacent tests pass120/120. Runtime export-disposal companion is already integrated. Actual native dialogs and later-source browser rerun remain pending.
- Supported explicit low-memory profile is integrated; root profile tests9/9 pass (includes helper verification). Latest-source full build remains due. No asset or budget reduction.
- Firefox production Docs acceptance on frozen59436b8 diagnostic artifact passed195/195, plus focused11/11; all87 layout/language cases passed. Full static artifact hashes remained unchanged. WebKit has not yet run its full production scope.
- PDF live-model reserved undo and observer-drain safeguards, and host terminal/unknown-acquisition cleanup fixes are integrated. Their latest focused checks need the root rerun after this join. Selective decoration/geometry inverses and Sheets public native/journal reservation remain unfinished features.

### Owner requirement — mobile usability (2026-10-10 06:39 UTC)

- [ ] In the later verification/implementation phase, check that owned Docs and PDF interfaces remain usable on narrow phone screens. Do not interrupt current transaction/inverse fixes for this work.
- Docs already has folding mobile ribbons and passed the phone portion of the 87-case, 21-language Firefox production layout matrix on the frozen artifact. This does not prove every dialog or touch workflow.
- PDF has not yet received a complete narrow-screen acceptance pass. Audit toolbars, dialogs, side panels, selection, touch targets, keyboard/focus and save/cancel flows at representative phone widths; repair owned interface gaps and retain precise unverified items.
- Preserve document/canvas content and desktop functionality. Do not equate legitimate document panning with application controls overflowing the viewport. Respect Claude-owned shell UI boundaries; supply concrete integration requests where needed.

### Cloud integration — 2026-10-10 06:45 UTC

- Confirmed 06:35 cumulative backup: `libfile_a1f700f75ad88191bc0afb4a7a0fbd2e`, 2,277,494 bytes, SHA-256 `ea04038c45b752496ec712e298914eb97d38bf910ce1a8a6a009bb5e9b885901`. All writers paused; 31 branches and 19 worktrees captured; ZIP CRC, immutable base and payload hashes verified. Regular checkpoint only; fresh restore remains due at the next milestone/final delivery.
- Full PDF suite at `ca61a8f7c4a90948f2a3550a0dc18a0668db721a` passed 1,401/1,401 tests in 176 files, 178.63 seconds, exit 0. Raw log is retained at `handoff/dot/evidence/pdf-full-0641.log`. Canvas-environment warnings remain visible in the log. Subsequent inverse implementation will require affected reruns.
- Independent staged-PDF transaction review at `397d6ea` found no remaining defect in the bounded acquisition, observer-drain, cleanup retry and export-retirement scope. This does not close the unfinished selective decoration/geometry features or Sheets public reservation.
- Production WebKit acceptance found a real header-distance focus failure; investigation and unchanged isolated reproduction are in progress. Do not classify this as the Chromium environment blocker or claim a full WebKit pass.

### Cloud integration — 2026-10-10 06:59 UTC

- Public Sheets rename reservation and source-lifecycle quiescence integrated from `536af4b`; root shared-agent tests pass 100/100 in 11 files at `2a018a7`. Whole-run cell undo still has a separately reproduced reentrant target-loss defect under repair; broad atomic capability remains unadvertised.
- Resource-preserving PDF object snapshots, bounded geometry inverse backend, and selective removed-decoration restoration integrated. Root four-file native/adapter regression passes 49/49 at `94925d2`; preserves saved pixels, alpha, clipping and later unrelated edits within documented plain/unsigned/resource-budget limits. Geometry adapter wiring and selective page sequence/redaction inverses remain in progress.
- Narrow PDF pointer-cancellation defect reproduced and fixed: a canceled touch-style pointer no longer commits Link/Sign/area-redaction gestures. Root mounted-pointer tests pass 5/5 at `61846e4`; synthetic DOM events do not prove real-device touch acceptance. Broader mobile plan is in `handoff/dot/mobile-acceptance-plan.md`.
- Production WebKit sweep on the unchanged frozen artifact: 160 passed, 3 failed, 32 not run at fail-fast. All three failures reproduce unchanged alone: header-distance Enter focus, native clipboard bold preservation, and contextual picture ribbon after Crop cancellation. All 87 combined desktop/phone/21-language layout cases passed. Header-distance fix is integrated with 126 worker unit regressions; rebuilt production browser acceptance is still required. Clipboard and picture failures remain under diagnosis.

### Cloud integration — 2026-10-10 07:23 UTC

- Confirmed 07:05 cumulative Library backup: `libfile_4b1cb8041e548191b9323a4edb0d8f84`, 2,528,093 bytes, SHA-256 `d4d8f3e0486f56c598bc0019054452a8fa5992ef7513ad92789325e9f86e84f0`; 33 branches/11 worktrees, all six writers paused, CRC/base/payload verified. Regular checkpoint, not fresh restore. All writers resumed after confirmation.
- Whole typecheck passed at `8517a70` with offline npm and update notifier disabled. Root selective resize/decoration checks passed 31/31 at that source. Later changes require affected checks.
- Latest ordinary supported-profile `npm run build:web` passed at `de1f274d07aed4151727d4a227c45b23505c5993` with all six worker consumers explicitly paused. Runtime 257.10 seconds, exit 0, child peak RSS 5,437,092 KiB; `check-web-build` exit 0: 58.7 KiB initial Brotli JS under unchanged 150 KiB budget, every editor lazy, complete static output. Final distribution: 7,921 files/462,373,500 bytes; complete path/size/SHA manifest hash `3f9a5129d086480ec213fb25cc5db382c68ac4ab79f7ea43d35e69947aa34a89`. Root dist is frozen for repaired-source browser acceptance. The initial 07:16 launcher failed before running npm because `/usr/bin/time` is absent; the separate 07:17 Python-measured run is the successful evidence, with unique logs retained.
- Integrated Docs crop-cancel EditorView focus fix from `818df61` (worker 86/86, types/lint), and native resource collision/technical-mark repair from `1cca970` (worker 22/22, types/lint). Both are included in the new build; production browser acceptance is running separately.
- Docs QA verified the trusted rich-clipboard loss in an app-free WebKit/WPE control: HTML is written during copy, but trusted paste supplies no HTML/types before Docs parsing. Preserve failing native-clipboard acceptance for local WebKit; do not substitute synthetic rich paste. Styles passed unchanged in isolation; original failure was an update notification overlapping its button. Shell layout remains Claude-owned.

### Verified milestone backup — 2026-10-10 07:39 UTC

- Saved `gladoffice-backup-20261010T073500Z.zip` to Library `libfile_97d03a1c204081919e0a8f2c29a082c0`: 2,822,236 bytes, SHA-256 `0cdb6d99a8139f1adca0c1f544dd17c7c8175cf47f2861dad17528ca4625573a`. All six lanes acknowledged pause. CRC, immutable base and payload hash passed.
- Fresh restoration in a new directory passed, then independently compared all 34 branch committed trees and all 12 worktree index/working trees with the ZIP manifest. Every hash matched, including intentional failing review tests and unfinished drafts. Verification receipts are retained under handoff/dot/evidence. Removed only that generated verified restore copy after Library persistence; reclaimed 6,203,859,973 bytes, preserving live work and all Library backups.
- Initial checkpoint correctly refused the reviewer's detached HEAD before producing an archive; attached unchanged clean review HEAD to codex/sheets-inverse-review and retried. No source content was discarded.
- Mobile browser checks reproduce three en/390 layout gaps: oversized persisted Docs navigation pane, overflowing multilevel list fields, and PDF tabs without a reachable scroll strip. Two remaining PDF flows await their slot. Bounded Docs/PDF-owned fixes are assigned; shared shell/UI styles remain excluded.
- Independent Sheets review has two real data-loss/history findings at d028817: 104-cell format history exceeds callback registry capacity; rename inverse overwrites an accepted interceptor-staged manual formula. Draft author fixes are preserved, not yet independently verified. Property-containing whole-run reservations and full staged mixed-output capability remain unfinished.

### Narrow-phone follow-up — 2026-10-10 07:48 UTC

- [ ] PDF panel layout on actual frozen production en/390: Properties spans x=198..438 and fixed side panels leave no usable document stage. The edit/Find/save flow is blocked before it reaches Find or save; those later actions are not counted as tested. Evidence is in the mobile lane's remaining-flow report. Assigned bounded local PDF panel/App layout fix; document lifecycle, mutations, geometry, save and AI wiring remain outside this UI change.
- [ ] Original mobile fixes in Docs NavigationPane, DefineMultilevelDialog component-local grids, and PDF Ribbon tab scroller are drafted, not yet browser-accepted. Preserve desktop saved preferences and expose all narrow controls; shared shell/UI styles remain untouched.

### Cloud checkpoint — 2026-10-10 08:05 UTC

- Saved `gladoffice-backup-20261010T080500Z.zip` to Library `libfile_32d519f035c88191bd5af155e5181cae`: 3,012,172 bytes, SHA-256 `eaf2832d41d8fa5555fe2cd7fa0a0df08039ea573e0fd7050e6c80020ac7577d`. Captured 35 branches and 13 worktrees, including uncommitted review and implementation drafts, after source writers paused. CRC, immutable base and payload hash passed. This regular checkpoint was not freshly restored; the 07:35 checkpoint passed independent fresh restoration at 07:38. Initial input and all confirmed Library backups remain retained.
- The isolated native build continued only in ignored generated output while source/report writes were frozen. It ended at 08:05:55 with unresolved `sd_listen_fds` / `sd_is_socket` references from the local static DBus library; no installable package was produced. This is a native dependency-link failure, not a successful packaging result. The library worker is checking the missing user-local DBus shared-library link and a bounded link-only probe before another build.
- After confirmed upload, all six project lanes resumed. Focused tests are permitted again; another heavy native/frontend build requires a coordinated slot. Mobile Properties, PDF graph/sequence inverses and Sheets property drafts captured here still require their pending tests and integration.

### Integration follow-up — 2026-10-10 08:17 UTC

- Integrated selective PDF graph hardening, page insert/delete/duplicate backend and exact Unicode redaction scope. Independent graph review reproduced five baseline failures and passed 19/19 after canonical 27b6a80. Worker native resource/geometry/graph/sequence aggregate passed 53/53; redaction scope/content/protection passed 17/17. Live sequence and redaction adapter wiring remains unfinished; integrated-root affected checks are due after the native quiet slot.
- Integrated Sheets property-containing source authority from fed2b88: worker targeted 73/73 and legacy journal 81/81, types/lint passed. Independent earlier cell/rename regressions passed 4/4. Strong mixed source/output adoption remains an engineering boundary, not an environment failure; requirements are in docs/spec/sheets-agent.md.
- Integrated all four mobile layout fixes plus desktop breakpoint preservation: worker Docs 46/46 and PDF 11/11, app/E2E type checks and focused lint passed. Two browser touchscreen cases are written but not executed. None of these new layouts is yet accepted against a rebuilt production artifact.

### Native build and independent review — 2026-10-10 08:34 UTC

- Actual unsigned Linux deb build succeeded on product baseline de1f274, with approved jobs=1/LTO=off/codegen-units=16 after fixing a missing user-local DBus SONAME link and reclaiming reproducible caches. Package GladOffice_0.1.0_amd64.deb: 338,038,064 bytes, SHA-256 ddc10aa7009994fded292c08a6badfed5b644d2a67b6fe98a506e06ca3f21b10. Existing verifier 10/10; supplementary ELF, modes, icons and payload checks passed. It was not installed or executed. Its separately built frontend is not the root browser-tested artifact. GUI, actual association handling and Ubuntu compatibility remain pending.
- [ ] Desktop packaging follow-up: include custom .gladoffice shared-MIME XML and separately inspectable documentation through bundle.linux.deb.files with test-first verifier coverage. Existing license/NOTICE documents are already embedded in the frontend; absence as loose /usr/share/doc files is not proof of missing embedded license content. Exact evidence/commands are in handoff/dot/linux-package-status.md.
- Whole-repository typecheck passed at 08750f0 (169.57 seconds, exit 0). Retained npm configuration warnings are not hidden; Svelte reported zero diagnostics. Later edits require affected verification.
- [ ] Independent PDF review closed the created-decoration manual blend-mode loss after 9aca853 and passed the affected 90-test slice, but found three new real patched-resource-container conflicts (edited original font, rebound font name, pruned name). Owner reproduced 3 failures / 5 passes and has an unrun repair. Keep these open until independent replay.
- [ ] Independent Sheets review confirmed whole-run undo of a valid three-step sheet-name swap restores names but corrupts imported and later manual formulas/journal by losing sheet identity. Reproduction df746f8 and evidence f276215 retained on codex/sheets-property-review; original adapter owner reactivated. This is a product defect, not an environment blocker. The second initial review failure was an invalid test setup which cleared a formula through setValues and is not counted as a product defect.

### Verified cumulative backup — 2026-10-10 08:41 UTC

- The 08:35 checkpoint is confirmed in Library: libfile_9af85e0ed0cc81919f7179cea2476f91, gladoffice-backup-20261010T083500Z.zip, 3,305,504 bytes, SHA-256 1df3036cba512ca74ed145b89b9c303ba65bc2653df5389763454bbe3f1d25e5. CRC/base/payload checks passed. A fresh restore independently matched every committed tree, index and working tree for all 36 branches and 12 worktrees, including failing review tests and uncommitted fixes. Workers resumed after confirmed upload.
- Three clean inactive duplicate worktrees were removed after matching them to that confirmed backup; all branches and Library copies remain. The separately generated fresh-restore directory was removed only after verification, reclaiming 6,586,269,696 bytes. Audits and exact worktree recreation commands are retained under handoff/dot/evidence. The preliminary local-only ZIP was never uploaded; only the readable finalized status version is the confirmed backup.

### Integrated inverse validation — 2026-10-10 08:48 UTC

- Full PDF suite passed 1,560/1,560 in 192 files at f5f32a8, 181.92 seconds, exit 0. Raw log and SHA/source receipt are retained. Canvas-environment warnings remain visible. This includes the latest graph repair, redaction/decoration and page-sequence adapter plus independent review regressions; production/browser acceptance is still due.
- Independent PDF review closes six reproduced defects within its bounded scope: final graph/decoration review 48/48 and affected slice 85/85, types/lint passed. No claim is made for full-product or later-source acceptance from that review alone.
- Sheets rename-cycle repair dc85a3e integrated: collision-free native rename steps retain stable sheet identity and source authority, preserve manual formulas/journals and support native undo/redo. Author 83/83 focused tests, types/lint; independent exact-source replay 14/14 passed, with review types/lint still finishing. Root affected rerun remains due.
- Full-repository lint at f8e72f3 passed with zero errors and ten retained warnings. Later source changes require affected lint again.

### Verified checkpoint and new artifact — 2026-10-10 09:08 UTC

- Saved gladoffice-backup-20261010T090500Z.zip to Library libfile_5c6fd2418d1881918976ce014e78552b: 5,072,103 bytes, SHA-256 500e1848abc35c0ee1e5210ab8084ce5c025087c6e04d228d3d0e36bd87861fd. All writers paused; 41 branches and 14 worktrees, including translation/spec drafts, captured. CRC/base/payload/status checks passed; regular checkpoint, latest fresh restore remains 08:35. Writers resumed after persistence. Initial and prior Library backups retained. Four clean inactive duplicate worktrees were then removed after matching committed/index trees to this backup, preserving branches and recording recreation commands; reclaimed 2,564,157,440 bytes.
- Root 191d89a: whole typecheck passed in 166.38 seconds; lint zero errors / ten retained warnings; desktop scripts 40/40; Sheets shared-agent tests 138/138 in 15 files. Raw logs and source receipts retained.
- New production build at 3afb3ea passed in 261.09 seconds with the supported low-memory profile and correct Cargo environment. Exact artifact version 1497369eacb9adfb; 7,921 files / 462,412,370 bytes; all-file manifest SHA-256 ce5886ad6dd88fd9a70345e821e19aacb8c9f06bf578c66c6f257e0d54cda10a. check-web-build passed, initial Brotli JS 60,145 bytes under the unchanged budget. Earlier launcher omitted Cargo PATH and failed required notice generation; its failure is preserved separately. New artifact is frozen for phone browser acceptance, not yet accepted.
- Native empty-profile app execution was attempted against the older package and aborted with GTK no display, exit 134. Authenticated, TCP-disabled Xvfb could not establish listening sockets; ptrace was denied, so exact socket errno remains unverified. No bypass attempted. Accurate Ubuntu commands and current limits are in handoff/dot/linux-runtime-status.md. Latest-source native package rebuild and actual GUI/save/association acceptance remain due.
- Required stale security/HANDOVER cleanup, nineteen existing README translations by Sol 6.1 high, and bounded dead hosted-provider cleanup are in progress. Provider source cleanup is distinct from an active web network defect. Additional bounded Sheets format inverses are being assessed/implemented separately from the unresolved strong mixed source/output publication boundary.
- Docs automatic PDF/page-image export still lacks a production PDF-byte backend preserving mixed paper sizes, fonts and text. Existing Print or HTML/JPEG raster export does not satisfy this capability. Claude's current doc/odt/rtf converter contract does not promise PDF. Keep this as an implementation dependency with a concrete contract; do not classify it as an environment-only test gap.

### Final-scope cleanup and phone follow-up — 2026-10-10 09:34 UTC

- Removed dead hosted-provider catalogs, proxy attribution and implicit provider substitution while preserving usable direct BYOK protocols and required inert compatibility contracts. Provider tests 404/404; five expected red regressions and exact logs retained. Aggregate typecheck passed at 6ea256a in 170.87 seconds. Consumer slices at 5e33b26 passed Docs 423/423, Sheets 25/25 and retiring Slides 24/24; no compatibility feature was developed.
- SECURITY.md and HANDOVER now distinguish current web/Tauri boundaries, true missing capabilities and verification limits. Sol 6.1 high was requested for all nineteen existing README translations; source hash and mechanical validation are recorded. Root third-party notices now match the verified browser artifact's complete 811-component inventory byte-for-byte.
- Production artifact 14c4168 / fce06ce10adc39a8 built successfully in 253.34 seconds, with 7,921 files / 462,416,655 bytes and 60,133 initial Brotli JS bytes. Full-file manifest SHA-256 fccaaa034c9e56602e77bde16c80f332f9a5730754d5a17e48f708b9a2fa8b5e. Full PDF suite at deb8e8d passed 1,577/1,577 in 194 files / 190.58 seconds; native-canvas warnings remain visible.
- Tiny PDF image selection at 10% zoom was a real geometry bug: padded 8px hit area was being committed as document size. Three mounted real react-rnd regressions failed before repair; 51 focused tests then passed. Current production en/390 PDF flows all pass, including unchanged bytes after selection/cancellation, Properties, Find and saved edited text. This is three flows, not all mobile widths/locales or a full PDF browser matrix.
- Docs navigation, Find/Replace/Go To, list/bullet/number/multilevel and Indents progressed through their repaired sections. Two later en/390 blockers remain: Styles pane controls covered by an open folded ribbon flyout, and Font dialog checkbox row overflow. These remain pending diagnosis/bounded repairs; no full mobile acceptance is claimed.
- Sheets bounded number-format inverses and exact native acknowledgement guards are committed on the author branch with 89 focused and 83 legacy tests passing, but independent replay remains pending and the slice is not yet integrated. Larger ranges remain tail-only under existing budgets; manual calls are unchanged. Other structural/layout/border/rich-fill limits and strong mixed source/output publication are recorded separately.

### Integrated verification — 2026-10-10 09:51 UTC

- Bounded Sheets number-format selective inverses and exact native/journal guards are integrated. Independent review passed 15/15 new cases and 56/56 combined affected tests; no bounded product defect was found. Root shared-agent regression at 573eda8 passed 169/169 tests across 18 files in 40.15 seconds. Larger ranges remain tail-only; other format/structural families and strong mixed source/output publication remain separately documented implementation gaps.
- Aggregate typecheck at 573eda8 passed in 170.12 seconds. Aggregate lint passed in 49.80 seconds with zero errors and ten existing warnings. Raw logs and source-specific receipts are retained under handoff/dot/evidence/root-final-_-0942._.
- Docs Font dialog phone wrapping and the folded Styles ribbon Escape interaction regression are integrated. The latter preserves the specified persistent folded-group behaviour; the test now dismisses that group using real Escape before using the pane. Latest production acceptance remains pending a fresh artifact.
- PDF production browser runs on frozen 14c4168 reached all 39 distinct non-mobile cases on both Firefox and WebKit across full runs and isolated replays. Two harness issues are recorded: stale page coordinates after comment-margin reflow, and immediate geometry inspection before ResizeObserver repacking after a locale change. Test-only repairs preserve saved annotation/content assertions, the 11px card gap and existing timeouts. Both-engine repaired margin regression is running; this is not yet a clean single-run full matrix on the final source.

### Native atomic-save regression repair — 2026-10-10 10:20 UTC

- Reproduced four real fixed-temp-path failures in seven isolated Rust filesystem tests: unrelated sibling loss, symlink-target truncation, unowned cleanup after failed replacement and concurrent-save collisions. The exclusive per-invocation sibling repair passes 14/14; concurrency also passes 20 additional 64-save runs, and existing launch routing passes 4/4. The Tauri-free helper is the production implementation. Full Cargo integration, package rebuild and installed Windows/macOS/Linux save flows remain separate gates. Exact source, raw red/green logs and commands: handoff/dot/native-save-status.md.

### Separate Linux native notices — 2026-10-10 10:34 UTC

- Added an offline target-filtered Cargo native inventory, distinct from unchanged browser notices: 329 third-party crates plus Rust stdlib, 595 retained legal texts. Seven incomplete published license payloads have version/revision/hash-bound original supplements. Five MPL components include exact source URLs; their locked archives and 66 installed source files were independently byte-compared. Linux before-bundle generation and separate `/usr/share/doc/gladoffice/native-licenses` mapping are source-integrated; strict package payload checks reject stale/wrong-target/missing/altered/extra/symlinked inputs. Focused Node aggregate 57/57, lint/format/diff pass. Fresh native package construction/extraction, system-library/linker and non-Linux license audits, release source-availability obligations and installed GUI acceptance remain open. Report: handoff/dot/native-notices-status.md. Coordinator still needs to add native-notices.test.mjs to the explicit desktop CI script list.

### Cloud integration — 2026-10-10 10:51 UTC

- Shared AI now has real incremental direct-provider SSE transport, a trusted local text attachment reader, and a reusable Docs writer controller. Production shell/picker/writer injection remains a separate Claude-owned integration gap. Mocked protocol/session verification does not claim real-provider or mounted-browser acceptance.
- Independent streaming review reproduced and repaired fail-closed errors involving named SSE errors, JSON error envelopes, duplicate/malformed tool calls, unsuccessful terminal reasons and malformed later fragments. Author tests pass 363/363 and independent tests 43/43, including real session assertions that no editor mutation follows a failed response.
- Independent attachment review reproduced and repaired canceled native reads releasing resource budgets before their unabortable reads settled. Independent tests pass 39/39 and combined tests 152/152; late content cannot enter replacement runs and editor receipts remain correct. Rich Office/PDF extraction remains unimplemented by this text-only port.
- Writer extraction passes 464/464 core and 64/64 affected Docs tests. Stop may offer partial Keep/Discard while authority is valid; external abort/reset/dispose discards and cannot be revived. Visible draft UI and trusted production injection remain unwired.
- Root integration exposed a strict Sheets consumer type error for an explicitly undefined optional attachment capture. The constructor now omits the absent property. At 03326c85, root AI tests pass 495/495, Docs-core 464/464, aggregate typecheck exits 0 in 173.73 seconds, and lint exits 0 in 51.82 seconds with zero errors and ten retained warnings. The initial failed 1043 check and successful 1047 logs are both retained.
- Native atomic save now uses exclusively created, owned sibling temporary files. Four old collision/symlink/cleanup/concurrency defects were reproduced before repair; 14 Rust tests pass. Separate native notice generation covers the locked Linux Cargo graph and original license texts; desktop regression suite passes 57/57. The new notice test is wired into the explicit desktop CI list. Final native compilation/package extraction and installed GUI/OS acceptance remain pending.
- Frozen production 0feb0b / 0cda69b9972b0940 passes all ten English phone cases at 390px and 320px. German context-menu content grows after its initial measurement and overflows the viewport; a bounded observer/re-clamp fix is in progress. German/Arabic and touch acceptance are not complete. The earlier 1023 build ended in SIGKILL without a proven cause; a fully quiet rebuild passed in 260.94 seconds. This artifact predates later AI guard repairs and is used only for the stated phone acceptance.
- Confirmed 10:35 cumulative backup: gladoffice-backup-20261010T103500Z.zip, Library libfile_02152a4ecbe08191bd28eb354edae4b3, 18,869,127 bytes, SHA-256 2a1612ff6db488fb3743c8153d91303bf1ad0fad46545a26a174ed2c82d8f2ac. All writers paused; 50 branches and 12 workspaces captured; CRC/base/payload/status checks passed. This was a regular checkpoint; latest fresh recovery validation is 10:05. Completed clean worktree copies were removed only after their trees matched this confirmed backup; all branch refs and recreation commands remain.

### Verified update — 2026-10-10 11:24 UTC

- Product source `16ed89d8f701a3d3da3d1f7b1ea872f25f25f0f5` builds successfully in 263.89 seconds; production version `c483f1a54739fc14`, 7,921 files, 462,431,569 bytes, initial JavaScript Brotli 60,133 bytes. The build verifier passes. Evidence: `handoff/dot/evidence/production-build-1112-receipt.json`.
- Both new PDF-local fixes are integrated: RTL File menu logical placement and current-page tracking using rendered paper height rather than comment-margin row height. All 29 affected tests and scoped types/lint pass. Fresh production English 390/320 phone flows pass 10/10 with saved-byte assertions and full artifact hash checks. German/Arabic and touch acceptance are still pending; these counts do not accept those cases.
- Latest-source Linux binary compilation and Debian bundling now pass (64.94 seconds and 10.03 seconds), with all 15 actual package checks passing. The 338,583,898-byte package SHA-256 is `791e664a416dd6c80d6d9bbc9a9d6bc01a2921584c6a00460dea86a992e9aa7a`. It includes atomic-save repairs, the custom MIME resource, 13 loose web license files and two separate native notice/inventory files. Evidence: `handoff/dot/evidence/native-final-passed-verify.log` and corresponding completion JSON. The earlier concurrent attempt ended with rustc SIGKILL; the cause is not proven. Its log is retained, and the quiet retry passed without source changes.
- [ ] Installed desktop GUI, real native dialogs/save and OS association acceptance remain unverified. The new package was inspected, not installed or executed. Previous display/socket restrictions and the exact local Ubuntu verification runbook remain in `handoff/dot/linux-runtime-status.md`; static packaging success does not satisfy runtime acceptance.
- [x] Dot 的 PowerPoint 读写（2026-10-10 交付，已审，已接入）：图片重新着色（209）、嵌入字体 EOT/MTX 解码（48，本机 7 个真实字体验证通过）、74 种内置表格样式和六个选项、媒体循环与自动播放。Claude：~~把 `recolorFilter` 接到图片渲染~~（已完成，三浏览器像素核对）；~~把嵌入字体注册给浏览器~~（已完成，三浏览器 E2E）；Dot 的报告在 `handoff/dot/slides-pptx-status.md`
