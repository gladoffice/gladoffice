# G · 新品牌图标实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 换一个惊艳、在 16–512 px 都清晰的图标，并同步网站导航品牌标志。

**Architecture:** 手写 SVG 方案若干 → 用 Playwright 在 16/32/180/512 px 渲染并看图 → 定稿后由同一 SVG 渲出 PNG；`index.html` 引用 svg + png + manifest；`SiteNav` 内联同一 SVG。

**Tech Stack:** SVG、Playwright（已在 templates 包的 devDeps）。

**Spec:** `docs/superpowers/specs/2026-10-05-export-animation-longpages-design.md`（G）

## Global Constraints

- 文件：`apps/web/public/favicon.svg`、`apple-touch-icon.png`（180）、`icon-192.png`、`icon-512.png`、`site.webmanifest`。
- SVG ≤ 4 KB，无外部引用；16 px 下主形仍可辨认。
- 品牌名 Artboard。

## Review Focus

1. 深色浏览器标签栏：图标外缘在深色背景上仍清晰（圆角底板，不透明）。
2. 16 px：不出现细于 1 px 的线条。
3. iOS 主屏：180 px PNG 无透明边（iOS 会填黑）。
4. manifest 的 `theme_color` 与品牌色一致。
5. SiteNav 中图标与文字基线对齐。

---

### Task G1: 设计与定稿

- [ ] Step 1: 在 `.cache/icon/` 写 3 个 SVG 方案（画板裁切角标 + 一笔流动色带；渐变底板；不同构图）。
- [ ] Step 2: 写渲染脚本（复用 `packages/templates/tools/lib/browser.mjs` 的 `withBrowser`），把每个方案在 16、32、64、180 px 并排渲染到一张对比图（含浅色与深色背景）；Read 看图。
- [ ] Step 3: 选定一个，至少再迭代 1 轮（调线宽、色彩、小尺寸可读性），再渲染确认。

### Task G2: 产出与接入

**Files:** Create `apps/web/public/{favicon.svg,apple-touch-icon.png,icon-192.png,icon-512.png,site.webmanifest}`；Modify `apps/web/index.html`、`apps/web/src/components/SiteNav.tsx`

- [ ] Step 1: 定稿 SVG 写入 `favicon.svg`；用 Chromium 截图渲出 3 个 PNG（不透明底）。
- [ ] Step 2: `index.html` 加 `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`、`<link rel="manifest" href="/site.webmanifest">`、`<meta name="theme-color">`；manifest 写 name/short_name/icons/theme_color/background_color。
- [ ] Step 3: `SiteNav` 的内联标志 SVG 替换为新标志。
- [ ] Step 4: `pnpm --filter @artboard/web build` 通过，`dist` 中含上述文件；截首页顶部确认。
- [ ] Step 5: 提交 `feat(web): new Artboard icon, touch icon and web manifest`
