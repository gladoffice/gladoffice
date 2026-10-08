# A · 模板图片资产（asset: 引用）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让模板可以带真正的图片：图片放在独立的资产文件里，模板用 `asset:<文件名>` 引用；validator 负责检查资产是否存在、体积是否超限、来源是否登记；画廊缩略图用 URL 显示，从模板创建文档时把图片内联成 data URL。

**Architecture:** 资产存放在 `packages/templates/assets/{img,src}/`，来源登记在 `manifest.json`。检查规则集中在新文件 `scripts/assets-core.mjs`，被 `validate-core.mjs` 调用（CLI 和测试共用这一份规则）。运行时，`loadTemplate()` 用 Vite 的 `import.meta.glob(?url)` 把 `asset:` 解析成 URL；编辑器新增 `inlineTemplateImages()`，在两个"从模板建文档"的入口内联图片。

**Tech Stack:** Node ESM 脚本、Vite `import.meta.glob`、Vitest、React 19。

**Spec:** `docs/superpowers/specs/2026-10-05-template-showcase-search-images.md`（D1、D2）

## Global Constraints

- 资产文件名必须匹配 `^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$`；模板引用写法为 `"src": "asset:<文件名>"`。
- 体积上限：位图（webp/png/jpg）每张 ≤ 400 000 字节、最长边 ≤ 2400 px；SVG 每张 ≤ 200 000 字节，禁止 `<script`、`on*=` 事件属性、`<foreignObject`，以及指向非 `#`、非 `data:` 的 `href`；每个模板引用的资产（同名只算一次）总计 ≤ 1 500 000 字节。
- `src: ""`（占位框）和 `data:` 继续允许；`http(s)`、相对路径等其他写法一律报错。
- 派生字段 `photos` = 空 `src` 的图片元素数，**含义不变**；新增派生字段 `images` = 非空 `src` 的图片元素数。
- 编辑器运行时不能联网，只能 fetch 同源资产；内联失败时该图片退回 `src: ""`，不能抛错。
- 每个任务单独提交，直接提交到 `main`，提交信息格式为 `feat(scope): …` 或 `test(scope): …`。
- 完成标准：`pnpm test`、`pnpm --filter @artboard/web typecheck`、`pnpm --filter artboard exec tsc --noEmit -p tsconfig.json`、`node packages/templates/scripts/validate.mjs` 全部通过。

## Review Focus

1. 模板引用了已改名或删除的资产 → validator 报错并指出模板文件和元素 id；运行时只显示占位框，不崩溃。
2. 离线或 fetch 失败时从模板建文档 → 文档照常创建，失败的图片变成占位框，其他图片正常内联。
3. 现有 3363 个模板（只有 `""` 和极少数 `data:`）→ 全部仍然通过验证，`photos` 数值不变。
4. 同一张资产在模板里出现多次 → 体积只算一次，fetch 也只做一次。
5. 恶意或不规范的 SVG（含 `<script>`、`onload=`、外链 `href`）→ 被 validator 拒绝。

---

### Task A1: 资产目录、manifest 与校验核心

**Files:**
- Create: `packages/templates/assets/manifest.json`
- Create: `packages/templates/assets/img/.gitkeep`、`packages/templates/assets/src/.gitkeep`
- Create: `packages/templates/scripts/assets-core.mjs`
- Test: `packages/templates/src/assets-core.test.ts`

**Interfaces:**
- Produces:
  - `ASSET_NAME_RE: RegExp`
  - `ASSET_LIMITS: { rasterBytes: number, svgBytes: number, maxSide: number, templateBytes: number }`
  - `loadAssets(root?: string): { root: string, manifest: Record<string, AssetEntry>, files: Map<string, { bytes: number, path: string }> }`
  - `imageSize(buf: Buffer, name: string): { width: number, height: number } | null`
  - `svgProblems(text: string): string[]`
  - `checkAsset(name: string, assets): string[]`（返回错误列表）
  - `AssetEntry` 字段：`kind`（photo|illustration|texture|pattern|graphic）、`method`（native|api|code）、`generator`、`author`、`license`、`createdAt`（YYYY-MM-DD）、`width`、`height`、`bytes`、`prompt?`（native/api 必填）、`source?`（code 必填，路径相对 `assets/`，例如 `src/x.html`）、`description?`

- [ ] **Step 1: 建目录和空 manifest**

`packages/templates/assets/manifest.json`：

```json
{
  "version": 1,
  "assets": {}
}
```

再创建两个空文件 `assets/img/.gitkeep` 和 `assets/src/.gitkeep`。

- [ ] **Step 2: 写失败测试**

`packages/templates/src/assets-core.test.ts`：

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ASSET_NAME_RE,
  checkAsset,
  imageSize,
  loadAssets,
  svgProblems,
} from '../scripts/assets-core.mjs'

// 1×1 images (well-known minimal encodings)
const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const WEBP_1x1 = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64')

function fixture(files: Record<string, Buffer | string>, manifest: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), 'oab-assets-'))
  mkdirSync(join(root, 'img'))
  mkdirSync(join(root, 'src'))
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body)
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({ version: 1, assets: manifest }))
  return loadAssets(root)
}

const entry = (over: Record<string, unknown> = {}) => ({
  kind: 'illustration',
  method: 'api',
  generator: 'test',
  author: 'Test Model',
  license: 'CC0-1.0',
  createdAt: '2026-10-05',
  width: 1,
  height: 1,
  bytes: WEBP_1x1.length,
  prompt: 'a dot',
  ...over,
})

describe('asset names', () => {
  it('accepts lowercase slugs with an image extension only', () => {
    expect(ASSET_NAME_RE.test('tidal-marsh-dawn.webp')).toBe(true)
    expect(ASSET_NAME_RE.test('Tidal.webp')).toBe(false)
    expect(ASSET_NAME_RE.test('x.gif')).toBe(false)
    expect(ASSET_NAME_RE.test('../x.webp')).toBe(false)
  })
})

describe('imageSize', () => {
  it('reads png and webp headers', () => {
    expect(imageSize(PNG_1x1, 'a.png')).toEqual({ width: 1, height: 1 })
    expect(imageSize(WEBP_1x1, 'a.webp')).toEqual({ width: 1, height: 1 })
  })
  it('reads svg width/height or viewBox', () => {
    expect(imageSize(Buffer.from('<svg viewBox="0 0 1600 900"></svg>'), 'a.svg')).toEqual({
      width: 1600,
      height: 900,
    })
  })
})

describe('svgProblems', () => {
  it('rejects scripts, handlers, foreignObject and external hrefs', () => {
    expect(svgProblems('<svg><script>x</script></svg>')).not.toEqual([])
    expect(svgProblems('<svg onload="x()"></svg>')).not.toEqual([])
    expect(svgProblems('<svg><foreignObject/></svg>')).not.toEqual([])
    expect(svgProblems('<svg><image href="https://x/y.png"/></svg>')).not.toEqual([])
    expect(svgProblems('<svg><use href="#a"/><image href="data:image/png;base64,AA"/></svg>')).toEqual([])
  })
})

describe('checkAsset', () => {
  it('passes a registered, in-budget file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, { 'dot.webp': entry() })
    expect(checkAsset('dot.webp', a)).toEqual([])
  })
  it('fails a missing file', () => {
    const a = fixture({}, { 'dot.webp': entry() })
    expect(checkAsset('dot.webp', a).join()).toMatch(/missing file/)
  })
  it('fails an unregistered file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, {})
    expect(checkAsset('dot.webp', a).join()).toMatch(/not registered/)
  })
  it('requires a prompt for api/native and a source for code', () => {
    const a = fixture(
      { 'img/a.webp': WEBP_1x1, 'img/b.webp': WEBP_1x1 },
      {
        'a.webp': entry({ prompt: undefined }),
        'b.webp': entry({ method: 'code', prompt: undefined, source: 'src/nope.html' }),
      },
    )
    expect(checkAsset('a.webp', a).join()).toMatch(/prompt/)
    expect(checkAsset('b.webp', a).join()).toMatch(/source/)
  })
  it('fails when manifest bytes/size disagree with the file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, { 'dot.webp': entry({ bytes: 5, width: 9 }) })
    expect(checkAsset('dot.webp', a).join()).toMatch(/bytes|width/)
  })
  it('fails an oversize raster', () => {
    const big = Buffer.concat([WEBP_1x1, Buffer.alloc(400_001)])
    const a = fixture({ 'img/big.webp': big }, { 'big.webp': entry({ bytes: big.length }) })
    expect(checkAsset('big.webp', a).join()).toMatch(/too large/)
  })
})
```

- [ ] **Step 3: 运行测试，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/assets-core.test.ts`
Expected: FAIL（找不到 `../scripts/assets-core.mjs`）

- [ ] **Step 4: 实现 `scripts/assets-core.mjs`**

```js
/**
 * Template image assets: files in assets/img, provenance in assets/manifest.json.
 * Shared by validate-core.mjs (CLI + tests) and the image tools. Pure checks,
 * no network.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
export const ASSETS_ROOT = join(here, '..', 'assets')

export const ASSET_NAME_RE = /^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/
export const ASSET_LIMITS = {
  rasterBytes: 400_000,
  svgBytes: 200_000,
  maxSide: 2400,
  templateBytes: 1_500_000,
}
const KINDS = new Set(['photo', 'illustration', 'texture', 'pattern', 'graphic'])
const METHODS = new Set(['native', 'api', 'code'])

export function loadAssets(root = ASSETS_ROOT) {
  const manifestPath = join(root, 'manifest.json')
  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8')).assets ?? {}
    : {}
  const files = new Map()
  const imgDir = join(root, 'img')
  if (existsSync(imgDir)) {
    for (const name of readdirSync(imgDir)) {
      if (name.startsWith('.')) continue
      const path = join(imgDir, name)
      files.set(name, { bytes: statSync(path).size, path })
    }
  }
  return { root, manifest, files }
}

/** Width/height from the file header (png, jpg, webp, svg); null when unknown */
export function imageSize(buf, name) {
  const ext = name.split('.').pop()
  if (ext === 'png' && buf.length >= 24) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  if (ext === 'webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF') {
    const chunk = buf.toString('ascii', 12, 16)
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21)
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }
    }
    if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }
    return null
  }
  if (ext === 'jpg') {
    let i = 2
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null
      const marker = buf[i + 1]
      const len = buf.readUInt16BE(i + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
      i += 2 + len
    }
    return null
  }
  if (ext === 'svg') {
    const text = buf.toString('utf8', 0, Math.min(buf.length, 4096))
    const vb = text.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/)
    if (vb) return { width: Math.round(+vb[1]), height: Math.round(+vb[2]) }
    const w = text.match(/\bwidth\s*=\s*["']([\d.]+)/)
    const h = text.match(/\bheight\s*=\s*["']([\d.]+)/)
    if (w && h) return { width: Math.round(+w[1]), height: Math.round(+h[1]) }
  }
  return null
}

/** Reasons an SVG is unsafe or non-portable inside <img> / exports */
export function svgProblems(text) {
  const out = []
  if (/<script\b/i.test(text)) out.push('svg contains <script>')
  if (/\son[a-z]+\s*=/i.test(text)) out.push('svg contains an on* event handler')
  if (/<foreignObject\b/i.test(text)) out.push('svg contains <foreignObject>')
  for (const m of text.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) {
    if (!m[1].startsWith('#') && !m[1].startsWith('data:')) out.push(`svg references external "${m[1]}"`)
  }
  return out
}

export function checkAsset(name, assets) {
  const errors = []
  if (!ASSET_NAME_RE.test(name)) return [`asset "${name}": bad name (lowercase slug + .webp/.svg/.png/.jpg)`]
  const file = assets.files.get(name)
  const meta = assets.manifest[name]
  if (!file) errors.push(`asset "${name}": missing file in assets/img`)
  if (!meta) errors.push(`asset "${name}": not registered in assets/manifest.json`)
  if (!file || !meta) return errors
  const isSvg = name.endsWith('.svg')
  const limit = isSvg ? ASSET_LIMITS.svgBytes : ASSET_LIMITS.rasterBytes
  if (file.bytes > limit) errors.push(`asset "${name}": too large (${file.bytes} > ${limit} bytes)`)
  const buf = readFileSync(file.path)
  const size = imageSize(buf, name)
  if (!size) errors.push(`asset "${name}": cannot read image size`)
  else {
    if (!isSvg && Math.max(size.width, size.height) > ASSET_LIMITS.maxSide)
      errors.push(`asset "${name}": longest side ${Math.max(size.width, size.height)} > ${ASSET_LIMITS.maxSide}px`)
    if (meta.width !== size.width) errors.push(`asset "${name}": manifest width ${meta.width} ≠ ${size.width}`)
    if (meta.height !== size.height) errors.push(`asset "${name}": manifest height ${meta.height} ≠ ${size.height}`)
  }
  if (meta.bytes !== file.bytes) errors.push(`asset "${name}": manifest bytes ${meta.bytes} ≠ ${file.bytes}`)
  if (isSvg) for (const p of svgProblems(buf.toString('utf8'))) errors.push(`asset "${name}": ${p}`)
  if (!KINDS.has(meta.kind)) errors.push(`asset "${name}": kind must be one of ${[...KINDS].join('|')}`)
  if (!METHODS.has(meta.method)) errors.push(`asset "${name}": method must be native|api|code`)
  for (const k of ['generator', 'author', 'license']) {
    if (typeof meta[k] !== 'string' || !meta[k].trim()) errors.push(`asset "${name}": ${k} required`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.createdAt ?? '')) errors.push(`asset "${name}": createdAt YYYY-MM-DD required`)
  if ((meta.method === 'api' || meta.method === 'native') && !meta.prompt?.trim())
    errors.push(`asset "${name}": prompt required for ${meta.method} images`)
  if (meta.method === 'code' && (!meta.source || !existsSync(join(assets.root, meta.source))))
    errors.push(`asset "${name}": source file required for code images (got "${meta.source ?? ''}")`)
  return errors
}
```

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm --filter @artboard/templates exec vitest run src/assets-core.test.ts`
Expected: PASS（全部用例）。WebP 那条如果失败，打印 `WEBP_1x1.toString('ascii', 12, 16)` 看实际的 chunk 类型，再修正 `imageSize`，不要改测试数据。

- [ ] **Step 6: 提交**

```bash
git add packages/templates/assets packages/templates/scripts/assets-core.mjs packages/templates/src/assets-core.test.ts
git commit -m "feat(templates): image asset store with provenance manifest and checks"
```

---

### Task A2: validator 接受 `asset:`，构建索引时派生 `images`

**Files:**
- Modify: `packages/templates/scripts/validate-core.mjs`（`loadCatalog()`、`checkElement` 的 `case 'image'`、`validateTemplate`）
- Modify: `packages/templates/scripts/build-index.mjs`
- Modify: `packages/templates/scripts/detect-lang.mjs`（在 `photoCount` 旁边新增 `imageCount`）
- Modify: `packages/editor/src/types.ts`（`TemplateMeta` 增加 `images?: number`）
- Modify: `packages/templates/AUTHORING.md` 的 image 小节（只改"MUST be """这一行的规则说明，完整的写作指南在计划 D 里补）
- Test: `packages/templates/src/assets-validate.test.ts`、`packages/templates/src/templates.test.ts`（新增两条全目录不变量）

**Interfaces:**
- Consumes: Task A1 的 `loadAssets`、`checkAsset`、`ASSET_LIMITS`
- Produces: `loadCatalog()` 的返回值多一个 `ASSETS` 字段；`imageCount(template): number`；`TemplateMeta.images?: number`

- [ ] **Step 1: 写失败测试**

`packages/templates/src/assets-validate.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'

const cat = loadCatalog()
const img = (src: string) => ({
  id: 'i1', type: 'image', x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1,
  src, cropX: 0.5, cropY: 0.5, cropScale: 1, radius: 0, flipH: false, flipV: false,
  filters: { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0, hueRotate: 0 },
})
const tpl = (src: string) => ({
  id: 'poster-asset-test', name: 'Asset Test', category: 'poster', author: 'Test', tags: ['a', 'b', 'c'],
  width: 1000, height: 1000, palette: ['#000000', '#ffffff'],
  i18n: { zh: { name: '测试', tags: ['一', '二', '三'] }, fr: { name: 'Test', tags: ['a', 'b', 'c'] } },
  pages: [{ id: 'p1', background: '#ffffff', elements: [img(src), { ...img(''), id: 'i2' }] }],
})

describe('image src rules', () => {
  it('still accepts empty placeholders and data URLs', () => {
    expect(validateTemplate(tpl(''), 'poster-asset-test.json', cat)).toEqual([])
    expect(validateTemplate(tpl('data:image/png;base64,AA'), 'poster-asset-test.json', cat)).toEqual([])
  })
  it('rejects remote and relative URLs', () => {
    expect(validateTemplate(tpl('https://x.y/z.png'), 'poster-asset-test.json', cat).join()).toMatch(/src/)
    expect(validateTemplate(tpl('img/z.png'), 'poster-asset-test.json', cat).join()).toMatch(/src/)
  })
  it('rejects an asset: ref that is not in the store', () => {
    expect(validateTemplate(tpl('asset:does-not-exist.webp'), 'poster-asset-test.json', cat).join()).toMatch(
      /missing file|not registered/,
    )
  })
})
```

在 `src/templates.test.ts` 的 `describe('template catalog', …)` 里追加：

```ts
  it('every asset file is registered and every registered asset has a file', () => {
    const assets = catalog.ASSETS
    for (const name of assets.files.keys()) expect(assets.manifest[name], name).toBeDefined()
    for (const name of Object.keys(assets.manifest)) expect(assets.files.has(name), name).toBe(true)
  })

  it('index.json carries images (filled frames) separately from photos (empty frames)', () => {
    for (const m of index as unknown as { id: string; photos?: number; images?: number }[]) {
      expect(typeof m.photos, m.id).toBe('number')
      expect(typeof m.images, m.id).toBe('number')
    }
  })
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm --filter @artboard/templates exec vitest run src/assets-validate.test.ts src/templates.test.ts -t "image src rules|asset file|images"`
Expected: FAIL（`ASSETS` 未定义；index 里没有 `images`；`asset:` 错误信息不匹配）

- [ ] **Step 3: 修改 `validate-core.mjs`**

在文件顶部加上：

```js
import { ASSET_LIMITS, checkAsset, loadAssets } from './assets-core.mjs'
```

在 `loadCatalog()` 的 return 里加 `ASSETS: loadAssets()`：

```js
  return { FONTS, FONT_SCRIPTS, SHAPE_IDS, CATEGORIES, ASSETS: loadAssets() }
```

把 `case 'image'` 里原来检查 `src` 的部分换成下面这段（`usedAssets` 是 `validateTemplate` 传进来的 `Set`，见下一段）：

```js
    case 'image': {
      if (typeof el.src !== 'string') errors.push(`${where}: src must be a string`)
      else if (el.src.startsWith('asset:')) {
        const name = el.src.slice('asset:'.length)
        for (const e of checkAsset(name, cat.ASSETS)) errors.push(`${where}: ${e}`)
        cat.usedAssets?.add(name)
      } else if (el.src && !el.src.startsWith('data:'))
        errors.push(
          `${where}: image src must be "" (placeholder), "asset:<file>" or a data URL — no remote/relative URLs`,
        )
```

（这个 case 里检查 cropX、filters 的其余代码保持不变。）

在 `validateTemplate` 里，开始遍历页面之前建一个集合，遍历完之后检查总量。用的是一个临时的 catalog 视图，`checkElement` 的函数签名不用改：

```js
  const usedAssets = new Set()
  const catWithUsage = { ...cat, usedAssets }
  for (let i = 0; i < t.pages.length; i++) {
    // …existing loop body, but pass catWithUsage instead of cat to checkElement…
  }
  let assetBytes = 0
  for (const name of usedAssets) assetBytes += cat.ASSETS.files.get(name)?.bytes ?? 0
  if (assetBytes > ASSET_LIMITS.templateBytes)
    errors.push(`template assets total ${assetBytes} bytes > ${ASSET_LIMITS.templateBytes}`)
  return errors
```

- [ ] **Step 4: 新增 `imageCount`，并在 build-index 里使用**

`detect-lang.mjs` 的 `photoCount` 后面加：

```js
/** image elements that already carry artwork (asset:/data:) */
export function imageCount(template) {
  let n = 0
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src) n++
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return n
}
```

`build-index.mjs`：import 里加上 `imageCount`，并在 `photos: photoCount(t),` 下面加一行 `images: imageCount(t),`。

`packages/editor/src/types.ts` 的 `TemplateMeta` 里，`photos?: number` 后面加：

```ts
  /** image elements that already carry artwork (derived by the catalog build) */
  images?: number
```

- [ ] **Step 5: 更新 AUTHORING.md 的 image 规则行**

把 `"src":"",                              // MUST be "" (or a data: URL — never http)` 改成：

```
  "src":"",                              // "" = placeholder frame · "asset:<file>" = shipped artwork (see IMAGES.md) · never http
```

- [ ] **Step 6: 重建索引并运行测试**

Run: `cd packages/templates && node scripts/build-index.mjs && node scripts/validate.mjs && pnpm exec vitest run`
Expected: `✓ indexed 3363 templates`、`✓ 3363 templates valid`，vitest 全部通过（包括新增用例）。

- [ ] **Step 7: 提交**

```bash
git add packages/templates packages/editor/src/types.ts
git commit -m "feat(templates): validate asset: image refs and derive an images count"
```

---

### Task A3: 运行时解析 `asset:`，建文档时内联

**Files:**
- Create: `packages/templates/src/assets.ts`
- Modify: `packages/templates/src/index.ts`（`loadTemplate` 改为返回解析过的副本，并导出 `resolveAssetRefs`）
- Create: `packages/editor/src/utils/inlineImages.ts`、`packages/editor/src/utils/inlineImages.test.ts`
- Modify: `packages/editor/src/index.ts`（导出 `inlineTemplateImages`）
- Modify: `apps/web/src/components/TemplateCard.tsx`（`use()`）
- Modify: `packages/editor/src/components/panels/TemplatesPanel.tsx`（卡片 `onClick`）
- Test: `packages/templates/src/assets-runtime.test.ts`

**Interfaces:**
- Produces:
  - `resolveAssetRefs<T extends { pages: Page[] }>(t: T, urlFor?: (name: string) => string | undefined): T`：深拷贝，`asset:x` 替换成 URL，找不到对应文件时替换成 `''`
  - `assetUrl(name: string): string | undefined`
  - `inlineTemplateImages<T extends { pages: Page[] }>(t: T, fetchImpl?: typeof fetch): Promise<T>`：深拷贝，把非空、非 `data:` 的 `src` 都转成 data URL，失败的置为 `''`

- [ ] **Step 1: 写失败测试（编辑器端）**

`packages/editor/src/utils/inlineImages.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import { inlineTemplateImages } from './inlineImages'
import type { Page } from '../types'

const image = (id: string, src: string) =>
  ({ id, type: 'image', x: 0, y: 0, width: 1, height: 1, rotation: 0, opacity: 1, src,
     cropX: 0.5, cropY: 0.5, cropScale: 1, radius: 0, flipH: false, flipV: false,
     filters: { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0, hueRotate: 0 } }) as const

const doc = (pages: Page[]) => ({ pages })

describe('inlineTemplateImages', () => {
  it('turns URLs into data URLs, once per unique URL, leaving placeholders and data URLs alone', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })))
    const t = doc([
      { id: 'p', background: '#fff', elements: [
        image('a', '/assets/x.webp'), image('b', '/assets/x.webp'), image('c', ''), image('d', 'data:image/png;base64,AA'),
        { id: 'g', type: 'group', x: 0, y: 0, width: 1, height: 1, rotation: 0, opacity: 1, children: [image('e', '/assets/x.webp')] },
      ] as Page['elements'] },
    ])
    const out = await inlineTemplateImages(t, fetchImpl as unknown as typeof fetch)
    const els = out.pages[0].elements as any[]
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(els[0].src).toBe('data:image/webp;base64,AQID')
    expect(els[1].src).toBe(els[0].src)
    expect(els[2].src).toBe('')
    expect(els[3].src).toBe('data:image/png;base64,AA')
    expect(els[4].children[0].src).toBe(els[0].src)
    expect((t.pages[0].elements[0] as any).src).toBe('/assets/x.webp') // input untouched
  })

  it('falls back to an empty placeholder when a fetch fails', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }))
    const out = await inlineTemplateImages(doc([{ id: 'p', background: '#fff', elements: [image('a', '/x.webp')] as any }]), fetchImpl as any)
    expect((out.pages[0].elements[0] as any).src).toBe('')
  })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm --filter artboard exec vitest run src/utils/inlineImages.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `inlineImages.ts`**

```ts
import type { CanvasElement, Page } from '../types'

/** base64 without FileReader, so it works in browsers, workers and Node tests */
function toBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK)
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(bin)
}

function mimeFor(url: string, blobType: string): string {
  if (blobType) return blobType
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  return ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : 'image/webp'
}

function visit(els: CanvasElement[], fn: (el: CanvasElement & { type: 'image' }) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    else if (el.type === 'group') visit(el.children, fn)
  }
}

/**
 * Copy of a template/document whose image sources are all self-contained data
 * URLs, so the design survives exports, backups, offline use and redeploys
 * (bundled asset URLs carry content hashes that change). Failed fetches become
 * empty placeholder frames rather than errors.
 */
export async function inlineTemplateImages<T extends { pages: Page[] }>(
  t: T,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const copy = JSON.parse(JSON.stringify(t)) as T
  const urls = new Set<string>()
  for (const p of copy.pages) visit(p.elements, (el) => {
    if (el.src && !el.src.startsWith('data:')) urls.add(el.src)
  })
  const resolved = new Map<string, string>()
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        const res = await fetchImpl(url)
        if (!res.ok) throw new Error(`${res.status}`)
        const blob = await res.blob()
        const bytes = new Uint8Array(await blob.arrayBuffer())
        resolved.set(url, `data:${mimeFor(url, blob.type)};base64,${toBase64(bytes)}`)
      } catch (e) {
        console.warn(`[artboard] could not inline image ${url}:`, e)
        resolved.set(url, '')
      }
    }),
  )
  for (const p of copy.pages) visit(p.elements, (el) => {
    if (el.src && !el.src.startsWith('data:')) el.src = resolved.get(el.src) ?? ''
  })
  return copy
}
```

在 `packages/editor/src/index.ts` 里 `docFromTemplate` 那组导出附近加：

```ts
export { inlineTemplateImages } from './utils/inlineImages'
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm --filter artboard exec vitest run src/utils/inlineImages.test.ts`
Expected: PASS

- [ ] **Step 5: 写失败测试（模板包运行时）**

`packages/templates/src/assets-runtime.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { resolveAssetRefs } from './assets'

describe('resolveAssetRefs', () => {
  it('maps asset: refs to URLs, unknown ones to empty placeholders, and never mutates the input', () => {
    const t = { pages: [{ id: 'p', background: '#fff', elements: [
      { id: 'a', type: 'image', src: 'asset:known.webp' },
      { id: 'b', type: 'image', src: 'asset:gone.webp' },
      { id: 'c', type: 'image', src: '' },
      { id: 'g', type: 'group', children: [{ id: 'd', type: 'image', src: 'asset:known.webp' }] },
    ] }] } as any
    const out = resolveAssetRefs(t, (n) => (n === 'known.webp' ? '/built/known-abc.webp' : undefined))
    const els = out.pages[0].elements
    expect(els[0].src).toBe('/built/known-abc.webp')
    expect(els[1].src).toBe('')
    expect(els[2].src).toBe('')
    expect(els[3].children[0].src).toBe('/built/known-abc.webp')
    expect(t.pages[0].elements[0].src).toBe('asset:known.webp')
  })
})
```

- [ ] **Step 6: 实现 `packages/templates/src/assets.ts`**

```ts
import type { CanvasElement, Page } from 'artboard'

// Every shipped asset as a bundled URL (eager: only URL strings, no image bytes)
const urls = import.meta.glob('../assets/img/*.{webp,svg,png,jpg}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const byName = new Map(Object.entries(urls).map(([path, url]) => [path.split('/').pop()!, url]))

export function assetUrl(name: string): string | undefined {
  return byName.get(name)
}

function visit(els: CanvasElement[], fn: (el: CanvasElement & { type: 'image' }) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    else if (el.type === 'group') visit(el.children, fn)
  }
}

/** Copy of `t` with `asset:<file>` image sources resolved to loadable URLs */
export function resolveAssetRefs<T extends { pages: Page[] }>(
  t: T,
  urlFor: (name: string) => string | undefined = assetUrl,
): T {
  const copy = JSON.parse(JSON.stringify(t)) as T
  for (const p of copy.pages)
    visit(p.elements, (el) => {
      if (el.src.startsWith('asset:')) el.src = urlFor(el.src.slice('asset:'.length)) ?? ''
    })
  return copy
}
```

修改 `packages/templates/src/index.ts`：

```ts
import { resolveAssetRefs } from './assets'
export { assetUrl, resolveAssetRefs } from './assets'
// …
/** Load full template content on demand (code-split per template), asset refs resolved */
export async function loadTemplate(id: string): Promise<Template> {
  const load = byId.get(id)
  if (!load) throw new Error(`Unknown template: ${id}`)
  const mod = await load()
  return resolveAssetRefs(mod.default)
}
```

Run: `pnpm --filter @artboard/templates exec vitest run src/assets-runtime.test.ts`
Expected: PASS。如果 vitest 不认 `import.meta.glob` 的 `?url` 查询，先确认 `packages/templates` 下没有 vitest 配置会覆盖默认的 Vite 插件链；必要时新建 `packages/templates/vitest.config.ts`：`export default { test: { environment: 'node' } }`。

- [ ] **Step 7: 接入两个"从模板建文档"的入口**

`apps/web/src/components/TemplateCard.tsx` 的 `use()`：

```ts
import { inlineTemplateImages /* , …existing imports */ } from 'artboard'
// …
      const doc = docFromTemplate(await inlineTemplateImages(await ensureLoaded()))
```

`packages/editor/src/components/panels/TemplatesPanel.tsx` 卡片的 `onClick`，在 `await chooseAndApply(full)` 前加：

```ts
import { inlineTemplateImages } from '../../utils/inlineImages'
// …
    await chooseAndApply(await inlineTemplateImages(full))
```

- [ ] **Step 8: 全量验证**

Run: `pnpm test && pnpm --filter @artboard/web typecheck && pnpm --filter artboard exec tsc --noEmit -p tsconfig.json && pnpm --filter @artboard/web build`
Expected: 全部通过；`apps/web/dist/assets/` 里能看到打包后的图片资产（如果 `assets/img` 里还没有文件，这一项暂时不用检查，留到计划 E 再看）。

- [ ] **Step 9: 提交**

```bash
git add packages/templates/src packages/editor/src apps/web/src
git commit -m "feat(templates): resolve asset: refs for previews, inline images when creating designs"
```
