# D · AI 模板生成工具链（常驻仓库）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让任何 AI agent（Claude Code、Codex、Gemini CLI……）在这个仓库里都能稳定地做出高质量带图模板：用**真实渲染器**出图并读取溢出报告，用三种方式生成并登记图片，跑质量审查，整个流程由文档和 skill 讲清楚。不用再每次批量生成都在临时目录里重写脚本。

**Architecture:** `apps/web/render.html` 是只在开发时使用的渲染页，挂载编辑器真实的 `PageRenderer`，对外暴露 `window.__renderPage()` 和 `window.__measure()`。`packages/templates/tools/` 下的 Node 脚本用 Playwright 启动 Chromium：一是渲染模板截图，二是把代码绘图渲染成 WebP，三是把各种图片转成 WebP 并登记进 manifest（复用计划 A 的 `assets-core.mjs`）。`audit.mjs` 报告 validator 管不到的质量问题。文档放在 `IMAGES.md`、`AUTHORING.md`、`.claude/skills/make-templates/SKILL.md` 和根目录 `AGENTS.md`。

**Tech Stack:** Playwright 1.61（已在 `apps/web` 的 devDependencies 里）、Vite 8 dev server（用 Node API 编程方式启动）、Node ESM。

**Spec:** `docs/superpowers/specs/2026-10-05-template-showcase-search-images.md`（D7）

## Global Constraints

- 依赖计划 A 已完成（`scripts/assets-core.mjs` 和 `asset:` 规则）。
- 工具输出放在 `packages/templates/.render/` 和 `packages/templates/.cache/`，**必须加进 `.gitignore`**。
- 不新增原生依赖（不用 sharp）：WebP 编码在 Chromium 页面里用 `canvas.toBlob('image/webp', q)` 完成。
- 图片 API 的 Key 只从环境变量读：`OPENAI_API_KEY`、`GEMINI_API_KEY`、`FAL_KEY`。模型名用 `OAB_IMAGE_MODEL` 覆盖；**写代码之前先查官方文档，确认当前可用的模型 id 和接口格式**，不能凭记忆硬编码。
- Key 绝不写进 manifest、日志或提交；manifest 里只记录 provider 和模型名。
- 所有工具对已存在的同名资产默认拒绝覆盖，要加 `--force` 才覆盖。
- **翻译约束**（来自用户全局 CLAUDE.md）：当前会话模型是 Fable 时，所有翻译和翻译审查都必须交给 `model: 'opus'` 或 `model: 'sonnet'` 的子代理，并且要显式写明 model。启动子代理需要用户同意；默认在主循环里分批完成。
- 每个任务单独提交到 `main`。

## Review Focus

1. 5173 端口已被占用、或者开发服务器已经在跑 → `render.mjs` 自动换一个空闲端口（或用 `OAB_RENDER_URL` 复用现有服务），不能挂起。
2. 字体还没加载完就截图 → 截出来是回退字体，CJK 会变成方块。必须等每个字族和字重都 `document.fonts.load` 完成后再截。
3. 生成图片时用了已存在的名字 → 不加 `--force` 时直接报错退出，原文件不动。
4. 没有 API Key 时运行 `gen.mjs` → 给出明确提示（缺哪个变量，可以改用 `art.mjs` 或 `import.mjs`），退出码不为 0。
5. prompt 是中文、日文等非 ASCII 文本 → manifest 以 UTF-8 原样保存，`JSON.parse` 回读一致。

---

### Task D1: 真实渲染器的出图工具 `render.mjs`

**Files:**
- Create: `apps/web/render.html`
- Create: `apps/web/src/render/main.tsx`
- Create: `packages/templates/tools/render.mjs`
- Create: `packages/templates/tools/lib/browser.mjs`（启动 Vite 和 Chromium 的公共代码，D2 也会复用）
- Modify: `packages/templates/package.json`（devDependencies 加 `"playwright": "^1.61.0"`；scripts 加 `"render": "node tools/render.mjs"`）
- Modify: `.gitignore`（加 `packages/templates/.render/`、`packages/templates/.cache/`）

**Interfaces:**
- Produces:
  - `withRenderPage(fn: (page: import('playwright').Page) => Promise<T>): Promise<T>`：启动或复用 Vite，打开 `render.html`，调用 `fn`，最后统一清理
  - `withBrowser(fn: (page) => Promise<T>): Promise<T>`：只起 Chromium，不起 Vite（给 D2 用）
  - `inlineAssetsForRender(template): template`：从磁盘读取资产，把 `asset:x` 换成 data URL，这样渲染时不需要资产服务器
  - 页面全局函数：`window.__renderPage(template, pageIndex): Promise<void>`、`window.__measure(): MeasureItem[]`
  - `MeasureItem = { id: string, kind: 'overflow' | 'wrapped' | 'offpage', detail: string }`
  - CLI：`node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir]` → 每页输出一张 `.render/<slug>/p<N>.png`，外加 `.render/<slug>/measure.json`

- [ ] **Step 1: 渲染页**

`apps/web/render.html`：

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Artboard render</title>
    <style>html,body{margin:0;background:#fff}</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/render/main.tsx"></script>
  </body>
</html>
```

`apps/web/src/render/main.tsx`：

```tsx
// Dev-only page driven by packages/templates/tools/render.mjs. Not part of the
// production build (vite only builds index.html unless told otherwise).
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { PageRenderer, ensureDocumentFonts, fontAvailability, type Template } from 'artboard'
import 'artboard/styles.css'

type MeasureItem = { id: string; kind: 'overflow' | 'wrapped' | 'offpage'; detail: string }

declare global {
  interface Window {
    __renderPage: (t: Template, pageIndex: number) => Promise<void>
    __measure: () => MeasureItem[]
  }
}

const root = createRoot(document.getElementById('root')!)
let current: Template | null = null
let currentPage = 0

window.__renderPage = async (t, pageIndex) => {
  current = t
  currentPage = pageIndex
  flushSync(() =>
    root.render(
      <div id="oab-page" style={{ width: t.width, height: t.height, position: 'relative', overflow: 'hidden' }}>
        <PageRenderer page={t.pages[pageIndex]} width={t.width} height={t.height} />
      </div>,
    ),
  )
  ensureDocumentFonts({ pages: t.pages } as Parameters<typeof ensureDocumentFonts>[0], fontAvailability)
  // wait for every family/weight actually used, not just "fonts.ready"
  const wanted = new Set<string>()
  const visit = (els: Template['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.type === 'text') wanted.add(`${el.italic ? 'italic ' : ''}${el.fontWeight} 32px "${el.fontFamily}"`)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(t.pages[pageIndex].elements)
  const deadline = Date.now() + 15000
  for (const spec of wanted) {
    while (Date.now() < deadline) {
      await document.fonts.load(spec).catch(() => [])
      if (document.fonts.check(spec)) break
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

window.__measure = () => {
  const out: MeasureItem[] = []
  if (!current) return out
  const pageBox = document.getElementById('oab-page')!.getBoundingClientRect()
  for (const node of document.querySelectorAll<HTMLElement>('[data-el-type="text"]')) {
    const id = node.dataset.elId!
    const inner = node.firstElementChild as HTMLElement | null
    if (!inner) continue
    const contentH = inner.scrollHeight
    if (contentH > node.clientHeight + 2)
      out.push({ id, kind: 'overflow', detail: `content ${contentH}px > box ${node.clientHeight}px` })
    // count rendered lines vs authored lines (\n): extra lines = unintended wrap
    const range = document.createRange()
    range.selectNodeContents(inner)
    const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
    const authored = (inner.textContent ?? '').split('\n').length
    const rotated = node.style.transform.includes('rotate')
    if (!rotated && tops.size > authored)
      out.push({ id, kind: 'wrapped', detail: `${tops.size} lines rendered, ${authored} authored` })
  }
  for (const node of document.querySelectorAll<HTMLElement>('#oab-page > [data-oab-page] > [data-el-id]')) {
    const r = node.getBoundingClientRect()
    if (r.right < pageBox.left || r.left > pageBox.right || r.bottom < pageBox.top || r.top > pageBox.bottom)
      out.push({ id: node.dataset.elId!, kind: 'offpage', detail: 'entirely outside the page' })
  }
  return out
}
```

先核实：`PageRenderer` 输出的 DOM 结构里，文字元素的 `[data-el-type="text"]` 下面第一层子节点是否就是承载文字的块（看 `renderers.tsx` 里的 `TextBody`）。如果不是，把 `inner` 的选择器改成实际的文字容器。

- [ ] **Step 2: 核实 render.html 不会进入生产构建**

Run: `pnpm --filter @artboard/web build && ls apps/web/dist`
Expected: `dist` 里**没有** `render.html`。如果有，就在 `apps/web/vite.config.ts` 里显式写 `build.rollupOptions.input: { main: 'index.html' }`。

- [ ] **Step 3: 公共浏览器模块 `tools/lib/browser.mjs`**

```js
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const TEMPLATES_ROOT = join(here, '..', '..')
const WEB_ROOT = join(TEMPLATES_ROOT, '..', '..', 'apps', 'web')

async function launch() {
  try {
    return await chromium.launch()
  } catch {
    // fall back to the system Chrome when Playwright's browser isn't installed
    return await chromium.launch({ channel: 'chrome' })
  }
}

export async function withBrowser(fn) {
  const browser = await launch()
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    return await fn(page)
  } finally {
    await browser.close()
  }
}

/** Boot (or reuse via OAB_RENDER_URL) the web dev server and open render.html */
export async function withRenderPage(fn) {
  let server = null
  let base = process.env.OAB_RENDER_URL
  if (!base) {
    server = await createServer({ root: WEB_ROOT, server: { port: 0, strictPort: false }, logLevel: 'error' })
    await server.listen()
    base = server.resolvedUrls.local[0]
  }
  try {
    return await withBrowser(async (page) => {
      await page.goto(new URL('render.html', base).href)
      await page.waitForFunction(() => typeof window.__renderPage === 'function', null, { timeout: 60_000 })
      return fn(page)
    })
  } finally {
    await server?.close()
  }
}

/** asset:<file> → data URL read from disk, so renders need no asset server */
export function inlineAssetsForRender(t) {
  const copy = JSON.parse(JSON.stringify(t))
  const mime = { webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' }
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src.startsWith('asset:')) {
        const name = el.src.slice(6)
        try {
          const buf = readFileSync(join(TEMPLATES_ROOT, 'assets', 'img', name))
          el.src = `data:${mime[name.split('.').pop()]};base64,${buf.toString('base64')}`
        } catch {
          el.src = ''
        }
      } else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of copy.pages) visit(p.elements)
  return copy
}
```

- [ ] **Step 4: CLI `tools/render.mjs`**

```js
#!/usr/bin/env node
/**
 * Render templates with the editor's real PageRenderer and report text problems.
 *   node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir]
 * Writes .render/<slug>/p<N>.png + measure.json. Look at every PNG.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'

const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const pagesArg = opt('--pages')
const scale = Number(opt('--scale') ?? 1)
const outRoot = opt('--out') ?? join(TEMPLATES_ROOT, '.render')
const slugs = args.map((a) => a.split('/').pop().replace(/\.json$/, ''))
if (!slugs.length) {
  console.error('usage: node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir]')
  process.exit(2)
}

let problems = 0
await withRenderPage(async (page) => {
  for (const slug of slugs) {
    const t = inlineAssetsForRender(JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8')))
    const pages = pagesArg ? pagesArg.split(',').map((n) => Number(n) - 1) : t.pages.map((_, i) => i)
    const dir = join(outRoot, slug)
    mkdirSync(dir, { recursive: true })
    const report = {}
    await page.setViewportSize({ width: t.width, height: t.height })
    for (const i of pages) {
      await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx), [t, i])
      const file = join(dir, `p${i + 1}.png`)
      await page.locator('#oab-page').screenshot({ path: file, scale: scale === 1 ? 'css' : 'device' })
      report[`p${i + 1}`] = await page.evaluate(() => window.__measure())
      problems += report[`p${i + 1}`].length
      console.log(`  ${file}${report[`p${i + 1}`].length ? `  ⚠ ${report[`p${i + 1}`].length} issue(s)` : ''}`)
    }
    writeFileSync(join(dir, 'measure.json'), JSON.stringify(report, null, 2))
  }
})
console.log(problems ? `⚠ ${problems} text/layout issue(s) — see measure.json` : '✓ no text/layout issues')
```

如果 `--scale` 大于 1，要用 `deviceScaleFactor = scale` 新建一个 page。实现时可以把 `scale` 传进 `withBrowser`，改成 `withBrowser(fn, { deviceScaleFactor })`。

- [ ] **Step 5: 安装依赖并做冒烟测试**

Run:
```bash
pnpm install
cd packages/templates
node tools/render.mjs presentation-norrkoping-hockey-sponsorship-g2242 business-card-x
```
（slug 用 `ls templates | grep g2242` 和任意一张名片模板替换。）
Expected：每页一张 PNG，`measure.json` 能生成。**用 Read 工具打开 PNG 看一眼**：CJK、阿拉伯文要用正确字体显示，不能是方块；画面和编辑器里看到的一致。

- [ ] **Step 6: 提交**

```bash
git add apps/web/render.html apps/web/src/render packages/templates/tools packages/templates/package.json pnpm-lock.yaml .gitignore
git commit -m "feat(templates): render templates headlessly with the real renderer + text overflow report"
```

---

### Task D2: 三种图片来源的工具（art / gen / import）

**Files:**
- Create: `packages/templates/tools/images/lib.mjs`
- Create: `packages/templates/tools/images/art.mjs`
- Create: `packages/templates/tools/images/gen.mjs`
- Create: `packages/templates/tools/images/import.mjs`
- Test: `packages/templates/src/images-lib.test.ts`
- Modify: `packages/templates/package.json` scripts：`"img:art"`、`"img:gen"`、`"img:import"`

**Interfaces:**
- Consumes: A1 的 `ASSET_NAME_RE`、`ASSET_LIMITS`、`imageSize`、`svgProblems`、`ASSETS_ROOT`；D1 的 `withBrowser`
- Produces:
  - `encodeWebp(input: Buffer, { maxSide?: number, quality?: number, mime?: string }): Promise<Buffer>`：在 Chromium 里解码、按需缩小、编码成 WebP；如果结果超过 `ASSET_LIMITS.rasterBytes`，以 0.06 为步长降低质量重试，最低降到 0.6
  - `registerAsset(name: string, file: Buffer, entry: Omit<AssetEntry, 'bytes'|'width'|'height'>, opts?: { force?: boolean, root?: string }): AssetEntry`：写入 `img/<name>`，更新 manifest（键按字母排序，2 空格缩进，结尾换行）
  - `assertNewName(name: string, opts?: { force?: boolean, root?: string }): void`
  - 三个 CLI（参数见下面各步骤）

- [ ] **Step 1: 写失败测试（只测纯 Node 部分）**

`packages/templates/src/images-lib.test.ts`：

```ts
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertNewName, registerAsset } from '../tools/images/lib.mjs'

const WEBP_1x1 = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64')
const root = () => {
  const r = mkdtempSync(join(tmpdir(), 'oab-img-'))
  mkdirSync(join(r, 'img'))
  writeFileSync(join(r, 'manifest.json'), '{"version":1,"assets":{}}')
  return r
}
const base = { kind: 'illustration', method: 'api', generator: 'x', author: 'M', license: 'CC0-1.0', createdAt: '2026-10-05', prompt: '潮汐 · 夜明け' }

describe('registerAsset', () => {
  it('writes the file and a sorted manifest entry with measured size/bytes, UTF-8 intact', () => {
    const r = root()
    const e = registerAsset('dot.webp', WEBP_1x1, base, { root: r })
    expect(e).toMatchObject({ width: 1, height: 1, bytes: WEBP_1x1.length })
    const m = JSON.parse(readFileSync(join(r, 'manifest.json'), 'utf8'))
    expect(m.assets['dot.webp'].prompt).toBe('潮汐 · 夜明け')
  })
  it('refuses to overwrite without force, and rejects bad names', () => {
    const r = root()
    registerAsset('dot.webp', WEBP_1x1, base, { root: r })
    expect(() => assertNewName('dot.webp', { root: r })).toThrow(/exists/)
    expect(() => assertNewName('Bad Name.webp', { root: r })).toThrow(/name/)
    expect(() => assertNewName('dot.webp', { root: r, force: true })).not.toThrow()
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/images-lib.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `tools/images/lib.mjs`**

```js
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ASSETS_ROOT, ASSET_LIMITS, ASSET_NAME_RE, imageSize, svgProblems } from '../../scripts/assets-core.mjs'
import { withBrowser } from '../lib/browser.mjs'

export function assertNewName(name, { force = false, root = ASSETS_ROOT } = {}) {
  if (!ASSET_NAME_RE.test(name)) throw new Error(`bad asset name "${name}" (lowercase-slug.webp|svg|png|jpg)`)
  if (!force && existsSync(join(root, 'img', name))) throw new Error(`asset "${name}" exists — pick a new name or pass --force`)
}

export function registerAsset(name, file, entry, { force = false, root = ASSETS_ROOT } = {}) {
  assertNewName(name, { force, root })
  if (name.endsWith('.svg')) {
    const problems = svgProblems(file.toString('utf8'))
    if (problems.length) throw new Error(problems.join('; '))
  }
  const size = imageSize(file, name)
  if (!size) throw new Error(`cannot read image size of ${name}`)
  writeFileSync(join(root, 'img', name), file)
  const manifestPath = join(root, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const full = { ...entry, width: size.width, height: size.height, bytes: file.length }
  manifest.assets[name] = full
  manifest.assets = Object.fromEntries(Object.entries(manifest.assets).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  return full
}

/** Decode any browser-readable image, downscale to maxSide, encode WebP under the byte budget */
export async function encodeWebp(input, { maxSide = 2400, quality = 0.86, mime = 'image/png' } = {}) {
  return withBrowser(async (page) => {
    const b64 = await page.evaluate(
      async ({ data, mime, maxSide, quality, limit }) => {
        const blob = await (await fetch(`data:${mime};base64,${data}`)).blob()
        const bmp = await createImageBitmap(blob)
        const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
        const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k))
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
        let q = quality
        let out = await c.convertToBlob({ type: 'image/webp', quality: q })
        while (out.size > limit && q > 0.6) {
          q -= 0.06
          out = await c.convertToBlob({ type: 'image/webp', quality: q })
        }
        const bytes = new Uint8Array(await out.arrayBuffer())
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return btoa(bin)
      },
      { data: input.toString('base64'), mime, maxSide, quality, limit: ASSET_LIMITS.rasterBytes },
    )
    return Buffer.from(b64, 'base64')
  })
}

export const today = () => new Date().toISOString().slice(0, 10)

export function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) out[k] = true
      else out[k] = argv[++i]
    } else out._.push(a)
  }
  return out
}
```

先核实：Chromium 的 `OffscreenCanvas.convertToBlob({type:'image/webp'})` 能输出 WebP（检查返回 blob 的 `type === 'image/webp'`）。如果不能，改用页面里的 `<canvas>.toBlob(cb, 'image/webp', q)`。

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm --filter @artboard/templates exec vitest run src/images-lib.test.ts`
Expected: PASS

- [ ] **Step 5: `art.mjs` —— 代码绘图 → 资产**

```js
#!/usr/bin/env node
/**
 * Code-drawn artwork → registered asset. The source (HTML with inline <script>/<canvas>,
 * or a standalone SVG) is kept in assets/src so the image stays reproducible/editable.
 *   node tools/images/art.mjs <source.html|source.svg> --name <slug> --size 1600x1000 \
 *     --kind illustration --author "<model>" [--keep-svg] [--description "…"] [--force]
 * HTML sources must draw at the given viewport size and set window.__artReady = true when done.
 */
import { copyFileSync, readFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { withBrowser } from '../lib/browser.mjs'
import { assertNewName, encodeWebp, parseArgs, registerAsset, today } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const src = a._[0]
if (!src || !a.name || !a.size || !a.kind || !a.author) {
  console.error('usage: art.mjs <source.html|svg> --name <slug> --size WxH --kind <kind> --author "<model>" [--keep-svg]')
  process.exit(2)
}
const [w, h] = String(a.size).split('x').map(Number)
const ext = extname(src).slice(1)
const keepSvg = ext === 'svg' && a['keep-svg']
const name = `${a.name}.${keepSvg ? 'svg' : 'webp'}`
assertNewName(name, { force: !!a.force })
const sourceRel = `src/${a.name}.${ext}`
copyFileSync(resolve(src), join(ASSETS_ROOT, sourceRel))

let file
if (keepSvg) file = readFileSync(resolve(src))
else {
  const png = await withBrowser(async (page) => {
    await page.setViewportSize({ width: w, height: h })
    await page.goto(pathToFileURL(resolve(src)).href)
    if (ext === 'html')
      await page.waitForFunction(() => window.__artReady === true, null, { timeout: 60_000 })
    await page.evaluate(() => document.fonts.ready)
    return page.screenshot({ clip: { x: 0, y: 0, width: w, height: h } })
  })
  file = await encodeWebp(png)
}
const entry = registerAsset(name, file, {
  kind: a.kind, method: 'code', generator: `code-art (${ext}) rendered in Chromium`,
  author: a.author, license: 'CC0-1.0', createdAt: today(), source: sourceRel,
  ...(a.description ? { description: a.description } : {}),
}, { force: !!a.force })
console.log(`✓ ${name} ${entry.width}×${entry.height} ${(entry.bytes / 1024).toFixed(0)} KB  (source ${basename(sourceRel)})`)
console.log(`  use in a template as  "src": "asset:${name}"`)
```

- [ ] **Step 6: `import.mjs` —— 原生生成的图片 → 资产**

```js
#!/usr/bin/env node
/**
 * Register an image an AI generated natively (the agent's own image tool, ChatGPT,
 * Gemini, Midjourney…) or a CC0 file. Converts to WebP within budget.
 *   node tools/images/import.mjs <file.png|jpg|webp> --name <slug> --kind photo \
 *     --generator "<tool/model>" --prompt "<exact prompt>" --author "<model>" \
 *     [--license CC0-1.0] [--method native] [--description "…"] [--force]
 */
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { assertNewName, encodeWebp, parseArgs, registerAsset, today } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const file = a._[0]
for (const k of ['name', 'kind', 'generator', 'prompt', 'author'])
  if (!file || !a[k]) {
    console.error(`missing --${k}\nusage: import.mjs <file> --name <slug> --kind <kind> --generator "<tool>" --prompt "<prompt>" --author "<model>"`)
    process.exit(2)
  }
const name = `${a.name}.webp`
assertNewName(name, { force: !!a.force })
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[extname(file).toLowerCase()]
if (!mime) throw new Error('only png/jpg/webp inputs')
const webp = await encodeWebp(readFileSync(resolve(file)), { mime })
const entry = registerAsset(name, webp, {
  kind: a.kind, method: a.method ?? 'native', generator: a.generator, prompt: a.prompt,
  author: a.author, license: a.license ?? 'CC0-1.0', createdAt: today(),
  ...(a.description ? { description: a.description } : {}),
}, { force: !!a.force })
console.log(`✓ ${name} ${entry.width}×${entry.height} ${(entry.bytes / 1024).toFixed(0)} KB → "src": "asset:${name}"`)
```

- [ ] **Step 7: `gen.mjs` —— 调用 API 生图**

先查官方文档，确认以下内容后再写代码，并把核实到的接口格式写进文件头注释：

- OpenAI Images API：当前的生图模型 id、`size` 可选值、返回格式（`b64_json`）。
- Google Gemini API：生图模型 id，以及 `generateContent` 返回的 `inlineData` 结构。
- fal.ai：所选模型（例如 FLUX 系列）的同步调用端点和返回字段。

实现要求：

```js
#!/usr/bin/env node
/**
 * Generate an image through an API, then register it like import.mjs does.
 *   node tools/images/gen.mjs --provider openai|google|fal --prompt "<prompt>" \
 *     --name <slug> --kind photo --author "<model>" [--size 1536x1024] [--force]
 * Keys: OPENAI_API_KEY | GEMINI_API_KEY | FAL_KEY. Model: --model or OAB_IMAGE_MODEL.
 * Raw responses are cached in .cache/images/<name>.<ext> so a crash never costs a re-generation.
 */
// 1. parseArgs; pick provider; read the key from env — if missing:
//    console.error(`${KEY} is not set. Use tools/images/art.mjs (code-drawn) or import.mjs (an image you generated elsewhere).`); process.exit(2)
// 2. assertNewName(`${name}.webp`) BEFORE spending money.
// 3. call the provider (fetch, JSON body), extract base64 bytes, write .cache/images/<name>.png
// 4. webp = await encodeWebp(bytes, { mime })
// 5. registerAsset(`${name}.webp`, webp, { kind, method: 'api', generator: `${provider}:${model}`,
//      prompt, author, license: 'CC0-1.0', createdAt: today() })
```

每个 provider 一个函数：`async function openai({ prompt, size, model, key }): Promise<{ bytes: Buffer, mime: string }>`，Google 和 fal 同理。按第 1 条核实到的字段名来写。用不到的 provider 不需要真调接口测试，但要做到：缺 Key 时退出码为 2 并打印上面那条提示。

- [ ] **Step 8: 端到端冒烟测试**

```bash
cd packages/templates
mkdir -p .cache && cat > .cache/smoke.html <<'EOF'
<!doctype html><html><body style="margin:0"><canvas id="c" width="800" height="500"></canvas><script>
const c=document.getElementById('c').getContext('2d');const g=c.createLinearGradient(0,0,800,500);
g.addColorStop(0,'#0b3d4c');g.addColorStop(1,'#f2b880');c.fillStyle=g;c.fillRect(0,0,800,500);window.__artReady=true;
</script></body></html>
EOF
node tools/images/art.mjs .cache/smoke.html --name smoke-test --size 800x500 --kind texture --author "Test"
node scripts/validate.mjs >/dev/null && echo validator-ok
node tools/images/gen.mjs --provider openai --prompt x --name y --kind photo --author T; echo "exit=$?"
```
Expected：输出 `✓ smoke-test.webp 800×500 …`；`exit=2`，并提示缺 `OPENAI_API_KEY`（前提是没设置这个 Key）。**然后删除冒烟产物**：`rm assets/img/smoke-test.webp assets/src/smoke-test.html`，并用 `git checkout assets/manifest.json` 还原 manifest。

- [ ] **Step 9: 提交**

```bash
git add packages/templates/tools/images packages/templates/src/images-lib.test.ts packages/templates/package.json
git commit -m "feat(templates): image tools — code-drawn art, API generation, native image import"
```

---

### Task D3: 质量审查 `audit.mjs`（只报警告）

**Files:**
- Create: `packages/templates/tools/audit.mjs`
- Create: `packages/templates/tools/audit-core.mjs`
- Test: `packages/templates/src/audit.test.ts`
- Modify: `packages/templates/package.json` scripts：`"audit": "node tools/audit.mjs"`

**Interfaces:**
- Produces: `auditTemplate(t, ctx): { slug: string, level: 'warn', rule: string, where: string, detail: string }[]`。其中 `ctx = { fonts: Map<family, { w: number[], s: Set<string>, i: boolean }>, names: Map<lowercaseName, slug[]> }`
- CLI：`node tools/audit.mjs <slug…>`（不带参数时审查全部模板）`[--strict]`。`--strict` 下只要有警告就以退出码 1 退出。

规则清单（来自历次批量生成的教训，validator 都检查不到）：

| rule | 条件 |
|---|---|
| `font-weight` | `fontWeight` 不在字体目录 `w` 列表里，或者落在 300–800 区间之外（编辑器只加载这个区间的字重） |
| `vietnamese` | 文字含 `ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ` 这类越南文字母，但字体的 `s` 里没有 `vietnamese` |
| `latin-ext` | 文字含 `ğışĞİŞąęłńśźżĄĘŁŃŚŹŻčďěňřšťůžČĎĚŇŘŠŤŮŽőűŐŰ`，但字体没有 `latin-ext` |
| `bengali` / `tamil` | 含 `\p{Script=Bengali}` 或 `\p{Script=Tamil}`，但字体的 `s` 里没有对应的 `bengali` 或 `tamil` |
| `zh-simplified` | `i18n.zh` 的 name、tags、description 里出现只有繁体才用的字，比如：`們個這來時說為會學國過還對開發經後點從動實現與關體當張種將應頭見長問題電話車門書馬鳥魚雲風飛龍東臺灣廣樂萬歲禮義愛聽讀寫` |
| `arabic-spacing` | 含阿拉伯字母的文字设置了 `letterSpacing ≠ 0`（会破坏字母连写） |
| `nakaguro` | 文字里有 U+30FB `・`，字体却是 TC 或拉丁字体（应改用 U+00B7 `·`） |
| `dingbats` | 用非 emoji 字体渲染 U+2700–27BF 范围的符号，或 emoji |
| `deck-pages` | 类别为 presentation，但页数不在 4–8 之间 |
| `duplicate-name` | 英文 `name` 和目录里其他模板重名（不分大小写） |
| `no-artwork` | 新模板（slug 匹配 `-g\d+$` 且编号 ≥ 2262）的 `images` 为 0，即一张图片都没用 |

- [ ] **Step 1: 写失败测试**

`packages/templates/src/audit.test.ts`，每条规则一个最小用例。下面是格式示例，其余规则照同样的写法补齐，每条规则都要有一个会报警告的用例和一个不报警告的用例：

```ts
import { describe, expect, it } from 'vitest'
import { auditTemplate } from '../tools/audit-core.mjs'

const fonts = new Map([
  ['Inter', { w: [400, 700], s: new Set(['latin', 'latin-ext', 'vietnamese']), i: true }],
  ['Playfair Display', { w: [400, 700], s: new Set(['latin']), i: true }],
  ['Cairo', { w: [400, 700], s: new Set(['arabic', 'latin']), i: false }],
])
const text = (over: Record<string, unknown>) => ({
  id: 't', type: 'text', text: 'Hi', fontFamily: 'Inter', fontWeight: 400, letterSpacing: 0, ...over,
})
const tpl = (els: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'poster-x-g2262', name: 'X', category: 'poster', i18n: { zh: { name: '测试', tags: ['一'] } },
  pages: [{ id: 'p', elements: els }], ...over,
})
const rules = (t: unknown) => auditTemplate(t, { fonts, names: new Map() }).map((w) => w.rule)

describe('audit rules', () => {
  it('font-weight: flags weights the font does not ship', () => {
    expect(rules(tpl([text({ fontWeight: 900 })]))).toContain('font-weight')
    expect(rules(tpl([text({ fontWeight: 700 })]))).not.toContain('font-weight')
  })
  it('vietnamese: flags VN text in a font without the subset', () => {
    expect(rules(tpl([text({ text: 'Phở bò', fontFamily: 'Playfair Display' })]))).toContain('vietnamese')
    expect(rules(tpl([text({ text: 'Phở bò' })]))).not.toContain('vietnamese')
  })
  it('arabic-spacing: flags tracking on Arabic', () => {
    expect(rules(tpl([text({ text: 'مرحبا', fontFamily: 'Cairo', letterSpacing: 0.1 })]))).toContain('arabic-spacing')
  })
  it('zh-simplified: flags traditional-only characters in i18n.zh', () => {
    expect(rules(tpl([text({})], { i18n: { zh: { name: '臺灣書展', tags: ['一'] } } }))).toContain('zh-simplified')
  })
  it('no-artwork: new templates must use at least one image', () => {
    expect(rules(tpl([text({})]))).toContain('no-artwork')
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/audit.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `audit-core.mjs`（纯函数）和 `audit.mjs`（CLI）**

- `audit-core.mjs`：导出 `auditTemplate(t, ctx)`。递归遍历全部页面和组，按上表逐条检查；文字检查只看 `type === 'text'` 的元素。
- `audit.mjs`：从 `../../editor/src/fonts/catalog.json` 读字体目录，构造 `fonts`（`f` 是名称，`w` 是字重数组，`s` 是子集）；遍历 `templates/*.json` 构造 `names`。按模板分组打印警告，最后输出汇总，例如 `⚠ 12 warning(s) in 5 template(s)`，没有警告时输出 `✓ clean`。

- [ ] **Step 4: 运行测试，并对一批已知没问题的模板做一次空跑**

Run:
```bash
pnpm --filter @artboard/templates exec vitest run src/audit.test.ts
cd packages/templates && node tools/audit.mjs $(ls templates | grep -E 'g22(4[2-9]|5[0-9]|6[01])' | sed 's/.json//')
```
Expected：测试通过。空跑的对象是 Fable 5.1 那一批模板（已经过人工审核），如果出现警告，要逐条确认是不是误报，是误报就修规则，比如编号判断不要误伤旧模板。

- [ ] **Step 5: 提交**

```bash
git add packages/templates/tools/audit.mjs packages/templates/tools/audit-core.mjs packages/templates/src/audit.test.ts packages/templates/package.json
git commit -m "feat(templates): audit tool for quality issues the validator cannot see"
```

---

### Task D4: 写作指南、图片艺术指导、项目 skill 和 AGENTS.md

**Files:**
- Create: `packages/templates/IMAGES.md`
- Modify: `packages/templates/AUTHORING.md`（新增"Artwork images"小节；"Pre-flight checklist"里加入渲染和审查两步；明确 `images` / `pageCount` / `photos` / `lang` 是派生字段，不要手写）
- Create: `.claude/skills/make-templates/SKILL.md`
- Create: `AGENTS.md`（仓库根目录）
- Modify: `ROADMAP.md`（勾掉"Document the derived index fields"那一项；在 Built-in photo library 那一项里注明工具链已就绪）

**Interfaces:**
- Consumes: D1–D3 的 CLI 名称和参数，A1 的规则和上限数值（照抄原数值）。

- [ ] **Step 1: 写 `IMAGES.md`（英文，和 AUTHORING.md 保持一致）**

必须包含以下小节，内容要写成可以直接照做的规则，不能只写标题：

1. **Why images matter**：带图的模板更"完成"；画廊里第一眼就靠图片。
2. **Pick a source (decision tree)**：
   1. 当前 agent 能原生生成图片（有图片生成工具）→ 生成后存成 PNG，用 `import.mjs` 导入，`--generator` 写工具和模型名，`--prompt` 写**原样**的 prompt。
   2. 环境里有 `OPENAI_API_KEY`、`GEMINI_API_KEY` 或 `FAL_KEY` → 用 `gen.mjs`。
   3. 都没有 → 用 `art.mjs` 做代码绘图（SVG，或 HTML 加 canvas/JS），永远可用。
3. **Art direction checklist**（每张图生成前都要写下这 6 项）：主体（来自题材本身的物质世界）、构图（**给文字留出负空间**，标出留空在哪一侧）、光线和时间、调色板（从模板 `palette` 来）、质感和媒介、情绪。
4. **Make it stunning, not stock**：
   - 一套模板要有一个**统一的视觉语言**，比如同一种光线、同一种媒介、同一组色调。
   - 每套至少有一张"签名图"，构图大胆：极端俯视或仰视、大面积留白、微距质感、剖面图或等距插画。
   - 图片和版式互相呼应，例如图里的地平线和标题基线对齐。
5. **Hard rules**：
   - 图片里**不放文字**（文字交给可编辑的文本元素）。
   - 不出现真实品牌、Logo、可辨认的真实人物、名人，不仿冒知名艺术家风格。
   - 不做色情、暴力内容。
   - 位图 ≤ 400 KB、最长边 ≤ 2400 px；SVG ≤ 200 KB，不能有脚本或外链。
   - 一个模板的资产总计 ≤ 1.5 MB。
   - 一律用 `asset:` 引用，不内联 base64。
6. **Anti-clichés**（禁用清单）：发光的蓝紫色"科技"渐变、悬浮的大脑或电路、千篇一律的笑脸商务握手、过度 HDR、塑料感 3D 小人、无意义的散景光斑、AI 常见的六指和融化细节（出现就重新生成）。
7. **Code-art techniques**：用 `feTurbulence` 加 `feColorMatrix` 做纸张或胶片颗粒；分层径向渐变做光晕；等距插画；剪纸叠层；半调网点和 risograph 套色错位；等高线和地形；植物标本线描；生成式图案（Truchet、流场、Voronoi）；用确定性的随机种子，保证可以复现；HTML 源文件画完后必须设置 `window.__artReady = true`。
8. **Using images in a layout**：
   - `cropX`、`cropY`、`cropScale` 决定取景。
   - 文字压在图上时，要么加半透明色块保证对比度，要么选图里本身的暗部。
   - 用 `filters` 做统一调色（例如整套 `saturate: 85`）。
   - 要有意识地选择图片圆角和 `radius: 'circle'`，不要随手用。
9. **Provenance**：manifest 的各字段是什么意思；许可证默认 `CC0-1.0`；不能拿受版权保护的图片冒充生成图。

- [ ] **Step 2: 更新 `AUTHORING.md`**

- 在 `### image` 小节后面新增 `### image with artwork`，给出一个完整的 JSON 示例（`"src":"asset:tidal-marsh-dawn.webp"`），并链接到 IMAGES.md。说明 `""` 是留给用户的照片框，`asset:` 是模板自带的图，同一模板里两种可以并存。
- 新增 `## Derived fields`：说明 `lang`、`pageCount`、`photos`、`images` 由 build-index 生成，作者不要手写。
- 在 Pre-flight checklist 末尾加 3 项：
  - `node tools/render.mjs <slug>`，并**打开每一张 PNG 看**；`measure.json` 必须为空，或者每条都确认是误报（旋转文字会被误报为 wrapped）。
  - `node tools/audit.mjs <slug>`，处理全部警告。
  - 新模板至少使用 1 张 `asset:` 图片，幻灯片、网页、App 模板至少 2 张。

- [ ] **Step 3: 写项目 skill `.claude/skills/make-templates/SKILL.md`**

```markdown
---
name: make-templates
description: Use when asked to create, generate or add Artboard templates (any category — slides/presentations, websites, mobile apps, posters, social…), alone or in batches, with or without images. Covers briefs, layout JSON, AI-generated artwork, real-renderer review loops, validation, translation rules and commits.
---

# Making Artboard templates

Read first: `packages/templates/AUTHORING.md` (schema, fonts, quality bar) and
`packages/templates/IMAGES.md` (artwork). They are authoritative; this skill is the workflow.

## Per template
1. **Brief** — category, language/locale, subject (diverse; avoid IT/AI seeds), audience, one
   signature element, palette from the subject's own material world, page plan (presentation 4–8
   pages; website 3×1440×1024: home / inner / conversion; mobile-app 4–5×390×844).
   Forbidden defaults: cream #F4F1EA + high-contrast serif + terracotta; near-black + acid
   green/vermilion; broadsheet hairline columns — unless the culture genuinely calls for it.
2. **Artwork** — write the art-direction checklist (IMAGES.md §3) per image, then generate via
   the decision tree (native → API → code-art). Register every image; never inline base64.
3. **Layout** — write `templates/<slug>.json` (slug = `<category-prefix>-<stem>-g<N>`, next free N).
   `author` = the model actually running (add an effort tier only if truly run at it).
4. **Look** — `node tools/render.mjs <slug>`; Read every PNG; fix; re-render. At least 2 rounds.
   Judge: hierarchy, contrast on images, text fit, consistency across pages, does the art sing.
5. **Check** — `node scripts/validate.mjs <slug>` and `node tools/audit.mjs <slug>` both clean.
6. **Language** — non-English on-canvas copy and the i18n.zh/fr blocks must be native-quality;
   `i18n.zh` is ALWAYS Simplified Chinese. If the session model is Fable, ALL translation and
   translation review goes to subagents with an explicit `model: 'opus'` or `model: 'sonnet'`.
7. **Ship** — orchestrator only: `node scripts/build-index.mjs` → `node scripts/validate.mjs` →
   `pnpm test` → typecheck → commit (one commit per template or per small batch).

## Batches
Pre-assign the whole slot table (category × language × subject × angle) yourself, weighting
categories by popularity (social, story, presentation, youtube, resume, logo…). Only spawn
subagents when the user has OK'd it; each subagent owns whole templates and never runs
build-index. Reconcile against `ls` + validator, not agent reports. Add new templates to
`src/featured.json` only when they are among the best in their category.
```

- [ ] **Step 4: 写根目录 `AGENTS.md`**

```markdown
# Agents working in this repo

- Templates: follow `.claude/skills/make-templates/SKILL.md` (works for any agent — it is plain
  Markdown), with `packages/templates/AUTHORING.md` and `packages/templates/IMAGES.md`.
- If you can generate images natively, use them via `node packages/templates/tools/images/import.mjs`.
- Tests: `pnpm test`; web typecheck: `pnpm --filter @artboard/web typecheck`.
- Never add AI features inside the editor; AI lives in tooling and outside agents.
- Brand spelling: Artboard.
```

- [ ] **Step 5: 检查链接和命令能用**

Run: `grep -oE 'tools/[a-z/]+\.mjs' AGENTS.md .claude/skills/make-templates/SKILL.md packages/templates/*.md | sort -u`，确认每个路径都存在。
Expected: 全部存在。

- [ ] **Step 6: 提交**

```bash
git add packages/templates/IMAGES.md packages/templates/AUTHORING.md .claude/skills/make-templates AGENTS.md ROADMAP.md
git commit -m "docs(templates): artwork guide, render/audit loop, make-templates skill, AGENTS.md"
```
