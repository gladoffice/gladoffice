<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

更新：2026-10-11。工作落在 `next`，`main` 每次随之快进。规则见 [`AGENTS.md`](AGENTS.md)，现状和背景见 [`docs/HANDOVER.md`](docs/HANDOVER.md)，规格见 [`docs/spec/`](docs/spec/README.md)。

本文件只记**还要做的事**和**要你决定或你自己做的事**。做完的事看 `git log`；2026-10-11 之前的完整台账（各阶段明细、Codex/Dot 的验证记录、云端整合日志）在标签 `archive/ledger-20261011` 里：`git show archive/ledger-20261011:TODO.md`。

**禁止 push，禁止部署。**

## 正在做

- [x] 审查第一轮（2026-10-11）：整理台账；死代码扫描（删约 6,600 行，含 `project-store` 包和 176 条无用文字键）；9 个并行审查（安全、丢数据、Docs、PDF、AI/Sheets/外壳、PowerPoint，以及同一标准审 Claude 自己的 Slides、文件格式、外壳等代码）；7 个修复分支合并。修掉的要点：保存后旧恢复副本覆盖新文件、Slides/Code 保存期间的编辑被标成已保存、`.gladoffice` 连接线和 Docs 粘贴（公式、受保护块）注入、桌面版读写任意路径、AI 错误一律显示同一句、带图片对话每个字深拷贝、PDF 签名文件改提示破坏签名、PowerPoint 编辑后保存需修复（语料 26 份→0）、导出 PDF 遇折行/从右往左文字崩溃、转换器排队卡死、CLI 写坏非 UTF-8 文件等约 70 项；新文字由 Sonnet 子代理译成 20 种语言。验证：类型检查、lint、全部单元测试、构建（首屏 65.2 KiB Brotli）、Chromium E2E 568 通过（失败项均已查明并重跑通过）。
- [x] 审查第二步（2026-10-11，大部分）：AI 通信改为一问一答，一次 AI 操作一步撤销（只有仍是最近修改时才能“撤销 AI”，否则先撤销之后的编辑），AI 输出在后台新标签里打开、各自撤销；删除 `ai-provider` 包、旧 AI 桥接、Sheets 跨标签撤销流程、Docs 的 Electron 宿主层和 React 残留、`packages/ui` 无人用的 React 组件、为未发布版本写的迁移、Sheets `desktop-api.ts` 的 Electron 定义；`EditorContext.exportFile` 改为必填；主题颜色检查覆盖全部样式和 Svelte 文件。合计约删 4.5 万行（源码约 2.2 万、测试约 2.3 万），首屏 JS 65 → 56.5 KiB。验证：类型检查、lint、全部单元测试、构建、Chromium E2E 全量（失败项均已修复后重跑通过）。Dot 重复的 74 种表格样式目录保留：引擎的样式模型缺少导入导出需要的 XML、四角区域和各边框。Docs 的 Zotero 引用保留，桌面版恢复时再看。
- [x] 审查第二步余项（2026-10-12）：PDF 的 AI 撤销改为只能撤销最近的 AI 操作，否则先用普通撤销按顺序撤销之后的编辑。AI 编辑走用户自己的命令，每次编辑是一条普通撤销记录；删除选择性逆操作、回执、预备操作、提交发布和互斥门（源码净删约 4,800 行，测试约 5,800 行）。一个标签里的 AI 运行次数不再有上限。签名文件上的 AI 涂黑会给出提示并拒绝。
- [ ] 审查第三步：逐目录全覆盖的细审（每个审查代理 3,000–5,000 行，报告覆盖率），以 KISS 为主要标准并给出删减方案；跨模块专项（保存竞态、已保存标记、粘贴/导入带入数据、主题色、翻译、资源释放）；测试是否名副其实；规格验收名与测试一致。Codex 与 Claude 的代码同一标准。
- [x] 审查第四步（2026-10-12）：用真实文件做打开、编辑、保存的往返测试。语料是你自己的文件（Dropbox、Desktop、desktop_old 等）和 LibreOffice 的 QA 文件；工具是四个按需运行的语料测试（设 `CORPUS_DIRS` 才跑，见 `docs/spec/architecture.md`「Corpus round trips」）。修掉 8 个问题：Word 段落 `w:line="0"` 或只有显示用格式时每次保存都被重写（会丢文字旁的线条形状）、编辑内容控件里的标题或列表项（如 Word 书目）存出坏文件、在含嵌套表格的单元格里打字不被保存、单元格有修订记录的属性时存出坏文件；PDF 一个坏批注条目让整页批注都不显示；幻灯片里移动后没有图片的对象（OLE 等）被删掉、日期/时间字段移动后格式变成短日期。
- [x] 往返测试发现的 Sheets 打不开的文件（2026-10-12，`apps/sheets/tests/corpus-findings.test.ts`）：约 9–14 MB 的 CSV（导入改写共享字符串表；约 40 MB 以上的仍超过引擎 64 MiB 单个部件上限）；缩进排版的 ods（calamine 0.36.1 仍有此问题，转换前先去掉段落外的缩进空白；转换器按内容选格式，坏文件报真实错误而不是“无法识别格式”）；含图表工作表的 xlsx（图表工作表不能编辑单元格，保存时原样保留）。
- [ ] 往返测试发现、尚未修的问题（各有标为预期失败的测试）：幻灯片里移动 SVG、OLE、图表图片等会改写成普通图片；逐段的全部大写在保存后变成真大写；少数表格在不编辑时也被重新生成（LibreOffice QA 里还有 23 个文件不编辑也重写段落，7 个编辑后正文有变化）。
- [ ] 第一轮留下的小问题：Docs 内部复制粘贴会丢行内公式；`extensions.ts`、`equation.ts` 有重复的 `Modified by GladOffice.` 行；MTX 字体解码在主线程（大 CJK 字体约 6 秒）；超过约 400 MB 的媒体导入会因 base64 过长失败；TIFF 图片不能显示。

## 需要你决定

- [ ] PDF：保存后，保存前做的文字和图片编辑不能再撤销（页面、表单、批注、装饰和 AI 编辑可以）。原因是保存会重建文档。要保留，得先定它和「已签名文件保存必须逐字节不变」怎么取舍，例如只对未签名文件保留，或保存后重放编辑。详见 `docs/spec/pdf-parity-plan.md`「Acceptance (2026-10-11)」。
- [ ] 转换器发布：关于页里 LibreOffice 源码链接的措辞；打包好的 `convert/`（约 330 MB）作为发布附件放在哪里。
- [ ] npm 包 `gladoffice`（CLI 和 MCP，名字目前没人占）：是否发布；约 80 MB 的模板库是否随包（现在不随包，`design create --template <id>` 只在仓库里能用）。
- [ ] 各功能对照表里的 `drop?` 提议（`docs/spec/parity/`：Docs 6、外壳与设计 18、Markdown/HTML 11、PDF 5、Sheets 6、Slides 5），每行写了理由。

## 需要你自己做

- [ ] 建好 GitHub 仓库 `gladoffice/gladoffice` 后推送，第一次跑 macOS 和 Windows 的 CI（`.github/workflows`，从没跑过）。
- [ ] 用真实 API key 测各 AI 服务商的跨域请求（会产生费用）。
- [ ] 在 Chrome 或 Edge 里手动试一次原生文件选择器的原地保存（Playwright 驱动不了系统对话框）。
- [ ] Safari（macOS、iOS）手动检查，包括 Sheets「插入 › 屏幕截图」：本机 Playwright WebKit 播放不了 MediaStream，这条 E2E 在 WebKit 下跳过。
- [ ] 桌面版（你决定暂缓）：恢复时在当前代码上重打 deb，安装后双击一个 .docx 打开、编辑、保存，确认原地保存和文件关联。
- [ ] 翻译都由模型完成，发布前最好有母语者审校。

## 待做

- [ ] 功能对照表复核：`docs/spec/parity/` 是 2026-10-09 的一次性审计，标 `missing` 的行很多后来已经实现（例如 Docs 打开和保存 `.md`、PDF 28 项）。逐行对照现有代码更新状态，真正缺的转成这里的条目。`slides-replacement.md`（137 项完成、2 项放弃）和 PDF 28 项验收已是最新。
- [ ] 手机窄屏：各编辑器的对话框（插入表格、图表、媒体、打印、导出、自定义放映等）在 390×844 下检查，不超出屏幕、能操作。外壳、Docs、PDF、Sheets、Slides、Design、Code & Text 的主界面已有窄屏 E2E（`e2e/web/narrow.spec.ts`）。
- [ ] Sheets 里仍是 React 的部分：查找替换面板、监视窗口、切片器和日程表面板及其字段选择框、图表格式窗格和「选择数据」。
- [ ] Sheets 修改工作簿的行为测试：Goal Seek、Subtotal、Text to Columns、Group/Ungroup、Cell Styles、Merge 菜单。
- [ ] Code & Text：WaveDrom 时序图；Markdown 导出 Word 时行内公式转为 Word 公式（块级公式已是 OMML）。
- [ ] 转换器缩小下载（可选）：去掉 JS↔UNO 绑定、试按需加载（`tools/lo-wasm/`）。
- [ ] PDF 转 Office 时扫描页接已有的 OCR（可选；现在扫描页保持图片）。
- [ ] 发布前：在最终产物上跑 Lighthouse（目标 ≥95）、三引擎全量和 21 语言布局矩阵；对最终产物复核 `THIRD-PARTY-NOTICES.txt`；`SECURITY.md` 补一个经过确认的漏洞报告渠道。

## 已知限制

- 跨格式另存会丢撤销历史和 AI 对话。
- WebKit（Linux）的剪贴板不能带 HTML，对应测试跳过；Playwright WebKit 不能播放 MediaStream，也不能模拟离线导航。
- 本机 WebKit 上 `design.spec.ts` 的「semantic export opens the generated code in Code & Text」失败（Chromium、Firefox 通过），待查。
- 本机负载高时，个别 CPU 密集的单元测试偶尔超时，单独重跑能过。
- Lighthouse 和测速都是在本机回环地址上测的，不代表公网速度。

## 本机环境注意

- `/tmp` 是带用户配额的 tmpfs，长时间 E2E 时 Chromium 会写失败。E2E 请设 `TMPDIR=~/.cache/gladoffice-e2e-tmp`。
- WebKit 需要 `LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu`；pptx 测试里的 OOXML 校验需要 `xmllint`（同一目录下的 `usr/bin`，见 `AGENTS.md`）。
- 新工作区要先 `bun install`，再从主目录复制已编译的 `packages/xlsx-wasm/generated/`（不在 git 里，重新编译需要 Rust 和 wasm-bindgen）。
