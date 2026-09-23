# 开发状态记录

## 2026-09-23 更新（已恢复开发）

9 月 22 日暂停时的“恢复后按此顺序继续”清单已处理完毕，全部为本地提交，未推送：

- 9 月 22 日的未提交工作已提交（`2886f04`）。
- 新增：多文档标签页；关闭标签/窗口/网页前提示保存（桌面端用 Tauri `onCloseRequested`，
  修复了桌面窗口关闭时直接丢失未保存修改的问题）；繁体中文界面（构建时用 OpenCC 从简体生成，
  台湾用语修正在 `src/locales/overrides/zh-TW.json`）；表单 JavaScript 计算/校验
  （QuickJS 沙箱 + 专用 worker，按文档手动开启，遵循 `/CO` 顺序，校验失败原子回滚）。
- 界面检查：四种语言、1280×800 与 800×560 截图（`scripts/screenshot-dialogs.mjs`），
  修复了小窗口下“测量”对话框按钮不可见、中文主按钮折行。
- Rust：`rust-version` 改为依赖实际需要的 1.88 并用 1.88 工具链验证；Windows 取消任务不再弹出
  控制台窗口；clippy 零警告；12 项 Rust 测试（含真实 LibreOffice、Ghostscript、veraPDF）通过。
- 文档：README（新工具、桌面外部程序及环境变量、限制、表单脚本、语言）、
  `THIRD_PARTY_NOTICES.md`（DOMPurify、html2canvas、OpenCC、QuickJS）、`CHANGELOG.md`。
- 验证：单元测试 84 文件 / 672 项、Playwright 23 项（Chromium/Firefox/WebKit）、
  typecheck、lint、生产 Web 构建均通过。

最新剩余事项以 `TODO.md` 为准。以下为 9 月 22 日暂停时的原始记录，保留作参考。

---

# 开发暂停记录 — 2026-09-22

用户要求“完成当前的小步骤后就暂停，把进度记录入 todo 或其他文件中”。
已完成当前 PDF/A 验证步骤，随后暂停。恢复工作须等用户明确要求。

## 范围与工作区

- 目标：完成此前剩余清单，包括八项扩展功能；排除真机验证。
- 用户明确要求暂时不 push：不要创建远程仓库、推送、部署网站或发布 release。
- 所有改动保留在本地工作区，未提交；原分支为 `main`，起点 `fdbef83`。
- 项目目录：`~/githubprojects/gladoffice-pdf/gladoffice-pdf`（2026-09-23 迁移）。
- 不要把“功能已实现”表述为“所有工作已完成”。尚未完成最终全量回归和打包。

## 已完成的主要工作

较早的修复已记在 `TODO.md` 的 Completed 部分：CJK 区域及罕见汉字字体、
字体嵌入与 Unicode 提取、文字对象顺序、彻底重写的涂黑删除、加密表单提示文字、
OCR 渲染 worker、浏览器最近文件持久化、Office 转换进度/取消、图标与 CI 修正。
文档修改流水线现在先操作私有副本，成功序列化并重新打开后再提交历史，避免失败污染原文档。

本轮新增：

| 功能 | 主要代码 | 已验证与边界 |
| --- | --- | --- |
| 签名信任、时间戳、离线长期验证材料 | `src/engine/sign/{pki,ltv,verifyDetailed}.ts`、TrustDialog、SignDialog、SignaturesPanel | 显式信任根/证书固定、证书链、RFC 3161 nonce/摘要/时间检查、DSS/CRL；浏览器显式信任流程通过。OCSP 解析/验证路径已实现，尚未单独增加真实 OCSP 测试；不自动联网获取吊销数据。 |
| 文档对比 | `src/engine/compare/`、CompareDialog | 按页码匹配，像素差异、并排、提取文本；4 项 compare/Bates 引擎测试与浏览器流程通过。 |
| Bates 编号 | `src/engine/pdfium/bates.ts`、BatesDialog | 前后缀、起始号、补零、位置和页面范围；旋转及保存验证通过。 |
| 测量 | `src/engine/measure/`、MeasureDialog | 距离、闭合周长、面积、五种单位、比例校准；拒绝自交多边形；保存形状与独立标签批注。之后编辑形状不自动重算标签。 |
| 批处理 | `src/engine/batch/`、BatchDialog | 旋转、水印、连续 Bates、扁平化、压缩；每文件独立事务、取消、失败不消耗编号、同名输出防覆盖、ZIP/JSON 报告。最多 100 文件、输入/输出各 256 MB。已签名文档默认跳过，允许失效须在界面勾选。 |
| HTML 转 PDF | `src/engine/convert/html/`、HtmlDialog | DOMPurify + 限制 CSS + 无脚本 iframe + html2canvas；UTF-8、基础布局及内嵌 PNG/JPEG；按行/图片/表格行和显式分页切片。输出为图片，需 OCR 才能选中文字。5 MB / 100 页上限。浏览器证明不会执行测试脚本或请求外部图片/CSS URL。 |
| PDF/A | `src-tauri/src/commands/pdfa.rs`、`src/platform/desktopTools.ts`、PdfaDialog | Ghostscript 转换，veraPDF 独立验证 1b/2b/3b；三种真实转换通过。原始不合规样本正确返回失败报告，不提供不合规转换文件下载。需要本地工具和 sRGB ICC，不自动安装。 |
| 扫描导入 | `src-tauri/src/commands/scanner.rs`、ScannerDialog | NAPS2 CLI 发现设备/扫描；Windows WIA/TWAIN、macOS Image Capture、SANE/eSCL；参数验证、进度、取消、临时文件清理。只运行了 mock 扫描器测试，未连接或测试真实设备。 |

通用桌面任务管理在 `src-tauri/src/commands/native_jobs.rs`：限并发、私有临时目录、
超时、日志/输出大小限制、Unix 进程组或 Windows taskkill 取消。浏览器端不启用
PDF/A 与扫描按钮。三个语言文件已有这些功能的界面文案。

## 暂停前的验证结果

- 最后一次**完整**单元测试：620 项 / 74 文件通过。
  这是签名扩展、对比/Bates、测量、批处理、HTML、PDF/A/扫描新增之前的结果，
  不代表当前完整工作区已跑过全量测试。
- 签名扩展与文档事务：7 项通过；之前基础签名/保护动作 10 项通过。
- 签名浏览器测试：1 项通过，包括默认不信任、显式信任证书、保存后独立验证。
- 对比/Bates：4 项引擎测试通过。
- 测量：5 项通过，包含 0/90/180/270 度页面的标签外观和保存。
- 批处理 + 测量 + 压缩：12 项通过。
- HTML 安全/分页及翻译键检查：7 项通过。
- 桌面 bridge 及翻译键检查：7 项通过。
- `tests/e2e/advanced-tools.spec.ts`：4 项 Chromium 流程通过（对比/Bates、测量、批处理、HTML）。
- 暂停前 Rust `--lib`：12 项全部通过，包括真实 LibreOffice、取消、mock 扫描器、
  原始 PDF/A 不合规报告、Ghostscript 转换三种级别后通过 veraPDF。
- 暂停检查：`pnpm typecheck` 通过，`pnpm lint` 零错误/零警告；
  lint 修正后的测量/批处理定向回归 9 项通过。
- 最终全量 Vitest、全部浏览器项目、生产构建、Linux 打包仍待恢复后执行。

最近关键日志（`/tmp` 非永久，以上结果已在本文持久记录）：

```text
/tmp/otp-round3-units.log
/tmp/otp-sign-transactions-final.log
/tmp/otp-sign-e2e.log
/tmp/otp-bates-compare-tests.log
/tmp/otp-batch-tests.log
/tmp/otp-html-tests.log
/tmp/otp-native-app-tests.log
/tmp/otp-advanced-tools-e2e.log
/tmp/otp-native-tools-final-tests.log
/tmp/otp-pause-typecheck.log
/tmp/otp-pause-lint.log
/tmp/otp-pause-focused-tests.log
```

## PDF/A 这一步的复现信息

本机 Ghostscript `/usr/bin/gs`，sRGB `/usr/share/color/icc/ghostscript/srgb.icc`。
为开发验证在 `/tmp/otp-verapdf` 安装了官方 veraPDF 1.30.2，Java 21 已在系统中。
没有将第三方工具打包进应用、没有修改用户的默认工具安装。

```bash
GLADOFFICE_PDF_VERAPDF=/tmp/otp-verapdf/verapdf cargo test --manifest-path src-tauri/Cargo.toml --lib
```

安装来源：
- [veraPDF 安装说明](https://docs.verapdf.org/install/)
- [veraPDF 1.30 发布目录](https://software.verapdf.org/releases/1.30/)
- [Ghostscript PDF/A 文档](https://ghostscript.readthedocs.io/en/latest/VectorDevices.html)
- [NAPS2 CLI 文档](https://www.naps2.com/doc/command-line)

工具发现支持环境变量：`GLADOFFICE_PDF_GHOSTSCRIPT`、`GLADOFFICE_PDF_ICC`、
`GLADOFFICE_PDF_VERAPDF`、`GLADOFFICE_PDF_NAPS2`。这些覆盖及平台默认搜索路径需写进正式 README。
NAPS2 在本机未安装；其测试使用临时的假 CLI，不涉及真机。

已修复两个真实集成问题：veraPDF 对“不合规但完成验证”退出码为 1；
Ghostscript SAFER 的 ICC 许可路径必须匹配 PostScript 中使用的相对路径。
继续保持 SAFER，不要通过禁用它绕过访问错误。

## 恢复后按此顺序继续

1. **表单 JavaScript：尚未实现。** 先实现受限计算/校验，再补端到端失败回滚测试。
2. 完整检查现有新增功能，特别是桌面 bridge、对话框视觉/小窗口、French/Chinese 文案。
3. 补正式文档、第三方声明、截图与 release notes。
4. 跑最终全量测试、Rust 检查、生产 Web 构建和最新 Linux 安装包。
5. 更新 TODO 与最终验证记录。继续遵守不 push、不部署、无真机验证。

### 表单脚本实施线索（仅研究，未落地）

- `FPDFAnnot_GetFormAdditionalActionJavaScript` 已由现有 PDFium 暴露，
  事件常量 `14` = validation、`15` = calculation；native getter 已处理加密和字符串解码。
- `src/engine/pdfium/document.ts` 的 `finishSave` 已通过严格 canonical PDF 重写器
  写入 field `/TU`，并使用 `stringEncryptor` 按原对象号加密。可扩展为 field `/AA /V`、
  `/AA /C` 和 AcroForm `/CO`，不能将现有加密字符串随意搬到别的对象号。
- 对共享或间接 `/AA`、删除字段、旧签名、保存/重开、五种加密 fixture 要有回归验证。
- 建议 QuickJS WASM 在专用 worker 执行，CPU/内存/栈上限加 worker 超时；
  不可在主页面或普通有网络权限的 worker 中直接 `eval` PDF 脚本。
- 研究过 `quickjs-emscripten-core` + `@jitl/quickjs-wasmfile-release-sync` 0.32.0，
  `newVariant` 可配置 `wasmLocation`/`wasmMemory`，支持 `setMemoryLimit`、
  `setInterruptHandler`、`setMaxStackSize`。这两个探索性依赖已移除，当前没有未接入的 QuickJS 依赖。
- 建议首次仅支持显式启用当前文档后的 calculation/validation：`this.getField(name).value`、
  `event.value`、`event.rc`，明确不支持的 Acrobat API，不执行文档打开/网络/文件操作。
- `formActions.setValue` 经 `runDocumentOp` 修改私有文档，适合集成验证失败原子回滚。
  `FormLayer` 使用 uncontrolled 输入；校验失败后需把控件显示恢复为原字段值，不能只回滚 PDF。
- `/CO` 顺序、依赖计算、重新计算、reset/XFDF 导入路径和用户显式启用开关都要覆盖。

### 收尾时不要遗漏

- 新增 DOMPurify 3.4.15、html2canvas 1.4.1 的第三方声明；已添加的 PKI.js/ASN1.js 声明保留。
- Cargo 新增 tempfile 3.27.0 后应核对 `rust-version = "1.80"` 与锁定依赖的最低版本；
  本机当前编译器通过，不等于已经验证声明的最低版本。
- 本地旧 debug `.deb` 不包含本轮最新功能，必须重建后才能作为成果交付。
- 签名吊销数据只支持显式导入离线材料，不要描述成自动在线吊销验证。
- 字体资产较大（含约 30.7 MB RareHan），要复核最终桌面包及 Web 按需加载策略。
- `scripts/__pycache__/` 是构建字体脚本产生的缓存，不属于源代码；暂停时已清理。
- 原生 Windows/macOS 路径和真实扫描设备尚未运行，不能写成已验证。
