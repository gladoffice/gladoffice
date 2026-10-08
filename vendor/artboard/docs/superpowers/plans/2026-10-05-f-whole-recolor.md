# F · 整体换色（背景跟随配色 + 对比度保护）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 套用配色时页面背景与中性色也跟着变，且文字始终可读；原"只换强调色"保留为选项。

**Architecture:** `utils/recolor.ts` 新增 `wholePaletteMapping()`（所有颜色按亮度排位映射到"墨色 + 配色 + 纸色"）与 `fixTextContrast()`（按 z 序找文字背后的不透明形状/页面背景，WCAG 对比度 < 3 时改用对比最大的目标色）；`PageControls.tsx` 的配色面板加模式切换。

**Tech Stack:** TypeScript、Vitest、React 19。

**Spec:** `docs/superpowers/specs/2026-10-05-export-animation-longpages-design.md`（F）

## Global Constraints

- 新默认模式 `whole`；`accents` 为原行为，结果必须与改动前逐字节一致。
- 对比度阈值 3:1（WCAG 相对亮度公式）。
- 透明度一律保留（`formatColor({...dst, a: src.a})`）。
- 新增 UI 文案在 `packages/editor/src/i18n/dicts` 的 fr、zh 中补齐。
- 提交到 `main`，`feat(editor): …`。

## Review Focus

1. 渐变背景：对比度保护取渐变各停靠色的平均色作为背景。
2. 文字压在图片上（图片在文字之下且覆盖文字中心）：背景未知，不改文字颜色。
3. 组内文字：坐标按组偏移换算到页面坐标后再判断覆盖。
4. 半透明形状（alpha < 0.6）不算作背景，继续向下找。
5. 设计只有 1 种颜色或配色只有 1 种颜色：不报错，仍有合理结果。

---

### Task F1: `contrastRatio`、`wholePaletteMapping`、`fixTextContrast`

**Files:** Modify `packages/editor/src/utils/color.ts`, `packages/editor/src/utils/recolor.ts`; Test `packages/editor/src/utils/recolor.test.ts`

**Interfaces — Produces:**
- `contrastRatio(a: string, b: string): number`（color.ts）
- `wholePaletteMapping(designColors: string[], palette: string[]): Map<string, string>`
- `fixTextContrast(doc: ArtboardDocument, candidates: string[]): void`（就地修改）

- [ ] Step 1: 写失败测试（追加到 recolor.test.ts）：

```ts
describe('whole-design palette', () => {
  it('maps light and dark neutrals too, keeping lightness order', () => {
    const map = wholePaletteMapping(['#faf6ee', '#1a1a1a', '#c0392b'], ['#03045e', '#0077b6', '#90e0ef'])
    const bg = map.get('#faf6ee')!, ink = map.get('#1a1a1a')!, accent = map.get('#c0392b')!
    expect(luminance(bg)).toBeGreaterThan(luminance(accent))
    expect(luminance(accent)).toBeGreaterThan(luminance(ink))
    expect(bg).not.toBe('#faf6ee')
  })
  it('handles a single design color and a single palette color', () => {
    expect(wholePaletteMapping(['#ffffff'], ['#ff0000']).size).toBe(1)
  })
})

describe('fixTextContrast', () => {
  const text = (over = {}) => createText({ x: 10, y: 10, width: 100, height: 20, color: '#eeeeee', ...over })
  it('recolors text that became unreadable on the page background', () => {
    const doc = createDocument({ width: 200, height: 200 })
    doc.pages[0].background = '#ffffff'
    doc.pages[0].elements = [text()]
    fixTextContrast(doc, ['#ffffff', '#111111'])
    expect((doc.pages[0].elements[0] as TextElement).color).toBe('#111111')
  })
  it('uses the opaque shape under the text, skips translucent ones and images', () => {
    const doc = createDocument({ width: 200, height: 200 })
    doc.pages[0].background = '#ffffff'
    doc.pages[0].elements = [
      createShape({ x: 0, y: 0, width: 200, height: 200, fill: '#000000' }),
      createShape({ x: 0, y: 0, width: 200, height: 200, fill: 'rgba(255,255,255,0.3)' }),
      text({ color: '#eeeeee' }),
    ]
    fixTextContrast(doc, ['#ffffff', '#111111'])
    expect((doc.pages[0].elements[2] as TextElement).color).toBe('#eeeeee')
  })
  it('leaves text over an image alone', () => {
    const doc = createDocument({ width: 200, height: 200 })
    doc.pages[0].background = '#ffffff'
    doc.pages[0].elements = [createImage({ x: 0, y: 0, width: 200, height: 200, src: 'data:x' }), text()]
    fixTextContrast(doc, ['#111111'])
    expect((doc.pages[0].elements[1] as TextElement).color).toBe('#eeeeee')
  })
  it('averages a gradient background', () => {
    const doc = createDocument({ width: 200, height: 200 })
    doc.pages[0].background = { type: 'linear', angle: 0, stops: [{ color: '#ffffff', offset: 0 }, { color: '#dddddd', offset: 1 }] }
    doc.pages[0].elements = [text()]
    fixTextContrast(doc, ['#111111'])
    expect((doc.pages[0].elements[0] as TextElement).color).toBe('#111111')
  })
})
```

- [ ] Step 2: 运行确认失败：`pnpm --filter artboard exec vitest run src/utils/recolor.test.ts`
- [ ] Step 3: 实现：
  - `contrastRatio`：sRGB → 线性 → `L = 0.2126R + 0.7152G + 0.0722B`，`(L1+0.05)/(L2+0.05)`。
  - `wholePaletteMapping`：`targets = [mix(darkest,'#000',0.6), ...palette 按 luminance 升序, mix(lightest,'#fff',0.85)]`；设计颜色按 luminance 升序，第 i 个映射到 `targets[round(i*(T-1)/(N-1))]`（N=1 时映射到中位）。
  - `fixTextContrast`：逐页；元素展平为页面坐标（组 x/y 叠加）；对每个文字元素，向下（数组更前）找第一个"中心点落在其包围盒内"的元素：图片 → 跳过整个判断；alpha ≥ 0.6 的纯色形状 → 背景；渐变形状 → 停靠色均值；都没有 → 页面背景（渐变取均值）。`contrastRatio < 3` 时改为 candidates 中对比最大的颜色（保留原 alpha）。
- [ ] Step 4: 运行通过；再跑 `pnpm --filter artboard exec vitest run` 全部通过。
- [ ] Step 5: 提交 `feat(editor): whole-design palette mapping with a text contrast guard`

### Task F2: 配色面板模式切换

**Files:** Modify `packages/editor/src/components/toolbar/PageControls.tsx`、`packages/editor/src/i18n/dicts/*`

- [ ] Step 1: `RecolorBody` 增加 `mode` 状态（默认 `'whole'`），在 "Try a palette" 标题下放 `Segmented`：`Whole design` / `Accents only`。
- [ ] Step 2: `applyPalette`：`whole` 时 `map = wholePaletteMapping(designPalette(doc), palette)`，`mapDocument(d => { mapDocColors(d, mappingFn(map)); fixTextContrast(d, [...palette, ...extremes]) })`；`accents` 时保持原代码。底部说明改为按模式显示：whole → `Backgrounds follow the palette; text stays readable. Images keep their own colors.`；accents → 原句。
- [ ] Step 3: 补 fr/zh 翻译（`Whole design`→`Tout le design`/`整体`；`Accents only`→`Accents seulement`/`只换强调色`；说明句同步）。运行 `pnpm --filter artboard exec vitest run src/i18n` 与 typecheck。
- [ ] Step 4: 用 agent-browser/Playwright 打开一个米白背景模板，套 Ocean，截图确认背景变色且文字可读。
- [ ] Step 5: 提交 `feat(editor): palette panel recolors the whole design by default`
