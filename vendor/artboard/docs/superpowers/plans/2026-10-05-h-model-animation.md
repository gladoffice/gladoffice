# H · 数据模型扩展、每页高度、链接与动画实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 文档支持每页不同高度、页名、元素链接、入场动画与翻页转场；编辑器能设置和预览，演示模式能播放。

**Architecture:** 类型在 `types.ts` 增加可选字段；`utils/pages.ts` 提供 `pageHeight()`/`docKindFor()`；动画核心放在 `src/animation/`（纯 DOM、无 React 依赖，供演示模式与 HTML 导出共用）；`AnimatePanel` 作为左侧栏新面板；链接在 `ContextToolbar` 设置。

**Tech Stack:** TypeScript、React 19、zustand（editorStore）、Vitest/jsdom。

**Spec:** `docs/superpowers/specs/2026-10-05-export-animation-longpages-design.md`（H）

## Global Constraints

- 所有新字段可选；`schema` 仍为 1；旧文档行为不变。
- 字段与取值（照抄 spec）：
  - `Page.height?: number`、`Page.name?: string`、`Page.transition?: { effect: 'fade' | 'push' | 'zoom'; duration: number }`
  - 元素 `link?: { page: string } | { url: string }`
  - 元素 `animation?: { effect: 'fade' | 'fly-left' | 'fly-right' | 'fly-up' | 'fly-down' | 'zoom' | 'wipe' | 'typewriter'; duration: number; delay: number; trigger: 'auto' | 'click'; order: number }`
  - `ArtboardDocument.kind?: 'deck' | 'site' | 'app' | 'design'`（presentation→deck，website→site，mobile-app→app，其他→design）
- 动画核心 `src/animation/player.ts` 不得 import 任何模块（会被 `toString()` 序列化进导出的 HTML）。
- 新 UI 文案补 fr/zh。

## Review Focus

1. 链接指向的页面被删除：演示与导出时忽略该链接，不报错；编辑器链接设置显示"页面已删除"。
2. 复制页面（duplicate）：新页内元素的 `link.page` 仍指向原目标页；`docFromTemplate` 重新生成 page id 时，所有 `link.page` 同步改写。
3. 高于视口的页面（网站长页）在编辑器中：适配缩放按宽度适配，可纵向滚动；演示模式按宽度适配并可滚动。
4. 动画 `order` 重复或缺失：按数组顺序稳定排序，不丢元素。
5. 用户按"上一页"返回：该页以动画全部完成的终态显示（不重放）。

---

### Task H1: 类型、辅助函数、模板导入与校验器

**Files:** Modify `packages/editor/src/types.ts`、`packages/editor/src/utils/factory.ts`、`packages/editor/src/index.ts`、`packages/templates/scripts/validate-core.mjs`；Create `packages/editor/src/utils/pages.ts`、`packages/editor/src/utils/pages.test.ts`；Test `packages/templates/src/assets-validate.test.ts`（追加）

**Interfaces — Produces:**
- 类型：`PageTransition`、`ElementLink`、`ElementAnimation`、`AnimationEffect`、`DocKind`
- `pageHeight(doc: { height: number }, page: Page): number`
- `docKindFor(category: string): DocKind`
- `remapPageLinks(pages: Page[], idMap: Map<string, string>): void`（就地）
- `docFromTemplate(t)`：带上 `kind`（由 `t.category`）、保留 `page.height/name/transition`，并按新旧 page id 改写 `link.page`

- [ ] Step 1: 失败测试 `utils/pages.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { docKindFor, pageHeight, remapPageLinks } from './pages'
import { docFromTemplate, createText } from './factory'

describe('pages', () => {
  it('uses the page height override, else the document height', () => {
    expect(pageHeight({ height: 900 }, { id: 'p', background: '#fff', elements: [] })).toBe(900)
    expect(pageHeight({ height: 900 }, { id: 'p', background: '#fff', elements: [], height: 3200 })).toBe(3200)
  })
  it('derives the document kind from the template category', () => {
    expect(docKindFor('presentation')).toBe('deck')
    expect(docKindFor('website')).toBe('site')
    expect(docKindFor('mobile-app')).toBe('app')
    expect(docKindFor('poster')).toBe('design')
  })
  it('rewrites page links when page ids change, including inside groups', () => {
    const pages = [
      { id: 'a', background: '#fff', elements: [createText({ link: { page: 'b' } })] },
      { id: 'b', background: '#fff', elements: [{ ...createText(), type: 'group', children: [createText({ link: { page: 'a' } })] } as never] },
    ]
    remapPageLinks(pages as never, new Map([['a', 'A'], ['b', 'B']]))
    expect((pages[0].elements[0] as never as { link: { page: string } }).link.page).toBe('B')
  })
  it('docFromTemplate keeps page fields, sets kind and remaps links', () => {
    const doc = docFromTemplate({
      id: 't', name: 'T', category: 'website', tags: [], width: 1440, height: 900, palette: [],
      pages: [
        { id: 'home', name: 'Home', height: 3000, background: '#fff', elements: [createText({ link: { page: 'about' } })] },
        { id: 'about', name: 'About', background: '#fff', elements: [] },
      ],
    } as never)
    expect(doc.kind).toBe('site')
    expect(doc.pages[0].height).toBe(3000)
    expect(doc.pages[0].name).toBe('Home')
    expect((doc.pages[0].elements[0] as never as { link: { page: string } }).link.page).toBe(doc.pages[1].id)
  })
})
```

- [ ] Step 2: 运行确认失败。
- [ ] Step 3: 实现类型与 `pages.ts`；`docFromTemplate` 建 `idMap` 后调用 `remapPageLinks`，`doc.kind = docKindFor(t.category)`；`index.ts` 导出 `pageHeight, docKindFor` 与新类型。
- [ ] Step 4: 校验器：`page.height` 若存在须为 300–20000 的数；`page.name` 若存在须为非空字符串；`page.transition` effect ∈ 3 值、duration 100–3000；元素 `link` 二选一（`page` 必须是本模板存在的 page id；`url` 必须 `https://`/`mailto:`/`tel:`）；`animation` effect ∈ 8 值、duration 100–5000、delay 0–10000、trigger ∈ 2 值、order 为整数。在 `assets-validate.test.ts` 追加用例：合法字段通过；`link.page` 指向不存在页面、`url` 为 `javascript:` 均报错。
- [ ] Step 5: 全部测试（editor + templates）通过后提交 `feat(editor): page height/name/transition, element links and animations in the document model`

### Task H2: 编辑器支持每页不同高度

**Files:** Modify（逐个替换为 `pageHeight(doc, page)`，page 取当前页或循环中的页）：`components/canvas/CanvasViewport.tsx`、`components/panels/PagesBar.tsx`、`components/panels/StatusBar.tsx`、`components/actions.ts`、`store/editorStore.ts:537`、`components/panels/TextPanel.tsx`、`components/panels/ElementsPanel.tsx`、`components/panels/UploadsPanel.tsx`、`hooks/useKeyboardShortcuts.ts`、`components/dialogs/commands.ts`、`components/dialogs/ExportDialog.tsx`、`export/pdf.ts`、`components/dialogs/PresentMode.tsx`、`utils/resize.ts`；web：`apps/web/src/components/TemplatePreview.tsx`、`DocThumb.tsx`

- [ ] Step 1: 失败测试：`export/pdf.test.ts`（新建，mock `rasterizePageToDataUrl` 与 jsPDF）断言第二页 `addPage` 收到 `[1440, 3000]`；`utils/resize.test.ts` 追加：`resizedCopy` 把 1440×900 文档缩到 720×450 时 `page.height` 3000 → 1500。
- [ ] Step 2: 实现：
  - `CanvasViewport`：渲染/选择框/吸附用当前页高度；`fit` 规则：若 `pageHeight/width > viewportH/viewportW * 1.6`（长页），按宽度适配并允许纵向平移；滚轮在长页上默认纵向滚动。
  - `PagesBar`：缩略图高度按各页比例，但最高不超过宽度 × 1.6（长页只显示顶部，底部渐隐）。
  - `StatusBar` 显示当前页尺寸。
  - 添加元素/居中类逻辑用当前页高度；对长页，垂直居中改为"当前视口中央"（`actions.ts` 已有视口中心计算，统一使用它）。
  - `pdf.ts`：每页 `[doc.width, pageHeight]`，方向逐页计算。
  - `ExportDialog`：PNG/JPG 用各页高度；尺寸提示显示当前页。
  - `resize.ts`：`page.height` 按高度比例缩放。
  - 新建/复制页面：继承当前页的 `height`（若有）。
  - web `TemplatePreview`：长页以完整高度渲染在可滚动容器中；`DocThumb`/卡片缩略图保持用文档高度（显示首屏）。
- [ ] Step 3: 测试通过；手动：打开一个把 page.height 设为 3200 的测试文档，截图确认编辑器可滚动、页面栏缩略图正常。
- [ ] Step 4: 提交 `feat(editor): pages can be taller than the document (long web pages)`

### Task H3: 链接设置与跟随

**Files:** Create `packages/editor/src/components/toolbar/LinkPopover.tsx`；Modify `components/toolbar/ContextToolbar.tsx`、`components/canvas/renderers.tsx`（`data-link` 属性）、i18n dicts

- [ ] Step 1: 失败测试 `components/toolbar/LinkPopover.test.tsx`：选择"页面 2"后元素 `link` 为 `{ page: <id> }`；输入 `example.com` 自动补成 `https://example.com`；拒绝 `javascript:`；"移除链接"清空；目标页被删除时显示 `Page deleted`。
- [ ] Step 2: 实现 `LinkPopover`（页面下拉：`页 n · name`；网址输入；移除按钮），在 `ContextToolbar` 加链接按钮（lucide `Link2`），有链接时按钮高亮。
- [ ] Step 3: `ElementNode` 输出 `data-link-page` / `data-link-url`；编辑器画布上带链接元素悬停时显示小链接角标（仅编辑态）。
- [ ] Step 4: 删除页面时，指向它的链接保持不动（导出与演示忽略），并在 store 中提供 `pageExists`。
- [ ] Step 5: 测试 + typecheck 通过，提交 `feat(editor): link elements to pages or URLs`

### Task H4: 动画核心（时间线、关键帧、播放器）

**Files:** Create `packages/editor/src/animation/timeline.ts`、`animation/keyframes.ts`、`animation/player.ts`、`animation/timeline.test.ts`、`animation/player.test.ts`

**Interfaces — Produces:**
- `buildTimeline(page: Page): Timeline`：`{ auto: Step[]; clicks: Step[][] }`，`Step = { id: string; effect; duration; delay }`；按 `order` 再按数组顺序（含组内元素，组的动画作用于整组）。
- `ANIMATION_CSS: string`：8 种效果的 `@keyframes oab-<effect>` 与 `.oab-anim-hidden { opacity: 0 }`、`.oab-anim-run` 规则；`typewriter` 用 `clip-path: inset(0 100% 0 0)` → `inset(0)` 的 `steps()`。
- `oabPlayer(root: HTMLElement, timeline: Timeline)`：返回 `{ reset(): void; playAuto(): Promise<void>; next(): boolean /* 还有点击步骤时播放并返回 true */; finish(): void /* 立即终态 */ }`。**函数体内不得引用外部绑定**。
- `PLAYER_SOURCE = oabPlayer.toString()`

- [ ] Step 1: 失败测试 `timeline.test.ts`：order 排序、重复 order 稳定、auto/click 分组、无动画页返回空；`player.test.ts`（jsdom）：`reset` 后带动画元素有 `oab-anim-hidden`；`next()` 依次移除点击步骤的隐藏并返回 true，用尽返回 false；`finish()` 后无隐藏类；`new Function('return ' + PLAYER_SOURCE)()` 能在无闭包环境下运行同一测试（证明可序列化）。
- [ ] Step 2: 实现（元素按 `[data-el-id="…"]` 查找；动画用 Web Animations API `el.animate()`，jsdom 无该 API 时直接切换类名）。
- [ ] Step 3: 测试通过，提交 `feat(editor): animation timeline, keyframes and a serializable player`

### Task H5: 演示模式播放动画与转场

**Files:** Modify `packages/editor/src/components/dialogs/PresentMode.tsx`

- [ ] Step 1: 失败测试 `components/dialogs/PresentMode.test.tsx`：两页文档，第 1 页有 1 个 click 动画元素：首次按 → 只揭示该元素、不翻页；再按 → 翻到第 2 页；按 ← 回到第 1 页时元素可见（终态）；链接到第 2 页的元素被点击时跳到第 2 页。
- [ ] Step 2: 实现：每页渲染后挂载 `ANIMATION_CSS` 并用 `oabPlayer` 播放 auto；next 键先 `player.next()`，用尽才翻页；后退翻页时 `finish()`；`page.transition` 用 CSS 动画（fade/push/zoom）包住新页；长页按宽度适配、可滚动；点击带 `data-link-page` 元素跳页，`data-link-url` 新标签打开。
- [ ] Step 3: 测试通过，手动截图确认，提交 `feat(editor): present mode plays entrance animations, click builds and transitions`

### Task H6: 动画面板与"一键加动画"

**Files:** Create `packages/editor/src/components/panels/AnimatePanel.tsx`、`packages/editor/src/animation/auto.ts`、`animation/auto.test.ts`；Modify `components/panels/PanelRail.tsx`、`components/dialogs/commands.ts`、i18n dicts

**Interfaces — Produces:** `autoAnimate(page: Page): Page`（返回新页；标题=最大字号文字 fly-up 600ms；其余文字按 y 排序依次 fade 500ms、delay 120ms；图片 zoom 700ms；形状/线条 fade 400ms；全部 auto；不覆盖已有动画）

- [ ] Step 1: 失败测试 `auto.test.ts`：最大字号文字得 `fly-up` 且 order 最小；已有动画的元素不变；纯装饰全屏背景形状（覆盖 ≥ 90% 页面）不加动画。
- [ ] Step 2: 实现 `auto.ts`；`AnimatePanel`：
  - 选中元素时：效果网格（8 个，悬停预览）、时长/延迟滑块、触发方式切换、"移除动画"；
  - 未选中时：本页动画列表（可上移/下移调整 order）、"预览本页"按钮（在面板内小画布用 `oabPlayer` 播放）、页面转场选择与时长、"一键加动画（本页 / 全部页）"。
  - 在 `PanelRail` 加 `animate` 项（lucide `Sparkles`）；命令面板加 `Auto-animate all pages`。
- [ ] Step 3: 测试 + typecheck + i18n 覆盖测试通过；截图确认面板。
- [ ] Step 4: 提交 `feat(editor): animate panel and one-click auto-animate`
