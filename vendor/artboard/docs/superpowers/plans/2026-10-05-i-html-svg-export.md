# I · HTML 与 SVG 导出实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任何文档都能导出为像素一致的 HTML 包（演示=可翻页带动画、网站=可滚动多页互链、App=可点原型、设计=静态页）和可编辑矢量 SVG。

**Architecture:** `export/html/` 下：`assets.ts` 把 data URL 抽成文件；`render.ts` 用 `react-dom/server` 的 `renderToStaticMarkup(<PageRenderer/>)` 生成页面片段，并把 `data-link-*` 改写为 `<a>`；`shells.ts` 按 kind 生成完整 HTML（内含 `ANIMATION_CSS` 与 `PLAYER_SOURCE`）；`bundle.ts` 产出文件表与 README/tokens 并用 `fflate.zipSync` 打包。SVG 在 `export/svg.ts`，文字换行通过可注入的测量函数（浏览器用 DOM Range，测试用按 `\n` 切分）。

**Tech Stack:** react-dom/server、fflate、Vitest/jsdom、Playwright（端到端验证）。

**Spec:** `docs/superpowers/specs/2026-10-05-export-animation-longpages-design.md`（I）

## Global Constraints

- 产物结构：`index.html`（首页/首屏/演示）、其余页面 `<slug>.html`、`assets/<n>.<ext>`、`tokens.css`、`README.md`；App 另有总览 `index.html`，各屏为 `screen-<n>-<slug>.html`。
- 字体：用 Google Fonts css2 链接（与编辑器 `fonts/loader.ts` 同一套参数），字重限于 300–800。
- 导出 HTML 不依赖任何外部 JS；仅外链 Google Fonts。
- 不改动画布渲染输出（导出复用 `PageRenderer`）。
- SVG：文字为 `<text>`，引用 Google Fonts；不做文字转曲线。

## Review Focus

1. 链接指向已删除的页面：导出为普通元素（不包 `<a>`），不产生死链文件。
2. 同一张图片在多页多次出现：`assets/` 中只存一份。
3. 页名重复或为空：文件名去重（`about.html`、`about-2.html`），空名用 `page-<n>`。
4. 中文/日文页名：slug 用拼音以外的安全方案（保留 ASCII 字母数字，其余丢弃，为空时退回 `page-<n>`）。
5. 演示 HTML 在竖屏手机打开：等比缩放居中、触屏左右滑动翻页。

---

### Task I1: 资源抽取与静态渲染

**Files:** Create `packages/editor/src/export/html/assets.ts`、`export/html/render.tsx`、`export/html/html.test.tsx`；Modify `packages/editor/package.json`（加 `fflate`）

**Interfaces — Produces:**
- `extractAssets(doc: ArtboardDocument): { doc: ArtboardDocument; files: Map<string, Uint8Array> }`（data URL → `assets/1.webp` 等，同内容去重）
- `pageSlugs(doc): string[]`（与 Review Focus 3/4 规则一致；第 0 页恒为 `index`）
- `renderPageMarkup(doc, pageIndex, hrefFor: (pageId: string) => string | null): string`（`<a>` 包裹带链接元素，外链 `target="_blank" rel="noopener"`）

- [ ] Step 1: 失败测试：同一 data URL 两处 → 1 个文件、两处 src 都改为 `assets/1.png`；slug 去重与非 ASCII；`renderPageMarkup` 中页面链接变 `<a href="about.html">`、指向不存在页面时无 `<a>`、外链带 `rel="noopener"`；输出包含 `data-el-id`。
- [ ] Step 2: 实现并通过；提交 `feat(export): extract assets and render pages to static markup`

### Task I2: 按类型的 HTML 外壳与打包

**Files:** Create `export/html/shells.ts`、`export/html/bundle.ts`、`export/html/readme.ts`；Test 追加 `html.test.tsx`

**Interfaces — Produces:** `exportHtml(doc: ArtboardDocument): Promise<Blob>`（zip）；`buildHtmlFiles(doc): Map<string, string | Uint8Array>`（供测试）

- [ ] Step 1: 失败测试：
  - deck：只有 `index.html`，含每页 `<section class="oab-slide">`、`ANIMATION_CSS`、`PLAYER_SOURCE` 中的函数名、键盘处理（`ArrowRight`）；
  - site：每页一个文件，`index.html` 中导航元素 `href` 指向第二页文件；包含按窗口宽度缩放的脚本；
  - app：总览 `index.html` 含每屏的 `<iframe>` 或链接，各屏文件存在；
  - design：每页一个文件；
  - 所有产物含 `tokens.css` 与 `README.md`，README 列出页面清单与配色。
- [ ] Step 2: 实现：
  - 公共 `<head>`：charset、viewport、标题（文档名 + 页名）、Google Fonts 链接、`tokens.css`、基础样式（`body{margin:0}`）。
  - deck 运行时：所有 slide 绝对定位叠放，`scale = min(innerW/W, innerH/H)`；→/空格/PageDown/点击/左滑 = `player.next()` 否则下一页；←/右滑 = 上一页（终态）；F = 全屏；底部进度条；`location.hash = #n` 可直达；转场用与编辑器相同的 CSS。
  - site：`.oab-page` 宽度 W，按 `innerWidth / W` 缩放，外层高度 = 页面高 × scale，可滚动；页面内元素入场动画在滚动进入视口时播放（IntersectionObserver）。
  - app：每屏居中 390 宽，`index.html` 总览为手机框网格（每屏一个缩放的 iframe + 页名链接）。
  - tokens.css：`--color-1..n`（`designPalette`）与 `--font-1..n`。
  - README：项目说明、文件表、页面清单（名称、尺寸、链接去向）、颜色与字体规范、"给 AI agent 的提示"（这是视觉参考，元素绝对定位，请用语义结构重建）。
- [ ] Step 3: 测试通过；提交 `feat(export): HTML export for decks, sites, app prototypes and designs`

### Task I3: SVG 导出

**Files:** Create `export/svg.ts`、`export/svg.test.ts`、`export/measureText.ts`

**Interfaces — Produces:**
- `pageToSvg(doc, pageIndex, opts?: { measure?: (el: TextElement) => string[] }): string`
- `exportSvg(doc, pageIndexes: number[]): Promise<Blob>`（单页 → `image/svg+xml`，多页 → zip）
- `measureTextLines(el: TextElement): string[]`（浏览器：离屏渲染 `TextBody` 同款样式，逐字 Range 取行顶，切出各行）

- [ ] Step 1: 失败测试：根 `viewBox="0 0 W H"`；形状输出 `<path d=…>` 并带 `transform` 把 0–100 viewBox 映射到元素框；渐变在 `<defs>`；旋转为 `rotate(deg cx cy)`；图片带 `clipPath` 与圆角；文字为 `<text>` 多个 `<tspan x dy>`、对齐（middle/end）、字重、颜色、字间距；组为 `<g transform="translate">`；透明度、阴影（`feDropShadow`）；含 `@import url(https://fonts.googleapis.com/css2?…)`；输出能被 `DOMParser` 解析为无 parsererror 的 SVG。
- [ ] Step 2: 实现并通过；提交 `feat(export): editable vector SVG export`

### Task I4: 导出对话框与端到端验证

**Files:** Modify `components/dialogs/ExportDialog.tsx`、i18n dicts、`packages/editor/src/index.ts`（导出 `exportHtml`、`exportSvg`）；Create `apps/web/e2e/export.spec.ts`

- [ ] Step 1: 对话框加 `HTML`（说明随 kind 变：演示/网站/App 原型/网页）与 `SVG` 两项；HTML 无缩放/透明选项；SVG 支持当前页/全部页。下载文件名 `<文档名>-html.zip`、`<文档名>.svg` / `-svg.zip`。
- [ ] Step 2: e2e：从演示模板创建文档 → 导出 HTML → 用 fflate 解压到临时目录 → `page.goto(file://…/index.html)` → 第 1 页可见；按 → 后第 2 页可见；用网站模板导出 → 首页点击导航元素后到达另一文件。
- [ ] Step 3: 全量测试、typecheck、e2e 通过；提交 `feat(editor): HTML and SVG in the export dialog`
- [ ] Step 4: ROADMAP 记下"SVG 文字转曲线""结构化代码版 HTML 导出"，提交 `docs: roadmap follow-ups for export`
