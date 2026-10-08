# E · 6 个带图示范模板实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (这一部分以内容创作为主，建议在主循环里完成). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用计划 A 和 D 的新流程做出 6 个带生成图片的高质量模板（2 套幻灯片、2 个网页、1 个 App、1 张海报）。一方面验证从生成图片到入库的整条链路，另一方面作为首页精选内容。

**Architecture:** 按 `.claude/skills/make-templates/SKILL.md` 的单模板流程逐个完成：简报 → 艺术指导 → 生成图片 → 写版式 JSON → 用真实渲染器看图修改（至少 2 轮）→ validate 和 audit → 语言审校 → 建索引、加入精选、提交。另外新建 `featured.json` 精选清单，供计划 B 使用。

**Tech Stack:** D 计划的工具（`tools/render.mjs`、`tools/images/*.mjs`、`tools/audit.mjs`），Read 工具用来看 PNG。

**Spec:** `docs/superpowers/specs/2026-10-05-template-showcase-search-images.md`（D5、D8）

## Global Constraints

- 前置条件：计划 A 和 D 已完成并提交。
- slug 从 `-g2262` 开始，开工前用 `ls packages/templates/templates | grep -oE 'g[0-9]+\.json' | sort -V | tail -1` 确认下一个可用编号；如果已被占用，就整体顺延。
- `author` 写**实际执行的模型**，例如会话模型是 Opus 5.5 就写 `"Opus 5.5"`；只有确实以某个 effort 档位运行时才加档位后缀。不要照抄本计划里的任何模型名。
- `i18n.zh` 一律写**简体**，即使画布上的文字是繁体；`i18n.fr` 是必填项。
- 图片来源顺序：能原生生成图片就用 `import.mjs` → 有 API Key 就用 `gen.mjs` → 否则用 `art.mjs`。开工前先运行 `env | cut -d= -f1 | grep -E 'OPENAI_API_KEY|GEMINI_API_KEY|FAL_KEY'` 确认有哪些 Key（只看变量名，不打印值）。
- 每个模板至少 2 张 `asset:` 图片，幻灯片至少 3 张；整套视觉语言统一；图片里不放文字。
- 题材可以调整，但要保持多样，避开 IT / AI 题材。
- 翻译约束：会话模型是 Fable 时，非英文文案和 i18n 的翻译与审校必须交给显式指定 `model: 'opus'` 或 `'sonnet'` 的子代理；启动子代理需要先征得用户同意。
- 每个模板单独提交。

## Review Focus

1. 封面里的大字压在图片上 → 对比度要足够，在 PNG 里实际看过才算数。
2. CJK、韩文和西班牙语的长单词在窄框里换行 → `measure.json` 必须为空，或者每条都确认是误报。
3. 网页和 App 模板的多页之间 → 导航栏、页脚、底部标签栏的位置、尺寸、颜色必须逐像素一致，可以把两页 PNG 并排对比。
4. 在画廊里用"使用"打开模板 → 编辑器里的图片都是 `data:` URL，导出 PNG/PDF 时图片完整。
5. 首页卡片尺寸下的缩略图 → 图片是视觉主体，构图在缩小后依然清楚。

---

### Task E1: 精选清单 `featured.json`

**Files:**
- Create: `packages/templates/src/featured.json`
- Modify: `packages/templates/src/index.ts`（导出 `FEATURED`）
- Test: `packages/templates/src/templates.test.ts`（新增一条不变量）

**Interfaces:**
- Produces: `FEATURED: { presentation: string[], website: string[], 'mobile-app': string[], more: string[] }`。数组是人工精选的模板 id，按显示顺序排列；`more` 里每个类别最多 1 个。计划 B 的 `pickShelf()` 会用到它。

- [ ] **Step 1: 写失败测试**

在 `src/templates.test.ts` 的 `describe('template catalog')` 里加：

```ts
  it('featured.json only names existing templates of the right category', async () => {
    const featured = JSON.parse(readFileSync(join(here, 'featured.json'), 'utf8')) as Record<string, string[]>
    const byId = new Map(index.map((m) => [m.id, m]))
    for (const [shelf, ids] of Object.entries(featured)) {
      for (const id of ids) {
        expect(byId.has(id), `${shelf}: ${id}`).toBe(true)
        if (shelf !== 'more') expect(byId.get(id)!.category, id).toBe(shelf)
      }
    }
    const moreCats = featured.more.map((id) => byId.get(id)!.category)
    expect(new Set(moreCats).size).toBe(moreCats.length)
  })
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/templates.test.ts -t featured`
Expected: FAIL（找不到文件）

- [ ] **Step 3: 新建文件并导出**

`packages/templates/src/featured.json`：

```json
{
  "presentation": [],
  "website": [],
  "mobile-app": [],
  "more": []
}
```

`packages/templates/src/index.ts` 加：

```ts
import featured from './featured.json'
/** Hand-picked homepage shelves (ids, display order); the homepage fills the rest deterministically */
export const FEATURED = featured as {
  presentation: string[]
  website: string[]
  'mobile-app': string[]
  more: string[]
}
```

- [ ] **Step 4: 运行测试，确认通过，然后提交**

Run: `pnpm --filter @artboard/templates exec vitest run src/templates.test.ts -t featured`
Expected: PASS

```bash
git add packages/templates/src/featured.json packages/templates/src/index.ts packages/templates/src/templates.test.ts
git commit -m "feat(templates): hand-picked featured shelves list"
```

---

### Task E2–E7: 逐个制作模板（每个模板一个任务，步骤相同）

| 任务 | slug（编号按需顺延） | 尺寸 / 页数 | 画布语言 | 题材与签名元素建议 |
|---|---|---|---|---|
| E2 | `presentation-tidal-marsh-restoration-report-g2262` | 1920×1080 × 6 | en | 潮汐盐沼修复年度报告。签名元素：贯穿 6 页的一条潮汐线，图片里的地平线和标题基线对齐。图片：黎明的盐沼航拍、潮沟剖面图、植被样方微距 |
| E3 | `presentation-jingdezhen-qingbai-studio-proposal-g2263` | 1920×1080 × 6 | zh-Hans | 景德镇青白瓷工作室品牌提案。签名元素：影青釉的半透明青色，加上开片纹。图片：釉面微距、窑火、器物静物 |
| E4 | `website-kyoto-incense-house-g2264` | 1440×1024 × 3（首页 / 香の品書き / 来店予約） | ja | 京都线香老铺。签名元素：烟的曲线贯穿 3 页。图片：香烟缭绕的静物、町家格子窗、香木切片 |
| E5 | `website-cusco-andean-weavers-cooperative-g2265` | 1440×1024 × 3（Inicio / Colección / Visítanos） | es | 库斯科安第斯织物合作社。签名元素：织纹几何作为分隔带。图片：天然染料色块、织机特写、高原光线 |
| E6 | `mobile-app-han-river-night-runners-g2266` | 390×844 × 5（온보딩 / 홈 / 코스 지도 / 기록 / 크루） | ko | 汉江夜跑俱乐部 App。签名元素：桥灯在水面的倒影。图片：夜色江面、等高线式路线插画、霓虹桥 |
| E7 | `poster-dieppe-kite-festival-g2267` | 1296×1728 × 1 | fr | 迪耶普国际风筝节。签名元素：巨型风筝从画面外闯入。图片：海边天空中的风筝群 |

**每个任务的 Files：**
- Create: `packages/templates/templates/<slug>.json`
- Create: `packages/templates/assets/img/<slug-stem>-*.webp`（或 `.svg`）
- Create（代码绘图时）：`packages/templates/assets/src/<name>.{html,svg}`
- Modify: `packages/templates/assets/manifest.json`、`packages/templates/src/index.json`、`packages/templates/src/featured.json`

**每个任务的步骤：**

- [ ] **Step 1: 写简报**，存到 `packages/templates/.cache/briefs/<slug>.md`（不提交）。内容包括：受众、每一页的版式计划、调色板（3–6 个 hex）、字体组合（按 AUTHORING.md 里对应文字系统的字体清单选，并用 `node -e "const c=require('../editor/src/fonts/catalog.json');const f=c.find(x=>x.f==='NAME');console.log(f.s.join(','),'|',f.w.join(','))"` 核对子集和字重）、签名元素，以及每张图的艺术指导 6 项（IMAGES.md §3）。

- [ ] **Step 2: 生成图片**，按图片来源决策树逐张生成并登记。每张图生成后都要用 Read 打开看：不合格就换 prompt 或改代码重做，不合格的标准包括构图没有给文字留空间、出现 AI 瑕疵、和其他图片风格不统一。重做时用 `--force` 覆盖同名文件。

- [ ] **Step 3: 写模板 JSON。** 遵守 AUTHORING.md 的全部规则：`author` 写实际模型、`i18n.zh` 用简体、`i18n.fr` 必填、长文本手动 `\n` 换行、文字框宽度按公式计算。至少放 1 个空的照片占位框（`src: ""`），让用户也能换上自己的照片；但不能让占位框成为视觉主体。

- [ ] **Step 4: 渲染并看图（第 1 轮）**

Run: `cd packages/templates && node tools/render.mjs <slug>`
然后用 Read 打开**每一页**的 PNG，按以下 6 项检查：层级、对比度、文字是否放得下、跨页一致性、图片和版式是否呼应、整体是否惊艳。把发现的问题列出来逐条修改。

- [ ] **Step 5: 渲染并看图（第 2 轮及以后）**，直到问题清零，且 `measure.json` 为空或只有已确认的误报。

- [ ] **Step 6: 校验**

Run: `node scripts/validate.mjs <slug> && node tools/audit.mjs <slug>`
Expected: `✓ 1 templates valid`，以及 `✓ clean`

- [ ] **Step 7: 语言审校。** 用审稿人视角，换一个新的思路重读画布文字和 i18n 块：语法、用词地道程度、专有名词、日期和数字格式，以及日韩文的换行位置。会话模型是 Fable 时，这一步必须按 Global Constraints 交给子代理。

- [ ] **Step 8: 入库并加入精选**

在 `src/featured.json` 里，把 slug 放进对应栏位数组的**最前面**（海报放进 `more`，并替换掉 `more` 里已有的同类别 id）。

Run:
```bash
node scripts/build-index.mjs && node scripts/validate.mjs && pnpm exec vitest run
```
Expected: `✓ indexed N templates`、`✓ N templates valid`，测试全部通过。

- [ ] **Step 9: 提交**

```bash
git add packages/templates/templates/<slug>.json packages/templates/assets packages/templates/src/index.json packages/templates/src/featured.json
git commit -m "feat(templates): add <slug> with generated artwork"
```

---

### Task E8: 端到端验证——带图模板从画廊到编辑器

**Files:**
- Modify: `apps/web/e2e/templates.spec.ts`（新增一个测试）

- [ ] **Step 1: 写 e2e 测试**

```ts
test('a template with artwork opens with self-contained images', async ({ page }) => {
  await page.goto('/#/templates/presentation?q=tidal')
  const card = page.getByTestId('template-card').first()
  await expect(card.locator('img').first()).toBeVisible({ timeout: 15_000 })
  // before plan B lands the card has an explicit "Use" button; after plan B the card itself opens the editor
  const useButton = card.getByRole('button', { name: /^Use$/ })
  if (await useButton.count()) await useButton.click({ force: true })
  else await card.click()
  await expect(page).toHaveURL(/#\/editor\//)
  const img = page.locator('.oab-viewport img').first()
  await expect(img).toBeVisible({ timeout: 15_000 })
  expect(await img.getAttribute('src')).toMatch(/^data:image\//)
})
```

（如果 E2 的 slug 或题材换了，把查询词 `tidal` 换成新模板名字里的一个词。）

- [ ] **Step 2: 运行**

Run: `pnpm --filter @artboard/web test:e2e`
Expected: 全部通过。

- [ ] **Step 3: 人工检查导出。** 在 dev 环境打开一个示范模板，导出 PNG 和 PDF，用 Read 打开导出的 PNG，确认图片完整。

- [ ] **Step 4: 提交**

```bash
git add apps/web/e2e/templates.spec.ts
git commit -m "test(web): templates with artwork open with inlined images"
```
