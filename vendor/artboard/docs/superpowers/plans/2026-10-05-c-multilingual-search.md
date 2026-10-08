# C · 多语言强搜索实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户用任何语言都能搜到模板：西班牙语 "cumpleaños"、日语 "誕生日"、俄语 "день рождения"、泰语 "วันเกิด"、"ppt"、"diapositivas" 这类查询都能命中正确的模板和类别。同时把首屏的模板索引从约 5.7 MB 减到 ≤ 1.8 MB。

**Architecture:**
1. **索引拆分**：`index.json` 只放轻量字段；搜索用的重数据放进 `search-data.json`，概念词典放进 `search-lexicon.json`，都在第一次搜索时懒加载。
2. **搜索引擎**（`packages/editor/src/search/templateSearch.ts`）可选地接收三类资源：
   - extras：描述、i18n 标签、画布文字摘要、派生关键词。
   - 类别同义词。
   - 多语言概念词典（概念 → 各语言词）。查询时做扩展：同一位置的各种译法之间是 OR，不同位置之间是 AND。全部为空时，退回到 OR 查询。
3. **分词**：增加拉丁、希腊、西里尔字母的变音折叠；泰文、老挝文、高棉文、缅甸文用 `Intl.Segmenter` 分词。

**Tech Stack:** MiniSearch 7.2、`Intl.Segmenter`、`Intl.DisplayNames`、Vite 动态 `import()`、Vitest。

**Spec:** `docs/superpowers/specs/2026-10-05-template-showcase-search-images.md`（D6）

## Global Constraints

- `TemplateMeta` 类型必须向后兼容：轻量索引保留 `tags`（英文）和 `i18n.*.name`；去掉 `description`、`i18n.*.description` 和 `i18n.*.tags`。
- `buildTemplateSearch(metas)` 不带第二个参数时，行为必须和现在完全一致，因为 npm 包的嵌入方在用它；新能力全部通过可选的第二个参数提供。
- 变音折叠只去掉 U+0300–U+036F 区段的字符；天城文、泰文、孟加拉文的元音符号必须原样保留。
- 文件大小上限：`src/index.json` ≤ 1 800 000 字节（输出时不缩进）；`src/search-data.json` ≤ 3 500 000 字节；每个模板的画布文字摘要 ≤ 200 个字符。
- 词典覆盖 24 种语言：`es pt de it nl pl sv tr ru uk el ar he fa hi bn ja ko zh zh-Hant th vi id fr`。概念为出现频率最高的 800 个英文标签，加上本计划给出的意图词表。
- **翻译约束**（用户全局 CLAUDE.md）：会话模型是 Fable 时，词典翻译和审校必须交给显式指定 `model: 'opus'` 或 `model: 'sonnet'` 的子代理，不能依赖模型继承。启动子代理需要用户先同意；默认在主循环里按语言分批完成。
- 每个任务单独提交到 `main`。

## Review Focus

1. 搜索资源还没加载完时用户就开始输入 → 显示"搜索中…"，不报错；加载完自动出结果，不需要再次输入。
2. 混合语言查询 "poster 生日" → 两个条件取 AND，结果是生日主题的海报。
3. "resume" 和 "résumé"，"cafe" 和 "café" → 返回相同的结果集。
4. 一个词在不同语言里意思不同（西班牙语 "carta" 既是信也是菜单）→ 各种含义 OR 起来；结果里同时有信纸和菜单是可以接受的，但不能是空结果。
5. 单个 CJK 字符的查询（"花"）→ 能在 100 ms 内返回，不卡顿。

---

### Task C1: 分词升级（变音折叠、东南亚文字分词）

**Files:**
- Modify: `packages/editor/src/search/templateSearch.ts`（`tokenize`）
- Create: `packages/editor/src/search/templateSearch.test.ts`

**Interfaces:**
- Produces: `tokenize(text: string): string[]`（签名不变，行为增强）；新增导出 `foldDiacritics(s: string): string`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import { buildTemplateSearch, foldDiacritics, tokenize } from './templateSearch'

describe('tokenize', () => {
  it('folds Latin/Greek/Cyrillic diacritics', () => {
    expect(tokenize('Café Crème Résumé')).toEqual(['cafe', 'creme', 'resume'])
    expect(foldDiacritics('Ελληνικά ёлка')).toBe('Ελληνικα елка')
  })
  it('keeps Indic vowel signs intact', () => {
    expect(tokenize('शादी कार्ड')).toEqual(['शादी', 'कार्ड'])
    expect(tokenize('বিবাহ')).toEqual(['বিবাহ'])
  })
  it('segments Thai into words', () => {
    const t = tokenize('งานแต่งงาน')
    expect(t).toContain('งาน')
    expect(t.join('')).toContain('แต่ง')
  })
  it('keeps the CJK unigram+bigram behaviour', () => {
    expect(tokenize('音乐海报')).toEqual(['音', '音乐', '乐', '乐海', '海', '海报', '报'])
  })
})

describe('buildTemplateSearch without options (embedder contract)', () => {
  it('still finds by name, tag, category and i18n', () => {
    const s = buildTemplateSearch([
      { id: 'a', name: 'Garden Party', category: 'invitation', tags: ['floral'], width: 1, height: 1, palette: [],
        i18n: { fr: { name: 'Fête au jardin', tags: ['fleurs', 'été', 'fête'] } } },
    ] as never)
    expect(s.search('garden')).toEqual(['a'])
    expect(s.search('fete')).toEqual(['a'])
    expect(s.search('invitation')).toEqual(['a'])
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter artboard exec vitest run src/search/templateSearch.test.ts`
Expected: FAIL（`foldDiacritics` 不存在；"Café" 仍然带变音；泰文没有切开）

- [ ] **Step 3: 实现**

```ts
const SEA_RE = /[฀-໿က-႟ក-៿]/ // Thai, Lao, Myanmar, Khmer
const SEA_RUN_RE = /([฀-໿က-႟ក-៿]+)/

/** Strip combining diacritics (U+0300–036F only, so Indic/Thai vowel signs survive) */
export function foldDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
}

const segmenters = new Map<string, Intl.Segmenter | null>()
function seaWords(run: string): string[] {
  const lang = /[฀-๿]/.test(run) ? 'th' : /[຀-໿]/.test(run) ? 'lo' : /[က-႟]/.test(run) ? 'my' : 'km'
  if (!segmenters.has(lang))
    segmenters.set(lang, typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(lang, { granularity: 'word' }) : null)
  const seg = segmenters.get(lang)
  if (!seg) return cjkTokens(run) // fallback: unigrams + bigrams
  return [...seg.segment(run)].filter((s) => s.isWordLike).map((s) => s.segment)
}
```

在 `tokenize` 里，对非 CJK 的片段先按 `SEA_RUN_RE` 再切一次：东南亚文字的片段交给 `seaWords()`；其余片段先 `foldDiacritics(part.toLowerCase())`，再按原来的分隔符切开。CJK 分支保持不变。

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm --filter artboard exec vitest run src/search/templateSearch.test.ts && pnpm --filter artboard exec vitest run`
Expected: 全部通过。编辑器其他测试不受影响。

- [ ] **Step 5: 提交**

```bash
git add packages/editor/src/search
git commit -m "feat(search): fold Latin diacritics and word-segment Thai/Lao/Khmer/Myanmar"
```

---

### Task C2: 索引拆分和懒加载搜索资源

**Files:**
- Modify: `packages/templates/scripts/build-index.mjs`（同时写出 `src/index.json` 和 `src/search-data.json`，都不缩进）
- Modify: `packages/templates/scripts/detect-lang.mjs`（如果 `templateText` 能直接复用就不用改；画布文字摘要的截取逻辑写在 build-index 里）
- Modify: `packages/templates/src/index.ts`（新增 `loadSearchResources()`）
- Modify: `packages/editor/src/search/templateSearch.ts`（第二个参数 `SearchResources`；新增 `facets`、`text` 两个字段）
- Modify: `packages/editor/src/components/config.ts`（`EditorConfig.loadSearchResources?`）
- Modify: `packages/editor/src/components/panels/TemplatesPanel.tsx`（有资源时使用）
- Modify: `packages/editor/src/index.ts`（导出类型 `SearchResources`、`SearchExtra`）
- Create: `apps/web/src/lib/catalogSearch.ts`（模块级缓存 + `useCatalogSearch()` hook）
- Modify: `apps/web/src/pages/TemplatesPage.tsx`、`apps/web/src/pages/HomePage.tsx`（空闲时预取）、`apps/web/src/pages/EditorPage.tsx`（把资源加载函数传给编辑器）
- Modify: `apps/web/src/components/TemplatePreview.tsx`（描述和标签从完整模板里取）
- Modify: `apps/web/src/pages/TemplatesPage.test.tsx`（搜索相关用例改成异步等待）
- Test: `packages/templates/src/templates.test.ts`（新增大小和同步性不变量）

**Interfaces:**
- Produces（editor）：

```ts
export interface SearchExtra {
  /** descriptions in every locale */ d?: string[]
  /** i18n tags (all locales) */ t?: string[]
  /** on-canvas text excerpt (≤200 chars) */ x?: string
  /** derived English facet keywords */ f?: string[]
}
export interface SearchResources {
  extras?: Record<string, SearchExtra>
  /** category id → synonyms in many languages */
  categoryTerms?: Record<string, string[]>
  /** concept (English) → terms in many languages */
  lexicon?: Record<string, string[]>
}
export function buildTemplateSearch(metas: TemplateMeta[], resources?: SearchResources): TemplateSearch
```

- Produces（templates）：`loadSearchResources(): Promise<SearchResources>`。它动态导入 `./search-data.json` 和 `./search-lexicon.json`；如果词典文件还不存在（C4 之前），就用 `{}` 代替。`categoryTerms` 在 C3 接入。
- Produces（web）：`getCatalogSearch(): Promise<TemplateSearch>`（结果有缓存）、`useCatalogSearch(): TemplateSearch | null`、`prefetchCatalogSearch(): void`

- [ ] **Step 1: 写失败测试（目录不变量）**

在 `packages/templates/src/templates.test.ts` 末尾加：

```ts
import { statSync } from 'node:fs'
describe('catalog payloads', () => {
  it('keeps the eagerly-loaded index small', () => {
    expect(statSync(join(here, 'index.json')).size).toBeLessThanOrEqual(1_800_000)
  })
  it('puts heavy search fields in search-data.json, one entry per template', () => {
    const data = JSON.parse(readFileSync(join(here, 'search-data.json'), 'utf8')) as Record<string, { x?: string }>
    expect(statSync(join(here, 'search-data.json')).size).toBeLessThanOrEqual(3_500_000)
    expect(Object.keys(data).sort()).toEqual(index.map((m) => m.id).sort())
    for (const [id, e] of Object.entries(data)) expect((e.x ?? '').length, id).toBeLessThanOrEqual(200)
  })
  it('light index has no descriptions or i18n tags', () => {
    for (const m of index as unknown as { description?: string; i18n?: Record<string, { tags?: unknown; description?: unknown }> }[]) {
      expect(m.description).toBeUndefined()
      for (const loc of Object.values(m.i18n ?? {})) {
        expect(loc.tags).toBeUndefined()
        expect(loc.description).toBeUndefined()
      }
    }
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/templates.test.ts -t "catalog payloads"`
Expected: FAIL

- [ ] **Step 3: 修改 `build-index.mjs`**

```js
const metas = []
const search = {}
for (const fname of /* …same loop… */) {
  const t = JSON.parse(readFileSync(join(templatesDir, fname), 'utf8'))
  const i18nNames = Object.fromEntries(Object.entries(t.i18n ?? {}).map(([loc, e]) => [loc, { name: e.name }]))
  metas.push({
    id: t.id, name: t.name, category: t.category, tags: t.tags, width: t.width, height: t.height,
    palette: t.palette, author: t.author, i18n: i18nNames,
    lang: detectLanguage(templateText(t)), pageCount: t.pages.length, photos: photoCount(t), images: imageCount(t),
  })
  const descriptions = [t.description, ...Object.values(t.i18n ?? {}).map((e) => e.description)].filter(Boolean)
  const i18nTags = Object.values(t.i18n ?? {}).flatMap((e) => e.tags ?? [])
  search[t.id] = { d: descriptions, t: i18nTags, x: excerpt(templateText(t)), f: facets(t, metas.at(-1)) }
}
writeFileSync(join(here, '..', 'src', 'index.json'), JSON.stringify(metas))
writeFileSync(join(here, '..', 'src', 'search-data.json'), JSON.stringify(search))
```

`excerpt(text)`：把空白压缩成单个空格，去掉重复的词，截取到 200 个字符以内，并在最后一个完整的词处截断（CJK 直接按字符截断）。

`facets(t, meta)` 在这个任务里先返回 `[]`，C3 再实现。

- [ ] **Step 4: 修改搜索引擎**

在 `toIndexed(meta, extra?)` 里：
- `names` 不变（英文名 + i18n 名）。
- `tagsText` = 英文 tags + i18n 里的 tags + `extra.t`。
- 新增 `facets` 字段 = `extra.f`。
- `descriptions` = `meta.description`、i18n 描述，再加上 `extra.d`。
- 新增 `text` 字段 = `extra.x`。

MiniSearch 的配置：`fields` 加上 `'facets'` 和 `'text'`；boost 设为 `{ names: 3, tagsText: 2.2, category: 2, facets: 1.2, descriptions: 1, text: 0.6 }`。

`buildTemplateSearch(metas, resources?)`：把 `resources?.extras?.[id]` 传给 `toIndexed`。`categoryTerms` 和 `lexicon` 留到 C3、C4 使用，这个任务先接受这两个参数但不处理。

- [ ] **Step 5: 模板包的资源加载**

在 `packages/templates/src/index.ts` 里加：

```ts
import type { SearchResources } from 'artboard'

let resources: Promise<SearchResources> | null = null
/** Heavy search data, fetched on first search (never in the main chunk) */
export function loadSearchResources(): Promise<SearchResources> {
  resources ??= Promise.all([
    import('./search-data.json').then((m) => m.default as SearchResources['extras']),
    import('./search-lexicon.json').then((m) => m.default as SearchResources['lexicon']).catch(() => ({})),
  ]).then(([extras, lexicon]) => ({ extras, lexicon }))
  return resources
}
```

（C4 之前 `search-lexicon.json` 还不存在，Vite 遇到不存在的静态 import 会报错。所以这一步要先创建一个只含 `{}` 的 `src/search-lexicon.json` 占位文件。）

- [ ] **Step 6: web 端的 hook**

`apps/web/src/lib/catalogSearch.ts`：

```ts
import { useEffect, useState } from 'react'
import { buildTemplateSearch, type TemplateSearch } from 'artboard'
import { TEMPLATE_INDEX, loadSearchResources } from '@artboard/templates'

let engine: Promise<TemplateSearch> | null = null
let ready: TemplateSearch | null = null

export function getCatalogSearch(): Promise<TemplateSearch> {
  engine ??= loadSearchResources().then((r) => (ready = buildTemplateSearch(TEMPLATE_INDEX, r)))
  return engine
}

export function prefetchCatalogSearch() {
  const go = () => void getCatalogSearch()
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}

export function useCatalogSearch(): TemplateSearch | null {
  const [s, setS] = useState<TemplateSearch | null>(ready)
  useEffect(() => {
    if (s) return
    let alive = true
    getCatalogSearch().then((x) => alive && setS(x))
    return () => {
      alive = false
    }
  }, [s])
  return s
}
```

- `TemplatesPage.tsx`：删除模块级的 `const templateSearch = buildTemplateSearch(TEMPLATE_INDEX)`，改用 `const engine = useCatalogSearch()`。有查询词但 `engine` 还是 `null` 时，`results` 设为 `[]`，结果数那一行显示 `t('Searching…')`；`useMemo` 的依赖里加上 `engine`。
- `HomePage.tsx`：在 `useEffect` 里调用 `prefetchCatalogSearch()`。
- `EditorPage.tsx`：config 里加上 `loadSearchResources`。
- `config.ts`：`EditorConfig` 加一个可选字段：

```ts
  /** heavy multilingual search data, loaded on first search in the Templates panel */
  loadSearchResources?: () => Promise<SearchResources>
```

- `TemplatesPanel.tsx`：`buildTemplateSearch(templates)` 改成在异步拿到资源后再构建。没有提供 `loadSearchResources` 时，行为保持原样。
- `TemplatePreview.tsx`：`localized(meta, locale)` 改为 `localized(template ?? meta, locale)`，因为完整模板里有描述和各语言标签。
- 新文案 `Searching…` 的翻译：fr `Recherche…`，zh `搜索中…`。

- [ ] **Step 7: 修改单元测试**

在 `TemplatesPage.test.tsx` 里，涉及搜索的用例（`search narrows the results`、`shows the empty state…`）在输入之后要改成异步等待：

```ts
await waitFor(() => expect(screen.getByText(/^\d+ templates?$/)).toBeTruthy())
```

Vitest 能直接处理 JSON 的动态 `import()`，不需要 mock。

- [ ] **Step 8: 全量验证**

Run:
```bash
cd packages/templates && node scripts/build-index.mjs && cd ../.. && pnpm test && pnpm --filter @artboard/web typecheck && pnpm --filter @artboard/web build
ls -la packages/templates/src/index.json packages/templates/src/search-data.json
```
Expected：测试全部通过；`index.json` ≤ 1.8 MB；构建产物里，`search-data` 是单独的 chunk，没有被打进主 chunk。用 `ls -S apps/web/dist/assets | head` 找出最大的几个文件确认。

- [ ] **Step 9: 提交**

```bash
git add packages/templates packages/editor/src apps/web/src
git commit -m "perf(templates): split the catalog index; load multilingual search data on first search"
```

完成后在 ROADMAP.md 里勾掉"Shrink the 6 MB first-load bundle"，并写上实际测得的主 chunk 大小。

---

### Task C3: 类别同义词与派生关键词

**Files:**
- Create: `packages/templates/src/category-synonyms.ts`
- Modify: `packages/templates/src/index.ts`（`loadSearchResources` 返回值里带上 `categoryTerms`）
- Modify: `packages/templates/scripts/build-index.mjs`（实现 `facets()`）
- Modify: `packages/editor/src/search/templateSearch.ts`（`category` 字段要拼进同义词）
- Test: `packages/templates/src/category-synonyms.test.ts`

**Interfaces:**
- Produces: `CATEGORY_SYNONYMS: Record<TemplateCategoryId, string[]>`

- [ ] **Step 1: 写测试**

```ts
import { describe, expect, it } from 'vitest'
import { TEMPLATE_CATEGORIES } from './categories'
import { CATEGORY_SYNONYMS } from './category-synonyms'

describe('category synonyms', () => {
  it('cover every category with at least 25 terms', () => {
    for (const c of TEMPLATE_CATEGORIES) expect(CATEGORY_SYNONYMS[c.id]?.length ?? 0, c.id).toBeGreaterThanOrEqual(25)
  })
  it('contain the key cross-language sentinels', () => {
    const has = (id: keyof typeof CATEGORY_SYNONYMS, ...terms: string[]) =>
      terms.forEach((t) => expect(CATEGORY_SYNONYMS[id], `${id}:${t}`).toContain(t))
    has('presentation', 'ppt', 'slides', 'deck', 'diapositivas', 'スライド', 'презентация', '幻灯片', 'folien')
    has('website', 'landing page', 'sitio web', 'ウェブサイト', 'веб-сайт', '网站', 'webseite')
    has('mobile-app', 'app', 'ui', 'aplicación', 'アプリ', '앱', 'приложение', '应用')
    has('resume', 'cv', 'currículum', 'lebenslauf', '履歴書', '이력서', 'резюме', '简历')
    has('social-post', 'instagram', 'post', 'publicación', '投稿', '게시물', 'пост')
  })
  it('are lowercase and unique per category', () => {
    for (const [id, list] of Object.entries(CATEGORY_SYNONYMS)) {
      expect(new Set(list).size, id).toBe(list.length)
      for (const t of list) expect(t, id).toBe(t.toLowerCase())
    }
  })
})
```

- [ ] **Step 2: 写同义词表**

每个类别覆盖 Global Constraints 里的 24 种语言，再加上常见英文同义词和产品名（例如 presentation 加 ppt、pptx、keynote、google slides、pitch deck；social-post 加 instagram、facebook、小红书、xiaohongshu）。每种语言 1–3 个词，全部小写。下面是格式示例，其余 30 个类别照这个格式写完整：

```ts
import type { TemplateCategoryId } from './categories'

/** Lowercase search synonyms per category, across the 24 search languages + common product names */
export const CATEGORY_SYNONYMS: Record<TemplateCategoryId, string[]> = {
  presentation: [
    'presentation', 'slides', 'slide deck', 'deck', 'pitch deck', 'ppt', 'pptx', 'powerpoint', 'keynote', 'google slides',
    'présentation', 'diaporama', 'diapositives', 'presentación', 'diapositivas', 'apresentação', 'slides de apresentação',
    'präsentation', 'folien', 'presentazione', 'diapositive', 'presentatie', 'prezentacja', 'slajdy', 'presentation bilder',
    'sunum', 'slayt', 'презентация', 'слайды', 'презентація', 'слайди', 'παρουσίαση', 'عرض تقديمي', 'شرائح', 'מצגת',
    'ارائه', 'اسلاید', 'प्रस्तुति', 'स्लाइड', 'উপস্থাপনা', 'স্লাইড', 'プレゼン', 'プレゼンテーション', 'スライド',
    '프레젠테이션', '슬라이드', '演示文稿', '幻灯片', '演示', '简报', '簡報', '投影片', 'งานนำเสนอ', 'สไลด์',
    'bản trình bày', 'trình chiếu', 'presentasi', 'salindia',
  ],
  // … 30 more categories in the same shape …
}
```

如果会话模型是 Fable，这张表属于翻译工作，必须交给子代理完成。

- [ ] **Step 3: 引擎拼接同义词 + 派生关键词**

`toIndexed` 的 `category` 字段改为 `[meta.category.replace(/-/g, ' '), ...(resources.categoryTerms?.[meta.category] ?? [])].join(' ')`。`loadSearchResources` 的返回值加上 `categoryTerms`。在 `loadSearchResources` 里用 `import('./category-synonyms').then((m) => m.CATEGORY_SYNONYMS)` 动态加载：静态 import 不管在哪里引用，都会被打进主 chunk。

`build-index.mjs` 的 `facets(t, meta)` 返回英文关键词：
- 方向：`portrait` / `landscape` / `square`，判断规则和 `TemplatesPage.orientationOf` 一致。
- `pageCount > 1` 时加 `multi-page`。
- `images > 0` 时加 `illustrated` 和 `with images`。
- `photos > 0` 时加 `photo` 和 `photo frames`。
- 两者都为 0 时加 `no photos`。
- 颜色族：按 `TemplatesPage` 的 `COLOR_FILTERS` 色相规则，把 palette 里的颜色归类，输出 `red` 等颜色名。在 build 脚本里写一个精简版的 hue/chroma/luminance 计算。
- 设计语言：`new Intl.DisplayNames(['en'], { type: 'language' }).of(lang).toLowerCase()`，再加上本族语名 `new Intl.DisplayNames([lang], { type: 'language' }).of(lang)`，例如 `japanese` 和 `日本語`；`lang` 为 `und` 时跳过。

- [ ] **Step 4: 运行测试，重建索引，提交**

Run: `cd packages/templates && node scripts/build-index.mjs && pnpm exec vitest run && cd ../.. && pnpm test`
Expected: 全部通过；`search-data.json` 仍然 ≤ 3.5 MB。

```bash
git add packages/templates packages/editor/src/search
git commit -m "feat(search): multilingual category synonyms and derived facet keywords"
```

---

### Task C4: 多语言概念词典和查询扩展

**Files:**
- Create: `packages/templates/scripts/lexicon-concepts.mjs` → 生成 `packages/templates/lexicon/concepts.json`
- Create: `packages/templates/lexicon/<lang>.json`（24 个文件）
- Create: `packages/templates/scripts/build-lexicon.mjs` → 生成 `packages/templates/src/search-lexicon.json`（覆盖 C2 的占位文件）
- Modify: `packages/editor/src/search/templateSearch.ts`（查询扩展）
- Test: `packages/editor/src/search/templateSearch.test.ts`（扩展逻辑）
- Test: `packages/templates/src/search.multilingual.test.ts`（用真实目录做验收）
- Modify: `packages/templates/package.json`（scripts 加 `"lexicon": "node scripts/build-lexicon.mjs"`；并在 `build-index.mjs` 末尾自动调用 build-lexicon，或者在 AUTHORING.md 里写明需要手动运行）

**Interfaces:**
- `concepts.json`：`string[]`（小写英文概念，去重）
- `lexicon/<lang>.json`：`Record<concept, string[]>`（每个概念 1–4 个词，小写，不能和英文原词重复）
- `search-lexicon.json`：`Record<concept, string[]>`（把所有语言的词合并去重）
- 引擎内部：`expandQuery(q: string, reverse: Map<string, string[]>): Query`（MiniSearch 的查询树）

- [ ] **Step 1: 生成概念清单**

`scripts/lexicon-concepts.mjs` 做两件事：

1. 统计 `src/index.json` 里英文 tags 的出现频率，取前 800 个。跳过类别 id（类别已经有同义词表）和纯语言名（例如 japanese，这类由 facets 处理）。
2. 合并以下意图词表（照抄）：

```
birthday, wedding, anniversary, baby shower, graduation, funeral, memorial, christmas, new year, lunar new year,
ramadan, eid, diwali, easter, halloween, valentine, mother's day, father's day, thanksgiving, black friday, sale,
discount, coupon, promotion, grand opening, hiring, job, recruitment, event, conference, workshop, webinar, meetup,
concert, festival, exhibition, menu, restaurant, cafe, coffee, bakery, bar, food, recipe, real estate, travel,
hotel, tourism, fitness, gym, yoga, sports, football, running, beauty, salon, spa, fashion, wellness, health,
medical, dental, pharmacy, education, school, university, kids, course, class, lesson, worksheet, certificate,
award, thank you, invitation, announcement, newsletter, report, annual report, proposal, pitch, portfolio,
business, startup, marketing, branding, logo, product launch, e-commerce, shop, store, online store, landing page,
dashboard, onboarding, login, profile, settings, checkout, app, music, podcast, video, gaming, photography, art,
nature, flowers, floral, animals, pets, dog, cat, ocean, beach, summer, winter, spring, autumn, minimal, modern,
vintage, retro, elegant, luxury, cute, playful, bold, dark, colorful, pastel, hand-drawn, watercolor, geometric,
red, orange, yellow, green, blue, purple, pink, black, white, gold, portrait, landscape, square, multi-page,
illustrated, photo, no photos
```

输出去重后的 `lexicon/concepts.json`，约 950 项。

- [ ] **Step 2: 写失败测试（引擎的扩展逻辑）**

在 `templateSearch.test.ts` 里加：

```ts
describe('lexicon query expansion', () => {
  const metas = [
    { id: 'bday', name: 'Neon Party', category: 'poster', tags: ['birthday', 'neon'], width: 1, height: 1, palette: [] },
    { id: 'wed', name: 'Olive Vows', category: 'invitation', tags: ['wedding'], width: 1, height: 1, palette: [] },
    { id: 'menu', name: 'Trattoria', category: 'menu', tags: ['restaurant'], width: 1, height: 1, palette: [] },
    { id: 'letter', name: 'Studio Letter', category: 'letterhead', tags: ['letter'], width: 1, height: 1, palette: [] },
  ] as never
  const s = buildTemplateSearch(metas, {
    lexicon: {
      birthday: ['cumpleaños', '誕生日', 'день рождения', 'วันเกิด'],
      wedding: ['hochzeit', 'boda'],
      menu: ['carta'],
      letter: ['carta'],
      poster: ['cartel', '海报'],
    },
    categoryTerms: { poster: ['cartel', '海报'] },
  })
  it('expands single words and multi-word phrases in any script', () => {
    expect(s.search('cumpleaños')).toEqual(['bday'])
    expect(s.search('誕生日')).toEqual(['bday'])
    expect(s.search('день рождения')).toEqual(['bday'])
    expect(s.search('วันเกิด')).toEqual(['bday'])
    expect(s.search('Hochzeit')).toEqual(['wed'])
  })
  it('ORs the senses of an ambiguous word', () => {
    expect(s.search('carta').sort()).toEqual(['letter', 'menu'])
  })
  it('ANDs separate parts of a mixed-language query', () => {
    expect(s.search('海报 cumpleaños')).toEqual(['bday'])
  })
  it('falls back to OR rather than returning nothing', () => {
    expect(s.search('boda xyzzy')).toEqual(['wed'])
  })
})
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm --filter artboard exec vitest run src/search/templateSearch.test.ts -t lexicon`
Expected: FAIL

- [ ] **Step 4: 实现查询扩展**

先核实 MiniSearch 7.2 的嵌套查询行为：
1. `search({ combineWith: 'OR', queries: [...] })` 能否接受嵌套的 `{ combineWith, queries }` 对象；
2. 嵌套对象里的字符串子查询，按哪一层的 `combineWith` 组合它分出来的词。

写一个只有 2 个文档的小测试验证这两点。按核实的结果，每一个"备选项"都包成 `{ combineWith: 'AND', queries: [alt] }`，避免 CJK 字符串被拆成单字之后用 OR 组合，导致什么都能匹配上。

```ts
function buildReverse(lexicon: Record<string, string[]>): Map<string, string[]> {
  const rev = new Map<string, string[]>()
  const add = (term: string, concept: string) => {
    const key = foldDiacritics(term.toLowerCase().trim())
    const list = rev.get(key) ?? []
    if (!list.includes(concept)) list.push(concept)
    rev.set(key, list)
  }
  for (const [concept, terms] of Object.entries(lexicon)) {
    add(concept, concept)
    for (const t of terms) add(t, concept)
  }
  return rev
}

/** Greedy longest-phrase match over whitespace segments; each slot = the words + their concepts, ORed */
function expandQuery(q: string, rev: Map<string, string[]>) {
  const segs = foldDiacritics(q.toLowerCase()).split(/\s+/).filter(Boolean)
  const slots: { combineWith: 'OR'; queries: object[] }[] = []
  for (let i = 0; i < segs.length; ) {
    let matched = 0
    let concepts: string[] = []
    for (let n = Math.min(4, segs.length - i); n >= 1; n--) {
      const phrase = segs.slice(i, i + n).join(' ')
      const hit = rev.get(phrase)
      if (hit) {
        matched = n
        concepts = hit
        break
      }
    }
    const n = matched || 1
    const text = segs.slice(i, i + n).join(' ')
    const alts = [text, ...concepts.filter((c) => c !== text)]
    slots.push({ combineWith: 'OR', queries: alts.map((alt) => ({ combineWith: 'AND', queries: [alt] })) })
    i += n
  }
  return slots
}
```

`search(query)`：
- 有词典时：先执行 `mini.search({ combineWith: 'AND', queries: expandQuery(q, rev) })`；如果结果为空，再执行 `mini.search({ combineWith: 'OR', queries: expandQuery(q, rev) })`。
- 没有词典时：保持原来的行为。

另外要处理 CJK 查询中间没有空格的情况，例如 "生日海报"：整句查不到词典条目时，对这个 CJK 片段再做一次"从左到右、最长匹配"的子串切分。每切出一个词典里有的子串，就单独作为一个 slot。为此再加一个测试：`expect(s.search('海报誕生日')).toEqual(['bday'])`。

- [ ] **Step 5: 运行，确认通过**

Run: `pnpm --filter artboard exec vitest run src/search/templateSearch.test.ts`
Expected: PASS

- [ ] **Step 6: 写 24 种语言的词典文件**

对每种语言，把 `concepts.json` 里的全部概念翻译出来，写成 `lexicon/<lang>.json`。规则如下：
- 给出用户**实际会搜的词**：口语说法、常见缩写、复数和变形。例如德语给出复合词的常见形式；日语可以同时给汉字和片假名写法。
- 全部小写，不要重复英文原词，不确定的宁可省略，不要硬凑。
- `zh` 写简体，`zh-Hant` 写繁体，两者分开成两个文件。
- 每种语言分批完成，每批 200 个概念，每批写完立即保存文件，防止中断丢失。
- **会话模型是 Fable 时，这一步必须交给子代理，显式指定 `model: 'opus'` 或 `'sonnet'`**；启动子代理之前需要用户同意。

`scripts/build-lexicon.mjs`：读取 `concepts.json` 和全部 `lexicon/*.json`，合并成 `src/search-lexicon.json`（`concept → 所有语言的词，去重`）。运行时打印每种语言的覆盖率；任何一种语言覆盖率低于 95% 时以退出码 1 退出。

- [ ] **Step 7: 审校词典**

每种语言随机抽 50 条，用一遍新的审校视角检查：有没有错译、有没有词不达意、有没有和其他概念冲突。修正后重新运行 build-lexicon。会话模型是 Fable 时，审校同样交给子代理。

- [ ] **Step 8: 写真实目录的验收测试**

`packages/templates/src/search.multilingual.test.ts`：

```ts
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildTemplateSearch } from '../../editor/src/search/templateSearch'
import { CATEGORY_SYNONYMS } from './category-synonyms'

const here = dirname(fileURLToPath(import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(join(here, f), 'utf8'))
const index = read('index.json') as { id: string; category: string; tags: string[] }[]
const engine = buildTemplateSearch(index as never, {
  extras: read('search-data.json'),
  lexicon: read('search-lexicon.json'),
  categoryTerms: CATEGORY_SYNONYMS,
})
const byId = new Map(index.map((m) => [m.id, m]))
const top = (q: string, n = 20) => engine.search(q).slice(0, n).map((id) => byId.get(id)!)
const tagged = (q: string, tag: string) =>
  expect(top(q).some((m) => m.tags.map((t) => t.toLowerCase()).includes(tag)), `${q} → ${tag}`).toBe(true)
const mostlyCategory = (q: string, cat: string) =>
  expect(top(q, 10).filter((m) => m.category === cat).length, `${q} → ${cat}`).toBeGreaterThanOrEqual(7)

describe('search in any language (real catalog)', () => {
  it('finds birthday designs in many languages', () => {
    for (const q of ['birthday', 'cumpleaños', 'anniversaire', '生日', '誕生日', '생일', 'день рождения', 'जन्मदिन', 'วันเกิด', 'doğum günü', 'aniversário'])
      tagged(q, 'birthday')
  })
  it('finds weddings', () => {
    for (const q of ['hochzeit', 'boda', 'matrimonio', '婚礼', '結婚式', '결혼식', 'свадьба', 'زفاف']) tagged(q, 'wedding')
  })
  it('maps category words in any language', () => {
    for (const q of ['ppt', 'diapositivas', 'スライド', 'презентация', '幻灯片']) mostlyCategory(q, 'presentation')
    for (const q of ['currículum', 'lebenslauf', '履歴書', '이력서', '简历']) mostlyCategory(q, 'resume')
    for (const q of ['sitio web', 'ウェブサイト', '网站']) mostlyCategory(q, 'website')
  })
  it('keeps diacritic-insensitive results', () => {
    expect(engine.search('resume').slice(0, 10)).toEqual(engine.search('résumé').slice(0, 10))
  })
  it('indexes on-canvas text: a distinctive word from a design finds that design', () => {
    const data = read('search-data.json') as Record<string, { x?: string }>
    const sample = index.filter((_, i) => i % 170 === 0) // deterministic ~20
    let hits = 0
    for (const m of sample) {
      const word = (data[m.id].x ?? '').split(/\s+/).filter((w) => w.length >= 6).sort((a, b) => b.length - a.length)[0]
      if (!word) continue
      if (engine.search(word).slice(0, 50).includes(m.id)) hits++
    }
    expect(hits).toBeGreaterThanOrEqual(15)
  })
})
```

- [ ] **Step 9: 运行全量测试，在浏览器里实测，然后提交**

Run: `cd packages/templates && node scripts/build-lexicon.mjs && node scripts/build-index.mjs && cd ../.. && pnpm test && pnpm --filter @artboard/web typecheck`
Expected: 全部通过

在 `pnpm dev` 下打开模板页，依次输入 "cumpleaños"、"誕生日"、"ppt"、"poster 生日"，截图后用 Read 打开确认结果。第一次搜索时，词典文件应该作为一个单独的网络请求加载。

```bash
git add packages/templates packages/editor/src/search
git commit -m "feat(search): 24-language concept lexicon with query expansion"
```
