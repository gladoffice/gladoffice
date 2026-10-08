# J · 多页长网页与多屏 App 模板实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 16 个网站模板重做为 3–4 页、可滚动的长网页（导航互链）；15 个单屏 App 补到 4–5 屏（标签栏互链）；画廊与工具链支持长页面；两套示范演示文稿加上精心动画。

**Architecture:** 先补工具链（渲染长页、校验与审查规则、索引派生字段、画廊徽标/预览滚动、写作规范），再由多个 Opus 子代理并行制作模板（每个子代理负责整套模板，按 `make-templates` skill 渲染看图至少两轮），最后统一建索引、校验、测试、提交。

**Tech Stack:** 计划 D 的工具（`tools/render.mjs`、`tools/images/*.mjs`、`tools/audit.mjs`）、Agent 子代理（Opus 制作，Sonnet 翻译）。

**Spec:** `docs/superpowers/specs/2026-10-05-export-animation-longpages-design.md`（J）

## Global Constraints

- 网站：宽 1440、模板 `height` 900（首屏）；每页 `page.height` 2400–4500、`page.name` 必填；3–4 页；导航等元素带 `link.page`；每站 ≥ 2 张 `asset:` 图片；保留原 slug；整体重做者 author 写实际执行模型。
- App：390×844；4–5 屏，每屏 `page.name`；标签栏/主要按钮带 `link.page`；保留首屏设计、slug 与 author；description 补多屏说明。
- `i18n.zh` 简体；`i18n.fr` 必填；不改动非网站/App 的模板。
- 子代理只写自己负责的 `templates/<slug>.json` 与自己命名前缀的资产，不运行 build-index，不提交。

## Review Focus

1. 长页面的首屏（前 900 px）单独看也要成立：卡片缩略图只显示这一屏。
2. 跨页一致性：同一网站各页导航栏、页脚位置尺寸颜色一致（同 id 前缀、同几何）。
3. 链接完整：每个网站首页导航能到达所有其他页；每页都能回到首页；App 标签栏能到达所有屏。
4. 文字溢出：`measure.json` 为空或均为已确认误报。
5. 资产预算：每个模板引用的资产总计 ≤ 1.5 MB。

---

### Task J1: 工具链与画廊支持长页面

**Files:** Modify `packages/templates/tools/render.mjs`、`apps/web/src/render/main.tsx`（用 `pageHeight`）、`packages/templates/tools/audit-core.mjs`（新规则）、`packages/templates/scripts/build-index.mjs`（派生 `scroll`）、`packages/editor/src/types.ts`（`TemplateMeta.scroll?: boolean`）、`apps/web/src/components/TemplateCard.tsx`（"长页面"徽标）、`apps/web/src/components/TemplatePreview.tsx`（长页滚动，若 H2 未覆盖）、`packages/templates/AUTHORING.md`、`.claude/skills/make-templates/SKILL.md`；Test `packages/templates/src/audit.test.ts`、`packages/templates/src/templates.test.ts`

- [ ] Step 1: 失败测试：audit 新规则 `site-links`（website ≥ 2 页但首页无指向其他页的链接 → 警告）、`page-names`（website/mobile-app 多页缺 `page.name` → 警告）、`site-format`（website 宽≠1440 或某页高 < 2000 → 警告）；templates.test 不变量：index 中 `scroll` 为布尔，网站模板 `scroll === true`（在 J2 完成后启用该断言，J1 只断言字段类型）。
- [ ] Step 2: 实现；render.mjs 截长页（视口高 = 页高）；TemplateCard 在 `meta.scroll` 时显示"Long page"/"长页面"/"Page longue" 徽标（dict 补翻译）。
- [ ] Step 3: AUTHORING.md 新增"Websites (multi-page, scrolling)""Mobile apps (multi-screen)""Links""Animations" 四节（字段、尺寸、页名、导航规则、示例 JSON）；SKILL.md 页面计划改为新格式。
- [ ] Step 4: 测试通过，提交 `feat(templates): long-page tooling, audit rules and gallery badge`

### Task J2: 16 个网站模板重做（并行子代理）

- [ ] Step 1: 列出 16 个网站 slug，按 4 份分给 4 个 Opus 子代理；每份提示包含：规范（Global Constraints）、AUTHORING/IMAGES/SKILL 路径、原模板保留的主题与语言、渲染看图两轮的要求、`--author` 写 `Opus 5.5`、资产命名前缀 `<slug-stem>-`、禁止运行 build-index/提交。
- [ ] Step 2: 子代理全部完成后：`node scripts/validate.mjs` 与 `node tools/audit.mjs <16 slugs>` 均干净；抽查每个网站首页与一个内页 PNG（Read）；不合格的退回原子代理修改。
- [ ] Step 3: `build-index` → `validate` → `pnpm test` 通过；启用 J1 的 `scroll === true` 断言；提交 `feat(templates): websites become multi-page, scrolling sites`

### Task J3: 15 个 App 补屏（并行子代理）

- [ ] Step 1: 列出 15 个单屏 App，分给 3 个 Opus 子代理（每个 5 个）；规范同上，保留首屏与 author。
- [ ] Step 2: 校验、审查、抽查 PNG；不合格退回。
- [ ] Step 3: 建索引、测试，提交 `feat(templates): mobile apps get 4–5 linked screens`

### Task J4: 示范演示文稿动画与精选

- [ ] Step 1: 为 g2262、g2263 每页设计动画（标题/图片/数据的入场与点击逐条），并设转场；render 不受影响；校验通过。
- [ ] Step 2: 用 HTML 导出这两套并在浏览器中逐页播放截图确认。
- [ ] Step 3: 提交 `feat(templates): hand-tuned animations for the two demo decks`
