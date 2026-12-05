// SPDX-License-Identifier: Apache-2.0
// Style bundles (docs/spec/stylepick.md 8.2): a folder per style with its DESIGN.md, tokens
// and links, made from the style data by rules.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { DATA } from '../src/core/data'
import { COLOUR_TOKENS, LEVELS } from '../src/tokens'
import { BUNDLE_FILES, styleBundle, writeBundles } from '../tools/export/bundles'
import { promptData } from '../tools/prompts/data'

const SAMPLE = ['risograph', 'xerox-zine', 'soft-3d', 'swiss']
const dirs: string[] = []
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'stylepick-bundles-'))
  dirs.push(dir)
  return dir
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

type Declarations = Map<string, string>
/** a stylesheet's declarations per block: `:root` first, then the media block's `:root` */
function parseCss(css: string): {
  root: Declarations
  media?: { query: string; decl: Declarations }
} {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const blocks: { query?: string; decl: Declarations }[] = []
  let depth = 0
  let query: string | undefined
  let current: Declarations | undefined
  for (const line of lines) {
    if (line === ':root {') {
      current = new Map()
      blocks.push({ query, decl: current })
      depth++
    } else if (/^@media \(prefers-color-scheme: (light|dark)\) \{$/.test(line)) {
      query = line.slice(0, -2)
      depth++
    } else if (line === '}') {
      depth--
      if (depth < 0) throw new Error('unbalanced }')
      current = undefined
      if (depth === 0) query = undefined
    } else {
      const m = /^(--[a-z0-9-]+): ([^;{}]+);$/.exec(line)
      if (!m || !current) throw new Error(`not a declaration: ${line}`)
      if (current.has(m[1]!)) throw new Error(`twice: ${m[1]}`)
      current.set(m[1]!, m[2]!)
    }
  }
  if (depth !== 0) throw new Error('unclosed block')
  const [root, media] = blocks
  if (!root || root.query) throw new Error('no :root block first')
  return { root: root.decl, ...(media ? { media: { query: media.query!, decl: media.decl } } : {}) }
}

/** every `--x: v;` of a DESIGN.md's CSS blocks, the colour block's media part apart */
function designMdCss(text: string) {
  const blocks = [...text.matchAll(/```css\n([\s\S]+?)```/g)].map((m) => m[1]!)
  const parsed = blocks.map(parseCss)
  const root = new Map(parsed.flatMap((p) => [...p.root]))
  return { root, media: parsed[0]!.media }
}

it('every style exports a complete bundle', async () => {
  const names = [
    ...COLOUR_TOKENS.map((t) => `--color-${t}`),
    '--font-heading',
    '--font-body',
    ...LEVELS.map(([l]) => `--text-${l}`),
    '--weight-bold',
    '--leading-cjk',
    '--space-9',
    '--radius-full',
    '--border',
    '--rule',
    '--shadow-2',
  ]
  for (const { id } of DATA.styles) {
    const files = await styleBundle(id)
    expect(Object.keys(files).sort(), id).toEqual([...BUNDLE_FILES].sort())
    for (const name of BUNDLE_FILES)
      expect(files[name].length, `${id} ${name}`).toBeGreaterThan(100)
    expect(files['DESIGN.md'].startsWith('# '), id).toBe(true)
    const { root } = parseCss(files['tokens.css'])
    for (const name of names) expect(root.has(name), `${id} ${name}`).toBe(true)
    expect(JSON.parse(files['links.json']).id).toBe(id)
  }
}, 600_000)

it('bundle tokens match the style data', async () => {
  for (const id of SAMPLE) {
    const data = promptData(id, 'en')
    const files = await styleBundle(id)
    const json = JSON.parse(files['tokens.json'])
    const style = json.$extensions['com.gladoffice.style']
    expect(style.id).toBe(id)
    expect(style.name).toBe(data.name)
    expect(style.schemes[0]).toBe(data.lead)
    expect(style.schemes.length).toBe(data.only ? 1 : 2)
    for (const scheme of style.schemes as ('light' | 'dark')[]) {
      const p = data.palette[scheme]
      const colour = (t: string) => json.color[scheme][t].$value.hex.toUpperCase()
      expect(colour('bg')).toBe(p.ground)
      expect(colour('surface')).toBe(p.surface)
      expect(colour('text')).toBe(p.text)
      expect(colour('primary')).toBe(p.primary)
      expect(colour('secondary')).toBe(p.accent)
      expect(colour('border')).toBe(p.line)
    }
    const heading = data.fonts.faces!.find((f) => f.roles.includes('heading'))!
    expect(json.font.family.heading.$value).toEqual([heading.family, heading.generic])
    expect(json.font.weight.heading.$value).toBe(data.design!.weights.heading)
    expect(json.font.size.body.$value).toEqual({ value: 16, unit: 'px' })
  }
})

it('tokens.css says what the DESIGN.md says', async () => {
  for (const id of SAMPLE) {
    const files = await styleBundle(id)
    const css = parseCss(files['tokens.css'])
    const md = designMdCss(files['DESIGN.md'])
    expect(Object.fromEntries(css.root)).toEqual(Object.fromEntries(md.root))
    expect(css.media?.query).toBe(md.media?.query)
    expect(css.media && Object.fromEntries(css.media.decl)).toEqual(
      md.media && Object.fromEntries(md.media.decl),
    )
  }
})

it('the CSS variables parse', async () => {
  for (const id of SAMPLE) {
    const { root, media } = parseCss((await styleBundle(id))['tokens.css'])
    for (const [name, value] of [...root, ...(media?.decl ?? [])]) {
      if (name.startsWith('--color-')) expect(value, name).toMatch(/^#[0-9A-F]{6}$/)
      if (/^--(text|space)-/.test(name)) expect(value, name).toMatch(/^\d+px$/)
      if (name.startsWith('--radius-')) expect(value, name).toMatch(/^(0|\d+px)$/)
      // every var() names a token the file defines
      for (const ref of value.matchAll(/var\((--[a-z0-9-]+)\)/g))
        expect(root.has(ref[1]!), `${id} ${name} → ${ref[1]}`).toBe(true)
      expect(value.split('(').length, name).toBe(value.split(')').length)
    }
    if (media) for (const name of media.decl.keys()) expect(root.has(name), name).toBe(true)
  }
})

it('tokens.json is a DTCG file', async () => {
  const TYPES: Record<string, (v: unknown) => boolean> = {
    color: (v) => {
      const c = v as { colorSpace: string; components: number[]; hex: string }
      return (
        c.colorSpace === 'srgb' &&
        c.components.length === 3 &&
        c.components.every((n) => n >= 0 && n <= 1) &&
        /^#[0-9a-f]{6}$/.test(c.hex)
      )
    },
    dimension: (v) => {
      const d = v as { value: number; unit: string }
      return typeof d.value === 'number' && d.unit === 'px'
    },
    fontFamily: (v) => Array.isArray(v) && v.length > 0 && v.every((f) => typeof f === 'string'),
    fontWeight: (v) => typeof v === 'number' && v >= 1 && v <= 1000,
    number: (v) => typeof v === 'number',
  }
  for (const id of SAMPLE) {
    const json = JSON.parse((await styleBundle(id))['tokens.json'])
    let tokens = 0
    const walk = (node: Record<string, unknown>, path: string) => {
      for (const [key, value] of Object.entries(node)) {
        if (key.startsWith('$')) continue
        expect(key, path).not.toMatch(/[.{}]/)
        const child = value as Record<string, unknown>
        if ('$value' in child) {
          tokens++
          const check = TYPES[child.$type as string]
          expect(check, `${path}.${key} type ${String(child.$type)}`).toBeDefined()
          expect(check!(child.$value), `${path}.${key}`).toBe(true)
        } else walk(child, `${path}.${key}`)
      }
    }
    walk(json, '')
    // colours per scheme, families, sizes, weights, line heights, spaces and radii (the four
    // steps and one per role the shape's radii name)
    const schemes = Object.keys(json.color).length
    const families = Object.keys(json.font.family).length
    const radii = Object.keys(json.radius).length
    expect(radii - 4).toBeLessThanOrEqual(5)
    expect(tokens).toBe(9 * schemes + families + 8 + 3 + 3 + 9 + radii)
    // a colour's components are its hex
    const bg = json.color.light?.bg ?? json.color.dark.bg
    const hex = bg.$value.components
      .map((c: number) =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
    expect(`#${hex}`).toBe(bg.$value.hex)
  }
})

it('links point at the style page, its pictures and its fonts', async () => {
  const links = JSON.parse((await styleBundle('risograph'))['links.json'])
  expect(links.page).toBe('https://gladoffice.com/styles/risograph')
  expect(links.pictures.length).toBeGreaterThan(0)
  for (const p of links.pictures) {
    expect(p.url).toMatch(/^https:\/\/img[01]\.gladoffice\.com\/[^/]+\.webp$/)
    expect(p.thumb).toBe(p.url.replace(/\/([^/]+)$/, '/thumb/$1'))
  }
  expect(links.pictures.map((p: { theme: string }) => p.theme)[0]).toBe('still')
  expect(links.fonts.length).toBeGreaterThan(0)
  for (const f of links.fonts)
    expect(f.css).toMatch(/^https:\/\/font0\.gladoffice\.com\/[^/]+\/font\.css$/)
  // the DESIGN.md lists the pictures as its examples
  const md = (await styleBundle('risograph'))['DESIGN.md']
  for (const p of links.pictures) expect(md).toContain(p.url)
})

it('the export is deterministic', async () => {
  const [a, b] = [tmp(), tmp()]
  await writeBundles(a, SAMPLE)
  await writeBundles(b, SAMPLE)
  for (const id of SAMPLE)
    for (const name of BUNDLE_FILES)
      expect(readFileSync(join(a, id, name), 'utf8')).toBe(readFileSync(join(b, id, name), 'utf8'))
  expect(readFileSync(join(a, 'index.json'), 'utf8')).toBe(
    readFileSync(join(b, 'index.json'), 'utf8'),
  )
})

it('the command writes the folders and the index', async () => {
  const out = tmp()
  await writeBundles(out, ['swiss', 'risograph'])
  expect(readdirSync(out).sort()).toEqual(['index.json', 'risograph', 'swiss'])
  expect(readdirSync(join(out, 'swiss')).sort()).toEqual([...BUNDLE_FILES].sort())
  expect(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))).toEqual([
    { id: 'swiss', name: promptData('swiss', 'en').name },
    { id: 'risograph', name: promptData('risograph', 'en').name },
  ])
  await expect(writeBundles(out, ['no-such-style'])).rejects.toThrow('unknown style')
})
