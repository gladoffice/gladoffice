# HTML/SVG 导出、动画、长网页、整体换色、新图标、多页网站与 App 模板 — 需求与决策

日期：2026-10-05 · 状态：已定稿（用户批准，要求一次做完、中途不再询问） · 计划见 `docs/superpowers/plans/2026-10-05-{f,g,h,i,j}-*.md`

## 用户需求（原话要点）

1. 演示文稿要能导出成**真正的演示 HTML**：能翻页，有飞入之类的特效 → 要做动画。
2. 所有类别都应能导出 HTML 和/或 SVG；App 设计也要能导出 HTML。
3. 导出 HTML 的目的之一：让 AI agent（harness）照着去做网站、App。
4. 网站图标/favicon 太丑，换一个惊艳的。
5. 网站模板现在和演示文稿一样是横长方形、不能滚动，不像网站 → 重新设计格式。
6. 所有网站、App 等非单页模板，都应像演示文稿一样有同风格配色的多个内页。
7. 换配色时，有的模板背景不跟着变。

## 已锁定的决策

### F 整体换色（需求 7）

- 原因：`paletteMapping()` 把中性色（灰、米白、近黑）视为"可读性颜色"一律不换，深色/米白背景因此不变。
- 新增映射模式 `whole`（**新默认**）：所有颜色（含中性色和页面背景）参与，按亮度排序映射到目标配色；目标配色在两端补上由最深色压暗、最浅色提亮得到的"纸色"和"墨色"，保证深浅两端都有落点。
- 映射后做**对比度保护**：每个文字元素与其背后颜色（取覆盖它的最上层不透明形状或页面背景）对比度 < 3:1 时，文字改为目标配色中与背景对比最大的颜色。
- 原行为保留为 `accents` 模式（"只换强调色"），在配色面板中切换；面板注明"图片不会变色"。

### G 新图标（需求 4）

- 主题："画板"——裁切角标 + 一笔流动色彩，渐变，16 px 到 512 px 都清晰；先渲染多个方案、看图迭代后定稿。
- 输出：`apps/web/public/favicon.svg`、`apple-touch-icon.png`（180）、`icon-192.png`、`icon-512.png`、`site.webmanifest`；网站导航品牌标志同步更换（`SiteNav`）。

### H 数据模型与编辑器（需求 1、5、6 的地基）

全部字段**可选**，旧文档无需迁移，`schema` 仍为 1。

- `Page.height?: number` —— 覆盖文档高度，宽度仍全文档统一。所有读取页面高度处改用 `pageHeight(doc, page)`。
- `Page.name?: string` —— 页面名（网站/App 的页名，用于导航和导出文件名）。
- `Page.transition?: { effect: 'fade' | 'push' | 'zoom'; duration: number }`（毫秒）。
- 元素 `link?: { page: string } | { url: string }` —— 指向本文档某页（page id）或外部网址。
- 元素 `animation?: { effect: 'fade' | 'fly-left' | 'fly-right' | 'fly-up' | 'fly-down' | 'zoom' | 'wipe' | 'typewriter'; duration: number; delay: number; trigger: 'auto' | 'click'; order: number }`。
  - 播放顺序按 `order` 升序；`auto` 在进入页面后依次播放（各自的 delay 相对前一个开始）；`click` 每次点击/翻页键前进一个。
- `ArtboardDocument.kind?: 'deck' | 'site' | 'app' | 'design'` —— 由模板类别带入（presentation→deck，website→site，mobile-app→app，其他→design）；空白新建按尺寸推断默认 design。
- 编辑器：
  - 动画面板（侧栏）：选元素设效果/时长/延迟/触发；列表拖排顺序；预览按钮；页面转场设置。
  - 命令"一键加动画"（Auto-animate）：标题 fly-up、正文依次 fade、图片 zoom、其余 fade；只作用于当前文档。
  - 链接设置：元素工具栏中的链接按钮（选页面或填网址）。
  - 演示模式播放动画与转场；画布、页面栏、PDF、栅格导出、缩放、调整尺寸都支持每页不同高度；高于视口的页面在编辑器内可滚动查看。
- 校验器接受上述新字段并检查取值。

### I 导出（需求 1、2、3）

- 导出对话框新增 **HTML** 与 **SVG**。
- **HTML**：下载一个 zip（用 `fflate`）：
  - 每页一个 `.html`（文件名取页名 slug，首页 `index.html`）、`assets/`（图片从 data URL 抽成文件）、`tokens.css`（配色与字体 CSS 变量）、`README.md`（文件结构、设计规范、给 AI agent 的使用说明）。
  - 页面内容用编辑器真实的 `PageRenderer` 经 `react-dom/server` 静态渲染，与画布逐像素一致；元素带 `data-name`（图层名）与稳定 class。
  - 按 `kind`：
    - **deck**：单个 `index.html`，所有页按视口等比缩放居中；键盘/点击/触屏翻页、进度条、全屏键 F；播放入场动画（含逐次点击）和转场。
    - **site**：每页一个可滚动长页面，画布宽度随窗口等比缩放（`transform: scale`）；`link.page` 变成指向对应文件的 `<a>`，`link.url` 变成外链。
    - **app**：每屏一个 HTML（手机宽度居中），另生成 `index.html` 总览（手机框网格，可点进各屏）；标签栏等链接可跳转 → 可点原型。
    - **design**：每页一个 HTML。
  - 动画运行时是一段原生 JS，与编辑器演示模式共用同一份关键帧和时序逻辑（`packages/editor/src/animation/`）。
- **SVG**：每页一个可编辑矢量 SVG（多页时打包 zip）：形状用其 SVG 路径，图片用 `<image>` + clipPath 裁切，组用 `<g transform>`，渐变/阴影/旋转/透明度对应到 SVG；文字按画布实际换行（浏览器 Range 测量）写成 `<text>/<tspan>`，并以 `@import` 引用 Google Fonts。**文字转曲线**暂不做（记入 ROADMAP）。
- **结构化代码版导出**（语义标签 + 响应式）暂不做，记入 ROADMAP。

### J 网站与 App 模板（需求 5、6）

- **网站格式**：宽 1440；文档高度 900（= 首屏，画廊卡片显示这一屏）；每页 `page.height` 为实际长度 2400–4500；每个网站 3–4 页（首页 + 内页，如关于/产品或服务/联系），同一视觉语言，导航元素带 `link.page`；`kind: site` 由类别推导；每个网站至少 2 张 `asset:` 图片。
  - 画廊卡片显示首屏（模板 `height` 即 900），并标注"长页面"；预览弹窗可滚动看全页。
  - 现有 16 个网站模板全部按新格式重做（含 g2264 京都、g2265 库斯科），保留 slug、作者改为实际执行模型。
- **App 格式**：仍为 390×844 的屏；每个 App 4–5 屏，底部标签栏/主要按钮带 `link.page`；现有 15 个单屏 App 补屏（保留首屏设计、slug 与 author，description 补上多屏说明）。
  - 作者规则：整体重做的模板 author 改为实际执行模型；只补屏的 App 保留原 author，以免篡改署名。
- 执行：多个 Opus 子代理并行，每个负责完整几套，按 `.claude/skills/make-templates/SKILL.md`，每页渲染看图至少 2 轮；翻译交给 Sonnet。`AUTHORING.md` 增加网站/App 多页规范、`link` 与 `animation` 字段说明。
- 2 个示范演示文稿（g2262、g2263）加上精心设计的动画作为样板。

## 执行顺序

F 整体换色 → G 图标 → H 模型与编辑器 → I 导出 → J 模板。

## 不在本次范围

- SVG 文字转曲线；结构化代码版 HTML 导出（语义 + 响应式）。
- 退出/强调动画、运动路径、时间轴。
- App 屏幕的长滚动（App 屏仍为固定 390×844）。
- 为 270 个现有演示文稿逐个手工加动画（提供"一键加动画"代替）。
