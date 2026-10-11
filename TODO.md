<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

更新：2026-10-11。工作落在 `next`，`main` 每次随之快进。规则见 [`AGENTS.md`](AGENTS.md)，现状和背景见 [`docs/HANDOVER.md`](docs/HANDOVER.md)，规格见 [`docs/spec/`](docs/spec/README.md)。

本文件只记**还要做的事**和**要你决定或你自己做的事**。做完的事看 `git log`；2026-10-11 之前的完整台账（各阶段明细、Codex/Dot 的验证记录、云端整合日志）在标签 `archive/ledger-20261011` 里：`git show archive/ledger-20261011:TODO.md`。

**禁止 push，禁止部署。**

## 正在做

- [ ] Codex 成果审查（用户要求，2026-10-11）：按顺序 ① 整理本文件和 `docs/HANDOVER.md`；② 扫描并删除死代码；③ 分块审查——安全、会丢数据的路径、Docs、PDF、AI 面板加 Sheets 和外壳、PowerPoint 读写（并行 Opus 子代理，各自独立工作区，只出报告；问题由 Claude 核实后修复）；④ 用真实文件（Word、Excel、PowerPoint、PDF 语料）做打开、编辑、保存的往返测试。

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
- `bun run test:all` 会编译 Sheets 的 Rust 引擎测试，`apps/sheets/native/xlsx-engine/target/`（约 1.3 GB）是它的编译缓存。
