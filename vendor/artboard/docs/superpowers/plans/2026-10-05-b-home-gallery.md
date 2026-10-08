# B · 首页模板栏位与"点击即编辑"实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页按类别分栏展示演示文稿、网页、手机应用和其他类型的模板，类别名写清楚，并能点进该类别的全部模板；全站模板卡片点击即进入编辑，预览改为次要按钮。

**Architecture:** 新增纯函数 `pickShelf()`，按"人工精选 → 确定性优先级"规则选卡片。`HomePage` 用它渲染 4 个栏位，下面再放一个带数量的类别网格。`TemplateCard` 的主操作从"预览"改为"使用"（即创建文档并跳转），预览变成卡片上的一个次要按钮，触屏设备上常显。

**Tech Stack:** React 19、react-router-dom 7（hash router）、Tailwind 4、Vitest + Testing Library、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-05-template-showcase-search-images.md`（D3、D4）

## Global Constraints

- 前置条件：计划 E 的 Task E1 已完成，`FEATURED` 已经可以从 `@artboard/templates` 导入。如果 E 还没做，先单独完成 E1。
- 所有新增 UI 文案都要在 `apps/web/src/i18n/dict.ts` 里同时补上 `fr` 和 `zh` 两条；key 就是英文原文。
- 选卡规则必须是确定性的：同一语言、同一份目录，每次显示的结果都一样。不要用随机数。
- 不改动首页现有的主视觉、搜索框、快捷尺寸和"最近设计"区块。
- 品牌名写作 Artboard。
- 每个任务单独提交到 `main`。

## Review Focus

1. 快速双击卡片 → 只能创建 1 个文档（`busy` 锁）。
2. 键盘操作：Tab 聚焦到卡片后按 Enter 进入编辑；预览按钮也能用 Tab 聚焦，按 Enter 打开预览，且不会同时触发进入编辑。
3. 触屏设备（没有 hover）→ 预览按钮常显，可以点到。
4. `featured.json` 里的 id 已被删除或改了类别 → 跳过该 id，用规则补足，不崩溃也不留空位。
5. 访客语言在目录里很少（例如 `sv`）→ 栏位依然填满。

---

### Task B1: 卡片点击即进入编辑，预览改为次要按钮

**Files:**
- Modify: `apps/web/src/components/TemplateCard.tsx`
- Modify: `apps/web/src/i18n/dict.ts`
- Create: `apps/web/src/components/TemplateCard.test.tsx`
- Modify: `apps/web/e2e/templates.spec.ts`（第 4 步）

**Interfaces:**
- Produces: `TemplateCard` 的 props 不变（`{ meta, width? }`）；行为变化：点击卡片或按 Enter/Space 调用 `use()`；`aria-label="Preview"` 的按钮调用 `openPreview()`。

- [ ] **Step 1: 写失败测试**

`apps/web/src/components/TemplateCard.test.tsx`：

```tsx
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../i18n/dict'

const template = {
  id: 'poster-t', name: 'T', category: 'poster', tags: ['a'], width: 100, height: 100,
  palette: ['#000', '#fff'], pages: [{ id: 'p', background: '#fff', elements: [] }],
}
const saveDoc = vi.fn(async () => undefined)
vi.mock('@artboard/templates', async (orig) => ({
  ...(await orig<object>()),
  loadTemplate: vi.fn(async () => template),
}))
vi.mock('../lib/docs', () => ({
  saveDoc: (...a: unknown[]) => saveDoc(...(a as [])),
  docFromTemplate: () => ({ id: 'doc-1' }),
}))
vi.mock('./TemplatePreview', () => ({ TemplatePreview: () => <div>PREVIEW-DIALOG</div> }))

beforeAll(() => {
  // jsdom has no IntersectionObserver / ResizeObserver
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} } as never
  globalThis.ResizeObserver = class { observe() {} disconnect() {} } as never
})
afterEach(() => {
  cleanup()
  saveDoc.mockClear()
})

const { TemplateCard } = await import('./TemplateCard')

function renderCard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<TemplateCard meta={template as never} />} />
        <Route path="/editor/:id" element={<div>EDITOR</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('TemplateCard', () => {
  it('opens the editor when the card is clicked', async () => {
    renderCard()
    await userEvent.click(screen.getByTestId('template-card'))
    expect(await screen.findByText('EDITOR')).toBeTruthy()
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })

  it('opens the editor from the keyboard', async () => {
    renderCard()
    screen.getByTestId('template-card').focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByText('EDITOR')).toBeTruthy()
  })

  it('previews without opening the editor', async () => {
    renderCard()
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('PREVIEW-DIALOG')).toBeTruthy()
    expect(screen.queryByText('EDITOR')).toBeNull()
    expect(saveDoc).not.toHaveBeenCalled()
  })

  it('creates one design on a double click', async () => {
    renderCard()
    await userEvent.dblClick(screen.getByTestId('template-card'))
    await screen.findByText('EDITOR')
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })
})
```

注意：如果计划 A 已完成，`TemplateCard` 会调用 `inlineTemplateImages`（来自 `artboard`）。上面的测试模板没有图片，函数会直接返回副本，不需要另外 mock。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/web exec vitest run src/components/TemplateCard.test.tsx`
Expected: FAIL（点击卡片后打开的是预览，没有进入编辑器；也找不到名为 Preview 的按钮）

- [ ] **Step 3: 修改 `TemplateCard.tsx`**

- 根节点 `div[role=button]` 的 `onClick` 改为 `() => void use()`；`onKeyDown` 在 Enter/Space 时调用 `use()`。
- `use()` 开头保留 `if (busy) return`，并改用 `useRef` 做同步锁，因为 state 更新太慢，挡不住双击：

```tsx
  const busyRef = useRef(false)
  const use = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const doc = docFromTemplate(await inlineTemplateImages(await ensureLoaded()))
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
```

（如果计划 A 还没做，去掉 `inlineTemplateImages(...)` 这一层包装。）

- 悬停遮罩里：去掉原来的"Use"按钮和"Preview"文字块，换成以下两项：
  - 一个提示 `<span>`：`{busy ? t('Opening…') : t('Click to edit')}`。
  - 一个真正的按钮，`aria-label={t('Preview')}`，`onClick` 和 `onKeyDown` 里都要 `e.stopPropagation()`，然后调用 `openPreview()`。按钮放在缩略图右下角（`absolute bottom-2 right-2`），用一个"眼睛"图标的内联 SVG。class 里加 `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100`，保证触屏设备上常显。
- `TemplatePreview` 的 `onUse` 仍然调用 `use()`。

在 `dict.ts` 的 fr 和 zh 两处各加一条：`'Click to edit': 'Cliquer pour modifier'`、`'Click to edit': '点击编辑'`。`Preview` 已经有翻译，不用再加。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm --filter @artboard/web exec vitest run src/components/TemplateCard.test.tsx`
Expected: PASS（4 个用例）

- [ ] **Step 5: 更新 e2e 第 4 步**

把 `apps/web/e2e/templates.spec.ts` 里的：

```ts
  // 4) a card opens the preview; "Use this template" routes into the editor
  await cards.first().click()
  const use = page.getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 15_000 })
  await use.click()
  await expect(page).toHaveURL(/#\/editor\//)
```

替换为：

```ts
  // 4) the preview button previews; clicking the card itself opens the editor
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Preview' }).click()
  await expect(page.getByRole('button', { name: 'Use this template' })).toBeEnabled({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await cards.first().click()
  await expect(page).toHaveURL(/#\/editor\//)
```

先核实：`TemplatePreview` 能不能用 Escape 关闭。如果不能，改为点击它的关闭按钮，按 `TemplatePreview.tsx` 里实际的 aria-label 来定位。

计划 E 的 Task E8 里有"如果有 Use 按钮就点它"的兼容分支，这里一并简化为直接 `await card.click()`。

- [ ] **Step 6: 运行 e2e**

Run: `pnpm --filter @artboard/web test:e2e`
Expected: 全部通过

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/components/TemplateCard.tsx apps/web/src/components/TemplateCard.test.tsx apps/web/src/i18n/dict.ts apps/web/e2e/templates.spec.ts
git commit -m "feat(web): clicking a template opens it in the editor; preview becomes a secondary button"
```

---

### Task B2: 选卡纯函数 `pickShelf`

**Files:**
- Create: `apps/web/src/lib/shelves.ts`
- Test: `apps/web/src/lib/shelves.test.ts`

**Interfaces:**
- Consumes: `rankByLanguage`（来自 `artboard`）、`TemplateMeta`（含 `images?`、`photos?`、`lang?`）
- Produces:

```ts
export function pickShelf(
  index: TemplateMeta[],
  opts: { category: string; count: number; locale: string; curated?: string[] },
): TemplateMeta[]

export function pickOnePerCategory(
  index: TemplateMeta[],
  opts: { categories: string[]; locale: string; curated?: string[] },
): TemplateMeta[]
```

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from 'artboard'
import { pickOnePerCategory, pickShelf } from './shelves'

const m = (id: string, over: Partial<TemplateMeta> = {}): TemplateMeta => ({
  id, name: id, category: 'presentation', tags: [], width: 1, height: 1, palette: ['#000', '#fff'],
  lang: 'en', photos: 0, images: 0, ...over,
})

describe('pickShelf', () => {
  const index = [
    m('a', { lang: 'en', photos: 2 }),
    m('b', { lang: 'zh', images: 2 }),
    m('c', { lang: 'zh', photos: 1 }),
    m('d', { lang: 'en', images: 3 }),
    m('e', { category: 'poster', lang: 'zh', images: 1 }),
  ]
  it('puts curated ids first, skipping missing or wrong-category ones', () => {
    const out = pickShelf(index, { category: 'presentation', count: 3, locale: 'zh', curated: ['d', 'gone', 'e'] })
    expect(out.map((x) => x.id)[0]).toBe('d')
    expect(out.map((x) => x.id)).not.toContain('e')
  })
  it('prefers the visitor language with artwork, then language without empty frames, then artwork', () => {
    expect(pickShelf(index, { category: 'presentation', count: 4, locale: 'zh' }).map((x) => x.id)).toEqual(['b', 'd', 'c', 'a'])
  })
  it('never repeats, never exceeds count, and fills from any language', () => {
    const out = pickShelf(index, { category: 'presentation', count: 10, locale: 'sv' })
    expect(out).toHaveLength(4)
    expect(new Set(out.map((x) => x.id)).size).toBe(4)
  })
  it('is deterministic', () => {
    const a = pickShelf(index, { category: 'presentation', count: 3, locale: 'fr' })
    const b = pickShelf(index, { category: 'presentation', count: 3, locale: 'fr' })
    expect(a).toEqual(b)
  })
})

describe('pickOnePerCategory', () => {
  it('returns one per requested category, in order, skipping empty categories', () => {
    const index = [m('p1', { category: 'poster' }), m('r1', { category: 'resume' })]
    expect(pickOnePerCategory(index, { categories: ['resume', 'logo', 'poster'], locale: 'en' }).map((x) => x.id)).toEqual(['r1', 'p1'])
  })
})
```

第二个用例期望值的推导（优先级依次为：同语言+有图 → 同语言+无空框 → 有图 → 无空框 → 其他）：
- `b` 落在第 1 档。
- `c` 是 zh，但有 1 个空照片框，不满足第 2 档。
- `d` 落在第 3 档。
- `a` 和 `c` 都有空照片框，落到最后一档；`rankByLanguage` 把 zh 排在前面，所以 `c` 在 `a` 之前。

结果为 `['b', 'd', 'c', 'a']`。

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/web exec vitest run src/lib/shelves.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

```ts
import { rankByLanguage, type TemplateMeta } from 'artboard'

/**
 * Homepage shelf picks. Hand-picked ids first, then a deterministic preference:
 * visitor's language with artwork → visitor's language ready to edit (no empty
 * photo frames) → any language with artwork → ready to edit → anything.
 */
export function pickShelf(
  index: TemplateMeta[],
  opts: { category: string; count: number; locale: string; curated?: string[] },
): TemplateMeta[] {
  const pool = index.filter((t) => t.category === opts.category)
  const byId = new Map(pool.map((t) => [t.id, t]))
  const picks: TemplateMeta[] = []
  const used = new Set<string>()
  const take = (t: TemplateMeta | undefined) => {
    if (!t || used.has(t.id) || picks.length >= opts.count) return
    used.add(t.id)
    picks.push(t)
  }
  for (const id of opts.curated ?? []) take(byId.get(id))
  const want = opts.locale.split('-')[0]
  const ranked = rankByLanguage(pool, opts.locale)
  const passes: ((t: TemplateMeta) => boolean)[] = [
    (t) => t.lang === want && (t.images ?? 0) > 0,
    (t) => t.lang === want && !t.photos,
    (t) => (t.images ?? 0) > 0,
    (t) => !t.photos,
    () => true,
  ]
  for (const ok of passes) for (const t of ranked) if (ok(t)) take(t)
  return picks
}

export function pickOnePerCategory(
  index: TemplateMeta[],
  opts: { categories: string[]; locale: string; curated?: string[] },
): TemplateMeta[] {
  return opts.categories
    .map((category) => pickShelf(index, { category, count: 1, locale: opts.locale, curated: opts.curated })[0])
    .filter((t): t is TemplateMeta => !!t)
}
```

- [ ] **Step 4: 运行，确认通过，然后提交**

Run: `pnpm --filter @artboard/web exec vitest run src/lib/shelves.test.ts`
Expected: PASS

```bash
git add apps/web/src/lib/shelves.ts apps/web/src/lib/shelves.test.ts
git commit -m "feat(web): deterministic homepage shelf picker with curated overrides"
```

---

### Task B3: 首页栏位和类别网格

**Files:**
- Modify: `apps/web/src/pages/HomePage.tsx`（删除 `featuredFor` 和"Start from a template"区块，换成栏位；"Browse by category"的标签列表换成带数量的网格，并移到栏位下面）
- Create: `apps/web/src/components/TemplateShelf.tsx`
- Modify: `apps/web/src/i18n/dict.ts`
- Create: `apps/web/src/pages/HomePage.test.tsx`

**Interfaces:**
- Consumes: `pickShelf`、`pickOnePerCategory`（B2），`FEATURED`（E1），`TEMPLATE_INDEX`、`TEMPLATE_CATEGORIES`、`categoryLabel`
- Produces: `<TemplateShelf title: string; category?: string; total?: number; items: TemplateMeta[]; columns: string; categoryLinks?: boolean />`
  - 有 `category` 时，标题右侧显示 `t('See all') + ' ' + total + ' →'`，链接到 `/templates/<category>`。
  - 有 `categoryLinks` 时，每张卡片下方显示类别名，并链接到对应类别页（"更多类型"栏使用）。

栏位配置（写在 `HomePage.tsx` 顶部常量里）：

```ts
const SHELVES = [
  { category: 'presentation', title: 'Presentations', count: 4, columns: 'grid-cols-2 lg:grid-cols-4' },
  { category: 'website', title: 'Websites', count: 3, columns: 'grid-cols-1 sm:grid-cols-3' },
  { category: 'mobile-app', title: 'Mobile apps', count: 4, columns: 'grid-cols-2 sm:grid-cols-4' },
] as const
const MORE_CATEGORIES = [
  'social-post', 'social-story', 'poster', 'resume', 'invitation', 'business-card',
  'youtube-thumbnail', 'infographic', 'flyer', 'logo',
]
```

- [ ] **Step 1: 写失败测试**

`apps/web/src/pages/HomePage.test.tsx`：

```tsx
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX } from '@artboard/templates'
import '../i18n/dict'

vi.mock('../components/SiteNav', () => ({ SiteNav: () => null, SiteFooter: () => null }))
vi.mock('../components/TemplateCard', () => ({
  TemplateCard: ({ meta }: { meta: { id: string; category: string } }) => (
    <div data-testid="card" data-cat={meta.category}>{meta.id}</div>
  ),
}))
vi.mock('../lib/docs', async (orig) => ({ ...(await orig<object>()), listDocs: async () => [] }))

const { default: HomePage } = await import('./HomePage')
afterEach(cleanup)

const renderHome = () => render(<MemoryRouter><HomePage /></MemoryRouter>)

describe('HomePage shelves', () => {
  it('shows presentation, website and mobile-app shelves with only their category', () => {
    renderHome()
    for (const [title, cat, n] of [['Presentations', 'presentation', 4], ['Websites', 'website', 3], ['Mobile apps', 'mobile-app', 4]] as const) {
      const shelf = screen.getByRole('region', { name: title })
      const cards = within(shelf).getAllByTestId('card')
      expect(cards).toHaveLength(n)
      for (const c of cards) expect(c.dataset.cat).toBe(cat)
      const total = TEMPLATE_INDEX.filter((t) => t.category === cat).length
      expect(within(shelf).getByRole('link', { name: new RegExp(`See all ${total}`) }).getAttribute('href')).toBe(`/templates/${cat}`)
    }
  })

  it('shows one template per other category, each labelled with a link to its category', () => {
    renderHome()
    const shelf = screen.getByRole('region', { name: 'More kinds of templates' })
    const cats = within(shelf).getAllByTestId('card').map((c) => c.dataset.cat)
    expect(new Set(cats).size).toBe(cats.length)
    expect(cats.length).toBeGreaterThanOrEqual(8)
    expect(within(shelf).getAllByRole('link').length).toBeGreaterThanOrEqual(cats.length)
  })

  it('lists every category with its template count', () => {
    renderHome()
    const grid = screen.getByRole('region', { name: 'Browse by category' })
    expect(within(grid).getAllByRole('link')).toHaveLength(TEMPLATE_CATEGORIES.length)
    const n = TEMPLATE_INDEX.filter((t) => t.category === 'poster').length
    expect(within(grid).getByRole('link', { name: new RegExp(`Poster.*${n}`) })).toBeTruthy()
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/web exec vitest run src/pages/HomePage.test.tsx`
Expected: FAIL

- [ ] **Step 3: 实现 `TemplateShelf.tsx`**

```tsx
import { Link } from 'react-router-dom'
import { useLocale, useT, type TemplateMeta } from 'artboard'
import { categoryLabel } from '@artboard/templates'
import { TemplateCard } from './TemplateCard'

export function TemplateShelf({
  title, category, total, items, columns, categoryLinks = false,
}: {
  title: string
  category?: string
  total?: number
  items: TemplateMeta[]
  columns: string
  categoryLinks?: boolean
}) {
  const t = useT()
  const [locale] = useLocale()
  if (!items.length) return null
  const headingId = `shelf-${(category ?? title).replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-6xl px-4 pt-12">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={headingId} className="text-xl font-bold text-ink-950">{title}</h2>
        {category && (
          <Link to={`/templates/${category}`} className="shrink-0 text-sm font-semibold text-brand-600 hover:text-brand-700">
            {t('See all')} {total} →
          </Link>
        )}
      </div>
      <div className={`grid items-start gap-4 ${columns}`}>
        {items.map((meta) => (
          <div key={meta.id}>
            <TemplateCard meta={meta} />
            {categoryLinks && (
              <Link to={`/templates/${meta.category}`} className="mt-1 inline-block px-0.5 text-xs font-semibold text-brand-600 hover:underline">
                {categoryLabel(meta.category, locale)} →
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
```

`<section aria-labelledby>` 加上 `<h2>` 后，会自动成为一个可以按名字查找的 `region`，测试里用的 `getByRole('region', { name })` 依赖这一点。

- [ ] **Step 4: 修改 `HomePage.tsx`**

- 删除 `featuredFor` 函数、它的 `useMemo`，以及"Start from a template"区块。
- 计算栏位：

```tsx
  const shelves = useMemo(
    () => SHELVES.map((s) => ({
      ...s,
      total: TEMPLATE_INDEX.filter((x) => x.category === s.category).length,
      items: pickShelf(TEMPLATE_INDEX, { category: s.category, count: s.count, locale, curated: FEATURED[s.category] }),
    })),
    [locale],
  )
  const more = useMemo(
    () => pickOnePerCategory(TEMPLATE_INDEX, { categories: MORE_CATEGORIES, locale, curated: FEATURED.more }),
    [locale],
  )
  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const x of TEMPLATE_INDEX) c.set(x.category, (c.get(x.category) ?? 0) + 1)
    return c
  }, [])
```

- "最近设计"区块后面依次渲染：

```tsx
      {shelves.map((s) => (
        <TemplateShelf key={s.category} title={t(s.title)} category={s.category} total={s.total} items={s.items} columns={s.columns} />
      ))}
      <TemplateShelf title={t('More kinds of templates')} items={more} columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" categoryLinks />
```

- 原来的"Browse by category"标签列表换成网格，放在"更多类型"栏下面：

```tsx
      <section aria-labelledby="browse-cats" className="mx-auto max-w-6xl px-4 pt-12">
        <h2 id="browse-cats" className="mb-3 text-xl font-bold text-ink-950">{t('Browse by category')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {TEMPLATE_CATEGORIES.map((c) => (
            <Link key={c.id} to={`/templates/${c.id}`}
              className="flex items-baseline justify-between rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm font-semibold text-ink-700 transition-all hover:-translate-y-0.5 hover:border-brand-400 hover:text-brand-700 hover:shadow-sm">
              <span>{categoryLabel(c.id, locale)}</span>
              <span className="text-xs font-medium text-ink-400">{counts.get(c.id) ?? 0}</span>
            </Link>
          ))}
        </div>
      </section>
```

- 在页面底部（`<SiteFooter />` 之前）保留原来那个"Browse all N →"链接：做成一行居中的按钮 `t('Browse all') + ' ' + TEMPLATE_INDEX.length + ' →'`，链接到 `/templates`。

- [ ] **Step 5: 补全翻译**

在 `dict.ts` 的 fr 和 zh 两处各加以下 5 条：

| key | fr | zh |
|---|---|---|
| `Presentations` | `Présentations` | `演示文稿` |
| `Websites` | `Sites web` | `网页` |
| `Mobile apps` | `Applis mobiles` | `手机应用` |
| `More kinds of templates` | `Autres types de modèles` | `更多类型的模板` |
| `See all` | `Tout voir` | `查看全部` |

- [ ] **Step 6: 运行测试和类型检查**

Run: `pnpm --filter @artboard/web exec vitest run && pnpm --filter @artboard/web typecheck`
Expected: 全部通过

- [ ] **Step 7: 在浏览器里看效果**

运行 `pnpm dev`，然后用 agent-browser 或 Playwright 分别在 1440 和 390 两种宽度下截首页的图，用 Read 打开检查：
- 栏位标题、"查看全部"链接、类别名标签都显示正确。
- 手机宽度下，App 卡片不会太高。
- 切换到中文和法语后，文案都已翻译。

- [ ] **Step 8: 提交**

```bash
git add apps/web/src/pages/HomePage.tsx apps/web/src/pages/HomePage.test.tsx apps/web/src/components/TemplateShelf.tsx apps/web/src/i18n/dict.ts
git commit -m "feat(web): homepage shelves for slides, websites, apps and more, plus a category grid with counts"
```
